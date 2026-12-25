<?php
/**
 * Plugin Name: GrowZen SEO Bridge (loader)
 * Description: For wp-content/mu-plugins/: loads the growzen-seo-bridge folder that sits beside this file.
 */
if (!defined('ABSPATH')) { exit; }
$gz_main = __DIR__ . '/growzen-seo-bridge/growzen-seo-bridge.php';
if (file_exists($gz_main)) { require_once $gz_main; }
