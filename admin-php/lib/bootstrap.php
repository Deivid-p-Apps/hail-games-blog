<?php
/* Hail Games — painel admin PHP: bootstrap, segurança, armazenamento privado.
   Sem dependências. Nunca acessível diretamente (guarda abaixo + .htaccess). */
if (!defined('HAIL_ADMIN')) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    header('X-Robots-Tag: noindex, nofollow');
    exit('403');
}

ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('log_errors', '1');
ini_set('expose_php', '0');
error_reporting(E_ALL);
date_default_timezone_set('America/Sao_Paulo');

const HAIL_MAX_BODY = 262144;          // 256 KB em qualquer POST do painel
const HAIL_TRACK_MAX_BODY = 8192;
const HAIL_SESSION_IDLE = 7200;        // 2 h
const HAIL_SESSION_ABS = 43200;        // 12 h
const HAIL_CSRF_ROTATE = 1800;         // 30 min
const HAIL_DATA_GUARD = "<?php if(!defined('HAIL_ADMIN')){http_response_code(403);exit('403');} __halt_compiler(); ?>\n";

/* ------------------------------------------------------------------ básico */
function hail_admin_dir(): string { return dirname(__DIR__); }
function hail_htdocs_dir(): string { return dirname(hail_admin_dir()); }
function hail_bundled_private(): string { return hail_admin_dir() . '/private'; }

function hail_is_https(): bool {
    if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') return true;
    return (string)($_SERVER['SERVER_PORT'] ?? '') === '443';
}
function hail_host(): string {
    $h = strtolower(trim((string)($_SERVER['HTTP_HOST'] ?? '')));
    return preg_match('/^[a-z0-9.-]+(:\d{1,5})?$/', $h) ? $h : '';
}
function hail_is_localhost(): bool {
    $h = hail_host();
    return $h === 'localhost' || str_starts_with($h, 'localhost:')
        || $h === '127.0.0.1' || str_starts_with($h, '127.0.0.1:');
}
function hail_client_ip(): string {
    /* Nunca confiar em X-Forwarded-For: o InfinityFree entrega o IP real em
       REMOTE_ADDR e header forjado furaria o rate limit. */
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    return filter_var($ip, FILTER_VALIDATE_IP) ? $ip : 'desconhecido';
}
function hail_esc($s): string {
    return htmlspecialchars((string)($s ?? ''), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
function hail_now_iso(): string { return gmdate('Y-m-d\TH:i:s\Z'); }
function hail_today(): string { return date('Y-m-d'); }
function hail_clean_text($v): string {
    if (!is_string($v)) return '';
    $s = str_replace(["\r\n", "\r"], "\n", $v);
    $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', '', $s);
    return trim($s ?? '');
}
function hail_clean_line($v): string {
    $s = preg_replace('/\s+/u', ' ', hail_clean_text($v));
    if ($s === null) { /* UTF-8 inválido: cai para ASCII seguro */
        $s = preg_replace('/[^\x20-\x7E]+/', ' ', hail_clean_text($v)) ?? '';
    }
    return trim($s);
}
function hail_len(string $s): int {
    return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : strlen($s);
}
function hail_lower(string $s): string {
    return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
}
function hail_truncate(string $s, int $chars): string {
    if (function_exists('mb_substr')) return mb_substr($s, 0, $chars, 'UTF-8');
    if (preg_match_all('/./us', $s, $m)) {
        return implode('', array_slice($m[0], 0, $chars));
    }
    return substr($s, 0, $chars);
}

/* ------------------------------------------------------------------ headers */
function hail_security_headers(bool $html = true): void {
    if (headers_sent()) return;
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: no-referrer');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
    header('Cross-Origin-Opener-Policy: same-origin');
    header('Cross-Origin-Resource-Policy: same-origin');
    header('X-Robots-Tag: noindex, nofollow');
    header('Cache-Control: no-store, private');
    header('Pragma: no-cache');
    if (hail_is_https()) header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
    if ($html) {
        header("Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; "
            . "img-src 'self' data: https://i.ytimg.com; font-src 'self'; connect-src 'self'; "
            . "form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'");
    }
}
function hail_fail(int $status, string $message): void {
    hail_security_headers(true);
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    $m = hail_esc($message);
    echo "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"UTF-8\">"
        . "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
        . "<meta name=\"robots\" content=\"noindex,nofollow\"><title>Painel — Hail Games</title>"
        . "<link rel=\"stylesheet\" href=\"assets/admin.css\"></head><body class=\"admin\">"
        . "<main class=\"adm-auth\"><div class=\"adm-card adm-center\">"
        . "<p class=\"adm-kicker\">Painel</p><h1>Algo não deu certo</h1>"
        . "<p class=\"adm-muted\">{$m}</p>"
        . "<p><a class=\"adm-btn\" href=\"./\">Voltar ao painel</a></p>"
        . "</div></main></body></html>";
    exit;
}
function hail_redirect(string $url): void {
    hail_security_headers(false);
    http_response_code(303);
    header('Location: ' . $url);
    exit;
}
/* HTTPS obrigatório fora de localhost (o cookie de sessão é Secure). */
function hail_require_https(): void {
    if (hail_is_https() || hail_is_localhost()) return;
    $host = hail_host();
    if ($host === '') hail_fail(400, 'Endereço inválido.');
    $uri = (string)($_SERVER['REQUEST_URI'] ?? '/admin/');
    if (!preg_match('#^/[A-Za-z0-9._~/%?=&+-]*$#', $uri)) $uri = '/admin/';
    hail_security_headers(false);
    http_response_code(301);
    header('Location: https://' . $host . $uri);
    exit;
}

/* ------------------------------------------------------- diretório privado
   Preferência: FORA do htdocs (irmão dele). Fallback: admin/private/ com
   .htaccess deny-all e arquivos de dados .php com guarda (403 direto).
   A escolha é estável: se já existe auth em um dos modos, fica nele. */
function hail_private_init_dir(string $dir): bool {
    if (!is_dir($dir)) {
        if (!@mkdir($dir, 0700, true) && !is_dir($dir)) return false;
    }
    if (!is_writable($dir)) return false;
    foreach (['sessions', 'backups', 'locks'] as $sub) {
        $p = $dir . '/' . $sub;
        if (!is_dir($p) && !@mkdir($p, 0700, true) && !is_dir($p)) return false;
        @chmod($p, 0700);
        if (!file_exists($p . '/.htaccess')) @file_put_contents($p . '/.htaccess', "Require all denied\nOptions -Indexes\n");
        if (!file_exists($p . '/index.php')) @file_put_contents($p . '/index.php', "<?php http_response_code(403); exit('403');\n");
    }
    @chmod($dir, 0700);
    if (!file_exists($dir . '/.htaccess')) @file_put_contents($dir . '/.htaccess', "Require all denied\nOptions -Indexes\n");
    if (!file_exists($dir . '/index.php')) @file_put_contents($dir . '/index.php', "<?php http_response_code(403); exit('403');\n");
    /* Prova de escrita só na primeira inicialização (marcador): repetir o
       probe a cada requisição custava IO em todo pageview do beacon. */
    if (!file_exists($dir . '/.hail-private-ok')) {
        $probe = $dir . '/.probe-' . bin2hex(random_bytes(4));
        if (@file_put_contents($probe, 'ok') === false) return false;
        @unlink($probe);
        if (@file_put_contents($dir . '/.hail-private-ok', "ok\n") === false) return false;
        @chmod($dir . '/.hail-private-ok', 0600);
    }
    return true;
}
function hail_private_dir(): string {
    static $resolved = null;
    if ($resolved !== null) return $resolved;
    $bundled = hail_bundled_private();
    $outside = dirname(hail_htdocs_dir()) . '/hail-games-private';
    $env = getenv('HAIL_ADMIN_PRIVATE_DIR');
    if (is_string($env) && $env !== '') {
        /* Override só por configuração do servidor (testes/ajuste do dono). */
        if (!hail_private_init_dir($env)) hail_fail(500, 'Diretório privado indisponível.');
        return $resolved = $env;
    }
    if (getenv('HAIL_ADMIN_FORCE_BUNDLED') === '1') {
        if (!hail_private_init_dir($bundled)) hail_fail(500, 'Diretório privado indisponível.');
        return $resolved = $bundled;
    }
    if (file_exists($outside . '/auth.data.php')) {
        if (!hail_private_init_dir($outside)) hail_fail(500, 'Diretório privado indisponível.');
        return $resolved = $outside;
    }
    if (file_exists($bundled . '/auth.data.php')) {
        if (!hail_private_init_dir($bundled)) hail_fail(500, 'Diretório privado indisponível.');
        return $resolved = $bundled;
    }
    /* Já inicializado fora do webroot (ex.: reset de senha apagou o auth):
       continua fora, nunca volta ao fallback por acidente. */
    if (file_exists($outside . '/posts.data.php')) {
        if (!hail_private_init_dir($outside)) hail_fail(500, 'Diretório privado indisponível.');
        return $resolved = $outside;
    }
    /* Primeira execução: tenta fora do webroot e migra seed+config. */
    $htReal = realpath(hail_htdocs_dir());
    if (hail_private_init_dir($outside)) {
        $outReal = realpath($outside);
        if ($outReal !== false && $htReal !== false
            && !str_starts_with($outReal . '/', $htReal . '/')) {
            $migrated = true;
            foreach (['config.php', 'posts.data.php'] as $f) {
                if (!file_exists($outside . '/' . $f) && file_exists($bundled . '/' . $f)) {
                    if (!@copy($bundled . '/' . $f, $outside . '/' . $f)) $migrated = false;
                    @chmod($outside . '/' . $f, 0600);
                }
                if (file_exists($bundled . '/' . $f) && !file_exists($outside . '/' . $f)) {
                    $migrated = false;
                }
            }
            if ($migrated) return $resolved = $outside;
        }
    }
    if (!hail_private_init_dir($bundled)) hail_fail(500, 'Diretório privado indisponível.');
    return $resolved = $bundled;
}
function hail_private_mode(): string {
    $dir = realpath(hail_private_dir());
    $ht = realpath(hail_htdocs_dir());
    if ($dir !== false && $ht !== false && str_starts_with($dir . '/', $ht . '/')) {
        return 'dentro do webroot (admin/private, protegido por .htaccess e guarda PHP)';
    }
    return 'fora do webroot (irmão do htdocs)';
}
function hail_private_file(string $name): string {
    if (!preg_match('/^[a-z0-9._-]+$/', $name)) throw new RuntimeException('nome inválido');
    return hail_private_dir() . '/' . $name;
}

/* ------------------------------------------------------------------ config */
function hail_config(): array {
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    $cfg = ['setup_token_hash' => null, 'setup_expires' => 0, 'site_url' => '', 'server_secret' => ''];
    $file = hail_private_file('config.php');
    if (file_exists($file)) {
        $loaded = include $file;
        if (is_array($loaded)) $cfg = array_merge($cfg, $loaded);
    }
    /* Reset de senha: sem auth e com token novo no config empacotado
       (reextraído do ZIP), adota o token para o setup reabrir — em
       qualquer modo de diretório privado. Com auth existente, o token
       empacotado fica inerte. */
    $bundledCfgFile = hail_bundled_private() . '/config.php';
    if (!hail_has_admin() && file_exists($bundledCfgFile)
        && realpath(hail_private_dir()) !== realpath(hail_bundled_private())) {
        $bundledCfg = include $bundledCfgFile;
        if (is_array($bundledCfg) && !empty($bundledCfg['setup_token_hash'])
            && (int)($bundledCfg['setup_expires'] ?? 0) > time()
            && !hash_equals((string)($cfg['setup_token_hash'] ?? ''),
                (string)$bundledCfg['setup_token_hash'])) {
            $cfg['setup_token_hash'] = $bundledCfg['setup_token_hash'];
            $cfg['setup_expires'] = (int)$bundledCfg['setup_expires'];
            if (!empty($bundledCfg['site_url'])) $cfg['site_url'] = $bundledCfg['site_url'];
            hail_write_config($cfg);
        }
    }
    if (!is_string($cfg['server_secret']) || strlen($cfg['server_secret']) < 32) {
        $cfg['server_secret'] = bin2hex(random_bytes(32));
        hail_write_config($cfg);
    }
    $cfg['site_url'] = rtrim((string)($cfg['site_url'] ?? ''), '/');
    if ($cfg['site_url'] !== '' && !preg_match('#^https://[a-z0-9.-]+(:\d+)?$#', $cfg['site_url'])) {
        $cfg['site_url'] = '';
    }
    return $cfg;
}
function hail_write_config(array $cfg): void {
    $export = var_export([
        'setup_token_hash' => $cfg['setup_token_hash'] ?? null,
        'setup_expires' => (int)($cfg['setup_expires'] ?? 0),
        'site_url' => (string)($cfg['site_url'] ?? ''),
        'server_secret' => (string)($cfg['server_secret'] ?? ''),
    ], true);
    $php = "<?php\nif (!defined('HAIL_ADMIN')) { http_response_code(403); exit('403'); }\nreturn {$export};\n";
    hail_atomic_write(hail_private_file('config.php'), $php, 0600);
    if (function_exists('opcache_invalidate')) {
        @opcache_invalidate(hail_private_file('config.php'), true);
    }
    /* Se o modo é fora do webroot, neutraliza a cópia empacotada: o hash do
       token não precisa continuar dentro do htdocs depois da migração. */
    $bundledCfg = hail_bundled_private() . '/config.php';
    if (realpath(hail_private_dir()) !== realpath(hail_bundled_private()) && file_exists($bundledCfg)) {
        $dead = "<?php\nif (!defined('HAIL_ADMIN')) { http_response_code(403); exit('403'); }\n"
            . "return ['setup_token_hash' => null, 'setup_expires' => 0, 'site_url' => '', 'server_secret' => ''];\n";
        @file_put_contents($bundledCfg, $dead);
        @chmod($bundledCfg, 0600);
        $bundledSeed = hail_bundled_private() . '/posts.data.php';
        if (file_exists($bundledSeed)) @unlink($bundledSeed);
    }
}
function hail_site_url(): string {
    $cfg = hail_config();
    /* Nunca derivar do header Host (canonical envenenável). */
    return $cfg['site_url'] !== '' ? $cfg['site_url']
        : 'https://hailgames.pages.dev';
}

/* ------------------------------------------------------- escrita/lock/backup */
function hail_atomic_write(string $file, string $content, int $mode = 0600): void {
    $dir = dirname($file);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        throw new RuntimeException('sem diretório de destino');
    }
    if (is_link($file)) throw new RuntimeException('destino é symlink');
    $tmp = $dir . '/.tmp-' . bin2hex(random_bytes(8));
    $fh = @fopen($tmp, 'xb');
    if ($fh === false) throw new RuntimeException('falha ao criar temporário');
    try {
        $written = 0;
        $total = strlen($content);
        while ($written < $total) {
            $n = fwrite($fh, substr($content, $written));
            if ($n === false || $n === 0) throw new RuntimeException('falha de escrita');
            $written += $n;
        }
        fflush($fh);
        if (function_exists('fsync')) @fsync($fh);
    } finally {
        fclose($fh);
    }
    @chmod($tmp, $mode);
    if (!@rename($tmp, $file)) {
        @unlink($tmp);
        throw new RuntimeException('falha ao publicar arquivo');
    }
    @chmod($file, $mode);
}
function hail_with_lock(string $name, callable $fn) {
    if (!preg_match('/^[a-z0-9-]+$/', $name)) throw new RuntimeException('lock inválido');
    $lockFile = hail_private_dir() . '/locks/' . $name . '.lock';
    $fh = @fopen($lockFile, 'c');
    if ($fh === false) throw new RuntimeException('lock indisponível');
    try {
        if (!flock($fh, LOCK_EX)) throw new RuntimeException('lock indisponível');
        return $fn();
    } finally {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}
function hail_backup_daily(string $file): void {
    try {
        if (!file_exists($file) || is_link($file)) return;
        $base = preg_replace('/\.data\.php$/', '', basename($file));
        $dir = hail_private_dir() . '/backups';
        $dest = $dir . '/' . $base . '-' . hail_today() . '.data.php';
        if (!file_exists($dest)) {
            @copy($file, $dest);
            @chmod($dest, 0600);
        }
        $mine = glob($dir . '/' . $base . '-*.data.php') ?: [];
        sort($mine);
        while (count($mine) > 14) {
            @unlink(array_shift($mine));
        }
        $cutoff = time() - 14 * 86400;
        foreach (glob($dir . '/*.data.php') ?: [] as $f) {
            if (@filemtime($f) < $cutoff) @unlink($f);
        }
    } catch (Throwable $e) { /* backup nunca derruba a operação */ }
}
/* Dados privados vivem em arquivos .php com guarda + __halt_compiler:
   mesmo se o .htaccess for ignorado, o acesso direto recebe 403 e o JSON
   nunca é servido nem executado. */
function hail_read_data(string $name, $fallback) {
    $file = hail_private_file($name);
    if (!file_exists($file) || is_link($file)) return $fallback;
    $raw = @file_get_contents($file);
    if ($raw === false) return $fallback;
    if (str_starts_with($raw, HAIL_DATA_GUARD)) $raw = substr($raw, strlen(HAIL_DATA_GUARD));
    $data = json_decode($raw, true);
    return $data === null && json_last_error() !== JSON_ERROR_NONE ? $fallback : $data;
}
function hail_write_data(string $name, $data, bool $compact = false): void {
    $file = hail_private_file($name);
    /* Backup diário só da base de posts: guardar hash antigo de senha,
       rate limit ou stats por 14 dias é exposição sem benefício. */
    if ($name === 'posts.data.php') hail_backup_daily($file);
    $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
        | ($compact ? 0 : JSON_PRETTY_PRINT);
    $json = json_encode($data, $flags);
    if ($json === false) throw new RuntimeException('falha ao codificar dados');
    hail_atomic_write($file, HAIL_DATA_GUARD . $json . "\n", 0600);
}
function hail_audit(string $event, string $detail = ''): void {
    try {
        $cfg = hail_config();
        $ipHash = substr(hash_hmac('sha256', hail_client_ip(), $cfg['server_secret']), 0, 16);
        $line = json_encode([
            'at' => hail_now_iso(), 'event' => $event, 'ip' => $ipHash,
            'detail' => hail_truncate(hail_clean_line($detail), 200),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
        $file = hail_private_file('audit.data.php');
        hail_with_lock('audit', function () use ($file, $line) {
            if (!file_exists($file)) {
                hail_atomic_write($file, HAIL_DATA_GUARD . $line, 0600);
                return;
            }
            if (@filesize($file) > 1048576) {
                @rename($file, hail_private_file('audit-old.data.php'));
                hail_atomic_write($file, HAIL_DATA_GUARD . $line, 0600);
                return;
            }
            $fh = @fopen($file, 'ab');
            if ($fh !== false) { fwrite($fh, $line); fclose($fh); }
            @chmod($file, 0600);
        });
    } catch (Throwable $e) { /* auditoria é acessória */ }
}
function hail_activity_recent(int $limit = 10): array {
    $file = hail_private_file('audit.data.php');
    if (!file_exists($file)) return [];
    $raw = @file_get_contents($file);
    if ($raw === false) return [];
    if (str_starts_with($raw, HAIL_DATA_GUARD)) $raw = substr($raw, strlen(HAIL_DATA_GUARD));
    $lines = array_filter(explode("\n", trim($raw)));
    $out = [];
    foreach (array_reverse($lines) as $l) {
        $d = json_decode($l, true);
        if (is_array($d) && isset($d['event'])) $out[] = $d;
        if (count($out) >= $limit) break;
    }
    return $out;
}

/* ------------------------------------------------------------------ auth */
function hail_auth(): ?array {
    $a = hail_read_data('auth.data.php', null);
    if (is_array($a) && !empty($a['password_hash']) && is_string($a['password_hash'])) return $a;
    return null;
}
function hail_has_admin(): bool { return hail_auth() !== null; }
function hail_password_hash(string $password): string {
    if (defined('PASSWORD_ARGON2ID')) {
        $h = password_hash($password, PASSWORD_ARGON2ID, [
            'memory_cost' => 65536, 'time_cost' => 4, 'threads' => 1,
        ]);
        if (is_string($h) && $h !== '') return $h;
    }
    $h = password_hash($password, PASSWORD_BCRYPT, ['cost' => 13]);
    if (!is_string($h) || $h === '') throw new RuntimeException('hash indisponível');
    return $h;
}
/* Hash dummy (Argon2id de valor aleatório descartado) p/ custo constante. */
const HAIL_DUMMY_HASH = '$argon2id$v=19$m=65536,t=4,p=1$eHZrdUJnNzFBSG8xUUtmcg$'
    . 'Hl0vGk64lIa59ix8ReOz4tzPmg49CXGafAd1equFXtI';
function hail_verify_password(string $password, ?array $auth): bool {
    if ($auth === null) {
        @password_verify(substr($password, 0, 200), HAIL_DUMMY_HASH);
        return false;
    }
    return password_verify($password, $auth['password_hash']);
}
function hail_password_policy_error(string $password, string $confirm): ?string {
    if (hail_len($password) < 12) return 'A senha precisa ter pelo menos 12 caracteres.';
    if (hail_len($password) > 200) return 'A senha pode ter no máximo 200 caracteres.';
    if (!hash_equals($password, $confirm)) return 'A confirmação não bate com a senha.';
    $lower = strtolower($password);
    $common = ['123456789012', '123456789123', 'senha123456', 'password1234',
        'hailgames123', 'hailgames2026', 'qwertyuiop12', 'administrador', 'admin1234567'];
    if (in_array($lower, $common, true)) return 'Essa senha é comum demais. Escolha outra.';
    if (preg_match('/^(.)\1+$/u', $password)) return 'Essa senha é fraca demais. Escolha outra.';
    return null;
}

/* ------------------------------------------------------------- rate limit */
function hail_rate_key(string $scope): string {
    $cfg = hail_config();
    return $scope . ':' . hash_hmac('sha256', hail_client_ip(), $cfg['server_secret']);
}
function hail_rate_load(): array {
    $d = hail_read_data('ratelimit.data.php', []);
    return is_array($d) ? $d : [];
}
function hail_rate_prune(array $all): array {
    $now = time();
    foreach ($all as $k => $rec) {
        $fails = array_values(array_filter((array)($rec['fails'] ?? []),
            fn($t) => is_int($t) && $now - $t < 3600));
        if (!$fails && (int)($rec['lock_until'] ?? 0) <= $now) unset($all[$k]);
        else $all[$k] = ['fails' => $fails, 'lock_until' => (int)($rec['lock_until'] ?? 0),
                         'locks' => (int)($rec['locks'] ?? 0)];
    }
    if (count($all) > 2000) {
        uasort($all, fn($a, $b) => ($b['lock_until'] ?? 0) <=> ($a['lock_until'] ?? 0));
        $all = array_slice($all, 0, 2000, true);
    }
    return $all;
}
/* Registra a tentativa ANTES de verificar a credencial, atomicamente sob
   lock: rajada paralela não fura o limite nem multiplica o custo Argon2.
   Retorna segundos de espera (>0 = bloqueado, não verificar nada) ou 0
   (pode verificar; em caso de sucesso chamar hail_rate_success). */
function hail_rate_attempt(string $scope): int {
    /* login: 5 tentativas/15min por IP → lock 60s dobrando até 30min;
       global: 25/h → lock 15min (anti força-bruta distribuída).
       setup: 5/h por IP → lock 15min; global 30/h → lock 10min (não
       queimar a janela de 72h do token com lock longo). */
    $limits = [
        'login' => ['ip_max' => 5, 'ip_window' => 900, 'ip_base' => 60, 'ip_cap' => 1800,
                    'g_max' => 25, 'g_window' => 3600, 'g_lock' => 900],
        'setup' => ['ip_max' => 5, 'ip_window' => 3600, 'ip_base' => 900, 'ip_cap' => 3600,
                    'g_max' => 30, 'g_window' => 3600, 'g_lock' => 600],
        'password' => ['ip_max' => 5, 'ip_window' => 900, 'ip_base' => 60, 'ip_cap' => 1800,
                    'g_max' => 25, 'g_window' => 3600, 'g_lock' => 900],
    ];
    $L = $limits[$scope] ?? $limits['login'];
    return hail_with_lock('ratelimit', function () use ($scope, $L) {
        $all = hail_rate_prune(hail_rate_load());
        $now = time();
        $wait = 0;
        foreach ([hail_rate_key($scope), $scope . ':global'] as $k) {
            $until = (int)($all[$k]['lock_until'] ?? 0);
            if ($until > $now) $wait = max($wait, $until - $now);
        }
        if ($wait > 0) return $wait;
        $apply = function (string $key, int $max, int $window, int $base, int $cap) use (&$all, $now) {
            $rec = $all[$key] ?? ['fails' => [], 'lock_until' => 0, 'locks' => 0];
            $rec['fails'] = array_values(array_filter($rec['fails'],
                fn($t) => $now - $t < $window));
            $rec['fails'][] = $now;
            if (count($rec['fails']) >= $max) {
                $extra = count($rec['fails']) - $max;
                $dur = $base === $cap ? $base : min($cap, $base * (2 ** min($extra, 10)));
                $rec['lock_until'] = max((int)$rec['lock_until'], $now + $dur);
                $rec['locks'] = (int)$rec['locks'] + 1;
            }
            $all[$key] = $rec;
        };
        $apply(hail_rate_key($scope), $L['ip_max'], $L['ip_window'], $L['ip_base'], $L['ip_cap']);
        $apply($scope . ':global', $L['g_max'], $L['g_window'], $L['g_lock'], $L['g_lock']);
        hail_write_data('ratelimit.data.php', $all, true);
        return 0;
    });
}
function hail_rate_success(string $scope): void {
    hail_with_lock('ratelimit', function () use ($scope) {
        $all = hail_rate_prune(hail_rate_load());
        unset($all[hail_rate_key($scope)], $all[$scope . ':global']);
        hail_write_data('ratelimit.data.php', $all, true);
    });
}
/* Credencial certa mas formulário recusado (ex.: senha nova fraca):
   devolve a tentativa do IP para não punir o dono. */
function hail_rate_clear_ip(string $scope): void {
    hail_with_lock('ratelimit', function () use ($scope) {
        $all = hail_rate_prune(hail_rate_load());
        unset($all[hail_rate_key($scope)]);
        $g = $scope . ':global';
        if (!empty($all[$g]['fails'])) array_pop($all[$g]['fails']);
        hail_write_data('ratelimit.data.php', $all, true);
    });
}

/* ------------------------------------------------------------------ sessão */
function hail_session_start(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $save = hail_private_dir() . '/sessions';
    ini_set('session.save_path', $save);
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.cookie_httponly', '1');
    ini_set('session.gc_maxlifetime', (string)HAIL_SESSION_ABS);
    ini_set('session.sid_length', '48');
    ini_set('session.sid_bits_per_character', '6');
    $secure = hail_is_https() || getenv('HAIL_ADMIN_FORCE_SECURE_COOKIE') === '1';
    session_name('hail_admin_sid');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/admin/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
    if (random_int(1, 50) === 1) {
        foreach (glob($save . '/sess_*') ?: [] as $f) {
            if (@filemtime($f) < time() - HAIL_SESSION_ABS) @unlink($f);
        }
    }
    $now = time();
    if (!isset($_SESSION['created'])) {
        $_SESSION['created'] = $now;
        $_SESSION['last'] = $now;
    }
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        $_SESSION['csrf_at'] = $now;
    }
}
function hail_session_rotate(bool $keepAuth = true): void {
    $authId = $_SESSION['auth_id'] ?? null;
    session_regenerate_id(true);
    $_SESSION = [];
    $now = time();
    $_SESSION['created'] = $now;
    $_SESSION['last'] = $now;
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    $_SESSION['csrf_at'] = $now;
    if ($keepAuth && $authId !== null) $_SESSION['auth_id'] = $authId;
}
function hail_session_destroy(): void {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 42000, 'path' => $p['path'],
            'secure' => $p['secure'], 'httponly' => true, 'samesite' => 'Strict',
        ]);
    }
    session_destroy();
}
function hail_is_authed(): bool {
    if (empty($_SESSION['auth_id'])) return false;
    $auth = hail_auth();
    if ($auth === null || !hash_equals((string)($auth['id'] ?? ''), (string)$_SESSION['auth_id'])) {
        hail_session_destroy();
        return false;
    }
    $now = time();
    if ($now - (int)($_SESSION['created'] ?? $now) > HAIL_SESSION_ABS
        || $now - (int)($_SESSION['last'] ?? $now) > HAIL_SESSION_IDLE) {
        hail_session_destroy();
        return false;
    }
    $_SESSION['last'] = $now;
    if ($now - (int)($_SESSION['csrf_at'] ?? $now) > HAIL_CSRF_ROTATE) {
        /* Token anterior vale por mais 10 min: formulário aberto há muito
           tempo não perde o texto na primeira submissão. */
        $_SESSION['csrf_prev'] = $_SESSION['csrf'];
        $_SESSION['csrf_prev_until'] = $now + 600;
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        $_SESSION['csrf_at'] = $now;
    }
    return true;
}
function hail_csrf_token(): string { return (string)($_SESSION['csrf'] ?? ''); }
function hail_csrf_field(): string {
    return '<input type="hidden" name="_csrf" value="' . hail_esc(hail_csrf_token()) . '">';
}
function hail_check_post(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') hail_fail(405, 'Método não permitido.');
    $ct = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if ($ct !== 'application/x-www-form-urlencoded') hail_fail(415, 'Formato de envio não suportado.');
    $len = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len > HAIL_MAX_BODY) hail_fail(413, 'Envio grande demais.');
    /* Chunked não traz Content-Length: mede o $_POST já parseado. */
    $size = 0;
    $measure = function ($v) use (&$measure, &$size) {
        if (is_array($v)) { foreach ($v as $k => $x) { $size += strlen((string)$k); $measure($x); } }
        elseif (is_string($v)) $size += strlen($v);
    };
    $measure($_POST);
    if ($size > HAIL_MAX_BODY) hail_fail(413, 'Envio grande demais.');
    /* Origin/Referer: pelo menos um presente e same-origin. */
    $host = hail_host();
    $okOrigin = false;
    foreach (['HTTP_ORIGIN', 'HTTP_REFERER'] as $h) {
        $v = (string)($_SERVER[$h] ?? '');
        if ($v === '') continue;
        $parts = parse_url($v);
        if ($parts === false || empty($parts['host'])) hail_fail(403, 'Origem não permitida.');
        $oPort = $parts['port'] ?? null;
        if (($parts['scheme'] ?? '') === 'https' && $oPort === 443) $oPort = null;
        if (($parts['scheme'] ?? '') === 'http' && $oPort === 80) $oPort = null;
        $oHost = strtolower($parts['host']) . ($oPort ? ':' . $oPort : '');
        $hostCmp = preg_replace('/:(443|80)$/', '', $host);
        if ($host !== '' && hash_equals($hostCmp, $oHost)) $okOrigin = true;
        else hail_fail(403, 'Origem não permitida.');
    }
    if (!$okOrigin) hail_fail(403, 'Origem não permitida.');
    $token = is_string($_POST['_csrf'] ?? null) ? $_POST['_csrf'] : '';
    $prevOk = !empty($_SESSION['csrf_prev'])
        && time() <= (int)($_SESSION['csrf_prev_until'] ?? 0)
        && hash_equals((string)$_SESSION['csrf_prev'], $token);
    if ($token === '' || (!hash_equals(hail_csrf_token(), $token) && !$prevOk)) {
        hail_fail(403, 'Sessão expirada ou formulário inválido. Recarregue a página e tente de novo.');
    }
}
function hail_flash(string $msg, string $kind = 'ok'): void {
    $_SESSION['flash'] = ['msg' => $msg, 'kind' => $kind];
}
function hail_flash_take(): ?array {
    $f = $_SESSION['flash'] ?? null;
    unset($_SESSION['flash']);
    return is_array($f) ? $f : null;
}
