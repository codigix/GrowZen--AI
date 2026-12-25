<?php
if (!defined('ABSPATH')) { exit; }

/** Site-wide behaviour: security headers, redirects from removed pages, robots.txt lines and the /llms.txt file. */
class GZ_Front_Site {
    public static function boot() {
        add_action('send_headers', array(__CLASS__, 'headers'));
        add_action('template_redirect', array(__CLASS__, 'redirects'), 1);
        add_action('template_redirect', array(__CLASS__, 'llms'), 0);
        add_filter('robots_txt', array(__CLASS__, 'robots'), 99, 2);
    }

    public static function headers() {
        $s = GZ_Store::settings();
        $all = GZ_Rest_Settings::header_values();
        foreach ((isset($s['headers']) ? $s['headers'] : array()) as $k) {
            if (!isset($all[$k])) { continue; }
            if ($k === 'hsts' && !is_ssl()) { continue; }
            header($all[$k][0] . ': ' . $all[$k][1]);
        }
    }

    public static function redirects() {
        $s = GZ_Store::settings();
        if (empty($s['redirects']) || !is_array($s['redirects'])) { return; }
        $path = '/' . trim((string) wp_parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH), '/') . '/';
        if (isset($s['redirects'][$path])) { wp_redirect($s['redirects'][$path], 301); exit; }
    }

    public static function robots($output, $public) {
        $f = GZ_Store::files();
        $extra = isset($f['robots_append']) ? trim((string) $f['robots_append']) : '';
        if ($extra === '' || strpos($output, $extra) !== false) { return $output; }
        return rtrim($output) . "\n\n" . $extra . "\n";
    }

    public static function llms() {
        $path = trim((string) wp_parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH), '/');
        if ($path !== 'llms.txt') { return; }
        $f = GZ_Store::files();
        if (empty($f['llms_txt'])) { return; }
        status_header(200);
        header('Content-Type: text/plain; charset=utf-8');
        echo $f['llms_txt'] . "\n";
        exit;
    }
}
