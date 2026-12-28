from app.services import content_audit as ca

PAGE = '''export const metadata = {
  title: "Digital Marketing Agency in Pune for Small Business",
  description: "We help small businesses grow online with SEO and ads.",
};
export default function P() {
  return (
    <main>
      <h1>We build websites that bring customers</h1>
      <p>Your data is handled under the Digital Personal Data Protection Act, 2023 and our privacy rules.</p>
      <p>Our team designs, develops and markets your brand.</p>
    </main>
  );
}
'''


def test_prose_skips_meta_and_legal_but_keeps_heading():
    p = ca.prose(PAGE)
    assert any("websites that bring customers" in s for s in p)
    assert not any("Digital Marketing Agency" in s for s in p)
    assert not any("Protection Act" in s for s in p)


def test_refuses_title_line_edit():
    why = ca.valid_edit(PAGE, "Digital Marketing Agency in Pune for Small Business", "Marketing Agency for Small Business", "")
    assert why and "page plans" in why


def test_refuses_legal_edit():
    why = ca.valid_edit(PAGE, "Your data is handled under the Digital Personal Data Protection Act, 2023 and our privacy rules.", "We protect your data well.", "")
    assert why and "legal" in why


def test_refuses_place_only_edit():
    why = ca.valid_edit(PAGE, "Our team designs, develops and markets your brand.", "Our team designs, develops and markets your brand in Pune.", "", {"pune"})
    assert why and "place" in why
    # another business, another city: the guard follows the business, not a fixed list
    assert ca.valid_edit(PAGE, "Our team designs, develops and markets your brand.", "Our team designs, develops and markets your brand in Pune.", "", {"leeds"}) is None
    assert ca.places_of(type("B", (), {"city": "Pimpri-Chinchwad", "area": "Wakad", "target_areas": ["Aundh, Pune"]})()) >= {"pune", "wakad", "pimpri", "pimpri-chinchwad", "aundh"}


def test_allows_real_rewrite_and_no_change():
    assert ca.valid_edit(PAGE, "We build websites that bring customers", "We build websites that win you customers", "") is None
    assert ca.valid_edit(PAGE, "We build websites that bring customers", "We build websites that bring customers", "") == "no change"


class _R:
    def __init__(self, pos, clicks, imp):
        self.position, self.clicks, self.impressions = pos, clicks, imp


def test_route_of_next_paths():
    assert ca.route_of("src/app/(site)/about-us/page.tsx") == "/about-us"
    assert ca.route_of("src/app/(site)/page.tsx") == "/"
    assert ca.route_of("src/components/home/Hero.tsx") is None
    assert ca.route_of("src/pages/AboutUs.tsx") == "/about-us"
    assert ca.route_of("src/pages/Home.tsx") == "/"
    assert ca.route_of("src/pages/blog/[slug].tsx") is None


def test_page_score_prefers_close_to_page_one_and_skips_top_three():
    assert ca.page_score([_R(2.0, 50, 400)])[0] == 0
    assert ca.page_score([_R(12.0, 2, 300)])[0] > ca.page_score([_R(5.0, 1, 300)])[0]
    assert ca.page_score([_R(9.0, 0, 5)])[0] == 0  # too little data to judge
    assert "just off page one" in ca.page_score([_R(12.0, 2, 300)])[2]
    assert "rarely clicked" in ca.page_score([_R(5.0, 1, 300)])[2]


def test_copy_outcome_verdicts():
    from app.services import copy_outcomes as co
    assert co.verdict((100, 12.0, 0.01), (100, 9.0, 0.01)) == "helped"
    assert co.verdict((100, 6.0, 0.03), (100, 9.0, 0.02)) == "hurt"
    assert co.verdict((100, 6.0, 0.03), (100, 6.2, 0.03)) == "no change"
    assert co.verdict((5, 6.0, 0.03), (100, 6.2, 0.03)) == "no data"


def test_auto_is_earned_by_five_merged_changes_none_hurt():
    from datetime import datetime, timedelta, timezone
    from app.services import copy_outcomes as co

    class B:
        id = 1
        seo_autopilot: dict = {}

    class DB:
        def scalars(self, *_a):
            return type("R", (), {"all": staticmethod(lambda: [])})()

    db = DB()

    def entry(days_ago, state="merged", pr=True):
        e = {"at": (datetime.now(timezone.utc) - timedelta(days=days_ago)).isoformat(), "pages": [], "label": "x"}
        if pr:
            e.update(pr="https://github.com/o/r/pull/1", state=state)
        return e

    b = B()
    b.seo_autopilot = {co.LOG: [entry(40 - i) for i in range(4)] + [entry(1, "open")]}
    assert co.earned_auto(db, b)[0] is False  # 4 merged + 1 still waiting for review
    b.seo_autopilot = {co.LOG: [entry(40 - i) for i in range(5)]}
    ok, why = co.earned_auto(db, b)
    assert ok is False and "measured" in why  # no search data to measure with: not earned on faith
    b.seo_autopilot = {co.LOG: [entry(40 - i) for i in range(4)] + [entry(1, "rejected")]}
    assert co.earned_auto(db, b)[0] is False  # a rejected change does not count
