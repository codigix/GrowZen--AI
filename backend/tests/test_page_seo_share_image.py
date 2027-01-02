"""Tests for cover photo caching in /share-image endpoint."""
import time
from unittest.mock import MagicMock, patch, PropertyMock

import pytest


@pytest.fixture(autouse=True)
def _clear_cache():
    from app.routers import page_seo
    page_seo._photo_cache.clear()
    yield
    page_seo._photo_cache.clear()


def _make_biz(cover_photo=None):
    b = MagicMock()
    b.id = 42
    b.name = "Test Biz"
    b.website = "https://example.com"
    b.cover_photo = cover_photo
    b.social_accounts = {}
    b.country = "IN"
    b.contact_name = None
    b.address = None
    b.city = None
    b.phone = None
    b.lat = None
    b.lng = None
    return b


def test_photo_cached_across_calls():
    """Cover photo bytes are downloaded once and reused."""
    from app.routers.page_seo import _photo_cache

    biz = _make_biz(cover_photo="https://example.com/photo.jpg")
    db = MagicMock()
    db.scalar.return_value = None
    db.scalars.return_value = []

    fake_photo = b"\xff\xd8fake-jpeg-data"
    call_count = 0

    original_get = None

    def patched_get(self_or_url, *args, **kwargs):
        nonlocal call_count
        url = self_or_url if isinstance(self_or_url, str) else args[0] if args else ""
        if "photo" in str(url):
            call_count += 1
            resp = MagicMock()
            resp.content = fake_photo
            return resp
        return original_get(self_or_url, *args, **kwargs)

    with patch("app.routers.page_seo._http") as mock_http, \
         patch("app.services.page_tags.share_card", return_value=b"\xff\xd8fake"):
        mock_http.get.side_effect = lambda url, **kw: MagicMock(content=fake_photo) if "photo" in url else MagicMock(text="<html></html>", url="https://example.com", status_code=200)

        from app.routers.page_seo import share_image
        share_image(url="https://example.com/page", b=biz, db=db)
        share_image(url="https://example.com/page", b=biz, db=db)

        photo_calls = sum(1 for c in mock_http.get.call_args_list if "photo" in str(c))
        assert photo_calls == 1, f"Photo should be fetched once, got {photo_calls}"


def test_photo_cache_expires():
    """Expired photo cache triggers a re-download."""
    from app.routers.page_seo import _photo_cache, _PHOTO_TTL

    photo_url = "https://example.com/photo.jpg"
    _photo_cache[photo_url] = (time.time() - _PHOTO_TTL - 1, b"old-data")

    biz = _make_biz(cover_photo=photo_url)
    db = MagicMock()
    db.scalar.return_value = None
    db.scalars.return_value = []

    with patch("app.routers.page_seo._http") as mock_http, \
         patch("app.services.page_tags.share_card", return_value=b"\xff\xd8fake"):
        mock_http.get.return_value = MagicMock(content=b"new-photo", text="<html></html>", url="https://example.com", status_code=200)

        from app.routers.page_seo import share_image
        share_image(url="https://example.com/page", b=biz, db=db)

        photo_calls = sum(1 for c in mock_http.get.call_args_list if "photo" in str(c))
        assert photo_calls == 1


def test_no_cover_photo_skips_cache():
    """Business without cover_photo doesn't touch the cache."""
    from app.routers.page_seo import _photo_cache

    biz = _make_biz(cover_photo=None)
    db = MagicMock()
    db.scalar.return_value = None
    db.scalars.return_value = []

    with patch("app.routers.page_seo._http") as mock_http, \
         patch("app.services.page_tags.share_card", return_value=b"\xff\xd8fake"):
        mock_http.get.return_value = MagicMock(text="<html></html>", url="https://example.com", status_code=200)

        from app.routers.page_seo import share_image
        share_image(url="https://example.com/page", b=biz, db=db)

        assert len(_photo_cache) == 0


def test_uses_shared_http_client():
    """Cover photo download uses the shared _http client, not bare httpx.get."""
    biz = _make_biz(cover_photo="https://example.com/photo.jpg")
    db = MagicMock()
    db.scalar.return_value = None
    db.scalars.return_value = []

    with patch("app.routers.page_seo._http") as mock_http, \
         patch("app.services.page_tags.share_card", return_value=b"\xff\xd8fake"):
        mock_http.get.return_value = MagicMock(content=b"photo-bytes", text="<html></html>", url="https://example.com", status_code=200)

        from app.routers.page_seo import share_image
        share_image(url="https://example.com/page", b=biz, db=db)

        assert mock_http.get.called, "Should use _http shared client"
