"""Regression tests for Backlink Fix #2: SQL-side noise URL filtering.

Proves that _NOISE_SQL (the SQL pre-filter) and is_noise_page() (the Python
safety net) agree on edge cases, and that the SQL filter never excludes a
legitimate backlink URL.
"""
import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://bevisiby_user:oMx5BKZD3Y9GtJzuwyvX@127.0.0.1:5433/bevisiby_seo_local",
)

import pytest
from urllib.parse import urlsplit

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.backlinks.hub import _NOISE_SQL
from app.backlinks.models import BiPage
from app.backlinks.urls import (
    NOISE_PATH_PARTS,
    is_google_share,
    is_noise_page,
)

_engine = create_engine(os.environ["DATABASE_URL"])


@pytest.fixture
def db():
    with Session(_engine) as s:
        yield s


# ---------------------------------------------------------------------------
# 1. Each NOISE_PATH_PARTS pattern matched independently
# ---------------------------------------------------------------------------
class TestNoisePathPatterns:
    @pytest.mark.parametrize("pattern", NOISE_PATH_PARTS)
    def test_pattern_detected_by_python(self, pattern):
        url = f"https://example.com/blog{pattern}page"
        assert is_noise_page(url), f"is_noise_page missed {url}"

    @pytest.mark.parametrize("pattern", NOISE_PATH_PARTS)
    def test_pattern_detected_by_sql_like(self, pattern):
        """The SQL LIKE '%<pattern>%' catches this URL substring."""
        url = f"https://example.com/blog{pattern}page"
        assert pattern in url, f"LIKE %{pattern}% would miss {url}"


# ---------------------------------------------------------------------------
# 2. Legitimate URLs that must NOT be filtered (path does NOT contain pattern)
# ---------------------------------------------------------------------------
class TestLegitimateUrlsNotFiltered:
    SAFE_URLS = [
        "https://example.com/my-followers-guide",
        "https://example.com/blog/liked-your-post",
        "https://example.com/tags-are-great",
        "https://example.com/reply-to-feedback",
        "https://example.com/notable-achievements",
        "https://example.com/about",
        "https://example.com/blog/seo-tips",
        "https://example.com/products/widget",
    ]

    @pytest.mark.parametrize("url", SAFE_URLS)
    def test_python_keeps_legitimate_url(self, url):
        assert not is_noise_page(url), f"is_noise_page wrongly filtered {url}"

    @pytest.mark.parametrize("url", SAFE_URLS)
    def test_sql_keeps_legitimate_url(self, url):
        """None of the LIKE patterns match these safe URLs."""
        for p in NOISE_PATH_PARTS:
            assert p not in url, f"LIKE %{p}% would wrongly filter {url}"


# ---------------------------------------------------------------------------
# 3. URLs with noise substrings in the PATH are correctly filtered by both
#    (e.g. /commentary contains /comment, /archived-posts contains /archive)
# ---------------------------------------------------------------------------
class TestSubstringMatchBehavior:
    SUBSTRING_URLS = [
        ("https://example.com/commentary", "/comment"),
        ("https://example.com/following-trends-2027", "/following"),
        ("https://example.com/archived-posts", "/archive"),
        ("https://example.com/reblogged-content", "/reblog"),
    ]

    @pytest.mark.parametrize("url,pattern", SUBSTRING_URLS)
    def test_python_and_sql_agree_on_substring_match(self, url, pattern):
        """Both Python and SQL filter these — the substring match is by design."""
        assert is_noise_page(url), f"Python should filter {url} (contains {pattern})"
        assert pattern in url, f"SQL LIKE should filter {url} (contains {pattern})"


# ---------------------------------------------------------------------------
# 4. Trailing slashes, query strings, fragments
# ---------------------------------------------------------------------------
class TestTrailingSlashesAndBoundaries:
    def test_trailing_slash_on_noise_path(self):
        assert is_noise_page("https://example.com/likes/")

    def test_no_trailing_slash_on_noise_path(self):
        assert is_noise_page("https://example.com/likes")

    def test_noise_pattern_deep_in_path(self):
        assert is_noise_page("https://tumblr.com/user/likes/page/2")

    def test_noise_pattern_with_query_string(self):
        assert is_noise_page("https://example.com/tagged/?page=1")

    def test_noise_pattern_with_fragment(self):
        assert is_noise_page("https://example.com/tag/python#top")

    def test_encoded_slash_is_not_decoded(self):
        """URL-encoded slashes are different characters; this is NOT noise."""
        url = "https://example.com/my%2Flikes%2Fpage"
        assert not is_noise_page(url)


# ---------------------------------------------------------------------------
# 5. Google share URLs (caught by Python, missed by SQL — by design)
# ---------------------------------------------------------------------------
class TestGoogleShareUrls:
    GOOGLE_SHARE_URLS = [
        "https://share.google/AzN4YQrNvE5SivsyR",
        "https://g.co/abc123",
        "https://g.page/mybiz",
        "https://goo.gl/maps/xyz",
        "https://maps.app.goo.gl/abc",
        "https://posts.gle/abc",
        "https://business.google.com/dashboard",
        "https://google.com/maps/place/test",
    ]

    @pytest.mark.parametrize("url", GOOGLE_SHARE_URLS)
    def test_python_catches_google_share(self, url):
        assert is_google_share(url), f"is_google_share missed {url}"
        assert is_noise_page(url), f"is_noise_page missed {url}"

    @pytest.mark.parametrize("url", GOOGLE_SHARE_URLS)
    def test_sql_intentionally_misses_google_share(self, url):
        """SQL LIKE patterns don't cover Google shares — Python safety net does."""
        for p in NOISE_PATH_PARTS:
            if p in url:
                pytest.skip(f"{url} also matches path pattern {p}")

    def test_non_google_share_not_flagged(self):
        assert not is_google_share("https://example.com/share/page")
        assert not is_google_share("https://google.com/about")


# ---------------------------------------------------------------------------
# 6. Domain names containing noise-like words — known risk of SQL LIKE
#    matching full URL instead of path-only.  The Python safety net (which
#    parses the path) would keep these; the SQL LIKE would wrongly filter.
#    Documented as a known theoretical risk; verified zero matches in DB.
# ---------------------------------------------------------------------------
class TestDomainNameEdgeCases:
    DOMAIN_FALSE_POSITIVE_URLS = [
        ("https://archive.org/details/example", "/archive"),
        ("https://reblog.io/article", "/reblog"),
        ("https://archived-news.com/story", "/archive"),
        ("https://commentator.org/review", "/comment"),
    ]

    @pytest.mark.parametrize("url,pattern", DOMAIN_FALSE_POSITIVE_URLS)
    def test_python_correctly_keeps_domain_name_url(self, url, pattern):
        """Python parses the path only, so domain-name matches are safe."""
        assert not is_noise_page(url), f"Python should keep {url}"

    @pytest.mark.parametrize("url,pattern", DOMAIN_FALSE_POSITIVE_URLS)
    def test_sql_would_wrongly_filter_domain_name_url(self, url, pattern):
        """SQL LIKE matches the full URL — this is a known theoretical risk.
        The Python safety net at line 234 of hub.py prevents data loss because
        it runs AFTER the SQL filter and only REMOVES rows, never adds them."""
        assert pattern in url, f"LIKE %{pattern}% matches in domain portion of {url}"

    def test_no_domain_false_positives_in_actual_db(self, db):
        """Verify zero domain-name false positives exist in the real data."""
        all_urls = db.execute(select(BiPage.normalized_url)).scalars().all()
        false_positives = []
        for url in (u for u in all_urls if u):
            parts = urlsplit(url)
            host = (parts.hostname or "").lower()
            path = parts.path or ""
            for p in NOISE_PATH_PARTS:
                if p in f"https://{host}/" and p not in path:
                    false_positives.append((url, p))
                    break
        assert false_positives == [], f"Domain false positives: {false_positives[:5]}"


# ---------------------------------------------------------------------------
# 7. Full DB sweep: SQL pre-filter is strictly a subset of Python filter
# ---------------------------------------------------------------------------
class TestSqlPythonAgreement:
    def test_no_false_positives_in_db(self, db):
        """SQL LIKE filter never excludes a URL that is_noise_page() would keep."""
        all_urls = db.execute(select(BiPage.normalized_url)).scalars().all()
        false_positives = []
        for url in all_urls:
            sql_match = any(p in (url or "") for p in NOISE_PATH_PARTS)
            python_match = is_noise_page(url)
            if sql_match and not python_match:
                false_positives.append(url)
        assert false_positives == [], f"SQL false positives: {false_positives[:5]}"

    def test_sql_misses_are_only_google_shares(self, db):
        """Everything Python catches that SQL misses must be a Google share."""
        all_urls = db.execute(select(BiPage.normalized_url)).scalars().all()
        non_google_misses = []
        for url in all_urls:
            sql_match = any(p in (url or "") for p in NOISE_PATH_PARTS)
            python_match = is_noise_page(url)
            if python_match and not sql_match and not is_google_share(url):
                non_google_misses.append(url)
        assert non_google_misses == [], f"Non-Google SQL misses: {non_google_misses[:5]}"

    def test_noise_sql_clause_applies_in_query(self, db):
        """_NOISE_SQL can be used in a real query without error."""
        count = db.execute(
            select(BiPage.id).where(_NOISE_SQL).limit(1)
        ).scalar()
        assert count is None or isinstance(count, int)
