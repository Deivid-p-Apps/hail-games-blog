<?php
/* Hail Games — monta o ZIP de deploy do painel PHP.
   Uso: php admin-php/tools/build-zip.php [--out=caminho.zip]
        [--site-url=https://hailgames.pages.dev] [--valid-hours=72]
   site-url = base pública principal (canonical/og/JSON-LD); o painel em si
   roda no InfinityFree (https://hailgames.great-site.net/admin/).
   Gera token de setup de uso único (só o HASH vai no ZIP), imprime o token
   UMA vez no stdout para o dono guardar. Nunca rode isto em produção. */
if (php_sapi_name() !== 'cli') { http_response_code(403); exit('403'); }

$root = dirname(__DIR__, 2);            // raiz do repo
$adminPhp = dirname(__DIR__);           // admin-php/
$opts = ['out' => $root . '/../hail-games-admin-php.zip',
         'site-url' => 'https://hailgames.pages.dev',
         'valid-hours' => '72', 'token-file' => ''];
foreach (array_slice($argv, 1) as $arg) {
    if (preg_match('/^--([a-z-]+)=(.*)$/', $arg, $m) && isset($opts[$m[1]])) {
        $opts[$m[1]] = $m[2];
    } else {
        fwrite(STDERR, "argumento desconhecido: {$arg}\n");
        exit(2);
    }
}
$siteUrl = rtrim($opts['site-url'], '/');
if (!preg_match('#^https://[a-z0-9.-]+(:\d+)?$#', $siteUrl)) {
    fwrite(STDERR, "site-url inválida (precisa ser https://host)\n");
    exit(2);
}
$validHours = max(1, min(168, (int)$opts['valid-hours']));
$seedFile = $root . '/data/posts.json';
if (!file_exists($seedFile)) {
    fwrite(STDERR, "seed não encontrado: {$seedFile}\n");
    exit(2);
}
$seed = json_decode(file_get_contents($seedFile), true);
if (!is_array($seed) || !isset($seed['posts']) || !is_array($seed['posts'])) {
    fwrite(STDERR, "seed inválido: {$seedFile}\n");
    exit(2);
}

$token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
$expires = time() + $validHours * 3600;
$secret = bin2hex(random_bytes(32));

$stage = sys_get_temp_dir() . '/hail-admin-zip-' . bin2hex(random_bytes(6));
$stageAdmin = $stage . '/admin';
$cleanup = function () use ($stage) {
    if (is_dir($stage)) exec('rm -rf ' . escapeshellarg($stage));
};
register_shutdown_function($cleanup);
try {
    if (!mkdir($stageAdmin . '/private', 0700, true)) {
        throw new RuntimeException('falha ao criar stage');
    }
    $mustCopy = function (string $src, string $dst) {
        if (!copy($src, $dst)) throw new RuntimeException("falha ao copiar {$src}");
    };
    $copyTree = function (string $src, string $dst) use (&$copyTree, $mustCopy) {
        if (is_dir($src)) {
            if (!is_dir($dst) && !mkdir($dst, 0755, true)) {
                throw new RuntimeException("falha ao criar {$dst}");
            }
            foreach (scandir($src) ?: [] as $name) {
                if ($name === '.' || $name === '..') continue;
                $copyTree($src . '/' . $name, $dst . '/' . $name);
            }
        } else {
            $mustCopy($src, $dst);
        }
    };
    /* Só o necessário em produção: sem tools/, tests/, deploy/ nem README. */
    foreach (['index.php', 'track.php', '.htaccess'] as $f) {
        $mustCopy($adminPhp . '/' . $f, $stageAdmin . '/' . $f);
    }
    $copyTree($adminPhp . '/lib', $stageAdmin . '/lib');
    $copyTree($adminPhp . '/assets', $stageAdmin . '/assets');
    $mustCopy($adminPhp . '/private/.htaccess', $stageAdmin . '/private/.htaccess');
    $mustCopy($adminPhp . '/private/index.php', $stageAdmin . '/private/index.php');
    $mustCopy($adminPhp . '/deploy/root.htaccess', $stage . '/.htaccess');

    /* Config privada: hash do token + validade + segredo. Nada em texto puro. */
    $config = [
        'setup_token_hash' => hash('sha256', $token),
        'setup_expires' => $expires,
        'site_url' => $siteUrl,
        'server_secret' => $secret,
    ];
    if (file_put_contents($stageAdmin . '/private/config.php',
        "<?php\nif (!defined('HAIL_ADMIN')) { http_response_code(403); exit('403'); }\nreturn "
        . var_export($config, true) . ";\n") === false) {
        throw new RuntimeException('falha ao gravar config');
    }

    /* Seed dos posts como arquivo de dados com guarda PHP (403 direto). */
    $guard = "<?php if(!defined('HAIL_ADMIN')){http_response_code(403);exit('403');} __halt_compiler(); ?>\n";
    if (file_put_contents($stageAdmin . '/private/posts.data.php',
        $guard . json_encode($seed, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT) . "\n") === false) {
        throw new RuntimeException('falha ao gravar seed');
    }

    /* Permissões determinísticas (não herdar umask da máquina): dirs 0755,
       arquivos 0644, private/ 0700, config e seed 0600. */
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($stage, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST);
    foreach ($it as $file) {
        $rel = substr($file->getPathname(), strlen($stage) + 1);
        if ($file->isDir()) {
            chmod($file->getPathname(), $rel === 'admin/private' ? 0700 : 0755);
        } else {
            chmod($file->getPathname(),
                in_array($rel, ['admin/private/config.php', 'admin/private/posts.data.php'], true)
                    ? 0600 : 0644);
        }
    }
    chmod($stage, 0755);
    chmod($stageAdmin, 0755);

    $out = $opts['out'];
    if (!str_starts_with($out, '/')) $out = getcwd() . '/' . $out;
    @unlink($out);
    $expected = ['.htaccess', 'admin/.htaccess', 'admin/index.php', 'admin/track.php',
        'admin/lib/bootstrap.php', 'admin/lib/posts.php', 'admin/lib/generate.php',
        'admin/lib/views.php', 'admin/assets/admin.css', 'admin/assets/admin.js',
        'admin/private/.htaccess', 'admin/private/index.php',
        'admin/private/config.php', 'admin/private/posts.data.php'];
    if (class_exists('ZipArchive')) {
        $zip = new ZipArchive();
        if ($zip->open($out, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('falha ao criar ZIP');
        }
        $it = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($stage, FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            if (!$file->isFile()) continue;
            $rel = substr($file->getPathname(), strlen($stage) + 1);
            if (!$zip->addFile($file->getPathname(), $rel)) {
                throw new RuntimeException("falha ao adicionar {$rel}");
            }
            $perm = in_array($rel, ['admin/private/config.php', 'admin/private/posts.data.php'], true)
                ? 0600 : 0644;
            $zip->setExternalAttributesName($rel, ZipArchive::OPSYS_UNIX, $perm << 16);
        }
        if (!$zip->close()) throw new RuntimeException('falha ao fechar ZIP');
    } else {
        $cmd = 'cd ' . escapeshellarg($stage)
            . ' && zip -qr ' . escapeshellarg($out) . ' .htaccess admin';
        exec($cmd, $o, $code);
        if ($code !== 0) throw new RuntimeException('falha ao criar ZIP (zip CLI)');
    }
    /* Confere o pacote: entradas esperadas presentes, token fora dele. */
    $listing = [];
    exec('unzip -Z1 ' . escapeshellarg($out) . ' 2>/dev/null', $listing, $code);
    if ($code !== 0) throw new RuntimeException('ZIP ilegível após gerar');
    foreach ($expected as $rel) {
        if (!in_array($rel, $listing, true)) {
            throw new RuntimeException("ZIP incompleto: falta {$rel}");
        }
    }
    if (str_contains((string)file_get_contents($out), $token)) {
        throw new RuntimeException('token vazou para o ZIP');
    }
    /* O ZIP contém o server_secret: arquivo só do dono. */
    chmod($out, 0600);
} catch (Throwable $e) {
    fwrite(STDERR, 'erro: ' . $e->getMessage() . "\n");
    exit(1);
} finally {
    $cleanup();
}

echo "ZIP: {$out}\n";
echo 'SHA256: ' . hash_file('sha256', $out) . "\n";
echo 'TAMANHO: ' . filesize($out) . " bytes\n";
echo 'SITE: ' . $siteUrl . "\n";
echo "SETUP_URL: https://hailgames.great-site.net/admin/\n";
$tz = new DateTimeZone('America/Sao_Paulo');
$local = (new DateTimeImmutable('@' . $expires))->setTimezone($tz);
echo 'TOKEN_EXPIRA: ' . gmdate('Y-m-d\TH:i:s\Z', $expires)
    . ' (' . $local->format('d/m/Y H:i') . " America/Sao_Paulo)\n";
if ($opts['token-file'] !== '') {
    /* Token fora do stdout (ex.: quando a saída passa por logs/redação):
       arquivo 0600 para o dono ler uma vez e apagar após o setup. */
    if (file_put_contents($opts['token-file'], $token . "\n") === false) {
        fwrite(STDERR, "falha ao gravar token-file\n");
        exit(1);
    }
    chmod($opts['token-file'], 0600);
    echo 'TOKEN_FILE: ' . $opts['token-file'] . "\n";
} else {
    echo "TOKEN: {$token}\n";
}
