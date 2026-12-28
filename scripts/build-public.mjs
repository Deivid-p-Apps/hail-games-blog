#!/usr/bin/env node
/* Hail Games — monta dist/ com SOMENTE os arquivos públicos do site.
   Entra em dist/: index.html, configuracoes.html, post.html, favicon.svg,
   sitemap.xml, robots.txt, posts/*.html, css/*.css, js/*.js, assets/**.
   NUNCA entra: data/ (auth, posts, rascunhos, stats, backups), admin/,
   scripts/, screenshots/, README, .gitignore, .github, node_modules.
   Uso: node scripts/build-public.mjs   (o painel admin também chama isto a
   cada publicação/exclusão; o deploy deve publicar dist/, nunca a raiz). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const ALLOWED_TOP = ["index.html", "configuracoes.html", "post.html", "favicon.svg", "sitemap.xml", "robots.txt", "posts", "css", "js", "assets"];
const FILE_RULES = {
  posts: /^[a-z0-9-]+\.html$/,
  css: /^[a-z0-9-]+\.css$/,
  js: /^[a-z0-9-]+\.js$/,
  assets: /^[A-Za-z0-9._/-]+\.(svg|png|jpe?g|webp)$/
};

/* Lista (relativa, com barras "/") dos arquivos públicos que DEVEM existir em dist/. */
export function listPublicFiles(root = ROOT) {
  const out = [];
  for (const f of ["index.html", "configuracoes.html", "post.html", "favicon.svg", "sitemap.xml", "robots.txt"]) {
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

export function buildPublic({ root = ROOT, outDir = path.join(root, "dist") } = {}) {
  const out = path.resolve(outDir);
  const realRoot = fs.realpathSync(root);
  if (out === realRoot || !out.startsWith(realRoot + path.sep)) {
    throw new Error(`destino de dist inválido (precisa ficar dentro do projeto): ${out}`);
  }
  const files = listPublicFiles(root);
  for (const must of ["index.html", "configuracoes.html", "post.html", "favicon.svg", "js/posts-data.js"]) {
    if (!files.includes(must)) throw new Error(`arquivo público obrigatório ausente: ${must}`);
  }
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  let bytes = 0;
  for (const rel of files) {
    const src = path.join(root, rel);
    const dest = path.join(out, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    bytes += fs.statSync(dest).size;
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
