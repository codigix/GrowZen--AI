<?php
if (!defined('ABSPATH')) { exit; }

/** GET/POST /ledger: the record of what GrowZen changed on this site. It lives on the site, so it moves with it. */
class GZ_Rest_Ledger {
    public static function register() {
        register_rest_route('growzen/v1', '/ledger', array('methods' => 'GET', 'permission_callback' => GZ_Auth::editor(), 'callback' => function () {
            return GZ_Store::ledger();
        }));
        register_rest_route('growzen/v1', '/ledger', array('methods' => 'POST', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $d = $req->get_json_params();
            if (!is_array($d) || !isset($d['changes']) || !is_array($d['changes'])) { return new WP_Error('bad_ledger', 'Not a ledger.', array('status' => 400)); }
            update_option(GZ_Store::OPT_LEDGER, wp_json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), false);
            return array('ok' => true, 'count' => count($d['changes']));
        }));
    }
}
