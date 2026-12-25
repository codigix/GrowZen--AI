<?php
if (!defined('ABSPATH')) { exit; }

/** Everything the bridge keeps, and the small helpers every module shares. Nothing is stored outside WordPress options and post meta. */
class GZ_Store {
    const OPT_SETTINGS = 'growzen_site_settings'; // headers, redirects (kept from bridge 1.x)
    const OPT_LEDGER   = 'growzen_seo_ledger';    // what GrowZen changed, written by the platform
    const OPT_FILES    = 'growzen_site_files';    // robots.txt lines, llms.txt text
    const OPT_SCHEMA   = 'growzen_site_schema';   // site-wide JSON-LD nodes
    const META_ANSWERS = '_growzen_answers';      // per page: direct answer + questions
    const META_BACKUP  = '_growzen_content_backup';

    public static function features() {
        return array('seo', 'head', 'ledger', 'settings', 'content', 'answers', 'media', 'files', 'schema');
    }

    public static function option($name, $default) {
        $v = get_option($name);
        return is_array($v) ? $v : $default;
    }
    public static function settings() { return self::option(self::OPT_SETTINGS, array('headers' => array(), 'redirects' => array())); }
    public static function files() { return self::option(self::OPT_FILES, array('robots_append' => '', 'llms_txt' => '')); }
    public static function site_schema() { return self::option(self::OPT_SCHEMA, array('nodes' => array())); }

    public static function ledger() {
        $d = json_decode((string) get_option(self::OPT_LEDGER, ''), true);
        return is_array($d) ? $d : array('version' => 1, 'host' => '', 'changes' => array());
    }

    /** The post a public address belongs to (the home page included). 0 when there is none. */
    public static function post_id($url) {
        $id = url_to_postid($url);
        if (!$id && untrailingslashit($url) === untrailingslashit(home_url())) { $id = (int) get_option('page_on_front'); }
        return (int) $id;
    }

    public static function editable_post($url) {
        $id = self::post_id(esc_url_raw($url));
        if (!$id || !current_user_can('edit_post', $id)) { return null; }
        return get_post($id);
    }

    public static function not_found() { return new WP_Error('not_found', 'No editable page at that address.', array('status' => 404)); }

    // ---- SEO fields (Rank Math, Yoast or the bridge's own) ----
    public static function head($id) {
        $h = json_decode((string) get_post_meta($id, '_growzen_head', true), true);
        return is_array($h) ? $h : array();
    }
    public static function seo_read($id) {
        return array(
            'title' => get_post_meta($id, 'rank_math_title', true) ?: (get_post_meta($id, '_yoast_wpseo_title', true) ?: get_post_meta($id, '_growzen_seo_title', true)),
            'description' => get_post_meta($id, 'rank_math_description', true) ?: (get_post_meta($id, '_yoast_wpseo_metadesc', true) ?: get_post_meta($id, '_growzen_seo_description', true)),
            'focus_keyword' => get_post_meta($id, 'rank_math_focus_keyword', true) ?: get_post_meta($id, '_yoast_wpseo_focuskw', true),
            'head' => self::head($id),
        );
    }
    public static function clean_head($in) {
        $out = array();
        if (!is_array($in)) { return $out; }
        if (!empty($in['analytics_id']) && preg_match('/^G-[A-Z0-9]{6,}$/', $in['analytics_id'])) { $out['analytics_id'] = $in['analytics_id']; }
        foreach (array('canonical', 'og_url', 'og_image', 'twitter_image') as $k) { if (!empty($in[$k])) { $out[$k] = esc_url_raw($in[$k]); } }
        foreach (array('og_title', 'og_description', 'og_type', 'og_site_name', 'twitter_card', 'twitter_title', 'twitter_description') as $k) { if (!empty($in[$k])) { $out[$k] = sanitize_text_field($in[$k]); } }
        if (!empty($in['jsonld']) && is_array($in['jsonld'])) {
            $out['jsonld'] = array();
            foreach ($in['jsonld'] as $node) { if (is_array($node) && !empty($node['@type'])) { $out['jsonld'][] = $node; } }
        }
        return $out;
    }

    /** A JSON-LD node that is safe inside a <script> tag. */
    public static function json_script($data) {
        return str_replace('</', '<\/', wp_json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    }

    public static function seo_plugin() {
        return defined('RANK_MATH_VERSION') ? 'rank_math' : (defined('WPSEO_VERSION') ? 'yoast' : '');
    }
}
