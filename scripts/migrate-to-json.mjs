#!/usr/bin/env node
/* Hail Games — migração única: js/posts-data.js → data/posts.json.
   Preserva todos os campos dos 10 artigos originais, marca-os como seed:true,
   status:"published", dá IDs estáveis ("seed-<slug>") e move o bloco FAQ do
   corpo para o campo post.faq. Uso: node scripts/migrate-to-json.mjs [--force] */
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadWindowScript, readingTimeFor } from "./lib/post-utils.mjs";

const force = process.argv.includes("--force");
const dataDir = path.join(ROOT, "data");
const outFile = path.join(dataDir, "posts.json");
if (fs.existsSync(outFile) && !force) {
  console.error("data/posts.json já existe. Use --force para remigrar a partir de js/posts-data.js (sobrescreve).");
  process.exit(1);
}
const win = loadWindowScript("js/posts-data.js");
const source = win.HAIL_POSTS || [];
if (!Array.isArray(source) || source.length === 0) {
  console.error("js/posts-data.js não contém HAIL_POSTS.");
  process.exit(1);
}
const STAMP = "2026-12-27T00:00:00.000Z";
const posts = source.map((p) => {
  /* Aceita tanto o formato antigo (bloco faq dentro do corpo) quanto o gerado
     atual (campo post.faq), para que --force nunca perca o FAQ. */
  const faq = (Array.isArray(p.faq) ? p.faq : []).map((it) => ({ q: String(it.q || ""), a: String(it.a || "") }));
  const body = [];
  for (const b of p.body || []) {
    if (b && b.t === "faq") {
      for (const it of b.items || []) faq.push({ q: String(it.q || ""), a: String(it.a || "") });
    } else {
      body.push(b);
    }
  }
  const out = {
    id: `seed-${p.slug}`,
    slug: p.slug,
    title: p.title,
    summary: p.summary,
    date: p.date,
    categories: p.categories || [],
    tags: p.tags || [],
    featured: !!p.featured,
    seed: true,
    status: "published",
    createdAt: STAMP,
    updatedAt: STAMP,
    publishedAt: STAMP,
    lead: p.lead || ""
  };
  if (p.videoId) out.videoId = p.videoId;
  if (p.download) out.download = p.download;
  out.body = body;
  if (faq.length) out.faq = faq;
  out.readingTime = readingTimeFor(out);
  return out;
});
fs.mkdirSync(dataDir, { recursive: true });
const doc = { version: 1, updatedAt: new Date().toISOString(), posts };
const tmp = `${outFile}.tmp-${process.pid}`;
fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + "\n");
fs.renameSync(tmp, outFile);
console.log(`Migrados ${posts.length} artigos → data/posts.json (${posts.filter((p) => p.faq).length} com FAQ, ${posts.filter((p) => p.download).length} com download).`);
