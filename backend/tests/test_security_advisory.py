"""A site on valid HTTPS with no mixed content is not shown as failing security because it lacks hardening headers."""
from app.services import seo_categories as sc


def _page(url="https://ok.example/"):
    from app.services import crawler
    p = crawler.analyse_html(url, 200, "<html lang='en'><head><title>A title that is long enough for the check</title></head><body><h1>Hi</h1><p>text</p></body></html>")
    p |= {"sec": {"hsts": False, "csp": False, "nosniff": False, "referrer": False, "frame": False}, "depth": 0, "inbound": 1, "internal_out": 1, "elapsed_ms": 100, "frameable": True}
    return p


def test_missing_hardening_headers_are_suggestions_not_failures():
    out = sc.categorise({"start_url": "https://ok.example/", "https": True, "pages": [_page(), _page("https://ok.example/a")]})
    sec = next(c for c in out["categories"] if c["key"] == "security")
    headers = [c for c in sec["checks"] if (("security", c["id"]) in sc.ADVISORY)]
    assert headers and all(c["status"] == "warn" for c in headers if c["failing"])
    assert sec["score"] >= 80
    assert all(i["level"] == "info" for i in out["issues"] if i["category"] == "security")


def test_mixed_content_still_fails():
    p = _page(); p["mixed_content"] = 3
    out = sc.categorise({"start_url": "https://ok.example/", "https": True, "pages": [p]})
    sec = next(c for c in out["categories"] if c["key"] == "security")
    assert next(c for c in sec["checks"] if c["id"] == "mixed")["status"] == "fail"
