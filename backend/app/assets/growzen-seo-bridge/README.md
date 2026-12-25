# GrowZen SEO Bridge 2.0

A WordPress plugin that lets the GrowZen automation make whole-site changes, safely and undoably, through a logged-in editor (an application password).
Everything is stored in WordPress options and post meta; removing the plugin leaves the site as WordPress had it (saved SEO titles stay in Rank Math / Yoast fields).

## Structure
```
mu-loader/growzen-seo-bridge-loader.php   mu-plugins loader (copy it beside the folder only for a must-use install)
growzen-seo-bridge/
  growzen-seo-bridge.php              plugin header, version, loads everything
  includes/
    class-gz-store.php                options, post meta and shared helpers
    class-gz-auth.php                 permission callbacks (editor / administrator)
    rest/                             one class per endpoint group (namespace growzen/v1)
      class-gz-rest-ping.php          GET  /ping                      version + features
      class-gz-rest-seo.php           GET/POST /seo?url=              title, description, focus keyword, head values
      class-gz-rest-ledger.php        GET/POST /ledger                the record of what GrowZen changed
      class-gz-rest-settings.php      GET/POST /settings   (admin)    security headers, redirects
      class-gz-rest-content.php       GET /pages, GET/POST /content, POST /content/undo   page text
      class-gz-rest-answers.php       GET/POST /answers?url=          direct answer + FAQ for AI search
      class-gz-rest-media.php         GET/POST /media                 image alt text
      class-gz-rest-site.php          GET/POST /files, /schema (admin) robots.txt lines, llms.txt, site-wide schema
    front/                            what visitors and crawlers see
      class-gz-front-head.php         title, description, canonical, share tags, JSON-LD
      class-gz-front-site.php         headers, redirects, robots.txt, /llms.txt
      class-gz-front-answers.php      answer + FAQ block with FAQPage markup
```
Add a feature: create `rest/class-gz-rest-<name>.php` with a `register()`, require it in the main file, add its name to `GZ_Store::features()`, and a method in `backend/app/services/wp_bridge.py`.

## Safety rules
- Page-level routes need `edit_pages`; site-wide routes need `manage_options`.
- Content edits are exact: `replace` must match once; blocks are wrapped in markers; the last 5 states are kept (`POST /content/undo`).
- Content-Security-Policy is never set automatically.
