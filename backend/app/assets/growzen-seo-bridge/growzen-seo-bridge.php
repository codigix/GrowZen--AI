<?php
/**
 * Plugin Name: GrowZen SEO Bridge
 * Description: Lets the GrowZen platform make whole-site SEO, AEO and GEO changes on this WordPress site through a logged-in editor (an application password): page titles, descriptions, head tags and structured data, page text, answers and FAQ blocks, image descriptions, robots.txt / llms.txt, redirects and security headers. Every change can be read back and undone.
 * Version: 2.0
 * Requires at least: 5.6
 * Requires PHP: 7.4
 * Author: GrowZen
 * License: GPL-2.0-or-later
 *
 * Install: Plugins > Add New > Upload Plugin > choose growzen-seo-bridge.zip > Activate.
 * Or (must-use) copy the folder growzen-seo-bridge and mu-loader/growzen-seo-bridge-loader.php into wp-content/mu-plugins/ side by side.
 */
if (!defined('ABSPATH')) { exit; }
if (defined('GROWZEN_BRIDGE_VERSION')) { return; } // already loaded (plugin and mu-plugin copies together)

define('GROWZEN_BRIDGE_VERSION', '2.0');
define('GROWZEN_BRIDGE_DIR', plugin_dir_path(__FILE__));

require_once GROWZEN_BRIDGE_DIR . 'includes/class-gz-store.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/class-gz-auth.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/rest/class-gz-rest-ping.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/rest/class-gz-rest-seo.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/rest/class-gz-rest-ledger.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/rest/class-gz-rest-settings.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/rest/class-gz-rest-content.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/rest/class-gz-rest-answers.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/rest/class-gz-rest-media.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/rest/class-gz-rest-site.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/front/class-gz-front-head.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/front/class-gz-front-site.php';
require_once GROWZEN_BRIDGE_DIR . 'includes/front/class-gz-front-answers.php';

add_action('rest_api_init', function () {
    GZ_Rest_Ping::register();
    GZ_Rest_Seo::register();
    GZ_Rest_Ledger::register();
    GZ_Rest_Settings::register();
    GZ_Rest_Content::register();
    GZ_Rest_Answers::register();
    GZ_Rest_Media::register();
    GZ_Rest_Site::register();
});
GZ_Front_Head::boot();
GZ_Front_Site::boot();
GZ_Front_Answers::boot();
