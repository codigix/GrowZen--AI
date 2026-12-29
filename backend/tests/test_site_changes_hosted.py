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
