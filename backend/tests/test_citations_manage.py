"""Listing management: the merged view of the automatic check and manual links, and checking a listing page against the profile."""
from app.services import citation_sites as sites

PAGE_OK = (200, "<html><head><title>Asha Rentals - Pune | Justdial</title></head><body>Asha Rentals, Wagholi Pune. Call 98765 43210</body></html>")
PAGE_OTHER_PHONE = (200, "<html><title>Asha Rentals</title><body>Asha Rentals Pune. Phone 99999 11111</body></html>")
PAGE_OTHER_BUSINESS = (200, "<html><title>Some Other Shop</title><body>Call 98765 43210</body></html>")


def _project(client):
    r = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "phone": "+91 98765 43210", "city": "Pune", "address": "12 MG Road, Pune", "country": "IN", "primary_category": "Clothing rental service"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_checking_a_listing_page_against_the_profile():
    class B:
        name, phone, country = "Asha Rentals", "+91 98765 43210", "IN"
    assert sites.check_listing(B, "https://x.test", PAGE_OK)["status"] == "listed"
    assert sites.check_listing(B, "https://x.test", PAGE_OTHER_PHONE)["status"] == "inconsistent"
    assert sites.check_listing(B, "https://x.test", PAGE_OTHER_BUSINESS)["status"] == "missing"
    assert sites.check_listing(B, "https://x.test", (404, ""))["status"] == "missing"


def test_overview_manual_links_verify_and_remove(client, monkeypatch):
    bid = _project(client)
    base = f"/api/v1/businesses/{bid}/citations"
    ov = client.get(f"{base}/overview").json()
    keys = [d["key"] for d in ov["directories"]]
    assert keys[0] == "google" and "justdial" in keys and "yelp" not in keys  # Indian business: Indian directories, not US ones
    assert ov["nap"]["phone"] == "+91 98765 43210" and ov["summary"]["total"] == len(keys)
    assert next(d for d in ov["directories"] if d["key"] == "justdial")["submit_url"].startswith("https://")
    # Google is managed elsewhere
    assert client.put(f"{base}/listings/google", json={"url": "https://x.in"}).status_code == 400
    # A person adds a link, then it is checked
    assert client.put(f"{base}/listings/justdial", json={"url": "not a link"}).status_code == 422
    assert client.put(f"{base}/listings/justdial", json={"url": "https://www.justdial.com/Pune/Asha-Rentals"}).status_code == 200
    monkeypatch.setattr(sites, "fetch_page", lambda url: PAGE_OK)
    v = client.post(f"{base}/listings/justdial/verify").json()
    assert v["status"] == "listed"
    row = next(d for d in client.get(f"{base}/overview").json()["directories"] if d["key"] == "justdial")
    assert row["status"] == "listed" and row["source"] == "manual" and row["url"].endswith("Asha-Rentals")
    assert client.get(f"{base}/overview").json()["summary"]["listed"] == 1
    # A mismatch is reported, then a manual 'pending' mark, then removal
    monkeypatch.setattr(sites, "fetch_page", lambda url: PAGE_OTHER_PHONE)
    assert client.post(f"{base}/listings/justdial/verify").json()["status"] == "inconsistent"
    assert client.put(f"{base}/listings/sulekha", json={"status": "pending", "note": "Submitted on 12 Nov"}).status_code == 200
    assert next(d for d in client.get(f"{base}/overview").json()["directories"] if d["key"] == "sulekha")["status"] == "pending"
    assert client.post(f"{base}/listings/indiamart/verify").status_code == 422  # nothing to check yet
    assert client.put(f"{base}/listings/sulekha", json={"status": "bogus"}).status_code == 422
    assert client.delete(f"{base}/listings/sulekha").status_code == 204
    assert next(d for d in client.get(f"{base}/overview").json()["directories"] if d["key"] == "sulekha")["status"] == "missing"
    # The page cannot be opened
    def boom(url):
        raise OSError("blocked address")
    monkeypatch.setattr(sites, "fetch_page", boom)
    assert client.post(f"{base}/listings/justdial/verify").status_code == 502


def test_listings_are_private_to_the_owner(client):
    from test_security import login, user
    user("cit1@x.in", "editor")
    user("cit2@x.in", "editor")
    a, _ = login("cit1@x.in")
    o, _ = login("cit2@x.in")
    bid = a.post("/api/v1/businesses", json={"name": "Mine Co"}).json()["id"]
    assert a.get(f"/api/v1/businesses/{bid}/citations/overview").status_code == 200
    assert o.get(f"/api/v1/businesses/{bid}/citations/overview").status_code == 404
    assert o.put(f"/api/v1/businesses/{bid}/citations/listings/justdial", json={"url": "https://x.in/a"}).status_code == 404


def test_short_brand_name_website_and_entities_are_understood_and_ids_are_not_phones():
    class B:
        name, phone, country, website = "Codigix Infotech \u2013 Healthcare Marketing Agency", "070665 56768", "IN", "https://codigix.co"
    insta = (200, '<html><head><title>Codigix (&#064;codigix) &bull; Instagram photos and videos</title>'
                  '<meta property="og:description" content="45 Followers. Codigix (@codigix) on Instagram: Digital Marketing | SEO. codigix.co"></head>'
                  '<body>770804245193579016</body></html>')
    r = sites.check_listing(B, "https://www.instagram.com/codigix", insta)
    assert r["status"] == "listed" and r["found"]["name"].startswith("Codigix (@codigix)") and r["found"]["phone"] is None
    # a directory with the brand name but no phone and no website is not accepted
    r = sites.check_listing(B, "https://www.justdial.com/x", (200, "<title>Codigix</title><body>Codigix Pune</body>"))
    assert r["status"] == "missing"
    # a directory page with the short name and the right phone is listed
    r = sites.check_listing(B, "https://www.justdial.com/x", (200, "<title>Codigix | Justdial</title><body>Codigix Pune 070665 56768</body>"))
    assert r["status"] == "listed"


def test_a_social_profile_with_only_the_brand_name_is_listed_with_a_warning_and_no_stray_phone():
    class B:
        name, phone, country, website = "Codigix Infotech – Healthcare Marketing Agency", "070665 56768", "IN", "https://codigix.co"
    page = (200, "<html><head><title>Codigix (&#064;codigix) &bull; Instagram photos and videos</title></head><body>1054639155</body></html>")
    r = sites.check_listing(B, "https://www.instagram.com/codigix?xtok=abc", page)
    assert r["status"] == "listed" and r["found"]["phone"] is None and "make sure this profile is yours" in r["note"]
    # the same page on a directory is still not accepted
    assert sites.check_listing(B, "https://www.justdial.com/x", page)["status"] == "missing"


def test_a_page_that_cannot_be_read_is_not_reported_missing(client, monkeypatch):
    bid = _project(client)
    base = f"/api/v1/businesses/{bid}/citations"
    link = f"{base}/listings/instagram"
    row = lambda: next(d for d in client.get(f"{base}/overview").json()["directories"] if d["key"] == "instagram")
    client.put(link, json={"url": "https://www.instagram.com/asharentals"})
    for code in (429, 999, 403):
        monkeypatch.setattr(sites, "fetch_page", lambda url, code=code: (code, ""))
        assert client.post(f"{link}/verify").json()["status"] == "unchecked"
    assert row()["status"] == "unchecked" and row()["issues"] == [] and row()["confidence"] == "self_reported"
    # a person confirms it: a later blocked check keeps that
    client.put(link, json={"status": "listed"})
    client.post(f"{link}/verify")
    assert row()["status"] == "listed"
    # a new link starts again
    client.put(link, json={"url": "https://www.instagram.com/other"})
    assert row()["status"] == "unchecked"


def test_dashboard_links_and_sign_in_pages_are_not_judged():
    class B:
        name, phone, country = "Asha Rentals", "+91 98765 43210", "IN"
    assert sites.check_listing(B, "https://www.bing.com/forbusiness/singleEntity?bizid=1", (200, "Search"))["status"] == "unchecked"
    assert sites.check_listing(B, "https://www.instagram.com/x", (200, "<title>Login &bull; Instagram</title>"))["status"] == "unchecked"
    login = (200, "<title>Sign in | IndiaMART Member Login</title><body>+91-96-9696-9696</body>")
    for url in ("https://buyer.indiamart.com/?tabname=profile", "https://www.indiamart.com/login"):
        assert sites.check_listing(B, url, login)["status"] == "unchecked"


def test_account_pages_and_links_of_other_sites_are_never_saved_or_judged(client, monkeypatch):
    bid = _project(client)
    base = f"/api/v1/businesses/{bid}/citations"
    for key, url in (("justdial", "https://www.justdial.com/jd-business?source=77"), ("justdial", "https://www.justdial.com/Free-Listing"), ("apple", "https://business.apple.com/main/preferences/organization"),
                     ("sulekha", "https://www.justdial.com/Pune/Asha-Rentals"), ("facebook", "https://notfacebook.com/asha")):
        assert client.put(f"{base}/listings/{key}", json={"url": url}).status_code == 422, url
    for key, url in (("facebook", "https://m.facebook.com/asha"), ("apple", "https://maps.apple.com/place?auid=1"), ("justdial", "https://jsdl.in/DT-1")):
        assert client.put(f"{base}/listings/{key}", json={"url": url}).status_code == 200, url
    # a link saved before this rule, with an old wrong verdict, is shown as not checked
    from app.db import SessionLocal
    from app.models import Business
    with SessionLocal() as db:
        db.get(Business, bid).citation_listings = {"apple": {"url": "https://business.apple.com/main", "status": "missing", "verified_url": "https://business.apple.com/main", "found": {"phone": "2026-08-21"}}}
        db.commit()
    row = next(d for d in client.get(f"{base}/overview").json()["directories"] if d["key"] == "apple")
    assert row["status"] == "unchecked" and row["account_page"] and row["found"] is None and row["issues"] == []


def test_a_date_on_the_page_is_not_a_phone():
    class B:
        name, phone, country = "Asha Rentals", "+91 98765 43210", "IN"
    r = sites.check_listing(B, "https://x.test", (200, "<title>Asha Rentals</title><body>Asha Rentals, updated 2026-08-21</body>"))
    assert r["status"] == "inconsistent" and r["found"]["phone"] is None


def test_our_own_browser_name_in_the_page_is_not_evidence():
    class Rental:
        name, phone, country, website, address = "Vastra Rental", "9112706604", "IN", "https://vastra.example", None

    class Agency:
        name, phone, country, website, address = "Codigix Infotech", "7066556768", "IN", "https://codigixinfotech.com", None
    page = (200, '<html><head><title>Vastra Rentals</title></head><script>{"user_agent":"Mozilla\\/5.0 (compatible; CodigixSEOAuditBot\\/1.0; +https:\\/\\/codigixinfotech.com)","x":1}</script></html>')
    url = "https://www.facebook.com/profile.php?id=1"
    assert sites.check_listing(Rental, url, page, others=["codigixinfotech.com"])["status"] == "listed"
    assert sites.check_listing(Agency, url, page)["status"] == "missing"


def test_an_account_page_marked_as_correct_is_not_counted_as_a_listing(client):
    from app.db import SessionLocal
    from app.models import Business
    bid = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "city": "Pune"}).json()["id"]
    with SessionLocal() as db:
        db.get(Business, bid).citation_listings = {"apple": {"url": "https://business.apple.com/main/preferences/organization", "status": "listed"}, "linkedin": {"url": "https://www.linkedin.com/in/asha", "status": "listed"}}
        db.commit()
    s = client.get(f"/api/v1/businesses/{bid}/citations/overview").json()["summary"]
    assert (s["listed"], s["verified"], s["told"], s["unchecked"]) == (1, 0, 1, 1)
    part = client.get(f"/api/v1/businesses/{bid}/gbp/local-seo").json()["parts"]["citations"]
    assert part["detail"] == f"0 of {s['total']} listings confirmed, 1 marked correct by you, 1 to check"


def test_a_listing_marked_correct_stays_settled_when_the_site_blocks_the_check(client, monkeypatch):
    from app.db import SessionLocal
    from app.models import Business
    bid = _project(client)
    base = f"/api/v1/businesses/{bid}/citations"
    row = lambda: next(d for d in client.get(f"{base}/overview").json()["directories"] if d["key"] == "justdial")  # noqa: E731
    client.put(f"{base}/listings/justdial", json={"url": "https://www.justdial.com/Pune/Asha-Rentals"})
    monkeypatch.setattr(sites, "fetch_page", lambda url: (999, ""))
    assert client.post(f"{base}/listings/justdial/verify").json()["note"] == sites.NO_AUTO_CHECKS
    assert row()["status"] == "unchecked" and row()["note"] == sites.NO_AUTO_CHECKS
    client.put(f"{base}/listings/justdial", json={"status": "listed", "note": ""})  # "It is correct"
    for again in (f"{base}/listings/justdial/verify", f"{base}/scan"):
        assert client.post(again).status_code == 200
        assert row()["status"] == "listed" and not row()["note"] and row()["confidence"] == "self_reported"
    # a mark whose note was already replaced by the old wording is shown clean too
    with SessionLocal() as db:
        b = db.get(Business, bid)
        b.citation_listings = {"justdial": {**b.citation_listings["justdial"], "note": "The site did not let us read this page (error 999), so we cannot tell. Open the link and compare it yourself."}}
        db.commit()
    assert row()["status"] == "listed" and not row()["note"]
    # a page that can be read and shows something else is still reported
    monkeypatch.setattr(sites, "fetch_page", lambda url: PAGE_OTHER_PHONE)
    client.post(f"{base}/listings/justdial/verify")
    assert row()["status"] == "inconsistent" and row()["note"]


def test_a_site_that_is_down_is_not_said_to_refuse_checks():
    class B:
        name, phone, country = "Asha Rentals", "+91 98765 43210", "IN"
    r = sites.check_listing(B, "https://x.test", (503, ""))
    assert r["status"] == "unchecked" and "503" in r["note"] and r["note"] != sites.NO_AUTO_CHECKS
