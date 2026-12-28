<?php
/* Hail Games — gerador estático PHP (porta de scripts/generate-posts.mjs).
   Saídas no htdocs: posts/<slug>.html (publicados), js/posts-data.js,
   js/share.js, e injeção idempotente de <meta name="hail-api"> +
   canonical/og:url absolutos nas páginas de topo (ativa o beacon e
   corrige a prévia de compartilhamento). Diferenças p/ o Node: canonical/
   og:url/JSON-LD absolutos (base configurável), linha de compartilhar no
   topo e no rodapé com hrefs reais, meta hail-api nas páginas geradas. */
if (!defined('HAIL_ADMIN')) {
    http_response_code(403);
    exit('403');
}

const HAIL_OG_FALLBACK = [
    'machlator-vs-lemon-vs-bachata' => 'HQPyiaoV83Y',
    'meu-snapdragon-roda' => 'zvUGD0IX828',
    'android-ports-br-comunidade' => 'yyfJD56A_Tc',
];
const HAIL_DL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-5-5m5 5 5-5M4 21h16"/></svg>';

function hail_thumb(string $id, string $size = 'hqdefault'): string {
    return "https://i.ytimg.com/vi/{$id}/{$size}.jpg";
}
function hail_download_btn(array $post, string $cls): string {
    if (empty($post['download'])) return '';
    $d = $post['download'];
    return '<a class="' . $cls . '" href="' . hail_esc($d['url'] ?? '')
        . '" target="_blank" rel="noopener">' . HAIL_DL_ICON
        . hail_esc($d['label'] ?? 'Baixar') . '</a>';
}
function hail_download_box(array $post): string {
    if (empty($post['download'])) return '';
    $d = $post['download'];
    $src = !empty($d['sourceUrl'])
        ? '<a class="btn" href="' . hail_esc($d['sourceUrl'])
            . '" target="_blank" rel="noopener">' . hail_esc($d['sourceLabel'] ?? 'Código-fonte') . '</a>'
        : '';
    $meta = !empty($d['version'])
        ? '<p class="download-meta">' . hail_esc($d['version'])
            . (!empty($d['sourceUrl']) ? ' · fonte oficial: repositório do projeto' : '') . '</p>'
        : '';
    return '<div class="download-box">'
        . '<p class="download-title">Download oficial</p>'
        . '<p>' . hail_esc($d['note'] ?? '') . '</p>'
        . '<div class="download-actions">' . hail_download_btn($post, 'btn btn-red') . $src . '</div>'
        . $meta . '</div>';
}
function hail_cover_for(array $post): ?array {
    if (empty($post['videoId'])) return null;
    return ['src' => hail_thumb($post['videoId'], 'maxresdefault'), 'w' => 1280, 'h' => 720,
            'alt' => 'Capa do vídeo ' . $post['title'] . ', no YouTube'];
}
function hail_og_image(array $post): string {
    if (!empty($post['videoId'])) return hail_thumb($post['videoId'], 'maxresdefault');
    $fb = HAIL_OG_FALLBACK[$post['slug']] ?? 'zvUGD0IX828';
    return hail_thumb($fb, 'maxresdefault');
}
function hail_post_url(array $post): string {
    return hail_site_url() . '/posts/' . $post['slug'] . '.html';
}
/* Linha de compartilhar com hrefs reais (funciona sem JS) + botão nativo
   (Web Share API, revelado pelo js/share.js quando disponível). */
function hail_share_row(array $post, string $where): string {
    $url = hail_post_url($post);
    $text = $post['title'] . ' ' . $url;
    $wa = 'https://wa.me/?text=' . rawurlencode($text);
    $tg = 'https://t.me/share/url?url=' . rawurlencode($url)
        . '&text=' . rawurlencode((string)$post['title']);
    return '<div class="share-row share-row-' . $where . '" aria-label="Compartilhar este artigo">'
        . '<button class="btn btn-small" type="button" data-share-native hidden>Compartilhar</button>'
        . '<a class="btn btn-whats btn-small" data-share="whatsapp" href="' . hail_esc($wa)
        . '" target="_blank" rel="noopener">WhatsApp</a>'
        . '<a class="btn btn-telegram btn-small" data-share="telegram" href="' . hail_esc($tg)
        . '" target="_blank" rel="noopener">Telegram</a>'
        . '<button class="btn btn-ghost btn-small" type="button" data-copy-link>Copiar link</button>'
        . '<span class="share-feedback" data-share-feedback aria-live="polite"></span>'
        . '</div>';
}
function hail_render_block(array $b): string {
    switch ($b['t'] ?? '') {
        case 'h2': return '<h2>' . hail_esc($b['text'] ?? '') . '</h2>';
        case 'h3': return '<h3>' . hail_esc($b['text'] ?? '') . '</h3>';
        case 'p': return '<p>' . hail_esc($b['text'] ?? '') . '</p>';
        case 'ul':
            return '<ul>' . implode('', array_map(
                fn($i) => '<li>' . hail_esc($i) . '</li>', (array)($b['items'] ?? []))) . '</ul>';
        case 'ol':
            return '<ol>' . implode('', array_map(
                fn($i) => '<li>' . hail_esc($i) . '</li>', (array)($b['items'] ?? []))) . '</ol>';
        case 'quote':
            return '<blockquote><p>' . hail_esc($b['text'] ?? '') . '</p>'
                . (!empty($b['cite']) ? '<cite>— ' . hail_esc($b['cite']) . '</cite>' : '')
                . '</blockquote>';
        case 'note':
            $cls = ($b['variant'] ?? '') === 'info' ? 'callout callout-info' : 'callout';
            $title = !empty($b['title']) ? '<strong>' . hail_esc($b['title']) . ': </strong>' : '';
            return '<div class="' . $cls . '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg><div>'
                . $title . hail_esc($b['text'] ?? '') . '</div></div>';
        case 'table':
            $head = implode('', array_map(
                fn($h) => '<th scope="col">' . hail_esc($h) . '</th>', (array)($b['head'] ?? [])));
            $rows = '';
            foreach ((array)($b['rows'] ?? []) as $r) {
                $rows .= '<tr>' . implode('', array_map(
                    fn($c) => '<td>' . hail_esc($c) . '</td>', (array)$r)) . '</tr>';
            }
            return '<div class="table-wrap"><table><caption>' . hail_esc($b['caption'] ?? '')
                . '</caption><thead><tr>' . $head . '</tr></thead><tbody>' . $rows
                . '</tbody></table></div>';
        case 'proscons':
            $li = fn($arr) => implode('', array_map(
                fn($i) => '<li>' . hail_esc($i) . '</li>', (array)$arr));
            return '<div class="proscons"><div class="proscons-box pros"><h3>Pontos fortes</h3><ul>'
                . $li($b['pros'] ?? []) . '</ul></div><div class="proscons-box cons"><h3>Pontos de atenção</h3><ul>'
                . $li($b['cons'] ?? []) . '</ul></div></div>';
        case 'faq':
            $items = '';
            foreach ((array)($b['items'] ?? []) as $it) {
                $items .= '<dt>' . hail_esc($it['q'] ?? '') . '</dt><dd>'
                    . hail_esc($it['a'] ?? '') . '</dd>';
            }
            return '<dl class="faq-list">' . $items . '</dl>';
        case 'links':
            $out = '';
            foreach ((array)($b['items'] ?? []) as $it) {
                $desc = !empty($it['desc']) ? ' — ' . hail_esc($it['desc']) : '';
                $url = (string)($it['url'] ?? '');
                if (preg_match('#^https://#i', $url)) {
                    $out .= '<p><a href="' . hail_esc($url) . '" target="_blank" rel="noopener">'
                        . hail_esc($it['label'] ?? '') . '</a>' . $desc . '</p>';
                } elseif (preg_match('~^[\w./-]+\.html(#[\w-]*)?$~', $url) && !str_starts_with($url, '//')) {
                    $out .= '<p><a href="' . hail_esc($url) . '">'
                        . hail_esc($it['label'] ?? '') . '</a>' . $desc . '</p>';
                } else {
                    $out .= '<p><strong>' . hail_esc($it['label'] ?? '') . '</strong>' . $desc . '</p>';
                }
            }
            return $out;
        default:
            return !empty($b['text']) ? '<p>' . hail_esc($b['text']) . '</p>' : '';
    }
}
function hail_related(array $post, array $published): array {
    $cats = (array)($post['categories'] ?? []);
    $same = [];
    $rest = [];
    foreach ($published as $p) {
        if ($p['slug'] === $post['slug']) continue;
        if (array_intersect($cats, (array)($p['categories'] ?? []))) $same[] = $p;
        else $rest[] = $p;
    }
    return array_slice(array_merge($same, $rest), 0, 3);
}
function hail_related_card(array $p): string {
    $cover = hail_cover_for($p);
    $media = $cover
        ? '<div class="card-media"><img src="' . hail_esc($cover['src'])
            . '" width="1280" height="720" loading="lazy" decoding="async" alt=""></div>'
        : '';
    return '<article class="card">' . $media . '<div class="card-body">'
        . '<h3><a href="../posts/' . rawurlencode($p['slug']) . '.html">'
        . hail_esc($p['title']) . '</a></h3>'
        . '<p class="card-summary">' . hail_esc($p['summary']) . '</p>'
        . '<div class="card-foot"><a class="btn btn-yellow btn-small" href="../posts/'
        . rawurlencode($p['slug']) . '.html" aria-label="Ler artigo: ' . hail_esc($p['title'])
        . '">Ler artigo</a></div></div></article>';
}
function hail_date_fmt(string $iso): string {
    $months = [1=>'jan.',2=>'fev.',3=>'mar.',4=>'abr.',5=>'mai.',6=>'jun.',
               7=>'jul.',8=>'ago.',9=>'set.',10=>'out.',11=>'nov.',12=>'dez.'];
    if (!hail_valid_iso_date($iso)) return $iso;
    [$y, $m, $d] = array_map('intval', explode('-', $iso));
    return sprintf('%02d de %s de %d', $d, $months[$m], $y);
}
function hail_site_header(): string {
    return <<<'HTML'
<header class="site-header">
    <div class="container header-inner">
      <a class="logo" href="../index.html" aria-label="Hail Games — página inicial">
        <span class="logo-mark" aria-hidden="true">H</span>
        <span class="logo-text">Hail Games<small>testes no Android</small></span>
      </a>
      <nav class="main-nav" aria-label="Navegação principal">
        <a href="../index.html#inicio">Início</a>
        <a href="../index.html#artigos">Artigos</a>
        <a href="../index.html#catalogo">Catálogo</a>
        <a href="../index.html#comunidade">Comunidade</a>
        <a href="../index.html#sobre">Sobre</a>
        <a class="btn-nav-yt" href="https://youtube.com/@hail-games1" target="_blank" rel="noopener">YouTube</a>
      </nav>
      <button class="search-open" type="button" data-search-open aria-haspopup="dialog" aria-label="Buscar no site (Ctrl K)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <span class="search-open-label">Buscar</span>
        <kbd class="search-open-kbd" aria-hidden="true">Ctrl K</kbd>
      </button>
      <button class="menu-toggle" type="button" data-menu-toggle aria-expanded="false" aria-controls="menu-mobile" aria-label="Abrir menu">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
      </button>
    </div>
    <nav class="mobile-nav" id="menu-mobile" data-mobile-nav aria-label="Menu móvel">
      <a href="../index.html#inicio">Início</a>
      <a href="../index.html#artigos">Artigos</a>
      <a href="../index.html#catalogo">Catálogo</a>
      <a href="../index.html#comunidade">Comunidade</a>
      <a href="../index.html#sobre">Sobre</a>
      <a href="https://youtube.com/@hail-games1" target="_blank" rel="noopener">YouTube — @hail-games1</a>
    </nav>
  </header>
HTML;
}
function hail_site_footer(): string {
    $year = date('Y');
    return <<<HTML
<footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div>
          <a class="logo" href="../index.html" aria-label="Hail Games — voltar ao início">
            <span class="logo-mark" aria-hidden="true">H</span>
            <span class="logo-text">Hail Games<small>testes no Android</small></span>
          </a>
          <p>Testes de jogos de console e PC no celular, feitos por diversão e documentados com honestidade. As imagens são as capas públicas dos vídeos no YouTube.</p>
        </div>
        <nav aria-label="Links do site">
          <h3>Navegação</h3>
          <ul class="footer-links">
            <li><a href="../index.html">Início</a></li>
            <li><a href="../index.html#artigos">Artigos</a></li>
            <li><a href="../index.html#catalogo">Jogos testados</a></li>
            <li><a href="../index.html#sobre">Sobre</a></li>
            <li><a href="../configuracoes.html">Configurações</a></li>
          </ul>
        </nav>
        <nav aria-label="Comunidades e canal">
          <h3>Comunidade</h3>
          <ul class="footer-links">
            <li><a href="https://youtube.com/@hail-games1" target="_blank" rel="noopener">YouTube — @hail-games1</a></li>
            <li><a href="https://t.me/hailGamesCanal" target="_blank" rel="noopener">Telegram — @hailGamesCanal</a></li>
            <li><a href="https://whatsapp.com/channel/0029Vb91CM20wajtfHygh30q" target="_blank" rel="noopener">WhatsApp — Android Ports BR</a></li>
          </ul>
        </nav>
      </div>
      <p class="nye-greet-line nye-greet footer-greet" data-nye-greet hidden></p>
      <div class="footer-bottom">
        <span>© <span data-year>{$year}</span> Hail Games · blog no ar desde 27/12/2026.</span>
        <span>Marcas e jogos citados pertencem aos seus respectivos donos. Este site não distribui jogos, ROMs ou APKs.</span>
      </div>
    </div>
  </footer>
HTML;
}
function hail_render_post_html(array $post, array $published): string {
    $canonical = hail_post_url($post);
    $ogImage = hail_og_image($post);
    $cover = hail_cover_for($post);
    $title = $post['title'] . ' — Hail Games';
    $ld = [
        '@context' => 'https://schema.org',
        '@type' => 'Article',
        'headline' => $post['title'],
        'description' => $post['summary'],
        'datePublished' => $post['date'],
        'inLanguage' => 'pt-BR',
        'mainEntityOfPage' => $canonical,
        'url' => $canonical,
        'image' => $ogImage,
        'author' => ['@type' => 'Organization', 'name' => 'Hail Games',
                     'url' => 'https://youtube.com/@hail-games1'],
        'publisher' => ['@type' => 'Organization', 'name' => 'Hail Games',
                        'url' => 'https://youtube.com/@hail-games1'],
    ];
    $ldJson = str_replace('<', '\\u003c',
        json_encode($ld, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $badges = '';
    foreach ((array)($post['categories'] ?? []) as $key) {
        $badges .= '<span class="post-cat">'
            . hail_esc(HAIL_CATEGORIES[$key] ?? $key) . '</span>';
    }
    $bodyHtml = implode("\n", array_map('hail_render_block', (array)($post['body'] ?? [])));
    $faq = array_values(array_filter((array)($post['faq'] ?? []),
        fn($it) => is_array($it) && !empty($it['q']) && !empty($it['a'])));
    $faqHtml = '';
    if ($faq) {
        $faqHtml = "<h2>Perguntas frequentes</h2>\n        <dl class=\"faq-list\">"
            . implode('', array_map(
                fn($it) => '<dt>' . hail_esc($it['q']) . '</dt><dd>' . hail_esc($it['a']) . '</dd>',
                $faq))
            . '</dl>';
    }
    $tags = '';
    if (!empty($post['tags'])) {
        $tags = '<div class="tag-list" aria-label="Tags do artigo">'
            . implode('', array_map(fn($t) => '<span class="tag-chip">' . hail_esc($t) . '</span>',
                (array)$post['tags']))
            . '</div>';
    }
    $watchBtn = !empty($post['videoId'])
        ? '<a class="btn' . (!empty($post['download']) ? '' : ' btn-red')
            . '" href="https://www.youtube.com/watch?v=' . hail_esc($post['videoId'])
            . '" target="_blank" rel="noopener">Assistir ao vídeo no YouTube</a>'
        : '';
    $asideTitle = !empty($post['videoId']) ? 'Assistir ao teste' : 'Acompanhar o canal';
    $asideText = !empty($post['videoId'])
        ? 'Esse teste está no YouTube do Hail Games. O vídeo mostra o jogo rodando no celular.'
        : 'Guia escrito a partir dos testes do canal — sem vídeo único correspondente.';
    $actions = '';
    if (!empty($post['download']) || !empty($post['videoId'])) {
        $actions = '<div class="post-actions">'
            . hail_download_btn($post, 'btn btn-red')
            . (!empty($post['videoId'])
                ? '<a class="btn" href="https://www.youtube.com/watch?v=' . hail_esc($post['videoId'])
                    . '" target="_blank" rel="noopener">Assistir ao teste no YouTube</a>'
                : '')
            . '</div>';
    }
    $figure = $cover
        ? '<figure class="post-figure"><img src="' . hail_esc($cover['src'])
            . '" width="1280" height="720" fetchpriority="high" decoding="async" alt="'
            . hail_esc($cover['alt']) . '"></figure>'
        : '';
    $related = implode('', array_map('hail_related_card', hail_related($post, $published)));
    $header = hail_site_header();
    $footer = hail_site_footer();
    $shareTop = hail_share_row($post, 'top');
    $shareFoot = hail_share_row($post, 'foot');
    $eTitle = hail_esc($title);
    $eSummary = hail_esc($post['summary']);
    $eCanonical = hail_esc($canonical);
    $eOg = hail_esc($ogImage);
    $ePostTitle = hail_esc($post['title']);
    $eDate = hail_esc($post['date']);
    $dateFmt = hail_esc(hail_date_fmt((string)$post['date']));
    $seedNote = !empty($post['seed']) ? ' (lançamento do blog)' : '';
    $reading = (int)$post['readingTime'];
    $lead = hail_esc(($post['lead'] ?? '') !== '' ? $post['lead'] : $post['summary']);
    $dlBox = hail_download_box($post);
    $dlBtn = hail_download_btn($post, 'btn btn-red');

    return <<<HTML
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>{$eTitle}</title>
  <meta name="description" content="{$eSummary}">
  <link rel="canonical" href="{$eCanonical}">
  <meta name="hail-api" content="same-origin">
  <meta name="theme-color" content="#F7F7F5">
  <meta property="og:type" content="article">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:site_name" content="Hail Games">
  <meta property="og:title" content="{$eTitle}">
  <meta property="og:description" content="{$eSummary}">
  <meta property="og:url" content="{$eCanonical}">
  <meta property="og:image" content="{$eOg}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{$eTitle}">
  <meta name="twitter:description" content="{$eSummary}">
  <meta name="twitter:image" content="{$eOg}">
  <link rel="icon" href="../favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;700;800&family=Newsreader:opsz,wght@6..72,500;6..72,600;6..72,700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../css/style.css">
  <link rel="stylesheet" href="../css/paper.css">
  <link rel="stylesheet" href="../css/blog.css">
  <link rel="stylesheet" href="../css/search.css">
  <script src="../js/prefs.js"></script>
  <script type="application/ld+json">{$ldJson}</script>
</head>
<body class="paper-page">
  <a class="skip-link" href="#conteudo-artigo">Ir para o conteúdo do artigo</a>
  {$header}
  <main id="conteudo-artigo">
    <div class="container post-hero">
      <nav class="breadcrumb" aria-label="Caminho de navegação">
        <a href="../index.html">Início</a> <span aria-hidden="true">·</span>
        <a href="../index.html#artigos">Artigos</a> <span aria-hidden="true">·</span>
        <span aria-current="page">{$ePostTitle}</span>
      </nav>
      <div class="badge-row post-badges">{$badges}</div>
      <h1 class="post-title">{$ePostTitle}</h1>
      <div class="post-meta">
        <span>Publicado em <time datetime="{$eDate}">{$dateFmt}</time>{$seedNote}</span>
        <span>Por Hail Games</span>
        <span>{$reading} min de leitura</span>
      </div>
      {$shareTop}
      {$actions}
      {$figure}
    </div>
    <div class="container post-layout">
      <article class="article-body" aria-label="Texto do artigo">
        <p class="lead-box">{$lead}</p>
        {$dlBox}
        {$bodyHtml}
        {$faqHtml}
        {$tags}
        <h2>Compartilhar</h2>
        {$shareFoot}
      </article>
      <aside class="post-aside" aria-label="Compartilhar e canal">
        <div class="aside-card">
          <h3>{$asideTitle}</h3>
          <p>{$asideText}</p>
          {$dlBtn}
          {$watchBtn}
          <a class="btn btn-red" href="https://youtube.com/@hail-games1" target="_blank" rel="noopener">Canal — @hail-games1</a>
          <a class="btn btn-telegram" href="https://t.me/hailGamesCanal" target="_blank" rel="noopener">Telegram</a>
          <a class="btn btn-whats" href="https://whatsapp.com/channel/0029Vb91CM20wajtfHygh30q" target="_blank" rel="noopener">Android Ports BR</a>
        </div>
      </aside>
    </div>
    <section class="container related-grid" aria-labelledby="titulo-relacionados">
      <div class="section-head">
        <span class="kicker">Continue lendo</span>
        <h2 id="titulo-relacionados">Artigos relacionados</h2>
      </div>
      <div class="grid grid-3">{$related}</div>
    </section>
  </main>
  {$footer}
  <nav class="bottom-nav" aria-label="Navegação inferior">
    <a class="bottom-nav-item" href="../index.html" aria-current="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/></svg>
      <span>Início</span>
    </a>
    <a class="bottom-nav-item" href="../configuracoes.html">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h2.8M11.2 6H20M4 12h8.8M17.2 12H20M4 18h.8M9.2 18H20"/><circle cx="9" cy="6" r="2.2"/><circle cx="15" cy="12" r="2.2"/><circle cx="7" cy="18" r="2.2"/></svg>
      <span>Configurações</span>
    </a>
  </nav>

  <script src="../js/helpers.js"></script>
  <script src="../js/posts-data.js" defer></script>
  <script src="../js/catalog-data.js" defer></script>
  <script src="../js/page.js" defer></script>
  <script src="../js/share.js" defer></script>
  <script src="../js/search.js" defer></script>
  <script src="../js/nye.js" defer></script>
  <script src="../js/analytics.js" defer></script>
</body>
</html>
HTML;
}
function hail_share_js(): string {
    return <<<'JS'
/* Hail Games — compartilhar (gerado pelo painel PHP): Web Share nativo
   quando disponível + copiar link em todas as linhas de compartilhamento.
   WhatsApp/Telegram já têm href real no HTML (funcionam sem JS). */
(function () {
  "use strict";
  var pageUrl = window.location.href.split("#")[0];
  var title = document.title.replace(/\s— Hail Games$/, "");
  document.querySelectorAll("[data-share-native]").forEach(function (btn) {
    if (!navigator.share) return;
    btn.hidden = false;
    btn.addEventListener("click", function () {
      navigator.share({ title: title, text: title, url: pageUrl }).catch(function () {});
    });
  });
  document.querySelectorAll("[data-copy-link]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var row = btn.closest(".share-row");
      var feedback = row ? row.querySelector("[data-share-feedback]") : null;
      function ok() { if (feedback) feedback.textContent = "Link copiado."; }
      function fail() {
        if (feedback) feedback.textContent = "Copie manualmente: " + pageUrl;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(pageUrl).then(ok, fail);
      } else { fail(); }
    });
  });
})();
JS;
}
/* JSON com indentação de 2 espaços (mesmo formato do JSON.stringify). */
function hail_json_pretty($data, int $depth = 0): string {
    $pad = str_repeat('  ', $depth);
    $padIn = str_repeat('  ', $depth + 1);
    if (is_array($data)) {
        if ($data === []) return '[]';
        $isList = array_keys($data) === range(0, count($data) - 1);
        $items = [];
        if ($isList) {
            foreach ($data as $v) $items[] = $padIn . hail_json_pretty($v, $depth + 1);
            return "[\n" . implode(",\n", $items) . "\n" . $pad . ']';
        }
        foreach ($data as $k => $v) {
            $items[] = $padIn . json_encode((string)$k, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                . ': ' . hail_json_pretty($v, $depth + 1);
        }
        return "{\n" . implode(",\n", $items) . "\n" . $pad . '}';
    }
    $enc = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return $enc === false ? 'null' : $enc;
}
function hail_published_sorted(array $doc): array {
    $indexed = [];
    foreach ($doc['posts'] as $i => $p) {
        if (($p['status'] ?? '') === 'published') $indexed[] = ['p' => $p, 'i' => $i];
    }
    usort($indexed, function ($a, $b) {
        if ($a['p']['date'] !== $b['p']['date']) {
            return $a['p']['date'] < $b['p']['date'] ? 1 : -1;
        }
        $ca = (string)($a['p']['createdAt'] ?? '');
        $cb = (string)($b['p']['createdAt'] ?? '');
        if ($ca !== $cb) return $ca < $cb ? 1 : -1;
        return $a['i'] <=> $b['i'];
    });
    return array_map(function ($x) {
        $p = $x['p'];
        $p['readingTime'] = hail_reading_time($p);
        return $p;
    }, $indexed);
}
/* Escrita pública segura: destino fixo dentro do htdocs, sem symlink. */
function hail_public_write(string $rel, string $content): void {
    if (!preg_match('#^(index\.html|configuracoes\.html|post\.html|posts/[a-z0-9-]+\.html|js/(posts-data|share)\.js)$#', $rel)) {
        throw new RuntimeException('destino público não permitido');
    }
    $htdocs = realpath(hail_htdocs_dir());
    if ($htdocs === false) throw new RuntimeException('htdocs não encontrado');
    $target = $htdocs . '/' . $rel;
    $dir = dirname($target);
    if (is_link($dir)) throw new RuntimeException('diretório público é symlink');
    if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) {
        throw new RuntimeException('falha ao criar diretório público');
    }
    $dirReal = realpath($dir);
    if ($dirReal === false || !str_starts_with($dirReal . '/', $htdocs . '/')) {
        throw new RuntimeException('destino fora do htdocs');
    }
    if (is_link($target)) throw new RuntimeException('arquivo público é symlink');
    hail_atomic_write($target, $content, 0644);
}
function hail_inject_top_pages(): void {
    /* Ativa o beacon (meta hail-api) e absolutiza canonical/og:url da home.
       Idempotente; só toca nos 3 HTML de topo conhecidos. */
    $base = hail_site_url();
    foreach (['index.html', 'configuracoes.html', 'post.html'] as $rel) {
        $file = hail_htdocs_dir() . '/' . $rel;
        if (!file_exists($file) || is_link($file)) continue;
        $html = @file_get_contents($file);
        if ($html === false) continue;
        $orig = $html;
        if (!str_contains($html, 'name="hail-api"')) {
            $html = str_replace('</head>',
                '  <meta name="hail-api" content="same-origin">' . "\n</head>", $html);
        }
        $abs = $rel === 'index.html' ? $base . '/' : $base . '/' . $rel;
        $html = preg_replace(
            '/(<link rel="canonical" href=")[^"]*(")/',
            '${1}' . $abs . '${2}', $html, 1);
        if (str_contains($html, 'property="og:url"')) {
            $html = preg_replace(
                '/(<meta property="og:url" content=")[^"]*(")/',
                '${1}' . $abs . '${2}', $html, 1);
        } else {
            $html = preg_replace(
                '/(<link rel="canonical"[^>]*>)/',
                '$1' . "\n  <meta property=\"og:url\" content=\"" . $abs . '">',
                $html, 1);
        }
        if ($html !== $orig) hail_public_write($rel, $html);
    }
}
/* Regenera todo o site estático a partir do doc. Retorna resumo. */
function hail_regenerate(array $doc): array {
    $published = hail_published_sorted($doc);
    $written = [];
    foreach ($published as $post) {
        if (!preg_match(HAIL_SLUG_RE, (string)$post['slug'])) {
            throw new RuntimeException('slug inválido na base');
        }
        hail_public_write('posts/' . $post['slug'] . '.html',
            hail_render_post_html($post, $published) . "\n");
        $written[$post['slug'] . '.html'] = true;
    }
    $removed = 0;
    $postsDir = hail_htdocs_dir() . '/posts';
    if (is_dir($postsDir) && !is_link($postsDir)) {
        foreach (scandir($postsDir) ?: [] as $name) {
            if (!preg_match('/^[a-z0-9-]+\.html$/', $name)) continue;
            if (!isset($written[$name])) {
                $f = $postsDir . '/' . $name;
                if (!is_link($f) && @unlink($f)) $removed++;
            }
        }
    }
    $js = "/* Hail Games — GERADO pelo painel admin PHP a partir da base privada de posts.\n"
        . "   Não edite à mão: altere pelo painel. Contém somente artigos publicados. */\n"
        . 'window.HAIL_POSTS = ' . hail_json_pretty($published) . ";\n";
    hail_public_write('js/posts-data.js', $js);
    hail_public_write('js/share.js', hail_share_js() . "\n");
    hail_inject_top_pages();
    return ['published' => count($published), 'removed' => $removed];
}
/* Commit transacional: grava base + regenera; se falhar, volta a base e
   regenera o estado anterior (mesma estratégia do painel Node). */
function hail_posts_hash(array $doc): string {
    return hash('sha256', json_encode($doc['posts']));
}
function hail_commit_posts(array $prevDoc, array $newDoc, bool $needBuild,
                           ?string $expectedHash = null): array {
    return hail_with_lock('posts', function () use ($prevDoc, $newDoc, $needBuild, $expectedHash) {
        /* Relê dentro do lock e compara com o hash da base no momento em
           que o formulário foi aberto (ou, sem ele, com a leitura do POST):
           mudança concorrente aborta em vez de ser sobrescrita. Hash do
           conteúdo, não timestamp (updatedAt tem resolução de 1s). */
        $current = hail_load_posts();
        $expected = $expectedHash ?? hail_posts_hash($prevDoc);
        if (!hash_equals($expected, hail_posts_hash($current))) {
            throw new RuntimeException('A base mudou em outra sessão. Recarregue e tente de novo.');
        }
        hail_save_posts($newDoc);
        if (!$needBuild) return ['build' => null];
        try {
            $r = hail_regenerate($newDoc);
        } catch (Throwable $e) {
            try {
                hail_save_posts($prevDoc);
                hail_regenerate($prevDoc);
            } catch (Throwable $e2) { /* mantém o erro original */ }
            throw new RuntimeException('Falha ao gerar o site. Nada foi publicado.');
        }
        return ['build' => $r];
    });
}
