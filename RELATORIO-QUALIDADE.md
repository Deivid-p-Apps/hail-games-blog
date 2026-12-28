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
