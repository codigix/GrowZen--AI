<?php
if (!defined('ABSPATH')) { exit; }

/** Shows a page's saved direct answer and questions at the end of its content, with FAQPage markup. Styled by the theme; the section carries the class "growzen-answers". */
class GZ_Front_Answers {
    public static function boot() {
        add_filter('the_content', array(__CLASS__, 'append'), 20);
    }

    public static function append($content) {
        if (!is_singular() || !in_the_loop() || !is_main_query()) { return $content; }
        $a = get_post_meta(get_the_ID(), GZ_Store::META_ANSWERS, true);
        if (!is_array($a) || (empty($a['answer']) && empty($a['faq']))) { return $content; }
        $h = '<section class="growzen-answers" aria-label="Quick answers">';
        if (!empty($a['answer'])) { $h .= '<p><strong>In short: </strong>' . esc_html($a['answer']) . '</p>'; }
        $ld = null;
        if (!empty($a['faq']) && is_array($a['faq'])) {
            $h .= '<h2>Common questions</h2>';
            $ents = array();
            foreach ($a['faq'] as $f) {
                $h .= '<details><summary><h3 style="display:inline">' . esc_html($f['q']) . '</h3></summary><p>' . esc_html($f['a']) . '</p></details>';
                $ents[] = array('@type' => 'Question', 'name' => $f['q'], 'acceptedAnswer' => array('@type' => 'Answer', 'text' => $f['a']));
            }
            $ld = array('@context' => 'https://schema.org', '@type' => 'FAQPage', 'mainEntity' => $ents);
        }
        if (!empty($a['updated'])) { $h .= '<p><small>Last updated <time datetime="' . esc_attr($a['updated']) . '">' . esc_html($a['updated']) . '</time></small></p>'; }
        if ($ld) { $h .= '<script type="application/ld+json" data-growzen="faq">' . GZ_Store::json_script($ld) . '</script>'; }
        return $content . $h . '</section>';
    }
}
