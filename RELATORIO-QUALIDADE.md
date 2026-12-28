# RELATORIO-QUALIDADE.md — Projeto "blog Hail Games 10/10"

Registro do loop de qualidade: rodada, nota do Crítico, problemas, correções e
evidências. Cada nota segue os 10 critérios fixos (1 ponto por item, só passa
se passar por completo e com evidência; bug crítico limita a nota a 5; item não
testado vale 0; nunca arredondar).

Ambiente de teste: sandbox Linux + Chromium headless via proxy CONNECT local
(o Chromium do sandbox não alcança a internet; fontes/thumbnails/Supabase
passam pelo proxy). Artefatos conhecidos, classificados pelo Crítico:
`is-on-https` (teste em http:// local), `errors-in-console` do
`linkmonetizado.com` (domínio só tem IPv6; sandbox é IPv4-only),
`cache-insight`/`document-latency` parciais do servidor local. Valores
absolutos de LCP são inflados pelo proxy (thumbnails do YouTube); comparações
relativas entre rodadas no mesmo ambiente continuam válidas.

---

## Rodada 1 — 2026-12-28

**Nota do Crítico: 7/10** (sem bug crítico, sem cap).

| # | Item | Nota |
|---|---|---|
| 1 | Testes/validação; zero erros no console | 1 (validate 2779/2779; admin 46/46; único erro de console = ruído linkmonetizado) |
| 2 | Busca, filtros, menu, compartilhar, configurações, links, downloads | 1 |
| 3 | Sem quebra/rolagem horizontal 320–1920 | 1 |
| 4 | Hierarquia, tipografia, espaçamento, identidade | 1 |
| 5 | Temas e estados (hover/foco/carregando/vazio/erro) | 1 |
| 6 | Acessibilidade | **0** (P1 contraste rodapé + efeito ano novo 2,16:1; P2 WCAG 2.5.3 label-in-name) |
| 7 | Lighthouse celular 90+/95+/95+/95+ | **0** (Perf 72–79; A11y 96 ✓; BP 77 só-arte­fatos ≈100 real; SEO 100 ✓) |
| 8 | LCP <2,5s / CLS <0,1 / TBT <200ms | **0** (CLS 0,056/0,025 ✓; TBT 70–120ms ✓; LCP não demonstrável <2,5s neste ambiente) |
| 9 | Segurança | 1 (probes: headers, 404 traversal, 401 API; scrypt/CSRF/rate limit revisados) |
| 10 | Código limpo; README condizente | 1 (regras server=validador=README literais) |

### Correções implementadas (Criador, rodada 1)

- **CRÍTICO — Painel Node vs validador**: `admin/server.mjs` alinhado ao formato
  enxuto (palavras 200–450 ao publicar, resumo 80–180, FAQ ≤3, frases proibidas,
  seed preserva FAQ/download oficial). Antes, o servidor exigia 800 palavras em
  seed (bloqueando qualquer edição dos artigos de lançamento) e aceitava FAQ até
  10/resumo 10–320, que o validador rejeitaria → publicar pelo painel quebraria
  o deploy.
- **CRÍTICO — Testes do painel**: `admin/test/run-tests.mjs` atualizado ao formato
  enxuto com contagens derivadas da fonte (`PUBLISHED_COUNT`, `GAMES_COUNT`); de
  6 falhas para **46/46 PASS**, cobertura de segurança intacta (CSRF, rate limit,
  XSS, headers, path traversal, 413/415).
- **CRÍTICO — Canonical relativo no gerador**: `scripts/generate-posts.mjs` agora
  usa por padrão a origem oficial `https://hailgames.pages.dev` (a mesma exigida
  pelo validador) — painel e testes nunca mais regeneram com canonical/OG
  relativos (34 falhas evitadas). Regeneração saiu byte-idêntica aos arquivos
  versionados; `posts/*.html` e `js/posts-data.js` nunca editados à mão.
- **ALTO — Menu mobile**: `js/helpers.js` + `html.menu-lock` (`css/paper.css`):
  rolagem travada com painel aberto, foco preso (Tab/Shift+Tab), Esc fecha com
  `preventDefault` e devolve foco.
- **ALTO — Contraste do acento**: `--red-ink` (#C23217 claro = 5,26:1;
  #FF8A73 escuro = 8,03:1) para texto pequeno; vermelho da identidade (#D93A22)
  mantido em botões/bordas/marcações.
- **MÉDIO — Separador duplicado "· ·"** no meta dos artigos (`paper.css` ::
  `blog.css`): neutralizado em `css/blog.css`.
- **MÉDIO — README**: atualizado ao formato enxuto em todas as seções que
  contradiziam o código (PRÉ-DEPLOY, Editor, regras ao publicar, tabela de
  validação, artigos de lançamento).

Evidências: validação `VALIDAÇÃO OK: 2779/2779`; testes `RESUMO: 46/46`;
capturas antes (`screenshots/antes/`, 80 PNGs) e depois
(`screenshots/depois/rodada1/`, 80 PNGs); testes ao vivo do Crítico (menu, busca,
filtros, compartilhar, configurações, redirector, contraste calculado,
Lighthouse home/post). Diagnóstico que motivou o shoot.mjs: as "faixas brancas"
em capturas `-meio` eram artefato do scroll suave em animação, não bug do site
(o script de captura agora espera o scroll assentar).

### Problemas abertos apontados pelo Crítico (viram rodada 2)

- **P1 (ALTO)** — Contraste AA violado: `.nye-greet.footer-greet{color:#FF8A73}`
  incondicional no tema claro (2,16:1) com o efeito de ano novo ativo (janela
  26/12–06/01, vigente). Correção: `var(--red-ink)` no claro.
- **P2 (ALTO)** — WCAG 2.5.3 Label-in-Name: `a.media-link` do hero e os 9 botões
  "Assistir no YouTube" têm accessible name sem o texto visível.
  Correção: incluir o texto visível no accessible name.
- **P3 (MÉDIO)** — "Texto grande" não escala o corpo: `body.paper-page{font-size:17px}`
  ignora `html[data-textsize="grande"]{font-size:112.5%}`. Correção: corpo em rem.
- **P4 (MÉDIO)** — Performance real: LCP servido em `maxresdefault` (1280px) para
  viewport de 372px sem `srcset`/`sizes`; cadeia render-blocking (5 CSS locais +
  Google Fonts + prefs.js); `unused-css-rules`. Correção: srcset/sizes + reduzir
  bloqueio de renderização.
- **P5 (BAIXO)** — Restrição conhecida: CSS/JS sem minificar e CSS por páginas —
  por design (sem build); registrada, não é regressão.
- **MÉDIO — admin-php** (`admin-php/lib/posts.php`): mesmas regras antigas do
  painel Node (FAQ ≤10, resumo 10–320, mínimo 800 por seed) — alinhar ao formato
  enxuto. (Testes do admin-php não rodam neste sandbox: PHP indisponível.)
- **BAIXO** — `scroll-behavior:smooth` valer só com
  `prefers-reduced-motion: no-preference`.

---

## Rodada 2 — 2026-12-28

**Nota do Crítico: 7/10** (sem bug crítico, sem regressões; itens 1–5, 9, 10 = 1;
itens 6, 7, 8 = 0).

| # | Item | Nota |
|---|---|---|
| 1 | Testes/validação; zero erros no console | 1 (validate 2781/2781; admin 46/46; gerador idempotente) |
| 2 | Busca, filtros, menu, compartilhar, configurações, links, downloads | 1 |
| 3 | Sem quebra/rolagem horizontal 320–1920 | 1 (200 combinações: 5 páginas × 5 viewports × 2 temas × {normal, texto grande, ?nye=1}) |
| 4 | Hierarquia, tipografia, espaçamento, identidade | 1 |
| 5 | Temas e estados | 1 |
| 6 | Acessibilidade | **0** (P1: skip-link em foco no modo noturno 1,63:1; resto passou — varredura automática de contraste, 51 imgs com alt, teclado, movimento reduzido sem canvas) |
| 7 | Lighthouse celular 90+/95+/95+/95+ | **0** (home 74 / post 84–89; A11y 100 ✓; BP 100 ✓; SEO 100 ✓) |
| 8 | LCP <2,5s / CLS <0,1 / TBT <200ms | **0** (CLS 0,056–0,082 ✓; TBT 70/10ms ✓; LCP laboratório inflado — estimativa real 1,9–2,4s no pior cenário, não comprovável) |
| 9 | Segurança | 1 (admin-php alinhado por leitura comparativa; cliente sem innerHTML com dados; 46/46) |
| 10 | Código limpo; README condizente | 1 (HAIL_THUMB_MAXRES fonte única; 29/29 variantes HTTP 200) |

### Correções implementadas (Criador, rodada 2)

- **P1 (ALTO)**: `.nye-greet` com `var(--red-ink)` nos dois temas — claro 5,26:1,
  escuro 8,38:1; Lighthouse `color-contrast` → 1 (A11y 96 → **100**).
- **P2 (ALTO)**: label-in-name corrigido (hero, 28 botões do catálogo, botão Esc
  da busca); `label-content-name-mismatch` → 1.
- **P3 (MÉDIO)**: base tipográfica em rem (17px → 1.0625rem) — "Grande" escala o
  corpo +12,5% (17 → 19,125px); 320px sem overflow com texto grande.
- **P4 (MÉDIO)**: srcset/sizes com variantes verificadas por HTTP para os 29
  videoIds (`HAIL_THUMB_MAXRES` em `js/catalog-data.js` como fonte única; `raL-fleVZRc`
  sem maxres e fora do srcset); cards com teto 640w; hero/figura com maxres;
  Google Fonts fora da cadeia de renderização (preload + media print + onload +
  noscript); capa biomutant 411→207KB + variantes locais 320/480/640.
- **P5 (MÉDIO)**: `admin-php/lib/posts.php` alinhado ao `admin/server.mjs`
  (resumo 80–180, FAQ ≤3, 200–450 palavras, frases proibidas, seed preserva
  FAQ/download). PHP indisponível no sandbox — paridade por leitura comparativa.
- **P6 (BAIXO)**: `scroll-behavior:smooth` só com
  `@media (prefers-reduced-motion: no-preference)`.

Números Lighthouse (mesmo ambiente): A11y **96 → 100**; BP **100**; Perf post
85 → 84–89; LCP post 4,3 → 3,5–4,4s; CLS 0,025–0,056; TBT 70 → 10–100ms.

### Problemas abertos apontados pelo Crítico (viram rodada 3)

- **P1 (MÉDIO)** — Skip-link ilegível em foco no tema escuro:
  `html[data-theme="escuro"] body.paper-page a{color:#F7F7F5}` vence a cor do
  `.skip-link` (âmbar) → **1,63:1**. Correção: cor explícita no escuro ≥ 4,5:1.
- **P2 (MÉDIO)** — Saudação do ano novo injeta ~37px após o primeiro paint
  (CLS 0,0823; componente principal do CLS). Correção: reservar espaço
  (`min-height`) ou renderizar estático na janela sazonal.
- **P3 (OTIMIZAÇÃO)** — Hero/LCP mobile escolhe `maxresdefault` 341KB (DPR 2,6 ×
  372px = 976px > 640w). Correção: aceitar `sddefault` 640w no hero em slots
  ≤ ~640px CSS (economia ~213KB; LCP real estimado ~1,2–1,7s).
- **P4 (MENOR)** — README: documentar estratégia de srcset (teto 640w dos cards,
  maxres só no LCP, lista HAIL_THUMB_MAXRES, variantes locais de capa).
- **Diagnóstico do orquestrador (a confirmar no código)** — o refresh do
  Supabase reconstrói os grids da home e anula o lazy loading: sem scroll, 31
  imagens ytimg carregam (5 com Supabase bloqueado). Em 4G lento isso atrasa o
  LCP e desperdiça banda. Correção: pular reconstrução quando o render visível
  é idêntico (ou atualizar in-place).

---

## Rodada 3 — 2026-12-29

**Nota do Crítico: 8/10** (sem regressões; itens 1–5, 7, 9, 10 = 1; itens 6 e 8 = 0).

| # | Item | Nota |
|---|---|---|
| 1 | Testes/validação; zero erros no console | 1 (validate 2781/2781; painel 46/46; gerador byte-idêntico) |
| 2 | Busca, filtros, menu, compartilhar, configurações, links, downloads | 1 (15/15 URLs internos 200; leitor dinâmico de post só-Supabase testado) |
| 3 | Sem quebra/rolagem horizontal 320–1920 | 1 (210 combinações: 5 viewports × 2 temas × {normal, texto grande, ?nye=1} × 7 páginas) |
| 4 | Hierarquia, tipografia, espaçamento, identidade | 1 |
| 5 | Temas e estados | 1 |
| 6 | Acessibilidade | **0** (P1: `.btn` de card no escuro 1,05:1 em 39/39 botões — pré-existente, não regressão; skip-link corrigido 10,51:1 nos 2 temas) |
| 7 | Lighthouse celular 90+/95+/95+/95+ | **1** (home 97/100/96/100 e post 98–99/100/96/100, 3 runs; BP 96 = artefato linkmonetizado + restrição unminified) |
| 8 | LCP <2,5s / CLS <0,1 / TBT <200ms | **0** (LCP home mediana 2545ms — falha por 45ms; post 2369ms ✓; CLS 0,02–0,05 ✓; TBT 8–56ms ✓) |
| 9 | Segurança | 1 (innerHTML só no overlay estático; admin/admin-php sem mudanças; 46/46) |
| 10 | Código limpo; README condizente | 1 (HAIL_THUMB_MAXRES removida sem referência viva; README srcset ✓) |

### Correções implementadas (Criador, rodada 3)

- **T1**: skip-link legível em foco nos dois temas (âmbar/tinta 10,51:1).
- **T2**: greeting de ano novo nasce visível no HTML estático na janela
  sazonal (gerador conhece a data); `prefs.js` marca `html[data-nye-state]`
  antes do primeiro paint; CLS medido 0,0476 com shift do greeting = 0.
- **T3**: hero/figura com srcset teto 640w (sddefault no LCP: 333KB → 125KB);
  `og:image` continua maxres; lista `HAIL_THUMB_MAXRES` removida por ficar
  órfã.
- **T4**: guard de assinatura do render visível em `js/main.js` — o refresh do
  Supabase não reconstrói mais o DOM quando nada visível mudou (31 → 5
  requisições ytimg sem scroll; Lighthouse home: 37 → 2 reqs, 1503KB → 218KB);
  `supabase-data.js` herda `coverSrcset` estático; card atualiza quando o dado
  muda de verdade (testado com patch).
- **T5**: README documenta a estratégia de srcset (teto 640w, maxres só no
  og:image, variantes locais, verificação HTTP das variantes).

Evolução (mesmo ambiente): Perf home 74 → **97**; LCP home 9–11s → **2,53–2,59s**;
CLS 0,08 → 0,02; TBT 70 → 8–56ms.

### Problemas abertos apontados pelo Crítico (viram rodada 4)

- **P1 (ALTO)** — Contraste AA: `.btn` de card na home, tema escuro, repouso:
  1,05:1 (39/39 botões) — `background:#F4F1EA` vence `transparent` e
  `color:#F7F7F5` vence a tinta. Pré-existente (igual no commit 8a53c17).
- **P2 (MÉDIO)** — LCP home mediana 2545ms (meta <2500): loadDelay ~590–637ms;
  correção de maior ganho: `<link rel="preconnect" href="https://i.ytimg.com"
  crossorigin>`.
- **P3 (BAIXO)** — Prévia `?nye=1` fora da janela com build não-sazonal:
  desoculta pós-paint → CLS 0,0901 (reservar espaço no modo prévia).
- **P4 (INFO)** — `image-delivery-insight` pede WebP/AVIF das thumbs do
  YouTube — formato do YouTube, fora do controle do site.

---

## Rodada 4 — 2026-12-29

**Nota do Crítico: 9/10** (sem regressões de comportamento, MAS 1 regressão de
contraste introduzida pela própria rodada — ver P1).

| # | Item | Nota |
|---|---|---|
| 1 | Testes/validação; zero erros no console | 1 |
| 2 | Busca, filtros, menu, compartilhar, configurações, links, downloads | 1 |
| 3 | Sem quebra/rolagem horizontal 320–1920 | 1 (210 combinações) |
| 4 | Hierarquia, tipografia, espaçamento, identidade | 1 |
| 5 | Temas e estados | 1 |
| 6 | Acessibilidade | **0** (varredura do Crítico: regressão do hover do download-box no escuro 7,3→~1,1:1 + pré-existente mt-cta no claro ~3,0:1) |
| 7 | Lighthouse celular 90+/95+/95+/95+ | **1** (home 97/100/96/100; post 98–99/100/96/100; 5 runs; preconnect-unused ausente) |
| 8 | LCP <2,5s / CLS <0,1 / TBT <200ms | **1** (LCP home mediana **2498ms** — limítrofe, 2/5 runs acima; post 1555ms; CLS 0,02; TBT 71ms) |
| 9 | Segurança | 1 |
| 10 | Código limpo; README condizente | 1 (ressalvas: comentário falso + duplicação pré-existente) |

### Correções implementadas (Criador, rodada 4)

- **Contraste (varredura própria: 2276 medidas)**: 39 botões de card no escuro
  corrigidos (`background:transparent` vencendo a regra do blog.css); varredura
  achou 2 pares ALÉM do apontado — download-box "Baixar o port" em **1,00:1
  tinta-sobre-tinta no claro** (invisível desde a rodada 3) e no escuro 1,05:1 —
  corrigidos (16,35/16,37:1 em repouso).
- **Preconnect** `i.ytimg.com` (sem `crossorigin` — `<img>` é no-cors) na home
  e nos 11 artigos (via gerador); páginas sem imagem acima do dobramento sem
  preconnect (evita `preconnect-unused`). LCP absoluto não mudou neste ambiente
  (documentado: servidor de teste entrega HTML em flush único — o ganho real
  aparece com servidor que streama).
- **CLS da prévia `?nye=1`**: `data-nye-state="preview"` antes do primeiro
  paint + reserva de altura com placeholder invisível — 0,056 → 0,0202.

### Problema aberto (regressão)

- **P1 (ALTO)**: a regra do download-box atingia também o `:hover` — hover
  escuro caiu para ~1,1:1 (era 7,3:1). Corrigida na rodada 4b.
- **P2 (MÉDIO)**: hover do "Inscrever no canal" no claro ~3,0:1 (pré-existente,
  a varredura da rodada 4 não pegou — bug do script de varredura: TreeWalker
  não avaliava o elemento raiz). Corrigida na rodada 4b.

---

## Rodada 4b — 2026-12-29

**Correções** (mesma rodada, sem re-avaliação formal; avaliadas pelo Crítico na
rodada 5):

- **Hover do download-box**: `:hover` removido da regra nova; hover escuro
  explícito com texto claro (`color:var(--fg)`) sobre o fundo padrão do site —
  medido 11,2–14,8:1. Claro: 12,3:1.
- **Hover do "Inscrever no canal"**: hover vermelho removido (papel sobre
  vermelho + opacity ≈ 3,0:1); volta ao padrão do site (fundo tinta + texto
  claro ≈ 12–16:1). Escuro intacto (6,37:1 efetivo).
- **Placeholder do preview sem ano hardcoded** (`min-height:1lh`); altura
  reservada = altura final (28px); CLS da prévia 0.
- **Varredura corrigida** (furo do TreeWalker): 3516 medidas, zero pares < 4,5:1.

---

## Rodada 5 — 2026-12-29 — **NOTA FINAL: 10/10**

**Nota do Crítico: 10/10** (sem bug crítico, sem regressões das rodadas 4+4b).

| # | Item | Nota | Evidência (medida pelo Crítico nesta rodada) |
|---|---|---|---|
| 1 | Testes/validação; zero erros no console | 1 | validate 2781/2781; painel 46/46; gerador idempotente; 31 testes funcionais Playwright sem erros |
| 2 | Busca, filtros, menu, compartilhar, configurações, links, downloads | 1 | 31/31 verificações ao vivo; downloads 4/4 HTTP 200 |
| 3 | Sem quebra/rolagem horizontal 320–1920 | 1 | 180 combinações, zero overflow |
| 4 | Hierarquia, tipografia, espaçamento, identidade | 1 | capturas próprias nos 2 temas |
| 5 | Temas e estados | 1 | FOUC zero; vazio/erro/carregando; "Pausar efeito" (WCAG 2.2.2) |
| 6 | Acessibilidade | 1 | varredura própria: **3540 medidas, zero violações AA**; skip-link 10,51:1; 37/37 imgs com alt; teclado 10/10 |
| 7 | Lighthouse celular | 1 | home **97**/100/96/100; post **98**/100/100/100 (medianas de 5 runs) |
| 8 | LCP/CLS/TBT | 1 | **LCP home mediana 2402ms** (2264/2273/2402/2508/2512 — 2/5 runs ≥ 2500, zona limiar documentada); post 2382ms; CLS 0,02; TBT 39ms |
| 9 | Segurança | 1 | probes ao vivo (401/404/CSP); nada em admin/; 46/46 |
| 10 | Código limpo; README condizente | 1 | diffs minimalistas; gerador fonte única; README coerente |

**Nota de ambiente importante**: as medianas de LCP de 2498/2511 das rodadas
anteriores refletiam ruído de um proxy órfão na porta 8990 (sem o MITM do
`linkmonetizado`). Com o proxy oficial do kit, a mediana é **2402ms** com ~100ms
de folga. As 2/5 runs ≥ 2500 seguem documentadas: a folga é frágil ante
degradação real de CDN/rede (monitorar em produção).

### Pendências pós-10/10 (informativas, não bloqueiam)

- LCP home: monitorar em produção (folga de ~100ms na mediana do lab).
- `admin-php`: PHP indisponível no sandbox durante todo o projeto — paridade do
  painel PHP verificada por leitura comparativa com o painel Node (que passa
  46/46); rodar `admin-php/tests/run.py` num ambiente com PHP antes de confiar
  no painel PHP em produção.
- Caminho do leitor dinâmico "só-Supabase" (post sem página estática) não
  exercitável com dados reais no sandbox (11 posts têm página estática) — o
  redirector e o guard do Supabase foram testados por evento simulado.



