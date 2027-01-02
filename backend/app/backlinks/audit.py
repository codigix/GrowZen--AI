"""The Backlink Audit: every referring domain with the toxic markers it triggers, the decision taken about it (review, whitelist, remove, disavow), the pages that receive the links, and the links
found and lost. Built from what our crawler found and what we hold about each linking site, nothing is invented.

Toxic markers are the reasons a site looks harmful. Only the ones we can really tell from our data are checked (see MARKERS): the ones that need a web-wide index (Google Analytics or AdSense
IDs shared between sites, whois, mirror pages, de-indexed domains) cannot be told by our crawler and are not claimed."""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business
from . import hub, overview, quality
from .models import BiDomainReview

SERIOUS, COMPLEMENTARY = "serious", "complementary"
# key: (group, label, kind, why). Serious markers weigh more than complementary ones, which matter mainly together.
MARKERS: dict[str, tuple[str, str, str, str]] = {
    "network_ip": ("Link networks", "Link network (by IP)", SERIOUS, "Several of your linking sites sit in the same address range, which is how link networks and bought links usually look."),
    "spam_score": ("Harmful environment", "High spam score", SERIOUS, "Moz's spam score for this site is high: many sites like it have been penalised."),
    "spam_tld": ("Harmful environment", "Spam TLD", SERIOUS, "The site uses an address ending that is mostly used by throw-away and spam sites."),
    "weak_domain": ("Harmful environment", "Weak domain", COMPLEMENTARY, "The site has very little authority of its own, so the link adds little."),
    "spam_words": ("Harmful environment", "Spammy words in the domain name", SERIOUS, "The address contains words common to casino, loan, replica or link-selling sites."),
    "broken_target": ("Harmful environment", "Link points to a broken page", COMPLEMENTARY, "The page of your site this link points to does not load: the link gives nothing until it is fixed."),
    "money_anchor": ("Manipulative links", "Money anchor text", SERIOUS, "The link text is a keyword or commercial phrase, which looks bought or asked for."),
    "empty_anchor": ("Manipulative links", "Empty anchor", COMPLEMENTARY, "The link has no text (an image or icon), so it says nothing about your page."),
    "sitewide": ("Manipulative links", "Sitewide link", COMPLEMENTARY, "The site links to you from many of its pages (usually a header, footer or sidebar). It counts as about one link."),
    "link_directory": ("Manipulative links", "Link directory", COMPLEMENTARY, "A directory or listing site: fine in small numbers, a risk when most of your links are like this."),
    "sponsored": ("Manipulative links", "Potentially sponsored link", COMPLEMENTARY, "The link is marked sponsored, or the page looks like paid content."),
    "forum_comment": ("Spam in communities", "Forum or comment link", SERIOUS, "The link sits in a forum or in a comment, where anyone can post it."),
    "irrelevant_theme": ("Irrelevant source domain", "Irrelevant domain theme", SERIOUS, "The site has nothing to do with your business."),
    "long_name": ("Complementary", "Long domain name", COMPLEMENTARY, "A very long address is common on automatically made sites."),
    "numerals": ("Complementary", "Numerals in domain name", COMPLEMENTARY, "Several digits in the address are common on automatically made sites."),
}
NOT_TOLD = ["Same Google Analytics or AdSense ID", "Whois network", "Mirror pages", "De-indexed domain", "Malicious page", "Same page title across domains"]  # needs an index of the whole web
TOXIC_HIGH, TOXIC_MEDIUM = 10, 3  # the Overall Toxicity Score: High above 10% of backlinks from toxic sites, Medium from 3%, Low below
SPAM_FROM = 8  # Moz spam score (percent) from which the marker shows
WEAK_BELOW = 10  # our authority score below which a site is weak
NETWORK_MIN = 3  # sites in one address range from which it counts as a network
STATUS_GROUP = {None: "review", "review": "review", "whitelisted": "whitelist", "disavow": "disavow", "disavowed": "disavow", "to_contact": "remove", "not_replied": "remove", "replied": "remove", "removed": "remove"}


def _markers_of(dom: str, links: list[dict[str, Any]], info: dict[str, Any], network: bool) -> list[str]:
    found: list[str] = []
    label = dom.split(".")[0]
    tld = dom.rsplit(".", 1)[-1]
    if network:
        found.append("network_ip")
    if info.get("spam") is not None and info["spam"] >= SPAM_FROM:
        found.append("spam_score")
    if tld in quality.SPAMMY_TLDS:
        found.append("spam_tld")
    if info.get("authority") is not None and info["authority"] < WEAK_BELOW:
        found.append("weak_domain")
    if quality.SPAM_WORDS.search(label.replace("-", " ")):
        found.append("spam_words")
    if any(x["status"] == "BROKEN_TARGET" for x in links):
        found.append("broken_target")
    if any(x["anchor_type"] == "money" for x in links):
        found.append("money_anchor")
    if any(x["anchor_type"] == "empty" for x in links):
        found.append("empty_anchor")
    if links and links[0].get("scope") == "domain":
        found.append("sitewide")
    cats = {x["category"]["key"] for x in links}
    if "directory" in cats:
        found.append("link_directory")
    if any(x["follow"] == "sponsored" for x in links):
        found.append("sponsored")
    if cats & {"forum", "comment"}:
        found.append("forum_comment")
    rel = info.get("relevance")
    if rel is not None and rel < 30:
        found.append("irrelevant_theme")
    if len(label) > 25:
        found.append("long_name")
    if sum(c.isdigit() for c in label) >= 3:
        found.append("numerals")
    return found


def _target_pages(rows: list[dict[str, Any]], band_of: dict[str, str], now: datetime) -> list[dict[str, Any]]:
    """Every page of the site that receives links, with its referring domains and backlinks counted as Active, New, Broken and Lost."""
    new_since = (now - timedelta(days=30)).isoformat()
    pages: dict[str, dict[str, Any]] = {}
    for x in rows:
        p = pages.setdefault(x["target_url"], {"url": x["target_url"], "live": defaultdict(set), "all": defaultdict(set), "links": Counter(), "first": None, "follow": 0, "toxic": 0})
        dom = x["source_domain"]
        key = "lost" if not x["is_live"] else "broken" if x["status"] == "BROKEN_TARGET" else "active"
        p["links"][key] += 1
        p["all"][key].add(dom)
        if x["is_live"]:
            p["live"]["active"].add(dom)
            p["follow"] += 1 if x["follow"] == "dofollow" else 0
            p["toxic"] += 1 if band_of.get(dom) == "toxic" else 0
            if x["first_seen"] and x["first_seen"] >= new_since:
                p["links"]["new"] += 1
                p["all"]["new"].add(dom)
        if x["first_seen"] and (p["first"] is None or x["first_seen"] < p["first"]):
            p["first"] = x["first_seen"]
    out = []
    for p in pages.values():
        active = p["live"]["active"]
        lost_only = p["all"]["lost"] - active
        out.append({
            "url": p["url"], "domains": len(active), "domains_new": len(p["all"]["new"]), "domains_broken": len(p["all"]["broken"]), "domains_lost": len(lost_only),
            "links": p["links"]["active"] + p["links"]["broken"], "links_new": p["links"]["new"], "links_broken": p["links"]["broken"], "links_lost": p["links"]["lost"],
            "follow": p["follow"], "toxic": p["toxic"], "broken": p["links"]["broken"], "error": bool(p["links"]["broken"]), "first": p["first"], "is_new": bool(p["first"]) and p["first"] >= new_since,
        })
    return sorted(out, key=lambda p: (-p["domains"], -p["links"]))[:300]


def _daily(doms: list[dict[str, Any]], lost_doms: list[dict[str, Any]], now: datetime, days: int = 90) -> list[dict[str, Any]]:
    """Per day over the last `days`: the domains first found (New), the domains whose links point to a broken page (Broken, on the day we last saw them) and the domains lost (on the day we last saw them)."""
    start = (now - timedelta(days=days - 1)).date()
    buckets = {(start + timedelta(days=i)).isoformat(): {"new": 0, "broken": 0, "lost": 0} for i in range(days)}
    for d in doms:
        if d["first_seen"] and d["first_seen"][:10] in buckets:
            buckets[d["first_seen"][:10]]["new"] += 1
        if d["target_error"] and d["last_seen"] and d["last_seen"][:10] in buckets:
            buckets[d["last_seen"][:10]]["broken"] += 1
    for d in lost_doms:
        if d["last_seen"] and d["last_seen"][:10] in buckets:
            buckets[d["last_seen"][:10]]["lost"] += 1
    return [{"date": k, **v} for k, v in buckets.items()]


def report(db: Session, b: Business) -> dict[str, Any]:
    domain = hub.own_domain(db, b.id)
    if not domain:
        return {"state": "no_target", "domain": None}
    rows = hub.links(db, b, status="all", limit=hub.MAX_LINKS, _skip_lost_details=True)["links"]
    live = [x for x in rows if x["is_live"]]
    lost = [x for x in rows if not x["is_live"]]
    scores = quality.scores_for(db, b.id)
    reviews: dict[str, tuple[str | None, str | None]] = {}
    for r in db.scalars(select(BiDomainReview).where(BiDomainReview.business_id == b.id, BiDomainReview.target_domain == domain)):
        reviews[r.source_domain] = (None if r.status == "review" else r.status, r.note)
    now = datetime.now(timezone.utc)
    new_since = (now - timedelta(days=30)).isoformat()

    by_dom: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for x in live:
        by_dom[x["source_domain"]].append(x)
    lost_by: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for x in lost:
        if x["source_domain"] not in by_dom:
            lost_by[x["source_domain"]].append(x)
    top = sorted(by_dom, key=lambda d: -len(by_dom[d]))[:300]
    ips = overview._ips(top)  # where each site is hosted (DNS, kept for hours)
    subnets = Counter(".".join(ip.split(".")[:3]) for ip in ips.values() if ip)

    def entry(dom: str, links: list[dict[str, Any]], is_live: bool) -> dict[str, Any]:
        metric = next((x["metrics"] for x in links if x.get("metrics")), None) or {}
        sc = scores.get(dom) or {}
        info = {"spam": metric.get("spam"), "authority": max((x["authority"] for x in links if x["authority"] is not None), default=None), "relevance": sc.get("relevance")}
        ip = ips.get(dom)
        net_sites = (subnets[".".join(ip.split(".")[:3])] - 1) if ip else 0
        mk = _markers_of(dom, links, info, bool(ip and net_sites + 1 >= NETWORK_MIN)) if is_live else []
        tox = overview._toxicity(sc.get("risk"), info["spam"], sc.get("verdict"))
        status, note = reviews.get(dom, (None, None))
        firsts = [x["first_seen"] for x in links if x["first_seen"]]
        lasts = [x["last_seen"] for x in links if x["last_seen"]]
        anchors = Counter((x["anchor"] or "(no text)") for x in links)
        rep_link = max(links, key=lambda x: x["first_seen"] or "")  # the newest link stands for the domain in the list
        top_anchor = anchors.most_common(1)[0][0]
        top_type = next((x["anchor_type"] for x in links if (x["anchor"] or "(no text)") == top_anchor), "other")
        return {
            "domain": dom, "live": is_live, "links": len(links), "pages": len({x["source_url"] for x in links}), "scope": links[0].get("scope"), "category": links[0]["category"]["label"], "category_key": links[0]["category"]["key"],
            "authority": info["authority"], "spam": info["spam"], "toxicity": tox, "band": overview._band(tox), "reason": sc.get("reason"), "markers": mk,
            "follow": sum(1 for x in links if x["follow"] == "dofollow"), "nofollow": sum(1 for x in links if x["follow"] != "dofollow"),
            "text": sum(1 for x in links if x["link_type"] == "Text"), "image": sum(1 for x in links if x["link_type"] == "Image"),
            "anchors": [a for a, _ in anchors.most_common(3)], "anchor": top_anchor, "anchor_type": top_type, "link_type": rep_link["link_type"],
            "title": rep_link["source_title"], "rep_source": rep_link["source_url"], "rep_target": rep_link["target_url"], "same_site_pages": max(0, len({x["source_url"] for x in links}) - 1), "network_sites": max(0, net_sites),
            "first_seen": min(firsts) if firsts else None, "last_seen": max(lasts) if lasts else None,
            "is_new": bool(firsts) and min(firsts) >= new_since, "target_error": any(x["status"] == "BROKEN_TARGET" for x in links), "ip": ip,
            "review": status, "note": note, "group": STATUS_GROUP.get(status, "review"),
        }

    out = [entry(dom, by_dom[dom], True) for dom in top]
    out.sort(key=lambda d: (-(d["toxicity"] if d["toxicity"] is not None else -1), -len(d["markers"]), -d["links"]))
    lost_out = [entry(dom, ls, False) for dom, ls in list(lost_by.items())[:200]]

    band_of = {d["domain"]: d["band"] for d in out}
    target_pages = _target_pages(rows, band_of, now)

    def slim(x: dict[str, Any]) -> dict[str, Any]:
        return {"id": x["id"], "source_url": x["source_url"], "source_domain": x["source_domain"], "source_title": x["source_title"], "target_url": x["target_url"], "anchor": x["anchor"], "anchor_type": x["anchor_type"],
                "follow": x["follow"], "link_type": x["link_type"], "first_seen": x["first_seen"], "last_seen": x["last_seen"], "status": x["status_label"], "state": x["status"], "live": x["is_live"]}
    link_rows = [slim(x) for x in sorted(rows, key=lambda x: x["first_seen"] or "", reverse=True)][:4000]
    found_since = (now - timedelta(days=90)).isoformat()
    found = [slim(x) for x in sorted((x for x in live if x["first_seen"] and x["first_seen"] >= found_since), key=lambda x: x["first_seen"], reverse=True)][:500]
    lost_rows = [slim(x) for x in sorted(lost, key=lambda x: x["last_seen"] or "", reverse=True)][:500]
    months = sorted({(x["first_seen"] or "")[:7] for x in rows if x["first_seen"]} | {(x["last_seen"] or "")[:7] for x in lost if x["last_seen"]})[-12:]
    series = [{"month": m, "found": sum(1 for x in rows if x["first_seen"] and x["first_seen"][:7] == m), "lost": sum(1 for x in lost if x["last_seen"] and x["last_seen"][:7] == m)} for m in months]

    counts = Counter(d["group"] for d in out)
    overview_part = _overview_part(rows, live, lost, out, by_dom, scores, reviews, now)
    _keep_health(b.id, overview_part["summary"], out, len(live), overview_part.get("timeline"))
    return {
        **overview_part,
        "state": "ok", "domain": domain,
        "markers": [{"key": k, "group": g, "label": l, "kind": kind, "why": why, "domains": sum(1 for d in out if k in d["markers"]), "links": sum(d["links"] for d in out if k in d["markers"])} for k, (g, l, kind, why) in MARKERS.items()],
        "not_told": NOT_TOLD,
        "domains": out, "lost_domain_rows": lost_out, "links": link_rows, "daily": _daily(out, lost_out, now),
        "counts": {"review": counts["review"], "whitelist": counts["whitelist"], "remove": counts["remove"], "disavow": counts["disavow"], "all": len(out)},
        "target_pages": target_pages, "found": found, "lost": lost_rows, "series": series,
        "totals": {"links": len(live), "domains": len(by_dom), "shown_domains": len(out), "lost": len(lost), "found_90d": len(found), "broken_targets": sum(1 for x in live if x["status"] == "BROKEN_TARGET")},
    }


def set_note(db: Session, b: Business, source_domain: str, note: str) -> dict[str, Any]:
    """Keep a comment about one referring domain (empty clears it). A domain with a comment and no decision is kept with the status `review`."""
    domain = hub.own_domain(db, b.id)
    if not domain:
        return {"saved": False}
    src = source_domain.strip().lower().removeprefix("www.")
    row = db.scalar(select(BiDomainReview).where(BiDomainReview.business_id == b.id, BiDomainReview.target_domain == domain, BiDomainReview.source_domain == src))
    note = note.strip()[:500]
    if row is None and note:
        db.add(BiDomainReview(business_id=b.id, target_domain=domain, source_domain=src, status="review", note=note))
    elif row is not None:
        row.note = note or None
        if not note and row.status == "review":
            db.delete(row)
    db.commit()
    return {"saved": True, "note": note or None}


# ------------------------------------------------------------------------------------------------------------------------ the disavow file
_DOMAIN_LINE = re.compile(r"^\s*domain:\s*([a-z0-9.-]+\.[a-z]{2,})\s*$", re.I)


def import_disavow(db: Session, b: Business, text: str) -> dict[str, Any]:
    """Read a Google disavow file: its `domain:` lines go to the disavow list. Lines for a single address (not a whole site) are counted, not added: the list works by site."""
    domain = hub.own_domain(db, b.id)
    if not domain:
        return {"added": 0, "already": 0, "skipped_urls": 0}
    have = {r.source_domain: r for r in db.scalars(select(BiDomainReview).where(BiDomainReview.business_id == b.id, BiDomainReview.target_domain == domain))}
    added = already = urls = 0
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = _DOMAIN_LINE.match(line)
        if not m:
            urls += 1
            continue
        d = m.group(1).lower().removeprefix("www.")
        if d in have and have[d].status in ("disavow", "disavowed"):
            already += 1
            continue
        if d in have:
            have[d].status = "disavowed"
        else:
            db.add(BiDomainReview(business_id=b.id, target_domain=domain, source_domain=d, status="disavowed"))
        added += 1
    db.commit()
    return {"added": added, "already": already, "skipped_urls": urls}


def confirm_disavow(db: Session, b: Business) -> int:
    """The file was uploaded to Google: every site marked for disavow is now disavowed."""
    domain = hub.own_domain(db, b.id)
    n = 0
    for r in db.scalars(select(BiDomainReview).where(BiDomainReview.business_id == b.id, BiDomainReview.target_domain == domain, BiDomainReview.status == "disavow")):
        r.status = "disavowed"
        n += 1
    db.commit()
    return n


# ------------------------------------------------------------------------------------------------------------------------ the Overview report
def _week(iso: str) -> str:
    d = datetime.fromisoformat(iso[:10]).date()
    return (d - timedelta(days=d.weekday())).isoformat()


def _overview_part(rows: list[dict[str, Any]], live: list[dict[str, Any]], lost: list[dict[str, Any]], doms: list[dict[str, Any]], by_dom: dict[str, list[dict[str, Any]]],
                   scores: dict[str, dict], reviews: dict[str, str | None], now: datetime) -> dict[str, Any]:
    new_since = (now - timedelta(days=30)).isoformat()
    n_links = len(live)
    band_links = Counter()
    for d in doms:
        band_links[d["band"]] += d["links"]
    toxic_share = (100 * band_links["toxic"] / n_links) if n_links else None
    risk = None if toxic_share is None else "High" if toxic_share > TOXIC_HIGH else "Medium" if toxic_share >= TOXIC_MEDIUM else "Low"
    # domains that had links and have none left
    lost_by: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for x in lost:
        if x["source_domain"] not in by_dom:
            lost_by[x["source_domain"]].append(x)
    lost_domains = []
    for dom, ls in lost_by.items():
        sc = scores.get(dom) or {}
        tox = overview._toxicity(sc.get("risk"), None, sc.get("verdict"))
        lost_domains.append({"domain": dom, "links": len(ls), "last_seen": max((x["last_seen"] for x in ls if x["last_seen"]), default=None), "band": overview._band(tox)})
    new_doms = sum(1 for d in doms if d["is_new"])
    follow_doms = sum(1 for d in doms if d["follow"] > 0)
    totals = {
        "risk": risk, "toxic_share": None if toxic_share is None else round(toxic_share, 1), "toxic_links": band_links["toxic"], "potential_links": band_links["potential"], "clean_links": band_links["clean"],
        "unknown_links": band_links["unknown"], "domains_toxic": sum(1 for d in doms if d["band"] == "toxic"), "domains_potential": sum(1 for d in doms if d["band"] == "potential"),
        "domains_clean": sum(1 for d in doms if d["band"] == "clean"), "domains_unknown": sum(1 for d in doms if d["band"] == "unknown"),
        "domains_new": new_doms, "domains_broken": sum(1 for d in doms if d["target_error"]), "domains_lost": len(lost_domains),
        "links_new": sum(1 for x in live if x["first_seen"] and x["first_seen"] >= new_since), "links_broken": sum(1 for x in live if x["status"] == "BROKEN_TARGET"), "links_lost": len(lost),
        "domains_follow_share": round(100 * follow_doms / len(doms), 1) if doms else None, "links_follow_share": round(100 * sum(1 for x in live if x["follow"] == "dofollow") / n_links, 1) if n_links else None,
    }
    # the weekly picture: how many referring domains stood in each band at the end of each week (a domain counts from the week its first link was found until the week its last link was lost)
    present: list[tuple[str, str | None, str, bool]] = []  # (first week, lost week, band, disavowed)
    for d in doms:
        present.append((_week(d["first_seen"]) if d["first_seen"] else _week(now.isoformat()), None, d["band"], d["group"] == "disavow"))
    for ld in lost_domains:
        firsts = [x["first_seen"] for x in lost_by[ld["domain"]] if x["first_seen"]]
        present.append((_week(min(firsts)) if firsts else _week(now.isoformat()), _week(ld["last_seen"]) if ld["last_seen"] else None, ld["band"], False))
    this_week = _week(now.isoformat())
    start = min((p[0] for p in present), default=this_week)
    start = max(start, (datetime.fromisoformat(this_week) - timedelta(weeks=51)).date().isoformat())
    weeks: list[str] = []
    cur = datetime.fromisoformat(start).date()
    while cur.isoformat() <= this_week:
        weeks.append(cur.isoformat())
        cur += timedelta(days=7)
    timeline = []
    for w in weeks:
        here = [p for p in present if p[0] <= w and not (p[1] and p[1] <= w)]
        timeline.append({"week": w, "toxic": sum(1 for p in here if p[2] == "toxic" and not p[3]), "potential": sum(1 for p in here if p[2] == "potential" and not p[3]),
                         "clean": sum(1 for p in here if p[2] in ("clean", "unknown") and not p[3]), "disavowed": sum(1 for p in here if p[3]),
                         "new": sum(1 for p in present if p[0] == w), "lost": sum(1 for p in present if p[1] == w)})
    # categories and authority of the linking sites
    cats = Counter(d["category"] for d in doms)
    bands = [("81 to 100", 81, 100), ("61 to 80", 61, 80), ("41 to 60", 41, 60), ("21 to 40", 21, 40), ("0 to 20", 0, 20)]
    by_auth = [{"label": l, "domains": sum(1 for d in doms if d["authority"] is not None and lo <= d["authority"] <= hi)} for l, lo, hi in bands]
    # anchors and attributes
    types = Counter(x["anchor_type"] for x in live)
    anchor_rows: dict[str, dict[str, Any]] = {}
    band_of = {d["domain"]: d["band"] for d in doms}
    for x in live:
        k = x["anchor"] or ""
        a = anchor_rows.setdefault(k, {"text": k, "type": x["anchor_type"], "domains": set(), "links": 0, "toxic": 0, "follow": 0, "first_seen": None, "last_seen": None, "per": Counter()})
        a["domains"].add(x["source_domain"])
        a["links"] += 1
        a["per"][x["source_domain"]] += 1
        a["toxic"] += 1 if band_of.get(x["source_domain"]) == "toxic" else 0
        a["follow"] += 1 if x["follow"] == "dofollow" else 0
        if x["first_seen"] and (a["first_seen"] is None or x["first_seen"] < a["first_seen"]):
            a["first_seen"] = x["first_seen"]
        if x["last_seen"] and (a["last_seen"] is None or x["last_seen"] > a["last_seen"]):
            a["last_seen"] = x["last_seen"]
    anchors = sorted(({**{k: v for k, v in a.items() if k != "per"}, "domains": len(a["domains"]), "top_domain": a["per"].most_common(1)[0][0]} for a in anchor_rows.values()), key=lambda a: -a["links"])[:100]
    attrs = Counter(x["follow"] for x in live)
    kinds = Counter(x["link_type"] for x in live)
    return {
        "summary": totals, "timeline": timeline, "lost_domains": lost_domains[:200],
        "categories": [{"label": k, "domains": v} for k, v in cats.most_common(8)], "by_authority": by_auth, "authority_unknown": sum(1 for d in doms if d["authority"] is None),
        "anchor_types": dict(types), "anchors": anchors, "attributes": {"follow": attrs.get("dofollow", 0), "nofollow": attrs.get("nofollow", 0), "sponsored": attrs.get("sponsored", 0), "ugc": attrs.get("ugc", 0)},
        "link_types": {"Text": kinds.get("Text", 0), "Image": kinds.get("Image", 0)},
    }


# ------------------------------------------------------------------------------------------------------------------------ import backlinks from another tool (CSV)
MAX_IMPORT = 5000


def _date(value: Any) -> datetime | None:
    text = str(value or "").strip()
    if not text:
        return None
    try:
        d = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def import_links(db: Session, b: Business, rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Add backlinks found by another tool (rows read from a CSV) to the audit. They count as unverified until our own crawler has read the page that carries them.
    Only links that point to this project's website are kept; the rest are counted so the user can see why."""
    from .repository import LinkRecord, upsert_imported_link  # noqa: PLC0415
    from .urls import host_of, registrable_domain  # noqa: PLC0415
    domain = hub.own_domain(db, b.id)
    if not domain:
        return {"added": 0, "updated": 0, "not_yours": 0, "invalid": 0, "own_site": 0, "duplicates": 0}
    now = datetime.now(timezone.utc)
    seen: set[tuple[str, str]] = set()
    out = {"added": 0, "updated": 0, "not_yours": 0, "invalid": 0, "own_site": 0, "duplicates": 0}
    for r in rows[:MAX_IMPORT]:
        src, dst = str(r.get("source_url") or "").strip(), str(r.get("target_url") or "").strip()
        from .urls import is_noise_page as _noise  # noqa: PLC0415
        if _noise(src):  # a Google share or post link, or a likes / follow page: not a backlink
            out["invalid"] += 1
            continue
        if not (src.lower().startswith(("http://", "https://")) and dst.lower().startswith(("http://", "https://"))) or len(src) > 2000 or len(dst) > 2000:
            out["invalid"] += 1
            continue
        if registrable_domain(host_of(dst)) != domain:
            out["not_yours"] += 1
            continue
        if registrable_domain(host_of(src)) == domain:
            out["own_site"] += 1
            continue
        if (src, dst) in seen:
            out["duplicates"] += 1
            continue
        seen.add((src, dst))
        rels = sorted({p.strip().lower() for p in str(r.get("rel") or "").replace(",", " ").split() if p.strip()})
        anchor = str(r.get("anchor") or "").strip() or None
        rec = LinkRecord(source_url=src, target_url=dst, anchor_text=anchor[:500] if anchor else None, rel_attributes=rels, link_type="nofollow" if "nofollow" in rels else "dofollow",
                         first_seen=_date(r.get("first_seen")), last_seen=now, is_lost=False)
        _bl, created = upsert_imported_link(db, rec, "csv_import", "internal", now)
        out["added" if created else "updated"] += 1
    db.commit()
    return out


# ------------------------------------------------------------------------------------------------------------------------ a big import runs in the background
SYNC_IMPORT = 40  # up to this many rows are added while the request waits; more are added in the background
IMPORT_CHUNK = 25
_IMPORTS: dict[int, dict[str, Any]] = {}  # project -> the import running (or the last one)
EMPTY = {"added": 0, "updated": 0, "not_yours": 0, "invalid": 0, "own_site": 0, "duplicates": 0}


def import_view(j: dict[str, Any] | None) -> dict[str, Any]:
    j = j or {}
    return {"running": bool(j.get("running")), "total": j.get("total", 0), "done": j.get("done", 0), "error": j.get("error"), "result": j.get("result")}


def start_import(db: Session, b: Business, rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Few rows are added at once. A long file takes minutes (every link is several database reads and writes), so it is added in the background, a few rows at a time, and the page
    follows the progress. Every chunk is saved as it finishes, so a stopped import keeps what it did."""
    import threading  # noqa: PLC0415
    if len(rows) <= SYNC_IMPORT:
        return import_links(db, b, rows)
    cur = _IMPORTS.get(b.id)
    if cur and cur.get("running"):
        return {"started": False, **import_view(cur)}
    rows = rows[:MAX_IMPORT]
    job = {"running": True, "total": len(rows), "done": 0, "error": None, "result": dict(EMPTY)}
    _IMPORTS[b.id] = job
    bid = b.id

    def work() -> None:
        from ..db import SessionLocal  # noqa: PLC0415
        try:
            for i in range(0, len(rows), IMPORT_CHUNK):
                with SessionLocal() as s2:
                    biz = s2.get(Business, bid)
                    try:
                        got = import_links(s2, biz, rows[i:i + IMPORT_CHUNK])
                    except Exception as exc:  # noqa: BLE001 - one bad chunk must not stop the rest
                        s2.rollback()
                        job["error"] = f"Some rows could not be added ({str(exc)[:120]})."
                        got = {}
                for k, v in got.items():
                    job["result"][k] = job["result"].get(k, 0) + v
                job["done"] = min(len(rows), i + IMPORT_CHUNK)
        finally:
            job["running"] = False
    threading.Thread(target=work, daemon=True, name=f"import-links-{bid}").start()
    return {"started": True, **import_view(job)}


# ------------------------------------------------------------------------------------------------------------------------ the mailbox for removal requests
def mailbox(db: Session, b: Business) -> dict[str, Any]:
    """Can this project send email to site owners? Mail leaves from the server's mail account (SMTP, set up by the admin); replies come to the address saved here."""
    from datetime import timedelta as _td  # noqa: PLC0415

    from sqlalchemy import func  # noqa: PLC0415

    from ..config import get_settings  # noqa: PLC0415
    from ..db import utcnow  # noqa: PLC0415
    from . import pitch  # noqa: PLC0415
    from .models import BiOpportunity  # noqa: PLC0415
    s = get_settings()
    ready = bool(s.smtp_host and s.smtp_from)
    sent = db.scalar(select(func.count(BiOpportunity.id)).where(BiOpportunity.business_id == b.id, BiOpportunity.emailed_at >= utcnow() - _td(hours=24))) or 0
    return {"server_ready": ready, "from": s.smtp_from if ready else None, "reply_to": (b.contact_email or "").strip() or None, "daily_limit": pitch.DAILY_LIMIT, "sent_today": int(sent),
            "connected": bool(ready and (b.contact_email or "").strip())}


def connect_mailbox(db: Session, b: Business, reply_to: str, test: bool = True) -> dict[str, Any]:
    """Save the address replies should come to and, by default, send a test message to it so the user knows the mail account really works."""
    from ..services import notify  # noqa: PLC0415
    from . import pitch  # noqa: PLC0415
    addr = pitch._clean(reply_to)
    if not addr:
        raise ValueError("That is not an email address")
    b.contact_email = addr
    db.commit()
    state = mailbox(db, b)
    if not state["server_ready"]:
        return {**state, "tested": False, "ok": False, "message": "The address is saved, but email sending is not set up on this server: an admin must add SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM to the backend settings."}
    if not test:
        return {**state, "tested": False, "ok": True, "message": "Saved."}
    try:
        sent = notify.send_email(addr, "Backlink Audit: your mailbox works", "This is a test message from your Backlink Audit.\n\nRemoval requests you send from the Remove tab leave from this mail account, and replies come to this address.", reply_to=addr)
    except Exception as exc:  # noqa: BLE001 -- smtplib raises many kinds
        return {**state, "tested": True, "ok": False, "message": f"The test email could not be sent ({exc.__class__.__name__}). Check the mail settings and try again."}
    return {**state, "tested": True, "ok": bool(sent), "message": f"A test email was sent to {addr}. Check your inbox." if sent else "The test email could not be sent. Check the mail settings and try again."}


# ------------------------------------------------------------------------------------------------------------------------ Search Console for the audit
def search_console_status(db: Session, b: Business) -> dict[str, Any]:
    """Where the Search Console connection of this project stands, in plain words: the account, the property that matches the site, and its clicks of the last 28 days.
    `state` is ok, not_connected, no_property or no_site; `message` says what to do next."""
    from ..services import google_rank, gsc_access, organic_rankings  # noqa: PLC0415
    host = google_rank.host_of(b.website)
    if not host:
        return {"state": "no_site", "message": "Add the project's website first.", "account": None, "property": None, "clicks_28d": None}
    state, msg, sc, site = gsc_access.search_console(db, b, host)
    if state != "ok":
        return {"state": state, "message": msg, "account": None, "property": None, "clicks_28d": None, "host": host}
    clicks = overview._gsc_clicks_of((organic_rankings.plain_search_console(sc), site))
    return {"state": "ok", "message": f"Search Console is connected through {msg}.", "account": msg, "property": site, "clicks_28d": clicks, "host": host}


# ------------------------------------------------------------------------------------------------------------------------ domain themes
THEMES = ["Arts & Entertainment", "Autos & Vehicles", "Beauty & Fitness", "Books & Literature", "Business & Industrial", "Computers & Electronics", "Finance", "Food & Drink", "Games", "Health",
          "Hobbies & Leisure", "Home & Garden", "Internet & Telecom", "Jobs & Education", "Law & Government", "News", "Online Communities", "People & Society", "Pets & Animals", "Real Estate",
          "Reference", "Science", "Shopping", "Sports", "Travel"]
_SUGGEST = [
    (r"software|\bit\b|tech|computer|erp|web|app\b|digital|seo|cloud|saas|iot|data|ai\b", ["Computers & Electronics", "Internet & Telecom", "Business & Industrial"]),
    (r"dentist|doctor|clinic|hospital|health|medical|pharma|ayurved|physio", ["Health"]),
    (r"restaurant|cafe|food|bakery|catering|kitchen|chef", ["Food & Drink"]),
    (r"salon|beauty|spa\b|gym|fitness|yoga|makeup|skin", ["Beauty & Fitness"]),
    (r"real estate|property|builder|apartment|realty", ["Real Estate"]),
    (r"school|college|coaching|training|course|education|institute|tutor|career|job", ["Jobs & Education"]),
    (r"lawyer|legal|advocate|law\b|attorney|government", ["Law & Government"]),
    (r"bank|finance|insurance|loan|account|tax|invest|\bca\b", ["Finance"]),
    (r"travel|tour|hotel|resort|trip|holiday", ["Travel"]),
    (r"\bcar\b|auto|garage|vehicle|bike|motor|tyre", ["Autos & Vehicles"]),
    (r"shop|store|retail|boutique|fashion|mart", ["Shopping"]),
    (r"furniture|interior|garden|decor|home|plumb|paint", ["Home & Garden"]),
    (r"\bpet\b|\bvet\b|animal|dog|cat\b", ["Pets & Animals"]),
    (r"manufactur|industr|factory|engineer|machin|construction", ["Business & Industrial"]),
]


def suggested_themes(b: Business) -> list[str]:
    """Themes that fit what the business says about itself (its name, categories, services and description). A starting point, never saved on its own."""
    text = " ".join(str(x) for x in [b.name, b.primary_category, " ".join(b.secondary_categories or []), " ".join(s.get("name", "") for s in (b.services or [])), b.description or ""]).lower()
    out: list[str] = []
    for pattern, themes in _SUGGEST:
        if re.search(pattern, text):
            out += [t for t in themes if t not in out]
    return [t for t in THEMES if t in out]


def get_themes(db: Session, b: Business) -> dict[str, Any]:
    return {"themes": THEMES, "selected": quality.domain_themes(db, b.id), "suggested": suggested_themes(b)}


def set_themes(db: Session, b: Business, themes: list[str]) -> dict[str, Any]:
    from .models import BiAuditSettings  # noqa: PLC0415
    bad = [t for t in themes if t not in THEMES]
    if bad:
        raise ValueError(f"Unknown theme: {bad[0]}")
    row = db.scalar(select(BiAuditSettings).where(BiAuditSettings.business_id == b.id))
    clean = [t for t in THEMES if t in set(themes)]
    if row is None:
        db.add(BiAuditSettings(business_id=b.id, domain_themes=clean))
    else:
        row.domain_themes = clean
    db.commit()
    return get_themes(db, b)


# ------------------------------------------------------------------------------------------------------------------------ the health of the profile, for the sidebar
HEALTH_KIND = "bl_audit_health"
HEALTH_DAYS = 0.25  # a reading is good for six hours, or until a decision is made


def disavow_draft(db: Session, b: Business) -> dict[str, Any]:
    """A disavow file in Google's format for the sites the audit marks toxic and nobody has decided about yet, each with the reason. Nothing is sent anywhere: Google has no way to receive it
    except a person uploading it in Search Console, and a disavow is only right for sites the owner has checked."""
    r = report(db, b)
    if r.get("state") != "ok":
        return {"count": 0, "text": "", "domains": []}
    pick = [d for d in r["domains"] if d["band"] == "toxic" and d["group"] == "review"]
    lines = [f"# Draft from the GrowZen backlink audit for {r['domain']}: review every site before uploading."]
    for d in pick:
        why = (d.get("reason") or ", ".join(m for m in d["markers"][:3]) or "toxic markers").replace("\n", " ")[:120]
        lines += [f"# {why} ({d['links']} link{'s' if d['links'] != 1 else ''})", f"domain:{d['domain']}"]
    return {"count": len(pick), "text": "\n".join(lines) + "\n", "domains": [{"domain": d["domain"], "toxicity": d["toxicity"], "links": d["links"], "reason": d.get("reason")} for d in pick]}


def toxic_trend(timeline: list[dict[str, Any]], weeks: int = 2) -> dict[str, Any]:
    """How many MORE toxic referring sites stand now than `weeks` weeks ago (the weekly picture, sites already disavowed not counted). `rising` only when at least 2 more: one site is noise."""
    done = timeline[:-1] if len(timeline) > 1 else timeline  # this week is not over
    if len(done) <= weeks:
        return {"change": None, "rising": False}
    change = done[-1]["toxic"] - done[-1 - weeks]["toxic"]
    return {"change": change, "weeks": weeks, "rising": change >= 2}


def _keep_health(business_id: int, summary: dict[str, Any], doms: list[dict[str, Any]], live_links: int, timeline: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """The few figures the sidebar and the top of the audit page need, kept so that reading them costs nothing."""
    from ..services import provider_cache  # noqa: PLC0415
    worst = sorted((d for d in doms if d["band"] == "toxic"), key=lambda d: (-(d["toxicity"] or 0), -d["links"]))[:3]
    toxic = [d for d in doms if d["band"] == "toxic"]
    h = {"risk": summary.get("risk"), "toxic_share": summary.get("toxic_share"), "domains_toxic": summary.get("domains_toxic", 0), "domains_potential": summary.get("domains_potential", 0),
         "domains_clean": summary.get("domains_clean", 0), "domains_unknown": summary.get("domains_unknown", 0),
         "toxic_links": summary.get("toxic_links", 0), "potential_links": summary.get("potential_links", 0), "clean_links": summary.get("clean_links", 0), "unknown_links": summary.get("unknown_links", 0),
         "links_toxic": summary.get("toxic_links", 0), "links_broken": summary.get("links_broken", 0), "links": live_links, "domains": len(doms), "review_toxic": sum(1 for d in toxic if d["group"] == "review"), "handled_toxic": sum(1 for d in toxic if d["group"] != "review"),
         "worst": [{"domain": d["domain"], "toxicity": d["toxicity"], "links": d["links"]} for d in worst], "trend": toxic_trend(timeline or [])}
    provider_cache.put(HEALTH_KIND, str(business_id), h)
    return h


def drop_health(business_id: int) -> None:
    """A decision was made: the kept reading is out of date."""
    from ..services import provider_cache  # noqa: PLC0415
    provider_cache.put(HEALTH_KIND, str(business_id), {"stale": True})


def health(db: Session, b: Business) -> dict[str, Any]:
    from ..services import provider_cache  # noqa: PLC0415
    kept = provider_cache.get(HEALTH_KIND, str(b.id), HEALTH_DAYS)
    if kept is not None and not kept.get("stale"):
        return {k: v for k, v in kept.items() if k != "saved_at"}
    r = report(db, b)  # keeps the reading as it goes
    if r.get("state") != "ok":
        return {"risk": None}
    kept = provider_cache.get(HEALTH_KIND, str(b.id), HEALTH_DAYS) or {}
    return {k: v for k, v in kept.items() if k not in ("saved_at", "stale")} or {"risk": None}
