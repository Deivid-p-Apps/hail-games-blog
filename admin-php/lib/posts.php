<?php
/* Hail Games — posts: categorias, markdown-lite, validação (paridade Node). */
if (!defined('HAIL_ADMIN')) {
    http_response_code(403);
    exit('403');
}

const HAIL_CATEGORIES = [
    'port-nativo' => 'Port Nativo',
    'machlator' => 'Machlator LD',
    'lemon-native' => 'Lemon Native',
    'bachata' => 'Bachata S4',
    'hakux' => 'hakuX',
    'navegador' => 'Pelo navegador',
    'nao-informado' => 'Método não informado',
    'classicos' => 'Clássicos testados',
    'guias' => 'Guias',
    'noticias' => 'Notícias',
];
const HAIL_SLUG_RE = '/^[a-z0-9]+(?:-[a-z0-9]+)*$/';
const HAIL_VIDEO_RE = '/^[A-Za-z0-9_-]{11}$/';

function hail_load_posts(): array {
    $doc = hail_read_data('posts.data.php', null);
    if (!is_array($doc) || !isset($doc['posts']) || !is_array($doc['posts'])) {
        throw new RuntimeException('base de posts inválida');
    }
    return $doc;
}
function hail_save_posts(array $doc): void {
    $doc['updatedAt'] = hail_now_iso();
    hail_write_data('posts.data.php', $doc);
}
function hail_collect_texts(array $post): string {
    $parts = [];
    if (!empty($post['lead'])) $parts[] = $post['lead'];
    foreach ((array)($post['body'] ?? []) as $b) {
        if (!is_array($b)) continue;
        foreach (['text', 'title', 'cite', 'caption'] as $k) {
            if (!empty($b[$k])) $parts[] = $b[$k];
        }
        foreach ((array)($b['items'] ?? []) as $it) {
            if (is_string($it)) $parts[] = $it;
            elseif (is_array($it)) {
                foreach (['q', 'a', 'label', 'desc'] as $k) {
                    if (!empty($it[$k])) $parts[] = $it[$k];
                }
            }
        }
        foreach (['head', 'pros', 'cons'] as $k) {
            foreach ((array)($b[$k] ?? []) as $v) $parts[] = (string)$v;
        }
        foreach ((array)($b['rows'] ?? []) as $row) {
            foreach ((array)$row as $c) $parts[] = (string)$c;
        }
    }
    foreach ((array)($post['faq'] ?? []) as $it) {
        if (!empty($it['q'])) $parts[] = $it['q'];
        if (!empty($it['a'])) $parts[] = $it['a'];
    }
    return implode(' ', $parts);
}
function hail_word_count(array $post): int {
    $t = trim(hail_collect_texts($post));
    if ($t === '') return 0;
    return count(preg_split('/\s+/u', $t, -1, PREG_SPLIT_NO_EMPTY));
}
function hail_reading_time(array $post): int {
    return max(1, (int)ceil(hail_word_count($post) / 200));
}
function hail_valid_iso_date(string $s): bool {
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $s)) return false;
    [$y, $m, $d] = array_map('intval', explode('-', $s));
    return checkdate($m, $d, $y);
}
function hail_slugify(string $text): string {
    $map = ['á'=>'a','à'=>'a','â'=>'a','ã'=>'a','ä'=>'a','é'=>'e','è'=>'e','ê'=>'e','ë'=>'e',
        'í'=>'i','ì'=>'i','î'=>'i','ï'=>'i','ó'=>'o','ò'=>'o','ô'=>'o','õ'=>'o','ö'=>'o',
        'ú'=>'u','ù'=>'u','û'=>'u','ü'=>'u','ç'=>'c','ñ'=>'n','ý'=>'y','ÿ'=>'y'];
    $s = strtr(hail_lower($text), $map);
    $s = preg_replace('/[^a-z0-9]+/', '-', $s);
    $s = trim(preg_replace('/-+/', '-', $s), '-');
    $s = rtrim(substr($s, 0, 60), '-');
    return $s !== '' ? $s : 'postagem';
}
function hail_is_https_url(string $u): bool {
    if (hail_len($u) > 400) return false;
    $p = parse_url($u);
    return $p !== false && ($p['scheme'] ?? '') === 'https' && !empty($p['host'])
        && empty($p['user']) && empty($p['pass'])
        && preg_match('/^[a-z0-9.-]+$/i', $p['host']) === 1;
}

/* ---------------------------------------------------------- markdown-lite
   Mesma gramática do Node: ## h2, ### h3, - lista, 1. lista, > citação,
   parágrafo. HTML do usuário NUNCA é interpretado: tudo vira texto escapado
   na renderização. */
function hail_parse_markdown(string $md): array {
    $lines = explode("\n", str_replace(["\r\n", "\r"], "\n", $md));
    $blocks = [];
    $para = [];
    $list = null;
    $quote = null;
    $flushPara = function () use (&$blocks, &$para) {
        if ($para) {
            $text = trim(preg_replace('/\s+/u', ' ', implode(' ', $para)));
            if ($text !== '') $blocks[] = ['t' => 'p', 'text' => $text];
            $para = [];
        }
    };
    $flushList = function () use (&$blocks, &$list) {
        if ($list && !empty($list['items'])) $blocks[] = $list;
        $list = null;
    };
    $flushQuote = function () use (&$blocks, &$quote) {
        if ($quote) {
            $text = trim(preg_replace('/\s+/u', ' ', implode(' ', $quote)));
            if ($text !== '') $blocks[] = ['t' => 'quote', 'text' => $text];
            $quote = null;
        }
    };
    $flushAll = function () use ($flushPara, $flushList, $flushQuote) {
        $flushPara(); $flushList(); $flushQuote();
    };
    foreach ($lines as $raw) {
        $trimmed = trim(rtrim($raw));
        if ($trimmed === '') { $flushAll(); continue; }
        if (preg_match('/^###\s+(.+)$/u', $trimmed, $m)) {
            $flushAll();
            $blocks[] = ['t' => 'h3', 'text' => trim($m[1])];
        } elseif (preg_match('/^##\s+(.+)$/u', $trimmed, $m)) {
            $flushAll();
            $blocks[] = ['t' => 'h2', 'text' => trim($m[1])];
        } elseif (preg_match('/^[-*]\s+(.+)$/u', $trimmed, $m)) {
            $flushPara(); $flushQuote();
            if (!$list || $list['t'] !== 'ul') { $flushList(); $list = ['t' => 'ul', 'items' => []]; }
            $list['items'][] = trim($m[1]);
        } elseif (preg_match('/^\d+[.)]\s+(.+)$/u', $trimmed, $m)) {
            $flushPara(); $flushQuote();
            if (!$list || $list['t'] !== 'ol') { $flushList(); $list = ['t' => 'ol', 'items' => []]; }
            $list['items'][] = trim($m[1]);
        } elseif (preg_match('/^>\s?(.*)$/u', $trimmed, $m)) {
            $flushPara(); $flushList();
            if ($quote === null) $quote = [];
            if (trim($m[1]) !== '') $quote[] = trim($m[1]);
        } else {
            $flushList(); $flushQuote();
            $para[] = $trimmed;
        }
    }
    $flushAll();
    return array_values(array_filter($blocks, fn($b) => !($b['t'] === 'p' && $b['text'] === '')));
}
function hail_blocks_to_markdown(array $blocks): string {
    $out = [];
    foreach ($blocks as $b) {
        if (!is_array($b)) continue;
        switch ($b['t'] ?? '') {
            case 'h2': $out[] = '## ' . ($b['text'] ?? ''); break;
            case 'h3': $out[] = '### ' . ($b['text'] ?? ''); break;
            case 'p': $out[] = (string)($b['text'] ?? ''); break;
            case 'ul':
                $out[] = implode("\n", array_map(fn($i) => '- ' . $i, (array)($b['items'] ?? [])));
                break;
            case 'ol':
                $items = [];
                foreach ((array)($b['items'] ?? []) as $n => $i) $items[] = ($n + 1) . '. ' . $i;
                $out[] = implode("\n", $items);
                break;
            case 'quote':
                $out[] = '> ' . ($b['text'] ?? '')
                    . (!empty($b['cite']) ? "\n>\n> — " . $b['cite'] : '');
                break;
            case 'note':
                $out[] = '> ' . (!empty($b['title']) ? '**' . $b['title'] . '**: ' : '')
                    . ($b['text'] ?? '');
                break;
            case 'table':
                $rows = [];
                if (!empty($b['caption'])) $rows[] = $b['caption'];
                if (!empty($b['head'])) $rows[] = implode(' | ', (array)$b['head']);
                foreach ((array)($b['rows'] ?? []) as $r) $rows[] = implode(' | ', (array)$r);
                $out[] = implode("\n", $rows);
                break;
            case 'proscons':
                $lines = [];
                if (!empty($b['pros'])) {
                    $lines[] = '## Pontos fortes';
                    foreach ((array)$b['pros'] as $i) $lines[] = '- ' . $i;
                }
                if (!empty($b['cons'])) {
                    $lines[] = '## Pontos de atenção';
                    foreach ((array)$b['cons'] as $i) $lines[] = '- ' . $i;
                }
                $out[] = implode("\n", $lines);
                break;
            case 'links':
                $lines = [];
                foreach ((array)($b['items'] ?? []) as $it) {
                    $lines[] = ($it['label'] ?? '')
                        . (!empty($it['desc']) ? ' — ' . $it['desc'] : '')
                        . (!empty($it['url']) ? ' (' . $it['url'] . ')' : '');
                }
                $out[] = implode("\n", $lines);
                break;
            case 'faq':
                break;
            default:
                if (!empty($b['text'])) $out[] = (string)$b['text'];
        }
    }
    return implode("\n\n", array_filter($out, fn($s) => $s !== ''));
}
function hail_parse_faq_text(string $text): array {
    $items = [];
    $errors = [];
    foreach (explode("\n", str_replace(["\r\n", "\r"], "\n", $text)) as $idx => $raw) {
        $line = trim($raw);
        if ($line === '') continue;
        $pos = strpos($line, '|');
        if ($pos === false) {
            $errors[] = 'FAQ, linha ' . ($idx + 1) . ': separe pergunta e resposta com " | ".';
            continue;
        }
        $q = trim(substr($line, 0, $pos));
        $a = trim(substr($line, $pos + 1));
        if ($q === '' || $a === '') {
            $errors[] = 'FAQ, linha ' . ($idx + 1) . ': pergunta e resposta não podem ficar vazias.';
            continue;
        }
        $items[] = ['q' => $q, 'a' => $a];
    }
    return ['items' => $items, 'errors' => $errors];
}
function hail_faq_to_text(array $faq): string {
    return implode("\n", array_map(fn($it) => ($it['q'] ?? '') . ' | ' . ($it['a'] ?? ''), $faq));
}

/* ------------------------------------------------------------- validação
   Porta fiel de preparePost() do Node. Retorna [errors[], post]. */
function hail_prepare_post(array $input, ?array $existing): array {
    $errors = [];
    $err = function (string $field, string $msg) use (&$errors) {
        $errors[] = ['field' => $field, 'message' => $msg];
    };
    $status = $input['status'] ?? ($existing['status'] ?? 'draft');
    if (!in_array($status, ['draft', 'published'], true)) $err('status', 'Status inválido.');
    $publishing = $status === 'published';
    $isSeed = !empty($existing['seed']);
    $featured = !empty($existing['featured']);

    $title = hail_clean_line($input['title'] ?? '');
    if ($title === '') $err('title', 'Informe o título da postagem.');
    elseif (hail_len($title) > 140) $err('title', 'O título pode ter no máximo 140 caracteres.');
    elseif ($publishing && hail_len($title) < 3) $err('title', 'O título precisa ter pelo menos 3 caracteres.');

    $slugIn = trim((string)($input['slug'] ?? ''));
    if ($slugIn !== '') $slug = strtolower($slugIn);
    elseif ($existing) $slug = (string)$existing['slug'];
    else $slug = hail_slugify($title);
    if (hail_len($slug) > 80) $err('slug', 'O slug pode ter no máximo 80 caracteres.');
    elseif (!preg_match(HAIL_SLUG_RE, $slug)) {
        $err('slug', 'Slug inválido: use apenas letras minúsculas, números e hífens, sem acentos nem barras (ex.: meu-artigo-2026).');
    }

    $summary = hail_clean_text($input['summary'] ?? '');
    if (hail_len($summary) > 320) $err('summary', 'O resumo pode ter no máximo 320 caracteres.');
    elseif ($publishing && (hail_len($summary) < 80 || hail_len($summary) > 180)) {
        $err('summary', 'Para publicar, o resumo precisa ter entre 80 e 180 caracteres (atual: ' . hail_len($summary) . ').');
    }

    $lead = hail_clean_text($input['lead'] ?? '');
    if (hail_len($lead) > 800) $err('lead', 'A linha de abertura (lead) pode ter no máximo 800 caracteres.');

    $category = trim((string)($input['category'] ?? ''));
    if ($category !== '' && !isset(HAIL_CATEGORIES[$category])) {
        $err('category', 'Categoria inválida: escolha uma das opções da lista.');
    } elseif ($publishing && $category === '') {
        $err('category', 'Escolha uma categoria para publicar.');
    }

    $tags = [];
    $rawTags = is_array($input['tags'] ?? null) ? $input['tags']
        : explode(',', (string)($input['tags'] ?? ''));
    foreach ($rawTags as $raw) {
        $t = hail_clean_line($raw);
        if ($t === '') continue;
        if (hail_len($t) > 30) { $err('tags', 'Tag muito longa: use no máximo 30 caracteres por tag.'); break; }
        $dup = false;
        foreach ($tags as $x) if (hail_lower($x) === hail_lower($t)) $dup = true;
        if (!$dup) $tags[] = $t;
    }
    if (count($tags) > 8) $err('tags', 'Use no máximo 8 tags.');

    $videoId = trim((string)($input['videoId'] ?? ''));
    if ($videoId !== '' && !preg_match(HAIL_VIDEO_RE, $videoId)) {
        $err('videoId', 'ID do vídeo do YouTube inválido: precisa ter exatamente 11 letras, números, "-" ou "_".');
    }

    $download = null;
    $dIn = $input['download'] ?? null;
    if (is_array($dIn)) {
        $d = [
            'label' => hail_clean_line($dIn['label'] ?? ''),
            'url' => hail_clean_line($dIn['url'] ?? ''),
            'sourceLabel' => hail_clean_line($dIn['sourceLabel'] ?? ''),
            'sourceUrl' => hail_clean_line($dIn['sourceUrl'] ?? ''),
            'version' => hail_clean_line($dIn['version'] ?? ''),
            'note' => hail_clean_text($dIn['note'] ?? ''),
        ];
        if (implode('', $d) !== '') {
            if ($d['label'] === '') $err('download.label', 'Dê um nome ao botão de download (ex.: Baixar o port).');
            elseif (hail_len($d['label']) > 80) $err('download.label', 'O texto do botão pode ter no máximo 80 caracteres.');
            if ($d['url'] === '') $err('download.url', 'Informe o link oficial do download (https://…).');
            elseif (!hail_is_https_url($d['url'])) $err('download.url', 'O link do download precisa ser uma URL https:// válida.');
            if ($d['sourceUrl'] !== '' && !hail_is_https_url($d['sourceUrl'])) {
                $err('download.sourceUrl', 'O link do código-fonte precisa ser uma URL https:// válida.');
            }
            if (hail_len($d['sourceLabel']) > 80) $err('download.sourceLabel', 'O rótulo do código-fonte pode ter no máximo 80 caracteres.');
            if (hail_len($d['version']) > 120) $err('download.version', 'A versão pode ter no máximo 120 caracteres.');
            if (hail_len($d['note']) > 600) $err('download.note', 'A observação do download pode ter no máximo 600 caracteres.');
            $download = ['label' => $d['label'], 'url' => $d['url'], 'note' => $d['note']];
            if ($d['sourceUrl'] !== '') {
                $download['sourceLabel'] = $d['sourceLabel'] !== '' ? $d['sourceLabel'] : 'Código-fonte';
                $download['sourceUrl'] = $d['sourceUrl'];
            }
            if ($d['version'] !== '') $download['version'] = $d['version'];
        }
    }

    $faq = [];
    if (array_key_exists('faqText', $input)) {
        $parsed = hail_parse_faq_text((string)$input['faqText']);
        foreach ($parsed['errors'] as $m) $err('faq', $m);
        $faq = $parsed['items'];
        if (count($faq) > 3) $err('faq', 'Use no máximo 3 perguntas no FAQ (formato enxuto).');
        foreach ($faq as $it) {
            if (hail_len($it['q']) > 240) { $err('faq', 'Uma pergunta do FAQ passou de 240 caracteres.'); break; }
            if (hail_len($it['a']) > 1200) { $err('faq', 'Uma resposta do FAQ passou de 1.200 caracteres.'); break; }
            if (hail_len($it['q']) < 3 || hail_len($it['a']) < 3) {
                $err('faq', 'Perguntas e respostas do FAQ precisam ter pelo menos 3 caracteres.');
                break;
            }
        }
    } else {
        $faq = (array)($existing['faq'] ?? []);
    }

    $blocks = [];
    if (!empty($input['bodyUnchanged']) && $existing && isset($existing['body'])) {
        $blocks = (array)$existing['body'];
    } else {
        $md = (string)($input['body'] ?? '');
        if (hail_len($md) > 60000) $err('body', 'O texto do artigo é longo demais (máximo de 60.000 caracteres).');
        else $blocks = hail_parse_markdown($md);
        if (!$blocks && $publishing) $err('body', 'Escreva o texto do artigo antes de publicar.');
    }

    $now = hail_now_iso();
    $today = hail_today();
    $post = [
        'id' => $existing['id'] ?? ('p_' . bin2hex(random_bytes(6))),
        'slug' => $slug,
        'title' => $title,
        'summary' => $summary,
        'date' => $existing['date'] ?? $today,
        'categories' => $category !== '' ? [$category] : [],
        'tags' => $tags,
        'featured' => $featured,
        'seed' => $isSeed,
        'status' => $status,
        'createdAt' => $existing['createdAt'] ?? $now,
        'updatedAt' => $now,
        'publishedAt' => $existing['publishedAt'] ?? null,
    ];
    if ($videoId !== '') $post['videoId'] = $videoId;
    if ($download !== null) $post['download'] = $download;
    $post['lead'] = $lead;
    $post['body'] = $blocks;
    if ($faq) $post['faq'] = $faq;
    if ($publishing && empty($post['publishedAt'])) {
        $post['publishedAt'] = $now;
        $post['date'] = $today;
    }
    $post['readingTime'] = hail_reading_time($post);
    if ($publishing && !$errors) {
        /* Formato enxuto: mesmas regras do scripts/validate.mjs (e do painel
           Node, admin/server.mjs) — o site precisa continuar válido depois de
           publicar pelo painel PHP. */
        $words = hail_word_count($post);
        if ($words < 200) {
            $err('body', "Para publicar, o texto precisa de pelo menos 200 palavras (atual: {$words}).");
        } elseif ($words > 450) {
            $err('body', "Para publicar, o texto pode ter no máximo 450 palavras (atual: {$words}).");
        }
        $fullText = $title . ' ' . $summary . ' ' . hail_collect_texts($post);
        foreach (['/visualizaç/iu', '/não informado/iu', '/título e (a )?descrição/iu', '/estatísticas? do vídeo/iu'] as $banned) {
            if (preg_match($banned, $fullText) === 1) {
                $err('body', 'O formato enxuto não permite esse conteúdo no artigo (ex.: “não informado” ou estatísticas de vídeo).');
                break;
            }
        }
        if (!hail_valid_iso_date((string)$post['date']) || $post['date'] < '2026-12-27') {
            $err('date', 'Data de publicação inválida.');
        }
        /* Artigos de lançamento: quem tem FAQ/download oficial não pode perdê-los. */
        if ($isSeed && !empty($existing['faq']) && is_array($existing['faq']) && count($existing['faq']) > 0 && count($faq) === 0) {
            $err('faq', 'Este artigo de lançamento tem um FAQ e ele não pode ser removido.');
        }
        if ($isSeed && !empty($existing['download']) && $download === null) {
            $err('download', 'Este artigo de lançamento tem um download oficial e ele não pode ser removido.');
        }
    }
    return [$errors, $post];
}
function hail_slug_exists(array $doc, string $slug, ?string $exceptId): bool {
    foreach ($doc['posts'] as $p) {
        if (($p['slug'] ?? '') === $slug && ($p['id'] ?? '') !== $exceptId) return true;
    }
    return false;
}
function hail_sort_recent(array $list): array {
    usort($list, function ($a, $b) {
        $ua = (string)($a['updatedAt'] ?? '');
        $ub = (string)($b['updatedAt'] ?? '');
        if ($ua !== $ub) return $ua < $ub ? 1 : -1;
        return strcmp((string)($a['id'] ?? ''), (string)($b['id'] ?? ''));
    });
    return $list;
}
