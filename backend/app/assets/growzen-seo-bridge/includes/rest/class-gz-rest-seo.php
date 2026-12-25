<?php
if (!defined('ABSPATH')) { exit; }

/** GET/POST /seo?url=: a page's SEO title, description, focus keyword and extra head values. */
class GZ_Rest_Seo {
    public static function register() {
        register_rest_route('growzen/v1', '/seo', array('methods' => 'GET', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $id = GZ_Store::post_id(esc_url_raw($req->get_param('url')));
            if (!$id) { return new WP_Error('not_found', 'No page at that address.', array('status' => 404)); }
            return array('id' => $id) + GZ_Store::seo_read($id);
        }));
        register_rest_route('growzen/v1', '/seo', array('methods' => 'POST', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $post = GZ_Store::editable_post($req->get_param('url'));
            if (!$post) { return GZ_Store::not_found(); }
            $id = $post->ID;
            $title = $req->get_param('title'); $desc = $req->get_param('description'); $kw = $req->get_param('focus_keyword');
            if ($title !== null) { $t = sanitize_text_field($title); foreach (array('rank_math_title', '_yoast_wpseo_title', '_growzen_seo_title') as $k) { update_post_meta($id, $k, $t); } }
            if ($desc !== null) { $d = sanitize_textarea_field($desc); foreach (array('rank_math_description', '_yoast_wpseo_metadesc', '_growzen_seo_description') as $k) { update_post_meta($id, $k, $d); } }
            if ($kw !== null) { $f = sanitize_text_field($kw); update_post_meta($id, 'rank_math_focus_keyword', $f); update_post_meta($id, '_yoast_wpseo_focuskw', $f); }
            $head = $req->get_param('head');
            if (is_array($head)) { update_post_meta($id, '_growzen_head', wp_slash(wp_json_encode(array_merge(GZ_Store::head($id), GZ_Store::clean_head($head))))); }
            return array('id' => $id, 'saved' => true) + GZ_Store::seo_read($id);
        }));
    }
}
