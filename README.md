# Hail Games — Blog oficial do canal

Site estático (HTML/CSS/JS puros, sem build e sem dependências npm) para o canal
**Hail Games** ([@hail-games1](https://youtube.com/@hail-games1)) — 316 vídeos,
1,75 mil inscritos. Cada artigo e jogo do catálogo afirma **somente** o que o
vídeo informa no título ou na descrição; no catálogo, o que falta é rotulado
**“não informado”** explicitamente. Os artigos seguem o **formato enxuto**:
200–450 palavras, resumo de 80–180 caracteres e FAQ opcional com no máximo 3
perguntas.

Além do site, o repositório traz um **painel admin próprio** (Node puro, sem
dependências) para escrever, publicar e excluir postagens e ver estatísticas de
visitas sem cookies. O site público continua estático e independente: os
arquivos gerados (`posts/*.html`, `js/posts-data.js`) funcionam em qualquer
hospedagem estática, com ou sem o painel no ar.

## ⚠️ PRÉ-DEPLOY (leia antes de publicar)

1. **Fonte dos artigos:** `data/posts.json` (publicados + rascunhos). O arquivo
   `js/posts-data.js` e as páginas `posts/<slug>.html` são **gerados** a partir
   dele — não edite esses dois à mão. Para publicar sem o painel:
   ```bash
   node scripts/generate-posts.mjs                      # gera posts/*.html + js/posts-data.js
   node scripts/generate-posts.mjs --base=https://SEU-DOMINIO   # canonical/OG absolutos (opcional)
   ```
   Por padrão o gerador usa a origem oficial de deploy
   (`https://hailgames.pages.dev`, a mesma exigida pelo validador), então
   canonical/OG/sitemap saem absolutos — inclusive quando o painel admin ou os
   testes regeneram o site. `--base`/`SITE_URL` sobrescrevem quando necessário.
2. **Validar tudo:** `node scripts/validate.mjs` — deve terminar com
   “VALIDAÇÃO OK”. Ele confere, entre outras coisas: sincronia
   `data/posts.json` × `js/posts-data.js` × `posts/*.html`; slugs únicos
   (`^[a-z0-9-]+$`); formato enxuto dos artigos (**200–450** palavras ×
   `readingTime`, resumo **80–180** caracteres, FAQ com no **máximo 3**
   perguntas e sem frases proibidas como “não informado” nos posts);
   `date` válida e `>= 2026-12-27`; `featured === 3`;
   `videoId` e links do catálogo; links internos (arquivo **e** âncora `#id`);
   canonical, `og:image`/`twitter:image` https; exatamente um `<h1>` por HTML;
   JSON-LD parseável; `node --check` em todos os `.js`/`.mjs`; presença de
   busca global e analytics em todas as páginas; proteções do painel admin;
   ausência de placeholders.
3. **Se for usar o painel em produção, use HTTPS** (proxy reverso na frente do
   Node — ver “Painel admin”). O site estático pode ir para qualquer host.

## Estrutura

```
index.html                  Home: hero = último teste (Sonic Rush), "Últimos artigos"
                            com busca/filtros, catálogo de 28 jogos, Sobre
posts/<slug>.html           Página estática de cada artigo publicado (gerada)
post.html                   Compatibilidade ?slug= → redireciona para posts/<slug>.html
configuracoes.html          Configurações: Aparência, Movimento, Dados, Sobre
favicon.svg
css/style.css               Base das páginas internas
css/home.css                Home no estilo "ficha de teste de banca"
css/paper.css               Telas internas + efeito de ano novo + barra inferior (celular)
css/settings.css            Tela de Configurações
css/blog.css                Camada final "blog humano" (papel/tinta, Newsreader, cartões)
css/search.css              Busca global: botão do header + overlay acessível
js/prefs.js                 Preferências locais (lidas no <head>): tema, texto, animações, ano novo
js/settings.js              Navegação/hash e controles de Configurações
js/helpers.js               Categorias (allowlist), card, normalização sem acento, menu
js/catalog-data.js          28 jogos, todos com videoId verificado (fonte do catálogo)
js/posts-data.js            GERADO: artigos publicados (window.HAIL_POSTS)
js/main.js                  Home: destaques, busca/filtros de artigos e catálogo
js/search.js                Busca global instantânea (artigos + jogos + páginas)
js/analytics.js             Beacon de visitas sem cookies (POST /api/track)
js/post.js                  Redirector de post.html?slug=
js/page.js                  Menu/compartilhar das páginas de artigo
js/nye.js                   Efeito sazonal de ano novo (neve + papel picado)
scripts/lib/post-utils.mjs  Utilitários compartilhados (categorias, markdown-lite, contagem)
scripts/generate-posts.mjs  Gera posts/*.html e js/posts-data.js a partir de data/posts.json
scripts/migrate-to-json.mjs Migração única js/posts-data.js → data/posts.json (já executada)
scripts/validate.mjs        Validação estrutural completa (sem rede)
data/posts.json             FONTE dos artigos (11 publicados: 10 de lançamento + 1; rascunhos)
data/auth.json              Gerenciado pelo painel (hash scrypt; NÃO versionar — no .gitignore)
data/stats.json             Estatísticas agregadas sem cookies (criado pelo painel)
data/activity.json          Atividade recente do painel (criado pelo painel)
data/backups/               Cópia diária de posts.json/auth.json (14 dias; no .gitignore)
admin/server.mjs            Servidor do painel + API + (opcional) site same-origin
admin/public/               HTML/CSS/JS do painel (login, setup, SPA do painel)
admin/test/run-tests.mjs    Testes automatizados de segurança e funcionais (46 testes)
screenshots/                Capturas de revisão (não fazem parte do site publicado)
```

## Painel admin (estilo Blogger, mobile-first)

Servidor Node **sem dependências externas** (só módulos nativos: `http`, `fs`,
`crypto`, `zlib`, `child_process`). Dados em **arquivos JSON com escrita atômica**
(tmp + `fsync` + `rename`), backup diário simples em `data/backups/`. A escolha
por JSON em vez de SQLite foi deliberada: auditoria trivial (arquivos texto),
zero dependências nativas e volume pequeno (dezenas de posts).

### Como rodar

```bash
node admin/server.mjs
# [admin] Hail Games: http://127.0.0.1:8787/admin
# [admin] site estático também servido em http://127.0.0.1:8787/
```

- **Primeiro acesso:** abra `http://127.0.0.1:8787/admin` (ou `/admin/setup`).
  Enquanto não existe admin, `/admin` mostra a tela **Setup** — crie uma senha
  com **pelo menos 10 caracteres**. A tela some para sempre depois de criada
  (`POST /api/setup` responde `409` a qualquer nova tentativa).
- **Login:** `/admin/login` (só a senha; usuário único `admin`). Esqueceu a
  senha? Apague `data/auth.json` com o servidor parado e refaça o setup.
- **Variáveis de ambiente:**

  | Variável | Padrão | Para quê |
  |---|---|---|
  | `HOST` | `127.0.0.1` | Interface de escuta (use `0.0.0.0` só atrás de proxy/HTTPS) |
  | `PORT` | `8787` | Porta do painel/API |
  | `SERVE_SITE` | `1` | `0` desliga o site estático same-origin (painel+API apenas) |
  | `TRUST_PROXY` | `0` | `1` confia em `X-Forwarded-For` (rate limit por IP real) e `Host` do proxy |
  | `HAIL_DATA_DIR` | `./data` | Pasta de auth/estatísticas/atividade/posts.json (testes isolados) |
  | `SITE_URL` | vazio | Base absoluta de canonical/OG ao gerar (ex.: `https://seu-dominio`) |
  | `HAIL_SESSION_IDLE_MS` / `HAIL_SESSION_ABS_MS` | 12 h / 24 h | Expiração de sessão (inatividade / absoluta) |
  | `HAIL_LOGIN_MAX` / `HAIL_RATE_LOCK_BASE_MS` | 5 / 30 s | Tentativas de login por 15 min e bloqueio progressivo base |
  | `HAIL_MAX_BODY` | 262144 | Limite de corpo JSON (256 KB) |

- O painel **não** é linkado no site público (nada de “ADM”); o acesso é direto
  por `/admin`. O HTML do painel envia `X-Robots-Tag: noindex, nofollow`.
- Para parar: `Ctrl+C` (flush das estatísticas no disco). Logs em stdout/stderr.

### Funcionalidades

- **Painel (dashboard):** totais reais (publicados, rascunhos, visitas hoje / 7
  dias / 30 dias / total), últimos posts publicados, atividade recente (login,
  criação, publicação, edição, exclusão) e atalho “Nova postagem”.
- **Postagens:** busca instantânea (título/slug/tag), filtro por status
  (Todas / Publicadas / Rascunhos), editar, excluir com **diálogo de
  confirmação** e “Nova postagem”.
- **Editor:** título, slug (gerado do título sem acento até você editar à mão),
  resumo, lead, corpo com **markdown-lite** (`## ` h2, `### ` h3, `- ` lista,
  `1. ` lista numerada, `> ` citação, parágrafos separados por linha em
  branco; HTML nunca é interpretado), categoria (allowlist de 10), tags, ID de
  vídeo do YouTube (11 caracteres), bloco opcional de **download oficial**
  (label, url https, note, version, sourceLabel, sourceUrl), **FAQ** opcional
  (uma por linha: `pergunta | resposta`; no formato enxuto, no máximo 3) e contador de
  palavras ao vivo. Botões **Salvar rascunho** e **Publicar** (em post
  publicado: “Salvar alterações” e “Despublicar”).
- **Regras ao publicar:** novo post recebe `date` = dia real (`YYYY-MM-DD`),
  `readingTime = ceil(palavras/200)`, `featured:false`, `seed:false` e `id`
  estável (`p_<12hex>`). Rascunho **não** gera página pública nem entra em
  `js/posts-data.js`. Publicar = gravar `data/posts.json` + rodar
  `scripts/generate-posts.mjs` (que gera `posts/<slug>.html`, regrava
  `js/posts-data.js` e apaga HTML de posts despublicados/excluídos). Se o build
  falhar, o JSON é revertido. Os 3 posts em destaque não podem ser excluídos
  nem despublicados pelo painel (a home exige exatamente 3), e os artigos de
  lançamento mantêm o FAQ e o download oficial do Sonic (quando os têm).
  Publicar exige o formato enxuto: 200–450 palavras, resumo de 80–180
  caracteres e no máximo 3 perguntas no FAQ — as mesmas regras do validador.
- **Estatísticas:** cartões hoje/7/30/total, gráfico de barras SVG dos últimos
  30 dias, páginas mais vistas (com título do post), origens (referrer) e nota
  explicando a contagem.
- **Navegação mobile própria:** barra inferior com Painel, Postagens,
  Estatísticas e Sair (no desktop, navegação no topo). Tema claro/escuro
  reaproveita a chave `hail-theme` do site.

### Segurança (o que é feito e onde)

| Item | Implementação |
|---|---|
| Setup inicial | `POST /api/setup` só grava se `data/auth.json` não existe (recheca antes de escrever; escrita atômica). Senha ≥ 10 e ≤ 200 caracteres. Sem senha padrão no código. |
| Senha | `crypto.scryptSync` (N=16384, r=8, p=1, 64 bytes) com salt aleatório de 16 bytes por usuário; comparação com `crypto.timingSafeEqual`. Usuário inexistente paga scrypt “dummy” (tempo equivalente). |
| Sessão | Token aleatório de 32 bytes (`base64url`); no servidor só o SHA-256 do token; **em memória** (reiniciar = deslogar). Cookie `hail_admin_sid` com `HttpOnly; SameSite=Strict; Path=/; Max-Age=…` e `Secure` quando HTTPS/`X-Forwarded-Proto: https`. Expiração por inatividade (12 h, renovada a cada atividade > 60 s) e absoluta (24 h). **Rotação** no login (sessão anterior invalidada). Logout destrói a sessão e limpa o cookie. Limpeza periódica das expiradas. |
| CSRF | Token aleatório de 32 bytes por sessão, exigido no header `X-CSRF-Token` em **toda** mutação autenticada (POST/PUT/DELETE, inclusive logout); comparação em tempo constante. Sem token/token errado → `403`. Se houver header `Origin`, ele precisa ser a mesma origem (também em login/setup). Login/setup exigem `Content-Type: application/json`. |
| Rate limit de login | Por IP (socket; `X-Forwarded-For` só com `TRUST_PROXY=1`): 5 falhas em 15 min → bloqueio com `429` + `Retry-After`; cada falha extra dobra o bloqueio (30 s → 60 s → … até 15 min). Resposta de erro é sempre genérica (“Credenciais inválidas.”), sem revelar usuário. |
| Corpo e timeouts | JSON limitado a 256 KB (track: 8 KB) → `413`; `Content-Type` errado → `415`; JSON inválido → `400`. `requestTimeout` 30 s, `headersTimeout` 20 s, `keepAliveTimeout` 15 s. |
| Validação | Slug `^[a-z0-9]+(-[a-z0-9]+)*$` (máx. 80; sem barras, pontos ou acentos → sem path traversal), título ≤ 140, resumo ≤ 320 (80–180 ao publicar), lead ≤ 800, corpo ≤ 60.000, categoria na allowlist, até 8 tags de ≤ 30, `videoId ^[A-Za-z0-9_-]{11}$`, URLs de download **somente https**, FAQ ≤ 3 itens com limites, palavras 200–450 e frases proibidas do formato enxuto ao publicar, unicidade de slug (409 + sugestão `-2`). |
| Saída | O painel **só** cria DOM com `createElement`/`textContent` (nunca `innerHTML` com dados da API). O gerador escapa todo texto com escape HTML (`& < > " '`). O JS do site também usa `textContent`. |
| Headers | `Content-Security-Policy` restritiva no painel/API (`default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https://i.ytimg.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`/`Resource-Policy: same-origin`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store` no HTML/API e `Strict-Transport-Security` quando HTTPS. **Sem CORS** (nenhum `Access-Control-Allow-Origin`). Rotas desconhecidas `404`; método errado `405` + `Allow`. |
| Estático same-origin | Quando `SERVE_SITE=1`, o servidor só entrega allowlist de caminhos públicos (`/`, `/index.html`, `/configuracoes.html`, `/post.html`, `/favicon.svg`, `/posts/<slug>.html`, `/css/*`, `/js/*`, `/assets/*`); `data/`, `admin/`, `scripts/` etc. respondem `404`. |
| Arquivos sensíveis | `data/auth.json` (modo `600`, só salt+hash), `data/backups/`, `data/sessions*` estão no `.gitignore`. Sessões ficam só em memória. |

### Expor em produção (HTTPS obrigatório)

O painel **não deve** ser exposto em HTTP puro na internet: senha e cookie de
sessão viajariam em texto claro. Coloque um proxy reverso com TLS na frente do
Node, mantenha o Node em `HOST=127.0.0.1` e passe `TRUST_PROXY=1`:

**Caddy** (`Caddyfile`):
```
blog.seudominio.com.br {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8787 {
        header_up X-Forwarded-Proto https
        header_up X-Forwarded-For {remote_host}
    }
}
```
**Nginx:**
```nginx
server {
    listen 443 ssl http2;
    server_name blog.seudominio.com.br;
    # ssl_certificate / ssl_certificate_key ... (use certbot)
    client_max_body_size 300k;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_read_timeout 35s;
    }
}
```
Rode o Node com `HOST=127.0.0.1 TRUST_PROXY=1 node admin/server.mjs`. O proxy
precisa preservar o header `Host` (o token CSRF também valida `Origin` contra
`Host`) e repassar `X-Forwarded-Proto: https` (o cookie de sessão passa a sair
com `Secure`). Para o site estático puro (sem painel), continue usando GitHub
Pages/Vercel/qualquer host — nesse caso `js/analytics.js` não envia nada.

### Backup e recuperação

- `data/backups/posts-AAAA-MM-DD.json` e `auth-AAAA-MM-DD.json`: cópia diária
  automática antes da primeira gravação do dia (mantém 14 dias).
- Restaurar: pare o servidor, copie o backup sobre `data/posts.json` e rode
  `node scripts/generate-posts.mjs`.
- Redefinir a senha: pare o servidor, apague `data/auth.json` e abra `/admin`
  para o setup de novo.

### Testes do painel

```bash
node admin/test/run-tests.mjs     # 46 testes; sobe uma instância isolada em porta aleatória
```
O script usa um diretório temporário (auth/estatísticas próprios), uma cópia
temporária de `data/posts.json` e uma senha aleatória gerada em tempo de
execução; o post de teste é criado, publicado, editado, despublicado e
excluído, e as saídas do site (`js/posts-data.js`, `posts/*.html`) são sempre
restauradas ao final. Cobre: setup único, hash scrypt, cookie/rotação/logout,
rate limit 429, CSRF 403, validações e path traversal, XSS escapado, payload
grande 413, rascunho invisível, publicação real + `validate.mjs`, edição,
troca de slug, exclusão, proteção dos destaques, `/api/track` + `/api/stats`,
headers/CSP, e bloqueio de arquivos sensíveis no site same-origin.

### API do painel (referência rápida)

Rotas em `/api` (same-origin, sem CORS), sempre JSON. Mutações autenticadas
exigem `X-CSRF-Token` (o valor vem de `/api/setup`, `/api/login` ou
`/api/session`) e `Content-Type: application/json`. Token inválido/ausente →
`403`; sem sessão → `401`.

| Método e rota | Auth | Observações |
|---|---|---|
| `GET /api/session` | — | `{setupRequired, authenticated, csrf}` (csrf só com sessão) |
| `POST /api/setup` | — (só sem admin) | `{password}` ≥ 10 → `201` + cookie + `{csrf}`; com admin → `409` |
| `POST /api/login` | — | `{password}` → `200` + cookie + `{csrf}`; erro genérico `401`; bloqueio `429` + `Retry-After` |
| `POST /api/logout` | sessão + CSRF | destrói a sessão e limpa o cookie |
| `GET /api/posts?status=&q=` | sessão | lista resumida, `counts`, allowlist de categorias |
| `POST /api/posts` | sessão + CSRF | cria rascunho ou publica (`201`) |
| `GET /api/posts/:id` | sessão | post completo + `bodyMarkdown`, `faqText`, `words` |
| `PUT /api/posts/:id` | sessão + CSRF | atualiza; `status` decide rascunho/publicado; roda o build quando necessário |
| `DELETE /api/posts/:id` | sessão + CSRF | exclui e roda o build; `409` em post em destaque |
| `GET /api/stats` | sessão | totais hoje/7/30/total, série de 30 dias, top páginas/origens, contagens |
| `POST /api/track` | — | `{path,title,referrer}` (≤ 8 KB); `204` também quando ignora (DNT, bot, `/admin`, `/api`) |

Corpo de `POST`/`PUT /api/posts`:
```json
{
  "title": "Título", "slug": "titulo", "summary": "Resumo com 10+ caracteres",
  "lead": "Abertura opcional", "body": "## Seção\n\nTexto…\n\n- item",
  "bodyUnchanged": false, "category": "guias", "tags": "tag1, tag2",
  "videoId": "", "download": null,
  "faqText": "Pergunta? | Resposta.\nOutra? | Outra resposta.\nTerceira? | Resposta.",
  "status": "draft"
}
```
`tags` aceita string separada por vírgula ou lista; `download` é
`{label, url, note, version, sourceLabel, sourceUrl}` ou `null`; `status` é
`"draft"` ou `"published"`. Erros de validação: `400 {error, errors:[{field,message}]}`;
slug duplicado: `409 {error, field:"slug", suggestion:"slug-2"}`. Exemplo com curl:

```bash
B=http://127.0.0.1:8787
curl -s -c /tmp/cj -H 'Content-Type: application/json' -d '{"password":"SUA-SENHA"}' $B/api/login
CSRF=$(curl -s -b /tmp/cj $B/api/session | node -pe 'JSON.parse(require("fs").readFileSync(0)).csrf')
curl -s -b /tmp/cj -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
  -d '{"title":"Rascunho de teste","slug":"rascunho-de-teste","summary":"Resumo de teste.","body":"## Oi\n\nTexto curto.","category":"guias","status":"draft"}' \
  $B/api/posts
```

## Dados vivos do Supabase (somente leitura)

O site continua estático (páginas geradas com OG absolutos — a prévia do
WhatsApp/Telegram lê o HTML, sem JavaScript). Depois que a página carrega,
`js/supabase-data.js` busca os posts publicados e o catálogo no projeto
Supabase `hailgames` (PostgREST, chave **publishable** pública, RLS somente
leitura) e atualiza home, catálogo e busca sem redeploy: post novo publicado
no Supabase aparece na home. Resposta OK e não-vazia do Supabase é a
verdade (post despublicado/apagado sai da home); se o Supabase estiver fora
ou pausado (plano free pausa por inatividade), o site segue com os dados
estáticos embutidos (`js/posts-data.js`/`js/catalog-data.js`) — nunca fica
vazio. Timeout de 6s. A chave secreta nunca vai para o site; escrita só pela
conta do dono. Artigo que existe só no Supabase abre no leitor dinâmico
`post.html?slug=...` (renderizado com `textContent`); nesse caminho a
prévia de compartilhamento é a genérica de `post.html` (OG genérico +
noindex), até o artigo ganhar página estática no próximo
`generate-posts` + deploy, quando passa a ter prévia rica própria.

## Busca global (Ctrl/Cmd+K ou “/”)

- Botão no header de **todas** as páginas (ícone no celular; ícone + “Buscar” +
  `Ctrl K` no desktop) e overlay com `role="dialog" aria-modal="true"`,
  `combobox`/`listbox` com `aria-activedescendant`, foco preso, `Esc` fecha e
  devolve o foco, contador `aria-live`, destaque do termo com `<mark>` e estado
  vazio com sugestões.
- Índice em memória (sem rede): artigos publicados (`window.HAIL_POSTS`:
  título, resumo, lead, tags, categorias, corpo e FAQ), jogos
  (`window.HAIL_GAMES`: título, método, chip, plataforma, descrição, views,
  tags) e páginas fixas (Início, Artigos, Jogos testados, Sobre, Comunidade,
  Configurações). Busca sem acento e sem caixa; todos os termos precisam
  aparecer; grupos **Artigos → Jogos → Páginas**; `↑ ↓ Enter` navegam.
- Atalhos: `Ctrl/Cmd+K` sempre abre/fecha; `/` abre quando o foco não está em
  campo de texto; dentro do campo `/` é digitado normalmente.
- Desempenho: nenhuma requisição ao abrir ou buscar; índice + overlay oculto
  são pré-aquecidos em `requestIdleCallback` após o `load`, então a primeira
  abertura custa poucos ms (medido por CDP: 9–12 ms; busca típica 1–4 ms).
- Para funcionar nos artigos, o gerador inclui `js/posts-data.js`,
  `js/catalog-data.js`, `js/search.js` e `css/search.css` nas páginas de post
  (e `configuracoes.html`/`post.html` também carregam os dados com `defer`).
  Custo medido (decodificado): `search.js` ~22 KB + `search.css` ~8 KB em todas
  as páginas; `posts-data.js` ~89 KB + `catalog-data.js` ~15 KB (≈ 27 KB
  comprimidos com gzip no servidor do painel) nas páginas de artigo.

## Estatísticas reais sem cookies (`js/analytics.js`)

- `js/analytics.js` (2 KB) envia **um** beacon `POST /api/track` same-origin com
  `{path, title, referrer}` quando a página é servida pelo servidor do painel
  (que injeta `<meta name="hail-api" content="same-origin">` na resposta HTML).
  Em hospedagem puramente estática o script não envia nada — sem requisição,
  sem erro no console.
- Respeita **Do Not Track** (`navigator.doNotTrack`/`window.doNotTrack`) e
  **Global Privacy Control**; ignora bots conhecidos, `/admin`, `/api` e
  caminhos inválidos; não usa cookie, `localStorage`, IP salvo nem
  identificador de visitante.
- O servidor agrega em `data/stats.json` (flush a cada 1,5 s e ao encerrar):
  visitas por dia, por caminho e por origem (hostname do referrer; vazio ou
  same-origin = `direct`). `GET /api/stats` (autenticado) devolve totais
  hoje/7/30/total, série diária de 30 dias, top páginas (com título do post),
  top origens, contagem real de publicados/rascunhos e do catálogo, últimos
  posts e atividade recente.
- Os números começam do zero: só aparece o que foi realmente registrado.
  Para ver funcionando localmente, abra o site por `http://127.0.0.1:8787/`
  (não pelo `python -m http.server` da porta 8000) e recarregue Estatísticas.

## Efeito de ano novo (sazonal)

- `js/nye.js` desenha, em um único `<canvas>` fixo (`.nye-canvas`, `pointer-events:none`),
  neve em recorte de papel + papel picado nas cores do site (vermelho, tinta, cinza).
  Estilos no bloco `Ano novo` no fim de `css/paper.css`.
- **Janela:** liga sozinho de **26/12 a 06/01** (fuso local); `?nye=1` na URL força a
  prévia em qualquer data. A saudação “Boas entradas <ano>” aparece nos elementos
  `[data-nye-greet]` do hero da home e do rodapé da home e dos artigos.
- **Acessibilidade:** com `prefers-reduced-motion` nenhum canvas é criado (só a
  saudação em texto); o botão “Pausar efeito” (canto inferior direito, estado em
  `sessionStorage`) atende à WCAG 2.2.2; o movimento pausa quando a aba fica oculta.
- **Desligar de vez:** remova `<script src="js/nye.js">` de `index.html` e do template
  em `scripts/generate-posts.mjs` (e regere os posts) — ou desative a constante
  `SEASON` no topo de `js/nye.js`. O redirector `post.html` não carrega o efeito.
- Capturas de revisão do efeito em `screenshots/` (podem ser apagadas antes do deploy).

## Barra inferior (celular) e Configurações

- **Barra inferior** (`.bottom-nav`, só em telas ≤ 680px): fixa embaixo com
  **Início** e **Configurações**, respeitando `env(safe-area-inset-bottom)`; o
  conteúdo ganha `padding-bottom` para não ficar coberto e o botão “Pausar efeito”
  sobe acima da barra. No computador, “Configurações” fica no rodapé.
- **`configuracoes.html`** funciona como um menu de subcategorias: cada linha abre
  a própria tela (hash `#aparencia`, `#movimento`, `#dados`, `#sobre`, com `id`
  correspondente em cada painel) com botão “Voltar” e suporte ao botão voltar
  do navegador. Para acrescentar uma subcategoria: inclua `data-cat="chave"` na
  lista, um `.settings-panel` com `data-panel="chave"` e a entrada em `CATS` no
  `js/settings.js`.
- **Preferências** (`js/prefs.js`, carregado no `<head>` de todas as páginas):
  - Aparência → modo noturno: `hail-theme` (`claro` padrão | `escuro` →
    `html[data-theme="escuro"]`; o painel admin lê a mesma chave) e tamanho do
    texto: `hail-textsize` (`normal` | `grande` → raiz 112,5%).
  - Movimento e efeitos → efeito de ano novo: `hail-nye-enabled` (`0` desliga) e
    reduzir animações: `hail-reduce-motion` (`1` desliga transições e o canvas).
  - Privacidade e dados → lista o que está salvo e “Restaurar padrões” limpa tudo.
  Tudo fica só no `localStorage`/`sessionStorage` do navegador.

## Como testar localmente

```bash
node scripts/generate-posts.mjs                # regera posts/*.html + js/posts-data.js
node scripts/validate.mjs                      # validação completa (obrigatória)
node scripts/build-public.mjs                  # monta dist/ só com o site público
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist   # site estático (sem analytics)
node admin/server.mjs                          # painel em :8787 + site same-origin com analytics
node admin/test/run-tests.mjs                  # 46 testes do painel (instância isolada)
```

> **Nunca** sirva a raiz do projeto em rede (`python3 -m http.server` sem `--directory dist`):
> a raiz contém `data/` (hash do admin, rascunhos, estatísticas), `admin/` e `scripts/`.
> O deploy público é sempre a pasta `dist/`, que nunca inclui esses arquivos.

Checagens rápidas com `curl`:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8000/
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8000/posts/ultimate-spider-man-android.html
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8000/posts/inexistente.html   # esperado: 404
curl -s -o /dev/null -w "admin sem sessão: %{http_code} -> %{redirect_url}\n" http://127.0.0.1:8787/admin
curl -sI http://127.0.0.1:8787/admin/login | grep -i "content-security-policy\|x-frame-options\|x-content-type-options"
curl -s -o /dev/null -w "API sem sessão: %{http_code}\n" http://127.0.0.1:8787/api/posts   # 401
```

## Como publicar

### GitHub Pages / Vercel (site estático)
1. Rode `node scripts/generate-posts.mjs`, `node scripts/validate.mjs` e `node scripts/build-public.mjs`.
2. Publique **somente `dist/`** (nunca a raiz do projeto).
   - GitHub Pages: o workflow `.github/workflows/pages.yml` gera e publica `dist/` a cada push na `main`
     (Settings → Pages → Source: GitHub Actions).
   - Manualmente: envie `dist/` para uma branch `gh-pages` ou rode `vercel dist`.
3. O `.gitignore` bloqueia `data/auth.json`, `data/stats.json`, `data/activity.json`, `data/backups/`
   e `dist/`. `data/posts.json` é versionado porque contém os posts públicos que geram o site —
   se criar rascunhos pelo painel, publique-os antes do commit ou não faça commit deles.

### Com o painel (VPS + proxy reverso)
1. Copie o repositório para o servidor (Node 20+; aqui usado Node 24).
2. `HOST=127.0.0.1 TRUST_PROXY=1 SITE_URL=https://seu-dominio node admin/server.mjs`
   (use `systemd`/`pm2`/`tmux` para manter vivo).
3. Caddy ou Nginx com TLS na frente (exemplos acima). Só então abra `/admin` e
   faça o setup inicial.

## Artigos e catálogo

- **Novo artigo pelo painel:** `http://127.0.0.1:8787/admin` → Postagens →
  Nova postagem. É o caminho recomendado: valida, gera o HTML e atualiza o
  índice sozinho (200–450 palavras para publicar; FAQ opcional com no máximo 3
  perguntas).
- **Novo artigo sem o painel:** edite `data/posts.json` (ou converta blocos
  estruturados) e rode `node scripts/generate-posts.mjs` + `validate.mjs`.
  O corpo é uma lista de blocos: `p`, `h2`, `h3`, `ul`, `ol`, `quote`, `note`,
  `table`, `proscons`, `links` (o FAQ fica no campo `faq: [{q,a}]` e o download
  em `download`). `featured: true` deve existir em **exatamente 3** artigos.
- **Artigos de lançamento (`seed: true`):** os 10 primeiros, com `date`
  `2026-12-27`, no formato enxuto (200–450 palavras). Foram migrados de
  `js/posts-data.js` por `scripts/migrate-to-json.mjs`; o editor do painel
  preserva os blocos estruturados (tabelas, notas, links) quando o corpo não é
  alterado, e o painel bloqueia a remoção do FAQ/download oficial que um seed
  já tem.
- **Botão de download oficial:** campo `download` do artigo
  (`{ label, url, sourceLabel?, sourceUrl?, version?, note }`), como em
  `sonic-rush-rescreened-android` (release `v0.9.3-beta` no GitHub do projeto).
  Use somente links oficiais do projeto/autor — nunca ROM, ISO, APK de jogo ou
  espelho não oficial. O gerador cria o botão no topo, a caixa “Download
  oficial” após o lead e o botão na lateral; o validador confere `https://`,
  `label`/`note` e a presença no HTML.
- **Novo jogo:** só com `videoId` verificado na página/descrição do vídeo —
  adicione em `js/catalog-data.js` com método/chip apenas se comprovados (a
  busca global e a home leem desse arquivo).

### Estratégia de srcset das capas (teto 640w)

- **Teto de 640w em todo srcset** — cards da home/relacionados, hero da home e
  figura dos artigos usam só `mqdefault` (320w), `hqdefault` (480w) e
  `sddefault` (640w). O maior slot de exibição é o da figura do artigo
  (`sizes="min(1180px, calc(100vw - 2.5rem))"`), mas é em celular que o
  Lighthouse mede: com DPR 2,6 × 372px ≈ 970px o navegador escolheria
  `maxresdefault` (1280w, 250–380 KB por imagem) sem ganho visível para o
  tamanho exibido. As variantes 4:3 são cortadas para 16:9 por
  `aspect-ratio` + `object-fit:cover` no CSS, então não há barras pretas.
- **`src` fallback = `sddefault`** no hero e na figura de vídeo (e o original
  local nas capas próprias): usado só por navegadores sem srcset.
- **`maxresdefault` só no `og:image`** dos artigos (prévia social no
  WhatsApp/Telegram) — a página nunca baixa essa variante.
- **Capas próprias** (`assets/covers/*.jpg`): variantes `-320/-480/-640` geradas
  ao lado do original; entram no srcset só se o arquivo existe
  (`localCoverSrcset` no gerador). Sem variantes, sem srcset (só o `src`).
- **Variantes verificadas por vídeo:** mq/hq/sd são geradas pelo YouTube para
  todo vídeo público e foram conferidas por HTTP em 28/12/2026 (dimensão real;
  o placeholder do ytimg é 120x90 e conta como "não existe"). Nunca colocar
  variante inexistente no srcset (seria 404 na imagem escolhida). A antiga
  lista `HAIL_THUMB_MAXRES` (vídeos com maxres confirmado) foi removida por
  ficar órfã quando o hero/figura passaram ao teto de 640w.
- **`preconnect` de `i.ytimg.com`** na home e nos artigos (gerado pelo template
  de `scripts/generate-posts.mjs`): aquece a conexão da imagem LCP antes do
  parse. Sem `crossorigin` (o `<img>` é requisição no-cors). Páginas sem
  imagem acima do dobramento (`post.html`, `configuracoes.html`) não têm
  preconnect — evita o aviso `preconnect-unused` do Lighthouse. Sem `sizes`
  que minta o layout e sem `maxresdefault` no `<img>`: o LCP medido (lab,
  4G) ficou na casa de 2,3–2,5s (home) e 1,5–2,4s (artigos), com CLS ~0,02.
- **Ano novo (`js/prefs.js` + `css/paper.css`):** o `prefs.js` (no `<head>`,
  antes do primeiro paint) marca `html[data-nye-state]`: `on` dentro da
  janela 26/12–06/01 (builds sazonais nascem com o greeting visível), `preview`
  com `?nye=1` fora da janela (o CSS reserva a altura do greeting antes do
  paint — sem CLS) e `off` quando o efeito está desligado (`hail-nye-enabled=0`
  vence a janela e o `?nye=1`).

## Como os videoIds e dados foram extraídos (27/12/2026)

1. A página pública do canal (`youtube.com/@hail-games1/videos`) foi baixada e
   o objeto `ytInitialData` foi lido: os itens usam `compactVideoRenderer`,
   com `videoId`, título, `viewCountText` e `publishedTimeText` por vídeo.
2. Para cada `videoId`, a descrição (`shortDescription`) e a contagem exata
   de visualizações foram obtidas no endpoint público Innertube
   (`youtubei/v1/player`, `videoDetails`).
3. Só entraram no catálogo jogos com `videoId` comprovado (28). O campo
   `methodLabel` reproduz apenas o que título/descrição nomeiam; sem
   comprovação, `methodKey` é `nao-informado` e o rótulo diz isso.
4. As visualizações do catálogo são o retrato da extração (27/12/2026) e
   mudam com o tempo. As thumbnails (`i.ytimg.com/vi/<id>/hqdefault.jpg`,
   e `maxresdefault.jpg` do hit) responderam HTTP 200 na verificação.

## Segurança e conteúdo

- Artigos são renderizados em HTML escapado pelo gerador (e, na home, com
  `createElement`/`textContent` em `js/main.js`) — nenhum HTML cru de dados. O
  corpo do editor aceita só markdown-lite; tags HTML digitadas viram texto.
- O site **não distribui ROMs, ISOs ou APKs**: apenas links oficiais
  (YouTube, Telegram, WhatsApp, GitHub quando citado na descrição).
- Thumbnails são imagens públicas dos vídeos, carregadas do `i.ytimg.com`
  com `loading="lazy"` nos cards e `width`/`height` definidos.
- Marcas e jogos citados pertencem aos seus respectivos donos.
