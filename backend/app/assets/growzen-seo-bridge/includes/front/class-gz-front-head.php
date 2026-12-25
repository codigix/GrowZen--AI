<?php
if (!defined('ABSPATH')) { exit; }

/** What the visitor's browser and Google see in a page's head: title, description, canonical, share tags, analytics and structured data. */
class GZ_Front_Head {
    public static function boot() {
        add_filter('pre_get_document_title', array(__CLASS__, 'title'), 20);
        add_action('wp_head', array(__CLASS__, 'description'), 1);
        add_action('wp_head', array(__CLASS__, 'tags'), 2);
        add_action('wp_head', array(__CLASS__, 'site_schema'), 3);
        add_filter('wpseo_canonical', array(__CLASS__, 'canonical'));
        add_filter('rank_math/frontend/canonical', array(__CLASS__, 'canonical'));
    }

    private static function plain() { return !GZ_Store::seo_plugin() && is_singular(); } // with Rank Math or Yoast, their own tags print from the same saved values

    public static function title($t) {
        if (!self::plain()) { return $t; }
        $v = get_post_meta(get_queried_object_id(), '_growzen_seo_title', true);
        return $v ? $v : $t;
    }
    public static function description() {
        if (!self::plain()) { return; }
        $v = get_post_meta(get_queried_object_id(), '_growzen_seo_description', true);
        if ($v) { echo '<meta name="description" content="' . esc_attr($v) . "\">\n"; }
    }
    private static function page_head() { return is_singular() ? GZ_Store::head(get_queried_object_id()) : array(); }
    public static function canonical($c) {
        $h = self::page_head();
        return !empty($h['canonical']) ? $h['canonical'] : $c;
    }
    public static function tags() {
        $h = self::page_head();
        if (!$h) { return; }
        if (!empty($h['canonical']) && !GZ_Store::seo_plugin()) { remove_action('wp_head', 'rel_canonical'); echo '<link rel="canonical" href="' . esc_url($h['canonical']) . "\">\n"; }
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
        foreach ((isset($h['jsonld']) ? $h['jsonld'] : array()) as $node) {
            echo '<script type="application/ld+json" data-growzen="schema">' . GZ_Store::json_script($node) . "</script>\n";
        }
    }
    /** Site-wide structured data (for example LocalBusiness), printed on every page. */
    public static function site_schema() {
        $s = GZ_Store::site_schema();
        foreach ((isset($s['nodes']) ? $s['nodes'] : array()) as $node) {
            echo '<script type="application/ld+json" data-growzen="site-schema">' . GZ_Store::json_script($node) . "</script>\n";
        }
    }
}
