<?php
if (!defined('ABSPATH')) { exit; }

/**
 * GET/POST /answers?url=: the direct answer and the questions of a page (AEO / GEO). The text is saved on the page; the site then shows it at the end of the page content
 * and adds FAQPage markup (see includes/front/class-gz-front-answers.php). POST with an empty body of "answer" and "faq" removes them.
 */
class GZ_Rest_Answers {
    public static function register() {
        register_rest_route('growzen/v1', '/answers', array('methods' => 'GET', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $post = GZ_Store::editable_post($req->get_param('url'));
            if (!$post) { return GZ_Store::not_found(); }
            $a = get_post_meta($post->ID, GZ_Store::META_ANSWERS, true);
            return array('id' => $post->ID, 'answers' => is_array($a) ? $a : null);
        }));
        register_rest_route('growzen/v1', '/answers', array('methods' => 'POST', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $post = GZ_Store::editable_post($req->get_param('url'));
            if (!$post) { return GZ_Store::not_found(); }
            $before = get_post_meta($post->ID, GZ_Store::META_ANSWERS, true);
            $answer = sanitize_textarea_field((string) $req->get_param('answer'));
            $faq = array();
            $in = $req->get_param('faq');
            if (is_array($in)) {
                foreach (array_slice($in, 0, 8) as $f) {
                    $q = isset($f['q']) ? sanitize_text_field($f['q']) : ''; $a = isset($f['a']) ? sanitize_textarea_field($f['a']) : '';
                    if ($q !== '' && $a !== '') { $faq[] = array('q' => $q, 'a' => $a); }
                }
            }
            if ($answer === '' && !$faq) {
                delete_post_meta($post->ID, GZ_Store::META_ANSWERS);
                return array('id' => $post->ID, 'removed' => true, 'before' => is_array($before) ? $before : null);
            }
            $new = array('answer' => $answer, 'faq' => $faq, 'updated' => gmdate('Y-m-d'));
            update_post_meta($post->ID, GZ_Store::META_ANSWERS, $new);
            return array('id' => $post->ID, 'saved' => true, 'answers' => $new, 'before' => is_array($before) ? $before : null);
        }));
    }
}
