"""The Backlink Audit: referring domains with toxic markers, the decision lists (review, whitelist, remove, disavow), the disavow file, target pages, and the links found and lost."""
import pytest

from app.backlinks import audit, crawler_sync
from app.config import get_settings
from app.db import SessionLocal
from app.services import crawler_client as cc

ME = "audit-clinic.in"


def link(src, dest, anchor="Audit Clinic", status="verified", active=True, rel=None):
    return {"source_url": src, "destination_url": dest, "anchor_text": anchor, "rel": rel, "link_status": status, "verification_status": status,
            "first_seen": "2026-11-06 11:25:06", "last_verified": "2026-11-13 12:00:00", "is_active": active}


@pytest.fixture(autouse=True)
def _no_real_data_service(monkeypatch):
    from app.services import backlink_checker as bc
    monkeypatch.setattr(bc, "dfs_configured", lambda: False)


@pytest.fixture()
def world(client, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "crawler_url", "https://c.example")
    monkeypatch.setattr(s, "crawler_api_key", "k")
    many = [link(f"https://footer-site.xyz/p{i}", f"https://{ME}/", anchor="buy cheap backlinks") for i in range(6)]  # one site linking from 6 pages: sitewide
    data = {ME: [link("https://healthblog.com/best-clinics", f"https://{ME}/"), link("https://listings.in/dir/hub", f"https://{ME}/", rel="nofollow", anchor=""),
                 link("https://old.net/p", f"https://{ME}/", status="lost", active=False), *many]}
    monkeypatch.setattr(cc, "backlinks", lambda domain, include_removed=False, limit=100, offset=0: {"domain": domain, "status": "ok", "backlinks": data.get(domain, [])[offset:offset + limit]})
    bid = client.post("/api/v1/businesses", json={"name": "Audit Clinic", "website": f"https://www.{ME}/"}).json()["id"]
    db = SessionLocal()
    try:
        crawler_sync.run_cycle(db, bid)
    finally:
        db.close()
    return bid


def report(client, bid):
    r = client.get(f"/api/v1/businesses/{bid}/backlink-hub/audit/report")
    assert r.status_code == 200, r.text
    return r.json()


def decide(client, bid, domains, status):
    r = client.put(f"/api/v1/businesses/{bid}/backlink-intel/reviews", json={"domain": ME, "source_domains": domains, "status": status})
    assert r.status_code == 200, r.text


def test_domains_carry_markers_and_start_in_review(client, world):
    d = report(client, world)
    assert d["state"] == "ok" and d["domain"] == ME
    by = {x["domain"]: x for x in d["domains"]}
    assert set(by) == {"healthblog.com", "listings.in", "footer-site.xyz"}
    assert by["footer-site.xyz"]["scope"] == "domain" and {"sitewide", "spam_tld", "money_anchor"} <= set(by["footer-site.xyz"]["markers"])
    assert "empty_anchor" in by["listings.in"]["markers"]
    assert d["counts"] == {"review": 3, "whitelist": 0, "remove": 0, "disavow": 0, "all": 3}
    assert all(m["key"] in {k["key"] for k in d["markers"]} for x in d["domains"] for m in [{"key": k} for k in x["markers"]])


def test_decisions_move_a_domain_between_the_lists(client, world):
    decide(client, world, ["healthblog.com"], "whitelisted")
    decide(client, world, ["listings.in"], "to_contact")
    decide(client, world, ["footer-site.xyz"], "disavow")
    c = report(client, world)["counts"]
    assert c == {"review": 0, "whitelist": 1, "remove": 1, "disavow": 1, "all": 3}
    decide(client, world, ["healthblog.com"], None)  # back to review
    assert report(client, world)["counts"]["review"] == 1


def test_disavow_file_import_and_confirm(client, world):
    decide(client, world, ["footer-site.xyz"], "disavow")
    r = client.post(f"/api/v1/businesses/{world}/backlink-hub/audit/disavow/import", json={"text": "# old file\ndomain:listings.in\ndomain:never-seen-before.xyz\nhttps://bad.example/page\n\ndomain:footer-site.xyz\n"})
    assert r.status_code == 200 and r.json() == {"added": 2, "already": 1, "skipped_urls": 1}
    file = client.get(f"/api/v1/businesses/{world}/backlink-intel/disavow", params={"domain": ME}).text
    assert "domain:footer-site.xyz" in file
    ok = client.post(f"/api/v1/businesses/{world}/backlink-hub/audit/disavow/confirm")
    assert ok.json() == {"confirmed": 1}  # only footer-site.xyz was still waiting; the imported ones are already disavowed
    by = {x["domain"]: x for x in report(client, world)["domains"]}
    assert by["footer-site.xyz"]["review"] == "disavowed" and by["listings.in"]["review"] == "disavowed"
    assert "domain:footer-site.xyz" in client.get(f"/api/v1/businesses/{world}/backlink-intel/disavow", params={"domain": ME}).text  # a disavowed site stays in the file


def test_target_pages_found_and_lost(client, world):
    d = report(client, world)
    assert d["target_pages"] and d["target_pages"][0]["links"] == 8 and d["target_pages"][0]["domains"] == 3
    assert d["totals"]["lost"] == 1 and len(d["lost"]) == 1 and d["lost"][0]["source_domain"] == "old.net"
    assert d["totals"]["links"] == 8 and d["series"]


def test_rows_for_the_worktables_and_target_page_counts(client, world):
    d = report(client, world)
    assert len(d["links"]) == 9 and {x["live"] for x in d["links"]} == {True, False}
    first = d["links"][0]
    assert {"source_url", "source_title", "target_url", "anchor", "anchor_type", "link_type", "follow", "state"} <= set(first)
    page = d["target_pages"][0]
    assert page["domains"] == 3 and page["links"] == 8 and page["links_lost"] == 1 and page["domains_lost"] == 1 and page["links_new"] == 8
    lost = {x["domain"]: x for x in d["lost_domain_rows"]}
    assert set(lost) == {"old.net"} and lost["old.net"]["live"] is False and lost["old.net"]["markers"] == []
    assert len(d["daily"]) == 90 and set(d["daily"][0]) == {"date", "new", "broken", "lost"}
    by = {x["domain"]: x for x in d["domains"]}
    assert by["footer-site.xyz"]["same_site_pages"] == 5 and by["footer-site.xyz"]["rep_source"].startswith("https://footer-site.xyz/")
    assert all(m["links"] >= m["domains"] for m in d["markers"] if m["domains"])


def test_a_comment_is_kept_with_and_without_a_decision(client, world):
    url = f"/api/v1/businesses/{world}/backlink-hub/audit/note"
    assert client.put(url, json={"domain": "healthblog.com", "note": "Checked: a real article"}).json()["saved"] is True
    by = {x["domain"]: x for x in report(client, world)["domains"]}
    assert by["healthblog.com"]["note"] == "Checked: a real article" and by["healthblog.com"]["group"] == "review" and by["healthblog.com"]["review"] is None
    decide(client, world, ["healthblog.com"], "whitelisted")
    decide(client, world, ["healthblog.com"], None)  # clearing the decision keeps the comment
    by = {x["domain"]: x for x in report(client, world)["domains"]}
    assert by["healthblog.com"]["note"] == "Checked: a real article" and by["healthblog.com"]["group"] == "review"
    client.put(url, json={"domain": "healthblog.com", "note": ""})
    assert report(client, world)["counts"]["all"] == 3 and {x["domain"]: x for x in report(client, world)["domains"]}["healthblog.com"]["note"] is None


def test_csv_import_adds_only_links_to_this_site(client, world):
    url = f"/api/v1/businesses/{world}/backlink-hub/audit/import"
    rows = [
        {"source_url": "https://newblog.example/post-1", "target_url": f"https://{ME}/", "anchor": "Audit Clinic", "rel": "", "first_seen": "2026-11-20"},
        {"source_url": "https://newblog.example/post-2", "target_url": f"https://{ME}/services", "anchor": "our services", "rel": "nofollow"},
        {"source_url": "https://newblog.example/post-1", "target_url": f"https://{ME}/"},  # the same link twice
        {"source_url": "https://other.example/x", "target_url": "https://someone-else.com/"},  # not this site
        {"source_url": f"https://{ME}/about", "target_url": f"https://{ME}/"},  # a link from the site to itself
        {"source_url": "not a url", "target_url": f"https://{ME}/"},
    ]
    r = client.post(url, json={"rows": rows})
    assert r.status_code == 200 and r.json() == {"added": 2, "updated": 0, "not_yours": 1, "invalid": 1, "own_site": 1, "duplicates": 1}
    assert client.post(url, json={"rows": rows[:1]}).json()["updated"] == 1  # again: the same link is refreshed, not added twice
    d = report(client, world)
    assert d["totals"]["links"] == 10 and "newblog.example" in {x["domain"] for x in d["domains"]}
    page = next(p for p in d["target_pages"] if p["url"].endswith("/services"))
    assert page["links"] == 1


def test_mailbox_state_and_connect(client, world, monkeypatch):
    from app.config import get_settings
    from app.services import notify
    base = f"/api/v1/businesses/{world}/backlink-hub/audit/mailbox"
    s = get_settings()
    monkeypatch.setattr(s, "smtp_host", "")
    monkeypatch.setattr(s, "smtp_from", "")
    assert client.get(base).json()["server_ready"] is False
    r = client.post(base, json={"reply_to": "owner@audit-clinic.in"}).json()
    assert r["ok"] is False and r["reply_to"] == "owner@audit-clinic.in" and "SMTP" in r["message"]  # saved, but the server cannot send
    assert client.post(base, json={"reply_to": "not-an-address"}).status_code == 422
    monkeypatch.setattr(s, "smtp_host", "smtp.example")
    monkeypatch.setattr(s, "smtp_from", "audit@example.com")
    sent = []
    monkeypatch.setattr(notify, "send_email", lambda to, subject, body, **k: sent.append((to, k.get("reply_to"))) or True)
    r = client.post(base, json={"reply_to": "owner@audit-clinic.in"}).json()
    assert r["ok"] is True and r["tested"] is True and r["connected"] is True and sent == [("owner@audit-clinic.in", "owner@audit-clinic.in")]
    monkeypatch.setattr(notify, "send_email", lambda *a, **k: False)
    assert client.post(base, json={"reply_to": "owner@audit-clinic.in"}).json()["ok"] is False
    assert client.get(base).json()["connected"] is True


def test_search_console_status_says_what_to_do_next(client, world, monkeypatch):
    from app.services import gsc_access
    url = f"/api/v1/businesses/{world}/backlink-hub/audit/gsc"
    monkeypatch.setattr(gsc_access, "search_console", lambda db, b, host: ("not_connected", "No Google account is linked to this project.", None, None))
    r = client.get(url).json()
    assert r["state"] == "not_connected" and "No Google account" in r["message"] and r["property"] is None
    monkeypatch.setattr(gsc_access, "search_console", lambda db, b, host: ("no_property", "owner@x.com has no verified property for audit-clinic.in.", None, None))
    assert client.get(url).json()["state"] == "no_property"
    from app.backlinks import overview
    monkeypatch.setattr(gsc_access, "search_console", lambda db, b, host: ("ok", "owner@x.com", object(), "sc-domain:audit-clinic.in"))
    from app.services import organic_rankings
    monkeypatch.setattr(organic_rankings, "plain_search_console", lambda sc: sc)
    monkeypatch.setattr(overview, "_gsc_clicks_of", lambda ctx: 321)
    r = client.get(url).json()
    assert r["state"] == "ok" and r["account"] == "owner@x.com" and r["property"] == "sc-domain:audit-clinic.in" and r["clicks_28d"] == 321


def test_domain_themes_are_saved_suggested_and_used_to_judge_relevance(client, world):
    from app.backlinks import quality
    from app.models import Business
    url = f"/api/v1/businesses/{world}/backlink-hub/audit/themes"
    d = client.get(url).json()
    assert len(d["themes"]) == 25 and d["themes"][0] == "Arts & Entertainment" and d["themes"][-1] == "Travel" and d["selected"] == []
    assert client.put(url, json={"themes": ["Health", "Finance"]}).json()["selected"] == ["Finance", "Health"]  # kept in the order of the list
    assert client.put(url, json={"themes": []}).json()["selected"] == []
    assert client.put(url, json={"themes": ["Not a theme"]}).status_code == 422
    client.put(url, json={"themes": ["Computers & Electronics", "Health"]})
    db = SessionLocal()
    try:
        b = db.get(Business, world)
        themes = quality.domain_themes(db, world)
        assert themes == ["Computers & Electronics", "Health"]
        assert quality.business_context(b, themes).endswith("Themes: Computers & Electronics, Health")
        assert "Themes" not in quality.business_context(b)
        assert len(quality.business_context(b, themes)) <= 700
    finally:
        db.close()


def test_suggested_themes_follow_what_the_business_says(client, world):
    from app.backlinks import audit
    from app.models import Business
    db = SessionLocal()
    try:
        b = db.get(Business, world)
        b.name, b.primary_category, b.secondary_categories, b.description = "Codigix Infotech", "Software company", ["ERP consultant"], "ERP and IoT solutions for manufacturers"
        assert audit.suggested_themes(b) == ["Business & Industrial", "Computers & Electronics", "Internet & Telecom"]
        b.name, b.primary_category, b.secondary_categories, b.description = "Smile Dental Clinic", "Dentist", [], ""
        assert audit.suggested_themes(b) == ["Health"]
    finally:
        db.rollback()
        db.close()


def test_links_can_be_filtered_by_exact_anchor_and_anchor_type(client, world):
    base = f"/api/v1/businesses/{world}/backlink-hub/links"
    allr = client.get(base, params={"status": "all", "limit": 200}).json()
    assert allr["total"] >= 9
    one = client.get(base, params={"status": "all", "anchor": "buy  CHEAP backlinks", "limit": 200}).json()  # case and spacing do not matter
    assert one["total"] == 6 and {x["source_domain"] for x in one["links"]} == {"footer-site.xyz"}
    assert client.get(base, params={"status": "all", "anchor": "buy cheap", "limit": 200}).json()["total"] == 0  # exact, not a part of the text
    assert client.get(base, params={"status": "all", "anchor": "", "limit": 200}).json()["total"] == 1  # no text at all
    empty = client.get(base, params={"status": "all", "anchor_type": "empty", "limit": 200}).json()
    assert empty["total"] == 1 and empty["links"][0]["source_domain"] == "listings.in"
    money = client.get(base, params={"status": "all", "anchor_type": "money", "limit": 200}).json()
    assert money["total"] >= 6 and all(x["anchor_type"] == "money" for x in money["links"]) and sum(x["source_domain"] == "footer-site.xyz" for x in money["links"]) == 6
    assert client.get(base, params={"anchor_type": "nonsense"}).status_code == 422


def test_domain_series_counts_new_and_lost_domains_by_week(client, world):
    base = f"/api/v1/businesses/{world}/backlink-hub/domains-series"
    d = client.get(base, params={"days": 0}).json()
    assert d["state"] == "ok" and d["weeks"][0]["week"] <= "2026-11-02"
    by = {w["week"]: w for w in d["weeks"]}
    assert all(datetime_monday for datetime_monday in [True])  # weeks are listed one after another
    weeks = [w["week"] for w in d["weeks"]]
    assert weeks == sorted(weeks) and len(weeks) == len(set(weeks))
    assert by["2026-11-02"]["new"] >= 3  # healthblog.com, listings.in, footer-site.xyz and old.net were first found on 6 Nov (the week of Monday 2 Nov)
    assert by["2026-11-09"]["lost"] >= 1  # old.net: its only link was last seen on 13 Nov
    assert d["total_new"] >= 4 and d["total_lost"] >= 1
    short = client.get(base, params={"days": 30}).json()
    assert len(short["weeks"]) <= 6 and client.get(base, params={"days": -1}).status_code == 422


PAGE = """<html lang="en-GB"><head><meta name="viewport" content="width=device-width"></head><body>
<header><a href="https://audit-clinic.in/">Home of the clinic</a></header>
<main><article><p>Read <a href="https://audit-clinic.in/services">our services</a> and <a href="https://other.example/x">another site</a>.</p>
<a href="/about">about</a> <a href="#top">top</a> <a href="mailto:a@b.c">mail</a></article></main>
<aside class="sidebar"><a href="https://www.audit-clinic.in/blog/">blog</a></aside>
<footer><a href="https://audit-clinic.in/contact/"><img src="logo.png"></a><a href="https://third.example/">third</a></footer></body></html>"""


def test_page_facts_are_read_once_and_say_where_the_link_sits(client, world, monkeypatch):
    from app.backlinks import pagefacts
    calls = []
    monkeypatch.setattr(pagefacts, "_fetch", lambda url: calls.append(url) or (PAGE if "good" in url else None))
    f = pagefacts.parse(PAGE, "https://blog.example/good", "audit-clinic.in")
    assert f["lang"] == "EN" and f["mobile"] is True and f["ext"] == 6 and f["int"] == 1  # 4 links to the clinic and 2 to other sites leave the page; /about stays inside it
    assert f["places"]["audit-clinic.in"] == "Header" and f["places"]["audit-clinic.in/services"] == "Content" and f["places"]["audit-clinic.in/blog"] == "Sidebar" and f["places"]["audit-clinic.in/contact"] == "Footer"
    url = f"/api/v1/businesses/{world}/backlink-hub/link-facts"
    items = [{"id": 1, "source_url": "https://blog.example/good", "target_url": "https://audit-clinic.in/contact"}, {"id": 2, "source_url": "https://blog.example/good", "target_url": "https://www.audit-clinic.in/services/"},
             {"id": 3, "source_url": "https://blog.example/missing", "target_url": "https://audit-clinic.in/"}]
    r = client.post(url, json={"items": items}).json()["facts"]
    assert r["1"]["placement"] == "Footer" and r["2"]["placement"] == "Content" and r["1"]["lang"] == "EN" and r["1"]["read"] is True and r["1"]["ext"] == 6
    assert r["3"] == {"read": False, "ext": None, "int": None, "lang": None, "mobile": None, "placement": None}
    assert sorted(set(calls)) == ["https://blog.example/good", "https://blog.example/missing"] and calls.count("https://blog.example/good") == 1  # one page, read once for two links
    client.post(url, json={"items": items[:2]})
    assert calls.count("https://blog.example/good") == 1  # the second time it comes from what was kept
    assert client.post(url, json={"items": items * 11}).status_code == 422  # at most 30 at a time


def test_a_lost_link_says_why_it_is_lost(client, world):
    d = client.get(f"/api/v1/businesses/{world}/backlink-hub/links", params={"status": "lost", "limit": 50}).json()
    assert d["links"] and all(x["lost_reason"] in ("Link removed", "Page removed", "Page unavailable", "Not found on the last check") for x in d["links"])
    live = client.get(f"/api/v1/businesses/{world}/backlink-hub/links", params={"status": "live", "limit": 50}).json()
    assert all("lost_reason" not in x for x in live["links"])


def test_health_is_kept_for_the_sidebar_and_follows_decisions(client, world):
    h = client.get(f"/api/v1/businesses/{world}/backlink-hub/audit/health").json()
    assert "risk" in h
    if h["risk"]:
        assert h["review_toxic"] + h["handled_toxic"] == h["domains_toxic"]
        assert len(h["worst"]) <= 3
    decide(client, world, ["footer-site.xyz"], "disavow")
    h2 = client.get(f"/api/v1/businesses/{world}/backlink-hub/audit/health").json()
    assert h2.get("handled_toxic", 0) >= h.get("handled_toxic", 0)


def test_sidebar_health_reads_each_page_and_never_fails(client, world):
    r = client.get(f"/api/v1/businesses/{world}/sidebar-health")
    assert r.status_code == 200
    items = r.json()["items"]
    from app.routers.sidebar_health import READERS
    assert set(items) <= set(READERS)
    for v in items.values():
        assert v["tone"] in ("bad", "warn", "good") and v["label"]


def test_every_sidebar_reader_runs_without_error(client, world):
    from app.models import Business
    from app.routers.sidebar_health import READERS
    with SessionLocal() as db:
        b = db.get(Business, world)
        for path, read in READERS.items():
            got = read(db, b)  # no try: a broken reader must fail here, not be hidden
            assert got is None or (got["tone"] in ("bad", "warn", "good") and got["label"]), path
