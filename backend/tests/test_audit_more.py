"""The extra audit checks (audit_more): what is read from a page, the site probes, and how they are scored."""
from app.services import audit_more as am, crawler, seo_categories as sc

HTML = """<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Hello world agency page title ok</title>
<meta name="description" content="A description that is long enough to count as a real description for this page, about seventy chars.">
<link rel="canonical" href="http://x.test/"><script src="https://cdn.x/jquery.js"></script><script src="https://cdn.y/jquery.min.js"></script>
<script type="application/ld+json">{"@type":"LocalBusiness","name":"X"}</script></head>
<body><h1>Hello world agency page title ok</h1><ul><span>bad</span></ul><li>stray</li>
<a href="https:/oops">x</a><a href="#nowhere">y</a><a onclick="window.location='/x'">z</a><a href="tel:12">c</a>
<img src="/IMG_1234.jpg" alt="image"><p>""" + ("word " * 120) + """&copy; 2019 X</p></body></html>"""


def test_page_facts_are_read_from_the_html():
    p = crawler.analyse_html("https://x.test/", 200, HTML)
    assert p["canonical_scheme_mismatch"] and p["list_bad"] == 2 and p["href_malformed"] == 1 and p["href_fragment_broken"] == 1
    assert p["href_onclick"] == 1 and p["alt_poor"] == 1 and p["filename_poor"] == 1 and p["duplicate_libs"] == ["jquery"]
    assert p["schema_required_missing"] == ["LocalBusiness: missing address"] and "LocalBusiness" in p["schema_no_id"]
    assert p["copyright_year"] == 2019 and p["doctype"] and p["charset"] and p["href_contact_invalid"] == 1
    assert p["headings"]["h1"] == ["Hello world agency page title ok"]


def test_bad_json_ld_is_counted_not_ignored():
    p = crawler.analyse_html("https://x.test/", 200, '<html><head><title>t</title><script type="application/ld+json">{oops</script></head><body>x</body></html>')
    assert p["jsonld_invalid"] == 1


def test_image_size_from_file_headers():
    import struct
    png = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + struct.pack(">II", 400, 135)
    assert am.image_size(png) == (400, 135)
    assert am.image_size(b"GIF89a" + struct.pack("<HH", 600, 315)) == (600, 315)
    assert am.image_size(b"not an image") is None


def test_robots_and_sitemap_facts():
    r = am.robots_facts("User-agent: *\nDisallow: /wp-includes/\nCrawl-delay: 5\nContent-Signal: ai-train=no\n")
    assert r == {"robots_assets_ok": False, "crawl_delay_ok": False, "content_signal": True}
    assert am.robots_facts("User-agent: *\nDisallow: /admin/\n")["robots_assets_ok"] is True
    xml = "".join(f"<url><loc>https://x.test/p{i}</loc><lastmod>2026-01-01</lastmod></url>" for i in range(12)) + "<url><loc>https://other.test/a</loc></url>"
    st = am.sitemap_stats([(xml, len(xml))], "x.test")
    assert st["urls"] == 13 and st["foreign_hosts"] == 1 and st["same_date"] and st["lastmod_share"] == 0.92


def test_reading_level_needs_enough_text():
    assert am.flesch("Short text.") is None
    easy = "The cat sat on the mat. " * 40
    assert am.flesch(easy) > 80


def test_new_categories_are_scored_named_and_counted():
    p = crawler.analyse_html("https://x.test/", 200, HTML.replace("http://x.test/", "https://x.test/"))
    p |= {"depth": 0, "inbound": 1, "internal_out": 1, "elapsed_ms": 10, "sec": {}, "hx": {"coop": False, "permissions": False, "xfo": True}, "encoding": "gzip"}
    out = sc.categorise({"start_url": "https://x.test/", "https": True, "pages": [p], "files": [], "sitemap": True})
    assert len(out["categories"]) == 20 and out["checks"] > 200
    by = {c["key"]: c for c in out["categories"]}
    links = {c["name"]: c for c in by["links"]["checks"]}
    assert links["Malformed Link Addresses"]["status"] == "fail" and links["Malformed Link Addresses"]["gain"] > 0
    assert any(x["name"] == "CSP Strength Against XSS" for x in by["security"]["not_measured"])
    # probes that did not run are "not measured", never a pass
    assert {c["name"]: c["status"] for c in by["technical"]["checks"]}["WWW Redirect"] == "na"
    assert by["js"]["counts"]["na"] >= 7
    assert out["totals"]["na"] == sum(c["counts"]["na"] for c in out["categories"])


def test_a_page_without_the_new_facts_never_crashes_a_check():
    old = {"url": "https://ok.example/", "status": 200, "title": "t" * 40, "title_length": 40, "meta_description": "d" * 100, "meta_description_length": 100, "h1_count": 1, "h2_count": 1, "word_count": 400,
           "canonical": "https://ok.example/", "noindex": False, "has_viewport": True, "images": 0, "images_missing_alt": 0, "schema_types": ["WebSite"], "lang": "en", "depth": 0, "inbound": 1, "internal_out": 3,
           "sec": {}, "elapsed_ms": 10, "frameable": True}
    out = sc.categorise({"start_url": "https://ok.example/", "https": True, "pages": [old]})
    assert out["checks"] > 150
