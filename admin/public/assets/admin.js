/* Hail Games — painel admin (SPA pequena em hash routing, sem dependências).
   Toda saída de dados do usuário é criada com createElement/textContent —
   nunca innerHTML com conteúdo vindo da API. Mutações levam X-CSRF-Token. */
(function () {
  "use strict";
  var view = document.getElementById("view");
  var toastEl = document.getElementById("toast");
  var dlg = document.getElementById("confirm-dialog");
  var state = { csrf: null, seq: 0, categories: null };
  var toastTimer = 0;

  var ICONS = {
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/></svg>'
  };

  /* ---------- utilitários de DOM ---------- */
  function append(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(node, c); }); return; }
    node.appendChild(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  function el(tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "value") node.value = v;
        else if (k === "checked" || k === "disabled" || k === "selected" || k === "hidden") node[k] = !!v;
        else if (k.indexOf("on") === 0 && typeof v === "function") node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? "" : String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function icon(name) {
    var s = document.createElement("span");
    s.className = "adm-ico";
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name] || "";
    return s;
  }
  function renderInto(frag) { clear(view); view.appendChild(frag); }

  /* ---------- formatação ---------- */
  var nf = new Intl.NumberFormat("pt-BR");
  function fmt(n) { return nf.format(Number(n) || 0); }
  function fmtDate(iso) {
    if (!iso) return "—";
    var s = String(iso);
    var d = new Date(s.length <= 10 ? s + "T12:00:00" : s);
    if (isNaN(d.getTime())) return s;
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).replace(".", "");
  }
  function fmtDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " às " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  function catLabel(key) {
    var list = state.categories || [];
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i].label;
    return key;
  }
  function slugifyClient(text) {
    var s = String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "");
    return s || "postagem";
  }

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toastEl.hidden = true; }, 3600);
  }

  /* ---------- API (same-origin + CSRF) ---------- */
  function api(path, opts) {
    opts = opts || {};
    var method = opts.method || "GET";
    var headers = {};
    var init = { method: method, headers: headers, credentials: "same-origin", cache: "no-store" };
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    if (method !== "GET") headers["X-CSRF-Token"] = state.csrf || "";
    return fetch(path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (res.status === 401) {
          window.location.href = "/admin/login";
          var e401 = new Error("Sessão expirada. Entre novamente.");
          e401.silent = true;
          throw e401;
        }
        if (!res.ok) {
          var err = new Error((data && data.error) || "Não foi possível concluir a operação.");
          err.status = res.status;
          err.data = data || {};
          throw err;
        }
        return data;
      });
    });
  }

  /* ---------- diálogo de confirmação ---------- */
  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var titleEl = dlg.querySelector("[data-dialog-title]");
      var textEl = dlg.querySelector("[data-dialog-text]");
      var okBtn = dlg.querySelector("[data-dialog-ok]");
      var cancelBtn = dlg.querySelector("[data-dialog-cancel]");
      titleEl.textContent = opts.title || "Confirmar";
      textEl.textContent = opts.text || "";
      okBtn.textContent = opts.confirmLabel || "Confirmar";
      okBtn.className = "adm-btn " + (opts.danger === false ? "adm-btn-primary" : "adm-btn-danger-solid");
      var done = false;
      function finish(v) {
        if (done) return;
        done = true;
        okBtn.removeEventListener("click", onOk);
        cancelBtn.removeEventListener("click", onCancel);
        dlg.removeEventListener("cancel", onCancelEvt);
        dlg.removeEventListener("click", onBackdrop);
        try { if (dlg.open) dlg.close(); } catch (e) { /* ignora */ }
        resolve(v);
      }
      function onOk(e) { e.preventDefault(); finish(true); }
      function onCancel(e) { if (e) e.preventDefault(); finish(false); }
      function onCancelEvt(e) { e.preventDefault(); finish(false); }
      function onBackdrop(e) { if (e.target === dlg) finish(false); }
      okBtn.addEventListener("click", onOk);
      cancelBtn.addEventListener("click", onCancel);
      dlg.addEventListener("cancel", onCancelEvt);
      dlg.addEventListener("click", onBackdrop);
      if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
      cancelBtn.focus();
    });
  }

  function statusPill(p) {
    return p.status === "published"
      ? el("span", { class: "adm-pill adm-pill-published" }, "Publicado")
      : el("span", { class: "adm-pill adm-pill-draft" }, "Rascunho");
  }
  function statCard(label, value, hint, extraClass) {
    return el("div", { class: "adm-card adm-stat" + (extraClass ? " " + extraClass : "") },
      el("p", { class: "adm-stat-label" }, label),
      el("p", { class: "adm-stat-value" }, value),
      hint ? el("p", { class: "adm-stat-hint" }, hint) : null
    );
  }
  function errorPanel(message, retry) {
    return el("div", { class: "adm-card" },
      el("h2", null, "Algo deu errado"),
      el("p", { class: "adm-muted", text: message }),
      retry ? el("button", { class: "adm-btn", type: "button", onclick: retry }, "Tentar novamente") : null
    );
  }

  /* ================================================================ PAINEL */
  var ACTIVITY = {
    setup: "configurou o administrador", login: "entrou no painel", logout: "saiu do painel",
    "post.publish": "publicou", "post.draft": "salvou rascunho em", "post.update": "atualizou",
    "post.unpublish": "despublicou", "post.delete": "excluiu"
  };
  function viewDashboard(seq) {
    return api("/api/stats").then(function (s) {
      if (seq !== state.seq) return;
      var frag = document.createDocumentFragment();
      frag.appendChild(el("header", { class: "adm-head" },
        el("div", null, el("p", { class: "adm-kicker" }, "Visão geral"), el("h1", null, "Painel")),
        el("div", { class: "adm-head-actions" },
          el("a", { class: "adm-btn adm-btn-primary", href: "#/nova" }, icon("plus"), "Nova postagem"))
      ));
      frag.appendChild(el("div", { class: "adm-stats" },
        statCard("Publicados", fmt(s.posts.published), "no ar agora"),
        statCard("Rascunhos", fmt(s.posts.drafts), "só no painel"),
        statCard("Visitas hoje", fmt(s.views.today), "contagem sem cookies"),
        statCard("Visitas · 7 dias", fmt(s.views.last7), "inclui hoje"),
        statCard("Visitas · 30 dias", fmt(s.views.last30), "inclui hoje"),
        statCard("Visitas · total", fmt(s.views.total), "desde o início do painel")
      ));

      var lastPosts = s.lastPosts.length
        ? el("ul", { class: "adm-list" }, s.lastPosts.map(function (p) {
            return el("li", { class: "adm-row" },
              el("div", { class: "adm-row-main" },
                el("p", { class: "adm-row-title" }, el("a", { href: "#/editar/" + encodeURIComponent(p.id) }, p.title)),
                el("p", { class: "adm-row-meta" }, fmtDate(p.date) + " · " + p.readingTime + " min · " + fmt(p.words) + " palavras")
              ),
              el("div", { class: "adm-row-side" },
                p.featured ? el("span", { class: "adm-pill adm-pill-featured" }, "Destaque") : null,
                statusPill(p)
              )
            );
          }))
        : el("div", { class: "adm-empty" },
            el("p", null, "Nenhum artigo publicado ainda."),
            el("a", { class: "adm-btn adm-btn-primary adm-btn-small", href: "#/nova" }, "Criar a primeira postagem"));
      var cardPosts = el("div", { class: "adm-card" },
        el("div", { class: "adm-card-title" }, el("h2", null, "Últimos posts publicados"), el("a", { href: "#/postagens" }, "Ver todas")),
        lastPosts);

      var acts = s.activity.length
        ? el("ul", { class: "adm-list" }, s.activity.slice(0, 8).map(function (a) {
            return el("li", { class: "adm-row" },
              el("div", { class: "adm-row-main" },
                el("p", { class: "adm-row-meta" }, el("strong", null, ACTIVITY[a.type] || a.type), " " + (a.detail || "")),
                el("p", { class: "adm-row-meta" }, fmtDateTime(a.at))
              ));
          }))
        : el("p", { class: "adm-muted" }, "Sem atividade registrada ainda.");
      var cardAct = el("div", { class: "adm-card" },
        el("div", { class: "adm-card-title" }, el("h2", null, "Atividade recente")), acts);

      frag.appendChild(el("div", { class: "adm-cols" }, el("div", null, cardPosts), el("div", null, cardAct)));
      frag.appendChild(el("p", { class: "adm-hint", style: null },
        "Catálogo: " + fmt(s.games) + " jogos com vídeo verificado. As estatísticas contam somente visitas registradas por js/analytics.js via POST /api/track — sem cookies, sem números estimados."));
      renderInto(frag);
    });
  }

  /* ================================================================ POSTAGENS */
  function viewPosts(seq) {
    return api("/api/posts").then(function (data) {
      if (seq !== state.seq) return;
      if (Array.isArray(data.categories)) state.categories = data.categories;
      var posts = data.posts || [];
      var counts = data.counts || { total: 0, published: 0, drafts: 0 };
      var activeStatus = "all";
      var query = "";
      var listEl = el("div");

      function apply() {
        var q = query.trim().toLowerCase();
        var list = posts.filter(function (p) {
          if (activeStatus !== "all" && p.status !== activeStatus) return false;
          if (!q) return true;
          return (p.title + " " + p.slug + " " + (p.tags || []).join(" ")).toLowerCase().indexOf(q) !== -1;
        });
        clear(listEl);
        if (!list.length) {
          listEl.appendChild(el("div", { class: "adm-empty" },
            el("h3", null, posts.length ? "Nenhuma postagem encontrada" : "Nenhuma postagem ainda"),
            el("p", null, posts.length ? "Tente outro termo ou troque o filtro de status." : "Crie a primeira postagem para começar."),
            posts.length ? el("button", { class: "adm-btn adm-btn-small", type: "button", onclick: function () {
              query = ""; searchInput.value = ""; activeStatus = "all";
              seg.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-status") === "all" ? "true" : "false"); });
              apply();
            } }, "Limpar busca e filtro") : el("a", { class: "adm-btn adm-btn-primary adm-btn-small", href: "#/nova" }, "Nova postagem")));
          return;
        }
        var ul = el("ul", { class: "adm-list" });
        list.forEach(function (p) {
          var catText = (p.categories || []).map(catLabel).join(", ");
          var meta = [p.slug, catText, fmtDate(p.date), fmt(p.words) + " palavras"].filter(Boolean).join(" · ");
          ul.appendChild(el("li", { class: "adm-row" },
            el("div", { class: "adm-row-main" },
              el("p", { class: "adm-row-title" }, el("a", { href: "#/editar/" + encodeURIComponent(p.id) }, p.title)),
              el("p", { class: "adm-row-meta" }, meta),
              el("p", { class: "adm-row-meta" }, statusPill(p), p.featured ? el("span", { class: "adm-pill adm-pill-featured" }, "Destaque") : null)
            ),
            el("div", { class: "adm-row-actions" },
              el("a", { class: "adm-btn adm-btn-small", href: "#/editar/" + encodeURIComponent(p.id), "aria-label": "Editar: " + p.title }, icon("edit"), "Editar"),
              el("button", { class: "adm-btn adm-btn-small adm-btn-danger", type: "button", "aria-label": "Excluir: " + p.title, onclick: function () { removePost(p); } }, icon("trash"), "Excluir")
            )
          ));
        });
        listEl.appendChild(ul);
      }

      function removePost(p) {
        var extra = p.status === "published"
          ? " A página pública posts/" + p.slug + ".html também será apagada."
          : " Era apenas um rascunho.";
        confirmDialog({
          title: "Excluir postagem?",
          text: "“" + p.title + "” será removida de data/posts.json." + extra + " Essa ação não pode ser desfeita.",
          confirmLabel: "Excluir", danger: true
        }).then(function (ok) {
          if (!ok) return;
          api("/api/posts/" + encodeURIComponent(p.id), { method: "DELETE" }).then(function () {
            showToast("Postagem excluída." + (p.status === "published" ? " Site atualizado." : ""));
            render();
          }).catch(function (err) {
            if (err && err.silent) return;
            showToast(err.message || "Não foi possível excluir.");
          });
        });
      }

      var searchInput = el("input", {
        class: "adm-input", type: "search", id: "posts-search", placeholder: "Buscar por título, slug ou tag",
        "aria-label": "Buscar postagens", autocomplete: "off", maxlength: "80"
      });
      searchInput.addEventListener("input", function () { query = searchInput.value; apply(); });
      var searchWrap = el("div", { class: "adm-search" }, icon("search"), searchInput);

      var seg = el("div", { class: "adm-seg", role: "group", "aria-label": "Filtrar por status" });
      [["all", "Todas", counts.total], ["published", "Publicadas", counts.published], ["draft", "Rascunhos", counts.drafts]].forEach(function (opt) {
        var b = el("button", { type: "button", "data-status": opt[0], "aria-pressed": opt[0] === "all" ? "true" : "false" }, opt[1] + " (" + opt[2] + ")");
        b.addEventListener("click", function () {
          activeStatus = opt[0];
          seg.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          apply();
        });
        seg.appendChild(b);
      });

      var frag = document.createDocumentFragment();
      frag.appendChild(el("header", { class: "adm-head" },
        el("div", null, el("p", { class: "adm-kicker" }, "Conteúdo do blog"), el("h1", null, "Postagens")),
        el("div", { class: "adm-head-actions" }, el("a", { class: "adm-btn adm-btn-primary", href: "#/nova" }, icon("plus"), "Nova postagem"))
      ));
      frag.appendChild(el("div", { class: "adm-toolbar" }, searchWrap, seg));
      frag.appendChild(listEl);
      renderInto(frag);
      apply();
    });
  }

  /* ================================================================ EDITOR */
  function viewEditor(seq, id) {
    var load = id ? api("/api/posts/" + encodeURIComponent(id)) : Promise.resolve(null);
    return load.then(function (data) {
      if (seq !== state.seq) return;
      var post = data ? data.post : null;
      if (data && Array.isArray(data.categories)) state.categories = data.categories;
      var cats = state.categories || [];
      var isNew = !post;
      var isPublished = !!(post && post.status === "published");
      var isSeed = !!(post && post.seed);
      var featured = !!(post && post.featured);
      var initialBody = post ? (post.bodyMarkdown || "") : "";
      var slugTouched = !isNew;
      var saving = false;
      /* Formato enxuto: mesmas regras do servidor/validador (200–450 palavras). */
      var minWords = 200, maxWords = 450;

      /* --- controles --- */
      var titleI = el("input", { class: "adm-input", id: "f-title", type: "text", maxlength: "140", autocomplete: "off", required: true, value: post ? post.title : "" });
      var slugI = el("input", { class: "adm-input", id: "f-slug", type: "text", maxlength: "80", autocomplete: "off", spellcheck: "false", value: post ? post.slug : "", placeholder: "meu-artigo-2026" });
      var summaryI = el("textarea", { class: "adm-input", id: "f-summary", rows: "2", maxlength: "320", value: post ? post.summary : "", placeholder: "Uma ou duas frases que aparecem nos cartões e na busca." });
      var leadI = el("textarea", { class: "adm-input", id: "f-lead", rows: "3", maxlength: "800", value: post ? (post.lead || "") : "", placeholder: "Parágrafo de abertura em destaque. Se ficar vazio, o resumo é usado." });
      var bodyI = el("textarea", { class: "adm-input adm-code", id: "f-body", rows: "16", spellcheck: "true", placeholder: "Escreva aqui o texto do artigo…", value: initialBody });
      var catI = el("select", { class: "adm-input", id: "f-category" });
      catI.appendChild(el("option", { value: "" }, "Selecione uma categoria…"));
      cats.forEach(function (c) {
        var opt = el("option", { value: c.key }, c.label);
        if (post && (post.categories || []).indexOf(c.key) !== -1) opt.selected = true;
        catI.appendChild(opt);
      });
      var tagsI = el("input", { class: "adm-input", id: "f-tags", type: "text", maxlength: "260", autocomplete: "off", value: post ? (post.tags || []).join(", ") : "", placeholder: "Sonic, port nativo, Android" });
      var videoI = el("input", { class: "adm-input", id: "f-video", type: "text", maxlength: "11", autocomplete: "off", spellcheck: "false", value: post ? (post.videoId || "") : "", placeholder: "Ex.: zvUGD0IX828" });
      var faqI = el("textarea", { class: "adm-input", id: "f-faq", rows: "5", value: post ? (post.faqText || "") : "", placeholder: "Pergunta? | Resposta.\nOutra pergunta? | Outra resposta." });

      var d0 = (post && post.download) || null;
      var dlEnabled = el("input", { id: "f-dl-enabled", type: "checkbox", checked: !!d0 });
      var dlLabel = el("input", { class: "adm-input", id: "f-dl-label", type: "text", maxlength: "80", value: d0 ? (d0.label || "") : "", placeholder: "Baixar o port (v0.9.3-beta)" });
      var dlUrl = el("input", { class: "adm-input", id: "f-dl-url", type: "url", maxlength: "400", autocomplete: "off", spellcheck: "false", value: d0 ? (d0.url || "") : "", placeholder: "https://github.com/projeto/releases/…" });
      var dlNote = el("textarea", { class: "adm-input", id: "f-dl-note", rows: "3", maxlength: "600", value: d0 ? (d0.note || "") : "", placeholder: "Texto exibido na caixa de download (fonte oficial, requisitos, avisos)." });
      var dlVersion = el("input", { class: "adm-input", id: "f-dl-version", type: "text", maxlength: "120", value: d0 ? (d0.version || "") : "", placeholder: "v0.9.3-beta — APK arm64-v8a" });
      var dlSourceLabel = el("input", { class: "adm-input", id: "f-dl-source-label", type: "text", maxlength: "80", value: d0 ? (d0.sourceLabel || "") : "", placeholder: "Código-fonte no GitHub" });
      var dlSourceUrl = el("input", { class: "adm-input", id: "f-dl-source-url", type: "url", maxlength: "400", autocomplete: "off", spellcheck: "false", value: d0 ? (d0.sourceUrl || "") : "", placeholder: "https://github.com/projeto/projeto" });

      var f = {
        title: titleI, slug: slugI, summary: summaryI, lead: leadI, body: bodyI, category: catI, tags: tagsI,
        videoId: videoI, faqText: faqI, dlEnabled: dlEnabled, dlLabel: dlLabel, dlUrl: dlUrl, dlNote: dlNote,
        dlVersion: dlVersion, dlSourceLabel: dlSourceLabel, dlSourceUrl: dlSourceUrl
      };
      var fieldMap = {
        title: titleI, slug: slugI, summary: summaryI, lead: leadI, body: bodyI, category: catI, tags: tagsI,
        videoId: videoI, faq: faqI, "download.label": dlLabel, "download.url": dlUrl, "download.note": dlNote,
        "download.version": dlVersion, "download.sourceLabel": dlSourceLabel, "download.sourceUrl": dlSourceUrl
      };

      function field(opts) {
        return el("div", { class: "adm-field" },
          el("label", { class: "adm-label", for: opts.id }, opts.label, opts.optional ? el("span", { class: "adm-opt" }, " " + opts.optional) : null),
          opts.control,
          opts.hint ? el("p", { class: "adm-hint" }, opts.hint) : null
        );
      }

      var errorBox = el("div", { class: "adm-alert", role: "alert", hidden: true });

      function showErrors(err) {
        clear(errorBox);
        errorBox.hidden = false;
        errorBox.appendChild(el("strong", null, "Não foi possível salvar:"));
        var msgs = [];
        if (err && err.data && Array.isArray(err.data.errors) && err.data.errors.length) {
          msgs = err.data.errors.map(function (x) { return x.message; });
        } else msgs = [(err && err.message) || "Tente novamente."];
        var ul = el("ul");
        msgs.forEach(function (m) { ul.appendChild(el("li", null, m)); });
        errorBox.appendChild(ul);
        if (err && err.data && err.data.suggestion) {
          var sug = err.data.suggestion;
          errorBox.appendChild(el("button", {
            type: "button",
            onclick: function () {
              slugI.value = sug; slugTouched = true;
              slugI.classList.remove("adm-invalid"); errorBox.hidden = true; slugI.focus();
            }
          }, "Usar o slug “" + sug + "”"));
        }
        var first = err && err.data && err.data.errors && err.data.errors[0];
        if (first && fieldMap[first.field]) {
          fieldMap[first.field].classList.add("adm-invalid");
          try { fieldMap[first.field].focus(); } catch (e) { /* ignora */ }
        }
        try { errorBox.scrollIntoView({ block: "nearest" }); } catch (e) { /* ignora */ }
      }

      /* --- contador de palavras --- */
      var countEl = el("p", { class: "adm-count", "aria-live": "polite" });
      var countTimer = 0;
      function countWordsLocal() {
        var parts = [leadI.value, bodyI.value];
        faqI.value.split("\n").forEach(function (line) { if (line.trim()) parts.push(line.replace("|", " ")); });
        var text = parts.join(" ").replace(/\s+/g, " ").trim();
        return text ? text.split(" ").length : 0;
      }
      function updateCount() {
        var w = countWordsLocal();
        clear(countEl);
        countEl.appendChild(document.createTextNode("≈ "));
        countEl.appendChild(el("strong", null, fmt(w) + (w === 1 ? " palavra" : " palavras")));
        countEl.appendChild(document.createTextNode(" · ≈ " + Math.max(1, Math.ceil(w / 200)) + " min de leitura"));
        if (!isPublished) countEl.appendChild(document.createTextNode(" · formato enxuto: entre " + minWords + " e " + maxWords + " palavras para publicar"));
        if (!isPublished && w < minWords) countEl.appendChild(el("span", null, " (faltam " + fmt(minWords - w) + ")"));
        if (!isPublished && w > maxWords) countEl.appendChild(el("span", null, " (passam de " + fmt(w - maxWords) + ")"));
      }
      function onCountInput() { window.clearTimeout(countTimer); countTimer = window.setTimeout(updateCount, 100); }
      [leadI, bodyI, faqI].forEach(function (node) { node.addEventListener("input", onCountInput); });

      /* --- slug automático a partir do título (até ser editado à mão) --- */
      titleI.addEventListener("input", function () { if (!slugTouched) slugI.value = slugifyClient(titleI.value); });
      slugI.addEventListener("input", function () { slugTouched = true; });

      /* --- barra do markdown-lite --- */
      function insertMd(prefix) {
        var ta = bodyI;
        var start = ta.selectionStart || 0, end = ta.selectionEnd || 0, val = ta.value;
        var before = val.slice(0, start);
        var needNl = "";
        if (before.length && !/\n\s*\n$/.test(before)) needNl = /\n$/.test(before) ? "\n" : "\n\n";
        var insert = needNl + prefix;
        ta.value = before + insert + val.slice(end);
        var pos = (before + insert).length;
        ta.focus();
        try { ta.setSelectionRange(pos, pos); } catch (e) { /* ignora */ }
        updateCount();
      }
      var mdBar = el("div", { class: "adm-md-bar", role: "group", "aria-label": "Inserir formatação" });
      [["## Título", "## "], ["### Subtítulo", "### "], ["- Lista", "- "], ["1. Lista", "1. "], ["Citação", "> "]].forEach(function (pair) {
        mdBar.appendChild(el("button", { type: "button", "aria-label": "Inserir " + pair[0], onclick: function () { insertMd(pair[1]); } }, pair[0]));
      });

      /* --- download: mostrar/ocultar campos --- */
      var dlFields = el("div", { class: "adm-dl-fields", hidden: !d0 },
        el("div", { class: "adm-grid-2" },
          field({ id: "f-dl-label", label: "Texto do botão", control: dlLabel }),
          field({ id: "f-dl-url", label: "Link oficial do download", control: dlUrl, hint: "Somente https:// — release ou página oficial do projeto." })
        ),
        field({ id: "f-dl-note", label: "Observação exibida na caixa", control: dlNote }),
        el("div", { class: "adm-grid-2" },
          field({ id: "f-dl-version", label: "Versão", optional: "(opcional)", control: dlVersion }),
          field({ id: "f-dl-source-url", label: "Link do código-fonte", optional: "(opcional, https://)", control: dlSourceUrl })
        ),
        field({ id: "f-dl-source-label", label: "Texto do botão de código-fonte", optional: "(opcional)", control: dlSourceLabel })
      );
      dlEnabled.addEventListener("change", function () { dlFields.hidden = !dlEnabled.checked; });

      /* --- salvar --- */
      function collect(status) {
        return {
          title: titleI.value, slug: slugI.value, summary: summaryI.value, lead: leadI.value,
          body: bodyI.value, bodyUnchanged: !isNew && bodyI.value === initialBody,
          category: catI.value, tags: tagsI.value, videoId: videoI.value,
          download: dlEnabled.checked ? {
            label: dlLabel.value, url: dlUrl.value, note: dlNote.value, version: dlVersion.value,
            sourceLabel: dlSourceLabel.value, sourceUrl: dlSourceUrl.value
          } : null,
          faqText: faqI.value, status: status
        };
      }
      var primaryBtn = el("button", { class: "adm-btn adm-btn-primary", type: "button", id: "btn-primary" }, isPublished ? "Salvar alterações" : "Publicar");
      var secondaryBtn = el("button", { class: "adm-btn" + (isPublished ? " adm-btn-danger" : ""), type: "button", id: "btn-secondary" }, isPublished ? "Despublicar" : "Salvar rascunho");
      function setBusy(on) {
        saving = on;
        primaryBtn.disabled = on; secondaryBtn.disabled = on;
        primaryBtn.textContent = on ? "Salvando…" : (isPublished ? "Salvar alterações" : "Publicar");
      }
      function doSave(status) {
        if (saving) return;
        saving = true; setBusy(true);
        errorBox.hidden = true; clear(errorBox);
        Object.keys(fieldMap).forEach(function (k) { fieldMap[k].classList.remove("adm-invalid"); });
        var payload = collect(status);
        var req = isNew
          ? api("/api/posts", { method: "POST", body: payload })
          : api("/api/posts/" + encodeURIComponent(id), { method: "PUT", body: payload });
        req.then(function (res) {
          saving = false; setBusy(false);
          if (isNew) {
            showToast(status === "published" ? "Postagem publicada! O site foi atualizado." : "Rascunho salvo.");
            try { history.replaceState(null, "", "#/editar/" + encodeURIComponent(res.post.id)); } catch (e) { /* ignora */ }
            render();
          } else {
            var wasPublished = isPublished;
            var msg = status === "published"
              ? (wasPublished ? "Alterações salvas e publicadas. Site atualizado." : "Postagem publicada! Site atualizado.")
              : (wasPublished ? "Postagem despublicada e salva como rascunho." : "Rascunho salvo.");
            showToast(msg);
            render();
          }
        }).catch(function (err) {
          saving = false; setBusy(false);
          if (err && err.silent) return;
          showErrors(err);
        });
      }
      function save(status) {
        if (saving) return;
        if (status === "draft" && isPublished) {
          confirmDialog({
            title: "Despublicar postagem?",
            text: "“" + (titleI.value.trim() || "Esta postagem") + "” sai do site (a página pública deixa de existir) e volta a ser rascunho. Você pode publicar de novo quando quiser.",
            confirmLabel: "Despublicar", danger: true
          }).then(function (ok) { if (ok) doSave("draft"); });
          return;
        }
        doSave(status);
      }
      primaryBtn.addEventListener("click", function () { save("published"); });
      secondaryBtn.addEventListener("click", function () { save("draft"); });

      /* --- montagem --- */
      var frag = document.createDocumentFragment();
      frag.appendChild(el("header", { class: "adm-head" },
        el("div", null,
          el("p", { class: "adm-kicker" }, isNew ? "Nova postagem" : (isPublished ? "Postagem publicada" : "Rascunho")),
          el("h1", null, isNew ? "Nova postagem" : "Editar postagem")),
        el("div", { class: "adm-head-actions" },
          statusPill({ status: isPublished ? "published" : "draft" }),
          featured ? el("span", { class: "adm-pill adm-pill-featured" }, "Destaque") : null,
          el("a", { class: "adm-btn adm-btn-small", href: "#/postagens" }, "← Postagens"))
      ));
      frag.appendChild(errorBox);

      var form = el("div", { class: "adm-editor" },
        el("section", { class: "adm-card", "aria-labelledby": "sec-conteudo" },
          el("h2", { id: "sec-conteudo" }, "Conteúdo"),
          field({ id: "f-title", label: "Título", control: titleI }),
          el("div", { class: "adm-grid-2" },
            field({ id: "f-slug", label: "Slug (endereço)", control: slugI, hint: "Vira posts/<slug>.html. Só letras minúsculas, números e hífens; gerado pelo título até você editar." }),
            field({ id: "f-category", label: "Categoria", control: catI })
          ),
          field({ id: "f-summary", label: "Resumo", optional: "(aparece nos cartões, na busca e no Google; 80–180 caracteres para publicar)", control: summaryI }),
          field({ id: "f-lead", label: "Lead", optional: "(abertura em destaque; opcional)", control: leadI })
        ),
        el("section", { class: "adm-card", "aria-labelledby": "sec-texto" },
          el("h2", { id: "sec-texto" }, "Texto do artigo"),
          el("p", { class: "adm-hint", "id": "md-help" }, "Markdown-lite: “## ” para título de seção, “### ” para subtítulo, “- ” para lista, “1. ” para lista numerada, “> ” para citação. Separe parágrafos com uma linha em branco. HTML não é interpretado — tudo vira texto."),
          mdBar,
          bodyI,
          countEl
        ),
        el("section", { class: "adm-card", "aria-labelledby": "sec-organizacao" },
          el("h2", { id: "sec-organizacao" }, "Organização"),
          el("div", { class: "adm-grid-2" },
            field({ id: "f-tags", label: "Tags", optional: "(separadas por vírgula, máx. 8)", control: tagsI }),
            field({ id: "f-video", label: "ID do vídeo no YouTube", optional: "(opcional, 11 caracteres)", control: videoI, hint: "Se preencher, o artigo mostra a capa e o botão “Assistir ao teste”." })
          )
        ),
        el("section", { class: "adm-card", "aria-labelledby": "sec-download" },
          el("h2", { id: "sec-download" }, "Download oficial"),
          el("label", { class: "adm-check", for: "f-dl-enabled" }, dlEnabled, "Incluir bloco de download oficial (projeto do jogo)"),
          el("p", { class: "adm-hint" }, "Use somente para releases oficiais do projeto (ex.: GitHub). Nunca para ROM, ISO ou APK pirata."),
          dlFields
        ),
        el("section", { class: "adm-card", "aria-labelledby": "sec-faq" },
          el("h2", { id: "sec-faq" }, "Perguntas frequentes (FAQ)"),
          field({ id: "f-faq", label: "Uma pergunta por linha, no formato pergunta | resposta", control: faqI, hint: "Opcional. No formato enxuto, use no máximo 3 perguntas e separe pergunta e resposta com “ | ”." })
        )
      );
      frag.appendChild(form);
      frag.appendChild(el("div", { class: "adm-actions" },
        secondaryBtn, primaryBtn,
        el("p", { class: "adm-hint" }, isPublished
          ? "Publicar atualiza o site na hora (HTML + índice). Despublicar tira a página do ar."
          : "Publicar grava data/posts.json e regenera o site (entre " + minWords + " e " + maxWords + " palavras). Rascunho fica só no painel.")
      ));
      renderInto(frag);
      updateCount();
    });
  }

  /* ================================================================ ESTATÍSTICAS */
  function buildChart(series) {
    var NS = "http://www.w3.org/2000/svg";
    function svgEl(tag, attrs) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, String(attrs[k])); });
      return n;
    }
    var W = 600, H = 176, left = 6, right = 6, top = 20, base = 148;
    var n = series.length || 1;
    var slot = (W - left - right) / n;
    var barW = Math.max(4, slot - 6);
    var max = 1;
    series.forEach(function (d) { if (d.views > max) max = d.views; });
    var scale = (base - top) / max;
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, class: "adm-chart", role: "img", "aria-label": "Visitas por dia nos últimos " + n + " dias (máximo de " + max + " em um dia)" });
    var rule = svgEl("line", { x1: left, x2: W - right, y1: base, y2: base, class: "adm-chart-rule" });
    svg.appendChild(rule);
    var topLabel = svgEl("text", { x: left, y: 12, class: "adm-chart-max" });
    topLabel.textContent = "máx. " + fmt(max) + " no dia";
    svg.appendChild(topLabel);
    series.forEach(function (d, i) {
      var x = left + i * slot + (slot - barW) / 2;
      var h = d.views > 0 ? Math.max(3, d.views * scale) : 1.5;
      var rect = svgEl("rect", { x: x.toFixed(2), y: (base - h).toFixed(2), width: barW.toFixed(2), height: h.toFixed(2), rx: 2, class: d.views > 0 ? "adm-bar" : "adm-bar-zero" });
      var title = svgEl("title");
      var parts = d.date.split("-");
      title.textContent = parts[2] + "/" + parts[1] + ": " + fmt(d.views) + (d.views === 1 ? " visita" : " visitas");
      rect.appendChild(title);
      svg.appendChild(rect);
      if (i % 5 === 0 || i === n - 1) {
        var day = svgEl("text", { x: (left + i * slot + slot / 2).toFixed(2), y: 166, "text-anchor": "middle", class: "adm-chart-label" });
        day.textContent = parts[2] + "/" + parts[1];
        svg.appendChild(day);
      }
    });
    return el("div", { class: "adm-chart-wrap" }, svg,
      el("div", { class: "adm-legend" }, el("span", null, "Cada barra é um dia (horário local do servidor). Passe o mouse ou toque para ver o valor.")));
  }

  function viewStats(seq) {
    return api("/api/stats").then(function (s) {
      if (seq !== state.seq) return;
      var frag = document.createDocumentFragment();
      frag.appendChild(el("header", { class: "adm-head" },
        el("div", null, el("p", { class: "adm-kicker" }, "Analytics sem cookies"), el("h1", null, "Estatísticas")),
        el("div", { class: "adm-head-actions" },
          el("button", { class: "adm-btn", type: "button", onclick: function () { render(); } }, icon("refresh"), "Atualizar"))
      ));
      frag.appendChild(el("div", { class: "adm-stats adm-stats-4" },
        statCard("Hoje", fmt(s.views.today)),
        statCard("Últimos 7 dias", fmt(s.views.last7)),
        statCard("Últimos 30 dias", fmt(s.views.last30)),
        statCard("Total", fmt(s.views.total))
      ));
      var hasViews = s.views.total > 0;
      frag.appendChild(el("div", { class: "adm-card" },
        el("div", { class: "adm-card-title" }, el("h2", null, "Visitas por dia"), el("span", { class: "adm-hint" }, "últimos 30 dias")),
        hasViews ? buildChart(s.series)
          : el("div", { class: "adm-empty" },
              el("h3", null, "Ainda não há visitas registradas"),
              el("p", null, "Abra o site servido por este servidor (http://" + (window.location.hostname || "127.0.0.1") + (window.location.port ? ":" + window.location.port : "") + "/) em outra aba. Cada página carrega js/analytics.js e envia um beacon para /api/track."))
      ));
      var pagesCard = el("div", { class: "adm-card" },
        el("div", { class: "adm-card-title" }, el("h2", null, "Páginas mais vistas")),
        s.topPages.length
          ? el("ul", { class: "adm-toplist" }, s.topPages.map(function (p) {
              return el("li", null,
                el("span", { class: "adm-tl-main" }, el("span", { class: "adm-tl-title" }, p.title), el("span", { class: "adm-tl-sub" }, p.path)),
                el("span", { class: "adm-tl-views" }, fmt(p.views)));
            }))
          : el("p", { class: "adm-muted" }, "Nenhuma página registrada ainda."));
      var refCard = el("div", { class: "adm-card" },
        el("div", { class: "adm-card-title" }, el("h2", null, "Origens do tráfego")),
        s.topReferrers.length
          ? el("ul", { class: "adm-toplist" }, s.topReferrers.map(function (r) {
              return el("li", null,
                el("span", { class: "adm-tl-main" }, el("span", { class: "adm-tl-title" }, r.host === "direct" ? "Acesso direto" : r.host)),
                el("span", { class: "adm-tl-views" }, fmt(r.views)));
            }))
          : el("p", { class: "adm-muted" }, "Sem origens registradas ainda."));
      frag.appendChild(el("div", { class: "adm-cols" }, el("div", null, pagesCard), el("div", null, refCard)));
      frag.appendChild(el("p", { class: "adm-hint" },
        "Como funciona: cada página do site envia um beacon para POST /api/track com caminho, título e origem (referrer). Não há cookies, IP salvo nem identificador de visitante; Do Not Track, bots, /admin e /api são ignorados. Hospedagem puramente estática não registra nada."));
      renderInto(frag);
    });
  }

  /* ================================================================ roteamento */
  function parseRoute() {
    var h = String(window.location.hash || "").replace(/^#\/?/, "");
    if (h.indexOf("editar/") === 0) {
      var id = h.slice(7);
      try { id = decodeURIComponent(id); } catch (e) { /* mantém */ }
      return { name: "editor", id: id };
    }
    if (h === "postagens") return { name: "postagens" };
    if (h === "estatisticas") return { name: "estatisticas" };
    if (h === "nova") return { name: "editor", id: null };
    return { name: "painel" };
  }
  function setActiveNav(name) {
    var target = name === "editor" ? "postagens" : name;
    document.querySelectorAll("[data-nav]").forEach(function (a) {
      if (a.getAttribute("data-nav") === target) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }
  function setTitle(name) {
    var map = { painel: "Painel", postagens: "Postagens", estatisticas: "Estatísticas", editor: "Editor" };
    document.title = (map[name] || "Painel") + " — Hail Games";
  }
  function render() {
    var seq = ++state.seq;
    var route = parseRoute();
    setActiveNav(route.name);
    setTitle(route.name);
    clear(view);
    view.appendChild(el("p", { class: "adm-muted" }, "Carregando…"));
    var p;
    if (route.name === "painel") p = viewDashboard(seq);
    else if (route.name === "postagens") p = viewPosts(seq);
    else if (route.name === "estatisticas") p = viewStats(seq);
    else p = viewEditor(seq, route.id);
    if (p && p.catch) {
      p.catch(function (err) {
        if (err && err.silent) return;
        if (seq !== state.seq) return;
        renderInto(errorPanel((err && err.message) || "Não foi possível carregar.", function () { render(); }));
      });
    }
  }

  function bindLogout() {
    var btn = document.getElementById("logout-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      api("/api/logout", { method: "POST" }).then(function () {
        window.location.href = "/admin/login";
      }).catch(function () {
        window.location.href = "/admin/login";
      });
    });
  }

  api("/api/session").then(function (s) {
    if (!s.authenticated) { window.location.href = "/admin/login"; return; }
    state.csrf = s.csrf;
    bindLogout();
    window.addEventListener("hashchange", render);
    render();
  }).catch(function (err) {
    if (err && err.silent) return;
    clear(view);
    view.appendChild(errorPanel("Não foi possível falar com o servidor do painel.", function () { window.location.reload(); }));
  });
})();
