<?php
/**
 * Plugin Name: GrowZen SEO Bridge
 * Description: Lets the GrowZen platform set a page's SEO title, meta description and focus keyword (Rank Math, Yoast or plain), and its canonical address, share tags (Open Graph), Twitter card and structured data (JSON-LD), and read them back. Needs a logged-in user who can edit the page (an application password).
 * Version: 1.2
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
        'head' => growzen_seo_head($id),
    );
}
/* The extra head values GrowZen saved for a page: canonical, og_*, twitter_*, jsonld (a list of schema.org objects). */
function growzen_seo_head($id) {
    $h = json_decode((string) get_post_meta($id, '_growzen_head', true), true);
    return is_array($h) ? $h : array();
}
function growzen_seo_clean_head($in) {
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
add_action('rest_api_init', function () {
    $can = function () { return current_user_can('edit_pages'); };
    register_rest_route('growzen/v1', '/ping', array('methods' => 'GET', 'permission_callback' => $can, 'callback' => function () {
        return array('ok' => true, 'version' => '1.2', 'rank_math' => defined('RANK_MATH_VERSION'), 'yoast' => defined('WPSEO_VERSION'), 'site_settings' => true);
    }));
    /* Site-wide settings (security headers, redirects). Needs an administrator login, because they affect every page. */
    $admin = function () { return current_user_can('manage_options'); };
    register_rest_route('growzen/v1', '/settings', array('methods' => 'GET', 'permission_callback' => $admin, 'callback' => function () {
        return growzen_site_settings();
    }));
    register_rest_route('growzen/v1', '/settings', array('methods' => 'POST', 'permission_callback' => $admin, 'callback' => function ($req) {
        $cur = growzen_site_settings();
        $h = $req->get_param('headers');
        if (is_array($h)) {
            $ok = array_keys(growzen_header_values());
            $cur['headers'] = array_values(array_intersect($ok, array_map('sanitize_key', $h)));
        }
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
        update_option('growzen_site_settings', $cur, false);
        return $cur;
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
        $head = $req->get_param('head');
        if (is_array($head)) { update_post_meta($id, '_growzen_head', wp_slash(wp_json_encode(array_merge(growzen_seo_head($id), growzen_seo_clean_head($head))))); }
        return array('id' => $id, 'saved' => true) + growzen_seo_read($id);
    }));
});
/* Site-wide settings saved by GrowZen: which security headers to send, and redirects from removed pages (path => full address, always 301). */
function growzen_site_settings() {
    $s = get_option('growzen_site_settings');
    return is_array($s) ? $s : array('headers' => array(), 'redirects' => array());
}
/* Safe values only. Content-Security-Policy is left out on purpose: a wrong one breaks the site, so a person sets it. */
function growzen_header_values() {
    return array(
        'hsts' => array('Strict-Transport-Security', 'max-age=31536000'),
        'xfo' => array('X-Frame-Options', 'SAMEORIGIN'),
        'nosniff' => array('X-Content-Type-Options', 'nosniff'),
        'referrer' => array('Referrer-Policy', 'strict-origin-when-cross-origin'),
        'permissions' => array('Permissions-Policy', 'camera=(), microphone=(), payment=()'),
    );
}
add_action('send_headers', function () {
    $s = growzen_site_settings();
    $all = growzen_header_values();
    foreach (($s['headers'] ?? array()) as $k) {
        if (!isset($all[$k])) { continue; }
        if ($k === 'hsts' && !is_ssl()) { continue; }
        header($all[$k][0] . ': ' . $all[$k][1]);
    }
});
add_action('template_redirect', function () {
    $s = growzen_site_settings();
    if (empty($s['redirects']) || !is_array($s['redirects'])) { return; }
    $path = '/' . trim((string) wp_parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH), '/') . '/';
    if (isset($s['redirects'][$path])) { wp_redirect($s['redirects'][$path], 301); exit; }
}, 1);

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

/* The saved head values, printed on the page. Only what GrowZen found missing or wrong was saved, so nothing is printed twice; a canonical replaces the one WordPress, Rank Math or Yoast would print. */
function growzen_seo_page_head() { return is_singular() ? growzen_seo_head(get_queried_object_id()) : array(); }
add_action('wp_head', function () {
    $h = growzen_seo_page_head();
    if (!$h) { return; }
    if (!empty($h['canonical']) && !defined('RANK_MATH_VERSION') && !defined('WPSEO_VERSION')) { remove_action('wp_head', 'rel_canonical'); echo '<link rel="canonical" href="' . esc_url($h['canonical']) . "\">\n"; }
    foreach (array('og_title' => 'og:title', 'og_description' => 'og:description', 'og_type' => 'og:type', 'og_url' => 'og:url', 'og_site_name' => 'og:site_name', 'og_image' => 'og:image') as $k => $p) {
        if (!empty($h[$k])) { echo '<meta property="' . esc_attr($p) . '" content="' . esc_attr($h[$k]) . "\">\n"; }
    }
    foreach (array('twitter_card' => 'twitter:card', 'twitter_title' => 'twitter:title', 'twitter_description' => 'twitter:description', 'twitter_image' => 'twitter:image') as $k => $n) {
        if (!empty($h[$k])) { echo '<meta name="' . esc_attr($n) . '" content="' . esc_attr($h[$k]) . "\">\n"; }
    }
    if (!empty($h['analytics_id'])) {
        $g = esc_attr($h['analytics_id']);
        echo '<script async src="https://www.googletagmanager.com/gtag/js?id=' . $g . "\" data-growzen=\"analytics\"></script>\n";
        echo '<script data-growzen="analytics">window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag("js",new Date());gtag("config","' . $g . "\");</script>\n";
    }
    foreach (($h['jsonld'] ?? array()) as $node) {
        echo '<script type="application/ld+json" data-growzen="schema">' . wp_json_encode($node, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "</script>\n";
    }
}, 2);
add_filter('wpseo_canonical', function ($c) { $h = growzen_seo_page_head(); return !empty($h['canonical']) ? $h['canonical'] : $c; });
add_filter('rank_math/frontend/canonical', function ($c) { $h = growzen_seo_page_head(); return !empty($h['canonical']) ? $h['canonical'] : $c; });
