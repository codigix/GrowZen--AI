<?php
if (!defined('ABSPATH')) { exit; }

/**
 * Site-wide files and markup (administrator):
 *   GET/POST /files   {"robots_append": "lines added to robots.txt", "llms_txt": "text served at /llms.txt"}
 *   GET/POST /schema  {"nodes": [ {"@type": "LocalBusiness", ...} ]}  printed in the head of every page
 */
class GZ_Rest_Site {
    public static function register() {
        register_rest_route('growzen/v1', '/files', array('methods' => 'GET', 'permission_callback' => GZ_Auth::admin(), 'callback' => function () { return GZ_Store::files(); }));
        register_rest_route('growzen/v1', '/files', array('methods' => 'POST', 'permission_callback' => GZ_Auth::admin(), 'callback' => function ($req) {
            $cur = GZ_Store::files();
            $before = $cur;
            foreach (array('robots_append', 'llms_txt') as $k) {
                $v = $req->get_param($k);
                if ($v !== null) { $cur[$k] = trim(wp_strip_all_tags((string) $v)); }
            }
            update_option(GZ_Store::OPT_FILES, $cur, false);
            return $cur + array('before' => $before);
        }));
        register_rest_route('growzen/v1', '/schema', array('methods' => 'GET', 'permission_callback' => GZ_Auth::admin(), 'callback' => function () { return GZ_Store::site_schema(); }));
        register_rest_route('growzen/v1', '/schema', array('methods' => 'POST', 'permission_callback' => GZ_Auth::admin(), 'callback' => function ($req) {
            $before = GZ_Store::site_schema();
            $nodes = array();
            $in = $req->get_param('nodes');
            if (is_array($in)) { foreach (array_slice($in, 0, 10) as $n) { if (is_array($n) && !empty($n['@type'])) { $nodes[] = $n; } } }
            update_option(GZ_Store::OPT_SCHEMA, array('nodes' => $nodes), false);
            return array('nodes' => $nodes, 'before' => $before);
        }));
    }
}
