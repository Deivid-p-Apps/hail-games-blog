/* Hail Games — utilitários compartilhados (gerador, validador e painel admin).
   Sem dependências externas. Fonte única para: categorias (allowlist), escape
   de HTML, contagem de palavras, markdown-lite → blocos e slug. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/* Executa um script de navegador (js/helpers.js, js/posts-data.js, js/catalog-data.js)
   num sandbox mínimo e devolve o objeto window resultante. Usado apenas com
   arquivos locais confiáveis do próprio repositório. */
export function loadWindowScript(rel) {
  const file = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  const code = fs.readFileSync(file, "utf8");
  const sandbox = { window: {}, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: file });
  return sandbox.window;
}

export const CATEGORIES = loadWindowScript("js/helpers.js").HailHelpers.CATEGORIES;
export const CATEGORY_KEYS = Object.keys(CATEGORIES);

export const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/* Coleta o texto de um post para contagem de palavras e busca — mesma regra
   usada pelo validador, pelo gerador e pelo painel. */
export function collectTexts(post) {
  const parts = [];
  if (post.lead) parts.push(post.lead);
  (post.body || []).forEach((b) => {
    if (!b) return;
    if (b.text) parts.push(b.text);
    if (b.title) parts.push(b.title);
    if (b.cite) parts.push(b.cite);
    (b.items || []).forEach((it) => {
      if (typeof it === "string") parts.push(it);
      else if (it) {
        if (it.q) parts.push(it.q);
        if (it.a) parts.push(it.a);
        if (it.label) parts.push(it.label);
        if (it.desc) parts.push(it.desc);
      }
    });
    if (b.caption) parts.push(b.caption);
    (b.head || []).forEach((h) => parts.push(h));
    (b.rows || []).forEach((r) => r.forEach((c) => parts.push(c)));
    (b.pros || []).forEach((p) => parts.push(p));
    (b.cons || []).forEach((p) => parts.push(p));
  });
  (post.faq || []).forEach((it) => {
    if (it.q) parts.push(it.q);
    if (it.a) parts.push(it.a);
  });
  return parts.join(" ");
}
export const wordCount = (post) => collectTexts(post).split(/\s+/).filter(Boolean).length;
export const readingTimeFor = (post) => Math.max(1, Math.ceil(wordCount(post) / 200));

/* Data local no formato YYYY-MM-DD (sem depender de UTC). */
export function toISODate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function isValidISODate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) return false;
  const d = new Date(s + "T12:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/* Slug a partir do título: sem acento, minúsculo, só [a-z0-9-]. */
export function slugify(text) {
  const s = String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return s || "postagem";
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/* ---------------------------------------------------------------- markdown-lite
   Gramática suportada (uma linha por bloco; parágrafos separados por linha em branco):
     ## Título            → h2
     ### Subtítulo        → h3
     - item               → lista não ordenada
     1. item              → lista ordenada
     > citação            → citação
     texto livre          → parágrafo (linhas seguidas viram o mesmo parágrafo)
   Nada de HTML: todo texto é tratado como texto puro e escapado na renderização. */
export function parseMarkdown(md) {
  const lines = String(md ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let para = [];
  let list = null; // { t:"ul"|"ol", items:[] }
  let quote = null; // array de linhas
  const flushPara = () => {
    if (para.length) {
      blocks.push({ t: "p", text: para.join(" ").replace(/\s+/g, " ").trim() });
      para = [];
    }
  };
  const flushList = () => {
    if (list && list.items.length) blocks.push(list);
    list = null;
  };
  const flushQuote = () => {
    if (quote && quote.length) {
      const text = quote.join(" ").replace(/\s+/g, " ").trim();
      if (text) blocks.push({ t: "quote", text });
    }
    quote = null;
  };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const trimmed = line.trim();
    if (!trimmed) { flushAll(); continue; }

    let m;
    if ((m = /^###\s+(.+)$/.exec(trimmed))) {
      flushAll();
      blocks.push({ t: "h3", text: m[1].trim() });
    } else if ((m = /^##\s+(.+)$/.exec(trimmed))) {
      flushAll();
      blocks.push({ t: "h2", text: m[1].trim() });
    } else if ((m = /^[-*]\s+(.+)$/.exec(trimmed))) {
      flushPara(); flushQuote();
      if (!list || list.t !== "ul") { flushList(); list = { t: "ul", items: [] }; }
      list.items.push(m[1].trim());
    } else if ((m = /^\d+[.)]\s+(.+)$/.exec(trimmed))) {
      flushPara(); flushQuote();
      if (!list || list.t !== "ol") { flushList(); list = { t: "ol", items: [] }; }
      list.items.push(m[1].trim());
    } else if ((m = /^>\s?(.*)$/.exec(trimmed))) {
      flushPara(); flushList();
      if (!quote) quote = [];
      if (m[1].trim()) quote.push(m[1].trim());
    } else {
      flushList(); flushQuote();
      para.push(trimmed);
    }
  }
  flushAll();
  return blocks.filter((b) => !(b.t === "p" && !b.text));
}

/* Caminho inverso (para editar posts existentes no painel). Blocos que o
   markdown-lite não representa são aproximados de forma legível; o painel
   mantém os blocos originais intactos quando o corpo não é alterado. */
export function blocksToMarkdown(blocks) {
  const out = [];
  for (const b of blocks || []) {
    if (!b) continue;
    switch (b.t) {
      case "h2": out.push(`## ${b.text || ""}`); break;
      case "h3": out.push(`### ${b.text || ""}`); break;
      case "p": out.push(b.text || ""); break;
      case "ul": out.push((b.items || []).map((i) => `- ${i}`).join("\n")); break;
      case "ol": out.push((b.items || []).map((i, n) => `${n + 1}. ${i}`).join("\n")); break;
      case "quote":
        out.push(`> ${b.text || ""}${b.cite ? `\n>\n> — ${b.cite}` : ""}`);
        break;
      case "note":
        out.push(`> ${b.title ? `**${b.title}**: ` : ""}${b.text || ""}`);
        break;
      case "table": {
        const rows = [];
        if (b.caption) rows.push(b.caption);
        if ((b.head || []).length) rows.push(b.head.join(" | "));
        (b.rows || []).forEach((r) => rows.push(r.join(" | ")));
        out.push(rows.join("\n"));
        break;
      }
      case "proscons": {
        const lines = [];
        if ((b.pros || []).length) {
          lines.push("## Pontos fortes");
          lines.push(...b.pros.map((i) => `- ${i}`));
        }
        if ((b.cons || []).length) {
          lines.push("## Pontos de atenção");
          lines.push(...b.cons.map((i) => `- ${i}`));
        }
        out.push(lines.join("\n"));
        break;
      }
      case "links":
        out.push((b.items || []).map((it) => `${it.label || ""}${it.desc ? ` — ${it.desc}` : ""}${it.url ? ` (${it.url})` : ""}`).join("\n"));
        break;
      case "faq":
        /* FAQ vive em post.faq (campo próprio), não no corpo. */
        break;
      default:
        if (b.text) out.push(b.text);
    }
  }
  return out.filter(Boolean).join("\n\n");
}

/* Normaliza o texto do FAQ vindo do editor: uma linha por par "pergunta | resposta".
   Linhas em branco são ignoradas. Retorna { items, errors }. */
export function parseFaqText(text) {
  const items = [];
  const errors = [];
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) return;
    const pos = line.indexOf("|");
    if (pos === -1) {
      errors.push(`FAQ, linha ${idx + 1}: separe pergunta e resposta com " | ".`);
      return;
    }
    const q = line.slice(0, pos).trim();
    const a = line.slice(pos + 1).trim();
    if (!q || !a) {
      errors.push(`FAQ, linha ${idx + 1}: pergunta e resposta não podem ficar vazias.`);
      return;
    }
    items.push({ q, a });
  });
  return { items, errors };
}
export const faqToText = (faq) => (faq || []).map((it) => `${it.q} | ${it.a}`).join("\n");
