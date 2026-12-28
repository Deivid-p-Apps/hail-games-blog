<?php
/* Hail Games — painel admin PHP (front controller único em /admin/).
   Setup com token de uso único, login com lockout, posts com regeneração
   estática, estatísticas sem cookies. Sem dependências, sem upload. */
define('HAIL_ADMIN', true);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/posts.php';
require __DIR__ . '/lib/generate.php';
require __DIR__ . '/lib/views.php';

hail_require_https();
hail_security_headers(true);
hail_session_start();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = is_string($_GET['action'] ?? null) ? $_GET['action'] : '';
$page = is_string($_GET['page'] ?? null) ? $_GET['page'] : '';
function hail_post_str(string $k): string {
    return is_string($_POST[$k] ?? null) ? $_POST[$k] : '';
}

function hail_editor_values(?array $post, ?array $fromPost = null, ?array $doc = null): array {
    $baseHash = $doc !== null ? hail_posts_hash($doc) : '';
    if ($fromPost !== null) return $fromPost;
    if ($post === null) {
        return ['_base_hash' => $baseHash,
            'title' => '', 'slug' => '', 'summary' => '', 'lead' => '',
            'category' => '', 'status' => 'draft', 'tags' => '', 'videoId' => '',
            'body' => '', 'faqText' => '', 'download_label' => '', 'download_url' => '',
            'download_sourceLabel' => '', 'download_sourceUrl' => '',
            'download_version' => '', 'download_note' => ''];
    }
    $d = (array)($post['download'] ?? []);
    return [
        '_base_hash' => $baseHash,
        'title' => $post['title'] ?? '', 'slug' => $post['slug'] ?? '',
        'summary' => $post['summary'] ?? '', 'lead' => $post['lead'] ?? '',
        'category' => $post['categories'][0] ?? '', 'status' => $post['status'] ?? 'draft',
        'tags' => implode(', ', (array)($post['tags'] ?? [])),
        'videoId' => $post['videoId'] ?? '',
        'body' => hail_blocks_to_markdown((array)($post['body'] ?? [])),
        'faqText' => hail_faq_to_text((array)($post['faq'] ?? [])),
        'download_label' => $d['label'] ?? '', 'download_url' => $d['url'] ?? '',
        'download_sourceLabel' => $d['sourceLabel'] ?? '',
        'download_sourceUrl' => $d['sourceUrl'] ?? '',
        'download_version' => $d['version'] ?? '', 'download_note' => $d['note'] ?? '',
    ];
}
function hail_input_from_post(): array {
    $get = fn(string $k) => is_string($_POST[$k] ?? null) ? $_POST[$k] : '';
    $body = $get('body');
    $unchanged = hash_equals(
        (string)($_POST['body_hash'] ?? ''),
        hash('sha256', $body));
    return [
        'title' => $get('title'), 'slug' => $get('slug'),
        'summary' => $get('summary'), 'lead' => $get('lead'),
        'category' => $get('category'), 'status' => $get('status'),
        'tags' => $get('tags'), 'videoId' => $get('videoId'),
        'body' => $body, 'bodyUnchanged' => $unchanged,
        'faqText' => $get('faqText'),
        'download' => [
            'label' => $get('download_label'), 'url' => $get('download_url'),
            'sourceLabel' => $get('download_sourceLabel'),
            'sourceUrl' => $get('download_sourceUrl'),
            'version' => $get('download_version'), 'note' => $get('download_note'),
        ],
    ];
}
function hail_find_post(array $doc, string $id): ?int {
    if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id)) return null;
    foreach ($doc['posts'] as $i => $p) {
        if (($p['id'] ?? '') === $id) return $i;
    }
    return null;
}

try {
    /* ------------------------------------------------------------ setup */
    if (!hail_has_admin()) {
        $cfg = hail_config();
        $tokenConfigured = !empty($cfg['setup_token_hash']);
        $tokenExpired = $tokenConfigured && (int)$cfg['setup_expires'] < time();
        if ($method === 'POST' && $action === 'setup') {
            hail_check_post();
            $token = trim(hail_post_str('token'));
            $password = hail_post_str('password');
            $confirm = hail_post_str('confirm');
            $tokenOk = $tokenConfigured && !$tokenExpired && $token !== ''
                && hash_equals((string)$cfg['setup_token_hash'], hash('sha256', $token));
            /* Token tem 256 bits e conferir o hash é barato: quem tem o
               token certo nunca fica preso no lockout (anti-DoS do dono);
               tentativas com token errado passam pelo rate limit. */
            if (!$tokenOk) {
                $wait = hail_rate_attempt('setup');
                if ($wait > 0) {
                    header('Retry-After: ' . $wait);
                    hail_view_setup('Muitas tentativas. Aguarde alguns minutos e tente de novo.',
                        $tokenExpired);
                    exit;
                }
                hail_audit('setup.fail');
                hail_view_setup('Token inválido ou expirado.', $tokenExpired);
                exit;
            }
            $policy = hail_password_policy_error($password, $confirm);
            if ($policy !== null) {
                hail_rate_clear_ip('setup');
                hail_view_setup($policy, false);
                exit;
            }
            /* Criação atômica sob lock (auth + morte do token juntos):
               setup repetido é impossível. */
            $created = hail_with_lock('auth', function () use ($password, $cfg) {
                if (hail_has_admin()) return null;
                $auth = [
                    'version' => 1,
                    'id' => 'u_' . bin2hex(random_bytes(8)),
                    'username' => 'admin',
                    'password_hash' => hail_password_hash($password),
                    'createdAt' => hail_now_iso(),
                ];
                hail_write_data('auth.data.php', $auth);
                $cfg['setup_token_hash'] = null;
                $cfg['setup_expires'] = 0;
                hail_write_config($cfg);
                return $auth;
            });
            if ($created === null) hail_redirect('./');
            hail_rate_success('setup');
            hail_audit('setup.ok');
            /* Primeira regeneração: absolutiza OG/canonical e ativa o beacon. */
            try {
                $doc = hail_load_posts();
                hail_with_lock('posts', fn() => hail_regenerate($doc));
            } catch (Throwable $e) {
                hail_audit('setup.regen.fail');
            }
            hail_session_rotate(false);
            $_SESSION['auth_id'] = $created['id'];
            hail_flash('Painel criado. Bem-vindo, admin.');
            hail_redirect('./');
        }
        if ($method !== 'GET' && $method !== 'HEAD') hail_fail(405, 'Método não permitido.');
        if (!$tokenConfigured) {
            hail_fail(503, 'Instalação incompleta: nenhum token de setup configurado. '
                . 'Gere um novo pacote de deploy e reenvie o ZIP.');
        }
        hail_view_setup(null, $tokenExpired);
        exit;
    }

    /* ------------------------------------------------------------ login */
    if (!hail_is_authed()) {
        if ($method === 'POST' && $action === 'login') {
            hail_check_post();
            $wait = hail_rate_attempt('login');
            if ($wait > 0) {
                header('Retry-After: ' . $wait);
                hail_view_login('Muitas tentativas de login. Aguarde e tente de novo.');
                exit;
            }
            $password = hail_post_str('password');
            $auth = hail_auth();
            $ok = $password !== '' && hail_len($password) <= 200
                && hail_verify_password($password, $auth);
            if (!$ok) {
                hail_audit('login.fail');
                /* Erro genérico: não vaza se a senha existe nem o motivo. */
                hail_view_login('Credenciais inválidas.');
                exit;
            }
            hail_rate_success('login');
            if (password_needs_rehash($auth['password_hash'],
                    defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT)) {
                $auth['password_hash'] = hail_password_hash($password);
                hail_write_data('auth.data.php', $auth);
            }
            hail_session_rotate(false);
            $_SESSION['auth_id'] = $auth['id'];
            hail_audit('login.ok');
            hail_redirect('./');
        }
        if ($method !== 'GET' && $method !== 'HEAD') hail_fail(405, 'Método não permitido.');
        hail_view_login(null);
        exit;
    }

    /* ------------------------------------------------------- autenticado */
    if ($method === 'POST') {
        hail_check_post();
        switch ($action) {
            case 'logout':
                hail_audit('logout');
                hail_session_destroy();
                hail_redirect('./');
                break;

            case 'senha': {
                if (hail_rate_attempt('password') > 0) {
                    hail_view_password('Muitas tentativas. Aguarde e tente de novo.');
                    exit;
                }
                $auth = hail_auth();
                $current = hail_post_str('current');
                if (!hail_verify_password($current, $auth)) {
                    hail_audit('password.fail');
                    hail_view_password('Senha atual incorreta.');
                    exit;
                }
                $policy = hail_password_policy_error(
                    hail_post_str('password'), hail_post_str('confirm'));
                if ($policy !== null) {
                    hail_rate_clear_ip('password');
                    hail_view_password($policy);
                    exit;
                }
                hail_rate_success('password');
                $auth['password_hash'] = hail_password_hash(hail_post_str('password'));
                $auth['id'] = 'u_' . bin2hex(random_bytes(8));
                hail_write_data('auth.data.php', $auth);
                hail_session_rotate(false);
                $_SESSION['auth_id'] = $auth['id'];
                hail_audit('password.change');
                hail_flash('Senha trocada. Outras sessões foram invalidadas.');
                hail_redirect('./');
                break;
            }

            case 'criar':
            case 'salvar': {
                $doc = hail_load_posts();
                $existing = null;
                $idx = null;
                if ($action === 'salvar') {
                    $idx = hail_find_post($doc, hail_post_str('id'));
                    if ($idx === null) hail_fail(404, 'Postagem não encontrada.');
                    $existing = $doc['posts'][$idx];
                    if (!empty($existing['featured'])
                        && ($_POST['status'] ?? '') === 'draft') {
                        hail_flash('Artigos em destaque não podem ser despublicados '
                            . '(a home precisa de 3 destaques).', 'erro');
                        hail_redirect('?page=postagens');
                    }
                }
                $input = hail_input_from_post();
                [$errors, $post] = hail_prepare_post($input, $existing);
                if (!$errors && hail_slug_exists($doc, $post['slug'], $post['id'])) {
                    $errors[] = ['field' => 'slug',
                        'message' => 'Já existe uma postagem com o slug "'
                            . $post['slug'] . '". Escolha outro slug.'];
                }
                if ($errors) {
                    $values = hail_editor_values($existing, [
                        '_body_hash' => hail_post_str('body_hash'),
                        '_base_hash' => hail_post_str('base_hash'),
                        'title' => $input['title'], 'slug' => $input['slug'],
                        'summary' => $input['summary'], 'lead' => $input['lead'],
                        'category' => $input['category'], 'status' => $input['status'],
                        'tags' => $input['tags'], 'videoId' => $input['videoId'],
                        'body' => $input['body'], 'faqText' => $input['faqText'],
                        'download_label' => $input['download']['label'],
                        'download_url' => $input['download']['url'],
                        'download_sourceLabel' => $input['download']['sourceLabel'],
                        'download_sourceUrl' => $input['download']['sourceUrl'],
                        'download_version' => $input['download']['version'],
                        'download_note' => $input['download']['note'],
                    ]);
                    hail_view_editor($existing, $values, $errors);
                    exit;
                }
                $prevDoc = $doc;
                $baseHash = hail_post_str('base_hash');
                $expected = preg_match('/^[a-f0-9]{64}$/', $baseHash) ? $baseHash : null;
                $wasPublic = ($existing['status'] ?? '') === 'published';
                $isPublic = $post['status'] === 'published';
                if ($idx === null) $doc['posts'][] = $post;
                else $doc['posts'][$idx] = $post;
                hail_commit_posts($prevDoc, $doc, $wasPublic || $isPublic, $expected);
                $event = $isPublic && !$wasPublic ? 'post.publish'
                    : (!$isPublic && $wasPublic ? 'post.unpublish'
                    : ($idx === null ? 'post.draft' : 'post.update'));
                hail_audit($event, '"' . $post['title'] . '" (' . $post['slug'] . ')');
                hail_flash($isPublic
                    ? 'Artigo publicado e site regenerado.'
                    : 'Rascunho salvo.');
                hail_redirect('?page=postagens');
                break;
            }

            case 'toggle': {
                $doc = hail_load_posts();
                $idx = hail_find_post($doc, hail_post_str('id'));
                if ($idx === null) hail_fail(404, 'Postagem não encontrada.');
                $existing = $doc['posts'][$idx];
                $wanted = (string)($_POST['status'] ?? '');
                if (!in_array($wanted, ['draft', 'published'], true)) {
                    hail_fail(400, 'Status inválido.');
                }
                if (!empty($existing['featured']) && $wanted === 'draft') {
                    hail_flash('Artigos em destaque não podem ser despublicados.', 'erro');
                    hail_redirect('?page=postagens');
                }
                $input = [
                    'title' => $existing['title'], 'slug' => $existing['slug'],
                    'summary' => $existing['summary'], 'lead' => $existing['lead'] ?? '',
                    'category' => $existing['categories'][0] ?? '',
                    'status' => $wanted, 'tags' => (array)($existing['tags'] ?? []),
                    'videoId' => $existing['videoId'] ?? '',
                    'body' => '', 'bodyUnchanged' => true,
                    'download' => $existing['download'] ?? null,
                ];
                /* FAQ preservado (sem faqText no input). */
                [$errors, $post] = hail_prepare_post($input, $existing);
                if ($errors) {
                    hail_flash($errors[0]['message'], 'erro');
                    hail_redirect('?page=editar&id=' . rawurlencode($existing['id']));
                }
                $prevDoc = $doc;
                $doc['posts'][$idx] = $post;
                hail_commit_posts($prevDoc, $doc, true);
                hail_audit($wanted === 'published' ? 'post.publish' : 'post.unpublish',
                    '"' . $post['title'] . '" (' . $post['slug'] . ')');
                hail_flash($wanted === 'published'
                    ? 'Artigo publicado e site regenerado.'
                    : 'Artigo despublicado e site regenerado.');
                hail_redirect('?page=postagens');
                break;
            }

            case 'excluir': {
                if (($_POST['confirm'] ?? '') !== '1') {
                    hail_fail(400, 'Confirmação necessária.');
                }
                $doc = hail_load_posts();
                $idx = hail_find_post($doc, hail_post_str('id'));
                if ($idx === null) hail_fail(404, 'Postagem não encontrada.');
                $existing = $doc['posts'][$idx];
                if (!empty($existing['featured'])) {
                    hail_flash('Artigos em destaque não podem ser excluídos pelo painel.', 'erro');
                    hail_redirect('?page=postagens');
                }
                $prevDoc = $doc;
                array_splice($doc['posts'], $idx, 1);
                hail_commit_posts($prevDoc, $doc,
                    ($existing['status'] ?? '') === 'published');
                hail_audit('post.delete',
                    '"' . $existing['title'] . '" (' . $existing['slug'] . ')');
                hail_flash('Artigo excluído e site regenerado.');
                hail_redirect('?page=postagens');
                break;
            }

            default:
                hail_fail(404, 'Ação não encontrada.');
        }
        exit;
    }

    if ($method !== 'GET' && $method !== 'HEAD') hail_fail(405, 'Método não permitido.');
    switch ($page) {
        case '':
        case 'painel':
            hail_view_dashboard(hail_load_posts());
            break;
        case 'postagens':
            hail_view_posts(hail_load_posts(),
                is_string($_GET['status'] ?? null) ? $_GET['status'] : 'all',
                hail_truncate(hail_clean_line(is_string($_GET['q'] ?? null) ? $_GET['q'] : ''), 100));
            break;
        case 'novo': {
            $doc = hail_load_posts();
            hail_view_editor(null, hail_editor_values(null, null, $doc), []);
            break;
        }
        case 'editar': {
            $doc = hail_load_posts();
            $idx = hail_find_post($doc, is_string($_GET['id'] ?? null) ? $_GET['id'] : '');
            if ($idx === null) hail_fail(404, 'Postagem não encontrada.');
            $post = $doc['posts'][$idx];
            hail_view_editor($post, hail_editor_values($post, null, $doc), []);
            break;
        }
        case 'excluir': {
            $doc = hail_load_posts();
            $idx = hail_find_post($doc, is_string($_GET['id'] ?? null) ? $_GET['id'] : '');
            if ($idx === null) hail_fail(404, 'Postagem não encontrada.');
            hail_view_delete($doc['posts'][$idx]);
            break;
        }
        case 'estatisticas':
            hail_view_stats();
            break;
        case 'senha':
            hail_view_password(null);
            break;
        default:
            hail_fail(404, 'Página não encontrada no painel.');
    }
} catch (Throwable $e) {
    error_log('[hail-admin] ' . $e->getMessage());
    if (str_starts_with($e->getMessage(), 'A base mudou')) {
        hail_fail(409, $e->getMessage());
    }
    hail_fail(500, 'Erro interno do painel. Confira o estado antes de repetir a ação.');
}
