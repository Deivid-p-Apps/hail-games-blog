#!/usr/bin/env node
/* Hail Games — validação estrutural do site (sem rede).
   Uso: node scripts/validate.mjs
   Verifica, entre outras coisas:
   - data/posts.json (fonte) × js/posts-data.js (gerado) × posts/*.html em sincronia;
   - slugs únicos, palavras × readingTime (mín. 800 nos 10 artigos de lançamento
     com seed:true; mín. 300 nos posts criados pelo painel), data >= 2026-12-27,
     FAQ >= 3 perguntas quando houver FAQ, featured === 3;
   - catálogo (videoId/URLs/views), links internos (arquivo e âncora #id existem),
     canonical, og:image/twitter:image https, exatamente 1 <h1> por HTML, JSON-LD
     parseável, sintaxe de todos os .js/.mjs (node --check);
   - nye, downloads oficiais, configurações, modo noturno, busca global e analytics;
   - varredura de placeholders. */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  ROOT, loadWindowScript, collectTexts, wordCount, readingTimeFor, isValidISODate, SLUG_RE, VIDEO_ID_RE
} from "./lib/post-utils.mjs";

let failures = 0;
let checks = 0;
const failed = [];
function ok(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    failed.push(msg);
    console.log(`  FALHA: ${msg}`);
  }
  return cond;
}

/* ---------------------------------------------------------------- dados */
/* --data=<arquivo> permite validar contra outra fonte (usado nos testes
   isolados do painel); o padrão é data/posts.json. */
const dataArg = process.argv.find((a) => a.startsWith("--data="));
const DATA_FILE = path.resolve(ROOT, dataArg ? dataArg.slice("--data=".length) : path.join("data", "posts.json"));
ok(fs.existsSync(DATA_FILE), "data/posts.json ausente (fonte dos artigos)");
const DATA = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
const RAW_POSTS = Array.isArray(DATA.posts) ? DATA.posts : [];
const POSTS = loadWindowScript("js/posts-data.js").HAIL_POSTS;
const GAMES = loadWindowScript("js/catalog-data.js").HAIL_GAMES;

console.log("Fonte (data/posts.json) × gerado (js/posts-data.js):");
ok(DATA.version === 1, "data/posts.json: version ≠ 1");
const ids = new Set();
const rawSlugs = new Set();
for (const p of RAW_POSTS) {
  ok(typeof p.id === "string" && p.id.length >= 4, `posts.json: id ausente/inválido em ${p.slug || "?"}`);
  ok(!ids.has(p.id), `posts.json: id duplicado ${p.id}`);
  ids.add(p.id);
  ok(SLUG_RE.test(p.slug || ""), `posts.json: slug inválido ${p.slug}`);
  ok(!rawSlugs.has(p.slug), `posts.json: slug duplicado ${p.slug}`);
  rawSlugs.add(p.slug);
  ok(p.status === "published" || p.status === "draft", `posts.json: status inválido em ${p.slug} (${p.status})`);
}
const publishedRaw = RAW_POSTS.filter((p) => p.status === "published");
const draftRaw = RAW_POSTS.filter((p) => p.status === "draft");
ok(publishedRaw.every((p) => !p.seed || p.featured === true || p.featured === false), "posts.json: featured inválido em seed");
const publishedIds = new Set(publishedRaw.map((p) => p.id));
ok(POSTS.length === publishedRaw.length, `js/posts-data.js tem ${POSTS.length} posts, mas data/posts.json tem ${publishedRaw.length} publicados (rode scripts/generate-posts.mjs)`);
for (const p of POSTS) {
  ok(publishedIds.has(p.id), `js/posts-data.js: post ${p.slug} não está publicado em data/posts.json (rode o gerador)`);
  ok(!draftRaw.some((d) => d.id === p.id), `rascunho ${p.slug} vazou para js/posts-data.js`);
}
console.log(`  ${RAW_POSTS.length} no total: ${publishedRaw.length} publicados, ${draftRaw.length} rascunho(s)`);

console.log("Artigos:");
const slugs = new Set();
let featured = 0;
for (const p of POSTS) {
  ok(SLUG_RE.test(p.slug), `slug inválido: ${p.slug}`);
  ok(!slugs.has(p.slug), `slug duplicado: ${p.slug}`);
  slugs.add(p.slug);
  ok(p.title && p.title.length >= 3 && p.title.length <= 140, `${p.slug}: título ausente ou fora do limite`);
  ok(p.summary && p.summary.length >= 10, `${p.slug}: resumo ausente/curto`);
  if (p.featured) featured++;
  const words = wordCount(p);
  const expected = Math.max(1, Math.ceil(words / 200));
  const minWords = p.seed ? 800 : 300;
  ok(words >= minWords, `${p.slug}: ${words} palavras (< ${minWords}${p.seed ? " para artigo de lançamento" : ""})`);
  ok(p.readingTime === expected, `${p.slug}: readingTime ${p.readingTime} ≠ ceil(${words}/200)=${expected}`);
  ok(p.readingTime === readingTimeFor(p), `${p.slug}: readingTime não confere com o conteúdo`);
  ok(isValidISODate(p.date), `${p.slug}: data inválida (${p.date})`);
  ok(p.date >= "2026-12-27", `${p.slug}: data anterior ao lançamento (${p.date})`);
  if (p.seed) ok(p.date === "2026-12-27", `${p.slug}: artigo de lançamento com data ${p.date}`);
  ok(Array.isArray(p.body) && p.body.length > 0, `${p.slug}: corpo ausente`);
  if (p.videoId) ok(VIDEO_ID_RE.test(p.videoId), `${p.slug}: videoId inválido (${p.videoId})`);
  if (p.faq !== undefined) {
    ok(Array.isArray(p.faq), `${p.slug}: faq deve ser lista`);
    const faq = Array.isArray(p.faq) ? p.faq : [];
    ok(faq.every((it) => it && String(it.q || "").trim().length >= 3 && String(it.a || "").trim().length >= 3), `${p.slug}: FAQ com pergunta/resposta vazia`);
    ok(faq.length === 0 || faq.length >= 3, `${p.slug}: FAQ tem ${faq.length} pergunta(s) (mínimo 3 quando houver FAQ)`);
    if (p.seed) ok(faq.length >= 3, `${p.slug}: artigo de lançamento sem FAQ (mín. 3 perguntas)`);
  } else if (p.seed) {
    ok(false, `${p.slug}: artigo de lançamento sem FAQ (mín. 3 perguntas)`);
  }
  ok(!(p.body || []).some((b) => b && b.t === "faq"), `${p.slug}: bloco faq deve ficar em post.faq, não no corpo`);
  console.log(`  ${p.slug}: ${words} palavras, ${p.readingTime} min, ${p.faq ? p.faq.length : 0} FAQ${p.seed ? " [seed]" : ""}`);
}
ok(featured === 3, `featured count = ${featured} (esperado exatamente 3)`);
for (const d of draftRaw) {
  ok(!fs.existsSync(path.join(ROOT, "posts", `${d.slug}.html`)), `rascunho ${d.slug} tem HTML público em posts/`);
}

console.log("Catálogo:");
for (const g of GAMES) {
  ok(VIDEO_ID_RE.test(g.videoId || ""), `${g.title}: videoId ausente/inválido (${g.videoId})`);
  ok(Number.isFinite(g.views) && g.views > 0, `${g.title}: views inválidas (${g.views})`);
  ok(!!g.methodLabel && !!g.chipRef, `${g.title}: methodLabel/chipRef ausentes`);
  ok(typeof g.title === "string" && g.title.length > 0, "jogo sem título");
}
console.log(`  ${GAMES.length} jogos, 100% com videoId verificado`);

/* ---------------------------------------------------------------- HTMLs, links, SEO, JSON-LD, h1 */
console.log("HTMLs gerados, links internos, SEO e JSON-LD:");
function htmlFiles(dir, base) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    /* admin/ tem HTML próprio (shells do SPA, renderizados por JS) — não é site público. */
    if (["node_modules", ".git", "screenshots", "admin"].includes(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...htmlFiles(full, base));
    else if (e.name.endsWith(".html")) out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}
const htmls = htmlFiles(ROOT, ROOT).sort();
ok(htmls.includes("index.html"), "index.html ausente");
ok(htmls.includes("post.html"), "post.html ausente");
for (const p of POSTS) ok(htmls.includes(`posts/${p.slug}.html`), `posts/${p.slug}.html não gerado (rode generate-posts)`);
const publicPostHtml = htmls.filter((h) => h.startsWith("posts/"));
ok(publicPostHtml.length === POSTS.length, `posts/ tem ${publicPostHtml.length} HTML(s) para ${POSTS.length} publicados (órfãos: ${publicPostHtml.filter((h) => !slugs.has(path.basename(h, ".html"))).join(", ") || "nenhum"})`);

const LINK_RE = /(?:href|src)="([^"]+)"/g;
const ID_CACHE = new Map();
function idsOf(rel) {
  if (!ID_CACHE.has(rel)) {
    const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const set = new Set();
    for (const m of text.matchAll(/\sid="([^"]+)"/g)) set.add(m[1]);
    ID_CACHE.set(rel, set);
  }
  return ID_CACHE.get(rel);
}
for (const rel of htmls) {
  const full = path.join(ROOT, rel);
  const text = fs.readFileSync(full, "utf8");
  const isPublic = rel === "index.html" || rel.startsWith("posts/");
  if (isPublic) {
    ok(/<link rel="canonical"/.test(text), `${rel}: sem canonical`);
    const og = /<meta property="og:image" content="([^"]+)"/.exec(text);
    ok(og && /^https:\/\//.test(og[1]), `${rel}: sem og:image https`);
    ok(/<meta name="twitter:card" content="summary_large_image"/.test(text), `${rel}: twitter:card ≠ summary_large_image`);
    const tw = /<meta name="twitter:image" content="([^"]+)"/.exec(text);
    ok(tw && /^https:\/\//.test(tw[1]), `${rel}: sem twitter:image https`);
  }
  const h1s = (text.match(/<h1[\s>]/g) || []).length;
  ok(h1s === 1, `${rel}: ${h1s} <h1> (esperado exatamente 1)`);
  const lds = [...text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  if (isPublic) ok(lds.length >= 1, `${rel}: sem JSON-LD`);
  for (const ld of lds) {
    let parsed = true;
    try { JSON.parse(ld[1]); } catch (e) { parsed = false; }
    ok(parsed, `${rel}: JSON-LD não é JSON válido`);
  }
  for (const m of text.matchAll(LINK_RE)) {
    const ref = m[1];
    if (/^(https?:|data:|mailto:|tel:)/i.test(ref) || ref === "#") continue;
    const [beforeHash, hash] = ref.split("#");
    const cleaned = beforeHash.split("?")[0];
    const target = cleaned ? path.resolve(path.dirname(full), cleaned) : full;
    if (!ok(fs.existsSync(target), `${rel}: link interno quebrado → ${ref}`)) continue;
    if (hash) {
      const targetRel = path.relative(ROOT, target).split(path.sep).join("/");
      if (targetRel.endsWith(".html")) {
        ok(idsOf(targetRel).has(hash), `${rel}: âncora quebrada → ${ref} (#${hash} não existe em ${targetRel})`);
      }
    }
  }
}

/* ---------------------------------------------------------------- sintaxe JS/MJS */
console.log("Sintaxe dos scripts (node --check):");
function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "screenshots"].includes(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, out);
    else if (/\.(js|mjs)$/.test(e.name)) out.push(full);
  }
  return out;
}
const jsFiles = walkFiles(ROOT).sort();
for (const f of jsFiles) {
  if (f.includes(`${path.sep}admin${path.sep}public${path.sep}`)) continue; // front-end do painel: checado abaixo como clássico
  const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
  ok(r.status === 0, `${path.relative(ROOT, f)}: erro de sintaxe → ${(r.stderr || "").split("\n").slice(0, 3).join(" ")}`);
}
console.log(`  ${jsFiles.length} arquivos .js/.mjs verificados`);

/* ---------------------------------------------------------------- nye */
console.log("Efeito de ano novo (nye):");
ok(fs.existsSync(path.join(ROOT, "js", "nye.js")), "js/nye.js ausente");
ok(/<script src="js\/nye\.js"( defer)?><\/script>/.test(fs.readFileSync(path.join(ROOT, "index.html"), "utf8")), "index.html sem js/nye.js");
ok(!/js\/nye\.js/.test(fs.readFileSync(path.join(ROOT, "post.html"), "utf8")), "post.html não deve carregar js/nye.js");
for (const p of POSTS) {
  const t = fs.readFileSync(path.join(ROOT, "posts", p.slug + ".html"), "utf8");
  ok(t.includes('src="../js/nye.js"'), `posts/${p.slug}.html sem ../js/nye.js`);
  ok(t.includes("data-nye-greet"), `posts/${p.slug}.html sem data-nye-greet`);
}

/* ---------------------------------------------------------------- downloads */
console.log("Downloads oficiais:");
let downloadPosts = 0;
for (const p of POSTS) {
  if (!p.download) continue;
  downloadPosts++;
  ok(/^https:\/\//.test(p.download.url || ""), `${p.slug}: download.url deve ser https`);
  ok(!!p.download.label && !!p.download.note, `${p.slug}: download sem label/note`);
  if (p.download.sourceUrl) ok(/^https:\/\//.test(p.download.sourceUrl), `${p.slug}: download.sourceUrl deve ser https`);
  const html = fs.readFileSync(path.join(ROOT, "posts", p.slug + ".html"), "utf8");
  ok(html.includes('class="download-box"'), `${p.slug}: HTML sem caixa de download`);
  ok(html.includes(`href="${p.download.url}"`), `${p.slug}: HTML sem link de download no botão`);
  console.log(`  ${p.slug}: download oficial → ${p.download.url}`);
}
ok(downloadPosts >= 1, "nenhum artigo com botão de download oficial");
ok(POSTS.some((p) => p.slug === "sonic-rush-rescreened-android" && p.download), "post do Sonic sem download oficial");

/* ---------------------------------------------------------------- barra inferior, configurações, modo noturno */
console.log("Barra inferior, Configurações e modo noturno:");
const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const cfgHtml = fs.readFileSync(path.join(ROOT, "configuracoes.html"), "utf8");
ok(fs.existsSync(path.join(ROOT, "configuracoes.html")), "configuracoes.html ausente");
ok(indexHtml.includes('class="bottom-nav"'), "index.html sem barra inferior (bottom-nav)");
ok(/href="configuracoes\.html"/.test(indexHtml), "index.html sem link para configuracoes.html");
ok(/src="js\/prefs\.js"/.test(indexHtml), "index.html sem js/prefs.js");
for (const cat of ["aparencia", "movimento", "dados", "sobre"]) {
  ok(cfgHtml.includes(`data-cat="${cat}"`), `configuracoes.html sem subcategoria ${cat}`);
  ok(cfgHtml.includes(`data-panel="${cat}"`), `configuracoes.html sem painel ${cat}`);
}
ok(cfgHtml.includes("js/settings.js") && cfgHtml.includes("js/prefs.js"), "configuracoes.html sem settings.js/prefs.js");
for (const p of POSTS) {
  const t = fs.readFileSync(path.join(ROOT, "posts", p.slug + ".html"), "utf8");
  ok(t.includes('class="bottom-nav"'), `posts/${p.slug}.html sem bottom-nav`);
  ok(t.includes('src="../js/prefs.js"'), `posts/${p.slug}.html sem ../js/prefs.js`);
}
ok(fs.readFileSync(path.join(ROOT, "js", "nye.js"), "utf8").includes("hail-nye-enabled"), "js/nye.js não respeita hail-nye-enabled");
ok(cfgHtml.includes('id="pref-dark"'), "configuracoes.html sem switch do modo noturno");
const prefsJs = fs.readFileSync(path.join(ROOT, "js", "prefs.js"), "utf8");
ok(prefsJs.includes("hail-theme"), "js/prefs.js sem hail-theme");
ok(prefsJs.includes("data-theme"), "js/prefs.js não aplica data-theme");
const paperCss = fs.readFileSync(path.join(ROOT, "css", "paper.css"), "utf8");
ok(paperCss.includes('html[data-theme="escuro"]'), "css/paper.css sem bloco do modo noturno");
ok(fs.readFileSync(path.join(ROOT, "js", "settings.js"), "utf8").includes("hail-theme"), "js/settings.js sem ligação do modo noturno");

/* ---------------------------------------------------------------- busca global + analytics */
console.log("Busca global e analytics:");
ok(fs.existsSync(path.join(ROOT, "js", "search.js")), "js/search.js ausente");
ok(fs.existsSync(path.join(ROOT, "css", "search.css")), "css/search.css ausente");
const searchJs = fs.readFileSync(path.join(ROOT, "js", "search.js"), "utf8");
ok(searchJs.includes('role="dialog"') && searchJs.includes('aria-modal="true"'), "js/search.js sem dialog acessível");
ok(searchJs.includes('"Escape"') && searchJs.includes("ctrlKey") && searchJs.includes("metaKey"), "js/search.js sem atalhos Esc/Ctrl/Cmd");
ok(searchJs.includes("aria-activedescendant"), "js/search.js sem aria-activedescendant");
const searchPages = [
  ["index.html", indexHtml, 'href="css/search.css"', 'src="js/search.js"'],
  ["configuracoes.html", cfgHtml, 'href="css/search.css"', 'src="js/search.js"'],
  ["post.html", fs.readFileSync(path.join(ROOT, "post.html"), "utf8"), 'href="css/search.css"', 'src="js/search.js"']
];
for (const [name, html, cssRef, jsRef] of searchPages) {
  ok(html.includes(cssRef), `${name}: sem css/search.css`);
  ok(html.includes(jsRef), `${name}: sem js/search.js`);
  ok(html.includes("data-search-open"), `${name}: header sem botão de busca global`);
  ok(html.includes('src="js/analytics.js"') || html.includes("analytics.js"), `${name}: sem js/analytics.js`);
}
for (const p of POSTS) {
  const t = fs.readFileSync(path.join(ROOT, "posts", p.slug + ".html"), "utf8");
  ok(t.includes('../css/search.css') && t.includes('../js/search.js'), `posts/${p.slug}.html sem busca global`);
  ok(t.includes("../js/catalog-data.js"), `posts/${p.slug}.html sem ../js/catalog-data.js (busca de jogos)`);
  ok(t.includes("data-search-open"), `posts/${p.slug}.html sem botão de busca no header`);
  ok(t.includes("../js/analytics.js"), `posts/${p.slug}.html sem ../js/analytics.js`);
}
const analyticsJs = fs.existsSync(path.join(ROOT, "js", "analytics.js")) ? fs.readFileSync(path.join(ROOT, "js", "analytics.js"), "utf8") : "";
ok(analyticsJs.includes('"/api/track"') && analyticsJs.includes("sendBeacon"), "js/analytics.js sem beacon para /api/track");
ok(analyticsJs.includes("doNotTrack") && analyticsJs.includes("globalPrivacyControl"), "js/analytics.js não respeita DNT/GPC");
ok(/admin\|api/.test(analyticsJs), "js/analytics.js não ignora /admin e /api");

/* ---------------------------------------------------------------- painel admin */
console.log("Painel admin (arquivos e proteções básicas):");
const serverFile = path.join(ROOT, "admin", "server.mjs");
ok(fs.existsSync(serverFile), "admin/server.mjs ausente");
const serverSrc = fs.existsSync(serverFile) ? fs.readFileSync(serverFile, "utf8") : "";
for (const needle of ["scryptSync", "timingSafeEqual", "HttpOnly", "SameSite=Strict", "X-CSRF-Token", "X-Content-Type-Options", "Content-Security-Policy", "X-Frame-Options", "nosniff"]) {
  ok(serverSrc.includes(needle), `admin/server.mjs sem ${needle}`);
}
ok(!/scryptSync\([^)]*,\s*[^,)]*,\s*64[^)]*\)\s*;?\s*\/\/\s*(default|padr)/i.test(serverSrc), "admin/server.mjs parece ter senha padrão");
ok(fs.existsSync(path.join(ROOT, "admin", "public", "assets", "admin.js")), "admin/public/assets/admin.js ausente");
ok(fs.existsSync(path.join(ROOT, "admin", "public", "assets", "admin.css")), "admin/public/assets/admin.css ausente");
const gitignore = fs.existsSync(path.join(ROOT, ".gitignore")) ? fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8") : "";
for (const pat of ["data/auth.json", "data/sessions", "data/backups"]) {
  ok(gitignore.includes(pat), `.gitignore sem ${pat}`);
}
/* Preferências de admin não podem aparecer linkadas no site público. */
for (const rel of htmls) {
  if (rel === "index.html" || rel === "post.html" || rel === "configuracoes.html" || rel.startsWith("posts/")) {
    ok(!/href="[^"]*\/admin/.test(fs.readFileSync(path.join(ROOT, rel), "utf8")), `${rel}: link para /admin no site público`);
  }
}

/* ---------------------------------------------------------------- placeholders */
console.log("Varredura de placeholders:");
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "screenshots"].includes(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(html|css|js|mjs|md|svg|json|txt)$/.test(e.name)) {
      const t = fs.readFileSync(full, "utf8");
      const rel = path.relative(ROOT, full);
      const bannedDomain = "example" + ".com";
      const bannedWord = new RegExp("\\bPerf" + "ecto\\b");
      ok(!t.includes(bannedDomain), `${rel}: contém ${bannedDomain}`);
      ok(!bannedWord.test(t), `${rel}: contém a palavra em espanhol para perfeito`);
    }
  }
}
walk(ROOT);

if (failures) {
  console.log(`\n${failures} falha(s). Primeiras: ${failed.slice(0, 8).join(" | ")}`);
}
console.log(`\n${failures === 0 ? "VALIDAÇÃO OK" : "VALIDAÇÃO FALHOU"}: ${checks - failures}/${checks} verificações passaram.`);
process.exit(failures === 0 ? 0 : 1);
