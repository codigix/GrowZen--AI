<?php
if (!defined('ABSPATH')) { exit; }

/** GET/POST /settings (administrator): security headers to send, and redirects from removed pages. */
class GZ_Rest_Settings {
    public static function header_values() {
        // Safe values only. Content-Security-Policy is left out on purpose: a wrong one breaks the site, so a person sets it.
        return array(
            'hsts' => array('Strict-Transport-Security', 'max-age=31536000'),
            'xfo' => array('X-Frame-Options', 'SAMEORIGIN'),
            'nosniff' => array('X-Content-Type-Options', 'nosniff'),
            'referrer' => array('Referrer-Policy', 'strict-origin-when-cross-origin'),
            'permissions' => array('Permissions-Policy', 'camera=(), microphone=(), payment=()'),
        );
    }
    public static function register() {
        register_rest_route('growzen/v1', '/settings', array('methods' => 'GET', 'permission_callback' => GZ_Auth::admin(), 'callback' => function () {
            return GZ_Store::settings();
        }));
        register_rest_route('growzen/v1', '/settings', array('methods' => 'POST', 'permission_callback' => GZ_Auth::admin(), 'callback' => function ($req) {
            $cur = GZ_Store::settings();
            $h = $req->get_param('headers');
            if (is_array($h)) { $cur['headers'] = array_values(array_intersect(array_keys(self::header_values()), array_map('sanitize_key', $h))); }
            $r = $req->get_param('redirects');
            if (is_array($r)) {
                $clean = isset($cur['redirects']) && is_array($cur['redirects']) ? $cur['redirects'] : array();
                foreach ($r as $from => $to) {
                    $from = '/' . trim(wp_parse_url((string) $from, PHP_URL_PATH) ?: '', '/') . '/';
                    if ($to === null || $to === '') { unset($clean[$from]); continue; }
                    $to = esc_url_raw((string) $to);
                    if ($from !== '//' && $to && untrailingslashit($to) !== untrailingslashit(home_url($from))) { $clean[$from] = $to; }
                }
                $cur['redirects'] = $clean;
            }
            update_option(GZ_Store::OPT_SETTINGS, $cur, false);
            return $cur;
        }));
    }
}
