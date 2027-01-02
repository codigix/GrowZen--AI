"""Regression tests for Backlink Fix #3: lru_cache on registrable_domain and is_directory.

Proves caching doesn't change categorization, domain resolution, or directory
detection for any URL pattern the backlink system encounters.
"""
import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg2://bevisiby_user:oMx5BKZD3Y9GtJzuwyvX@127.0.0.1:5433/bevisiby_seo_local",
)

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.backlinks.urls import registrable_domain
from app.competitors.intel import is_directory

_engine = create_engine("postgresql+psycopg2://bevisiby_user:oMx5BKZD3Y9GtJzuwyvX@127.0.0.1:5433/bevisiby_seo_local")


@pytest.fixture
def db():
    with Session(_engine) as s:
        yield s


# ---------------------------------------------------------------------------
# 1. registrable_domain correctness with caching
# ---------------------------------------------------------------------------
class TestRegistrableDomainCache:
    CASES = [
        ("example.com", "example.com"),
        ("www.example.com", "example.com"),
        ("sub.example.com", "example.com"),
        ("example.co.uk", "example.co.uk"),
        ("sub.example.co.uk", "example.co.uk"),
        ("example.co.in", "example.co.in"),
        ("deep.sub.example.com", "example.com"),
        ("192.168.1.1", "192.168.1.1"),
        ("", ""),
        ("localhost", "localhost"),
    ]

    @pytest.mark.parametrize("host,expected", CASES)
    def test_domain_resolution(self, host, expected):
        registrable_domain.cache_clear()
        assert registrable_domain(host) == expected

    def test_repeated_calls_same_result(self):
        registrable_domain.cache_clear()
        r1 = registrable_domain("sub.example.com")
        r2 = registrable_domain("sub.example.com")
        assert r1 == r2 == "example.com"
        assert registrable_domain.cache_info().hits >= 1

    def test_different_subdomains_same_registrable(self):
        registrable_domain.cache_clear()
        assert registrable_domain("www.example.com") == registrable_domain("mail.example.com")

    def test_cache_bounded(self):
        """Cache maxsize is 4096 — won't grow unbounded."""
        assert registrable_domain.cache_info().maxsize == 4096


# ---------------------------------------------------------------------------
# 2. is_directory correctness with caching
# ---------------------------------------------------------------------------
class TestIsDirectoryCache:
    DIRECTORY_HOSTS = [
        "practo.com", "justdial.com", "sulekha.com", "linkedin.com",
        "facebook.com", "yelp.com", "tripadvisor.com", "trustpilot.com",
    ]
    NON_DIRECTORY_HOSTS = [
        "example.com", "myblog.net", "custom-clinic.com", "news-site.org",
    ]

    @pytest.mark.parametrize("host", DIRECTORY_HOSTS)
    def test_known_directories(self, host):
        is_directory.cache_clear()
        assert is_directory(host) is True

    @pytest.mark.parametrize("host", NON_DIRECTORY_HOSTS)
    def test_non_directories(self, host):
        is_directory.cache_clear()
        assert is_directory(host) is False

    def test_subdomain_of_directory(self):
        is_directory.cache_clear()
        assert is_directory("in.linkedin.com") is True

    def test_repeated_calls_same_result(self):
        is_directory.cache_clear()
        r1 = is_directory("practo.com")
        r2 = is_directory("practo.com")
        assert r1 == r2 is True
        assert is_directory.cache_info().hits >= 1

    def test_cache_bounded(self):
        assert is_directory.cache_info().maxsize == 4096


# ---------------------------------------------------------------------------
# 3. categorize uses cached registrable_domain correctly
# ---------------------------------------------------------------------------
class TestCategorizeWithCache:
    def test_social_domain(self):
        from app.services.backlink_checker import categorize
        registrable_domain.cache_clear()
        r = categorize("https://www.linkedin.com/company/test", None, None)
        assert r["key"] == "social"

    def test_blog_by_path(self):
        from app.services.backlink_checker import categorize
        registrable_domain.cache_clear()
        r = categorize("https://example.com/blog/my-post", None, None)
        assert r["key"] == "blog"

    def test_directory_site(self):
        from app.services.backlink_checker import categorize
        registrable_domain.cache_clear()
        r = categorize("https://www.justdial.com/page", None, None)
        assert r["key"] == "directory"

    def test_comment_placement(self):
        from app.services.backlink_checker import categorize
        registrable_domain.cache_clear()
        r = categorize("https://example.com/page", "comment", None)
        assert r["key"] == "comment"

    def test_same_domain_different_paths(self):
        from app.services.backlink_checker import categorize
        registrable_domain.cache_clear()
        r1 = categorize("https://example.com/blog/post", None, None)
        r2 = categorize("https://example.com/about", None, None)
        assert r1["key"] == "blog"
        assert r2["key"] == "website"

    def test_malformed_url(self):
        from app.services.backlink_checker import categorize
        registrable_domain.cache_clear()
        r = categorize("", None, None)
        assert "key" in r

    def test_url_with_query_and_fragment(self):
        from app.services.backlink_checker import categorize
        registrable_domain.cache_clear()
        r = categorize("https://medium.com/article?ref=1#top", None, None)
        assert r["key"] == "blog"


# ---------------------------------------------------------------------------
# 4. is_referral_only uses cached functions correctly
# ---------------------------------------------------------------------------
class TestIsReferralOnlyWithCache:
    def test_content_platform_not_referral(self):
        from app.backlinks.urls import is_referral_only
        registrable_domain.cache_clear()
        is_directory.cache_clear()
        assert is_referral_only("https://medium.com/my-article", "social") is False

    def test_directory_is_referral(self):
        from app.backlinks.urls import is_referral_only
        registrable_domain.cache_clear()
        is_directory.cache_clear()
        assert is_referral_only("https://justdial.com/listing", "directory") is True

    def test_regular_site_not_referral(self):
        from app.backlinks.urls import is_referral_only
        registrable_domain.cache_clear()
        is_directory.cache_clear()
        assert is_referral_only("https://example.com/page", "website") is False


# ---------------------------------------------------------------------------
# 5. Full pipeline: _link_out produces identical output with caches warm
# ---------------------------------------------------------------------------
class TestLinkOutWithCache:
    def test_output_identical_cold_vs_warm(self, db):
        from app.backlinks.hub import _rows, _link_out, own_domain, metrics_for, brand_terms
        from app.backlinks import quality
        from app.models import Business

        biz = db.get(Business, 20)
        if not biz:
            pytest.skip("Business 20 not in DB")
        domain = own_domain(db, biz.id)
        if not domain:
            pytest.skip("No domain for business 20")

        scores = quality.scores_for(db, biz.id)
        rows = _rows(db, domain)
        mets = metrics_for(db, sorted({d for _, _, d in rows}))
        brand = brand_terms(biz, domain)

        # Cold run
        registrable_domain.cache_clear()
        is_directory.cache_clear()
        cold = [_link_out(bl, page, dom, scores.get(dom), mets.get(dom), brand) for bl, page, dom in rows]

        # Warm run (caches populated)
        warm = [_link_out(bl, page, dom, scores.get(dom), mets.get(dom), brand) for bl, page, dom in rows]

        assert len(cold) == len(warm)
        for c, w in zip(cold, warm):
            assert c == w, f"Mismatch on link {c.get('id')}"

    def test_tenant_isolation(self, db):
        """Different businesses produce different results despite shared cache."""
        from app.backlinks.hub import _rows, own_domain
        from app.models import Business

        registrable_domain.cache_clear()
        is_directory.cache_clear()

        biz20 = db.get(Business, 20)
        if not biz20:
            pytest.skip("Business 20 not in DB")
        d20 = own_domain(db, biz20.id)
        r20 = _rows(db, d20) if d20 else []

        # Find another business with backlinks
        from sqlalchemy import text
        other_id = db.execute(text(
            "SELECT DISTINCT b.id FROM businesses b "
            "JOIN bi_tracked_targets t ON t.business_id = b.id "
            "WHERE b.id != 20 LIMIT 1"
        )).scalar()

        if other_id:
            d_other = own_domain(db, other_id)
            r_other = _rows(db, d_other) if d_other else []
            if r20 and r_other:
                ids_20 = {r[0].id for r in r20}
                ids_other = {r[0].id for r in r_other}
                assert ids_20 != ids_other or d20 == d_other
