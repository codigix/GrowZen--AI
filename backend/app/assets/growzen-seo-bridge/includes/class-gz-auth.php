<?php
if (!defined('ABSPATH')) { exit; }

/** Who may call the bridge: editors for page-level work, administrators for site-wide work. */
class GZ_Auth {
    public static function editor() { return function () { return current_user_can('edit_pages'); }; }
    public static function admin() { return function () { return current_user_can('manage_options'); }; }
}
