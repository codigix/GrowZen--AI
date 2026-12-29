"""Hosted platforms: Shopify addresses, and where to paste a change on a builder."""
import pytest

from app.services import site_changes as sc


def test_shopify_addresses_are_read_and_the_home_page_is_not_editable():
    assert sc.shopify_target("https://s.example/pages/about-us") == ("page", "about-us", None)
    assert sc.shopify_target("https://s.example/collections/sarees") == ("collection", "sarees", None)
    assert sc.shopify_target("https://s.example/blogs/news/first-post") == ("article", "first-post", "news")
    with pytest.raises(sc.NotEditable):
        sc.shopify_target("https://s.example/")


def test_builders_get_the_menu_path_and_code_sites_do_not():
    assert "SEO basics" in sc.paste_where("wix", "https://a.example/about-us") and "About Us" in sc.paste_where("wix", "https://a.example/about-us")
    assert "Search engine listing" in sc.paste_where("shopify", "https://a.example/pages/faq")
    assert sc.paste_where("nextjs", "https://a.example/x") == "" and sc.paste_where("wordpress", "https://a.example/x") == ""


from types import SimpleNamespace  # noqa: E402


def _ch(title="Best SEO Services in Pune"):
    return SimpleNamespace(url="https://a.example/seo", fields={"title": title})


def _live(**k):
    base = {"html": "<html><body>" + "word " * 120 + "</body></html>", "title": "Old title", "headers": {}, "final_url": "https://a.example/seo", "status": 200}
    return {**base, **k}


def test_stale_page_causes_are_named():
    assert sc.stale_reason(_ch(), _live(), 0.3) is None  # the deploy may still be building
    assert "redirects to https://a.example/new" in sc.stale_reason(_ch(), _live(final_url="https://a.example/new"), 5)
    assert "drawn in the browser" in sc.stale_reason(_ch(), _live(html='<div id="root"></div><script src="/a.js"></script>'), 5)
    assert "cache" in sc.stale_reason(_ch(), _live(headers={"x-vercel-cache": "HIT"}), 5)
    assert "cache" in sc.stale_reason(_ch(), _live(headers={"age": "4000"}), 5)
    assert "appends" in sc.stale_reason(_ch(), _live(title="Best SEO Services in Pune | Acme Ltd"), 5)
    assert "deploy" in sc.stale_reason(_ch(), _live(), 5)
