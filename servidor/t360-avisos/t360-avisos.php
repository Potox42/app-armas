<?php
/**
 * Plugin Name: Tirador 360 – Avisos
 * Description: Envía a los móviles los avisos de caducidad, revista y competiciones de la app web Tirador 360 (Web Push, sin App Store).
 * Version: 1.0.0
 * Author: Soluciones Técnicas y Ambientales de Ozono, S.L.
 * Requires PHP: 7.4
 */

// Cómo funciona:
// 1. La app, al activar los avisos, se suscribe con la clave pública de este servidor y manda aquí
//    su suscripción y la lista de avisos con fecha (solo título, texto corto y fecha).
// 2. Cada hora (cron de WordPress y una llamada desde GitHub) se miran los avisos que ya tocan y se
//    manda al móvil un «toque» sin contenido. Así no hace falta cifrar nada aquí.
// 3. Al recibir el toque, la app del móvil pide aquí sus avisos pendientes y los muestra.
// Los datos se guardan en wp-content/uploads/t360-avisos (cerrado al público), un archivo por móvil.

if (!defined('ABSPATH')) exit;

const T360_ORIGENES = ['https://potox42.github.io', 'https://tirador360.es', 'https://www.tirador360.es'];
const T360_MAX_AVISOS = 120;

function t360_dir(): string {
    $u = wp_upload_dir(null, false);
    $dir = trailingslashit($u['basedir']) . 't360-avisos';
    if (!is_dir($dir)) wp_mkdir_p($dir);
    if (!file_exists("$dir/.htaccess")) file_put_contents("$dir/.htaccess", "Require all denied\nDeny from all\n");
    if (!file_exists("$dir/index.php")) file_put_contents("$dir/index.php", "<?php // Silencio.\n");
    return $dir;
}

function t360_b64u(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function t360_unb64u(string $s): string { return base64_decode(strtr($s, '-_', '+/')); }

/** Claves VAPID (P-256) del servidor: se crean la primera vez y se guardan en las opciones. */
function t360_vapid(): array {
    $pem = get_option('t360_vapid_privada');
    if (!$pem) {
        $k = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        openssl_pkey_export($k, $pem);
        update_option('t360_vapid_privada', $pem, false);
    }
    $k = openssl_pkey_get_private($pem);
    $d = openssl_pkey_get_details($k);
    $pub = "\x04" . str_pad($d['ec']['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['ec']['y'], 32, "\0", STR_PAD_LEFT);
    return ['privada' => $k, 'publica' => t360_b64u($pub)];
}

/** Firma ES256 en formato JWT (r||s de 64 bytes) a partir de la firma DER de OpenSSL. */
function t360_jwt(string $aud, $privada): string {
    $cab = t360_b64u(wp_json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
    $cuerpo = t360_b64u(wp_json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => 'https://tirador360.es'], JSON_UNESCAPED_SLASHES));
    $datos = "$cab.$cuerpo";
    openssl_sign($datos, $der, $privada, OPENSSL_ALGO_SHA256);
    // DER: 30 len 02 lr r 02 ls s
    $pos = 3;
    if (ord($der[1]) & 0x80) $pos += ord($der[1]) & 0x7f;
    $lr = ord($der[$pos]); $r = substr($der, $pos + 1, $lr); $pos += 1 + $lr + 1;
    $ls = ord($der[$pos]); $s = substr($der, $pos + 1, $ls);
    $r = str_pad(ltrim($r, "\0"), 32, "\0", STR_PAD_LEFT);
    $s = str_pad(ltrim($s, "\0"), 32, "\0", STR_PAD_LEFT);
    return $datos . '.' . t360_b64u($r . $s);
}

function t360_archivo(string $endpoint): string { return t360_dir() . '/' . hash('sha256', $endpoint) . '.json'; }

function t360_leer(string $endpoint): ?array {
    $f = t360_archivo($endpoint);
    if (!file_exists($f)) return null;
    $j = json_decode((string) file_get_contents($f), true);
    return is_array($j) ? $j : null;
}

function t360_escribir(array $reg): void {
    file_put_contents(t360_archivo($reg['endpoint']), wp_json_encode($reg), LOCK_EX);
}

function t360_endpoint_valido(string $e): bool {
    $h = wp_parse_url($e, PHP_URL_HOST);
    return (bool) $h && strpos($e, 'https://') === 0 && preg_match('/(push\.apple\.com|googleapis\.com|mozilla\.com|notify\.windows\.com|push\.services\.mozilla\.com)$/', $h);
}

/** Manda al móvil un toque sin contenido. Devuelve el código HTTP del servicio de avisos. */
function t360_tocar(string $endpoint): int {
    $v = t360_vapid();
    $p = wp_parse_url($endpoint);
    $aud = $p['scheme'] . '://' . $p['host'];
    $r = wp_remote_post($endpoint, [
        'timeout' => 15,
        'headers' => [
            'TTL' => '86400',
            'Urgency' => 'high',
            'Content-Length' => '0',
            'Authorization' => 'vapid t=' . t360_jwt($aud, $v['privada']) . ', k=' . $v['publica'],
        ],
        'body' => '',
    ]);
    return is_wp_error($r) ? 0 : (int) wp_remote_retrieve_response_code($r);
}

/** Pasa a «pendientes» los avisos que ya tocan y avisa a cada móvil. */
function t360_enviar(): array {
    $hechos = 0; $quitados = 0; $ahora = time();
    foreach (glob(t360_dir() . '/*.json') ?: [] as $f) {
        $reg = json_decode((string) file_get_contents($f), true);
        if (!is_array($reg) || empty($reg['endpoint'])) continue;
        $toca = false;
        foreach ($reg['avisos'] as $i => $a) {
            if (empty($a['enviado']) && strtotime($a['fecha']) <= $ahora) {
                // Un aviso con más de 2 días de retraso ya no se manda (p. ej. el móvil estuvo mucho tiempo sin la app).
                if ($ahora - strtotime($a['fecha']) < 2 * 86400) {
                    $reg['pendientes'][] = ['titulo' => $a['titulo'], 'cuerpo' => $a['cuerpo'], 'id' => $a['id']];
                    $toca = true;
                }
                $reg['avisos'][$i]['enviado'] = true;
            }
        }
        if (!$toca && empty($reg['pendientes'])) { file_put_contents($f, wp_json_encode($reg), LOCK_EX); continue; }
        $codigo = t360_tocar($reg['endpoint']);
        if ($codigo === 404 || $codigo === 410) { unlink($f); $quitados++; continue; }
        $reg['ultimoEnvio'] = gmdate('c') . " ($codigo)";
        file_put_contents($f, wp_json_encode($reg), LOCK_EX);
        $hechos++;
    }
    update_option('t360_ultimo_envio', gmdate('c'), false);
    return ['enviados' => $hechos, 'quitados' => $quitados];
}

// ── Cabeceras CORS para la app web ─────────────────────────────────────────────
add_action('rest_api_init', function () {
    remove_filter('rest_pre_serve_request', 'rest_send_cors_headers');
    add_filter('rest_pre_serve_request', function ($v) {
        $o = get_http_origin();
        if ($o && in_array($o, T360_ORIGENES, true)) {
            header("Access-Control-Allow-Origin: $o");
            header('Vary: Origin');
            header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
            header('Access-Control-Allow-Headers: Content-Type');
        }
        return $v;
    });

    $abierta = ['permission_callback' => '__return_true'];

    register_rest_route('t360/v1', '/clave', $abierta + ['methods' => 'GET', 'callback' => function () {
        return ['clave' => t360_vapid()['publica']];
    }]);

    // Guarda la suscripción del móvil y sus avisos (sustituye los anteriores).
    register_rest_route('t360/v1', '/guardar', $abierta + ['methods' => 'POST', 'callback' => function (WP_REST_Request $q) {
        $s = $q->get_param('suscripcion');
        $endpoint = (string) ($s['endpoint'] ?? '');
        $auth = (string) ($s['keys']['auth'] ?? '');
        if (!t360_endpoint_valido($endpoint) || $auth === '') return new WP_Error('mal', 'Suscripción no válida', ['status' => 400]);
        $avisos = [];
        foreach (array_slice((array) $q->get_param('avisos'), 0, T360_MAX_AVISOS) as $a) {
            $t = strtotime((string) ($a['fecha'] ?? ''));
            if (!$t) continue;
            $avisos[] = [
                'id' => substr(sanitize_text_field((string) ($a['id'] ?? '')), 0, 80),
                'fecha' => gmdate('c', $t),
                'titulo' => mb_substr(sanitize_text_field((string) ($a['titulo'] ?? '')), 0, 80),
                'cuerpo' => mb_substr(sanitize_text_field((string) ($a['cuerpo'] ?? '')), 0, 240),
            ];
        }
        $antes = t360_leer($endpoint);
        if ($antes && !hash_equals((string) $antes['auth'], $auth)) return new WP_Error('mal', 'Suscripción no válida', ['status' => 403]);
        t360_escribir([
            'endpoint' => $endpoint,
            'auth' => $auth,
            'avisos' => $avisos,
            'pendientes' => $antes['pendientes'] ?? [],
            'actualizado' => gmdate('c'),
        ]);
        return ['ok' => true, 'avisos' => count($avisos)];
    }]);

    register_rest_route('t360/v1', '/borrar', $abierta + ['methods' => 'POST', 'callback' => function (WP_REST_Request $q) {
        $endpoint = (string) $q->get_param('endpoint');
        $reg = t360_leer($endpoint);
        if ($reg && hash_equals((string) $reg['auth'], (string) $q->get_param('auth'))) unlink(t360_archivo($endpoint));
        return ['ok' => true];
    }]);

    // El móvil, al recibir el toque, recoge aquí sus avisos pendientes.
    register_rest_route('t360/v1', '/pendientes', $abierta + ['methods' => 'POST', 'callback' => function (WP_REST_Request $q) {
        $endpoint = (string) $q->get_param('endpoint');
        $reg = t360_leer($endpoint);
        if (!$reg || !hash_equals((string) $reg['auth'], (string) $q->get_param('auth'))) return ['avisos' => []];
        $p = $reg['pendientes'] ?? [];
        $reg['pendientes'] = [];
        t360_escribir($reg);
        return ['avisos' => $p];
    }]);

    // Aviso de prueba: llega en unos segundos.
    register_rest_route('t360/v1', '/prueba', $abierta + ['methods' => 'POST', 'callback' => function (WP_REST_Request $q) {
        $endpoint = (string) $q->get_param('endpoint');
        $reg = t360_leer($endpoint);
        if (!$reg || !hash_equals((string) $reg['auth'], (string) $q->get_param('auth'))) return new WP_Error('mal', 'Activa antes los avisos', ['status' => 404]);
        $ultima = (int) ($reg['ultimaPrueba'] ?? 0);
        if (time() - $ultima < 20) return ['ok' => true];
        $reg['ultimaPrueba'] = time();
        $reg['pendientes'][] = ['id' => 'prueba', 'titulo' => 'Tirador 360', 'cuerpo' => 'Así te llegarán los avisos de caducidad, revista y competiciones.'];
        t360_escribir($reg);
        return ['ok' => true, 'codigo' => t360_tocar($endpoint)];
    }]);

    // Lo llama cada hora un programa de GitHub (y el cron de WordPress). No hace falta clave:
    // solo manda los avisos que ya tocan, una vez cada uno, y como mucho cada 5 minutos.
    register_rest_route('t360/v1', '/enviar', $abierta + ['methods' => ['GET', 'POST'], 'callback' => function () {
        if (get_transient('t360_enviando')) return ['ok' => true, 'espera' => true];
        set_transient('t360_enviando', 1, 5 * MINUTE_IN_SECONDS);
        return ['ok' => true] + t360_enviar();
    }]);
});

// ── Cron de WordPress (de respaldo: solo corre cuando alguien visita la web) ────
add_action('t360_avisos_hora', 't360_enviar');
register_activation_hook(__FILE__, function () {
    t360_dir();
    t360_vapid();
    if (!wp_next_scheduled('t360_avisos_hora')) wp_schedule_event(time() + 300, 'hourly', 't360_avisos_hora');
});
register_deactivation_hook(__FILE__, function () { wp_clear_scheduled_hook('t360_avisos_hora'); });

// ── Página en Ajustes › Avisos Tirador 360: cuántos móviles y último envío ──────
add_action('admin_menu', function () {
    add_options_page('Avisos Tirador 360', 'Avisos Tirador 360', 'manage_options', 't360-avisos', function () {
        $n = count(glob(t360_dir() . '/*.json') ?: []);
        echo '<div class="wrap"><h1>Avisos Tirador 360</h1>';
        echo '<p>Móviles con los avisos activados: <strong>' . (int) $n . '</strong></p>';
        echo '<p>Último envío: <strong>' . esc_html(get_option('t360_ultimo_envio', 'todavía ninguno')) . '</strong> (hora UTC)</p>';
        echo '<p>Aquí solo se guarda, por cada móvil, la fecha, el título y un texto corto de cada aviso. Al desactivar los avisos en la app se borra.</p></div>';
    });
});
