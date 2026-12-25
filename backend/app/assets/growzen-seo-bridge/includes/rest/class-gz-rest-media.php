<?php
if (!defined('ABSPATH')) { exit; }

/** GET /media?missing_alt=1 lists images without a description; POST /media sets the description (alt text) of one image, and returns the old one. */
class GZ_Rest_Media {
    public static function register() {
        register_rest_route('growzen/v1', '/media', array('methods' => 'GET', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $per = max(1, min(100, (int) ($req->get_param('per_page') ?: 50)));
            $args = array('post_type' => 'attachment', 'post_status' => 'inherit', 'post_mime_type' => 'image', 'posts_per_page' => $per, 'paged' => max(1, (int) ($req->get_param('page') ?: 1)));
            if ($req->get_param('missing_alt')) { $args['meta_query'] = array('relation' => 'OR', array('key' => '_wp_attachment_image_alt', 'compare' => 'NOT EXISTS'), array('key' => '_wp_attachment_image_alt', 'value' => '')); }
            $q = new WP_Query($args);
            $rows = array();
            foreach ($q->posts as $p) {
                $rows[] = array('id' => $p->ID, 'url' => wp_get_attachment_url($p->ID), 'file' => basename((string) get_attached_file($p->ID)), 'title' => $p->post_title, 'alt' => (string) get_post_meta($p->ID, '_wp_attachment_image_alt', true), 'used_on' => $p->post_parent ? get_permalink($p->post_parent) : null);
            }
            return array('total' => (int) $q->found_posts, 'images' => $rows);
        }));
        register_rest_route('growzen/v1', '/media', array('methods' => 'POST', 'permission_callback' => GZ_Auth::editor(), 'callback' => function ($req) {
            $id = (int) $req->get_param('id');
            if (!$id) { $id = (int) attachment_url_to_postid(esc_url_raw((string) $req->get_param('url'))); }
            if (!$id || get_post_type($id) !== 'attachment' || !current_user_can('edit_post', $id)) { return new WP_Error('not_found', 'No editable image.', array('status' => 404)); }
            $alt = $req->get_param('alt');
            if ($alt === null) { return new WP_Error('no_alt', 'Send "alt".', array('status' => 400)); }
            $before = (string) get_post_meta($id, '_wp_attachment_image_alt', true);
            update_post_meta($id, '_wp_attachment_image_alt', sanitize_text_field($alt));
            return array('id' => $id, 'saved' => true, 'before' => $before, 'alt' => sanitize_text_field($alt));
        }));
    }
}
