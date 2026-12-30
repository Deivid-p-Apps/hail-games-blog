# RELATORIO-GAUNTLET.md — Projeto "blog Hail Games empresarial"

Registro do Gauntlet Loop: rodadas por parte, notas do Crítico (subagente com
contexto limpo), comparação às cegas A/B, correções e pendências.

**Barra de qualidade:** a nota 10/10 do `RELATORIO-QUALIDADE.md` é o piso
técnico. A barra desta fase é visual e editorial, nos 10 critérios
(0–10, aprovação exige ≥ 9 em cada): hierarquia, tipografia, identidade
própria, consistência, mobile, usabilidade, acessibilidade, performance,
acabamento e ausência de cara de IA.

**Linha de base (antes de qualquer mudança, commit `866fd49` — merge da main):**

- `node scripts/validate.mjs` → **VALIDAÇÃO OK: 1994/1994**
- `node admin/test/run-tests.mjs` → **46/46 PASS**
- `node scripts/build-public.mjs` → dist/ com 44 arquivos (1,19 MB)
- Capturas: `screenshots-gauntlet/antes/` (28 PNGs — home, artigo, busca,
  menu, configurações × 390/1440 × claro/escuro)
- Referências capturadas: Eurogamer, The Verge (seção /games), Android
  Authority (equivalentes home/topo em 390 e 1440).

**Ambiente de teste:** o Chromium do sandbox não alcança `127.0.0.1`
(só internet), então o site roda em `file://…/dist/index.html` para
capturas e testes funcionais — site é estático com caminhos relativos;
comportamento idêntico ao HTTP exceto analytics (que não envia nada em
estático) e fetch do Supabase (fallback estático já previsto). As métricas
Lighthouse são medidas na prévia publicada no GitHub Pages (URL real).

---

## Direção de design adotada ("Bancada de Teste")

Pesquisa antes de desenhar (no-slop-design): referências reais de mídia de
games (Eurogamer, The Verge Games, Android Authority) + detector de cara de
IA (design-anti-slop, no-slop-ui, hallmark, frontend-design). Diagnóstico do
site "antes": fundo creme `#F4F1EA` + serifada Newsreader + acento
terracota/vermelho quente + filetes de jornal + eyebrows em caps espaçadas +
meta com pontos médios — **exatamente os clusters 1 e 3 de cara de IA**
descritos nas skills, apesar do 10/10 técnico.

Escolhas (diferem em ≥ 2 eixos dos clusters):

- **Base branca real** `#FFFFFF` (não creme) com cinzas frios; escuro em
  **ardósia** `#121418` (não marrom quente).
- **Anton** para display (condensada de imprensa esportiva/games — já era
  referenciada no CSS antigo mas nunca carregada), **Archivo** para UI,
  **Newsreader** apenas na prosa do artigo.
- Geometria de **cartucho**: bordas de tinta 1,5–2px, sombra dura `4px 4px 0`
  em elementos-chave (não sombra SaaS difusa), raio 12–22px.
- Identidade: vermelho Hail `#D93A22` (marca do canal) + amarelo de marcação
  `#F5C518`; lombada vermelha no cartão em destaque; stamp real do vídeo
  ("Testado no 888+").
- Zero eyebrows em caps, zero pontos médios em meta (divisores via CSS),
  breadcrumb com `›`, rodapé sem caps, links "X (canal)" em vez de "X — canal".

## Parte 1+2 — Sistema de design, cabeçalho, navegação e rodapé

Rodada 1 (Construtor): reescrita completa das 6 folhas de CSS em camadas com
domínios sem sobreposição; tokens nos dois temas; fonte Anton+Archivo+
Newsreader em index/post.html/configurações/gerador; componentes (botões com
borda dura e aperto físico, badges com dot, chips), header sticky com filete
de tinta, YouTube pill vermelha, busca pill, menu gaveta com borda+sombra,
rodapé banda de tinta, bottom-nav com filete vermelho no item atual.
Correções da própria rodada (verificadas ao vivo): URL do Google Fonts
espatifada por `sed` (refeita via Node), overlay de busca com ícone gigante
(`.hs-field-icon` é o próprio SVG), SVG de botões sem width (seta de download
300×150), figura do artigo 4:3 com barras pretas (agora 16:9 cover),
share-top/fonte do download sem pontos médios, menu gaveta com componente,
toggle de pausa compacto no celular, links do rodapé sem em-dash.
Validação: 2994/2994 OK; build OK.

*(notas do Crítico: ver rodadas abaixo)*
