#!/usr/bin/env node
/* Hail Games — monta dist/ com SOMENTE os arquivos públicos do site.
   Entra em dist/: index.html, configuracoes.html, post.html, favicons (svg/png/ico),
   sitemap.xml, robots.txt, posts/*.html, css/*.css, js/*.js, assets/**.
   NUNCA entra: data/ (auth, posts, rascunhos, stats, backups), admin/,
   scripts/, screenshots/, README, .gitignore, .github, node_modules.
   Uso: node scripts/build-public.mjs   (o painel admin também chama isto a
   cada publicação/exclusão; o deploy deve publicar dist/, nunca a raiz). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const ALLOWED_TOP = ["index.html", "configuracoes.html", "post.html", "favicon.svg", "favicon.ico", "favicon-16.png", "favicon-32.png", "apple-touch-icon.png", "sitemap.xml", "robots.txt", "posts", "css", "js", "assets"];
const FILE_RULES = {
  posts: /^[a-z0-9-]+\.html$/,
  css: /^[a-z0-9-]+\.css$/,
  js: /^[a-z0-9-]+\.js$/,
  assets: /^[A-Za-z0-9._/-]+\.(svg|png|jpe?g|webp)$/
};

/* Lista (relativa, com barras "/") dos arquivos públicos que DEVEM existir em dist/. */
export function listPublicFiles(root = ROOT) {
  const out = [];
  for (const f of ["index.html", "configuracoes.html", "post.html", "favicon.svg", "favicon.ico", "favicon-16.png", "favicon-32.png", "apple-touch-icon.png", "sitemap.xml", "robots.txt"]) {
    const full = path.join(root, f);
    if (fs.existsSync(full) && fs.lstatSync(full).isFile()) out.push(f);
  }
  for (const dir of ["posts", "css", "js", "assets"]) {
    const base = path.join(root, dir);
    if (!fs.existsSync(base) || !fs.lstatSync(base).isDirectory()) continue;
    const walk = (abs, rel) => {
      for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
        if (e.name.startsWith(".")) continue;
        const full = path.join(abs, e.name);
        const r = rel + "/" + e.name;
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) continue; // nunca segue symlinks
        if (st.isDirectory()) { walk(full, r); continue; }
        if (!st.isFile()) continue;
        if (!FILE_RULES[dir].test(dir === "assets" ? r.slice("assets/".length) : e.name)) continue;
        out.push(r);
      }
    };
    walk(base, dir);
  }
  return out.sort();
}

/* Minificação leve e segura de CSS para dist/: remove comentários de bloco e
   espaços à esquerda/linhas vazias. Nada de reescrever valores — a fonte
   continua legível no repositório; o deploy é que sai enxuto. */
function minifyCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n")
    + "\n";
}

/* Empacotamento por página: cada HTML carrega seus <link> css em série
   (cascata de requisições render-blocking). No dist, os css locais da página
   viram UM arquivo combinado (css/site.css), na mesma ordem — a fonte segue
   com as folhas separadas para quem edita. prefs.js (sync no <head>, antes
   do primeiro paint) vai INLINE no dist: menos um request render-blocking. */
function bundleCssForHtml(html, cssMap, prefsJs) {
  // captura a sequência de links css locais de cada página
  const re = /<link rel="stylesheet" href="((?:\.\.\/)?css\/[a-z0-9-]+\.css)">\s*/g;
  const found = [...html.matchAll(re)].map((m) => m[1]);
  if (found.length === 0) return html;
  const combined = found.map((p) => cssMap[p.replace(/^\.\.\//, "")]).filter(Boolean).join("\n");
  if (!combined) return html;
  const prefix = found[0].startsWith("../") ? "../css/" : "css/";
  /* O PRIMEIRO link css da página vira site.css (um único passe, âncora
     estável); os demais somem. prefs.js vai inline em outro replace. */
  let i = 0;
  return html
    .replace(re, (m) => (++i === 1 ? `<link rel="stylesheet" href="${prefix}site.css">\n  ` : ""))
    .replace(/<script src="(?:\.\.\/)?js\/prefs\.js"><\/script>/, () =>
      "<script>\n" + prefsJs + "\n</script>");
}

export function buildPublic({ root = ROOT, outDir = path.join(root, "dist") } = {}) {
  const out = path.resolve(outDir);
  const realRoot = fs.realpathSync(root);
  if (out === realRoot || !out.startsWith(realRoot + path.sep)) {
    throw new Error(`destino de dist inválido (precisa ficar dentro do projeto): ${out}`);
  }
  const files = listPublicFiles(root);
  for (const must of ["index.html", "configuracoes.html", "post.html", "favicon.svg", "favicon.ico", "js/posts-data.js"]) {
    if (!files.includes(must)) throw new Error(`arquivo público obrigatório ausente: ${must}`);
  }
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  /* Conteúdo dos css (por caminho relativo, sem "../") para o empacotamento. */
  const cssMap = {};
  for (const rel of files) {
    if (rel.startsWith("css/")) {
      cssMap[rel] = minifyCss(fs.readFileSync(path.join(root, rel), "utf8"));
    }
  }
  let bytes = 0;
  const prefsJs = fs.readFileSync(path.join(root, "js/prefs.js"), "utf8");
  for (const rel of files) {
    const src = path.join(root, rel);
    const dest = path.join(out, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (rel.endsWith(".html")) {
      const bundled = bundleCssForHtml(fs.readFileSync(src, "utf8"), cssMap, prefsJs);
      fs.writeFileSync(dest, bundled);
    } else if (rel.startsWith("css/")) {
      fs.writeFileSync(dest, cssMap[rel]);
    } else {
      fs.copyFileSync(src, dest);
    }
    bytes += fs.statSync(dest).size;
  }
  /* O pacote combinado por página entra no lugar das folhas individuais.
     ORDEM explícita de cascata (a mesma dos <link> das páginas): base →
     tema/scaffold → home → settings → componentes → busca. */
  if (Object.keys(cssMap).length) {
    const ORDER = ["css/style.css", "css/paper.css", "css/home.css", "css/settings.css", "css/blog.css", "css/search.css"];
    const combined = ORDER.filter((k) => cssMap[k]).map((k) => cssMap[k]).join("\n") + "\n";
    fs.writeFileSync(path.join(out, "css", "site.css"), combined);
    bytes += fs.statSync(path.join(out, "css", "site.css")).size;
  }
  /* Cinto e suspensório: o topo de dist/ só pode conter a allowlist. */
  for (const name of fs.readdirSync(out)) {
    if (!ALLOWED_TOP.includes(name)) throw new Error(`arquivo inesperado em dist/: ${name}`);
  }
  return { out, files, bytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const r = buildPublic();
    console.log(`dist/ pronto: ${r.files.length} arquivos, ${(r.bytes / 1024).toFixed(1)} KB → ${path.relative(ROOT, r.out) || "dist"}`);
    console.log("  topo:", fs.readdirSync(r.out).sort().join(", "));
  } catch (e) {
    console.error("Falha ao montar dist/:", e.message);
    process.exit(1);
  }
}
