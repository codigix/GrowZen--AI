<?php
if (!defined('ABSPATH')) { exit; }

/** GET /ping: is the bridge here, which version, and which features it has (the platform checks features, not only the version). */
class GZ_Rest_Ping {
    public static function register() {
        register_rest_route('growzen/v1', '/ping', array('methods' => 'GET', 'permission_callback' => GZ_Auth::editor(), 'callback' => function () {
            return array(
                'ok' => true,
                'version' => GROWZEN_BRIDGE_VERSION,
                'features' => GZ_Store::features(),
                'ledger' => true,
                'rank_math' => defined('RANK_MATH_VERSION'),
                'yoast' => defined('WPSEO_VERSION'),
                'site_settings' => true,
                'wordpress' => get_bloginfo('version'),
                'php' => PHP_VERSION,
                'theme' => wp_get_theme()->get('Name'),
                'home' => home_url(),
                'permalinks' => (string) get_option('permalink_structure'),
                'revisions' => (bool) (defined('WP_POST_REVISIONS') ? WP_POST_REVISIONS : true),
                'can_admin' => current_user_can('manage_options'),
            );
        }));
    }
}
