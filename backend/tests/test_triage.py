"""The autopilot lists the problems first, ranks them, and works in that order."""
from types import SimpleNamespace

from app.services import triage

BASE = ["audit", "fix_critical", "site_gaps", "code_fixes", "indexing", "services", "competitors", "keywords", "page_plans", "website_changes", "backlinks", "link_building"]


class _Db:
    def execute(self, q):
        return SimpleNamespace(all=lambda: [("pending", 3), ("failed", 1)])

    def rollback(self):
        pass


def _b(ap):
    return SimpleNamespace(id=1, seo_autopilot=ap)


def test_problems_are_ranked_most_serious_first_and_unmeasured_ones_are_not_listed():
    ap = {"audit_summary": {"critical": 2, "serious": 5, "areas": ["indexing"]},
          "backlink_health": {"risk": "High", "review_toxic": 18, "toxic_share": 61.2, "links_broken": 30, "trend": {}},
          "link_drafts": [{"status": "draft"}, {"status": "sent"}]}
    items = triage.build(_Db(), _b(ap))
    sev = [i["severity"] for i in items]
    assert sev == sorted(sev, key=lambda s: triage.RANK[s])
    assert items[0]["severity"] == "critical"
    assert {i["step"] for i in items} >= {"fix_critical", "code_fixes", "backlinks", "website_changes", "link_building"}
    assert triage.build(_Db(), _b({})) == [i for i in triage.build(_Db(), _b({}))]  # nothing measured: only the queue is read
    assert all(i["step"] == "website_changes" for i in triage.build(_Db(), _b({})))


def test_serious_steps_move_up_but_research_dependent_steps_keep_their_place():
    items = [triage.build(_Db(), _b({"backlink_health": {"links_broken": 40, "trend": {}}}))[0]]
    out = triage.order(BASE, items)
    assert out[0] == "audit" and out[1] == "backlinks"
    assert sorted(out) == sorted(BASE)
    assert out.index("competitors") < out.index("keywords") < out.index("page_plans")


def test_nothing_serious_keeps_the_normal_order():
    assert triage.order(BASE, []) == BASE
    low = [{"severity": "medium", "step": "backlinks", "count": 1, "title": "", "why": ""}]
    assert triage.order(BASE, low) == BASE
    page = [{"severity": "critical", "step": "page_plans", "count": 1, "title": "", "why": ""}]
    assert triage.order(BASE, page) == BASE  # a step that depends on research is never pulled forward


def test_audit_findings_are_listed_by_who_can_fix_them(monkeypatch):
    from app.services import seo_autopilot as ap

    def fake(db, b, level):
        rows = {"critical": [{"code": "c1", "title": "Pages blocked from Google", "count": 3, "who": "agent", "how": "Remove noindex", "area": "Indexing", "done": False}],
                "serious": [{"code": "s1", "title": "Large layout shifts", "count": 5, "who": "you", "how": "Needs a developer", "area": "Performance", "done": False},
                            {"code": "s2", "title": "Already fixed", "count": 2, "who": "agent", "how": "", "area": "x", "done": True}],
                "warning": [{"code": "w1", "title": "Filtered pages duplicate the blog list", "count": 8, "who": "agent", "how": "Canonical", "area": "Duplicates", "done": False}]}
        return {"items": rows[level]}
    monkeypatch.setattr(ap, "critical_report", fake)
    items = triage.build(_Db(), _b({"audit_summary": {"critical": 9}, "xray_site": {"aeo": 45, "geo": 75, "pages": 133}}))
    by = {i["title"]: i for i in items}
    assert by["Pages blocked from Google"]["severity"] == "critical" and by["Pages blocked from Google"]["owner"] == "agent"
    assert by["Large layout shifts"]["owner"] == "you" and by["Large layout shifts"]["severity"] == "high"
    assert "Already fixed" not in by
    assert by["Pages weak for AI answers (AEO)"]["step"] == "ai_pages" and "Pages weak for AI search (GEO)" not in by
    assert not any(i["title"] == "Critical site problems" for i in items)  # the detail replaces the kept counts
    assert triage.order(BASE, items)[:2] == ["audit", "fix_critical"]
