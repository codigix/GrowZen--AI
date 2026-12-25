<?php
if (!defined('ABSPATH')) { exit; }

/**
 * Page text. GET /pages lists the public pages and posts, GET /content reads one, POST /content changes it with exact operations, POST /content/undo puts the last state back.
 * Operations (applied in order, all or nothing):
 *   {"op":"replace","old":"exact text","new":"text"}      the old text must be in the page exactly once
 *   {"op":"append_block","id":"faq","html":"<section>"}   a block added at the end, wrapped in markers; the same id replaces its earlier block
 *   {"op":"remove_block","id":"faq"}                       takes that block out again
 * Every change keeps the previous content in post meta (the last 5) so it can be undone, and WordPress keeps its own revision too.
 */
class GZ_Rest_Content {
    public static function register() {
        register_rest_route('growzen/v1', '/pages', array('methods' => 'GET', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $type = $req->get_param('post_type') === 'post' ? 'post' : 'page';
            $per = max(1, min(100, (int) ($req->get_param('per_page') ?: 50)));
            $q = new WP_Query(array('post_type' => $type, 'post_status' => 'publish', 'posts_per_page' => $per, 'paged' => max(1, (int) ($req->get_param('page') ?: 1)), 'orderby' => 'modified', 'order' => 'DESC', 'no_found_rows' => false));
            $rows = array();
            foreach ($q->posts as $p) {
                $rows[] = array('id' => $p->ID, 'url' => get_permalink($p), 'title' => get_the_title($p), 'type' => $p->post_type, 'modified' => $p->post_modified_gmt, 'words' => str_word_count(wp_strip_all_tags($p->post_content)));
            }
            return array('total' => (int) $q->found_posts, 'pages' => $rows);
        }));
        register_rest_route('growzen/v1', '/content', array('methods' => 'GET', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $post = GZ_Store::editable_post($req->get_param('url'));
            if (!$post) { return GZ_Store::not_found(); }
            return self::describe($post);
        }));
        register_rest_route('growzen/v1', '/content', array('methods' => 'POST', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $post = GZ_Store::editable_post($req->get_param('url'));
            if (!$post) { return GZ_Store::not_found(); }
            $ops = $req->get_param('ops');
            if (!is_array($ops) || !$ops) { return new WP_Error('no_ops', 'Send "ops": a list of operations.', array('status' => 400)); }
            $new = $post->post_content;
            foreach ($ops as $i => $op) {
                $new = self::apply_op($new, is_array($op) ? $op : array());
                if (is_wp_error($new)) { $new->add_data(array('status' => 422, 'op' => $i)); return $new; }
            }
            if ($new === $post->post_content) { return array('id' => $post->ID, 'changed' => false) + self::describe($post); }
            self::backup($post);
            $r = wp_update_post(wp_slash(array('ID' => $post->ID, 'post_content' => $new)), true);
            if (is_wp_error($r)) { return $r; }
            return array('changed' => true) + self::describe(get_post($post->ID));
        }));
        register_rest_route('growzen/v1', '/content/undo', array('methods' => 'POST', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $post = GZ_Store::editable_post($req->get_param('url'));
            if (!$post) { return GZ_Store::not_found(); }
            $b = get_post_meta($post->ID, GZ_Store::META_BACKUP, true);
            if (!is_array($b) || !$b) { return new WP_Error('nothing_to_undo', 'GrowZen has no earlier copy of this page.', array('status' => 409)); }
            $last = array_pop($b);
            $r = wp_update_post(wp_slash(array('ID' => $post->ID, 'post_content' => $last['content'])), true);
            if (is_wp_error($r)) { return $r; }
            update_post_meta($post->ID, GZ_Store::META_BACKUP, $b);
            return array('undone' => true, 'restored_from' => $last['at']) + self::describe(get_post($post->ID));
        }));
    }

    private static function describe($post) {
        $text = $post->post_content;
        preg_match_all('/<h([1-6])[^>]*>(.*?)<\/h\1>/is', $text, $m, PREG_SET_ORDER);
        $heads = array();
        foreach ($m as $h) { $heads[] = array('level' => (int) $h[1], 'text' => trim(wp_strip_all_tags($h[2]))); }
        return array('id' => $post->ID, 'url' => get_permalink($post), 'type' => $post->post_type, 'status' => $post->post_status, 'title' => get_the_title($post), 'slug' => $post->post_name,
            'modified' => $post->post_modified_gmt, 'words' => str_word_count(wp_strip_all_tags($text)), 'headings' => $heads, 'content' => $text,
            'blocks' => self::block_ids($text), 'page_builder' => (bool) (get_post_meta($post->ID, '_elementor_data', true) || strpos($text, 'et_pb_') !== false || strpos($text, '[vc_') !== false));
    }

    private static function block_ids($text) {
        preg_match_all('/<!-- growzen:block ([a-z0-9_-]+) -->/i', $text, $m);
        return array_values(array_unique($m[1]));
    }

    private static function backup($post) {
        $b = get_post_meta($post->ID, GZ_Store::META_BACKUP, true);
        $b = is_array($b) ? $b : array();
        $b[] = array('at' => gmdate('c'), 'content' => $post->post_content);
        update_post_meta($post->ID, GZ_Store::META_BACKUP, array_slice($b, -5));
    }

    private static function marked($id, $html) {
        return "\n<!-- growzen:block $id -->\n" . $html . "\n<!-- /growzen:block $id -->\n";
    }
    private static function strip_block($text, $id) {
        return preg_replace('/\n?<!-- growzen:block ' . preg_quote($id, '/') . ' -->.*?<!-- \/growzen:block ' . preg_quote($id, '/') . ' -->\n?/s', '', $text);
    }

    private static function apply_op($text, $op) {
        $kind = isset($op['op']) ? $op['op'] : '';
        if ($kind === 'replace') {
            $old = isset($op['old']) ? (string) $op['old'] : ''; $new = isset($op['new']) ? (string) $op['new'] : '';
            if ($old === '' || $old === $new) { return new WP_Error('bad_op', 'replace needs different "old" and "new" text.'); }
            if (substr_count($text, $old) !== 1) { return new WP_Error('not_once', 'The old text is not in the page exactly once (found ' . substr_count($text, $old) . ').'); }
            return str_replace($old, wp_kses_post($new), $text);
        }
        $id = isset($op['id']) ? sanitize_key($op['id']) : '';
        if (!$id) { return new WP_Error('bad_op', 'This operation needs an "id".'); }
        if ($kind === 'append_block') {
            $html = isset($op['html']) ? wp_kses_post((string) $op['html']) : '';
            if (trim($html) === '') { return new WP_Error('bad_op', 'append_block needs "html".'); }
            return rtrim(self::strip_block($text, $id)) . "\n" . self::marked($id, $html);
        }
        if ($kind === 'remove_block') { return self::strip_block($text, $id); }
        return new WP_Error('bad_op', 'Unknown operation "' . $kind . '".');
    }
}
