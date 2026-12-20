<?php
/**
 * Plugin Name: GrowZen SEO Bridge
 * Description: Lets the GrowZen platform set a page's SEO title, meta description and focus keyword (Rank Math, Yoast or plain), and read them back. Needs a logged-in user who can edit the page (an application password).
 * Version: 1.0
 * Install: upload this file to wp-content/mu-plugins/ (create the folder if it does not exist), or install it as a normal plugin.
 */
if (!defined('ABSPATH')) { exit; }

function growzen_seo_post_id($url) {
    $id = url_to_postid($url);
    if (!$id && untrailingslashit($url) === untrailingslashit(home_url())) { $id = (int) get_option('page_on_front'); }
    return $id;
}
function growzen_seo_read($id) {
    return array(
        'title' => get_post_meta($id, 'rank_math_title', true) ?: (get_post_meta($id, '_yoast_wpseo_title', true) ?: get_post_meta($id, '_growzen_seo_title', true)),
        'description' => get_post_meta($id, 'rank_math_description', true) ?: (get_post_meta($id, '_yoast_wpseo_metadesc', true) ?: get_post_meta($id, '_growzen_seo_description', true)),
        'focus_keyword' => get_post_meta($id, 'rank_math_focus_keyword', true) ?: get_post_meta($id, '_yoast_wpseo_focuskw', true),
    );
}
add_action('rest_api_init', function () {
    $can = function () { return current_user_can('edit_pages'); };
    register_rest_route('growzen/v1', '/ping', array('methods' => 'GET', 'permission_callback' => $can, 'callback' => function () {
        return array('ok' => true, 'version' => '1.0', 'rank_math' => defined('RANK_MATH_VERSION'), 'yoast' => defined('WPSEO_VERSION'));
    }));
    register_rest_route('growzen/v1', '/seo', array('methods' => 'GET', 'permission_callback' => $can, 'callback' => function ($req) {
        $id = growzen_seo_post_id(esc_url_raw($req->get_param('url')));
        if (!$id) { return new WP_Error('not_found', 'No page at that address.', array('status' => 404)); }
        return array('id' => $id) + growzen_seo_read($id);
    }));
    register_rest_route('growzen/v1', '/seo', array('methods' => 'POST', 'permission_callback' => $can, 'callback' => function ($req) {
        $id = growzen_seo_post_id(esc_url_raw($req->get_param('url')));
        if (!$id || !current_user_can('edit_post', $id)) { return new WP_Error('not_found', 'No editable page at that address.', array('status' => 404)); }
        $title = $req->get_param('title'); $desc = $req->get_param('description'); $kw = $req->get_param('focus_keyword');
        if ($title !== null) { $t = sanitize_text_field($title); foreach (array('rank_math_title', '_yoast_wpseo_title', '_growzen_seo_title') as $k) { update_post_meta($id, $k, $t); } }
        if ($desc !== null) { $d = sanitize_textarea_field($desc); foreach (array('rank_math_description', '_yoast_wpseo_metadesc', '_growzen_seo_description') as $k) { update_post_meta($id, $k, $d); } }
        if ($kw !== null) { $f = sanitize_text_field($kw); update_post_meta($id, 'rank_math_focus_keyword', $f); update_post_meta($id, '_yoast_wpseo_focuskw', $f); }
        return array('id' => $id, 'saved' => true) + growzen_seo_read($id);
    }));
});
/* Sites with no SEO plugin: print the saved title and description. With Rank Math or Yoast active, they print their own tags from the same values. */
add_filter('pre_get_document_title', function ($t) {
    if (defined('RANK_MATH_VERSION') || defined('WPSEO_VERSION') || !is_singular()) { return $t; }
    $v = get_post_meta(get_queried_object_id(), '_growzen_seo_title', true); return $v ? $v : $t;
}, 20);
add_action('wp_head', function () {
    if (defined('RANK_MATH_VERSION') || defined('WPSEO_VERSION') || !is_singular()) { return; }
    $v = get_post_meta(get_queried_object_id(), '_growzen_seo_description', true);
    if ($v) { echo '<meta name="description" content="' . esc_attr($v) . "\">\n"; }
}, 1);
