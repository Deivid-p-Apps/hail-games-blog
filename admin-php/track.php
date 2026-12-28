<?php
/* Hail Games — beacon de visitas sem cookies (POST /api/track via rewrite,
   ou /admin/track.php direto). Agrega só dia/caminho/host do referrer.
   Nunca armazena IP nem User-Agent bruto. */
define('HAIL_ADMIN', true);
require __DIR__ . '/lib/bootstrap.php';

hail_security_headers(false);

function hail_track_204(): void {
    http_response_code(204);
    exit;
}
try {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        header('Allow: POST');
        http_response_code(405);
        exit;
    }
    $ct = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if ($ct !== 'application/json' && $ct !== 'text/plain') {
        http_response_code(415);
        exit;
    }
    if (($_SERVER['HTTP_DNT'] ?? '') === '1'
        || ($_SERVER['HTTP_SEC_GPC'] ?? '') === '1') {
        hail_track_204();
    }
    $len = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len > HAIL_TRACK_MAX_BODY) {
        http_response_code(413);
        exit;
    }
    $raw = file_get_contents('php://input', false, null, 0, HAIL_TRACK_MAX_BODY + 1);
    if ($raw === false || strlen($raw) > HAIL_TRACK_MAX_BODY) {
        http_response_code(413);
        exit;
    }
    $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
    if (preg_match('/bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|whatsapp|telegrambot|discordbot/i', $ua)) {
        hail_track_204();
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) hail_track_204();

    $p = is_string($data['path'] ?? null)
        ? explode('#', explode('?', $data['path'])[0])[0] : '';
    if ($p === '' || strlen($p) > 200
        || !preg_match('#^/[A-Za-z0-9._~/%-]*$#', $p)
        || str_starts_with($p, '//')
        || preg_match('#^/(admin|api)(/|$)#', $p)
        || preg_match('#/\.\.?(/|$)#', $p)) {
        hail_track_204();
    }
    if (strlen($p) > 1) $p = rtrim($p, '/') ?: '/';
    if ($p === '/index.html') $p = '/';

    $title = hail_truncate(hail_clean_line(is_string($data['title'] ?? null) ? $data['title'] : ''), 200);
    $refHost = 'direct';
    if (is_string($data['referrer'] ?? null) && $data['referrer'] !== '') {
        $r = parse_url(substr($data['referrer'], 0, 300));
        if ($r !== false && in_array($r['scheme'] ?? '', ['http', 'https'], true)
            && !empty($r['host'])) {
            $mine = preg_replace('/:\d+$/', '', hail_host());
            $host = strtolower($r['host']);
            if ($host !== $mine && $host !== '127.0.0.1' && $host !== 'localhost'
                && preg_match('/^[a-z0-9.-]+$/', $host)) {
                $refHost = substr($host, 0, 100);
            }
        }
    }

    /* Uma única escrita atômica compacta por beacon: o limite anti-abuso
       (120/min por IP com hash, 600/min global) vive dentro do próprio
       arquivo de stats, em contagens por minuto apagadas no minuto
       seguinte. Sem IP em claro, sem timestamps de visita. */
    $cfg = hail_config();
    $ipKey = substr(hash_hmac('sha256', hail_client_ip(), $cfg['server_secret']), 0, 16);
    $minute = intdiv(time(), 60);
    hail_with_lock('stats', function () use ($p, $title, $refHost, $ipKey, $minute) {
        $s = hail_read_data('stats.data.php', null);
        if (!is_array($s) || !isset($s['days']) || !is_array($s['days'])) {
            $s = ['version' => 1, 'updatedAt' => null, 'total' => 0,
                  'days' => [], 'pathTitles' => []];
        }
        $rate = (array)($s['_rate'] ?? []);
        if ((int)($rate['minute'] ?? 0) !== $minute) {
            $rate = ['minute' => $minute, 'total' => 0, 'ips' => []];
        }
        $rate['ips'] = (array)($rate['ips'] ?? []);
        if ((int)$rate['total'] >= 600 || (int)($rate['ips'][$ipKey] ?? 0) >= 120) {
            $s['_rate'] = $rate;
            return; /* acima do teto: descarta em silêncio, sem gravar */
        }
        $rate['total'] = (int)$rate['total'] + 1;
        if (isset($rate['ips'][$ipKey]) || count($rate['ips']) < 2000) {
            $rate['ips'][$ipKey] = (int)($rate['ips'][$ipKey] ?? 0) + 1;
        }
        $s['_rate'] = $rate;
        $cutoff = date('Y-m-d', strtotime('-400 days'));
        foreach (array_keys($s['days']) as $d) {
            if ($d < $cutoff) unset($s['days'][$d]);
        }
        $day = hail_today();
        $d = $s['days'][$day] ?? ['views' => 0, 'paths' => [], 'referrers' => []];
        $d['views'] = (int)($d['views'] ?? 0) + 1;
        $d['paths'] = (array)($d['paths'] ?? []);
        $d['referrers'] = (array)($d['referrers'] ?? []);
        /* Teto de chaves distintas por dia (anti-inflação do arquivo). */
        $pathKey = isset($d['paths'][$p]) || count($d['paths']) < 500 ? $p : '/__outros__';
        $refKey = isset($d['referrers'][$refHost]) || count($d['referrers']) < 200
            ? $refHost : 'outros';
        $d['paths'][$pathKey] = (int)($d['paths'][$pathKey] ?? 0) + 1;
        $d['referrers'][$refKey] = (int)($d['referrers'][$refKey] ?? 0) + 1;
        $s['days'][$day] = $d;
        $s['total'] = (int)($s['total'] ?? 0) + 1;
        $s['pathTitles'] = (array)($s['pathTitles'] ?? []);
        if ($title !== '' && (isset($s['pathTitles'][$p]) || count($s['pathTitles']) < 500)) {
            $s['pathTitles'][$p] = $title;
        }
        $s['updatedAt'] = hail_now_iso();
        hail_write_data('stats.data.php', $s, true);
    });
    hail_track_204();
} catch (Throwable $e) {
    error_log('[hail-track] ' . $e->getMessage());
    hail_track_204();
}
