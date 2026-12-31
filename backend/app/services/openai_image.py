"""Pictures drawn by OpenAI (GPT Image), for Google posts and blog covers only. The key (OPENAI_IMAGE_API_KEY) is its own setting, so text features never use it.
Roughly US$0.05 a picture at high quality."""
from __future__ import annotations

import base64
import io
import logging

import httpx
from PIL import Image

from ..config import get_settings

log = logging.getLogger("openai_image")
URL = "https://api.openai.com/v1/images/generations"
SIZES = {"post": ("1536x1152", (1200, 900)), "blog": ("1536x864", (1536, 864))}  # both edges must be multiples of 16


class OpenAIImageError(Exception):
    pass


def available() -> bool:
    return bool(get_settings().openai_image_api_key)


def draw(prompt: str, shape: str = "post") -> bytes:
    """The picture as JPEG in the size the post or the blog uses, or OpenAIImageError with the reason."""
    s = get_settings()
    if not s.openai_image_api_key:
        raise OpenAIImageError("Add OPENAI_IMAGE_API_KEY to the server settings to draw pictures with OpenAI.")
    size, final = SIZES[shape]
    try:
        r = httpx.post(URL, headers={"Authorization": f"Bearer {s.openai_image_api_key}"}, timeout=180,
                       json={"model": s.openai_image_model, "prompt": prompt[:4000], "size": size, "quality": s.openai_image_quality, "output_format": "jpeg", "output_compression": 95, "n": 1})
    except httpx.HTTPError as exc:
        raise OpenAIImageError(f"OpenAI did not answer ({exc.__class__.__name__}).") from exc
    if r.status_code == 401:
        raise OpenAIImageError("OpenAI did not accept the key. Check OPENAI_IMAGE_API_KEY.")
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code != 200:
        err = data.get("error") if isinstance(data.get("error"), dict) else {}
        raise OpenAIImageError(f"OpenAI could not draw the picture ({err.get('code') or err.get('message') or r.status_code}).")
    try:
        img = Image.open(io.BytesIO(base64.b64decode(data["data"][0]["b64_json"]))).convert("RGB")
    except (KeyError, IndexError, TypeError, ValueError, OSError) as exc:
        raise OpenAIImageError("OpenAI returned no picture.") from exc
    log.info("OpenAI picture drawn, tokens %s", (data.get("usage") or {}).get("output_tokens"))
    if img.size != final:
        img = img.resize(final, Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=92)
    return out.getvalue()
