from types import SimpleNamespace

from app.services import growth_issues as gi


def _b(enabled=True, **policy):
    return SimpleNamespace(seo_autopilot={"enabled": enabled, "policy": policy})


def test_label_follows_the_projects_policy():
    assert gi.autopilot_label(_b(website_changes="auto"), "fix.site.meta.duplicate@x") == "Autopilot: the autopilot does it"
    assert gi.autopilot_label(_b(ai_pages="ask"), "fix.xray.direct_answer") == "Autopilot: the autopilot prepares it, you approve"
    assert gi.autopilot_label(_b(website_changes="never"), "fix.site.meta.duplicate") is None
    assert gi.autopilot_label(_b(enabled=False, website_changes="auto"), "fix.site.meta.duplicate") is None


def test_fixes_the_autopilot_does_not_do_keep_their_own_label():
    for k in ("fix.gbp.posts", "fix.listing.bing", "fix.chatgpt.feed", "fix.rank.maps", "fix.xray.author"):
        assert gi.autopilot_label(_b(website_changes="auto", code_fixes="auto"), k) is None
