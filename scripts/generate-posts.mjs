#!/usr/bin/env node
/* Hail Games — gera o site a partir de data/posts.json (fonte única).
   Entradas:  data/posts.json (posts publicados e rascunhos)
   Saídas:    posts/<slug>.html (somente status "published")
              js/posts-data.js  (window.HAIL_POSTS = [...] só com publicados)
              sitemap.xml + robots.txt (quando há --base absoluto)
              remove posts/<slug>.html de artigos que não estão mais publicados.
   Uso: node scripts/generate-posts.mjs [--base=https://seu-dominio] [--data=caminho/posts.json]
   Por padrão o --base é a origem oficial de deploy (https://hailgames.pages.dev),
   a mesma exigida pelo validador — assim o painel e os testes do admin nunca
   regeneram o site com canonical relativo. Sobrescreva com --base ou SITE_URL. */
import fs from "node:fs";
import path from "node:path";
import {
  ROOT, CATEGORIES, esc, readingTimeFor, SLUG_RE
} from "./lib/post-utils.mjs";

const DEFAULT_BASE = "https://hailgames.pages.dev";
const baseArg = process.argv.find((a) => a.startsWith("--base="));
const BASE = (baseArg ? baseArg.slice("--base=".length) : process.env.SITE_URL || DEFAULT_BASE).replace(/\/+$/, "");
const dataArg = process.argv.find((a) => a.startsWith("--data="));
const DATA_FILE = path.resolve(ROOT, dataArg ? dataArg.slice("--data=".length) : "data/posts.json");

const doc = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
const ALL = Array.isArray(doc) ? doc : doc.posts || [];

/* Publicados primeiro; mais recentes no topo (data desc, criação desc). A ordem
   relativa dos 10 artigos de lançamento (mesmo createdAt) é preservada. */
const POSTS = ALL
  .filter((p) => p && p.status === "published")
  .map((p, i) => ({ p, i }))
  .sort((a, b) => {
    if (a.p.date !== b.p.date) return a.p.date < b.p.date ? 1 : -1;
    const ca = String(a.p.createdAt || ""), cb = String(b.p.createdAt || "");
    if (ca !== cb) return ca < cb ? 1 : -1;
    return a.i - b.i;
  })
  .map(({ p }) => {
    const out = { ...p, readingTime: readingTimeFor(p) };
    /* Srcset da capa local (caminhos relativos à raiz) para os cards da home,
       já com o teto de 640w (o card nunca pede 1280w). */
    const cs = localCoverSrcset(p.cover, "");
    if (cs) out.coverSrcset = cs;
    return out;
  });

const thumb = (id, size = "hqdefault") => `https://i.ytimg.com/vi/${id}/${size}.jpg`;
const watch = (id) => `https://www.youtube.com/watch?v=${id}`;

/* ---------- srcset de imagens (evita baixar 1280px para um slot pequeno) ----
   mqdefault (320w), hqdefault (480w) e sddefault (640w) existem para todo vídeo
   público do YouTube e são o TETO de todo srcset do site (cards, hero e figura
   do artigo): o slot de exibição nunca passa de ~640px CSS, e em telas densas
   (DPR 2,6 × 372px ≈ 970px) o navegador escolheria maxresdefault (1280w,
   250–380 KB) sem ganho visível para o tamanho exibido — as variantes 4:3 são
   cortadas para 16:9 por aspect-ratio + object-fit:cover no CSS. Nunca colocar
   variante inexistente no srcset (seria 404 na imagem escolhida). O
   maxresdefault segue apenas no og:image (prévia social, não é carregada pela
   página). */
const THUMB_WIDTHS = { mqdefault: 320, hqdefault: 480, sddefault: 640 };
function thumbSrcset(id) {
  return ["mqdefault", "hqdefault", "sddefault"]
    .map((v) => `${thumb(id, v)} ${THUMB_WIDTHS[v]}w`)
    .join(", ");
}
/* Tamanhos de exibição declarados (css/blog.css): cards 3/2/1 colunas. */
const CARD_MEDIA_SIZES = "(min-width:921px) calc((min(1180px, 100vw - 2.5rem) - 2.8rem) / 3), (min-width:681px) calc((100vw - 3.7rem) / 2), calc(100vw - 2.5rem)";
/* A figura do artigo ocupa o container inteiro (min(1180px, viewport - 40px)). */
const FIGURE_SIZES = "min(1180px, calc(100vw - 2.5rem))";
/* Capa própria do site (assets/covers/*.jpg): variantes -320/-480/-640 geradas
   ao lado do original; entram no srcset só se o arquivo existe. O prefixo
   diferencia o contexto ("../" para páginas em posts/, vazio para a home).
   Sem 1280w: o teto de 640w vale para todo srcset — o original só fica no src,
   como fallback para navegadores sem srcset. */
function localCoverSrcset(cover, prefix) {
  if (!cover || !cover.endsWith(".jpg")) return "";
  const parts = [];
  for (const w of [320, 480, 640]) {
    const f = path.join(ROOT, cover.replace(/\.jpg$/, `-${w}.jpg`));
    if (fs.existsSync(f)) parts.push(`${prefix}${cover.replace(/\.jpg$/, `-${w}.jpg`)} ${w}w`);
  }
  return parts.length ? parts.join(", ") : "";
}

/* Botão de download oficial (só quando o artigo tem `download` com link https
   do projeto — ex.: release no GitHub). Nunca usar para ROM/ISO/APK pirata. */
const DL_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-5-5m5 5 5-5M4 21h16"/></svg>`;
function downloadBtn(post, cls) {
  if (!post.download) return "";
  return `<a class="${cls}" href="${esc(post.download.url)}" target="_blank" rel="noopener">${DL_ICON}${esc(post.download.label || "Baixar")}</a>`;
}
function downloadBox(post) {
  const d = post.download;
  if (!d) return "";
  const src = d.sourceUrl
    ? `<a class="btn" href="${esc(d.sourceUrl)}" target="_blank" rel="noopener">${esc(d.sourceLabel || "Código-fonte")}</a>`
    : "";
  const meta = d.version ? `<p class="download-meta"><span>${esc(d.version)}</span>${d.sourceUrl ? "<span>fonte oficial: repositório do projeto</span>" : ""}</p>` : "";
  return `<div class="download-box">
          <p class="download-title">Download oficial</p>
          <p>${esc(d.note || "")}</p>
          <div class="download-actions">${downloadBtn(post, "btn btn-red")}${src}</div>
          ${meta}
        </div>`;
}

function coverFor(post) {
  /* Capa própria do site (assets/covers/...) tem prioridade sobre a thumbnail.
     src = original (fallback para navegadores sem srcset); o srcset para no
     640w — mesmo slot LCP da home e dos related cards. */
  if (post.cover) return { src: `../${post.cover}`, w: 1280, h: 720, alt: `Capa do artigo ${post.title}`, srcset: localCoverSrcset(post.cover, "../") };
  /* Sem vídeo correspondente não há foto: a página vai só com título e texto. */
  return post.videoId
    ? { src: thumb(post.videoId, "sddefault"), w: 1280, h: 720, alt: `Capa do vídeo ${post.title}, no YouTube`, srcset: thumbSrcset(post.videoId) }
    : null;
}
/* OG dos artigos-guia (sem vídeo próprio): thumbnail real de um vídeo relacionado. */
const OG_FALLBACK_VIDEO = {
  "machlator-vs-lemon-vs-bachata": "HQPyiaoV83Y",
  "meu-snapdragon-roda": "zvUGD0IX828",
  "android-ports-br-comunidade": "yyfJD56A_Tc"
};
function ogImageFor(post) {
  if (post.cover && BASE) return `${BASE}/${post.cover}`;
  if (post.videoId) return thumb(post.videoId, "maxresdefault");
  const fallbackId = OG_FALLBACK_VIDEO[post.slug];
  return fallbackId ? thumb(fallbackId, "maxresdefault") : thumb("zvUGD0IX828", "maxresdefault");
}
function canonicalFor(post) {
  return BASE ? `${BASE}/posts/${post.slug}.html` : `../posts/${post.slug}.html`;
}

/* Linha de compartilhar (topo e rodapé do artigo, mesmo visual v1).
   WhatsApp/Telegram com href real no HTML (funciona sem JS; o js/page.js
   só ajusta para a URL atual da página). O botão nativo nasce oculto e o
   js/page.js só o mostra quando navigator.share existe. */
function shareRow(post, canonical, top) {
  const shareUrl = canonical;
  const wa = `https://wa.me/?text=${encodeURIComponent(`${post.title} ${shareUrl}`)}`;
  const tg = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(post.title)}`;
  return `<div class="share-box${top ? " share-top" : ""}" data-share-box${top ? " data-share-top" : ""}>
          <div class="share-row">
            <button class="btn btn-ghost btn-small" type="button" data-share-native hidden>Compartilhar</button>
            <a class="btn btn-whats btn-small" data-share="whatsapp" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>
            <a class="btn btn-telegram btn-small" data-share="telegram" href="${esc(tg)}" target="_blank" rel="noopener">Telegram</a>
            <button class="btn btn-ghost btn-small" type="button" data-copy>Copiar link</button>
          </div>
          <p class="share-feedback" data-share-feedback aria-live="polite"></p>
          <noscript><p class="share-feedback">Ative o JavaScript para copiar o link, ou copie o endereço desta página manualmente.</p></noscript>
        </div>`;
}

function renderBlock(b) {
  if (!b) return "";
  switch (b.t) {
    case "h2":
      return `<h2>${esc(b.text)}</h2>`;
    case "h3":
      return `<h3>${esc(b.text)}</h3>`;
    case "p":
      return `<p>${esc(b.text)}</p>`;
    case "ul":
      return `<ul>${(b.items || []).map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
    case "ol":
      return `<ol>${(b.items || []).map((i) => `<li>${esc(i)}</li>`).join("")}</ol>`;
    case "quote":
      return `<blockquote><p>${esc(b.text)}</p>${b.cite ? `<cite>— ${esc(b.cite)}</cite>` : ""}</blockquote>`;
    case "note": {
      const cls = b.variant === "info" ? "callout callout-info" : "callout";
      const title = b.title ? `<strong>${esc(b.title)}: </strong>` : "";
      return `<div class="${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg><div>${title}${esc(b.text)}</div></div>`;
    }
    case "table": {
      const head = (b.head || []).map((h) => `<th scope="col">${esc(h)}</th>`).join("");
      const rows = (b.rows || [])
        .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
        .join("");
      return `<div class="table-wrap"><table><caption>${esc(b.caption || "")}</caption><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    case "proscons": {
      const li = (arr) => (arr || []).map((i) => `<li>${esc(i)}</li>`).join("");
      return `<div class="proscons"><div class="proscons-box pros"><h3>Pontos fortes</h3><ul>${li(b.pros)}</ul></div><div class="proscons-box cons"><h3>Pontos de atenção</h3><ul>${li(b.cons)}</ul></div></div>`;
    }
    case "faq": {
      const items = (b.items || [])
        .map((it) => `<dt>${esc(it.q)}</dt><dd>${esc(it.a)}</dd>`)
        .join("");
      return `<dl class="faq-list">${items}</dl>`;
    }
    case "links": {
      return (b.items || [])
        .map((it) => {
          const desc = it.desc ? ` — ${esc(it.desc)}` : "";
          const url = it.url || "";
          if (/^https:\/\//i.test(url)) {
            return `<p><a href="${esc(url)}" target="_blank" rel="noopener">${esc(it.label)}</a>${desc}</p>`;
          }
          /* Link interno relativo às páginas em posts/ (ex.: outro artigo, ../index.html#catalogo) */
          if (/^[\w./-]+(\.html)(#[\w-]*)?$/.test(url) && !url.startsWith("//")) {
            return `<p><a href="${esc(url)}">${esc(it.label)}</a>${desc}</p>`;
          }
          return `<p><strong>${esc(it.label)}</strong>${desc}</p>`;
        })
        .join("");
    }
    default:
      return b.text ? `<p>${esc(b.text)}</p>` : "";
  }
}

function badge(key) {
  const c = CATEGORIES[key] || { label: key, badge: "" };
  return `<span class="post-cat">${esc(c.label)}</span>`;
}

function relatedFor(post) {
  const cats = post.categories || [];
  const same = POSTS.filter((p) => p.slug !== post.slug && (p.categories || []).some((c) => cats.includes(c)));
  const rest = POSTS.filter((p) => p.slug !== post.slug && !same.includes(p));
  return [...same, ...rest].slice(0, 3);
}

function relatedCard(p) {
  const cover = coverFor(p);
  const srcsetAttr = cover && cover.srcset
    ? ` srcset="${esc(cover.srcset)}" sizes="${esc(CARD_MEDIA_SIZES)}"`
    : "";
  const media = cover
    ? `<div class="card-media"><img src="${esc(cover.src)}"${srcsetAttr} width="${cover.w}" height="${cover.h}" loading="lazy" decoding="async" alt=""></div>`
    : "";
  return `<article class="card">
    ${media}
    <div class="card-body">
      <h3><a href="../posts/${encodeURIComponent(p.slug)}.html">${esc(p.title)}</a></h3>
      <p class="card-summary">${esc(p.summary)}</p>
      <div class="card-foot"><a class="btn btn-yellow btn-small" href="../posts/${encodeURIComponent(p.slug)}.html" aria-label="Ler artigo: ${esc(p.title)}">Ler artigo</a></div>
    </div>
  </article>`;
}

/* Botão de busca global (o js/search.js liga o clique; o markup é estático
   para não haver layout shift). Mesmo bloco existe em index/configuracoes/post.html. */
const SEARCH_BTN = `<button class="search-open" type="button" data-search-open aria-haspopup="dialog" aria-label="Buscar no site (Ctrl K)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <span class="search-open-label">Buscar</span>
        <kbd class="search-open-kbd" aria-hidden="true">Ctrl K</kbd>
      </button>`;

function header() {
  return `<header class="site-header">
    <div class="container header-inner">
      <a class="logo" href="../index.html">
        <span class="logo-mark" aria-hidden="true">H</span>
        <span class="logo-text">Hail Games</span>
      </a>
      <nav class="main-nav" aria-label="Navegação principal">
        <a href="../index.html#inicio">Início</a>
        <a href="../index.html#artigos">Artigos</a>
        <a href="../index.html#catalogo">Jogos testados</a>
        <a href="../index.html#sobre">Sobre</a>
        <a class="btn-nav-yt" href="https://youtube.com/@hail-games1" target="_blank" rel="noopener">YouTube</a>
      </nav>
      ${SEARCH_BTN}
      <button class="menu-toggle" type="button" data-menu-toggle aria-expanded="false" aria-controls="menu-mobile" aria-label="Abrir menu">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
      </button>
    </div>
    <nav class="mobile-nav" id="menu-mobile" data-mobile-nav aria-label="Menu móvel">
      <a href="../index.html#inicio">Início</a>
      <a href="../index.html#artigos">Artigos</a>
      <a href="../index.html#catalogo">Jogos testados</a>
      <a href="../index.html#sobre">Sobre</a>
      <a href="https://youtube.com/@hail-games1" target="_blank" rel="noopener">YouTube (@hail-games1)</a>
    </nav>
  </header>`;
}

function footer(year) {
  return `<footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div>
          <a class="logo" href="../index.html">
            <span class="logo-mark" aria-hidden="true">H</span>
            <span class="logo-text">Hail Games</span>
          </a>
          <p>Testes de jogos de console e PC no celular, feitos por diversão e documentados com honestidade. As imagens são as capas públicas dos vídeos no YouTube.</p>
        </div>
        <nav aria-label="Links do site">
          <h3>Navegação</h3>
          <ul class="footer-links">
            <li><a href="../index.html">Início</a></li>
            <li><a href="../index.html#artigos">Artigos</a></li>
            <li><a href="../index.html#catalogo">Jogos testados</a></li>
            <li><a href="../index.html#sobre">Sobre</a></li>
            <li><a href="../configuracoes.html">Configurações</a></li>
          </ul>
        </nav>
        <nav aria-label="Comunidades e canal">
          <h3>Comunidade</h3>
          <ul class="footer-links">
            <li><a href="https://youtube.com/@hail-games1" target="_blank" rel="noopener">YouTube (@hail-games1)</a></li>
            <li><a href="https://t.me/hailGamesCanal" target="_blank" rel="noopener">Telegram (@hailGamesCanal)</a></li>
            <li><a href="https://whatsapp.com/channel/0029Vb91CM20wajtfHygh30q" target="_blank" rel="noopener">WhatsApp (Android Ports BR)</a></li>
          </ul>
        </nav>
      </div>
      <p class="nye-greet-line nye-greet footer-greet" data-nye-greet${NYE_GREET.on ? "" : " hidden"}>${NYE_GREET.text}</p>
      <div class="footer-bottom">
        <span>© <span data-year>${year}</span> Hail Games (no ar desde 27/12/2026).</span>
        <span>Marcas e jogos citados pertencem aos seus respectivos donos. Este site não distribui jogos, ROMs ou APKs.</span>
      </div>
    </div>
  </footer>`;
}

const year = new Date().getFullYear();
/* Greeting de ano novo (janela 26/12–06/01, a mesma de js/nye.js e js/prefs.js):
   quando a build cai na janela, o <p data-nye-greet> nasce VISÍVEL com o texto
   que o nye.js escreveria (mês 0 → ano corrente; caso contrário, ano + 1) — o
   primeiro paint já tem o layout final, sem CLS. Fora da janela nasce hidden
   e o js/prefs.js (head) + css/paper.css escondem antes do paint (?nye=1 é
   prévia: aí o desocultar pós-paint só afeta o modo de prévia). */
const NYE_GREET = (() => {
  const now = new Date();
  const on = (now.getMonth() === 11 && now.getDate() >= 26) ||
    (now.getMonth() === 0 && now.getDate() <= 6);
  const greetYear = now.getMonth() === 0 ? now.getFullYear() : now.getFullYear() + 1;
  return { on, text: on ? `Boas entradas ${greetYear}` : "" };
})();
const outDir = path.join(ROOT, "posts");
fs.mkdirSync(outDir, { recursive: true });

const written = new Set();
for (const post of POSTS) {
  if (!SLUG_RE.test(post.slug)) throw new Error(`Slug inválido: ${post.slug}`);
  const canonical = canonicalFor(post);
  const ogImage = ogImageFor(post);
  const cover = coverFor(post);
  const title = `${post.title} — Hail Games`;
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.summary,
    datePublished: post.date,
    ...(post.updatedAt ? { dateModified: String(post.updatedAt).slice(0, 10) } : {}),
    inLanguage: "pt-BR",
    mainEntityOfPage: canonical,
    image: ogImage,
    author: { "@type": "Organization", name: "Hail Games", url: "https://youtube.com/@hail-games1" },
    publisher: { "@type": "Organization", name: "Hail Games", url: "https://youtube.com/@hail-games1" }
  };
  const dateFmt = new Date(post.date + "T12:00:00").toLocaleDateString("pt-BR", {
    day: "2-digit", month: "short", year: "numeric"
  });
  const badges = (post.categories || []).map(badge).join("");
  const bodyHtml = (post.body || []).map(renderBlock).join("\n");
  const faq = Array.isArray(post.faq) ? post.faq.filter((it) => it && it.q && it.a) : [];
  const faqHtml = faq.length
    ? `<h2>Perguntas frequentes</h2>\n        <dl class="faq-list">${faq
        .map((it) => `<dt>${esc(it.q)}</dt><dd>${esc(it.a)}</dd>`)
        .join("")}</dl>`
    : "";
  const tags = (post.tags || []).length
    ? `<div class="tag-list" aria-label="Tags do artigo">${post.tags.map((t) => `<span class="tag-chip">${esc(t)}</span>`).join("")}</div>`
    : "";
  const watchBtn = post.videoId
    ? `<a class="btn${post.download ? "" : " btn-red"}" href="${watch(post.videoId)}" target="_blank" rel="noopener">Assistir ao vídeo no YouTube</a>`
    : "";
  const asideTitle = post.videoId ? "Assistir ao teste" : "Acompanhar o canal";
  const asideText = post.videoId
    ? "Esse teste está no YouTube do Hail Games. O vídeo mostra o jogo rodando no celular."
    : "Guia escrito a partir dos testes do canal — sem vídeo único correspondente.";

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(post.summary)}">
  <link rel="canonical" href="${esc(canonical)}">
  <meta name="theme-color" content="#FFFFFF">
  <meta property="og:type" content="article">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:site_name" content="Hail Games">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(post.summary)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="${esc(ogImage)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(post.summary)}">
  <meta name="twitter:image" content="${esc(ogImage)}">
  <link rel="icon" type="image/png" sizes="32x32" href="../favicon-32.png">
  <link rel="icon" type="image/png" sizes="16x16" href="../favicon-16.png">
  <link rel="icon" type="image/png" sizes="48x48" href="../favicon.ico">
  <link rel="apple-touch-icon" sizes="180x180" href="../apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <!-- LCP: figura do post vem de i.ytimg.com acima do dobramento (fetchpriority=high);
       o preconnect aquece a conexão desde o parse do <head>. crossorigin omitido:
       <img> é requisição sem CORS (pool de conexões separado). -->
  <link rel="preconnect" href="https://i.ytimg.com">
  <!-- Preload das fontes do primeiro paint (evita swap pós-paint = CLS).
       Anton e Archivo são variáveis: um woff2 cobre todos os pesos. -->
  <link rel="preload" as="font" type="font/woff2" href="https://fonts.gstatic.com/s/anton/v27/1Ptgg87LROyAm3Kz-C8.woff2" crossorigin>
  <link rel="preload" as="font" type="font/woff2" href="https://fonts.gstatic.com/s/archivo/v25/k3kPo8UDI-1M0wlSV9XAw6lQkqWY8Q82sLydOxI.woff2" crossorigin>
  <!-- CSS de fontes fora da cadeia de renderização (display=swap já evita texto invisível). -->
  <link rel="preload" as="font" type="font/woff2" href="https://fonts.gstatic.com/s/newsreader/v26/cY9AfjOCX1hbuyalUrK4397yjA.woff2" crossorigin>
  <link rel="preload" as="style" href="https://fonts.googleapis.com/css2?family=Anton&family=Archivo:wght@400;500;600;700;800&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&display=swap">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=Archivo:wght@400;500;600;700;800&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&display=swap" media="print" onload="this.media='all'">
  <noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=Archivo:wght@400;500;600;700;800&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&display=swap"></noscript>
  <link rel="stylesheet" href="../css/style.css">
  <link rel="stylesheet" href="../css/paper.css">
  <link rel="stylesheet" href="../css/blog.css">
  <link rel="stylesheet" href="../css/search.css">
  <script src="../js/prefs.js"></script>
  <script type="application/ld+json">${JSON.stringify(ld).replaceAll("<", "\\u003c")}</script>
</head>
<body class="paper-page">
  <a class="skip-link" href="#conteudo-artigo">Ir para o conteúdo do artigo</a>
  ${header()}
  <main id="conteudo-artigo" tabindex="-1">
    <div class="container post-hero">
      <nav class="breadcrumb" aria-label="Caminho de navegação">
        <a href="../index.html">Início</a> <span class="crumb-sep" aria-hidden="true">›</span>
        <a href="../index.html#artigos">Artigos</a> <span class="crumb-sep" aria-hidden="true">›</span>
        <span aria-current="page">${esc(post.title)}</span>
      </nav>
      <div class="badge-row post-badges">${badges}</div>
      <h1 class="post-title">${esc(post.title)}</h1>
      <div class="post-meta">
        <span>Publicado em <time datetime="${esc(post.date)}">${esc(dateFmt)}</time></span>
        <span>Por Hail Games</span>
        <span>${post.readingTime} min de leitura</span>
      </div>
      ${post.download || post.videoId ? `<div class="post-actions">
        ${downloadBtn(post, "btn btn-red")}
        ${post.videoId ? `<a class="btn" href="${watch(post.videoId)}" target="_blank" rel="noopener">Assistir ao teste no YouTube</a>` : ""}
      </div>` : ""}
      ${shareRow(post, canonical, true)}
      ${cover ? `<figure class="post-figure">
        <img src="${esc(cover.src)}"${cover.srcset ? ` srcset="${esc(cover.srcset)}" sizes="${esc(FIGURE_SIZES)}"` : ""} width="${cover.w}" height="${cover.h}" fetchpriority="high" decoding="async" alt="${esc(cover.alt)}">
      </figure>` : ""}
    </div>
    <div class="container post-layout">
      <article class="article-body" aria-label="Texto do artigo">
        <p class="lead-box">${esc(post.lead || post.summary)}</p>
        ${downloadBox(post)}
        ${bodyHtml}
        ${faqHtml}
        ${tags}
      </article>
      <aside class="post-aside" aria-label="Compartilhar e canal">
        <div class="aside-card">
          <h3>${asideTitle}</h3>
          <p>${asideText}</p>
          ${downloadBtn(post, "btn btn-red")}
          ${watchBtn}
          <a class="btn btn-red" href="https://youtube.com/@hail-games1" target="_blank" rel="noopener">Canal (@hail-games1)</a>
          <a class="btn btn-telegram" href="https://t.me/hailGamesCanal" target="_blank" rel="noopener">Telegram</a>
          <a class="btn btn-whats" href="https://whatsapp.com/channel/0029Vb91CM20wajtfHygh30q" target="_blank" rel="noopener">Android Ports BR</a>
        </div>
        <div class="aside-card">
          <h3>Compartilhar</h3>
          ${shareRow(post, canonical, false)}
        </div>
      </aside>
    </div>
    <section class="container related-grid" aria-labelledby="titulo-relacionados">
      <div class="section-head">
        <h2 id="titulo-relacionados">Artigos relacionados</h2>
      </div>
      <div class="grid grid-3">${relatedFor(post).map(relatedCard).join("")}</div>
    </section>
  </main>
  ${footer(year)}
  <nav class="bottom-nav" aria-label="Navegação inferior">
    <a class="bottom-nav-item" href="../index.html" aria-current="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/></svg>
      <span>Início</span>
    </a>
    <a class="bottom-nav-item" href="../configuracoes.html">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h2.8M11.2 6H20M4 12h8.8M17.2 12H20M4 18h.8M9.2 18H20"/><circle cx="9" cy="6" r="2.2"/><circle cx="15" cy="12" r="2.2"/><circle cx="7" cy="18" r="2.2"/></svg>
      <span>Configurações</span>
    </a>
  </nav>

  <script src="../js/helpers.js"></script>
  <script src="../js/posts-data.js"></script>
  <script src="../js/catalog-data.js"></script>
  <script src="../js/supabase-data.js"></script>
  <script src="../js/page.js"></script>
  <script src="../js/search.js"></script>
  <script src="../js/nye.js"></script>
  <script src="../js/analytics.js"></script>
<script type="text/javascript">
    var app_url = 'https://linkmonetizado.com/';
    var app_api_token = 'bf8bcb68b540cf2eeb68ce00f3cf8d2d9af3ca10';
    var app_advert = 3;
    var app_domains = ["github.com"];
</script>
<script src='//linkmonetizado.com/js/full-page-script.js'></script>
</body>
</html>
`;
  const file = path.join(outDir, `${post.slug}.html`);
  fs.writeFileSync(file, html);
  written.add(`${post.slug}.html`);
  console.log(`gerado posts/${post.slug}.html (${html.length} bytes)`);
}

/* Remove HTML de artigos que saíram do ar (excluídos ou salvos como rascunho). */
let removed = 0;
for (const name of fs.readdirSync(outDir)) {
  if (!name.endsWith(".html")) continue;
  if (!written.has(name)) {
    fs.unlinkSync(path.join(outDir, name));
    removed++;
    console.log(`removido posts/${name} (não está mais publicado)`);
  }
}

/* js/posts-data.js: só publicados, já com readingTime calculado. Escrita atômica. */
const jsFile = path.join(ROOT, "js", "posts-data.js");
const jsBody = `/* Hail Games — GERADO por scripts/generate-posts.mjs a partir de data/posts.json.
   Não edite à mão: altere pelo painel admin (ou data/posts.json) e rode o gerador.
   Contém somente artigos com status "published" (rascunhos não vão ao ar). */
window.HAIL_POSTS = ${JSON.stringify(POSTS, null, 2)};
`;
const jsTmp = `${jsFile}.tmp-${process.pid}`;
fs.writeFileSync(jsTmp, jsBody);
fs.renameSync(jsTmp, jsFile);

/* sitemap.xml + robots.txt (só com base absoluta: URL de sitemap é absoluta). */
if (BASE) {
  const lastmod = POSTS.reduce((m, p) => {
    const d = String(p.updatedAt || p.date || "").slice(0, 10);
    return d > m ? d : m;
  }, "");
  const urls = [
    { loc: `${BASE}/`, lastmod },
    ...POSTS.map((p) => ({
      loc: `${BASE}/posts/${p.slug}.html`,
      lastmod: String(p.updatedAt || p.date || "").slice(0, 10)
    }))
  ];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${esc(u.lastmod)}</lastmod></url>`).join("\n")}\n</urlset>\n`;
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemap);
  fs.writeFileSync(path.join(ROOT, "robots.txt"),
    `User-agent: *\nAllow: /\nDisallow: /configuracoes.html\n\nSitemap: ${BASE}/sitemap.xml\n`);
  console.log(`sitemap.xml (${urls.length} URLs) + robots.txt gerados para ${BASE}`);
}

console.log(`OK: ${POSTS.length} artigos publicados gerados, js/posts-data.js atualizado (${jsBody.length} bytes), ${removed} HTML(s) removido(s)${BASE ? ` (base ${BASE})` : " (canonical relativo)"}`);
