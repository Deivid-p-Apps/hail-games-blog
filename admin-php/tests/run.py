#!/usr/bin/env python3
"""Testes locais reais do painel PHP: sandbox com dist/ + ZIP de deploy,
servidor embutido do PHP e requisições HTTP de verdade.
Nota honesta: php -S NÃO honra .htaccess (rewrite /api/track e negações por
.htaccess não são exercitados aqui; as guardas PHP dos dados, sim)."""
import hashlib, html, http.client, json, os, re, shutil, subprocess, sys, tempfile, threading
import time, urllib.error, urllib.parse, urllib.request, zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PORT = 18791
BASE = f"http://127.0.0.1:{PORT}"
PASSWORD = "senha-de-teste-forte-2026"
NEW_PASSWORD = "outra-senha-forte-2027"
results = []

def check(name, cond, extra=""):
    results.append((name, bool(cond), extra))
    print(("PASS " if cond else "FAIL ") + name + (f" — {extra}" if extra and not cond else ""))

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None

opener = urllib.request.build_opener(NoRedirect)
cookie = ""

def req(method, path, data=None, headers=None, raw=None, ctype=None):
    global cookie
    url = BASE + path
    body = raw
    hdrs = {"Origin": BASE, "User-Agent": "Mozilla/5.0 (teste local)"}
    if data is not None:
        body = urllib.parse.urlencode(data).encode()
        hdrs["Content-Type"] = "application/x-www-form-urlencoded"
    if ctype:
        hdrs["Content-Type"] = ctype
    if cookie:
        hdrs["Cookie"] = cookie
    if headers:
        hdrs.update(headers)
    r = urllib.request.Request(url, data=body, method=method, headers=hdrs)
    try:
        resp = opener.open(r, timeout=15)
        status, hd, payload = resp.status, resp.headers, resp.read()
    except urllib.error.HTTPError as e:
        status, hd, payload = e.code, e.headers, e.read()
    sc = hd.get("Set-Cookie", "")
    m = re.search(r"(hail_admin_sid=[^;]+)", sc)
    if m:
        cookie = m.group(1)
    return status, hd, payload.decode("utf-8", "replace")

def csrf_of(page_html):
    m = re.search(r'name="_csrf" value="([a-f0-9]+)"', page_html)
    return m.group(1) if m else ""

def main():
    global BASE, cookie
    # php -l em tudo
    php_files = sorted((REPO / "admin-php").rglob("*.php"))
    lint_ok = True
    for f in php_files:
        p = subprocess.run(["php", "-l", str(f)], capture_output=True, text=True)
        if p.returncode != 0:
            lint_ok = False
            print(p.stdout, p.stderr)
    check(f"php -l em {len(php_files)} arquivos", lint_ok)

    if not (REPO / "dist" / "index.html").exists():
        subprocess.run(["node", "scripts/build-public.mjs"], cwd=REPO, check=True)

    sandbox = Path(tempfile.mkdtemp(prefix="hail-admin-test-"))
    htdocs = sandbox / "htdocs"
    shutil.copytree(REPO / "dist", htdocs)
    zip_path = sandbox / "admin.zip"
    build = subprocess.run(
        ["php", str(REPO / "admin-php/tools/build-zip.php"),
         f"--out={zip_path}"],  # base pública padrão: hailgames.pages.dev
        capture_output=True, text=True)
    check("build-zip gera ZIP", build.returncode == 0 and zip_path.exists(), build.stderr)
    token = re.search(r"^TOKEN: (.+)$", build.stdout, re.M).group(1).strip()
    names = zipfile.ZipFile(zip_path).namelist()
    check("ZIP tem admin/ + .htaccess raiz + seed privado",
          "admin/index.php" in names and ".htaccess" in names
          and "admin/private/posts.data.php" in names
          and not any(n.startswith(("admin/tools", "admin/tests")) for n in names),
          str(names))
    check("token em texto puro fora do ZIP",
          token.encode() not in zip_path.read_bytes())
    with zipfile.ZipFile(zip_path) as z:
        perms = {i.filename: (i.external_attr >> 16) & 0o777 for i in z.infolist()}
        z.extractall(htdocs)
    check("permissões normalizadas no ZIP",
          perms.get("admin/private/config.php") == 0o600
          and perms.get("admin/private/posts.data.php") == 0o600
          and perms.get("admin/index.php") == 0o644, str(perms))
    helpers = (REPO / "js/helpers.js").read_text()
    js_cats = re.findall(r'"([a-z-]+)": \{ label:', helpers)
    php_cats = re.findall(r"^    '([a-z-]+)' =>", (REPO / "admin-php/lib/posts.php").read_text(), re.M)
    check("categorias PHP = categorias do site (sem drift)", js_cats == php_cats,
          f"{js_cats} vs {php_cats}")

    env = dict(os.environ, HAIL_ADMIN_FORCE_SECURE_COOKIE="1")
    server = subprocess.Popen(
        ["php", "-S", f"127.0.0.1:{PORT}", "-t", str(htdocs)],
        env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                req("GET", "/")
                break
            except Exception:
                time.sleep(0.2)

        st, hd, home = req("GET", "/")
        check("site estático íntegro antes do setup",
              st == 200 and "Hail Games" in home and 'name="hail-api"' not in home)

        st, hd, page = req("GET", "/admin/")
        check("setup aparece no primeiro acesso",
              st == 200 and "Token de instalação" in page)
        check("setup informa o modo dos dados (sem literal de template)",
              "Dados privados:" in page and "$mode" not in page
              and "' . " not in page)
        check("headers de segurança no painel",
              "default-src 'none'" in hd.get("Content-Security-Policy", "")
              and hd.get("X-Frame-Options") == "DENY"
              and hd.get("X-Content-Type-Options") == "nosniff"
              and "no-store" in hd.get("Cache-Control", ""))
        sc = hd.get("Set-Cookie", "")
        check("cookie de sessão HttpOnly+Secure+SameSite=Strict",
              "httponly" in sc.lower() and "secure" in sc.lower()
              and "samesite=strict" in sc.lower(), sc)
        csrf = csrf_of(page)

        st, _, page = req("POST", "/admin/?action=setup",
                          {"token": token, "password": PASSWORD, "confirm": PASSWORD})
        check("POST sem CSRF falha (403)", st == 403, str(st))

        st, _, page = req("POST", "/admin/?action=setup",
                          {"_csrf": csrf, "token": "token-errado",
                           "password": PASSWORD, "confirm": PASSWORD})
        check("setup com token errado falha", "Token inválido" in page)
        csrf = csrf_of(page)

        st, _, page = req("POST", "/admin/?action=setup",
                          {"_csrf": csrf, "token": token,
                           "password": "curta", "confirm": "curta"})
        check("senha fraca recusada sem consumir o token",
              "pelo menos 12" in page)
        csrf = csrf_of(page)
        old_cookie = cookie
        st, hd, page = req("POST", "/admin/?action=setup",
                           {"_csrf": csrf, "token": token,
                            "password": PASSWORD, "confirm": PASSWORD})
        check("setup com token cria senha e entra (303)",
              st == 303 and cookie != old_cookie, str(st))

        st, _, dash = req("GET", "/admin/")
        check("dashboard após setup", st == 200 and "Visão geral" in dash)
        check("dados privados fora do webroot no sandbox",
              "fora do webroot" in dash
              and (sandbox / "hail-games-private" / "auth.data.php").exists())
        csrf = csrf_of(dash)

        st, _, home = req("GET", "/")
        check("setup regenerou: meta hail-api + canonical absoluto na home",
              'name="hail-api"' in home
              and 'rel="canonical" href="https://hailgames.pages.dev/"' in home)
        st, _, cfg_page = req("GET", "/configuracoes.html")
        check("og:url absoluto inserido nas páginas de topo",
              'property="og:url" content="https://hailgames.pages.dev/configuracoes.html"'
              in cfg_page)
        st, _, guide = req("GET", "/posts/resident-evil-village-machlator-ld.html")
        check("links internos do bloco links geram href",
              '<p><a href="machlator-vs-lemon-vs-bachata.html">Guia comparativo do blog</a>'
              in guide)
        st, _, post = req("GET", "/posts/sonic-rush-rescreened-android.html")
        check("artigo com OG absoluto + compartilhar no topo",
              'property="og:url" content="https://hailgames.pages.dev/posts/sonic-rush-rescreened-android.html"' in post
              and "share-row-top" in post and "https://wa.me/?text=" in post
              and "data-share-native" in post)

        # rascunho
        body_md = "## Teste\n\n" + " ".join(["palavra"] * 340) + "\n"
        form = {"_csrf": csrf, "title": "Artigo de teste do painel",
                "slug": "artigo-de-teste-do-painel", "summary": "Resumo do artigo de teste do painel PHP.",
                "lead": "", "category": "guias", "status": "draft", "tags": "teste, painel",
                "videoId": "", "body": body_md, "body_hash": hashlib.sha256(body_md.encode()).hexdigest(),
                "faqText": "", "download_label": "", "download_url": "",
                "download_sourceLabel": "", "download_sourceUrl": "",
                "download_version": "", "download_note": ""}
        st, _, _ = req("POST", "/admin/?action=criar", {k: v for k, v in form.items() if k != "_csrf"})
        check("criar sem CSRF falha (403)", st == 403, str(st))
        st, hd, _ = req("POST", "/admin/?action=criar", form)
        check("rascunho criado (303)", st == 303, str(st))
        posts_data = (htdocs / "js/posts-data.js").read_text()
        check("rascunho não publica",
              "artigo-de-teste-do-painel" not in posts_data
              and not (htdocs / "posts/artigo-de-teste-do-painel.html").exists())

        st, _, listing = req("GET", "/admin/?page=postagens")
        m = re.search(r'editar&id=(p_[a-f0-9]+)"[^>]*>Artigo de teste', listing)
        check("rascunho aparece na lista", m is not None)
        post_id = m.group(1) if m else ""
        csrf = csrf_of(listing)

        st, hd, _ = req("POST", "/admin/?action=toggle",
                        {"_csrf": csrf, "id": post_id, "status": "published"})
        check("publicar via toggle (303)", st == 303, str(st))
        html_file = htdocs / "posts/artigo-de-teste-do-painel.html"
        posts_data = (htdocs / "js/posts-data.js").read_text()
        check("publicar gera HTML + atualiza posts-data.js",
              html_file.exists() and "artigo-de-teste-do-painel" in posts_data
              and "share-row-top" in html_file.read_text()
              and (htdocs / "js/share.js").exists())

        # editar publicado (título) mantendo corpo
        st, _, editor = req("GET", f"/admin/?page=editar&id={post_id}")
        csrf = csrf_of(editor)
        form2 = dict(form, _csrf=csrf, id=post_id, status="published",
                     title="Artigo de teste editado")
        st, hd, _ = req("POST", "/admin/?action=salvar", form2)
        check("editar publicado regenera",
              st == 303 and "Artigo de teste editado" in html_file.read_text(), str(st))

        # race: mudança concorrente no mesmo segundo não pode ser perdida
        priv_posts = sandbox / "hail-games-private" / "posts.data.php"
        original_raw = priv_posts.read_text()
        doc = json.loads(original_raw.split("\n", 1)[1])
        concurrent = dict(doc["posts"][0], id="p_concorrente",
                          slug="post-concorrente", title="Post concorrente",
                          featured=False, seed=False, status="draft")
        doc["posts"].append(concurrent)  # updatedAt propositalmente igual
        st, _, editor = req("GET", f"/admin/?page=editar&id={post_id}")
        csrf = csrf_of(editor)
        base_hash = re.search(r'name="base_hash" value="([a-f0-9]+)"', editor).group(1)
        priv_posts.write_text(original_raw.split("\n", 1)[0] + "\n"
                              + json.dumps(doc, ensure_ascii=False))
        form3 = dict(form, _csrf=csrf, id=post_id, status="published",
                     base_hash=base_hash,
                     title="Titulo que nao pode sobrescrever")
        st, _, page = req("POST", "/admin/?action=salvar", form3)
        after = json.loads(priv_posts.read_text().split("\n", 1)[1])
        check("race: commit aborta e preserva mudança concorrente",
              st == 409 and any(p["id"] == "p_concorrente" for p in after["posts"])
              and not any(p["title"] == "Titulo que nao pode sobrescrever"
                          for p in after["posts"]), str(st))
        priv_posts.write_text(original_raw)

        # XSS: título/script escapado no HTML gerado e no painel
        st, _, listing = req("GET", "/admin/?page=postagens")
        csrf = csrf_of(listing)
        xss_form = dict(form, _csrf=csrf, slug="xss-teste", status="published",
                        title="<script>alert(1)</script> Teste",
                        summary="Resumo <img src=x onerror=alert(2)> do teste.")
        st, hd, _ = req("POST", "/admin/?action=criar", xss_form)
        xss_html = (htdocs / "posts/xss-teste.html").read_text() \
            if (htdocs / "posts/xss-teste.html").exists() else ""
        check("XSS escapado no artigo gerado",
              st == 303 and "<script>alert(1)</script>" not in xss_html
              and "&lt;script&gt;alert(1)&lt;/script&gt;" in xss_html
              and "<img src=x onerror" not in xss_html, str(st))
        st, _, listing = req("GET", "/admin/?page=postagens")
        check("XSS escapado na lista do painel",
              "<script>alert(1)</script>" not in listing)
        csrf = csrf_of(listing)
        m = re.search(r'editar&id=(p_[a-f0-9]+)"[^>]*>&lt;script&gt;', listing)
        if m:
            req("POST", "/admin/?action=excluir",
                {"_csrf": csrf, "id": m.group(1), "confirm": "1"})

        # destaque não despublica nem exclui
        st, _, listing = req("GET", "/admin/?page=postagens")
        csrf = csrf_of(listing)
        req("POST", "/admin/?action=toggle",
            {"_csrf": csrf, "id": "seed-ultimate-spider-man-android", "status": "draft"})
        check("destaque não despublica",
              "ultimate-spider-man-android" in (htdocs / "js/posts-data.js").read_text())

        # track
        payload = json.dumps({"path": "/posts/artigo-de-teste-do-painel.html",
                              "title": "Artigo de teste editado — Hail Games",
                              "referrer": "https://www.google.com/search?q=hail"})
        st, _, _ = req("POST", "/admin/track.php", raw=payload.encode(),
                       ctype="application/json")
        check("track aceita beacon (204)", st == 204, str(st))
        req("POST", "/admin/track.php", raw=payload.encode(), ctype="application/json",
            headers={"DNT": "1"})
        req("POST", "/admin/track.php", raw=payload.encode(), ctype="application/json",
            headers={"User-Agent": "Googlebot/2.1"})
        stats_raw = (sandbox / "hail-games-private" / "stats.data.php").read_text()
        stats = json.loads(stats_raw.split("\n", 1)[1])
        day = list(stats["days"].values())[0]
        check("track agrega dia/caminho/host sem IP nem UA",
              stats["total"] == 1
              and day["paths"].get("/posts/artigo-de-teste-do-painel.html") == 1
              and day["referrers"].get("www.google.com") == 1
              and "127.0.0.1" not in stats_raw and "Googlebot" not in stats_raw)

        st, _, stats_page = req("GET", "/admin/?page=estatisticas")
        check("tela de estatísticas", st == 200 and "Visitas sem cookies" in stats_page)

        # acesso direto a privados (guardas PHP; .htaccess não vale no php -S)
        for path in ["/admin/private/config.php", "/admin/private/posts.data.php",
                     "/admin/lib/bootstrap.php"]:
            st, _, body = req("GET", path)
            # posts.data.php empacotado é apagado após migrar p/ fora do webroot (404);
            # os demais respondem 403 pela guarda PHP.
            check(f"acesso direto negado: {path}",
                  st in (403, 404) and "ultimate-spider" not in body, str(st))

        # excluir
        st, _, listing = req("GET", "/admin/?page=postagens")
        csrf = csrf_of(listing)
        st, hd, _ = req("POST", "/admin/?action=excluir",
                        {"_csrf": csrf, "id": post_id, "confirm": "1"})
        check("excluir remove HTML e regenera",
              st == 303 and not html_file.exists()
              and "artigo-de-teste-do-painel" not in (htdocs / "js/posts-data.js").read_text())

        # troca de senha
        st, _, page = req("GET", "/admin/?page=senha")
        csrf = csrf_of(page)
        st, _, page = req("POST", "/admin/?action=senha",
                          {"_csrf": csrf, "current": "errada-errada-errada",
                           "password": NEW_PASSWORD, "confirm": NEW_PASSWORD})
        check("troca de senha exige senha atual", "Senha atual incorreta" in page)
        csrf = csrf_of(page)
        pre_change_cookie = cookie
        st, hd, _ = req("POST", "/admin/?action=senha",
                        {"_csrf": csrf, "current": PASSWORD,
                         "password": NEW_PASSWORD, "confirm": NEW_PASSWORD})
        check("troca de senha funciona e rotaciona sessão",
              st == 303 and cookie != pre_change_cookie, str(st))

        # logout + setup repetido impossível + login
        st, _, dash = req("GET", "/admin/")
        csrf = csrf_of(dash)
        st, hd, _ = req("POST", "/admin/?action=logout", {"_csrf": csrf})
        check("logout (303)", st == 303, str(st))
        st, _, page = req("GET", "/admin/")
        check("após logout cai no login (não no setup)",
              "Entrar" in page and "Token de instalação" not in page)
        csrf = csrf_of(page)
        st, _, _ = req("POST", "/admin/?action=setup",
                       {"_csrf": csrf, "token": token,
                        "password": "invasor-invasor-123", "confirm": "invasor-invasor-123"})
        check("setup repetido impossível", st in (403, 405), str(st))

        st, _, page = req("GET", "/admin/")
        csrf = csrf_of(page)
        st, _, _ = req("POST", "/admin/?action=login",
                       {"_csrf": csrf, "password": NEW_PASSWORD},
                       headers={"Origin": "https://evil.example"})
        check("login com Origin estranho falha (403)", st == 403, str(st))

        st, _, page = req("GET", "/admin/")
        csrf = csrf_of(page)
        st, _, _ = req("POST", "/admin/?action=login",
                       {"_csrf": csrf, "password": NEW_PASSWORD},
                       headers={"Origin": ""})
        check("login sem Origin/Referer falha (403)", st == 403, str(st))

        conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=15)
        conn.putrequest("POST", "/admin/?action=login", skip_accept_encoding=True)
        conn.putheader("Content-Type", "application/x-www-form-urlencoded")
        conn.putheader("Origin", BASE)
        conn.putheader("Transfer-Encoding", "chunked")
        conn.endheaders()
        chunk = b"password=" + b"A" * 300000
        conn.send(b"%X\r\n" % len(chunk) + chunk + b"\r\n0\r\n\r\n")
        resp = conn.getresponse()
        resp.read()
        conn.close()
        check("corpo chunked grande demais falha (413)", resp.status == 413,
              str(resp.status))

        big = b"x=" + b"A" * 300000
        st, _, _ = req("POST", "/admin/?action=login", raw=big,
                       ctype="application/x-www-form-urlencoded")
        check("corpo grande demais falha (413)", st == 413, str(st))

        # lockout sob rajada paralela: no máximo 5 verificações Argon2
        outcomes = []
        barrier = threading.Barrier(20)
        def burst():
            op = urllib.request.build_opener(NoRedirect)
            try:
                r = op.open(BASE + "/admin/", timeout=15)
                page = r.read().decode()
                ck = re.search(r"(hail_admin_sid=[^;]+)",
                               r.headers.get("Set-Cookie", "")).group(1)
                csrf_b = csrf_of(page)
                barrier.wait(timeout=15)
                data = urllib.parse.urlencode(
                    {"_csrf": csrf_b, "password": "errada-em-rajada-xyz"}).encode()
                rq = urllib.request.Request(
                    BASE + "/admin/?action=login", data=data, method="POST",
                    headers={"Origin": BASE, "Cookie": ck,
                             "Content-Type": "application/x-www-form-urlencoded"})
                try:
                    resp = op.open(rq, timeout=20)
                    outcomes.append(resp.read().decode())
                except urllib.error.HTTPError as e:
                    outcomes.append(e.read().decode())
            except Exception as e:
                outcomes.append(f"erro:{e}")
        threads = [threading.Thread(target=burst) for _ in range(20)]
        for t in threads: t.start()
        for t in threads: t.join()
        generic = sum(1 for o in outcomes if "Credenciais inválidas" in o)
        locked = sum(1 for o in outcomes if "Muitas tentativas" in o)
        check("rajada paralela: <=5 verificações, resto bloqueado",
              generic <= 5 and locked >= 15, f"generic={generic} locked={locked}")
        st, _, page = req("GET", "/admin/")
        csrf = csrf_of(page)
        st, _, page = req("POST", "/admin/?action=login",
                          {"_csrf": csrf, "password": NEW_PASSWORD})
        check("lockout após rajada bloqueia até a senha certa",
              "Muitas tentativas" in page)
        # limpa o rate limit do sandbox para provar que a senha nova vale
        (sandbox / "hail-games-private" / "ratelimit.data.php").unlink(missing_ok=True)
        st, _, page = req("GET", "/admin/")
        csrf = csrf_of(page)
        st, hd, _ = req("POST", "/admin/?action=login",
                        {"_csrf": csrf, "password": NEW_PASSWORD})
        check("login com a senha nova funciona", st == 303, str(st))
        st, _, dash = req("GET", "/admin/")
        check("dashboard com a senha nova", st == 200 and "Visão geral" in dash)

        # segredos fora dos arquivos
        leaked = []
        for base in [sandbox / "hail-games-private", htdocs / "admin"]:
            for f in base.rglob("*"):
                if f.is_file():
                    data = f.read_bytes()
                    if token.encode() in data or PASSWORD.encode() in data \
                            or NEW_PASSWORD.encode() in data:
                        leaked.append(str(f))
        check("token/senhas em texto puro em nenhum arquivo", not leaked, str(leaked))
        audit = (sandbox / "hail-games-private" / "audit.data.php").read_text()
        check("auditoria registra setup/login/publicar/excluir sem IP",
              all(e in audit for e in ["setup.ok", "login.ok", "post.publish", "post.delete"])
              and "127.0.0.1" not in audit)
        backups = list((sandbox / "hail-games-private" / "backups").glob("posts-*.data.php"))
        check("backup diário da base existe", len(backups) >= 1)

        st, _, home = req("GET", "/")
        st2, _, css = req("GET", "/css/style.css")
        check("site estático íntegro no fim", st == 200 and st2 == 200 and len(css) > 100)

        # reset documentado no modo FORA do webroot: apaga auth externo,
        # reextrai só o config empacotado com token novo, setup reabre.
        st, _, dash = req("GET", "/admin/")
        csrf = csrf_of(dash)
        req("POST", "/admin/?action=logout", {"_csrf": csrf})
        (sandbox / "hail-games-private" / "auth.data.php").unlink()
        zip_r = sandbox / "admin-reset.zip"
        build_r = subprocess.run(
            ["php", str(REPO / "admin-php/tools/build-zip.php"), f"--out={zip_r}"],
            capture_output=True, text=True)
        token_r = re.search(r"^TOKEN: (.+)$", build_r.stdout, re.M).group(1).strip()
        with zipfile.ZipFile(zip_r) as z:
            (htdocs / "admin/private/config.php").write_bytes(
                z.read("admin/private/config.php"))
        st, _, page = req("GET", "/admin/")
        check("reset fora do webroot: setup reabre (sem 503)",
              st == 200 and "Token de instalação" in page, str(st))
        csrf = csrf_of(page)
        st, hd, _ = req("POST", "/admin/?action=setup",
                        {"_csrf": csrf, "token": token_r,
                         "password": PASSWORD, "confirm": PASSWORD})
        check("reset fora do webroot: nova senha criada", st == 303, str(st))
        st, _, dash = req("GET", "/admin/")
        check("reset fora do webroot: posts preservados",
              st == 200 and "Visão geral" in dash)
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()

    # ---- fase 2: modo fallback (admin/private dentro do webroot) ----
    sandbox2 = Path(tempfile.mkdtemp(prefix="hail-admin-test-fallback-"))
    htdocs2 = sandbox2 / "htdocs"
    shutil.copytree(REPO / "dist", htdocs2)
    zip2 = sandbox2 / "admin.zip"
    build2 = subprocess.run(
        ["php", str(REPO / "admin-php/tools/build-zip.php"), f"--out={zip2}"],
        capture_output=True, text=True)
    token2 = re.search(r"^TOKEN: (.+)$", build2.stdout, re.M).group(1).strip()
    with zipfile.ZipFile(zip2) as z:
        z.extractall(htdocs2)
    BASE = f"http://127.0.0.1:{PORT + 1}"
    cookie = ""
    env2 = dict(os.environ, HAIL_ADMIN_FORCE_SECURE_COOKIE="1",
                HAIL_ADMIN_FORCE_BUNDLED="1")
    server2 = subprocess.Popen(
        ["php", "-S", f"127.0.0.1:{PORT + 1}", "-t", str(htdocs2)],
        env=env2, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                req("GET", "/")
                break
            except Exception:
                time.sleep(0.2)
        st, _, page = req("GET", "/admin/")
        csrf = csrf_of(page)
        st, hd, _ = req("POST", "/admin/?action=setup",
                        {"_csrf": csrf, "token": token2,
                         "password": PASSWORD, "confirm": PASSWORD})
        check("fallback: setup funciona", st == 303, str(st))
        st, _, dash = req("GET", "/admin/")
        check("fallback: dashboard avisa modo dentro do webroot",
              "dentro do webroot" in dash)
        for path in ["/admin/private/posts.data.php", "/admin/private/auth.data.php",
                     "/admin/private/config.php"]:
            st, _, body = req("GET", path)
            check(f"fallback: acesso direto negado {path}",
                  st == 403 and "ultimate-spider" not in body
                  and "password_hash" not in body, str(st))
        # reset de senha documentado + token expirado (modo fallback)
        st, _, dash = req("GET", "/admin/")
        csrf = csrf_of(dash)
        req("POST", "/admin/?action=logout", {"_csrf": csrf})
        (htdocs2 / "admin/private/auth.data.php").unlink()
        zip3 = sandbox2 / "admin-reset.zip"
        build3 = subprocess.run(
            ["php", str(REPO / "admin-php/tools/build-zip.php"), f"--out={zip3}"],
            capture_output=True, text=True)
        token3 = re.search(r"^TOKEN: (.+)$", build3.stdout, re.M).group(1).strip()
        with zipfile.ZipFile(zip3) as z:
            cfg_bytes = z.read("admin/private/config.php")
        (htdocs2 / "admin/private/config.php").write_bytes(cfg_bytes)
        expired = re.sub(rb"'setup_expires' => \d+", b"'setup_expires' => 1", cfg_bytes)
        (htdocs2 / "admin/private/config.php").write_bytes(expired)
        st, _, page = req("GET", "/admin/")
        check("token expirado é recusado e avisado",
              "expirou" in page and "Token de instalação" in page)
        (htdocs2 / "admin/private/config.php").write_bytes(cfg_bytes)
        st, _, page = req("GET", "/admin/")
        csrf = csrf_of(page)
        st, hd, _ = req("POST", "/admin/?action=setup",
                        {"_csrf": csrf, "token": token3,
                         "password": NEW_PASSWORD, "confirm": NEW_PASSWORD})
        check("reset documentado reabre o setup com token novo",
              st == 303, str(st))
        st, _, dash = req("GET", "/admin/")
        check("reset preserva posts e entra no painel",
              st == 200 and "Visão geral" in dash and "10" in dash)
    finally:
        server2.terminate()
        try:
            server2.wait(timeout=5)
        except Exception:
            server2.kill()

    # ---- fase 3: Apache real (.htaccess, rewrite, negações) ----
    if shutil.which("apache2"):
        sandbox3 = Path(tempfile.mkdtemp(prefix="hail-admin-test-apache-"))
        htdocs3 = sandbox3 / "htdocs"
        shutil.copytree(REPO / "dist", htdocs3)
        zip_a = sandbox3 / "admin.zip"
        subprocess.run(["php", str(REPO / "admin-php/tools/build-zip.php"),
                        f"--out={zip_a}"], capture_output=True, text=True, check=True)
        with zipfile.ZipFile(zip_a) as z:
            z.extractall(htdocs3)
        (htdocs3 / "segredo.json").write_text('{"x":1}')
        for root, dirs, files in os.walk(sandbox3):
            os.chmod(root, 0o777)
            for fn in files:
                os.chmod(os.path.join(root, fn), 0o666)
        conf = sandbox3 / "apache.conf"
        conf.write_text(f"""
ServerRoot {sandbox3}
PidFile {sandbox3}/apache.pid
ErrorLog {sandbox3}/error.log
Listen 127.0.0.1:{PORT + 2}
ServerName localhost
User www-data
Group www-data
Include /etc/apache2/mods-enabled/*.load
Include /etc/apache2/mods-enabled/*.conf
DocumentRoot {htdocs3}
DirectoryIndex index.html index.php
<Directory />
    AllowOverride None
    Require all denied
</Directory>
<Directory {htdocs3}>
    AllowOverride All
    Require all granted
</Directory>
""")
        subprocess.run(["a2enmod", "-q", "rewrite", "headers"], capture_output=True)
        start = subprocess.run(["apache2", "-f", str(conf), "-k", "start"],
                               capture_output=True, text=True)
        BASE = f"http://127.0.0.1:{PORT + 2}"
        cookie = ""
        try:
            check("apache sobe com a config de teste", start.returncode == 0,
                  start.stderr[-300:])
            for _ in range(50):
                try:
                    req("GET", "/")
                    break
                except Exception:
                    time.sleep(0.2)
            st, _, page = req("GET", "/admin/")
            check("apache: setup abre em /admin/", st == 200
                  and "Token de instalação" in page, str(st))
            payload = json.dumps({"path": "/", "title": "Home", "referrer": ""})
            st, _, _ = req("POST", "/api/track", raw=payload.encode(),
                           ctype="application/json")
            check("apache: rewrite /api/track funciona (204)", st == 204, str(st))
            st, _, _ = req("GET", "/api/track")
            check("apache: GET /api/track é 405", st == 405, str(st))
            for path in ["/admin/private/config.php", "/admin/private/posts.data.php",
                         "/admin/lib/bootstrap.php", "/segredo.json"]:
                st, _, body = req("GET", path)
                check(f"apache: acesso negado {path}",
                      st == 403 and "ultimate-spider" not in body, str(st))
            st, _, home = req("GET", "/")
            check("apache: site estático íntegro", st == 200 and "Hail Games" in home)
        finally:
            subprocess.run(["apache2", "-f", str(conf), "-k", "stop"],
                           capture_output=True)
            shutil.rmtree(sandbox3, ignore_errors=True)
    else:
        print("SKIP fase Apache (apache2 não instalado)")

    val = subprocess.run(["node", "scripts/validate.mjs"], cwd=REPO,
                         capture_output=True, text=True)
    check("validate.mjs do repo continua passando",
          val.returncode == 0 and "VALIDAÇÃO OK" in val.stdout,
          (val.stdout + val.stderr)[-400:])

    shutil.rmtree(sandbox, ignore_errors=True)
    shutil.rmtree(sandbox2, ignore_errors=True)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\n{passed}/{len(results)} testes passaram. Sandboxes removidos.")
    return 0 if passed == len(results) else 1

if __name__ == "__main__":
    sys.exit(main())
