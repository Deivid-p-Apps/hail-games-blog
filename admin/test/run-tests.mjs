#!/usr/bin/env node
/* ======================================================================
   Hail Games — testes de segurança e funcionais do painel admin.
   Roda contra uma instância ISOLADA do servidor:
     - data dir temporário (auth.json, stats.json, activity.json próprios);
     - cópia temporária de data/posts.json (a fonte real não é tocada);
     - gera/remove um post de teste no site real e SEMPRE restaura as saídas
       (js/posts-data.js, posts/*.html) no finally, a partir da fonte real.
   Uso: node admin/test/run-tests.mjs
   A senha do admin de teste é aleatória, gerada em tempo de execução.
   ====================================================================== */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadWindowScript } from "../../scripts/lib/post-utils.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const GENERATOR = path.join(ROOT, "scripts", "generate-posts.mjs");
const VALIDATOR = path.join(ROOT, "scripts", "validate.mjs");
const REAL_DATA = path.join(ROOT, "data", "posts.json");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "hail-admin-test-"));
const TEST_DATA = path.join(TMP, "posts.json");
fs.copyFileSync(REAL_DATA, TEST_DATA);

/* Contagens reais da fonte (nada de números mágicos frágeis). */
const PUBLISHED_COUNT = JSON.parse(fs.readFileSync(TEST_DATA, "utf8")).posts.filter((p) => p.status === "published").length;
const GAMES_COUNT = (loadWindowScript("js/catalog-data.js").HAIL_GAMES || []).length;

const BROWSER_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36";
const PASSWORD = crypto.randomBytes(12).toString("base64url"); // 16 chars, aleatória
const LOCK_BASE_MS = 1500;
const TEST_SLUG = "teste-admin-fluxo-completo";
const TEST_TITLE = "Post de teste do painel <script>alert(1)</script>";
const TEST_TITLE_EDITED = "Post de teste do painel (título editado)";

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}

class Client {
  constructor(base) { this.base = base; this.cookie = null; this.csrf = null; }
  cookieHeader() { return this.cookie ? { Cookie: this.cookie } : {}; }
  storeCookie(res) {
    const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const m = /^hail_admin_sid=([^;]*)/.exec(c);
      if (!m) continue;
      const val = m[1];
      if (!val || /Max-Age=0/i.test(c)) this.cookie = null; else this.cookie = "hail_admin_sid=" + val;
    }
    return list;
  }
  async req(method, p, opts = {}) {
    const headers = Object.assign({}, this.cookieHeader(), opts.headers || {});
    let body;
    if (opts.rawBody !== undefined) { body = opts.rawBody; if (opts.contentType) headers["Content-Type"] = opts.contentType; }
    else if (opts.body !== undefined) { body = JSON.stringify(opts.body); headers["Content-Type"] = opts.contentType || "application/json"; }
    if (opts.csrf === true) headers["X-CSRF-Token"] = this.csrf || "";
    else if (typeof opts.csrf === "string") headers["X-CSRF-Token"] = opts.csrf;
    if (opts.ua) headers["User-Agent"] = opts.ua;
    let res;
    for (let attempt = 0; ; attempt++) {
      try { res = await fetch(this.base + p, { method, headers, body, redirect: "manual" }); break; }
      catch (err) {
        /* Conexão keep-alive ociosa pode ser fechada pelo servidor (ex.: durante
           o validate.mjs, que leva alguns segundos): repete uma vez em socket novo. */
        if (attempt < 1) { headers.Connection = "close"; await new Promise((r) => setTimeout(r, 80)); continue; }
        throw err;
      }
    }
    const setCookies = this.storeCookie(res);
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* não é JSON */ }
    return { status: res.status, headers: res.headers, setCookies, text, json };
  }
  async login(password) {
    const r = await this.req("POST", "/api/login", { body: { password } });
    if (r.status === 200 && r.json) this.csrf = r.json.csrf;
    return r;
  }
}

const results = [];
let group = "";
function section(name) { group = name; console.log(`\n── ${name} ──`); }
async function test(name, fn) {
  try {
    await fn();
    results.push({ group, name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (err) {
    const detail = err && err.cause ? `${err.message} (cause: ${err.cause.code || err.cause.message || err.cause})` : err.message;
    results.push({ group, name, ok: false, error: detail });
    console.log(`  FAIL  ${name}\n        ${String(detail).split("\n").join("\n        ")}`);
  }
}

/* Corpo dentro do formato enxuto (200–450 palavras no artigo completo):
   mantém h2, lista, lista numerada e citação para conferir a renderização. */
const makeLongBody = (extra = "") => {
  const para = "Este parágrafo existe apenas para o teste automatizado do painel administrativo do blog Hail Games e descreve como o jogo se comporta no celular durante a sessão de teste, sem inventar dados que o vídeo não informa. ";
  const parts = ["## Sobre este teste", extra + " " + para.repeat(2)];
  for (let i = 1; i <= 2; i++) parts.push(`## Seção de teste ${i}`, para.repeat(2));
  parts.push("## Detalhes finais do teste", para.repeat(1));
  parts.push("- Primeiro item da lista de teste", "- Segundo item da lista de teste", "", "1. Primeiro passo numerado", "2. Segundo passo numerado", "", "> Uma citação de teste para conferir a renderização.");
  return parts.join("\n\n");
};
/* Corpo que estoura o máximo de 450 palavras do formato enxuto. */
const makeOverBody = () => {
  const para = "Este parágrafo existe apenas para o teste automatizado do painel administrativo do blog Hail Games e descreve como o jogo se comporta no celular durante a sessão de teste, sem inventar dados que o vídeo não informa. ";
  return ["## Sobre este teste", para.repeat(19)].join("\n\n");
};
const SUMMARY_OK = "Resumo de teste do painel administrativo do blog do canal Hail Games para validar o formato enxuto.";

let serverProc = null;
let exitCode = 0;

async function main() {
  /* Garante saídas restauradas ao final, mesmo em falha. */
  const restore = () => {
    try {
      spawnSync(process.execPath, [GENERATOR, `--data=${REAL_DATA}`], { cwd: ROOT, encoding: "utf8", timeout: 30000 });
      const postsDir = path.join(ROOT, "posts");
      for (const f of fs.readdirSync(postsDir)) {
        if (f.endsWith(".html") && !fs.readFileSync(path.join(ROOT, "js", "posts-data.js"), "utf8").includes(`"slug": "${f.replace(/\.html$/, "")}"`)) {
          try { fs.unlinkSync(path.join(postsDir, f)); } catch { /* ignora */ }
        }
      }
    } catch (e) { console.error("Falha ao restaurar saídas:", e.message); }
  };

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = Object.assign({}, process.env, {
    HOST: "127.0.0.1", PORT: String(port), HAIL_DATA_DIR: TMP,
    HAIL_RATE_LOCK_BASE_MS: String(LOCK_BASE_MS), HAIL_LOGIN_MAX: "5", TRUST_PROXY: "0", SERVE_SITE: "1"
  });
  serverProc = spawn(process.execPath, [path.join(ROOT, "admin", "server.mjs")], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  let serverLog = "";
  serverProc.stdout.on("data", (d) => { serverLog += d; });
  serverProc.stderr.on("data", (d) => { serverLog += d; });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(base + "/api/session"); if (r.ok) { ready = true; break; } } catch { /* esperando */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!ready) throw new Error("Servidor de teste não subiu. Log:\n" + serverLog);
  const runValidate = (file) => spawnSync(process.execPath, [VALIDATOR, `--data=${file}`], { cwd: ROOT, encoding: "utf8", timeout: 60000 });
  const anon = new Client(base);
  const admin = new Client(base);
  let testId = null;
  let originalSeedSlug = null;

  try {
    /* ============================================================ SETUP */
    section("Primeiro acesso (setup) e sessão");
    await test("sem admin: /api/session informa setupRequired e nenhuma sessão", async () => {
      const r = await anon.req("GET", "/api/session");
      assert.equal(r.status, 200);
      assert.equal(r.json.setupRequired, true);
      assert.equal(r.json.authenticated, false);
      assert.equal(r.json.csrf, null);
    });
    await test("sem admin: GET /admin mostra a tela de setup (200)", async () => {
      const r = await anon.req("GET", "/admin");
      assert.equal(r.status, 200);
      assert.match(r.text, /Crie a senha do administrador/);
      assert.match(r.text, /\/api\/setup|auth\.js/);
    });
    await test("sem admin: GET /admin/login redireciona para /admin (setup)", async () => {
      const r = await anon.req("GET", "/admin/login");
      assert.equal(r.status, 302);
      assert.equal(r.headers.get("location"), "/admin");
    });
    await test("sem sessão: APIs admin respondem 401 (GET/POST/PUT/DELETE)", async () => {
      for (const [m, p] of [["GET", "/api/posts"], ["GET", "/api/stats"], ["GET", "/api/posts/seed-sonic-rush-rescreened-android"], ["POST", "/api/posts"], ["PUT", "/api/posts/seed-sonic-rush-rescreened-android"], ["DELETE", "/api/posts/seed-sonic-rush-rescreened-android"], ["POST", "/api/logout"]]) {
        const r = await anon.req(m, p, m === "GET" || m === "DELETE" ? {} : { body: { title: "x" } });
        assert.equal(r.status, 401, `${m} ${p} deveria ser 401 e foi ${r.status}`);
      }
    });
    await test("sem admin: login é recusado com 409 (configure primeiro)", async () => {
      const r = await anon.req("POST", "/api/login", { body: { password: "qualquer-senha-longa" } });
      assert.equal(r.status, 409);
    });
    await test("setup: senha curta (<10) é recusada com 400", async () => {
      const r = await anon.req("POST", "/api/setup", { body: { password: "123456789" } });
      assert.equal(r.status, 400);
    });
    await test("setup: Content-Type text/plain é recusado com 415", async () => {
      const r = await anon.req("POST", "/api/setup", { rawBody: JSON.stringify({ password: "senha-longa-123" }), contentType: "text/plain" });
      assert.equal(r.status, 415);
    });
    await test("setup: Origin de outro domínio é recusado com 403", async () => {
      const r = await anon.req("POST", "/api/setup", { body: { password: "senha-longa-123" }, headers: { Origin: "https://outro-dominio.test" } });
      assert.equal(r.status, 403);
    });
    await test("setup válido cria admin, loga e devolve CSRF + cookie HttpOnly/SameSite=Strict", async () => {
      const r = await admin.req("POST", "/api/setup", { body: { password: PASSWORD } });
      assert.equal(r.status, 201, r.text);
      assert.ok(r.json.csrf && r.json.csrf.length >= 32);
      const sc = r.setCookies.find((c) => c.startsWith("hail_admin_sid="));
      assert.ok(sc, "sem Set-Cookie de sessão");
      assert.match(sc, /HttpOnly/i); assert.match(sc, /SameSite=Strict/i); assert.match(sc, /Path=\//i); assert.match(sc, /Max-Age=\d+/i);
      assert.ok(!/;\s*Secure/i.test(sc), "cookie não deve ser Secure em HTTP local");
      assert.ok(admin.cookie && admin.cookie.length >= 50 && admin.cookie.startsWith("hail_admin_sid="), "cookie de sessão ausente/curto");
      admin.csrf = r.json.csrf;
    });
    await test("data/auth.json guarda só hash scrypt com salt (sem senha em texto) e modo 600", async () => {
      const file = path.join(TMP, "auth.json");
      assert.ok(fs.existsSync(file));
      const raw = fs.readFileSync(file, "utf8");
      assert.ok(!raw.includes(PASSWORD), "senha em texto encontrada no auth.json");
      const auth = JSON.parse(raw);
      const u = auth.users[0];
      assert.match(u.salt, /^[0-9a-f]{32}$/);
      assert.match(u.hash, /^[0-9a-f]{128}$/);
      assert.equal(u.hash, crypto.scryptSync(PASSWORD, Buffer.from(u.salt, "hex"), 64, { N: u.params.N, r: u.params.r, p: u.params.p, maxmem: 64 * 1024 * 1024 }).toString("hex"));
      const mode = fs.statSync(file).mode & 0o777;
      assert.equal(mode, 0o600, "auth.json deveria ter permissão 600");
    });
    await test("segundo setup é recusado (409) e não altera o admin", async () => {
      const outro = new Client(base);
      const r = await outro.req("POST", "/api/setup", { body: { password: "outra-senha-qualquer-123" } });
      assert.equal(r.status, 409);
      const before = fs.readFileSync(path.join(TMP, "auth.json"), "utf8");
      assert.ok(before.includes(JSON.parse(before).users[0].hash));
    });
    await test("GET /admin/setup depois de configurado redireciona para /admin/login", async () => {
      const r = await anon.req("GET", "/admin/setup");
      assert.equal(r.status, 302);
      assert.equal(r.headers.get("location"), "/admin/login");
    });
    await test("GET /admin sem sessão redireciona para /admin/login; com sessão entrega o painel", async () => {
      const r1 = await anon.req("GET", "/admin");
      assert.equal(r1.status, 302); assert.equal(r1.headers.get("location"), "/admin/login");
      const r2 = await admin.req("GET", "/admin");
      assert.equal(r2.status, 200); assert.match(r2.text, /id="view"/);
      assert.match(r2.text, /data-logout/);
    });
    await test(`com sessão: GET /api/posts lista os ${PUBLISHED_COUNT} artigos publicados`, async () => {
      const r = await admin.req("GET", "/api/posts");
      assert.equal(r.status, 200);
      assert.equal(r.json.posts.length, PUBLISHED_COUNT);
      assert.equal(r.json.counts.published, PUBLISHED_COUNT);
      assert.equal(r.json.counts.drafts, 0);
      assert.ok(r.json.categories.some((c) => c.key === "port-nativo"));
    });
    await test("cookie vira Secure quando X-Forwarded-Proto=https", async () => {
      const c = new Client(base);
      const r = await c.req("POST", "/api/login", { body: { password: PASSWORD }, headers: { "X-Forwarded-Proto": "https" } });
      assert.equal(r.status, 200);
      const sc = r.setCookies.find((x) => x.startsWith("hail_admin_sid="));
      assert.match(sc, /;\s*Secure/i);
      assert.match(sc, /HttpOnly/i); assert.match(sc, /SameSite=Strict/i);
    });

    /* ============================================================ LOGIN / RATE LIMIT */
    section("Login, rotação de sessão e rate limit");
    await test("login correto rotaciona a sessão (cookie antigo é invalidado)", async () => {
      const oldCookie = admin.cookie;
      const r = await admin.req("POST", "/api/login", { body: { password: PASSWORD } });
      assert.equal(r.status, 200);
      assert.ok(admin.cookie && admin.cookie !== oldCookie, "token de sessão não rotacionou");
      admin.csrf = r.json.csrf;
      const stale = new Client(base); stale.cookie = oldCookie;
      const r2 = await stale.req("GET", "/api/posts");
      assert.equal(r2.status, 401, "cookie antigo deveria estar inválido");
    });
    await test("login errado responde 401 genérico (sem revelar usuário) e 5 falhas disparam 429 com Retry-After", async () => {
      const bad = new Client(base);
      for (let i = 0; i < 5; i++) {
        const r = await bad.req("POST", "/api/login", { body: { password: "senha-errada-" + i + "-xxxx" } });
        assert.equal(r.status, 401, `tentativa ${i + 1}: ${r.status}`);
        assert.equal(r.json.error, "Credenciais inválidas.");
      }
      const locked = await bad.req("POST", "/api/login", { body: { password: PASSWORD } });
      assert.equal(locked.status, 429, "6ª tentativa deveria ser 429 mesmo com senha certa");
      assert.ok(Number(locked.headers.get("retry-after")) > 0, "sem Retry-After");
      assert.match(locked.json.error, /Muitas tentativas/);
    });
    await test("após o bloqueio expirar, login correto volta a funcionar (sessão existente seguia válida)", async () => {
      await new Promise((r) => setTimeout(r, LOCK_BASE_MS + 400));
      const c = new Client(base);
      const r = await c.req("POST", "/api/login", { body: { password: PASSWORD } });
      assert.equal(r.status, 200);
      assert.ok(r.json.csrf);
      const still = await admin.req("GET", "/api/posts");
      assert.equal(still.status, 200);
    });
    await test("sessão com cookie adulterado é rejeitada (401)", async () => {
      const c = new Client(base); c.cookie = crypto.randomBytes(32).toString("base64url");
      const r = await c.req("GET", "/api/posts");
      assert.equal(r.status, 401);
    });
    await test("logout sem CSRF → 403; com CSRF → 200 e cookie invalidado", async () => {
      const c = new Client(base);
      await c.login(PASSWORD);
      const c2 = new Client(base); c2.cookie = c.cookie; c2.csrf = null;
      const r0 = await c2.req("POST", "/api/logout");
      assert.equal(r0.status, 403);
      const oldCookie = c.cookie;
      const r1 = await c.req("POST", "/api/logout", { csrf: true });
      assert.equal(r1.status, 200);
      assert.ok(/Max-Age=0/i.test(r1.setCookies.find((x) => x.startsWith("hail_admin_sid=")) || ""), "cookie não foi limpo no logout");
      const after = new Client(base); after.cookie = oldCookie;
      const r2 = await after.req("GET", "/api/posts");
      assert.equal(r2.status, 401, "sessão continuou válida após logout");
    });

    /* ============================================================ CSRF + POSTS */
    section("CSRF, validação e ciclo de vida das postagens");
    const draftPayload = { title: TEST_TITLE, slug: TEST_SLUG, summary: SUMMARY_OK, lead: "Lead de teste.", body: "## Título\n\nTexto curto de rascunho.", category: "guias", tags: "teste, painel", videoId: "", faqText: "", status: "draft" };
    await test("POST /api/posts sem X-CSRF-Token → 403; com token errado → 403", async () => {
      const r1 = await admin.req("POST", "/api/posts", { body: draftPayload });
      assert.equal(r1.status, 403);
      const r2 = await admin.req("POST", "/api/posts", { body: draftPayload, csrf: "token-invalido" });
      assert.equal(r2.status, 403);
      assert.match(r2.json.error, /CSRF/);
    });
    await test("Origin de outro site em mutação autenticada → 403", async () => {
      const r = await admin.req("POST", "/api/posts", { body: draftPayload, csrf: true, headers: { Origin: "https://evil.test" } });
      assert.equal(r.status, 403);
    });
    await test("criar rascunho com CSRF → 201, sem HTML público e sem entrar em js/posts-data.js", async () => {
      const htmlBefore = fs.readFileSync(path.join(ROOT, "js", "posts-data.js"), "utf8");
      const r = await admin.req("POST", "/api/posts", { body: draftPayload, csrf: true });
      assert.equal(r.status, 201, r.text);
      assert.equal(r.json.post.status, "draft");
      assert.equal(r.json.post.slug, TEST_SLUG);
      assert.ok(!fs.existsSync(path.join(ROOT, "posts", TEST_SLUG + ".html")), "rascunho gerou HTML público");
      const htmlAfter = fs.readFileSync(path.join(ROOT, "js", "posts-data.js"), "utf8");
      assert.equal(htmlAfter, htmlBefore, "rascunho alterou js/posts-data.js");
      testId = r.json.post.id;
      assert.match(testId, /^p_[0-9a-f]{12}$/);
      assert.equal(r.json.post.featured, false);
      assert.equal(r.json.post.seed, false);
      const today = new Date(); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      assert.equal(r.json.post.date, iso, "date deveria ser a data real do dia");
      assert.equal(r.json.post.readingTime, Math.ceil(r.json.post.words / 200));
      const list = await admin.req("GET", "/api/posts");
      assert.equal(list.json.counts.drafts, 1);
      assert.equal(list.json.counts.published, PUBLISHED_COUNT);
    });
    await test("validações rejeitam slug inválido/traversal, videoId, categoria, download http, FAQ (>3) e tag longa", async () => {
      const base = Object.assign({}, draftPayload, { title: "Outro teste", slug: "" });
      const cases = [
        [{ slug: "../etc/passwd" }, 400, /slug/i],
        [{ slug: "Slug Com Espaco" }, 400, /slug/i],
        [{ slug: "a/b" }, 400, /slug/i],
        [{ slug: "ok-slug", videoId: "curto" }, 400, /vídeo/i],
        [{ slug: "ok-slug", category: "hackeado" }, 400, /Categoria/i],
        [{ slug: "ok-slug", download: { label: "Baixar", url: "http://inseguro.test/apk", note: "x" } }, 400, /https/i],
        [{ slug: "ok-slug", download: { label: "Baixar", url: "javascript:alert(1)", note: "x" } }, 400, /https/i],
        [{ slug: "ok-slug", faqText: "P1? | R1.\nP2? | R2.\nP3? | R3.\nP4? | R4." }, 400, /FAQ/i],
        [{ slug: "ok-slug", status: "published", summary: "Resumo curto demais." }, 400, /resumo/i],
        [{ slug: "ok-slug", tags: "a".repeat(31) }, 400, /Tag/i]
      ];
      for (const [patch, status, re] of cases) {
        const r = await admin.req("POST", "/api/posts", { body: Object.assign({}, base, patch), csrf: true });
        assert.equal(r.status, status, JSON.stringify(patch) + " → " + r.status + " " + r.text);
        assert.match(r.json.error, re);
      }
    });
    await test("slug duplicado → 409 com sugestão de sufixo -2", async () => {
      const r = await admin.req("POST", "/api/posts", { body: draftPayload, csrf: true });
      assert.equal(r.status, 409);
      assert.equal(r.json.suggestion, TEST_SLUG + "-2");
      assert.match(r.json.error, /já existe/i);
    });
    await test("publicar fora do formato enxuto (<200 ou >450 palavras, resumo curto, frase proibida) → 400 com mensagem clara", async () => {
      const publish = (patch) => admin.req("PUT", "/api/posts/" + testId, { body: Object.assign({}, draftPayload, { status: "published" }, patch), csrf: true });
      const short = await publish({});
      assert.equal(short.status, 400);
      assert.match(short.json.error, /200 palavras/);
      const over = await publish({ body: makeOverBody() });
      assert.equal(over.status, 400);
      assert.match(over.json.error, /450 palavras/);
      const shortSummary = await publish({ body: makeLongBody(), summary: "Resumo curto demais." });
      assert.equal(shortSummary.status, 400);
      assert.match(shortSummary.json.error, /resumo/i);
      const banned = await publish({ body: makeLongBody("Quando o método não é informado no vídeo eu escrevo não informado. ") });
      assert.equal(banned.status, 400);
      assert.match(banned.json.error, /formato enxuto/i);
    });
    const fullPayload = () => Object.assign({}, draftPayload, {
      title: TEST_TITLE, body: makeLongBody("Aviso: <img src=x onerror=alert(1)> e <script>window.__xss=1</script>."),
      faqText: "Pergunta de teste um? | Resposta de teste um.\nPergunta de teste dois? | Resposta de teste dois.\nPergunta de teste três? | Resposta de teste três.",
      tags: "teste, painel, segurança", status: "published"
    });
    await test("publicar (PUT status=published) gera posts/<slug>.html, atualiza js/posts-data.js e validate.mjs passa", async () => {
      const before = fs.readFileSync(path.join(ROOT, "js", "posts-data.js"), "utf8");
      const r = await admin.req("PUT", "/api/posts/" + testId, { body: fullPayload(), csrf: true });
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.post.status, "published");
      assert.ok(r.json.build && /artigos publicados/.test(r.json.build));
      const htmlFile = path.join(ROOT, "posts", TEST_SLUG + ".html");
      assert.ok(fs.existsSync(htmlFile), "HTML não foi gerado");
      const html = fs.readFileSync(htmlFile, "utf8");
      assert.ok(html.includes("<h2>Sobre este teste</h2>"));
      assert.ok(html.includes("<ol>") && html.includes("<ul>") && html.includes("<blockquote>"));
      assert.ok(html.includes('<dl class="faq-list">'), "FAQ não renderizado");
      assert.ok(html.includes("Pergunta de teste três?"), "FAQ ausente");
      assert.ok(html.includes("<title>Post de teste do painel &lt;script&gt;alert(1)&lt;/script&gt; — Hail Games</title>"), "título não escapado");
      assert.ok(!html.includes("<script>alert(1)</script>"), "XSS: script cru no HTML");
      assert.ok(!html.includes("<img src=x onerror"), "XSS: img cru no HTML");
      assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"), "texto do corpo deveria aparecer escapado");
      const data = fs.readFileSync(path.join(ROOT, "js", "posts-data.js"), "utf8");
      assert.ok(data !== before && data.includes(`"slug": "${TEST_SLUG}"`));
      assert.equal((data.match(/"slug":/g) || []).length, PUBLISHED_COUNT + 1);
      assert.equal((data.match(/"featured": true/g) || []).length, 3, "destaques mudaram de contagem");
      const v = runValidate(TEST_DATA);
      assert.equal(v.status, 0, "validate.mjs falhou:\n" + v.stdout.split("\n").filter((l) => l.includes("FALHA")).slice(0, 10).join("\n"));
      assert.match(v.stdout, /VALIDAÇÃO OK/);
      assert.match(v.stdout, new RegExp(String(PUBLISHED_COUNT + 1) + " publicados"));
    });
    await test("editar título reflete no HTML e em js/posts-data.js; id, data e leitura permanecem estáveis", async () => {
      const before = (await admin.req("GET", "/api/posts/" + testId)).json.post;
      const r = await admin.req("PUT", "/api/posts/" + testId, { body: Object.assign(fullPayload(), { title: TEST_TITLE_EDITED, body: before.bodyMarkdown, bodyUnchanged: true }), csrf: true });
      assert.equal(r.status, 200, r.text);
      const html = fs.readFileSync(path.join(ROOT, "posts", TEST_SLUG + ".html"), "utf8");
      assert.ok(html.includes("<title>" + TEST_TITLE_EDITED + " — Hail Games</title>"));
      assert.ok(html.includes('<h1 class="post-title">' + TEST_TITLE_EDITED + "</h1>"));
      const after = (await admin.req("GET", "/api/posts/" + testId)).json.post;
      assert.equal(after.id, before.id);
      assert.equal(after.date, before.date);
      assert.equal(after.createdAt, before.createdAt);
      assert.equal(after.readingTime, before.readingTime);
      assert.equal(after.words, before.words);
    });
    await test("alterar slug de post publicado remove o HTML antigo e cria o novo", async () => {
      const r = await admin.req("PUT", "/api/posts/" + testId, { body: Object.assign(fullPayload(), { title: TEST_TITLE_EDITED, slug: TEST_SLUG + "-renomeado", bodyUnchanged: true }), csrf: true });
      assert.equal(r.status, 200, r.text);
      assert.ok(!fs.existsSync(path.join(ROOT, "posts", TEST_SLUG + ".html")), "HTML antigo ficou órfão");
      assert.ok(fs.existsSync(path.join(ROOT, "posts", TEST_SLUG + "-renomeado.html")));
      const data = fs.readFileSync(path.join(ROOT, "js", "posts-data.js"), "utf8");
      assert.ok(!data.includes(`"slug": "${TEST_SLUG}"`) && data.includes(`"slug": "${TEST_SLUG}-renomeado"`));
      assert.equal(runValidate(TEST_DATA).status, 0);
    });
    await test("despublicar volta a ser rascunho e remove o HTML; publicar de novo recria", async () => {
      const p = (await admin.req("GET", "/api/posts/" + testId)).json.post;
      const r1 = await admin.req("PUT", "/api/posts/" + testId, { body: Object.assign(fullPayload(), { title: TEST_TITLE_EDITED, slug: TEST_SLUG + "-renomeado", body: p.bodyMarkdown, bodyUnchanged: true, status: "draft" }), csrf: true });
      assert.equal(r1.status, 200, r1.text);
      assert.ok(!fs.existsSync(path.join(ROOT, "posts", TEST_SLUG + "-renomeado.html")));
      assert.ok(!fs.readFileSync(path.join(ROOT, "js", "posts-data.js"), "utf8").includes(TEST_SLUG + "-renomeado"));
      const r2 = await admin.req("PUT", "/api/posts/" + testId, { body: Object.assign(fullPayload(), { title: TEST_TITLE_EDITED, slug: TEST_SLUG + "-renomeado", body: p.bodyMarkdown, bodyUnchanged: true, status: "published" }), csrf: true });
      assert.equal(r2.status, 200, r2.text);
      assert.ok(fs.existsSync(path.join(ROOT, "posts", TEST_SLUG + "-renomeado.html")));
      assert.equal(runValidate(TEST_DATA).status, 0);
    });
    await test("post em destaque (featured) não pode ser despublicado nem excluído → 409", async () => {
      const featured = (await admin.req("GET", "/api/posts")).json.posts.find((p) => p.featured);
      assert.ok(featured);
      const r1 = await admin.req("PUT", "/api/posts/" + featured.id, { body: { title: featured.title, slug: featured.slug, status: "draft" }, csrf: true });
      assert.equal(r1.status, 409);
      const r2 = await admin.req("DELETE", "/api/posts/" + featured.id, { csrf: true });
      assert.equal(r2.status, 409);
      originalSeedSlug = featured.slug;
    });
    await test("editar só o título de um artigo seed preserva os blocos, lead, FAQ e download", async () => {
      const id = "seed-sonic-rush-rescreened-android";
      const before = (await admin.req("GET", "/api/posts/" + id)).json.post;
      assert.ok(Array.isArray(before.body) && before.body.length > 0, "seed deveria ter corpo em blocos");
      const r = await admin.req("PUT", "/api/posts/" + id, {
        csrf: true,
        body: {
          title: before.title + " (edição de teste)", slug: before.slug, summary: before.summary, lead: before.lead,
          body: before.bodyMarkdown, bodyUnchanged: true, category: before.categories[0], tags: before.tags.join(", "),
          videoId: before.videoId || "", download: before.download || null, faqText: before.faqText, status: "published"
        }
      });
      assert.equal(r.status, 200, r.text);
      const after = (await admin.req("GET", "/api/posts/" + id)).json.post;
      assert.deepEqual(after.body, before.body, "blocos alterados ao editar só o título");
      assert.equal(after.lead, before.lead, "lead perdido");
      assert.deepEqual(after.faq, before.faq, "FAQ perdido");
      assert.ok(after.download && after.download.url === before.download.url, "download perdido");
      const html = fs.readFileSync(path.join(ROOT, "posts", before.slug + ".html"), "utf8");
      assert.ok(html.includes(before.title + " (edição de teste)"));
      assert.ok(html.includes('<div class="download-box">'));
      assert.equal(runValidate(TEST_DATA).status, 0);
      /* Reverte o título do seed. */
      const back = await admin.req("PUT", "/api/posts/" + id, {
        csrf: true,
        body: {
          title: before.title, slug: before.slug, summary: before.summary, lead: before.lead,
          body: before.bodyMarkdown, bodyUnchanged: true, category: before.categories[0], tags: before.tags.join(", "),
          videoId: before.videoId || "", download: before.download || null, faqText: before.faqText, status: "published"
        }
      });
      assert.equal(back.status, 200, back.text);
    });
    await test("artigos de lançamento: publicar sem FAQ ou sem o download do Sonic é bloqueado", async () => {
      const id = "seed-sonic-rush-rescreened-android";
      const before = (await admin.req("GET", "/api/posts/" + id)).json.post;
      const base = { title: before.title, slug: before.slug, summary: before.summary, lead: before.lead, body: before.bodyMarkdown, bodyUnchanged: true, category: before.categories[0], tags: before.tags.join(", "), videoId: before.videoId || "", download: before.download || null, faqText: before.faqText, status: "published" };
      const r1 = await admin.req("PUT", "/api/posts/" + id, { csrf: true, body: Object.assign({}, base, { faqText: "" }) });
      assert.equal(r1.status, 400); assert.match(r1.json.error, /FAQ/);
      const r2 = await admin.req("PUT", "/api/posts/" + id, { csrf: true, body: Object.assign({}, base, { download: null }) });
      assert.equal(r2.status, 400); assert.match(r2.json.error, /download/i);
    });
    await test("payload gigante (600 KB) → 413; Content-Type inválido → 415", async () => {
      const big = JSON.stringify({ title: "grande", body: "x".repeat(600 * 1024) });
      const r = await admin.req("POST", "/api/posts", { rawBody: big, contentType: "application/json", csrf: true });
      assert.equal(r.status, 413, "esperado 413, veio " + r.status);
      const r2 = await admin.req("POST", "/api/posts", { rawBody: JSON.stringify(draftPayload), contentType: "text/plain", csrf: true });
      assert.equal(r2.status, 415);
    });
    await test(`excluir post de teste remove HTML, atualiza índice, volta a ${PUBLISHED_COUNT} publicados e validate.mjs passa`, async () => {
      const r = await admin.req("DELETE", "/api/posts/" + testId, { csrf: true });
      assert.equal(r.status, 200, r.text);
      assert.ok(!fs.existsSync(path.join(ROOT, "posts", TEST_SLUG + "-renomeado.html")), "HTML não foi apagado");
      assert.ok(!fs.existsSync(path.join(ROOT, "posts", TEST_SLUG + ".html")));
      const data = fs.readFileSync(path.join(ROOT, "js", "posts-data.js"), "utf8");
      assert.ok(!data.includes(TEST_SLUG));
      assert.equal((data.match(/"slug":/g) || []).length, PUBLISHED_COUNT);
      const list = await admin.req("GET", "/api/posts");
      assert.equal(list.json.counts.published, PUBLISHED_COUNT);
      assert.equal(list.json.counts.drafts, 0);
      const v = runValidate(REAL_DATA);
      assert.equal(v.status, 0, v.stdout.split("\n").filter((l) => l.includes("FALHA")).join("\n"));
      assert.match(v.stdout, /VALIDAÇÃO OK/);
      const r2 = await admin.req("DELETE", "/api/posts/" + testId, { csrf: true });
      assert.equal(r2.status, 404);
    });
    await test("métodos e rotas desconhecidas: 404/405 com Allow", async () => {
      const r1 = await anon.req("GET", "/api/nao-existe");
      assert.equal(r1.status, 404);
      const r2 = await admin.req("GET", "/api/login");
      assert.equal(r2.status, 405); assert.match(r2.headers.get("allow") || "", /POST/);
      const r3 = await admin.req("DELETE", "/api/posts", { csrf: true });
      assert.equal(r3.status, 405);
      const r4 = await admin.req("GET", "/admin/nao-existe");
      assert.equal(r4.status, 404);
      const r5 = await admin.req("POST", "/admin", { body: {} });
      assert.equal(r5.status, 405);
      const r6 = await admin.req("GET", "/api/posts/..%2F..%2Fetc%2Fpasswd");
      assert.equal(r6.status, 404);
    });

    /* ============================================================ TRACK / STATS */
    section("Analytics sem cookies (/api/track + /api/stats)");
    await test("track registra visitas válidas e ignora /admin, /api, DNT, bot e caminho inválido", async () => {
      const t = (body, headers = {}) => anon.req("POST", "/api/track", { body, ua: BROWSER_UA, headers });
      let r = await t({ path: "/posts/sonic-rush-rescreened-android.html", title: "Sonic Rush no Android — Hail Games", referrer: "https://www.google.com/search?q=hail+games" });
      assert.equal(r.status, 204);
      r = await t({ path: "/?utm=1#inicio", title: "Hail Games", referrer: "" });
      assert.equal(r.status, 204);
      r = await t({ path: "/admin", title: "Painel", referrer: "" }); assert.equal(r.status, 204);
      r = await t({ path: "/api/stats", title: "x", referrer: "" }); assert.equal(r.status, 204);
      r = await t({ path: "/index.html", title: "Hail Games", referrer: "" }, { DNT: "1" }); assert.equal(r.status, 204);
      r = await anon.req("POST", "/api/track", { body: { path: "/", title: "x" }, ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" });
      assert.equal(r.status, 204);
      r = await anon.req("POST", "/api/track", { body: { path: "/", title: "x" }, ua: "Mozilla/5.0 (compatible; Googlebot/2.1)" });
      assert.equal(r.status, 204);
      r = await t({ path: "//evil.test/x", title: "x", referrer: "" }); assert.equal(r.status, 204);
      r = await t({ path: "/../data/auth.json", title: "x", referrer: "" }); assert.equal(r.status, 204);
    });
    await test("track: GPC (Sec-GPC: 1) é ignorado; UA de ferramenta (curl) conta normalmente para testes manuais", async () => {
      let r = await anon.req("POST", "/api/track", { body: { path: "/configuracoes.html", title: "x" }, ua: BROWSER_UA, headers: { "Sec-GPC": "1" } });
      assert.equal(r.status, 204);
      r = await anon.req("POST", "/api/track", { body: { path: "/", title: "Hail Games", referrer: "" }, ua: "curl/8.11.0" });
      assert.equal(r.status, 204);
    });
    await test("track rejeita corpo inválido (400), gigante (413) e método errado (405)", async () => {
      assert.equal((await anon.req("POST", "/api/track", { rawBody: "{nao-json", contentType: "application/json", ua: BROWSER_UA })).status, 400);
      assert.equal((await anon.req("POST", "/api/track", { rawBody: JSON.stringify({ path: "/", pad: "x".repeat(9000) }), contentType: "application/json", ua: BROWSER_UA })).status, 413);
      assert.equal((await anon.req("GET", "/api/track")).status, 405);
    });
    await test("/api/stats exige sessão e devolve números coerentes com o registrado", async () => {
      assert.equal((await anon.req("GET", "/api/stats")).status, 401);
      const r = await admin.req("GET", "/api/stats");
      assert.equal(r.status, 200);
      const s = r.json;
      assert.equal(s.views.today, 3);
      assert.equal(s.views.last7, 3);
      assert.equal(s.views.last30, 3);
      assert.equal(s.views.total, 3);
      assert.equal(s.series.length, 30);
      assert.equal(s.series[s.series.length - 1].date, s.today);
      assert.equal(s.series[s.series.length - 1].views, 3);
      assert.equal(s.topPages.length, 2);
      const sonic = s.topPages.find((x) => x.path === "/posts/sonic-rush-rescreened-android.html");
      assert.ok(sonic, "página do Sonic ausente no top de páginas");
      assert.equal(sonic.title, "Sonic Rush no Android — Hail Games");
      assert.equal(sonic.views, 1);
      assert.ok(s.topPages.some((x) => x.path === "/" && x.views === 2), "home deveria ter 2 visitas no top de páginas");
      const refs = Object.fromEntries(s.topReferrers.map((x) => [x.host, x.views]));
      assert.equal(refs["www.google.com"], 1);
      assert.equal(refs["direct"], 2);
      assert.equal(s.posts.published, PUBLISHED_COUNT);
      assert.equal(s.posts.drafts, 0);
      assert.equal(s.games, GAMES_COUNT);
      assert.ok(s.lastPosts.length >= 1 && s.activity.length >= 1);
    });
    await test("stats.json é gravado no disco (flush) com total 3", async () => {
      const f = path.join(TMP, "stats.json");
      for (let i = 0; i < 30 && !fs.existsSync(f); i++) await new Promise((r) => setTimeout(r, 200));
      assert.ok(fs.existsSync(f), "stats.json não foi gravado em até 6 s");
      const s = JSON.parse(fs.readFileSync(f, "utf8"));
      assert.equal(s.total, 3);
    });

    /* ============================================================ HEADERS / ESTÁTICO */
    section("Headers de segurança, CSP e site estático same-origin");
    await test("páginas do painel enviam CSP restritiva e headers de segurança", async () => {
      const r = await anon.req("GET", "/admin/login");
      assert.equal(r.status, 200);
      const h = r.headers;
      const csp = h.get("content-security-policy") || "";
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /script-src 'self'/);
      assert.match(csp, /frame-ancestors 'none'/);
      assert.match(csp, /base-uri 'none'/);
      assert.match(csp, /object-src 'none'/);
      assert.ok(!/unsafe-inline|unsafe-eval/.test(csp.split("script-src")[1].split(";")[0]), "script-src com unsafe-*");
      assert.equal(h.get("x-content-type-options"), "nosniff");
      assert.equal(h.get("x-frame-options"), "DENY");
      assert.equal(h.get("referrer-policy"), "no-referrer");
      assert.match(h.get("permissions-policy") || "", /camera=\(\)/);
      assert.match(h.get("x-robots-tag") || "", /noindex/);
      assert.match(h.get("cache-control") || "", /no-store/);
      assert.equal(h.get("access-control-allow-origin"), null, "não deve haver CORS wildcard");
    });
    await test("respostas da API não têm CORS e têm nosniff/no-store", async () => {
      const r = await admin.req("GET", "/api/posts");
      assert.equal(r.headers.get("access-control-allow-origin"), null);
      assert.equal(r.headers.get("x-content-type-options"), "nosniff");
      assert.match(r.headers.get("cache-control") || "", /no-store/);
      const pre = await admin.req("OPTIONS", "/api/posts", { headers: { Origin: "https://evil.test", "Access-Control-Request-Method": "POST" } });
      assert.ok(!pre.headers.get("access-control-allow-origin"));
      assert.ok([404, 405].includes(pre.status), "OPTIONS deveria ser 404/405, veio " + pre.status);
    });
    await test("assets do painel carregam com CSP e tipo correto", async () => {
      for (const [p, type] of [["/admin/assets/admin.css", /text\/css/], ["/admin/assets/admin.js", /javascript/], ["/admin/assets/auth.js", /javascript/], ["/admin/assets/theme.js", /javascript/]]) {
        const r = await anon.req("GET", p);
        assert.equal(r.status, 200, p);
        assert.match(r.headers.get("content-type") || "", type);
        assert.match(r.headers.get("content-security-policy") || "", /script-src 'self'/);
      }
    });
    await test("site estático same-origin: / e assets ok; dados sensíveis e traversal → 404", async () => {
      const home = await anon.req("GET", "/");
      assert.equal(home.status, 200);
      assert.match(home.headers.get("content-type") || "", /text\/html/);
      assert.match(home.text, /js\/analytics\.js/);
      assert.equal((await anon.req("GET", "/posts/sonic-rush-rescreened-android.html")).status, 200);
      assert.equal((await anon.req("GET", "/js/search.js")).status, 200);
      assert.equal((await anon.req("GET", "/css/search.css")).status, 200);
      for (const secret of ["/data/auth.json", "/data/posts.json", "/data/stats.json", "/admin/server.mjs", "/admin/public/app.html", "/scripts/validate.mjs", "/README.md", "/js/../data/auth.json", "/posts/../data/auth.json", "/%2e%2e/data/auth.json", "/admin/assets/../server.mjs"]) {
        const r = await anon.req("GET", secret);
        assert.ok([404, 400, 302].includes(r.status), `${secret} deveria ser bloqueado, veio ${r.status}`);
        assert.ok(!r.text.includes("scrypt") && !r.text.includes("\"salt\""), `${secret} vazou conteúdo sensível`);
      }
      assert.equal((await anon.req("POST", "/")).status, 405);
      assert.equal((await anon.req("HEAD", "/")).status, 200);
    });
    await test("site público (/admin) não é linkado como ADM nas páginas estáticas", async () => {
      for (const f of ["index.html", "configuracoes.html", "post.html", ...fs.readdirSync(path.join(ROOT, "posts")).filter((x) => x.endsWith(".html")).map((x) => "posts/" + x)]) {
        const html = fs.readFileSync(path.join(ROOT, f), "utf8");
        assert.ok(!/href="[^"]*\/admin/.test(html), `${f} linka /admin`);
      }
    });
  } finally {
    if (serverProc) serverProc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 250));
    restore();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignora */ }
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n================ RESUMO: ${passed}/${results.length} testes passaram ================`);
  if (failed) {
    for (const r of results.filter((x) => !x.ok)) console.log(`  FALHOU [${r.group}] ${r.name}: ${r.error}`);
    console.log("\n--- log do servidor de teste ---\n" + serverLog.slice(-3000));
    exitCode = 1;
  }
  if (originalSeedSlug) console.log(`(destaque preservado: ${originalSeedSlug})`);
}

main().catch((err) => {
  console.error("Erro fatal nos testes:", err);
  if (serverProc) try { serverProc.kill("SIGTERM"); } catch { /* ignora */ }
  try { spawnSync(process.execPath, [GENERATOR, `--data=${REAL_DATA}`], { cwd: ROOT, encoding: "utf8", timeout: 30000 }); } catch { /* ignora */ }
  exitCode = 1;
}).finally(() => { setTimeout(() => process.exit(exitCode), 100); });
