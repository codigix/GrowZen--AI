"""OpenAI draws the post and blog pictures with a key of its own; when it cannot, the next service does (offline)."""
import base64
import io

import httpx
import pytest
from PIL import Image

from app.config import get_settings
from app.services import nvidia_image as ni, openai_image as oi


def _answer(monkeypatch, status, body):
    asked = []

    def post(url, headers=None, json=None, timeout=None):
        asked.append((url, headers, json))
        return httpx.Response(status, json=body)
    monkeypatch.setattr(oi.httpx, "post", post)
    return asked


def _picture():
    out = io.BytesIO()
    Image.new("RGB", (1536, 1152), (10, 90, 60)).save(out, "JPEG")
    return {"data": [{"b64_json": base64.b64encode(out.getvalue()).decode()}], "usage": {"output_tokens": 5}}


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setattr(get_settings(), "openai_image_api_key", "image-key")
    monkeypatch.setattr(get_settings(), "openai_api_key", "")


def test_a_post_picture_comes_in_googles_size_and_uses_only_the_image_key(monkeypatch, key):
    asked = _answer(monkeypatch, 200, _picture())
    assert Image.open(io.BytesIO(ni.draw("a lehenga on a rail"))).size == (1200, 900)
    url, headers, body = asked[0]
    assert url.endswith("/images/generations") and headers["Authorization"] == "Bearer image-key" and body["size"] == "1536x1152"
    from app.services import ai
    assert not ai._key_for("openai")  # text writing never sees it


def test_the_next_service_draws_when_openai_cannot(monkeypatch, key):
    _answer(monkeypatch, 429, {"error": {"code": "insufficient_quota"}})
    monkeypatch.setattr(get_settings(), "nvidia_api_key", "n")
    monkeypatch.setattr(ni, "_draw", lambda p: b"nvidia")
    assert ni.draw("x") == b"nvidia"
    monkeypatch.setattr(get_settings(), "nvidia_api_key", "")
    with pytest.raises(ni.NvidiaImageError, match="insufficient_quota"):
        ni.draw("x")


def test_a_line_nobody_wrote_is_not_printed_on_the_picture():
    said = "Choosing a lehenga. Book a fitting at our studio. Lehenga Rental, Bridal Wear Rental"
    assert ni.real_points(["Lehenga Rental", "Free Fitting Session", "Book a Fitting"], said) == ["Lehenga Rental", "Book a Fitting"]
    assert ni.real_points("not a list", said) == []


def test_long_lines_stay_inside_and_a_photo_is_not_used_as_a_logo():
    from PIL import ImageDraw
    from app.services import post_image as pi
    d = ImageDraw.Draw(Image.new("RGB", (1200, 900)))
    text, font = pi._fit_line(d, "Studio, Kesnand Road, Kaleodha, Wagholi, Pune, Maharashtra, India, near the old market and the school", pi.FONTS_REG, 30, 22, 440)
    assert d.textlength(text, font=font) <= 440 and text.startswith("Studio")
    mark = Image.new("RGB", (200, 200), (255, 255, 255))
    ImageDraw.Draw(mark).ellipse((40, 40, 160, 160), fill=(20, 90, 200))
    assert not pi.looks_like_photo(mark)
    noisy = Image.merge("RGB", [Image.effect_noise((64, 64), 120) for _ in range(3)])
    assert pi.looks_like_photo(noisy)
    assert all(pi.pick_layout(None, True) in pi.AUTO_PHOTO for _ in range(20))
