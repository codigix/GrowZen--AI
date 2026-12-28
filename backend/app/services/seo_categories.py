"""The audit's twelve category scores (Core SEO, Content, Performance, Links, Images, Security, Accessibility, Structured Data, Social, E-E-A-T, URL Structure, AI / GEO Readiness).

Every category is scored from checks made on EVERY page the crawl read, plus a few on the whole site (robots.txt, sitemap, llms.txt, about / contact pages...).
A check's weight says how much it counts; a page-level check counts by the share of pages that fail it. Score = 100 minus the weighted share of failures.
Performance and Accessibility also use Lighthouse's own score for the home page when it is given (half and half), because those cannot be judged from HTML alone.
Pure functions of the crawl result, so they are testable and cost nothing extra to run."""
import re
from typing import Any, Callable
from urllib.parse import urlparse

from . import audit_more

CATEGORIES = [
    ("core", "Core SEO"), ("technical", "Technical SEO"), ("performance", "Performance"), ("links", "Links"), ("images", "Images"), ("security", "Security"), ("crawl", "Crawlability"),
    ("structured", "Structured Data"), ("accessibility", "Accessibility"), ("content", "Content"), ("social", "Social"), ("eeat", "E-E-A-T"), ("url", "URL Structure"), ("mobile", "Mobile"),
    ("i18n", "Internationalization"), ("legal", "Legal Compliance"), ("js", "JavaScript Rendering"), ("redirects", "Redirects"), ("html", "HTML Validation"), ("geo", "AI/GEO Readiness"),
]
LABEL = dict(CATEGORIES)
ABOUT, CONTACT, PRIVACY, TERMS = (re.compile(x, re.I) for x in (r"/(about|who-we-are|our-story|about-us)", r"/(contact|get-in-touch|reach-us|enquir)", r"/(privacy|privacy-policy)", r"/(terms|terms-of-service|terms-and-conditions|tos)"))
# Problems the crawl already reports as their own issues (per page, or once for the site): they count in the scores here but are not listed a second time
COVERED = {("core", "title"), ("core", "title_len"), ("core", "meta"), ("core", "h1"), ("core", "indexable"), ("core", "viewport"), ("core", "status"), ("core", "dup_title"),
           ("core", "sitemap"), ("core", "robots"), ("security", "https"), ("structured", "org"), ("content", "thin"), ("images", "alt")}
# Hardening headers: good practice, not a fault. Security scanners that grade a site "fine" (valid HTTPS, no mixed content) still note them, so here they count for a small part
# of the score and are shown as a suggestion (amber / info), never as a red failure.
ADVISORY = {("security", "hsts"), ("security", "nosniff"), ("security", "csp"), ("security", "referrer"), ("security", "frame"), ("security", "coop"), ("security", "permissions"),
            ("security", "disclosure"), ("security", "sri"), ("security", "proto_rel"), ("security", "blank"), ("performance", "brotli"), ("geo", "agents_md"), ("geo", "mcp"), ("geo", "markdown"), ("geo", "ai_optout")}
ORG = {"Organization", "LocalBusiness", "Corporation", "Store", "Dentist", "MedicalClinic", "Restaurant", "ProfessionalService", "HealthAndBeautyBusiness", "Physician", "BeautySalon"}


def _path(u: str) -> str:
    return urlparse(u).path or "/"


def _inner(p: dict) -> bool:
    return _path(p["url"]) not in ("/", "")


def _article(p: dict) -> bool:
    """A content page (a post or guide): not the home page, with real text."""
    return _inner(p) and p.get("word_count", 0) >= 500


def _has(p: dict, *types: str) -> bool:
    return any(t in types for t in p.get("schema_types") or [])


# Page checks: (category, id, label when failing, weight, applies(p), fails(p), why, where, target, fix)
P: list[tuple] = [
    ("core", "title", "have no title", 3, None, lambda p: not p["title_length"], "The title is the headline Google shows and the strongest on-page signal.", "In <head>: the <title> tag.", "A unique title of 50-60 characters, keyword first.", "Add a unique title to each page."),
    ("core", "title_len", "have a title that is too long or too short", 2, lambda p: p["title_length"] > 0, lambda p: p["title_length"] > 60 or p["title_length"] < 25, "Long titles are cut off in Google; short ones waste the space.", "In <head>: the <title> tag.", "50-60 characters.", "Rewrite the title to 50-60 characters."),
    ("core", "meta", "have no meta description", 2, None, lambda p: not p["meta_description_length"], "Without it Google picks any text, which usually earns fewer clicks.", "In <head>: <meta name=\"description\">.", "150-160 characters with the keyword.", "Write a meta description for each page."),
    ("core", "meta_len", "have a meta description that is too long or too short", 1, lambda p: p["meta_description_length"] > 0, lambda p: p["meta_description_length"] > 165 or p["meta_description_length"] < 70, "Google cuts long descriptions and may ignore very short ones.", "In <head>: <meta name=\"description\">.", "120-160 characters.", "Rewrite the description to 120-160 characters."),
    ("core", "h1", "do not have exactly one H1", 2, None, lambda p: p["h1_count"] != 1, "The H1 tells Google and visitors what the page is about.", "The main heading in the page content.", "One H1 with the main keyword.", "Use exactly one H1 per page."),
    ("core", "canonical", "have no canonical tag", 1.5, None, lambda p: not p.get("canonical"), "Without a canonical, duplicate versions of the page can split its ranking.", "In <head>: <link rel=\"canonical\" href=\"...\">.", "Each page names its own preferred address.", "Add a canonical link to every page."),
    ("core", "indexable", "are blocked from Google (noindex)", 4, None, lambda p: p["noindex"], "Google is told not to show the page in search.", "In <head>: <meta name=\"robots\" content=\"noindex\"> or the page's visibility setting.", "No noindex on pages that should rank.", "Remove noindex from pages that should rank."),
    ("core", "viewport", "have no mobile viewport tag", 1.5, None, lambda p: not p["has_viewport"], "Google ranks the mobile version; without it the page is not mobile friendly.", "In <head> of the template.", "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">", "Add the viewport meta tag."),
    ("core", "lang", "do not declare their language", 1, None, lambda p: not p.get("lang"), "The language helps search engines and browsers serve the page to the right people.", "The <html lang=\"...\"> attribute.", "lang=\"en\" (or the page's language).", "Add a lang attribute to <html>."),
    ("core", "status", "return an error", 4, None, lambda p: p["status"] >= 400, "Visitors and Google get an error instead of the page.", "The page or the redirect rules of the site.", "Every page answers 200 or a 301 to a live page.", "Fix the page or 301-redirect it."),
    ("content", "thin", "are thin (under 300 words)", 3, lambda p: _inner(p), lambda p: p["word_count"] < 300, "Pages with very little text rarely rank and do not answer questions.", "The body text of the page.", "300+ words that answer the customer's questions.", "Add useful, specific content."),
    ("content", "h2", "have no H2 sub-headings", 1.5, lambda p: p["word_count"] >= 300, lambda p: not p["h2_count"], "Sub-headings structure the page for readers and search engines.", "The page content: split it with H2 headings.", "An H2 for each main topic of the page.", "Break the content into sections with H2 headings."),
    ("content", "heading_skip", "skip heading levels (H1 then H3)", 1, None, lambda p: p.get("heading_skips", 0) > 0, "A broken heading order confuses screen readers and search engines.", "The headings in the page content.", "H1, then H2, then H3 in order.", "Fix the order of the headings."),
    ("content", "text_ratio", "have very little text compared to code", 1, lambda p: _inner(p), lambda p: p.get("text_ratio", 100) < 8, "Pages that are mostly code load slowly and give Google little to read.", "The page template and the amount of body text.", "Text at least 10% of the page.", "Add content or remove unused code."),
    ("content", "generic_text", "use vague link text (\"click here\", \"read more\")", 0.5, None, lambda p: p.get("generic_link_text", 0) > 2, "Link text tells Google what the linked page is about.", "The links in the page content.", "Descriptive link text.", "Rewrite vague link text."),
    ("performance", "speed", "answer slowly (over 1.5 s)", 2, None, lambda p: p.get("elapsed_ms", 0) > 1500, "Slow servers hurt rankings and lose visitors.", "Hosting, server caching or the page's database queries.", "The page starts to answer in under 0.8 s.", "Use server caching and faster hosting."),
    ("performance", "compress", "are sent without compression", 1.5, None, lambda p: not p.get("compressed"), "Compression (gzip / brotli) makes the page several times smaller to download.", "The web server or hosting settings.", "gzip or brotli on every page.", "Turn on compression on the server."),
    ("performance", "cache", "have no caching headers", 1, None, lambda p: not p.get("cached"), "Caching lets repeat visits load faster.", "The web server's Cache-Control / ETag headers.", "A Cache-Control header.", "Set caching headers."),
    ("performance", "weight", "have a very large HTML (over 300 KB)", 1, None, lambda p: p.get("html_bytes", 0) > 300_000, "A huge page is slow to download and parse.", "The page template: inline code and repeated blocks.", "Under 150 KB of HTML.", "Move scripts and styles into cached files."),
    ("performance", "scripts", "load many scripts (over 15 files)", 1, None, lambda p: p.get("scripts", 0) > 15, "Every script file delays the page.", "The page template.", "15 script files or fewer.", "Combine or remove scripts."),
    ("links", "orphan", "are not linked from any other page (orphans)", 2, lambda p: _inner(p), lambda p: p.get("inbound", 0) == 0, "Pages nobody links to are hard for Google to find and are given no importance.", "Menus and the content of related pages.", "Every page is linked from at least one other page.", "Link to these pages from related pages."),
    ("links", "depth", "are more than 3 clicks from the home page", 1.5, lambda p: p.get("depth") is not None, lambda p: (p.get("depth") or 0) > 3, "Pages buried deep are crawled less and rank less.", "The menu and internal links.", "Every page within 3 clicks of the home page.", "Link to deep pages from higher-level pages."),
    ("links", "few_links", "link to fewer than 3 other pages", 1, lambda p: p["word_count"] >= 300, lambda p: p.get("internal_out", 0) < 3, "Internal links pass ranking strength and guide visitors on.", "The page content.", "3 or more internal links.", "Add links to related pages."),
    ("links", "empty_links", "have links with no text", 1.5, None, lambda p: p.get("empty_links", 0) > 0, "A link with no text tells neither visitors nor Google where it goes.", "The links in the page (icons, images used as links).", "Every link has text or an aria-label.", "Add text or an aria-label to these links."),
    ("images", "alt", "have images without alt text", 3, lambda p: p["images"] > 0, lambda p: p["images_missing_alt"] > 0, "Images without alt text are invisible to Google images and screen readers.", "Each image's alt attribute (CMS: the image's Alt text field).", "Every image has a short description.", "Add alt text to the images."),
    ("images", "size", "have images without width and height", 1.5, lambda p: p["images"] > 0, lambda p: p.get("images_sized", 0) < p["images"] * 0.7, "Without sizes the page jumps while it loads (layout shift).", "The <img> tags: width and height attributes.", "Width and height on every image.", "Set width and height on images."),
    ("images", "lazy", "do not lazy-load their images", 1, lambda p: p["images"] > 4, lambda p: p.get("images_lazy", 0) == 0, "Lazy loading makes pages with many images load faster.", "The <img> tags: loading=\"lazy\".", "loading=\"lazy\" on images below the top of the page.", "Add loading=\"lazy\" to images below the fold."),
    ("images", "modern", "use no modern image format (WebP / AVIF)", 1, lambda p: p["images"] > 2, lambda p: p.get("images_modern", 0) == 0, "WebP and AVIF are much smaller than JPG and PNG.", "The image files and the media settings.", "WebP or AVIF images.", "Convert images to WebP."),
    ("security", "hsts", "do not send an HSTS header", 0.5, lambda p: p["url"].startswith("https"), lambda p: not p.get("sec", {}).get("hsts"), "HSTS forces browsers to use HTTPS only.", "The web server's response headers: Strict-Transport-Security.", "Strict-Transport-Security on every page.", "Add the HSTS header."),
    ("security", "nosniff", "do not send X-Content-Type-Options", 0.25, None, lambda p: not p.get("sec", {}).get("nosniff"), "It stops browsers from guessing file types, a common attack.", "Response header X-Content-Type-Options.", "X-Content-Type-Options: nosniff", "Add the header."),
    ("security", "csp", "have no Content-Security-Policy", 0.25, None, lambda p: not p.get("sec", {}).get("csp"), "A CSP limits what scripts can run on the page.", "Response header Content-Security-Policy.", "A Content-Security-Policy header.", "Add a CSP header."),
    ("security", "referrer", "have no Referrer-Policy", 0.1, None, lambda p: not p.get("sec", {}).get("referrer"), "It controls how much of the address is passed to other sites.", "Response header Referrer-Policy.", "A Referrer-Policy header.", "Add the header."),
    ("security", "frame", "can be shown inside another site's frame", 0.25, None, lambda p: not p.get("sec", {}).get("frame"), "Other sites can embed the page to trick visitors (clickjacking).", "Response header X-Frame-Options or CSP frame-ancestors.", "X-Frame-Options: SAMEORIGIN", "Add the header."),
    ("security", "mixed", "load some files over plain http (mixed content)", 3, lambda p: p["url"].startswith("https"), lambda p: p.get("mixed_content", 0) > 0, "Browsers block or warn about insecure files on a secure page.", "The src / href links in the page that start with http://.", "Every file loads over https.", "Change http:// links to https://."),
    ("accessibility", "labels", "have form fields without a label", 2, lambda p: True, lambda p: p.get("form_fields_unlabelled", 0) > 0, "Screen readers cannot tell what the field is for.", "The form fields: add a <label> or aria-label.", "Every field has a label.", "Label each form field."),
    ("accessibility", "buttons", "have buttons with no text", 1.5, None, lambda p: p.get("empty_buttons", 0) > 0, "A button with no text is announced as just \"button\".", "The <button> tags: add text or aria-label.", "Every button has a name.", "Name each button."),
    ("accessibility", "landmarks", "have no main / nav / header landmarks", 1.5, lambda p: p["word_count"] >= 100, lambda p: not p.get("landmarks"), "Landmarks let screen reader users jump around the page.", "The page template: <main>, <nav>, <header>, <footer>.", "Landmarks on every page.", "Use the semantic HTML tags."),
    ("accessibility", "iframes", "have iframes without a title", 0.5, None, lambda p: p.get("iframes_untitled", 0) > 0, "Screen readers announce an iframe by its title.", "The <iframe> tags: title attribute.", "A title on every iframe.", "Add titles."),
    ("accessibility", "alt_a11y", "have images without alt text", 2, lambda p: p["images"] > 0, lambda p: p["images_missing_alt"] > 0, "Screen reader users get no description of the image.", "Each image's alt attribute.", "Every image has alt text (empty alt for decoration).", "Add alt text."),
    ("structured", "schema", "have no structured data", 3, None, lambda p: not p.get("schema_types"), "Structured data (JSON-LD) helps Google understand the page and show rich results.", "A JSON-LD <script type=\"application/ld+json\"> in the page.", "Schema that fits the page type.", "Add JSON-LD structured data."),
    ("structured", "breadcrumb", "have no breadcrumb markup", 1, lambda p: _inner(p), lambda p: not _has(p, "BreadcrumbList"), "Breadcrumbs show the page's place in the site in Google.", "JSON-LD BreadcrumbList.", "BreadcrumbList on inner pages.", "Add breadcrumb schema."),
    ("social", "og_title", "have no og:title", 1.5, None, lambda p: not p.get("og_title"), "Social networks use it as the headline of a shared link.", "In <head>: <meta property=\"og:title\">.", "An og:title on every page.", "Add Open Graph tags."),
    ("social", "og_desc", "have no og:description", 1, None, lambda p: not p.get("og_description"), "It is the text under a shared link.", "In <head>: <meta property=\"og:description\">.", "An og:description.", "Add it."),
    ("social", "og_image", "have no og:image", 2, None, lambda p: not p.get("og_image"), "Shared links without an image get far fewer clicks.", "In <head>: <meta property=\"og:image\">.", "A 1200x630 image.", "Add a social share image."),
    ("social", "twitter", "have no Twitter / X card", 1.5, None, lambda p: not p.get("twitter_card"), "It controls how the link looks on X.", "In <head>: <meta name=\"twitter:card\">.", "twitter:card = summary_large_image", "Add the Twitter card tag."),
    ("social", "favicon", "have no favicon", 1, None, lambda p: not p.get("favicon"), "The icon appears in browser tabs and in Google mobile results.", "In <head>: <link rel=\"icon\">.", "A favicon on every page.", "Add a favicon."),
    ("eeat", "author", "show no author on article pages", 2, _article, lambda p: not p.get("author"), "Named authors show real people stand behind the content.", "The article template: an author byline linking to an author page.", "A named author on every article.", "Add an author byline."),
    ("eeat", "dated", "show no date on article pages", 1, _article, lambda p: not p.get("dated"), "Dates show the content is current.", "The article template: <time> and article:published_time.", "A published / updated date.", "Show the date."),
    ("eeat", "sources", "link to no outside source on article pages", 1, _article, lambda p: p.get("external_links", 0) == 0, "Citing trusted sources supports the claims on the page.", "The article content.", "At least one reputable outside link.", "Cite sources."),
    ("url", "len", "have a very long address (over 75 characters)", 1.5, None, lambda p: len(p["url"]) > 75, "Long addresses are cut off in Google and hard to share.", "The page's slug / permalink.", "Under 75 characters.", "Shorten the address."),
    ("url", "case", "have capital letters in the address", 1, None, lambda p: _path(p["url"]) != _path(p["url"]).lower(), "Upper and lower case can create duplicate pages.", "The page's slug.", "All lowercase.", "Use lowercase addresses."),
    ("url", "underscore", "use underscores in the address", 1, None, lambda p: "_" in _path(p["url"]), "Google reads hyphens, not underscores, as word separators.", "The page's slug.", "Hyphens between words.", "Use hyphens."),
    ("url", "params", "have a query string (?...) in the address", 1.5, None, lambda p: bool(urlparse(p["url"]).query), "Parameter addresses create duplicate pages.", "The page's permalink structure.", "Clean addresses without ?...", "Use clean addresses."),
    ("url", "depth", "have an address more than 4 folders deep", 1, None, lambda p: len([x for x in _path(p["url"]).split("/") if x]) > 4, "Deep folders hide the page's importance.", "The page's slug and parent pages.", "4 folders or fewer.", "Flatten the structure."),
    ("geo", "faq", "have a question-and-answer heading", 1.5, _article, lambda p: p.get("question_headings", 0) == 0 and not _has(p, "FAQPage"), "AI assistants quote clear questions with direct answers.", "The article: headings written as questions followed by the answer.", "A question heading and a direct answer.", "Add a short FAQ."),
    ("geo", "lists", "have no lists or tables", 1, _article, lambda p: p.get("lists_tables", 0) == 0, "Lists and tables are easy for AI to quote.", "The article content.", "A list or table where it fits.", "Add a list or table."),
    ("geo", "answer_first", "start with a very short first paragraph", 1, _article, lambda p: p.get("first_paragraph_words", 0) < 15, "AI answers often quote the first paragraph.", "The first paragraph of the article.", "A direct answer in the first paragraph.", "Put the answer first."),
]

# Site checks: (category, id, label when failing, weight, ok(site, pages) -> bool, why, where, target, fix, detail(site, pages) -> str)
S: list[tuple] = [
    ("core", "sitemap", "No XML sitemap found", 2, lambda s, pg: bool(s.get("sitemap")), "A sitemap lists every page for Google.", "/sitemap.xml, named in robots.txt.", "A sitemap submitted in Search Console.", "Publish /sitemap.xml."),
    ("core", "robots", "robots.txt blocks all crawlers", 4, lambda s, pg: not s.get("robots_blocks_all"), "Google cannot read the site.", "/robots.txt.", "No Disallow: / for all crawlers.", "Remove the blanket Disallow."),
    ("links", "broken", "Broken links or pages found", 3, lambda s, pg: not s.get("broken"), "Broken pages frustrate visitors and waste Google's crawl.", "The page or the links to it.", "No broken pages.", "Fix or redirect the broken pages."),
    ("security", "https", "The site is not on HTTPS", 4, lambda s, pg: bool(s.get("https")), "Browsers warn visitors and Google prefers HTTPS.", "The hosting SSL certificate.", "HTTPS everywhere, with http redirecting.", "Install SSL and redirect http to https."),
    ("structured", "org", "No Organization / LocalBusiness structured data", 3, lambda s, pg: any(t in ORG for p in pg for t in p.get("schema_types") or []), "It tells Google who the business is, where, and how to contact it.", "JSON-LD on the home and contact pages.", "Organization or LocalBusiness with name, address and phone.", "Add LocalBusiness JSON-LD."),
    ("structured", "website", "No WebSite structured data", 1, lambda s, pg: any("WebSite" in (p.get("schema_types") or []) for p in pg), "It helps Google show the site name and search box.", "JSON-LD on the home page.", "WebSite schema on the home page.", "Add WebSite JSON-LD."),
    ("eeat", "about", "No About page found", 2, lambda s, pg: any(ABOUT.search(_path(u)) for u in _urls(s, pg)), "People and Google look for who is behind the site.", "A page such as /about.", "An About page that tells who you are.", "Create an About page."),
    ("eeat", "contact", "No Contact page found", 2, lambda s, pg: any(CONTACT.search(_path(u)) for u in _urls(s, pg)), "A real way to reach the business is a trust signal.", "A page such as /contact.", "A Contact page with address, phone and email.", "Create a Contact page."),
    ("eeat", "privacy", "No Privacy Policy page found", 1.5, lambda s, pg: any(PRIVACY.search(_path(u)) for u in _urls(s, pg)), "It is a trust signal and required where data is collected.", "A page such as /privacy-policy.", "A Privacy Policy page linked in the footer.", "Publish a privacy policy."),
    ("eeat", "terms", "No Terms page found", 1, lambda s, pg: any(TERMS.search(_path(u)) for u in _urls(s, pg)), "Terms show a professional, accountable business.", "A page such as /terms.", "A Terms page linked in the footer.", "Publish terms."),
    ("eeat", "contact_info", "No phone number or email shown on the site", 2, lambda s, pg: any(p.get("mentions_contact") for p in pg), "Visible contact details build trust.", "The header, footer and contact page.", "Phone and email on the site.", "Show contact details."),
    ("geo", "llms", "No /llms.txt file for AI assistants", 2, lambda s, pg: bool(s.get("llms_txt")), "llms.txt gives AI assistants a clear summary of the site.", "/llms.txt at the site root.", "A short llms.txt describing the business and key pages.", "Publish /llms.txt."),
    ("geo", "ai_bots", "robots.txt blocks AI crawlers", 3, lambda s, pg: not s.get("ai_bots_blocked"), "Blocked AI crawlers cannot learn from or cite the site.", "/robots.txt.", "AI crawlers allowed.", "Remove the Disallow rules for AI crawlers."),
    ("geo", "faq_schema", "No FAQ / HowTo / Article structured data", 1.5, lambda s, pg: any(_has(p, "FAQPage", "HowTo", "Article", "BlogPosting") for p in pg), "These are the shapes AI assistants quote most.", "JSON-LD on content pages.", "FAQPage / Article schema where it fits.", "Add it to content pages."),
]



# Display names of the checks (shown in the report and the audit view). The extra checks carry their own names in audit_more.
NAME: dict[tuple[str, str], str] = {
    ("core", "title"): "Title Tag Present", ("core", "title_len"): "Title Tag Length", ("core", "meta"): "Meta Description Present", ("core", "meta_len"): "Meta Description Length",
    ("core", "h1"): "Single H1 Tag", ("core", "canonical"): "Canonical URL Present", ("core", "indexable"): "Robots Meta (indexable)", ("core", "viewport"): "Viewport Meta Tag Present",
    ("core", "lang"): "Lang Attribute", ("core", "status"): "Page Status", ("core", "dup_title"): "Unique Title Tags", ("core", "sitemap"): "Sitemap Exists", ("core", "robots"): "Robots.txt Allows Crawling",
    ("content", "thin"): "Word Count", ("content", "h2"): "H2 Sub-headings", ("content", "heading_skip"): "Heading Hierarchy", ("content", "text_ratio"): "Text to HTML Ratio",
    ("content", "generic_text"): "Descriptive Link Text", ("content", "dup_meta"): "Unique Meta Descriptions",
    ("performance", "speed"): "Response Time", ("performance", "compress"): "Text Compression", ("performance", "cache"): "Cache Policy", ("performance", "weight"): "HTML Weight", ("performance", "scripts"): "Script File Count",
    ("links", "orphan"): "No Orphan Pages", ("links", "depth"): "Crawl Depth", ("links", "few_links"): "Internal Links Present", ("links", "empty_links"): "Link Text", ("links", "broken"): "No Broken Links",
    ("images", "alt"): "Image Alt Attribute Present", ("images", "size"): "Image Dimensions", ("images", "lazy"): "Lazy Loading", ("images", "modern"): "Modern Image Formats",
    ("security", "hsts"): "HSTS Header", ("security", "nosniff"): "X-Content-Type-Options", ("security", "csp"): "Content-Security-Policy", ("security", "referrer"): "Referrer-Policy", ("security", "frame"): "X-Frame-Options",
    ("security", "mixed"): "Mixed Content", ("security", "https"): "HTTPS",
    ("accessibility", "labels"): "Form Labels", ("accessibility", "buttons"): "Button Accessible Name", ("accessibility", "landmarks"): "Landmark Regions", ("accessibility", "iframes"): "Frame Titles", ("accessibility", "alt_a11y"): "Image Alt Text (screen readers)",
    ("structured", "schema"): "Structured Data Present", ("structured", "breadcrumb"): "Breadcrumb Schema", ("structured", "org"): "Organization / LocalBusiness Schema", ("structured", "website"): "WebSite Schema",
    ("social", "og_title"): "Open Graph Title", ("social", "og_desc"): "Open Graph Description", ("social", "og_image"): "Open Graph Image", ("social", "twitter"): "Twitter Card", ("social", "favicon"): "Favicon Present",
    ("eeat", "author"): "Author Bylines", ("eeat", "dated"): "Content Dates", ("eeat", "sources"): "External Sources", ("eeat", "about"): "About Page", ("eeat", "contact"): "Contact Page", ("eeat", "privacy"): "Privacy Policy",
    ("eeat", "terms"): "Terms of Service", ("eeat", "contact_info"): "Contact Details Shown",
    ("url", "len"): "URL Length", ("url", "case"): "Uppercase Letters in URL", ("url", "underscore"): "Underscores in URL", ("url", "params"): "URL Parameters", ("url", "depth"): "URL Folder Depth",
    ("geo", "faq"): "Question Headings", ("geo", "lists"): "Lists and Tables", ("geo", "answer_first"): "Answer-First Paragraph", ("geo", "llms"): "llms.txt", ("geo", "ai_bots"): "AI Bot Access", ("geo", "faq_schema"): "FAQ / Article Schema",
}
# Checks no audit of this kind can make from the site alone; always listed so the report says what it did NOT measure (never a guessed pass).
NOT_MEASURED = [
    ("security", "CSP Strength Against XSS", "needs a policy analyser"), ("security", "Trusted Types", "needs a browser test"), ("eeat", "Author Expertise", "cannot be judged from the page"),
    ("technical", "AMP Pairing", "needs the AMP page and its pair"), ("crawl", "Sitemap Hreflang Alternates", "not read from the sitemap yet"), ("accessibility", "Touch Targets", "needs a rendered layout"),
    ("accessibility", "Focus Visible", "needs a rendered layout"), ("geo", "Schema Content Drift", "needs the rendered text compared with the markup"),
]


def _safe(fn: Callable | None) -> Callable | None:
    """A check that cannot be evaluated on a page (a fact missing) counts as passing, never as a crash."""
    if fn is None:
        return None

    def run(*a):
        try:
            return fn(*a)
        except Exception:  # noqa: BLE001
            return False
    return run


for _c in audit_more.PAGE_CHECKS:
    NAME[(_c[0], _c[1])] = _c[2]
    P.append((_c[0], _c[1], _c[3], _c[4], _safe(_c[5]), _safe(_c[6]), *_c[7:]))
for _c in audit_more.SITE_CHECKS:
    NAME[(_c[0], _c[1])] = _c[2]
    S.append((_c[0], _c[1], _c[3], _c[4], _safe(_c[5]), *_c[6:]))
LABEL.update(dict(CATEGORIES))


def _urls(site: dict, pages: list) -> list[str]:
    return [*(p["url"] for p in pages), *(site.get("sitemap_urls") or [])]


def _level(weight: float, share: float) -> str:
    if weight >= 3:
        return "serious" if share >= 0.3 else "warning"
    return "warning" if weight >= 1.5 and share >= 0.3 else "info"


def categorise(site: dict[str, Any], lighthouse: dict[str, int] | None = None) -> dict[str, Any]:
    """{"categories": [{key, label, score, checks: [...]}], "issues": [...], "pages": n} for a crawl result."""
    def _counts(p: dict) -> bool:  # the admin area and pages whose canonical names another address (filters, copies) are not pages Google lists on their own, so they are not scored
        u = (p.get("url") or "").split("#")[0]
        if re.search(r"^https?://[^/]+/(admin|adminlogout)(/|$)", u, re.I):
            return False
        c = (p.get("canonical") or "").split("#")[0].rstrip("/").lower()
        return not c or c == u.rstrip("/").lower()
    pages = [p for p in site.get("pages") or [] if p.get("status") is not None and _counts(p)]
    n = len(pages)
    dup_titles = {t for t in (p["title"] for p in pages if p["title"]) if sum(1 for p in pages if p["title"] == t) > 1}
    dup_meta = {t for t in (p["meta_description"] for p in pages if p["meta_description"]) if sum(1 for p in pages if p["meta_description"] == t) > 1}
    cats: dict[str, list[dict]] = {k: [] for k, _ in CATEGORIES}
    issues: list[dict[str, Any]] = []

    def add(cat: str, cid: str, label: str, weight: float, failing: list[str], total: int, meta: tuple, site_level: bool = False) -> None:
        why, where, target, fix = meta
        share = (len(failing) / total) if total else 0
        status = "ok" if not failing else ("warn" if (cat, cid) in ADVISORY else "fail" if share >= 0.3 or site_level else "warn")
        cats[cat].append({"id": cid, "name": NAME.get((cat, cid)) or label, "label": label, "weight": weight, "failing": len(failing), "total": total, "share": round(share, 3), "status": status, "pages": failing[:25],
                          **({"fix": fix, "why": why, "where": where, "target": target} if failing else {})})
        if failing and (cat, cid) not in COVERED and not (cat == "accessibility" and cid == "alt_a11y"):
            title = label if site_level else f"{len(failing)} of {total} pages {label}"
            issues.append({"code": f"cat:{cat}:{cid}", "area": LABEL[cat], "category": cat, "level": "info" if (cat, cid) in ADVISORY else _level(weight, 1.0 if site_level else share), "title": title, "fix": fix, "why": why, "where": where, "target": target,
                           "count": len(failing), "pages": failing[:50], "url": failing[0] if failing and not site_level else None})

    for cat, cid, label, weight, applies, fails, why, where, target, fix in P:
        pool = [p for p in pages if (applies is None or applies(p))]
        add(cat, cid, label, weight, [p["url"] for p in pool if fails(p)], len(pool), (why, where, target, fix))
    if pages:
        add("core", "dup_title", "share their title with another page", 2, [p["url"] for p in pages if p["title"] in dup_titles], n, ("Pages with the same title compete with each other.", "In <head>: the <title> tag.", "A different title on every page.", "Give every page a unique title."))
        add("content", "dup_meta", "share their meta description with another page", 1.5, [p["url"] for p in pages if p["meta_description"] in dup_meta], n, ("Duplicate descriptions give Google no reason to choose between pages.", "In <head>: the meta description.", "A different description on every page.", "Write a unique description for each page."))
    for cat, cid, label, weight, ok, why, where, target, fix in S:
        if not pages:
            continue
        res = ok(site, pages)
        if res is None:  # the check could not be made (an address would not load, no browser): shown as not measured, never as a pass
            cats[cat].append({"id": cid, "name": NAME.get((cat, cid)) or label, "label": label, "weight": weight, "failing": 0, "total": 0, "share": 0, "status": "na", "pages": []})
            continue
        bad = not res
        add(cat, cid, label, weight, ([site.get("start_url") or ""] if bad else []), 1, (why, where, target, fix), site_level=True)
        if bad and cid == "broken":
            issues[-1]["pages"] = [b["url"] for b in (site.get("broken") or [])][:50]
            issues[-1]["count"] = len(site.get("broken") or [])
            issues[-1]["title"] = f"{len(site.get('broken') or [])} broken pages or links"

    out = []
    for key, label in CATEGORIES:
        checks = cats[key]
        total_w = sum(c["weight"] for c in checks if c["total"])
        crawl_score = round(100 * (1 - sum(c["weight"] * c["share"] for c in checks if c["total"]) / total_w)) if total_w else None
        lh = (lighthouse or {}).get({"performance": "performance", "accessibility": "accessibility"}.get(key, ""))
        score = crawl_score if lh is None or crawl_score is None else round((crawl_score + lh) / 2)
        for c in checks:  # how many points of the category score fixing this check would give
            c["gain"] = round(100 * c["weight"] * c["share"] / total_w, 1) if total_w and c["total"] and c["failing"] else 0
        measured = [c for c in checks if c["status"] != "na"]
        counts = {"fail": sum(1 for c in measured if c["status"] == "fail"), "warn": sum(1 for c in measured if c["status"] == "warn"), "ok": sum(1 for c in measured if c["status"] == "ok"),
                  "na": sum(1 for c in checks if c["status"] == "na") + sum(1 for k, _n, _r in NOT_MEASURED if k == key)}
        out.append({"key": key, "label": label, "score": score, "crawl_score": crawl_score, "lighthouse": lh, "checks": checks, "counts": counts,
                    "not_measured": [{"name": nm, "reason": rs} for k, nm, rs in NOT_MEASURED if k == key] + [{"name": c["name"], "reason": "the address or browser needed did not answer"} for c in checks if c["status"] == "na"]})
    totals = {k: sum(c["counts"][k] for c in out) for k in ("fail", "warn", "ok", "na")}
    return {"categories": out, "issues": issues, "pages": n, "totals": totals, "checks": sum(totals.values())}
