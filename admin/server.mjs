#!/usr/bin/env node
/* ======================================================================
   Hail Games — painel admin (Node puro, sem dependências externas).
   - Serve o painel em /admin (HTML+JS próprios, CSP restritiva), a API em
     /api/* e, por padrão, também o site estático em / (SERVE_SITE=0 desliga).
   - Fonte dos artigos: data/posts.json. Publicar = gravar JSON + rodar
     scripts/generate-posts.mjs (gera posts/<slug>.html e js/posts-data.js).
   - Auth: scrypt (salt por usuário, timingSafeEqual), sessão em memória com
     cookie HttpOnly/SameSite=Strict, CSRF por sessão, rate limit por IP.
   - Estatísticas sem cookies em data/stats.json via POST /api/track.
   Uso: node admin/server.mjs   (HOST=127.0.0.1 PORT=8787 por padrão)
   ====================================================================== */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  ROOT, CATEGORIES, CATEGORY_KEYS, parseMarkdown, blocksToMarkdown, parseFaqText, faqToText,
  wordCount, collectTexts, readingTimeFor, slugify, toISODate, isValidISODate, SLUG_RE, VIDEO_ID_RE,
  loadWindowScript
} from "../scripts/lib/post-utils.mjs";

const ADMIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.join(ADMIN_DIR, "public", "assets");
const PUBLIC_DIR = path.join(ADMIN_DIR, "public");
const DATA_DIR = path.resolve(process.env.HAIL_DATA_DIR || path.join(ROOT, "data"));
const POSTS_FILE = path.join(DATA_DIR, "posts.json");
const AUTH_FILE = path.join(DATA_DIR, "auth.json");
const STATS_FILE = path.join(DATA_DIR, "stats.json");
const ACTIVITY_FILE = path.join(DATA_DIR, "activity.json");
const BACKUP_DIR = path.join(DATA_DIR, "backups");
const GENERATOR = path.join(ROOT, "scripts", "generate-posts.mjs");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 8787);
const SERVE_SITE = process.env.SERVE_SITE !== "0";
const TRUST_PROXY = process.env.TRUST_PROXY === "1";

/* Tempos e limites (sobrescrevíveis por env apenas para testes/ajuste fino). */
const COOKIE = "hail_admin_sid";
const SESSION_IDLE_MS = Number(process.env.HAIL_SESSION_IDLE_MS || 12 * 60 * 60 * 1000);
const SESSION_ABS_MS = Number(process.env.HAIL_SESSION_ABS_MS || 24 * 60 * 60 * 1000);
const LOGIN_WINDOW_MS = Number(process.env.HAIL_LOGIN_WINDOW_MS || 15 * 60 * 1000);
const LOGIN_MAX = Number(process.env.HAIL_LOGIN_MAX || 5);
const LOCK_BASE_MS = Number(process.env.HAIL_RATE_LOCK_BASE_MS || 30 * 1000);
const LOCK_MAX_MS = 15 * 60 * 1000;
const MAX_BODY = Number(process.env.HAIL_MAX_BODY || 256 * 1024);
const TRACK_MAX_BODY = 8 * 1024;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };
const CSP_ADMIN = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: https://i.ytimg.com",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'"
].join("; ");

/* ================================================================ utilidades */
const SHA = (s) => crypto.createHash("sha256").update(String(s)).digest();
function safeEqual(a, b) {
  const ba = SHA(a), bb = SHA(b);
  return crypto.timingSafeEqual(ba, bb);
}
function httpError(status, message, headers) {
  const e = new Error(message);
  e.status = status;
  e.expose = true;
  if (headers) e.headers = headers;
  return e;
}
function readJSONFile(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJSONAtomic(file, data, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  const fd = fs.openSync(tmp, "w", mode);
  try {
    fs.writeFileSync(fd, JSON.stringify(data, null, 2) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}
function writeTextAtomic(file, text, mode = 0o600) {
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  const fd = fs.openSync(tmp, "w", mode);
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
/* Backup simples: uma cópia por dia em data/backups (mantém 14 dias). */
function backupDaily(file) {
  try {
    if (!fs.existsSync(file)) return;
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const base = path.basename(file, ".json");
    const dest = path.join(BACKUP_DIR, `${base}-${toISODate()}.json`);
    if (!fs.existsSync(dest)) fs.copyFileSync(file, dest);
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    for (const name of fs.readdirSync(BACKUP_DIR)) {
      if (!name.startsWith(base + "-")) continue;
      const f = path.join(BACKUP_DIR, name);
      try { if (fs.statSync(f).mtimeMs < cutoff) fs.unlinkSync(f); } catch { /* ignora */ }
    }
  } catch { /* backup nunca derruba a operação */ }
}
function cleanText(v) {
  return String(v ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
}
const cleanLine = (v) => cleanText(v).replace(/\s+/g, " ");
function isHttpsUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

/* ================================================================ compressão (gzip) */
const gzipCache = new Map(); // chave (arquivo:mtime:size:injectApi) → Buffer comprimido
function gzipCached(key, buf) {
  let gz = gzipCache.get(key);
  if (!gz) {
    gz = zlib.gzipSync(buf, { level: 6 });
    if (gzipCache.size > 200) gzipCache.clear();
    gzipCache.set(key, gz);
  }
  return gz;
}
function acceptsGzip(req) {
  return /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""));
}
/* Envia texto comprimido quando o cliente aceita gzip (HTML/CSS/JS/SVG). */
function sendTextMaybeGzip(req, res, buf, key, type, cacheControl) {
  res.setHeader("Content-Type", type);
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("Vary", "Accept-Encoding");
  let out = buf;
  if (buf.length > 512 && acceptsGzip(req)) {
    out = gzipCached(key, buf);
    res.setHeader("Content-Encoding", "gzip");
  }
  res.setHeader("Content-Length", String(out.length));
  res.end(req.method === "HEAD" ? undefined : out);
}

/* ================================================================ respostas HTTP */
function isSecureReq(req) {
  if (req.socket && req.socket.encrypted) return true;
  const xfp = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return xfp === "https";
}
function clientIp(req) {
  if (TRUST_PROXY) {
    const xff = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (xff) return xff.slice(0, 64);
  }
  return (req.socket && req.socket.remoteAddress) || "desconhecido";
}
function baseHeaders(res, req) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (isSecureReq(req)) res.setHeader("Strict-Transport-Security", "max-age=31536000");
}
function applyAdminHeaders(res, req) {
  baseHeaders(res, req);
  res.setHeader("Content-Security-Policy", CSP_ADMIN);
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Cache-Control", "no-store");
}
function sendJson(res, status, obj, extra) {
  const body = obj === undefined ? "" : JSON.stringify(obj);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (extra) for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end(body);
}
function sendHtml(res, status, html, extra) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (extra) for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end(html);
}
function sendText(res, status, text, extra) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  if (extra) for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end(text);
}
function redirect(res, location, extra) {
  res.statusCode = 302;
  res.setHeader("Location", location);
  res.setHeader("Cache-Control", "no-store");
  if (extra) for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end();
}

/* ================================================================ corpo da requisição */
function contentType(req) {
  return String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
}
function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    const cl = Number(req.headers["content-length"]);
    let size = 0;
    let tooBig = Number.isFinite(cl) && cl > limit;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) tooBig = true;
      if (!tooBig) chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooBig || size > limit) reject(httpError(413, "Corpo da requisição grande demais (limite de " + Math.round(limit / 1024) + " KB)."));
      else resolve(Buffer.concat(chunks));
    });
    req.on("error", () => reject(httpError(400, "Falha ao ler a requisição.")));
    req.on("aborted", () => reject(httpError(400, "Requisição interrompida.")));
  });
}
async function readJson(req, limit = MAX_BODY) {
  if (contentType(req) !== "application/json") {
    throw httpError(415, "Envie o corpo como application/json.");
  }
  const raw = await readRawBody(req, limit);
  let data;
  try { data = JSON.parse(raw.toString("utf8") || "null"); } catch { throw httpError(400, "JSON inválido."); }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw httpError(400, "JSON inválido: esperado um objeto.");
  return data;
}
/* Proteção extra contra CSRF em rotas sem sessão (login/setup): se o navegador
   mandar Origin, ele precisa ser a mesma origem deste servidor. */
function checkSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let host;
  try { host = new URL(origin).host; } catch { throw httpError(403, "Origem não permitida."); }
  if (host !== req.headers.host) throw httpError(403, "Origem não permitida.");
}

/* ================================================================ autenticação */
function loadAuth() { return readJSONFile(AUTH_FILE, null); }
function hasAdmin() {
  const a = loadAuth();
  return !!(a && Array.isArray(a.users) && a.users.length > 0);
}
function getAdminUser() {
  const a = loadAuth();
  return a && Array.isArray(a.users) && a.users[0] ? a.users[0] : null;
}
function scryptHash(password, salt, params = SCRYPT) {
  return crypto.scryptSync(password, salt, params.keylen || SCRYPT.keylen, {
    N: params.N, r: params.r, p: params.p, maxmem: SCRYPT.maxmem
  });
}
/* Custo equivalente quando não há usuário, para não vazar tempo de resposta. */
const DUMMY_SALT = crypto.randomBytes(16);
function dummyVerify(password) {
  try { crypto.scryptSync(String(password).slice(0, 200), DUMMY_SALT, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem }); } catch { /* ignora */ }
}
function verifyPassword(password, user) {
  try {
    const salt = Buffer.from(user.salt, "hex");
    const expected = Buffer.from(user.hash, "hex");
    const params = user.params || SCRYPT;
    const actual = scryptHash(password, salt, { N: params.N, r: params.r, p: params.p, keylen: expected.length });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}
function createAdmin(password) {
  const salt = crypto.randomBytes(16);
  const hash = scryptHash(password, salt);
  return {
    version: 1,
    users: [{
      id: "u_" + crypto.randomBytes(6).toString("hex"),
      username: "admin",
      salt: salt.toString("hex"),
      hash: hash.toString("hex"),
      params: { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, keylen: SCRYPT.keylen },
      createdAt: new Date().toISOString()
    }]
  };
}

/* ---------- sessões (somente em memória; reiniciar o servidor desloga tudo) ---------- */
const sessions = new Map(); // sha256(token) → sessão
function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}
function cookieString(value, maxAgeSec, req) {
  return `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSec))}${isSecureReq(req) ? "; Secure" : ""}`;
}
function getSession(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token || token.length > 200) return null;
  const key = SHA(token).toString("hex");
  const sess = sessions.get(key);
  if (!sess) return null;
  const now = Date.now();
  if (now >= sess.expiresAt || now >= sess.absoluteExpiresAt) { sessions.delete(key); return null; }
  let touch = false;
  if (now - sess.lastSeen > 60 * 1000) {
    sess.lastSeen = now;
    sess.expiresAt = Math.min(now + SESSION_IDLE_MS, sess.absoluteExpiresAt);
    touch = true;
  }
  return { key, sess, token, touch };
}
function createSession(req, res, userId) {
  /* Rotação: qualquer sessão anterior neste navegador é invalidada. */
  const oldToken = parseCookies(req)[COOKIE];
  if (oldToken) sessions.delete(SHA(oldToken).toString("hex"));
  const token = crypto.randomBytes(32).toString("base64url");
  const key = SHA(token).toString("hex");
  const now = Date.now();
  const sess = {
    userId,
    csrf: crypto.randomBytes(32).toString("base64url"),
    createdAt: now,
    lastSeen: now,
    expiresAt: Math.min(now + SESSION_IDLE_MS, now + SESSION_ABS_MS),
    absoluteExpiresAt: now + SESSION_ABS_MS
  };
  /* Limita sessões simultâneas (descarta as mais antigas). */
  if (sessions.size >= 50) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].lastSeen - b[1].lastSeen)[0];
    if (oldest) sessions.delete(oldest[0]);
  }
  sessions.set(key, sess);
  res.setHeader("Set-Cookie", cookieString(token, Math.floor((sess.expiresAt - now) / 1000), req));
  return sess;
}
function destroySession(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token) sessions.delete(SHA(token).toString("hex"));
  res.setHeader("Set-Cookie", cookieString("", 0, req));
}
function renewCookieIfNeeded(req, res, auth) {
  if (!auth || !auth.touch) return;
  const remaining = Math.floor((auth.sess.expiresAt - Date.now()) / 1000);
  res.setHeader("Set-Cookie", cookieString(auth.token, remaining, req));
}
/* Exige sessão válida. Em mutações (método ≠ GET/HEAD) exige X-CSRF-Token da sessão. */
function requireAuth(req, res, { mutate }) {
  const auth = getSession(req);
  if (!auth) throw httpError(401, "Sessão ausente ou expirada. Entre novamente.");
  /* Se data/auth.json foi apagado/redefinido, sessões antigas deixam de valer. */
  const user = getAdminUser();
  if (!user || user.id !== auth.sess.userId) {
    sessions.delete(auth.key);
    throw httpError(401, "Sessão inválida. Entre novamente.");
  }
  renewCookieIfNeeded(req, res, auth);
  if (mutate) {
    if (req.headers.origin) checkSameOrigin(req);
    const header = String(req.headers["x-csrf-token"] || "");
    if (!header || !safeEqual(header, auth.sess.csrf)) {
      throw httpError(403, "Token CSRF ausente ou inválido.");
    }
  }
  return auth;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, s] of sessions) if (now >= s.expiresAt || now >= s.absoluteExpiresAt) sessions.delete(k);
}, 5 * 60 * 1000).unref();

/* ================================================================ rate limit (login) */
const loginAttempts = new Map(); // ip → { fails: [ts], lockUntil }
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of loginAttempts) {
    if (rec.lockUntil <= now && rec.fails.every((t) => now - t > LOGIN_WINDOW_MS)) loginAttempts.delete(ip);
  }
}, 60 * 1000).unref();
function lockRemaining(ip) {
  const rec = loginAttempts.get(ip);
  if (!rec) return 0;
  const ms = rec.lockUntil - Date.now();
  return ms > 0 ? ms : 0;
}
function recordLoginFail(ip) {
  const now = Date.now();
  let rec = loginAttempts.get(ip);
  if (!rec) rec = { fails: [], lockUntil: 0 };
  rec.fails = rec.fails.filter((t) => now - t < LOGIN_WINDOW_MS);
  rec.fails.push(now);
  if (rec.fails.length >= LOGIN_MAX) {
    const extra = rec.fails.length - LOGIN_MAX;
    const dur = Math.min(LOCK_MAX_MS, LOCK_BASE_MS * Math.pow(2, extra));
    rec.lockUntil = now + dur;
  }
  loginAttempts.set(ip, rec);
  return rec;
}

/* ================================================================ dados: posts */
function loadPostsDoc() {
  const raw = fs.readFileSync(POSTS_FILE, "utf8");
  const doc = JSON.parse(raw);
  if (!doc || !Array.isArray(doc.posts)) throw new Error("data/posts.json inválido");
  return { doc, raw };
}
function savePostsDoc(doc) {
  doc.updatedAt = new Date().toISOString();
  backupDaily(POSTS_FILE);
  writeJSONAtomic(POSTS_FILE, doc);
}
function slugExists(doc, slug, exceptId) {
  return doc.posts.some((p) => p.slug === slug && p.id !== exceptId);
}
function uniqueSlugSuggestion(doc, slug, exceptId) {
  for (let n = 2; n < 100; n++) {
    const cand = `${slug}-${n}`.slice(0, 80);
    if (!slugExists(doc, cand, exceptId)) return cand;
  }
  return slug + "-" + crypto.randomBytes(2).toString("hex");
}
function runBuild() {
  const r = spawnSync(process.execPath, [GENERATOR, `--data=${POSTS_FILE}`], {
    cwd: ROOT, encoding: "utf8", timeout: 30000, maxBuffer: 8 * 1024 * 1024
  });
  if (r.error) return { ok: false, error: r.error.message };
  if (r.status !== 0) return { ok: false, error: String(r.stderr || r.stdout || "erro desconhecido").slice(0, 1200) };
  const lines = String(r.stdout || "").trim().split("\n").filter(Boolean);
  return { ok: true, summary: lines[lines.length - 1] || "site gerado" };
}
/* Grava posts.json, roda o gerador quando necessário e desfaz tudo se o build falhar. */
function commitPosts(prevRaw, doc, needBuild) {
  savePostsDoc(doc);
  if (!needBuild) return { ok: true, build: null };
  const b = runBuild();
  if (!b.ok) {
    try {
      writeTextAtomic(POSTS_FILE, prevRaw);
      runBuild();
    } catch { /* tenta manter o estado anterior */ }
    throw httpError(500, "Falha ao gerar o site: " + b.error);
  }
  return { ok: true, build: b.summary };
}
function postSummary(p) {
  return {
    id: p.id, slug: p.slug, title: p.title, summary: p.summary, status: p.status, date: p.date,
    categories: p.categories || [], tags: p.tags || [], featured: !!p.featured, seed: !!p.seed,
    createdAt: p.createdAt || null, updatedAt: p.updatedAt || null, publishedAt: p.publishedAt || null,
    readingTime: p.readingTime || 1, words: wordCount(p)
  };
}
function sortPostsRecent(list) {
  return list.slice().sort((a, b) => {
    const ua = String(a.updatedAt || ""), ub = String(b.updatedAt || "");
    if (ua !== ub) return ua < ub ? 1 : -1;
    return String(a.id).localeCompare(String(b.id));
  });
}
const CATEGORY_SET = new Set(CATEGORY_KEYS);
const CATEGORY_LIST = CATEGORY_KEYS.map((key) => ({ key, label: (CATEGORIES[key] && CATEGORIES[key].label) || key }));

/* Valida e monta o post a partir do payload do editor. Nada de HTML: só texto. */
function preparePost(input, existing) {
  const errors = [];
  const err = (field, message) => errors.push({ field, message });
  const status = input.status === undefined ? (existing ? existing.status : "draft") : input.status;
  if (status !== "draft" && status !== "published") err("status", "Status inválido.");
  const publishing = status === "published";
  const isSeed = !!(existing && existing.seed);
  const featured = existing ? !!existing.featured : false;

  const title = cleanLine(input.title);
  if (!title) err("title", "Informe o título da postagem.");
  else if (title.length > 140) err("title", "O título pode ter no máximo 140 caracteres.");
  else if (publishing && title.length < 3) err("title", "O título precisa ter pelo menos 3 caracteres.");

  let slug;
  if (typeof input.slug === "string" && input.slug.trim() !== "") slug = input.slug.trim().toLowerCase();
  else if (existing) slug = existing.slug;
  else slug = slugify(title);
  if (slug.length > 80) err("slug", "O slug pode ter no máximo 80 caracteres.");
  else if (!SLUG_RE.test(slug)) err("slug", "Slug inválido: use apenas letras minúsculas, números e hífens, sem acentos nem barras (ex.: meu-artigo-2026).");

  const summary = cleanText(input.summary);
  if (summary.length > 320) err("summary", "O resumo pode ter no máximo 320 caracteres.");
  else if (publishing && (summary.length < 80 || summary.length > 180)) err("summary", `Para publicar, o resumo precisa ter entre 80 e 180 caracteres (atual: ${summary.length}).`);

  const lead = cleanText(input.lead);
  if (lead.length > 800) err("lead", "A linha de abertura (lead) pode ter no máximo 800 caracteres.");

  const category = typeof input.category === "string" ? input.category.trim() : "";
  if (category && !CATEGORY_SET.has(category)) err("category", "Categoria inválida: escolha uma das opções da lista.");
  else if (publishing && !category) err("category", "Escolha uma categoria para publicar.");

  const tags = [];
  const rawTags = Array.isArray(input.tags) ? input.tags : (typeof input.tags === "string" ? input.tags.split(",") : []);
  for (const raw of rawTags) {
    const t = cleanLine(raw);
    if (!t) continue;
    if (t.length > 30) { err("tags", `Tag muito longa (“${t.slice(0, 24)}…”): use no máximo 30 caracteres por tag.`); break; }
    if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
  }
  if (tags.length > 8) err("tags", "Use no máximo 8 tags.");

  let videoId = "";
  if (input.videoId != null && String(input.videoId).trim() !== "") {
    videoId = String(input.videoId).trim();
    if (!VIDEO_ID_RE.test(videoId)) err("videoId", "ID do vídeo do YouTube inválido: precisa ter exatamente 11 letras, números, “-” ou “_”.");
  }

  let download = null;
  const dIn = input.download;
  if (dIn && typeof dIn === "object" && !Array.isArray(dIn)) {
    const d = {
      label: cleanLine(dIn.label), url: cleanLine(dIn.url), sourceLabel: cleanLine(dIn.sourceLabel),
      sourceUrl: cleanLine(dIn.sourceUrl), version: cleanLine(dIn.version), note: cleanText(dIn.note)
    };
    if (d.label || d.url || d.sourceLabel || d.sourceUrl || d.version || d.note) {
      if (!d.label) err("download.label", "Dê um nome ao botão de download (ex.: Baixar o port).");
      else if (d.label.length > 80) err("download.label", "O texto do botão pode ter no máximo 80 caracteres.");
      if (!d.url) err("download.url", "Informe o link oficial do download (https://…).");
      else if (d.url.length > 400 || !isHttpsUrl(d.url)) err("download.url", "O link do download precisa ser uma URL https:// válida.");
      if (d.sourceUrl && (d.sourceUrl.length > 400 || !isHttpsUrl(d.sourceUrl))) err("download.sourceUrl", "O link do código-fonte precisa ser uma URL https:// válida.");
      if (d.sourceLabel.length > 80) err("download.sourceLabel", "O rótulo do código-fonte pode ter no máximo 80 caracteres.");
      if (d.version.length > 120) err("download.version", "A versão pode ter no máximo 120 caracteres.");
      if (d.note.length > 600) err("download.note", "A observação do download pode ter no máximo 600 caracteres.");
      download = { label: d.label, url: d.url, note: d.note };
      if (d.sourceUrl) { download.sourceLabel = d.sourceLabel || "Código-fonte"; download.sourceUrl = d.sourceUrl; }
      if (d.version) download.version = d.version;
    }
  } else if (dIn != null && dIn !== false) {
    err("download", "Dados de download inválidos.");
  }

  let faq = [];
  if (input.faqText !== undefined) {
    if (typeof input.faqText !== "string") err("faq", "FAQ inválido.");
    else {
      const parsed = parseFaqText(input.faqText);
      parsed.errors.forEach((m) => err("faq", m));
      faq = parsed.items;
      if (faq.length > 3) err("faq", "Use no máximo 3 perguntas no FAQ (formato enxuto).");
      for (const it of faq) {
        if (it.q.length > 240) { err("faq", "Uma pergunta do FAQ passou de 240 caracteres."); break; }
        if (it.a.length > 1200) { err("faq", "Uma resposta do FAQ passou de 1.200 caracteres."); break; }
        if (it.q.length < 3 || it.a.length < 3) { err("faq", "Perguntas e respostas do FAQ precisam ter pelo menos 3 caracteres."); break; }
      }
    }
  } else {
    faq = existing && Array.isArray(existing.faq) ? existing.faq : [];
  }

  let blocks = [];
  if (input.bodyUnchanged === true && existing && Array.isArray(existing.body)) {
    blocks = existing.body;
  } else {
    const md = typeof input.body === "string" ? input.body : "";
    if (md.length > 60000) err("body", "O texto do artigo é longo demais (máximo de 60.000 caracteres).");
    else blocks = parseMarkdown(md);
    if (!blocks.length && publishing) err("body", "Escreva o texto do artigo antes de publicar.");
  }

  const now = new Date().toISOString();
  const today = toISODate();
  const post = {
    id: existing ? existing.id : "p_" + crypto.randomBytes(6).toString("hex"),
    slug,
    title,
    summary,
    date: existing ? existing.date : today,
    categories: category ? [category] : [],
    tags,
    featured,
    seed: isSeed,
    status,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
    publishedAt: existing ? (existing.publishedAt || null) : null
  };
  if (videoId) post.videoId = videoId;
  if (download) post.download = download;
  post.lead = lead;
  post.body = blocks;
  if (faq.length) post.faq = faq;
  if (publishing && !post.publishedAt) {
    post.publishedAt = now;
    post.date = today;
  }
  post.readingTime = readingTimeFor(post);
  if (publishing && errors.length === 0) {
    const words = wordCount(post);
    /* Formato enxuto: mesmas regras do scripts/validate.mjs — o site precisa
       continuar válido depois de publicar pelo painel. */
    if (words < 200) err("body", `Para publicar, o texto precisa de pelo menos 200 palavras (atual: ${words}).`);
    else if (words > 450) err("body", `Para publicar, o texto pode ter no máximo 450 palavras (atual: ${words}).`);
    const fullText = `${title} ${summary} ${collectTexts(post)}`;
    for (const banned of [/visualizaç/i, /não informado/i, /título e (a )?descrição/i, /estatísticas? do vídeo/i]) {
      if (banned.test(fullText)) { err("body", "O formato enxuto não permite esse conteúdo no artigo (ex.: “não informado” ou estatísticas de vídeo)."); break; }
    }
    if (!isValidISODate(post.date) || post.date < "2026-12-27") err("date", "Data de publicação inválida.");
    /* Regras que mantêm o conteúdo dos artigos de lançamento estável:
       quem tem FAQ/download oficial não pode perdê-los pelo painel. */
    if (isSeed && existing && Array.isArray(existing.faq) && existing.faq.length > 0 && faq.length === 0) {
      err("faq", "Este artigo de lançamento tem um FAQ e ele não pode ser removido.");
    }
    if (isSeed && existing && existing.download && !post.download) err("download", "Este artigo de lançamento tem um download oficial e ele não pode ser removido.");
  }
  return { errors, post, slug };
}

/* ================================================================ atividade */
function loadActivity() {
  const a = readJSONFile(ACTIVITY_FILE, { events: [] });
  return Array.isArray(a.events) ? a.events : [];
}
function addActivity(type, detail) {
  try {
    const events = loadActivity();
    events.unshift({ at: new Date().toISOString(), type, detail: String(detail || "") });
    writeJSONAtomic(ACTIVITY_FILE, { events: events.slice(0, 60) }, 0o600);
  } catch { /* log de atividade é acessório */ }
}

/* ================================================================ estatísticas */
function loadStats() {
  const s = readJSONFile(STATS_FILE, null);
  if (!s || typeof s !== "object" || !s.days || typeof s.days !== "object") {
    return { version: 1, updatedAt: null, total: 0, days: {}, pathTitles: {} };
  }
  if (typeof s.total !== "number" || !Number.isFinite(s.total)) s.total = 0;
  if (!s.pathTitles || typeof s.pathTitles !== "object") s.pathTitles = {};
  /* Poda dias com mais de 400 dias (mantém o total histórico e o arquivo pequeno). */
  const cutoff = shiftDay(400);
  for (const d of Object.keys(s.days)) if (d < cutoff) delete s.days[d];
  return s;
}
let statsCache = null;
let statsDirty = false;
let statsTimer = null;
function getStatsDoc() {
  if (!statsCache) statsCache = loadStats();
  return statsCache;
}
function flushStats() {
  if (!statsCache || !statsDirty) return;
  try {
    statsCache.updatedAt = new Date().toISOString();
    writeJSONAtomic(STATS_FILE, statsCache, 0o600);
    statsDirty = false;
  } catch (e) { console.error("[admin] falha ao salvar estatísticas:", e.message); }
}
function scheduleStatsFlush() {
  statsDirty = true;
  if (statsTimer) return;
  statsTimer = setTimeout(() => { statsTimer = null; flushStats(); }, 1500);
  statsTimer.unref();
}
function shiftDay(n) {
  const now = new Date();
  return toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
}
function buildStatsResponse() {
  const s = getStatsDoc();
  const days = s.days || {};
  const sum = (n) => {
    let total = 0;
    for (let i = 0; i < n; i++) {
      const d = days[shiftDay(i)];
      if (d && Number.isFinite(d.views)) total += d.views;
    }
    return total;
  };
  const series = [];
  for (let i = 29; i >= 0; i--) {
    const date = shiftDay(i);
    series.push({ date, views: (days[date] && Number.isFinite(days[date].views)) ? days[date].views : 0 });
  }
  const pathTotals = {};
  const refTotals = {};
  for (const day of Object.values(days)) {
    if (!day) continue;
    for (const [p, n] of Object.entries(day.paths || {})) pathTotals[p] = (pathTotals[p] || 0) + (Number(n) || 0);
    for (const [r, n] of Object.entries(day.referrers || {})) refTotals[r] = (refTotals[r] || 0) + (Number(n) || 0);
  }
  const { doc } = loadPostsDoc();
  const byPath = new Map();
  for (const p of doc.posts) if (p.status === "published") byPath.set("/posts/" + p.slug + ".html", p.title);
  const titles = s.pathTitles || {};
  const topPages = Object.entries(pathTotals)
    .map(([p, views]) => ({ path: p, views, title: titles[p] || byPath.get(p) || p }))
    .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path))
    .slice(0, 10);
  const topReferrers = Object.entries(refTotals)
    .map(([host, views]) => ({ host, views }))
    .sort((a, b) => b.views - a.views || a.host.localeCompare(b.host))
    .slice(0, 10);
  let games = 0;
  try { games = (loadWindowScript("js/catalog-data.js").HAIL_GAMES || []).length; } catch { games = 0; }
  const published = doc.posts.filter((p) => p.status === "published");
  const drafts = doc.posts.filter((p) => p.status === "draft");
  const lastPosts = sortPostsRecent(published.filter((p) => p.status === "published")).sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return String(a.createdAt || "") < String(b.createdAt || "") ? 1 : -1;
  }).slice(0, 5).map(postSummary);
  return {
    generatedAt: new Date().toISOString(),
    today: toISODate(),
    views: { today: sum(1), last7: sum(7), last30: sum(30), total: Number(s.total) || 0 },
    series,
    topPages,
    topReferrers,
    posts: { published: published.length, drafts: drafts.length, total: doc.posts.length },
    games,
    lastPosts,
    activity: loadActivity().slice(0, 10)
  };
}
/* Filtro de bots no servidor: só assinaturas de robôs conhecidos. Ferramentas
   como curl/wget NÃO são bloqueadas aqui de propósito (o js/analytics.js já
   ignora bots/CLIs no navegador; curl é útil para testar a API manualmente). */
const BOT_RE = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|whatsapp|telegrambot|discordbot/i;
const trackHits = new Map(); // ip → { count, resetAt }
function trackAllowed(ip) {
  const now = Date.now();
  let rec = trackHits.get(ip);
  if (!rec || rec.resetAt <= now) { rec = { count: 0, resetAt: now + 60 * 1000 }; trackHits.set(ip, rec); }
  rec.count++;
  if (trackHits.size > 5000) {
    for (const [k, v] of trackHits) if (v.resetAt <= now) trackHits.delete(k);
  }
  return rec.count <= 120;
}
function recordView(pathname, title, refHost) {
  const s = getStatsDoc();
  const day = toISODate();
  const d = s.days[day] || { views: 0, paths: {}, referrers: {} };
  d.views = (Number(d.views) || 0) + 1;
  d.paths = d.paths || {};
  d.referrers = d.referrers || {};
  d.paths[pathname] = (Number(d.paths[pathname]) || 0) + 1;
  d.referrers[refHost] = (Number(d.referrers[refHost]) || 0) + 1;
  s.days[day] = d;
  s.total = (Number(s.total) || 0) + 1;
  s.pathTitles = s.pathTitles || {};
  if (title) s.pathTitles[pathname] = title;
  scheduleStatsFlush();
}

/* ================================================================ API */
async function handleApi(req, res, url, pathname) {
  const method = req.method || "GET";
  const seg = pathname.split("/").filter(Boolean); // ["api", ...]
  const route = seg.slice(1).join("/");
  const allow = (methods) => {
    if (!methods.includes(method)) throw httpError(405, "Método não permitido.", { Allow: methods.join(", ") });
  };

  /* -------- público: sessão atual -------- */
  if (route === "session") {
    allow(["GET"]);
    const auth = getSession(req);
    renewCookieIfNeeded(req, res, auth);
    return sendJson(res, 200, {
      setupRequired: !hasAdmin(),
      authenticated: !!auth,
      csrf: auth ? auth.sess.csrf : null
    });
  }

  /* -------- público: setup inicial (só enquanto não existe admin) -------- */
  if (route === "setup") {
    allow(["POST"]);
    checkSameOrigin(req);
    if (hasAdmin()) throw httpError(409, "O administrador já foi configurado. Faça login para continuar.");
    const body = await readJson(req);
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 10) throw httpError(400, "A senha precisa ter pelo menos 10 caracteres.");
    if (password.length > 200) throw httpError(400, "A senha pode ter no máximo 200 caracteres.");
    /* Recheca de forma síncrona imediatamente antes de gravar (atômico no processo). */
    if (hasAdmin()) throw httpError(409, "O administrador já foi configurado. Faça login para continuar.");
    const auth = createAdmin(password);
    backupDaily(AUTH_FILE);
    writeJSONAtomic(AUTH_FILE, auth, 0o600);
    const sess = createSession(req, res, auth.users[0].id);
    addActivity("setup", "no primeiro acesso.");
    return sendJson(res, 201, { ok: true, csrf: sess.csrf });
  }

  /* -------- público: login (rate limit por IP) -------- */
  if (route === "login") {
    allow(["POST"]);
    checkSameOrigin(req);
    const ip = clientIp(req);
    const wait = lockRemaining(ip);
    if (wait > 0) {
      throw httpError(429, "Muitas tentativas de login. Tente novamente mais tarde.", { "Retry-After": String(Math.max(1, Math.ceil(wait / 1000))) });
    }
    const body = await readJson(req);
    const password = typeof body.password === "string" ? body.password : "";
    if (!hasAdmin()) throw httpError(409, "O administrador ainda não foi configurado.");
    const user = getAdminUser();
    const okPw = password.length > 0 && password.length <= 200 && user ? verifyPassword(password, user) : (dummyVerify(password), false);
    if (!okPw) {
      recordLoginFail(ip);
      throw httpError(401, "Credenciais inválidas.");
    }
    loginAttempts.delete(ip);
    const sess = createSession(req, res, user.id);
    addActivity("login", "no painel.");
    return sendJson(res, 200, { ok: true, csrf: sess.csrf });
  }

  /* -------- autenticado: logout -------- */
  if (route === "logout") {
    allow(["POST"]);
    requireAuth(req, res, { mutate: true });
    destroySession(req, res);
    addActivity("logout", "do painel.");
    return sendJson(res, 200, { ok: true });
  }

  /* -------- público: track (analytics sem cookies) -------- */
  if (route === "track") {
    allow(["POST"]);
    const ct = contentType(req);
    if (ct !== "application/json" && ct !== "text/plain") throw httpError(415, "Content-Type não suportado.");
    /* Respostas 204 antecipadas precisam descartar o corpo para não sujar o keep-alive. */
    const drain = () => { try { if (!req.complete) req.resume(); } catch { /* ignora */ } };
    if (req.headers.dnt === "1" || req.headers["sec-gpc"] === "1") { drain(); return sendJson(res, 204); }
    const ip = clientIp(req);
    if (!trackAllowed(ip)) { drain(); return sendJson(res, 204); }
    const raw = await readRawBody(req, TRACK_MAX_BODY);
    let data;
    try { data = JSON.parse(raw.toString("utf8")); } catch { throw httpError(400, "JSON inválido."); }
    if (!data || typeof data !== "object" || Array.isArray(data)) throw httpError(400, "JSON inválido.");
    let p = typeof data.path === "string" ? data.path.split("#")[0].split("?")[0] : "";
    if (!p || p.length > 200 || !/^\/[A-Za-z0-9._~\/%-]*$/.test(p)) return sendJson(res, 204); // ignora em silêncio
    if (p.startsWith("//") || /^\/(admin|api)(\/|$)/.test(p)) return sendJson(res, 204);
    if (/\/\.\.?(\/|$)/.test(p)) return sendJson(res, 204);
    if (p.length > 1) p = p.replace(/\/+$/, "") || "/";
    if (p === "/index.html") p = "/";
    if (BOT_RE.test(String(req.headers["user-agent"] || ""))) return sendJson(res, 204);
    const title = cleanLine(typeof data.title === "string" ? data.title : "").slice(0, 200);
    let refHost = "direct";
    if (typeof data.referrer === "string" && data.referrer) {
      try {
        const r = new URL(data.referrer);
        if (r.protocol === "http:" || r.protocol === "https:") {
          const mine = String(req.headers.host || "").toLowerCase().replace(/:\d+$/, "");
          const host = r.hostname.toLowerCase();
          const same = host === mine || host === "127.0.0.1" || host === "localhost";
          if (!same) refHost = host.slice(0, 100);
        }
      } catch { refHost = "direct"; }
    }
    recordView(p, title, refHost);
    return sendJson(res, 204);
  }

  /* -------- autenticado: posts -------- */
  if (route === "posts" && method === "GET") {
    requireAuth(req, res, { mutate: false });
    const { doc } = loadPostsDoc();
    const status = url.searchParams.get("status") || "all";
    const qRaw = String(url.searchParams.get("q") || "").trim().toLowerCase();
    let list = sortPostsRecent(doc.posts).map(postSummary);
    if (status === "published" || status === "draft") list = list.filter((p) => p.status === status);
    if (qRaw) list = list.filter((p) => (p.title + " " + p.slug + " " + (p.tags || []).join(" ")).toLowerCase().includes(qRaw));
    return sendJson(res, 200, {
      posts: list,
      counts: {
        total: doc.posts.length,
        published: doc.posts.filter((p) => p.status === "published").length,
        drafts: doc.posts.filter((p) => p.status === "draft").length
      },
      categories: CATEGORY_LIST
    });
  }
  if (route === "posts") {
    allow(["GET", "POST"]);
    const auth = requireAuth(req, res, { mutate: true });
    const input = await readJson(req, MAX_BODY);
    const { doc, raw } = loadPostsDoc();
    const prepared = preparePost(input, null);
    if (prepared.errors.length) return sendJson(res, 400, { error: prepared.errors[0].message, errors: prepared.errors });
    if (slugExists(doc, prepared.post.slug, prepared.post.id)) {
      return sendJson(res, 409, {
        error: `Já existe uma postagem com o slug “${prepared.post.slug}”. Escolha outro slug.`,
        field: "slug",
        suggestion: uniqueSlugSuggestion(doc, prepared.post.slug, prepared.post.id)
      });
    }
    const needBuild = prepared.post.status === "published";
    doc.posts.push(prepared.post);
    const result = commitPosts(raw, doc, needBuild);
    addActivity(needBuild ? "post.publish" : "post.draft", `“${prepared.post.title}” (${prepared.post.slug}).`);
    return sendJson(res, 201, { ok: true, post: postSummary(prepared.post), build: result.build });
  }
  if (seg[1] === "posts" && seg.length === 3) {
    const id = seg[2];
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw httpError(404, "Postagem não encontrada.");
    allow(["GET", "PUT", "DELETE"]);
    if (method === "GET") {
      requireAuth(req, res, { mutate: false });
      const { doc } = loadPostsDoc();
      const post = doc.posts.find((p) => p.id === id);
      if (!post) throw httpError(404, "Postagem não encontrada.");
      return sendJson(res, 200, {
        post: {
          ...post,
          bodyMarkdown: blocksToMarkdown(post.body || []),
          faqText: faqToText(post.faq || []),
          words: wordCount(post)
        },
        categories: CATEGORY_LIST
      });
    }
    if (method === "PUT") {
      requireAuth(req, res, { mutate: true });
      const { doc, raw } = loadPostsDoc();
      const idx = doc.posts.findIndex((p) => p.id === id);
      if (idx === -1) throw httpError(404, "Postagem não encontrada.");
      const existing = doc.posts[idx];
      const input = await readJson(req, MAX_BODY);
      const wantedStatus = input.status === undefined ? existing.status : input.status;
      if (existing.featured && wantedStatus === "draft") {
        throw httpError(409, "Postagens em destaque não podem ser despublicadas pelo painel: a home precisa de exatamente 3 destaques.");
      }
      const prepared = preparePost(input, existing);
      if (prepared.errors.length) return sendJson(res, 400, { error: prepared.errors[0].message, errors: prepared.errors });
      if (slugExists(doc, prepared.post.slug, id)) {
        return sendJson(res, 409, {
          error: `Já existe uma postagem com o slug “${prepared.post.slug}”. Escolha outro slug.`,
          field: "slug",
          suggestion: uniqueSlugSuggestion(doc, prepared.post.slug, id)
        });
      }
      const wasPublic = existing.status === "published";
      const isPublic = prepared.post.status === "published";
      doc.posts[idx] = prepared.post;
      const result = commitPosts(raw, doc, wasPublic || isPublic);
      const action = isPublic && !wasPublic ? "post.publish" : !isPublic && wasPublic ? "post.unpublish" : "post.update";
      addActivity(action, `“${prepared.post.title}” (${prepared.post.slug}).`);
      return sendJson(res, 200, { ok: true, post: postSummary(prepared.post), build: result.build });
    }
    /* DELETE */
    requireAuth(req, res, { mutate: true });
    const { doc, raw } = loadPostsDoc();
    const idx = doc.posts.findIndex((p) => p.id === id);
    if (idx === -1) throw httpError(404, "Postagem não encontrada.");
    const existing = doc.posts[idx];
    if (existing.featured) {
      throw httpError(409, "Postagens em destaque não podem ser excluídas pelo painel: a home precisa de exatamente 3 destaques.");
    }
    doc.posts.splice(idx, 1);
    const result = commitPosts(raw, doc, existing.status === "published");
    addActivity("post.delete", `“${existing.title}” (${existing.slug}).`);
    return sendJson(res, 200, { ok: true, removed: id, build: result.build });
  }

  /* -------- autenticado: estatísticas -------- */
  if (route === "stats") {
    allow(["GET"]);
    requireAuth(req, res, { mutate: false });
    return sendJson(res, 200, buildStatsResponse());
  }

  throw httpError(404, "Rota não encontrada.");
}

/* ================================================================ painel (HTML + assets) */
const ADMIN_PAGES = new Set(["/admin", "/admin/login", "/admin/setup"]);
const ADMIN_ASSETS = {
  "/admin/assets/admin.css": ["admin.css", "text/css; charset=utf-8"],
  "/admin/assets/admin.js": ["admin.js", "text/javascript; charset=utf-8"],
  "/admin/assets/auth.js": ["auth.js", "text/javascript; charset=utf-8"],
  "/admin/assets/theme.js": ["theme.js", "text/javascript; charset=utf-8"]
};
const NOT_FOUND_HTML = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Não encontrado — Hail Games</title><link rel="stylesheet" href="/admin/assets/admin.css"></head><body class="admin"><main class="adm-auth"><div class="adm-card adm-center"><p class="adm-kicker">Painel</p><h1>Página não encontrada</h1><p class="adm-muted">O endereço informado não existe no painel.</p><a class="adm-btn" href="/admin">Voltar ao painel</a></div></main></body></html>`;

function serveAdmin(req, res, pathname) {
  applyAdminHeaders(res, req);
  const method = req.method || "GET";
  if (ADMIN_ASSETS[pathname]) {
    if (method !== "GET" && method !== "HEAD") return sendText(res, 405, "Método não permitido.", { Allow: "GET, HEAD" });
    const [file, type] = ADMIN_ASSETS[pathname];
    let body, stat;
    const filePath = path.join(ASSETS_DIR, file);
    try { body = fs.readFileSync(filePath); stat = fs.statSync(filePath); } catch { return sendText(res, 404, "Não encontrado."); }
    res.statusCode = 200;
    return sendTextMaybeGzip(req, res, body, `${file}:${stat.mtimeMs}:${stat.size}`, type, "no-cache");
  }
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (!ADMIN_PAGES.has(clean)) return sendHtml(res, 404, NOT_FOUND_HTML);
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return sendHtml(res, 405, NOT_FOUND_HTML);
  }
  const authed = !!getSession(req);
  let pageFile;
  if (clean === "/admin") {
    if (!hasAdmin()) pageFile = "setup.html";
    else if (!authed) return redirect(res, "/admin/login");
    else pageFile = "app.html";
  } else if (clean === "/admin/login") {
    if (!hasAdmin() || authed) return redirect(res, "/admin");
    pageFile = "login.html";
  } else { /* /admin/setup */
    if (hasAdmin()) return redirect(res, "/admin/login");
    pageFile = "setup.html";
  }
  let html, st;
  const pagePath = path.join(PUBLIC_DIR, pageFile);
  try { html = fs.readFileSync(pagePath, "utf8"); st = fs.statSync(pagePath); } catch { return sendText(res, 500, "Painel indisponível."); }
  res.statusCode = 200;
  return sendTextMaybeGzip(req, res, Buffer.from(html, "utf8"), `${pageFile}:${st.mtimeMs}:${st.size}`, "text/html; charset=utf-8", "no-store");
}

/* ================================================================ site estático (opcional, mesma origem) */
const SITE_TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"
};
function serveSite(req, res, pathname) {
  baseHeaders(res, req);
  const method = req.method || "GET";
  if (method !== "GET" && method !== "HEAD") return sendText(res, 405, "Método não permitido.", { Allow: "GET, HEAD" });
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return sendText(res, 400, "Endereço inválido."); }
  const rel = decoded === "/" ? "/index.html" : decoded;
  const allowed =
    /^\/(index\.html|configuracoes\.html|post\.html|favicon\.svg)$/.test(rel) ||
    /^\/posts\/[a-z0-9-]+\.html$/.test(rel) ||
    /^\/(css|js)\/[a-z0-9-]+\.(css|js)$/.test(rel) ||
    /^\/assets\/[A-Za-z0-9_\/-]+\.(svg|png|jpg|jpeg|webp)$/.test(rel);
  if (!allowed || rel.includes("..") || rel.includes("\\") || rel.includes("\0")) return sendText(res, 404, "Não encontrado.");
  const file = path.resolve(ROOT, "." + rel);
  if (!file.startsWith(ROOT + path.sep)) return sendText(res, 404, "Não encontrado.");
  let stat;
  try { stat = fs.statSync(file); } catch { return sendText(res, 404, "Não encontrado."); }
  if (!stat.isFile()) return sendText(res, 404, "Não encontrado.");
  const ext = path.extname(file).toLowerCase();
  res.statusCode = 200;
  res.setHeader("Content-Type", SITE_TYPES[ext] || "application/octet-stream");
  res.setHeader("Cache-Control", ext === ".html" || ext === ".css" || ext === ".js" ? "no-cache" : "public, max-age=600");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (ext === ".html") {
    /* Injeta a marca de backend same-origin apenas na resposta deste servidor:
       o arquivo estático continua puro, e js/analytics.js só envia o beacon
       quando essa marca existe (em hospedagem estática não há requisição nem
       erro no console). */
    let html = fs.readFileSync(file, "utf8");
    if (!html.includes('name="hail-api"')) {
      html = html.replace("</head>", '  <meta name="hail-api" content="same-origin">\n</head>');
    }
    return sendTextMaybeGzip(req, res, Buffer.from(html, "utf8"), `${rel}:${stat.mtimeMs}:${stat.size}:api`, SITE_TYPES[ext], "no-cache");
  }
  if (ext === ".css" || ext === ".js" || ext === ".svg") {
    const buf = fs.readFileSync(file);
    return sendTextMaybeGzip(req, res, buf, `${rel}:${stat.mtimeMs}:${stat.size}`, SITE_TYPES[ext], ext === ".svg" ? "public, max-age=600" : "no-cache");
  }
  res.setHeader("Content-Length", String(stat.size));
  if (method === "HEAD") return res.end();
  fs.createReadStream(file).on("error", () => { if (!res.headersSent) sendText(res, 500, "Erro ao ler o arquivo."); else res.end(); }).pipe(res);
}

/* ================================================================ roteador */
async function handle(req, res) {
  let url;
  try { url = new URL(req.url || "/", "http://localhost"); } catch { return sendText(res, 400, "Endereço inválido."); }
  const pathname = url.pathname;
  if (pathname === "/api" || pathname.startsWith("/api/")) return handleApi(req, res, url, pathname);
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return serveAdmin(req, res, pathname);
  if (SERVE_SITE) return serveSite(req, res, pathname);
  baseHeaders(res, req);
  return sendText(res, 404, "Não encontrado.");
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    /* Se a resposta de erro sair antes de o corpo ser lido (401/403/409/429...),
       descarta o restante para manter a conexão keep-alive saudável. */
    try { if (!req.complete && !req.destroyed) req.resume(); } catch { /* ignora */ }
    const status = err && Number.isInteger(err.status) ? err.status : 500;
    if (status >= 500) console.error("[admin] erro:", (err && err.stack) || err);
    if (res.headersSent) { try { res.end(); } catch { /* ignora */ } return; }
    const message = status >= 500 ? "Erro interno do servidor." : (err && err.expose ? err.message : "Requisição inválida.");
    const extra = Object.assign({}, err && err.headers);
    if (status === 413) extra.Connection = "close";
    /* Respostas de erro da API nunca são armazenadas em cache. */
    if (req.url && req.url.startsWith("/api/")) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      if (extra.Allow) res.setHeader("Allow", extra.Allow);
      if (extra["Retry-After"]) res.setHeader("Retry-After", extra["Retry-After"]);
      if (extra.Connection) res.setHeader("Connection", extra.Connection);
      sendJson(res, status, { error: message });
    } else {
      sendText(res, status, message, extra.Allow ? { Allow: extra.Allow } : undefined);
    }
  });
});
server.requestTimeout = 30000;
server.headersTimeout = 20000;
server.keepAliveTimeout = 15000;
server.maxHeadersCount = 100;

function shutdown() {
  if (statsTimer) clearTimeout(statsTimer);
  statsTimer = null;
  flushStats();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => { try { flushStats(); } catch { /* ignora */ } });

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(POSTS_FILE)) {
  console.error(`[admin] data/posts.json não encontrado em ${DATA_DIR}. Rode: node scripts/migrate-to-json.mjs`);
  process.exit(1);
}
server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    console.error(`[admin] A porta ${PORT} em ${HOST} já está em uso. Encerre o processo antigo ou use outro PORT (ex.: PORT=8788 node admin/server.mjs).`);
    process.exit(1);
  }
  console.error("[admin] erro no servidor:", err && err.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`[admin] Hail Games: http://${HOST}:${PORT}/admin`);
  if (SERVE_SITE) console.log(`[admin] site estático também servido em http://${HOST}:${PORT}/`);
  console.log(`[admin] dados em ${DATA_DIR} · ${hasAdmin() ? "administrador configurado (login necessário)" : "primeiro acesso: crie a senha do administrador"}`);
});
