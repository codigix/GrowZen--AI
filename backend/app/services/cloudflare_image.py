"""Blog pictures drawn by Cloudflare Workers AI (FLUX.1 schnell; free daily allowance).

Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (a token allowed to use Workers AI) in backend/.env."""
from __future__ import annotations

import base64
import io

import httpx
from PIL import Image

from ..config import get_settings

MODEL = "@cf/black-forest-labs/flux-1-schnell"
MODEL_HD = "@cf/black-forest-labs/flux-2-klein-9b"


class CloudflareImageError(Exception):
    pass


def available() -> bool:
    s = get_settings()
    return bool(s.cloudflare_account_id and s.cloudflare_api_token)


def _run(model: str, prompt: str, multipart: bool) -> bytes | None:
    s = get_settings()
    url = f"https://api.cloudflare.com/client/v4/accounts/{s.cloudflare_account_id}/ai/run/{model}"
    hdr = {"Authorization": f"Bearer {s.cloudflare_api_token}"}
    if multipart:  # FLUX.2 takes a form and draws at the size asked, so the picture is sharp at full width
        r = httpx.post(url, headers=hdr, files={"prompt": (None, prompt[:2000]), "width": (None, "1920"), "height": (None, "1088"), "steps": (None, "4")}, timeout=180)
    else:
        r = httpx.post(url, headers=hdr, json={"prompt": prompt[:2000], "steps": 8}, timeout=120)
    if r.status_code in (401, 403):
        raise CloudflareImageError("Cloudflare did not accept the token (it needs access to Workers AI).")
    try:
        b64 = (r.json().get("result") or {}).get("image")
    except ValueError:
        return None
    return base64.b64decode(b64) if r.status_code == 200 and b64 else None


def draw(prompt: str, ratio: tuple[int, int] = (16, 9)) -> bytes:
    """A picture for the prompt (1920 px wide with FLUX.2 klein; FLUX.1 schnell as the fallback), cropped to the ratio, or CloudflareImageError."""
    if not available():
        raise CloudflareImageError("Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to backend/.env.")
    raw, last = None, ""
    for model, multipart in ((MODEL_HD, True), (MODEL, False)):
        for _ in range(2):
            try:
                raw = _run(model, prompt, multipart)
            except httpx.HTTPError as exc:
                last = str(exc)[:100]
                raw = None
            if raw:
                break
        if raw:
            break
    if not raw:
        raise CloudflareImageError(f"Cloudflare could not draw the picture ({last or 'no picture came back'}).")
    img = Image.open(io.BytesIO(raw)).convert("RGB")
    w, h = img.size
    th = int(w * ratio[1] / ratio[0])
    if th < h:
        top = (h - th) // 2
        img = img.crop((0, top, w, top + th))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=93)
    return out.getvalue()


def blog_prompt(scene: str) -> str:
    """The article's own scene, made a clean editorial photo for a blog header."""
    scene = scene.split(" Realistic photograph")[0].strip()
    return (f"{scene} Professional editorial photograph for a blog header, wide composition, subject centred, soft natural light, rich true colours, "
            "sharp focus, high detail, shallow depth of field. No text, no letters, no logos, no watermarks, no borders.")


def with_title(raw: bytes, title: str, brand: str = "", size: tuple[int, int] = (1920, 1080)) -> bytes:
    """The photo as a 16:9 blog cover with the article's own title printed on it (exact spelling: it is drawn here, not by the model)."""
    from PIL import ImageDraw, ImageOps
    from .post_image import FONTS_BOLD, FONTS_REG, _font, _wrap
    W, H = size
    img = ImageOps.fit(Image.open(io.BytesIO(raw)).convert("RGB"), size, Image.LANCZOS)
    # a soft dark fade over the lower part so the title reads on any photo
    fade = Image.new("L", (1, H), 0)
    for y in range(H):
        t = max(0.0, (y - H * 0.38) / (H * 0.62))
        fade.putpixel((0, y), int(215 * min(1.0, t ** 1.2)))
    img = Image.composite(Image.new("RGB", size, (8, 10, 20)), img, fade.resize(size))
    d = ImageDraw.Draw(img)
    title = " ".join((title or "").split())
    k = W / 1280
    pad, width = int(64 * k), W - int(128 * k)
    for fs in range(int(64 * k), int(31 * k), -2):
        f = _font(FONTS_BOLD, fs, title)
        lines = _wrap(d, title, f, width)
        if len(lines) <= 3:
            break
    lines = lines[:3]
    lh = int(fs * 1.22)
    bf = _font(FONTS_REG, int(26 * k), brand)
    y = H - pad - (int(34 * k) if brand else 0) - lh * len(lines)
    d.rectangle((pad, y - 22, pad + int(72 * k), y - 16), fill=(250, 204, 21))  # small accent bar above the title
    for ln in lines:
        d.text((pad + 3, y + 3), ln, font=f, fill=(0, 0, 0))
        d.text((pad, y), ln, font=f, fill=(255, 255, 255))
        y += lh
    if brand:
        d.text((pad, H - pad - int(22 * k)), brand, font=bf, fill=(226, 232, 240))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=92)
    return out.getvalue()
