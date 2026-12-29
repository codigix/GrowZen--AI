from types import SimpleNamespace as NS

from app.services import blog_publishing_settings as bps


def test_destination_comes_only_from_saved_connections():
    assert bps.destination(None, None)["connected"] is False
    react = NS(status="connected", default_status="draft", blog_url="https://x.io/blog", last_error=None)
    assert bps.destination(None, react)["kind"] == "react"
    wp = NS(status="connected", method="wordpress", base_url="https://w.io", last_error=None)
    d = bps.destination(wp, None)
    assert d["kind"] == "wordpress" and d["label"] == "WordPress"
    bad = bps.destination(NS(status="error", method="wordpress", base_url=None, last_error="401 bad login"), None)
    assert bad["connected"] is False and "401" in bad["error"]
    both = bps.destination(wp, react)
    assert both["label"] == "React.js website blog API and WordPress" and both["also"] == "wordpress"
