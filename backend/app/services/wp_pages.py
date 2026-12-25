"""The page steps of the autopilot for a WordPress site, through the GrowZen SEO Bridge 2.0 (services/wp_bridge.py):

  answers(): a direct answer and customer questions (FAQPage markup) for pages that have none, written from the live page text (same rules as next_answers.py)
  copy():    the page text corrected and sharpened (name, address, unverifiable claims, tracked keywords in headings), as exact replacements (same rules as content_audit.py)

WordPress has no branch or pull request, so a change goes straight onto the page: these run only when the step's setting is Auto, and each page keeps its earlier text so it can be undone.
What was done is recorded on the site itself (the bridge's ledger), under the page address (answers) and the address + "#copy" (text), never in our database."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any

from . import next_answers as na

SKIP_TYPES = ("product",)


def _record(db, b, key: str, status: str, fields: dict[str, Any], note: str) -> None:
    from . import site_ledger
    wp = site_ledger.wp_ledger(db, b)
    if wp is None:
        return
    ch = SimpleNamespace(url=key, status=status, method="wordpress", fields=fields, before={}, note=note, applied_at=datetime.now(timezone.utc), verified_at=None)
    site_ledger.record(wp, ch, b.website)


def _done_keys(db, b) -> dict[str, dict[str, Any]]:
    from . import site_ledger
    return site_ledger.snapshot(db, b) or {}


def _candidates(bridge, site: str, limit: int = 60) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for kind in ("page",):  # pages only: posts are blog articles, written by the blog flow
        try:
            out += bridge.pages(kind, 1, limit)["pages"]
        except Exception:  # noqa: BLE001
            continue
    return [p for p in out if p.get("url") and not na.SKIP_ROUTE.search(p["url"].replace(site, "") or "/") and (p.get("words") or 0) >= 120]


def answers(db, b, bridge, say, limit: int = 3) -> tuple[list[dict[str, str]], list[str]]:
    from . import agent_profile, ai, content_audit
    from sqlalchemy import select
    from ..models import Keyword
    notes: list[str] = []
    if not ai.is_configured():
        return [], ["AI is not set up."]
    bridge.need("answers")
    site = (b.website or "").rstrip("/")
    led = _done_keys(db, b)
    todo = [p for p in _candidates(bridge, site) if p["url"] not in led and not p["url"].rstrip("/") == site]  # (the home page is handled by its own settings)
    if not todo:
        return [], ["every page already has its answers"]
    facts = content_audit._facts(b)
    kws = [k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id).order_by(Keyword.volume.desc().nullslast()).limit(15))]
    added: list[str] = []
    with agent_profile.active(b):
        for p in todo:
            if len(added) >= limit:
                break
            url = p["url"]
            if bridge.answers(url).get("answers"):  # the page already carries answers (not recorded here): leave them
                _record(db, b, url, "manual", {"answers": "present"}, "Answers were already on the page.")
                continue
            live = na.read_live(url)
            if live.get("error"):
                notes.append(f"{url}: {live['error']}; the rest waits for the next run")
                break
            if live.get("words", 0) < 120:
                continue
            if live.get("has_faq_markup"):
                _record(db, b, url, "manual", {"answers": "has its own FAQ markup"}, "The page already marks up its questions.")
                continue
            try:
                out = ai.complete_json(na._SYSTEM, json.dumps({"facts": facts, "page": url, "headings": live["headings"], "text": live["text"], "keywords": kws}, ensure_ascii=False), max_tokens=1500)
            except Exception as exc:  # noqa: BLE001
                notes.append(f"{url}: {str(exc)[:80]}")
                continue
            source = live["text"] + " " + json.dumps(facts, ensure_ascii=False) + " " + " ".join(live["headings"])
            ans, faq = na._grounded(out, source)
            if not ans and not faq:
                notes.append(f"{url}: nothing safe to add")
                continue
            say(f"Adding answers to {url}")
            res = bridge.set_answers(url, ans, faq)
            _record(db, b, url, "applied", {"answers": {"answer": ans, "faq": faq}}, "Direct answer and questions added." + (" Replaced earlier answers." if res.get("before") else ""))
            added.append(url.replace(site, "") or "/")
    done = [{"code": "ai:answers", "label": f"Add a direct answer and questions (with FAQPage markup) to {len(added)} page{'s' if len(added) != 1 else ''}: " + ", ".join(added)}] if added else []
    return done, notes


def copy(db, b, bridge, say, limit: int = 3) -> tuple[list[dict[str, str]], list[str]]:
    from . import agent_profile, ai, content_audit
    from sqlalchemy import select
    from ..models import Keyword
    notes: list[str] = []
    if not ai.is_configured():
        return [], ["AI is not set up."]
    bridge.need("content")
    site = (b.website or "").rstrip("/")
    led = _done_keys(db, b)
    facts = content_audit._facts(b)
    kws = db.scalars(select(Keyword).where(Keyword.business_id == b.id)).all()
    top, seen = [], set()
    for k in sorted(kws, key=lambda k: -(k.volume or 0)):
        if k.keyword not in seen and (k.volume or 0) > 0:
            seen.add(k.keyword)
            top.append({"keyword": k.keyword, "volume": k.volume, "intent": k.intent})
        if len(top) >= 25:
            break
    facts_text = json.dumps(facts, ensure_ascii=False) + " " + " ".join(x["keyword"] for x in top)
    changed, applied = [], 0
    checked = 0
    with agent_profile.active(b):
        for p in _candidates(bridge, site):
            if checked >= limit:
                break
            url = p["url"]
            page = bridge.content(url)
            if page.get("page_builder"):
                notes.append(f"{url}: built with a page builder, its text is not edited from outside")
                continue
            text = page["content"]
            key = url + "#copy"
            if (led.get(key) or {}).get("fields", {}).get("sha") == content_audit.sha(text):
                continue
            checked += 1
            sentences = content_audit.prose(text)[:70]
            ops: list[dict[str, str]] = []
            if len(sentences) >= 2:
                try:
                    r = ai.complete_json(content_audit._SYSTEM, json.dumps({"facts": facts, "keywords": top, "file": url, "sentences": sentences}, ensure_ascii=False), max_tokens=2200)
                except Exception as exc:  # noqa: BLE001
                    notes.append(f"{url}: {str(exc)[:80]}")
                    continue
                cur = text
                for e in (r.get("edits") or [])[:8]:
                    old, new = str(e.get("old", "")).strip(), str(e.get("new", "")).strip()
                    if old not in sentences:
                        continue
                    why = content_audit.valid_edit(cur, old, new, facts_text)
                    if why:
                        notes.append(f"{url}: skipped one edit ({why})")
                        continue
                    cur = cur.replace(old, new, 1)
                    ops.append({"op": "replace", "old": old, "new": new})
            if ops:
                say(f"Editing the text of {url}")
                res = bridge.edit_content(url, ops)
                after = res.get("content", text)
                applied += len(ops)
                changed.append(url.replace(site, "") or "/")
                _record(db, b, key, "applied", {"sha": content_audit.sha(after), "edits": len(ops), "samples": [o["new"][:90] for o in ops[:3]]}, f"{len(ops)} text edit{'s' if len(ops) != 1 else ''}.")
            else:
                _record(db, b, key, "manual", {"sha": content_audit.sha(text), "edits": 0}, "Reviewed: nothing to change.")
    done = [{"code": "content:copy", "label": f"Correct and sharpen {applied} line{'s' if applied != 1 else ''} of the site text on {len(changed)} page{'s' if len(changed) != 1 else ''}: " + ", ".join(changed)}] if changed else []
    return done, notes


# ── site-wide: llms.txt, robots.txt lines, LocalBusiness schema, image descriptions ─────────────────────────────

_GENERIC_ALT = __import__("re").compile(r"^(img|image|dsc|photo|screenshot|whatsapp|untitled|banner|slide)?[\s_\-]*\d*$|\.(jpe?g|png|webp|gif)$", __import__("re").I)


def site_wide(db, b, bridge, say, alt_limit: int = 10) -> tuple[list[dict[str, str]], list[str]]:
    """The Growth Plan's file answers (llms.txt, robots.txt lines), the business's structured data, and descriptions for images that have a meaningful title but no alt text.
    Each is written once through the bridge, with what was there before kept in the site's own record."""
    import re
    from . import growth_solutions as gs, fix_agent
    done: list[dict[str, str]] = []
    notes: list[str] = []
    led = _done_keys(db, b)
    # 1 files
    if "#files" not in led and bridge.has("files"):
        llms = robots = None
        for a in fix_agent.growth_open(db, b):
            if not a.key.startswith((*fix_agent.GROWTH_FILES, "fix.xray.ai_crawlers")):
                continue
            sol = (a.evidence or {}).get("solution") if isinstance(a.evidence, dict) else None
            sol = sol or gs.build(db, b, a)
            for bl in sol.get("blocks") or []:
                lab, text = (bl.get("label") or "").strip(), (bl.get("text") or "").strip()
                if lab == "llms.txt":
                    titles = re.findall(r"^- \[(.+?)\]\(", text, re.M)
                    if titles and len(set(titles)) * 2 <= len(titles):
                        notes.append("llms.txt waits: most page titles it would list are the same")
                        continue
                    llms = text
                elif lab == "Add to robots.txt":
                    robots = text
        if llms or robots:
            say("Writing llms.txt and robots.txt lines through the bridge")
            res = bridge.set_files(robots_append=robots, llms_txt=llms)
            _record(db, b, "#files", "applied", {"llms_txt": bool(llms), "robots_append": bool(robots)}, "Files written through the bridge.")
            done.append({"code": "wp:files", "label": "Publish " + " and ".join(x for x, v in (("llms.txt", llms), ("the AI-crawler lines in robots.txt", robots)) if v)})
            _ = res
    # 2 structured data
    if "#schema" not in led and bridge.has("schema") and b.name and b.website:
        have = bridge._call("GET", "schema").get("nodes") or []
        open_keys = {a.key for a in fix_agent.growth_open(db, b)}
        wants = any(k.startswith(("fix.xray.org_schema",)) for k in open_keys) or "no_localbusiness_schema" in {p["code"] for p in fix_agent.plan(db, b) if not p.get("done")}
        if wants and not have:
            node: dict[str, Any] = {"@context": "https://schema.org", "@type": "LocalBusiness", "name": b.name, "url": b.website}
            if b.phone:
                node["telephone"] = b.phone
            if b.address:
                addr: dict[str, Any] = {"@type": "PostalAddress", "streetAddress": b.address}
                if getattr(b, "city", None):
                    addr["addressLocality"] = b.city
                node["address"] = addr
            if b.description:
                node["description"] = " ".join(b.description.split())[:300]
            bridge.set_site_schema([node])
            _record(db, b, "#schema", "applied", {"type": "LocalBusiness"}, "LocalBusiness structured data added to every page.")
            done.append({"code": "wp:schema", "label": "Add LocalBusiness structured data to every page"})
    # 3 image descriptions (only where the image's own title says what it shows)
    if bridge.has("media"):
        imgs = bridge.images_missing_alt(1, 40).get("images") or []
        n = 0
        for im in imgs:
            if n >= alt_limit:
                break
            t = " ".join(re.sub(r"[_\-]+", " ", (im.get("title") or "")).split())
            if len(t) < 6 or _GENERIC_ALT.search(t) or not re.search(r"[A-Za-z]{4}", t):
                continue
            bridge.set_alt(int(im["id"]), t)
            n += 1
        if n:
            _record(db, b, "#alt", "applied", {"images": n}, f"{n} image description{'s' if n != 1 else ''} set from the image titles.")
            done.append({"code": "wp:alt", "label": f"Describe {n} image{'s' if n != 1 else ''} (alt text from their own titles)"})
    return done, notes
