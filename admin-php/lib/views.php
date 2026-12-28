<?php
/* Hail Games — telas do painel PHP (server-rendered, sem inline JS/CSS). */
if (!defined('HAIL_ADMIN')) {
    http_response_code(403);
    exit('403');
}

function hail_page(string $title, string $body, bool $authed = false, string $active = ''): void {
    hail_security_headers(true);
    header('Content-Type: text/html; charset=utf-8');
    $flash = hail_flash_take();
    $flashHtml = '';
    if ($flash) {
        $kind = ($flash['kind'] ?? 'ok') === 'erro' ? 'adm-alert-erro' : 'adm-alert-ok';
        $flashHtml = '<div class="adm-alert ' . $kind . '" role="status">'
            . hail_esc($flash['msg'] ?? '') . '</div>';
    }
    $nav = '';
    $bottom = '';
    if ($authed) {
        $item = function (string $key, string $href, string $label) use ($active) {
            $cur = $active === $key ? ' aria-current="page"' : '';
            return '<a href="' . $href . '"' . $cur . '>' . $label . '</a>';
        };
        $nav = '<nav class="adm-topnav" aria-label="Navegação do painel">'
            . $item('painel', './', 'Painel')
            . $item('postagens', '?page=postagens', 'Postagens')
            . $item('estatisticas', '?page=estatisticas', 'Estatísticas')
            . '<a href="../" target="_blank" rel="noopener">Ver site ↗</a></nav>';
        $bottom = '<nav class="adm-bottom" aria-label="Navegação do painel (celular)">'
            . $item('painel', './', 'Painel')
            . $item('postagens', '?page=postagens', 'Postagens')
            . $item('estatisticas', '?page=estatisticas', 'Estatísticas')
            . '<form method="post" action="?action=logout" class="adm-bottom-form">'
            . hail_csrf_field()
            . '<button class="adm-bottom-item" type="submit">Sair</button></form></nav>';
    }
    echo '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">'
        . '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">'
        . '<meta name="robots" content="noindex,nofollow">'
        . '<meta name="theme-color" content="#111111">'
        . '<title>' . hail_esc($title) . ' — Painel Hail Games</title>'
        . '<link rel="icon" href="../favicon.svg" type="image/svg+xml">'
        . '<link rel="stylesheet" href="assets/admin.css">'
        . '<script src="assets/admin.js" defer></script>'
        . '</head><body class="admin' . ($authed ? ' adm-app' : '') . '">'
        . '<a class="adm-skip" href="#admin-main">Ir para o conteúdo do painel</a>'
        . '<header class="adm-top"><div class="adm-wrap adm-top-inner">'
        . '<a class="adm-brand" href="./" aria-label="Hail Games — painel">'
        . '<span class="adm-brand-mark" aria-hidden="true">H</span>'
        . '<span class="adm-brand-name">Hail Games</span>'
        . '<span class="adm-brand-tag">Painel</span></a>'
        . $nav . '</div></header>'
        . '<main id="admin-main" class="adm-wrap adm-main">'
        . $flashHtml . $body . '</main>'
        . $bottom
        . '</body></html>';
}
function hail_error_list(array $errors): string {
    if (!$errors) return '';
    $items = implode('', array_map(
        fn($e) => '<li>' . hail_esc($e['message'] ?? '') . '</li>', $errors));
    return '<div class="adm-alert adm-alert-erro" role="alert"><strong>Confira:</strong><ul>'
        . $items . '</ul></div>';
}
function hail_view_setup(?string $error, bool $tokenExpired): void {
    $err = $error ? '<div class="adm-alert adm-alert-erro" role="alert">'
        . hail_esc($error) . '</div>' : '';
    $expired = $tokenExpired
        ? '<div class="adm-alert adm-alert-erro" role="alert">O token de instalação expirou. '
            . 'Gere um novo pacote de deploy (novo token) e reenvie o ZIP.</div>'
        : '';
    $mode = hail_esc(hail_private_mode());
    $body = <<<HTML
<section class="adm-auth"><div class="adm-card">
<p class="adm-kicker">Primeiro acesso</p>
<h1>Criar a senha do painel</h1>
<p class="adm-muted">Cole o <strong>token de instalação</strong> que você recebeu e crie a senha
do administrador (mínimo 12 caracteres). O token funciona uma única vez e morre após o setup.
Ninguém além de você deve conhecer a senha.</p>
{$expired}{$err}
<form method="post" action="?action=setup" autocomplete="off">
HTML
        . hail_csrf_field()
        . <<<HTML
<label class="adm-field"><span>Token de instalação</span>
<input class="adm-input" type="password" name="token" required maxlength="200"
 autocomplete="one-time-code" autocapitalize="none" spellcheck="false"></label>
<label class="adm-field"><span>Nova senha (mín. 12 caracteres)</span>
<input class="adm-input" type="password" name="password" required minlength="12" maxlength="200"
 autocomplete="new-password"></label>
<label class="adm-field"><span>Repita a senha</span>
<input class="adm-input" type="password" name="confirm" required minlength="12" maxlength="200"
 autocomplete="new-password"></label>
<button class="adm-btn adm-btn-primary adm-btn-block" type="submit">Criar senha e entrar</button>
</form>
<p class="adm-muted adm-small">Dados privados: {$mode}.</p>
</div></section>
HTML;
    hail_page('Primeiro acesso', $body);
}
function hail_view_login(?string $error): void {
    $err = $error ? '<div class="adm-alert adm-alert-erro" role="alert">'
        . hail_esc($error) . '</div>' : '';
    $body = <<<HTML
<section class="adm-auth"><div class="adm-card">
<p class="adm-kicker">Painel</p>
<h1>Entrar</h1>
<p class="adm-muted">Usuário único: <strong>admin</strong>. Informe a senha do painel.</p>
{$err}
<form method="post" action="?action=login" autocomplete="off">
HTML
        . hail_csrf_field()
        . <<<'HTML'
<label class="adm-field"><span>Senha</span>
<input class="adm-input" type="password" name="password" required maxlength="200"
 autocomplete="current-password" autofocus></label>
<button class="adm-btn adm-btn-primary adm-btn-block" type="submit">Entrar</button>
</form>
</div></section>
HTML;
    hail_page('Entrar', $body);
}
function hail_stats_summary(): array {
    $s = hail_read_data('stats.data.php', null);
    if (!is_array($s) || !isset($s['days']) || !is_array($s['days'])) {
        $s = ['total' => 0, 'days' => [], 'pathTitles' => []];
    }
    $sum = function (int $n) use ($s) {
        $total = 0;
        for ($i = 0; $i < $n; $i++) {
            $d = date('Y-m-d', strtotime("-{$i} days"));
            $total += (int)($s['days'][$d]['views'] ?? 0);
        }
        return $total;
    };
    $series = [];
    for ($i = 29; $i >= 0; $i--) {
        $d = date('Y-m-d', strtotime("-{$i} days"));
        $series[] = ['date' => $d, 'views' => (int)($s['days'][$d]['views'] ?? 0)];
    }
    $pathTotals = [];
    $refTotals = [];
    foreach ($s['days'] as $day) {
        foreach ((array)($day['paths'] ?? []) as $p => $n) {
            $pathTotals[$p] = ($pathTotals[$p] ?? 0) + (int)$n;
        }
        foreach ((array)($day['referrers'] ?? []) as $r => $n) {
            $refTotals[$r] = ($refTotals[$r] ?? 0) + (int)$n;
        }
    }
    arsort($pathTotals);
    arsort($refTotals);
    return [
        'today' => $sum(1), 'last7' => $sum(7), 'last30' => $sum(30),
        'total' => (int)($s['total'] ?? 0), 'series' => $series,
        'topPages' => array_slice($pathTotals, 0, 10, true),
        'topReferrers' => array_slice($refTotals, 0, 10, true),
        'pathTitles' => (array)($s['pathTitles'] ?? []),
    ];
}
function hail_view_dashboard(array $doc): void {
    $published = array_filter($doc['posts'], fn($p) => ($p['status'] ?? '') === 'published');
    $drafts = array_filter($doc['posts'], fn($p) => ($p['status'] ?? '') === 'draft');
    $stats = hail_stats_summary();
    $mode = hail_esc(hail_private_mode());
    $site = hail_esc(hail_site_url());
    $cards = '';
    foreach ([
        ['Visitas hoje', $stats['today']], ['Últimos 7 dias', $stats['last7']],
        ['Últimos 30 dias', $stats['last30']], ['Total', $stats['total']],
        ['Artigos publicados', count($published)], ['Rascunhos', count($drafts)],
    ] as [$label, $n]) {
        $cards .= '<div class="adm-stat"><span class="adm-stat-num">'
            . number_format($n, 0, ',', '.') . '</span><span class="adm-stat-label">'
            . hail_esc($label) . '</span></div>';
    }
    $last = hail_sort_recent(array_values($published));
    usort($last, function ($a, $b) {
        if ($a['date'] !== $b['date']) return $a['date'] < $b['date'] ? 1 : -1;
        return strcmp((string)($b['createdAt'] ?? ''), (string)($a['createdAt'] ?? ''));
    });
    $lastHtml = '';
    foreach (array_slice($last, 0, 5) as $p) {
        $lastHtml .= '<li><a href="?page=editar&id=' . rawurlencode($p['id']) . '">'
            . hail_esc($p['title']) . '</a> <span class="adm-muted">'
            . hail_esc(hail_date_fmt((string)$p['date'])) . '</span></li>';
    }
    if ($lastHtml === '') $lastHtml = '<li class="adm-muted">Nenhum artigo publicado ainda.</li>';
    $activity = '';
    foreach (hail_activity_recent(10) as $ev) {
        $activity .= '<li><span class="adm-muted">' . hail_esc($ev['at'] ?? '') . '</span> '
            . hail_esc($ev['event'] ?? '') . ' ' . hail_esc($ev['detail'] ?? '') . '</li>';
    }
    if ($activity === '') $activity = '<li class="adm-muted">Sem atividade registrada.</li>';
    $body = <<<HTML
<div class="adm-head"><div><p class="adm-kicker">Painel</p><h1>Visão geral</h1>
<p class="adm-muted">Site: <a href="{$site}/" target="_blank" rel="noopener">{$site}</a> ·
Dados privados: {$mode}.</p></div>
<a class="adm-btn adm-btn-primary" href="?page=novo">Nova postagem</a></div>
<section class="adm-grid" aria-label="Números">{$cards}</section>
<section class="adm-card"><h2>Últimos artigos</h2><ul class="adm-list">{$lastHtml}</ul>
<p><a href="?page=postagens">Ver todas as postagens</a></p></section>
<section class="adm-card"><h2>Atividade recente</h2><ul class="adm-list">{$activity}</ul></section>
<section class="adm-card"><h2>Segurança</h2>
<p class="adm-muted">Sessão com cookie HttpOnly/Secure/SameSite=Strict, CSRF em todo envio,
lockout progressivo no login e auditoria sem senhas nem IPs.</p>
<p><a class="adm-btn" href="?page=senha">Trocar a senha</a></p>
<form method="post" action="?action=logout">
HTML
        . hail_csrf_field()
        . <<<'HTML'
<button class="adm-btn adm-btn-danger" type="submit">Sair do painel</button></form>
</section>
HTML;
    hail_page('Visão geral', $body, true, 'painel');
}
function hail_status_pill(array $p): string {
    $pub = ($p['status'] ?? '') === 'published';
    $html = '<span class="adm-pill ' . ($pub ? 'adm-pill-ok' : 'adm-pill-draft') . '">'
        . ($pub ? 'Publicado' : 'Rascunho') . '</span>';
    if (!empty($p['featured'])) $html .= ' <span class="adm-pill adm-pill-featured">Destaque</span>';
    if (!empty($p['seed'])) $html .= ' <span class="adm-pill">Lançamento</span>';
    return $html;
}
function hail_view_posts(array $doc, string $status, string $q): void {
    $list = hail_sort_recent($doc['posts']);
    if (in_array($status, ['published', 'draft'], true)) {
        $list = array_filter($list, fn($p) => ($p['status'] ?? '') === $status);
    }
    if ($q !== '') {
        $needle = hail_lower($q);
        $list = array_filter($list, function ($p) use ($needle) {
            $hay = hail_lower($p['title'] . ' ' . $p['slug'] . ' '
                . implode(' ', (array)($p['tags'] ?? [])));
            return str_contains($hay, $needle);
        });
    }
    $rows = '';
    foreach ($list as $p) {
        $pub = ($p['status'] ?? '') === 'published';
        $toggleLabel = $pub ? 'Despublicar' : 'Publicar';
        $toggleStatus = $pub ? 'draft' : 'published';
        $rows .= '<article class="adm-row"><div class="adm-row-main">'
            . '<h3><a href="?page=editar&id=' . rawurlencode($p['id']) . '">'
            . hail_esc($p['title']) . '</a></h3>'
            . '<p class="adm-row-meta">' . hail_status_pill($p)
            . ' <span class="adm-muted">' . hail_esc($p['slug']) . ' · '
            . hail_esc(hail_date_fmt((string)$p['date'])) . ' · '
            . number_format(hail_word_count($p), 0, ',', '.') . ' palavras</span></p></div>'
            . '<div class="adm-row-actions">'
            . '<a class="adm-btn adm-btn-small" href="?page=editar&id='
            . rawurlencode($p['id']) . '">Editar</a>'
            . ($pub ? '<a class="adm-btn adm-btn-small" href="../posts/'
                . rawurlencode($p['slug']) . '.html" target="_blank" rel="noopener">Ver</a>' : '')
            . '<form method="post" action="?action=toggle" class="adm-inline-form">'
            . hail_csrf_field()
            . '<input type="hidden" name="id" value="' . hail_esc($p['id']) . '">'
            . '<input type="hidden" name="status" value="' . $toggleStatus . '">'
            . '<button class="adm-btn adm-btn-small" type="submit">' . $toggleLabel . '</button></form>'
            . '<a class="adm-btn adm-btn-small adm-btn-danger" href="?page=excluir&id='
            . rawurlencode($p['id']) . '">Excluir</a>'
            . '</div></article>';
    }
    if ($rows === '') $rows = '<p class="adm-muted">Nenhuma postagem encontrada.</p>';
    $sel = fn($v) => $status === $v ? ' selected' : '';
    $body = '<div class="adm-head"><div><p class="adm-kicker">Postagens</p><h1>Artigos</h1></div>'
        . '<a class="adm-btn adm-btn-primary" href="?page=novo">Nova postagem</a></div>'
        . '<form method="get" class="adm-filters" role="search">'
        . '<input type="hidden" name="page" value="postagens">'
        . '<label class="adm-field"><span>Buscar</span>'
        . '<input class="adm-input" type="search" name="q" value="' . hail_esc($q)
        . '" maxlength="100" placeholder="Título, slug ou tag"></label>'
        . '<label class="adm-field"><span>Status</span><select class="adm-input" name="status">'
        . '<option value="all"' . $sel('all') . '>Todos</option>'
        . '<option value="published"' . $sel('published') . '>Publicados</option>'
        . '<option value="draft"' . $sel('draft') . '>Rascunhos</option>'
        . '</select></label>'
        . '<button class="adm-btn" type="submit">Filtrar</button></form>'
        . '<section class="adm-card adm-rows">' . $rows . '</section>';
    hail_page('Postagens', $body, true, 'postagens');
}
function hail_view_editor(?array $post, array $values, array $errors): void {
    $isNew = $post === null;
    $v = function (string $k) use ($values) { return hail_esc($values[$k] ?? ''); };
    $status = $values['status'] ?? 'draft';
    $catOptions = '<option value="">— escolha —</option>';
    foreach (HAIL_CATEGORIES as $key => $label) {
        $catOptions .= '<option value="' . hail_esc($key) . '"'
            . (($values['category'] ?? '') === $key ? ' selected' : '')
            . '>' . hail_esc($label) . '</option>';
    }
    $action = $isNew ? '?action=criar' : '?action=salvar';
    $idField = $isNew ? '' : '<input type="hidden" name="id" value="'
        . hail_esc($post['id']) . '">';
    $bodyHash = !empty($values['_body_hash'])
        ? (string)$values['_body_hash']
        : hash('sha256', (string)($values['body'] ?? ''));
    $featuredNote = !empty($post['featured'])
        ? '<div class="adm-alert">Artigo em <strong>destaque</strong> na home: '
            . 'não pode ser despublicado nem excluído pelo painel (a home precisa de 3 destaques).</div>'
        : '';
    $words = $post ? number_format(hail_word_count($post), 0, ',', '.') : '0';
    $body = '<div class="adm-head"><div><p class="adm-kicker">'
        . ($isNew ? 'Nova postagem' : 'Editar postagem') . '</p><h1>'
        . ($isNew ? 'Novo artigo' : hail_esc($post['title'])) . '</h1>'
        . '<p class="adm-muted">' . $words . ' palavras · publicar exige '
        . (!empty($post['seed']) ? '800' : '300')
        . ' palavras. Texto em markdown-lite (## título, - lista, &gt; citação); '
        . 'HTML não é interpretado.</p></div>'
        . '<a class="adm-btn" href="?page=postagens">Voltar</a></div>'
        . hail_error_list($errors) . $featuredNote
        . '<form method="post" action="' . $action . '" class="adm-card adm-form">'
        . hail_csrf_field() . $idField
        . '<input type="hidden" name="body_hash" value="' . $bodyHash . '">'
        . '<input type="hidden" name="base_hash" value="'
        . hail_esc($values['_base_hash'] ?? '') . '">'
        . '<label class="adm-field"><span>Título *</span>'
        . '<input class="adm-input" name="title" required maxlength="140" value="' . $v('title') . '"></label>'
        . '<label class="adm-field"><span>Slug (endereço; vazio = gerar do título)</span>'
        . '<input class="adm-input" name="slug" maxlength="80" value="' . $v('slug')
        . '" pattern="[a-z0-9]+(-[a-z0-9]+)*" autocapitalize="none" spellcheck="false"></label>'
        . '<label class="adm-field"><span>Resumo * (até 320 caracteres; vira a prévia do compartilhamento)</span>'
        . '<textarea class="adm-input" name="summary" rows="3" maxlength="320" required>'
        . $v('summary') . '</textarea></label>'
        . '<label class="adm-field"><span>Lead (abertura em destaque; opcional)</span>'
        . '<textarea class="adm-input" name="lead" rows="3" maxlength="800">'
        . $v('lead') . '</textarea></label>'
        . '<div class="adm-form-grid">'
        . '<label class="adm-field"><span>Categoria *</span>'
        . '<select class="adm-input" name="category">' . $catOptions . '</select></label>'
        . '<label class="adm-field"><span>Status</span>'
        . '<select class="adm-input" name="status">'
        . '<option value="draft"' . ($status === 'draft' ? ' selected' : '') . '>Rascunho</option>'
        . '<option value="published"' . ($status === 'published' ? ' selected' : '') . '>Publicado</option>'
        . '</select></label></div>'
        . '<label class="adm-field"><span>Tags (separadas por vírgula, máx. 8)</span>'
        . '<input class="adm-input" name="tags" maxlength="260" value="' . $v('tags') . '"></label>'
        . '<label class="adm-field"><span>ID do vídeo do YouTube (11 caracteres; opcional)</span>'
        . '<input class="adm-input" name="videoId" maxlength="11" value="' . $v('videoId')
        . '" autocapitalize="none" spellcheck="false"></label>'
        . '<label class="adm-field"><span>Texto do artigo (markdown-lite)</span>'
        . '<textarea class="adm-input adm-textarea-lg" name="body" rows="22" maxlength="60000" data-wordcount>'
        . $v('body') . '</textarea></label>'
        . '<p class="adm-muted adm-small" data-wordcount-out></p>'
        . '<label class="adm-field"><span>FAQ — uma linha por par: pergunta | resposta (0 ou 3+)</span>'
        . '<textarea class="adm-input" name="faqText" rows="5" maxlength="14000">'
        . $v('faqText') . '</textarea></label>'
        . '<fieldset class="adm-fieldset"><legend>Download oficial (opcional)</legend>'
        . '<label class="adm-field"><span>Texto do botão</span>'
        . '<input class="adm-input" name="download_label" maxlength="80" value="' . $v('download_label') . '"></label>'
        . '<label class="adm-field"><span>Link oficial (https://)</span>'
        . '<input class="adm-input" name="download_url" maxlength="400" value="' . $v('download_url')
        . '" inputmode="url" autocapitalize="none" spellcheck="false"></label>'
        . '<label class="adm-field"><span>Rótulo do código-fonte</span>'
        . '<input class="adm-input" name="download_sourceLabel" maxlength="80" value="' . $v('download_sourceLabel') . '"></label>'
        . '<label class="adm-field"><span>Link do código-fonte (https://)</span>'
        . '<input class="adm-input" name="download_sourceUrl" maxlength="400" value="' . $v('download_sourceUrl')
        . '" inputmode="url" autocapitalize="none" spellcheck="false"></label>'
        . '<label class="adm-field"><span>Versão</span>'
        . '<input class="adm-input" name="download_version" maxlength="120" value="' . $v('download_version') . '"></label>'
        . '<label class="adm-field"><span>Observação</span>'
        . '<textarea class="adm-input" name="download_note" rows="3" maxlength="600">'
        . $v('download_note') . '</textarea></label></fieldset>'
        . '<div class="adm-actions">'
        . '<button class="adm-btn adm-btn-primary" type="submit">Salvar</button>'
        . '<a class="adm-btn" href="?page=postagens">Cancelar</a></div>'
        . '</form>';
    hail_page($isNew ? 'Nova postagem' : 'Editar postagem', $body, true, 'postagens');
}
function hail_view_delete(array $post): void {
    $body = '<section class="adm-auth"><div class="adm-card">'
        . '<p class="adm-kicker">Excluir</p><h1>Excluir este artigo?</h1>'
        . '<p><strong>' . hail_esc($post['title']) . '</strong> ('
        . hail_esc($post['slug']) . ')</p>'
        . '<p class="adm-muted">A página pública sai do ar e a base é regenerada. '
        . 'Há backup diário da base, mas a exclusão é a ação definitiva do painel.</p>'
        . '<form method="post" action="?action=excluir">'
        . hail_csrf_field()
        . '<input type="hidden" name="id" value="' . hail_esc($post['id']) . '">'
        . '<label class="adm-check"><input type="checkbox" name="confirm" value="1" required> '
        . 'Entendi, excluir de verdade</label>'
        . '<div class="adm-actions">'
        . '<button class="adm-btn adm-btn-danger-solid" type="submit">Excluir</button>'
        . '<a class="adm-btn" href="?page=postagens">Cancelar</a></div>'
        . '</form></div></section>';
    hail_page('Excluir postagem', $body, true, 'postagens');
}
function hail_view_stats(): void {
    $s = hail_stats_summary();
    $max = max(1, ...array_map(fn($d) => $d['views'], $s['series']));
    $bars = '';
    foreach ($s['series'] as $d) {
        $h = (int)round($d['views'] / $max * 100);
        $bars .= '<div class="adm-bar" title="' . hail_esc($d['date']) . ': '
            . $d['views'] . '"><span class="adm-bar-fill adm-h-' . $h . '"></span></div>';
    }
    $pages = '';
    foreach ($s['topPages'] as $path => $n) {
        $title = $s['pathTitles'][$path] ?? $path;
        $pages .= '<li>' . hail_esc($title) . ' <span class="adm-muted">'
            . hail_esc($path) . ' · ' . number_format($n, 0, ',', '.') . '</span></li>';
    }
    if ($pages === '') $pages = '<li class="adm-muted">Sem visitas registradas ainda.</li>';
    $refs = '';
    foreach ($s['topReferrers'] as $host => $n) {
        $refs .= '<li>' . hail_esc($host) . ' <span class="adm-muted">'
            . number_format($n, 0, ',', '.') . '</span></li>';
    }
    if ($refs === '') $refs = '<li class="adm-muted">Sem origens registradas ainda.</li>';
    $body = '<div class="adm-head"><div><p class="adm-kicker">Estatísticas</p>'
        . '<h1>Visitas sem cookies</h1>'
        . '<p class="adm-muted">Só dia, caminho e host de origem. Sem IP em claro, sem '
        . 'identificador de visitante, sem fingerprint (o limite anti-abuso guarda '
        . 'só contagens por minuto com hash do IP, apagadas no minuto seguinte).</p></div></div>'
        . '<section class="adm-grid">'
        . '<div class="adm-stat"><span class="adm-stat-num">' . number_format($s['today'], 0, ',', '.')
        . '</span><span class="adm-stat-label">Hoje</span></div>'
        . '<div class="adm-stat"><span class="adm-stat-num">' . number_format($s['last7'], 0, ',', '.')
        . '</span><span class="adm-stat-label">7 dias</span></div>'
        . '<div class="adm-stat"><span class="adm-stat-num">' . number_format($s['last30'], 0, ',', '.')
        . '</span><span class="adm-stat-label">30 dias</span></div>'
        . '<div class="adm-stat"><span class="adm-stat-num">' . number_format($s['total'], 0, ',', '.')
        . '</span><span class="adm-stat-label">Total</span></div></section>'
        . '<section class="adm-card"><h2>Últimos 30 dias</h2>'
        . '<div class="adm-bars" role="img" aria-label="Gráfico de visitas dos últimos 30 dias">'
        . $bars . '</div></section>'
        . '<section class="adm-card"><h2>Páginas mais visitadas</h2><ol class="adm-list">'
        . $pages . '</ol></section>'
        . '<section class="adm-card"><h2>Origens</h2><ol class="adm-list">'
        . $refs . '</ol></section>';
    hail_page('Estatísticas', $body, true, 'estatisticas');
}
function hail_view_password(?string $error): void {
    $err = $error ? '<div class="adm-alert adm-alert-erro" role="alert">'
        . hail_esc($error) . '</div>' : '';
    $body = '<section class="adm-auth"><div class="adm-card">'
        . '<p class="adm-kicker">Segurança</p><h1>Trocar a senha</h1>'
        . '<p class="adm-muted">Informe a senha atual e a nova (mínimo 12 caracteres). '
        . 'Todas as sessões são renovadas.</p>' . $err
        . '<form method="post" action="?action=senha" autocomplete="off">'
        . hail_csrf_field()
        . '<label class="adm-field"><span>Senha atual</span>'
        . '<input class="adm-input" type="password" name="current" required maxlength="200" '
        . 'autocomplete="current-password"></label>'
        . '<label class="adm-field"><span>Nova senha</span>'
        . '<input class="adm-input" type="password" name="password" required minlength="12" '
        . 'maxlength="200" autocomplete="new-password"></label>'
        . '<label class="adm-field"><span>Repita a nova senha</span>'
        . '<input class="adm-input" type="password" name="confirm" required minlength="12" '
        . 'maxlength="200" autocomplete="new-password"></label>'
        . '<button class="adm-btn adm-btn-primary adm-btn-block" type="submit">Trocar senha</button>'
        . '</form><p><a href="./">Voltar ao painel</a></p></div></section>';
    hail_page('Trocar a senha', $body, true, 'painel');
}
