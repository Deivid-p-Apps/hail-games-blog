# Hail Games — painel admin em PHP (exageradamente seguro)

Reescrita do painel Node (`admin/`) em PHP puro, sem dependências e sem
Composer, para rodar no InfinityFree (PHP 8.4) em `/admin/`, junto do site
estático já publicado no `htdocs`. O painel Node continua intacto no repo;
este é um caminho de deploy alternativo.

## O que ele faz

- **Setup inicial com token de uso único** (hash SHA-256 na config privada,
  validade de 72h): sem o token ninguém reivindica o painel; depois de criar
  a senha (mín. 12 caracteres) o token morre para sempre e o setup fecha.
- **Login/logout** de usuário único (`admin`, só senha), dashboard,
  listar/criar/editar/excluir posts, publicar/despublicar.
- **Regeneração estática** equivalente ao `scripts/generate-posts.mjs`:
  `posts/<slug>.html` + `js/posts-data.js`, escrita atômica, backup diário
  rotativo (14) da base, rollback se a geração falhar. Diferenças para o
  Node: canonical/`og:url`/JSON-LD **absolutos** (base configurável),
  linha de compartilhar no topo e no rodapé do artigo (Web Share nativo +
  WhatsApp + Telegram + copiar, com hrefs reais), `js/share.js` gerado,
  `<meta name="hail-api">` nas páginas (ativa o beacon) e canonical/og da
  home absolutizados na primeira regeneração (setup).
- **Estatísticas sem cookies**: `POST /api/track` (rewrite no `.htaccess` da
  raiz para `admin/track.php`) agrega só dia/caminho/host do referrer.
  Nunca armazena IP nem User-Agent bruto.
- **Troca de senha** com invalidação das outras sessões.
- **Sem upload de arquivos** (paridade: o painel Node também não tem).
  Capas continuam sendo a thumbnail do YouTube pelo `videoId`.

## Segurança (o "exagerado")

- Senha com **Argon2id** (64 MiB, t=4) ou bcrypt custo 13; `password_verify`
  com hash dummy de custo equivalente; erros genéricos.
- Sessão: cookie `HttpOnly; Secure; SameSite=Strict; Path=/admin/`,
  `session_regenerate_id` no login/setup/troca de senha, idle 2h, absoluto
  12h, invalidação total no logout e quando a senha muda. Sessões guardadas
  no diretório privado, não no `/tmp` compartilhado do host.
- **CSRF** por sessão em todo POST (rotação no login e a cada 30 min),
  checagem `Origin`/`Referer` same-origin obrigatória, `Content-Type`
  restrito, corpo máx. 256 KB.
- **Rate limit + lockout progressivo** persistido com `flock`: login 5
  falhas/15 min por IP → bloqueio de 60s dobrando até 30 min; teto global
  anti força-bruta distribuída (25 falhas/h → 15 min). Setup ainda mais
  duro. Chaves são HMAC do IP com segredo do servidor (IP nunca é gravado).
- Headers: CSP restritiva sem inline, `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy`, `X-Robots-Tag:
  noindex`, `Cache-Control: no-store`, HSTS em HTTPS. HTTPS forçado fora
  de localhost.
- **Dados privados fora do webroot** quando o host permite (diretório irmão
  do `htdocs`, migrado na primeira execução); fallback para
  `admin/private/` com `.htaccess` deny-all. A tela do painel avisa o modo.
  Defesa em profundidade: os dados vivem em arquivos `*.data.php` com
  guarda + `__halt_compiler()` — mesmo se o `.htaccess` for ignorado, o
  acesso direto recebe 403 e o JSON nunca é servido. `config.php` idem.
- Validação allowlist de tudo (slug, categorias, tamanhos, URLs só https,
  markdown-lite com escape total, sem HTML cru), anti path-traversal e
  anti-symlink em toda escrita pública, nomes gerados só de slug validado.
- Escrita atômica (tmp+rename) + `flock`, backups diários rotativos (14),
  log de auditoria privado (setup/login/publicar/excluir; sem senhas,
  tokens ou IPs — só HMAC truncado do IP).
- `display_errors` desligado, erros genéricos, sem `eval`, sem include
  dinâmico de entrada, sem upload.

## Instalação (deploy)

1. Gere o ZIP: `php admin-php/tools/build-zip.php` — ele imprime o **token
   de setup uma única vez** e a validade (72h). Guarde o token; ele não
   fica em texto puro em lugar nenhum (só o hash vai no ZIP).
2. No gerenciador de arquivos do InfinityFree, extraia o ZIP **na raiz do
   `htdocs`**: ele traz `admin/` e o `.htaccess` da raiz (rewrite de
   `/api/track`, `-Indexes`, negação de arquivos de dados). O site estático
   existente não é tocado, exceto na primeira regeneração (setup), que
   absolutiza canonical/og da home e injeta a meta do beacon.
3. Acesse `https://hailgames.great-site.net/admin/`, cole o token e crie a
   senha. Pronto: o token morre e o login passa a ser só a senha.

> **Atenção ao reenviar o ZIP depois do setup:** extrair por cima recoloca
> `admin/private/config.php` e `posts.data.php` do pacote. Se os dados
> estiverem fora do webroot (modo preferido), nada se perde — o painel
> continua usando o diretório externo e o token novo fica **inerte** dentro
> do webroot enquanto existir senha (apague `admin/private/config.php` e
> `posts.data.php` reextraídos para não deixar resíduo). No modo fallback
> (`admin/private/`), reextrair **sobrescreve a base de posts** com o seed
> (a senha atual continua valendo, porque `auth.data.php` não vem no ZIP —
> mas não faça isso sem backup).

## Reset de senha (esqueceu)

Sem acesso ao painel, o reset é pelo gerenciador de arquivos do host:
1. Apague `auth.data.php` do diretório privado em uso (fora do webroot:
   `hail-games-private/`; fallback: `htdocs/admin/private/`).
2. Gere um novo ZIP (token novo) e reextraia **só**
   `admin/private/config.php` para `htdocs/admin/private/config.php`
   (nunca o ZIP inteiro no modo fallback, que sobrescreveria os posts).
   Sem senha cadastrada, o painel adota automaticamente o token novo do
   config empacotado, em qualquer modo de diretório.
3. Acesse `/admin/`, cole o token novo e crie a nova senha.
Posts e estatísticas ficam intactos.

## Limites honestos

- **Endereço público principal: https://hailgames.pages.dev/** (Cloudflare
  Pages). É a base padrão de canonical/`og:url`/JSON-LD gerados pelo painel
  (configurável em `site_url` no config privado / `--site-url` no
  build-zip). O painel em si roda no InfinityFree
  (`https://hailgames.great-site.net/admin/`), onde a prévia de link
  continua bloqueada pelo Browser Security System — por isso o endereço
  compartilhável é o do Cloudflare.
- **Sincronização painel → Cloudflare ainda é manual**: publicar pelo
  painel regenera o site no `htdocs` do InfinityFree; levar a mesma
  versão ao Cloudflare Pages, por enquanto, é upload manual do ZIP
  público (Direct Upload) até o usuário decidir uma automação. Nenhuma
  integração com API da Cloudflare está incluída nem é necessária para o
  painel funcionar. **Consequência nas estatísticas:** o beacon é
  same-origin (`/api/track`), então o dashboard conta só as visitas ao
  espelho do InfinityFree — visitas ao pages.dev **não** entram na
  contagem até existir uma automação/beacon cross-origin decidido.
- O `.htaccess` depende de Apache/LiteSpeed honrando regras (InfinityFree
  honra). O servidor embutido do PHP (`php -S`) **não** honra `.htaccess`:
  nos testes locais o rewrite `/api/track` e as negações por `.htaccess`
  não são exercitados — as guardas PHP dos arquivos de dados, sim.
- Modo fallback (`admin/private/` dentro do webroot) é seguro pelas guardas
  PHP + `.htaccess`, mas o modo fora do webroot continua preferível; o
  painel mostra qual está em uso.
- Lockout global pode atrasar o próprio dono durante um ataque de força
  bruta (é o preço de um único usuário sem segundo fator). A senha longa
  (12+) com Argon2id é a defesa principal. **Operacional obrigatório:**
  gere o ZIP imediatamente antes de subir e faça o setup na sequência —
  não deixe o token esperando dias na janela de 72h.
- No modo fallback, arquivos de sessão (`sess_*`) dependem do `.htaccess`
  de `admin/private/sessions/`; se o extrator pular dotfiles, eles ficam
  servíveis para quem já conhece o ID da sessão. Verifique no deploy que
  os dotfiles foram extraídos (checklist abaixo).
- Estatísticas são contagem de visitas (beacon), não visitantes únicos —
  por design, sem cookies nem identificadores.

## Estrutura

```
admin-php/
  index.php          front controller (/admin/)
  track.php          beacon de visitas
  lib/bootstrap.php  segurança, sessão, rate limit, armazenamento privado
  lib/posts.php      categorias, markdown-lite, validação
  lib/generate.php   gerador estático (template dos artigos)
  lib/views.php      telas server-rendered
  assets/            admin.css + admin.js (realce progressivo)
  private/           fallback de dados (.htaccess deny-all + guardas)
  deploy/root.htaccess  .htaccess da raiz do htdocs (vai no ZIP)
  tools/build-zip.php   gera o ZIP + token de uso único
  tests/run.sh          testes locais reais (php -S + curl, sandbox)
```

Testes: `bash admin-php/tests/run.sh` (requer `php`, `python3`, `unzip`;
a fase Apache usa `apache2` + `mod_php` se disponíveis e é pulada sem eles).

## Checklist de deploy

- Backup do `.htaccess` atual da raiz do `htdocs` antes de extrair (o ZIP
  sobrescreve; regras padrão do host podem se perder — compare depois).
- Confirmar dotfiles extraídos **e permissões** (`admin/private/` 0700,
  `config.php` 0600 — extrator pode ignorar atributos Unix): `POST
  /api/track` responde 204/405 conforme o método (rewrite vivo), `GET
  /admin/private/config.php` e `GET /admin/lib/bootstrap.php` respondem
  403.
- Gerar o ZIP imediatamente antes de subir e fazer o setup na sequência.
- No primeiro acesso: sem loop de redirect HTTPS, cookie `Secure`
  presente, dashboard indicando o modo dos dados (fora do webroot é o
  esperado).
- Confirmar que `REMOTE_ADDR` é o IP real do visitante (se vier IP de
  proxy, o lockout vira global na prática) — inferível pelas chaves do
  `ratelimit.data.php` após acessos de redes diferentes.
- Confirmar Argon2id no PHP do host (senão cai para bcrypt custo 13).
