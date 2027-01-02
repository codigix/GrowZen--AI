"""A picture for a Google Business Profile post, made from the post's own words.

Google's rule for post photos: JPG or PNG, 1200 x 900 px (4:3) recommended, at least 400 x 300, 10 KB to 5 MB. Every card here is a 1200 x 900 JPEG.
The card shows the post's headline (its title, or its first sentence), one supporting line (the offer code and dates, the event date, or the second
sentence) and the business name with its place: only what the post already says. Links, phone numbers and hashtags are left off, as Google advises.
This is a designed text card, not a generated photograph: it always matches the post and never shows anything invented.
"""
from __future__ import annotations

import hashlib
import io
import re
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont, ImageOps

W, H = 1200, 900
MIN_W, MIN_H, MAX_BYTES = 400, 300, 5 * 1024 * 1024

# name: (gradient top, gradient bottom, text, accent, soft shape)
STYLES: dict[str, tuple[tuple[int, int, int], tuple[int, int, int], tuple[int, int, int], tuple[int, int, int], tuple[int, int, int]]] = {
    "indigo": ((49, 46, 129), (79, 70, 229), (255, 255, 255), (250, 204, 21), (129, 140, 248)),
    "forest": ((6, 78, 59), (16, 138, 98), (255, 255, 255), (253, 224, 71), (110, 231, 183)),
    "sunset": ((154, 52, 18), (234, 88, 12), (255, 255, 255), (254, 240, 138), (253, 186, 116)),
    "ocean": ((12, 74, 110), (2, 132, 199), (255, 255, 255), (253, 224, 71), (125, 211, 252)),
    "berry": ((131, 24, 67), (219, 39, 119), (255, 255, 255), (254, 240, 138), (249, 168, 212)),
    "light": ((248, 250, 252), (226, 232, 240), (15, 23, 42), (79, 70, 229), (199, 210, 254)),
}
# Barlow is the font of the app itself. It is kept with the app, so a picture looks the same on every server. The others are only for letters it does not have.
ASSETS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
FONTS_BOLD = (str(ASSETS / "Barlow-Bold.ttf"), "C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
              "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf")
FONTS_REG = (str(ASSETS / "Barlow-Regular.ttf"), "C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
             "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf")


FONTS_SEMI = (str(ASSETS / "Barlow-SemiBold.ttf"), *FONTS_BOLD[1:])
INDIC = ("C:/Windows/Fonts/Nirmala.ttc", "C:/Windows/Fonts/Nirmala.ttf", "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf", "/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf")


@lru_cache(maxsize=2048)
def _in_barlow(ch: str) -> bool:
    try:
        f = ImageFont.truetype(FONTS_REG[0], 40)
    except OSError:
        return False
    return bytes(f.getmask(ch)) != bytes(f.getmask("\U000f0000"))  # a letter it does not have is drawn as an empty box


def _font(paths: tuple[str, ...], size: int, text: str = "") -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """`text`: what will be printed. When Barlow does not have all its letters, a font that does is used."""
    if re.search("[\u0900-\u0dff]", text):  # Hindi, Marathi and the other Indian scripts
        paths = INDIC + paths[1:]
    elif not all(c.isspace() or _in_barlow(c) for c in set(text)):
        paths = paths[1:] + paths[:1]
    for p in paths:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)  # Pillow's own scalable font: always there


def clean_text(text: str | None) -> str:
    """The post's words without what Google advises against on a picture: links, phone numbers, hashtags, emoji and extra spaces."""
    t = str(text or "")
    t = re.sub(r"https?://\S+|www\.\S+", " ", t)
    t = re.sub(r"(?<!\d)\+?\d[\d\s().-]{7,}\d(?!\d)", " ", t)
    t = re.sub(r"#\w+", " ", t)
    t = re.sub(r"₹\s*", "Rs.", t)  # Barlow has no rupee sign
    t = re.sub(r"[^\w\s\u0900-\u0dff.,!?'’&%:;()\-–/$€£@]", " ", t)
    return " ".join(t.split())


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", text) if len(s.strip()) > 3]


def _trim(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:.-– ")
    return cut + "…"


LAYOUTS_PHOTO = ("left", "right", "bottom", "split", "center")  # where the words sit on a photo
LAYOUTS_CARD = ("left", "center")
# Chosen by itself on a photo: the photo is asked for with its subject on the right, so the words go left or below. "right" would flip people and clothes, "center" covers the subject.
AUTO_PHOTO = ("left", "split", "bottom")


def pick_layout(layout: str | None, has_photo: bool, avoid: str | None = None) -> str:
    """The layout asked for when it fits; otherwise a different one every time (never the one just shown)."""
    pool = LAYOUTS_PHOTO if has_photo else LAYOUTS_CARD
    if layout in pool:
        return layout
    import random
    pool = AUTO_PHOTO if has_photo else pool
    return random.choice([x for x in pool if x != avoid] or list(pool))


def looks_like_photo(im: Image.Image) -> bool:
    """A profile's "logo" is often a photo of a person or the shop: as a small stamp on another photo it only disturbs. A drawn mark has few colours, or an empty background."""
    small = im.convert("RGBA").resize((64, 64), Image.BILINEAR)
    px = list(small.getdata())
    if sum(1 for p in px if p[3] < 30 or min(p[:3]) >= 235) > len(px) * 0.35:
        return False
    return len({(p[0] >> 4, p[1] >> 4, p[2] >> 4) for p in px}) > 420


def _fit_line(draw: ImageDraw.ImageDraw, text: str, paths: tuple[str, ...], size: int, smallest: int, width: int) -> tuple[str, Any]:
    """One line that always stays inside `width`: a smaller letter first, then fewer words."""
    for s in range(size, smallest - 1, -2):
        f = _font(paths, s, text)
        if draw.textlength(text, font=f) <= width:
            return text, f
    while " " in text and draw.textlength(text + "…", font=f) > width:
        text = text.rsplit(" ", 1)[0].rstrip(",;:.-– ")
    return text + "…", f


def random_style(avoid: str | None = None) -> str:
    import random
    return random.choice([k for k in STYLES if k not in ("light", avoid)])


def pick_style(seed: str, style: str | None = None) -> str:
    if style in STYLES:
        return style
    names = [k for k in STYLES if k != "light"]
    return names[int(hashlib.md5((seed or "x").lower().encode()).hexdigest(), 16) % len(names)]


def _wrap(draw: ImageDraw.ImageDraw, text: str, font, width: int) -> list[str]:
    lines, line = [], ""
    for word in text.split():
        trial = f"{line} {word}".strip()
        if draw.textlength(trial, font=font) <= width or not line:
            line = trial
        else:
            lines.append(line)
            line = word
    if line:
        lines.append(line)
    return lines


def _fit_headline(draw: ImageDraw.ImageDraw, text: str, width: int, max_lines: int = 4) -> tuple[list[str], Any]:
    for size in range(96, 41, -4):
        f = _font(FONTS_BOLD, size, text)
        lines = _wrap(draw, text, f, width)
        if len(lines) <= max_lines:
            return lines, f
    f = _font(FONTS_BOLD, 44, text)
    lines = _wrap(draw, _trim(text, 90), f, width)
    return lines[:max_lines], f


def _date_text(d: date | str | None) -> str:
    if not d:
        return ""
    try:
        x = d if isinstance(d, date) else date.fromisoformat(str(d)[:10])
        return f"{x.day} {x.strftime('%b %Y')}"
    except ValueError:
        return ""


def support_line(post_type: str, body: str, headline: str, *, coupon: str | None = None, starts_on=None, ends_on=None, start_time: str | None = None) -> str:
    when = " – ".join(x for x in (_date_text(starts_on), _date_text(ends_on)) if x)
    if post_type == "Offer":
        return " · ".join(x for x in ((f"Use code {coupon.strip()}" if coupon and coupon.strip() else ""), when) if x)
    if post_type == "Event":
        return " · ".join(x for x in (when, start_time or "") if x)
    rest = [s for s in _sentences(body) if s != headline and s not in headline]
    return _trim(rest[0], 120) if rest else ""


def render(*, business_name: str, place: str | None, title: str | None, body: str | None, post_type: str = "Update", style: str | None = None,
           coupon: str | None = None, starts_on=None, ends_on=None, start_time: str | None = None, background: bytes | None = None, points: list[str] | None = None, logo: bytes | None = None, layout: str | None = None) -> bytes:
    """The post picture as JPEG bytes, W x H. With `background` (a photo), the words are printed over it on a dark fade."""
    body_c, title_c = clean_text(body), clean_text(title)
    sents = _sentences(body_c)
    headline = _trim(title_c or (sents[0] if sents else clean_text(business_name)), 110) or clean_text(business_name) or "Update"
    sub = support_line(post_type, body_c, headline, coupon=coupon, starts_on=starts_on, ends_on=ends_on, start_time=start_time)
    top, bottom, ink, accent, soft = STYLES[pick_style(business_name, style)]

    layout = pick_layout(layout, bool(background))
    photo_img = None
    if background:
        photo_img = Image.open(io.BytesIO(background)).convert("RGB")

    def cover(im: Image.Image, w: int, h: int) -> Image.Image:
        scale = max(w / im.width, h / im.height)
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        l0, t0 = (im.width - w) // 2, (im.height - h) // 2
        return im.crop((l0, t0, l0 + w, t0 + h))

    def gradient(c1, c2, w, h) -> Image.Image:
        g = Image.linear_gradient("L").resize((w, h))
        return Image.composite(Image.new("RGB", (w, h), c2), Image.new("RGB", (w, h), c1), g)

    def side_fade(img: Image.Image, mirror: bool) -> Image.Image:
        fade = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        fp = fade.load()
        for x in range(W):  # dark where the words go, clear where the photo shows
            xx = W - 1 - x if mirror else x
            a = int(205 * max(0.0, 1 - xx / (W * 0.82)) ** 0.8) + 45
            for y in range(H):
                fp[x, y] = (8, 12, 24, min(235, a + int(70 * max(0.0, (y / H - 0.7) / 0.3))))
        return Image.alpha_composite(img.convert("RGBA"), fade).convert("RGB")

    margin, width, align = 90, W - 2 * 90, "l"
    if photo_img is None:
        img = gradient(top, bottom, W, H).convert("RGBA")
        shapes = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sd = ImageDraw.Draw(shapes)
        sd.ellipse((W - 420, -180, W + 160, 400), fill=soft + (70,))
        sd.ellipse((-200, H - 360, 320, H + 160), fill=soft + (55,))
        img = Image.alpha_composite(img, shapes).convert("RGB")
        if layout == "center":
            width, align = 900, "c"
    else:
        ink, accent = (255, 255, 255), (250, 204, 21)
        if layout == "right":
            img = side_fade(ImageOps.mirror(cover(photo_img, W, H)), True)
            width, margin = 660, W - 90 - 660
        elif layout == "bottom":
            img = cover(photo_img, W, H).convert("RGBA")
            m = Image.linear_gradient("L").resize((W, H)).point(lambda v: 0 if v < 70 else min(238, int((v - 70) * 1.5)))
            img = Image.composite(Image.new("RGBA", (W, H), (8, 12, 24, 255)), img, m).convert("RGB")
        elif layout == "split":
            img = gradient(top, bottom, W, H)
            full = cover(photo_img, W, H)
            img.paste(full.crop((W - 640 - 90, 0, W - 90, H)), (560, 0))  # the subject stands right of the middle
            ImageDraw.Draw(img).rectangle((552, 0, 560, H), fill=accent)
            width, margin = 440, 60
        elif layout == "center":
            img = Image.alpha_composite(cover(photo_img, W, H).convert("RGBA"), Image.new("RGBA", (W, H), (8, 12, 24, 158))).convert("RGB")
            width, align = 900, "c"
        else:  # left
            img = side_fade(cover(photo_img, W, H), False)
            width = 660
    d = ImageDraw.Draw(img)
    cx = W // 2
    anchor = "ma" if align == "c" else "la"
    tx = cx if align == "c" else margin

    label = {"Offer": "SPECIAL OFFER", "Event": "EVENT"}.get(post_type)  # an ordinary post needs no label
    mark = None
    if photo_img is not None and logo:
        try:
            mark = Image.open(io.BytesIO(logo)).convert("RGBA")
            if looks_like_photo(mark):
                mark = None
        except Exception:  # noqa: BLE001 - a logo that cannot be read is simply left off
            mark = None
    lf = _font(FONTS_BOLD, 30)
    tw = int(d.textlength(label, font=lf)) if label else -76  # no label: what follows it starts at the margin
    bx = cx - (tw + 48) // 2 if align == "c" else margin
    if label:
        d.rounded_rectangle((bx, 80, bx + tw + 48, 80 + 58), radius=29, fill=accent)
        d.text((bx + 24, 80 + 29), label, font=lf, fill=(17, 24, 39) if accent != (79, 70, 229) else (255, 255, 255), anchor="lm")

    max_lines = 2 if layout == "bottom" else 3 if photo_img is not None else 4
    lines, hf = _fit_headline(d, headline, width, max_lines=max_lines)
    size = getattr(hf, "size", 60)
    lh = int(size * 1.18)
    sf = _font(FONTS_REG, 40 if layout != "split" else 34, sub or "")
    sub_lines = _wrap(d, sub, sf, width)[:2 if photo_img is not None and layout != "split" else 3] if sub else []
    use_points = bool(photo_img is not None and points and layout in ("left", "right", "split"))
    block = len(lines) * lh + 26 + (len(sub_lines) * 52 + 4 if sub_lines else 0)
    y = 190 if label or mark else 120
    if layout == "bottom":
        y = max(170, H - 90 - block)
    elif layout == "center":
        y = max(170, (H - block) // 2)
    for ln in lines:
        d.text((tx, y), ln, font=hf, fill=ink, anchor=anchor)
        y += lh
    rx = cx - 60 if align == "c" else margin
    d.rectangle((rx, y + 18, rx + 120, y + 26), fill=accent)
    if sub_lines:
        for ln in sub_lines:
            d.text((tx, y + 56), ln, font=sf, fill=ink, anchor=anchor)
            y += 52
    if use_points:  # the services this post talks about, as short ticked lines under the text
        pf = _font(FONTS_BOLD, 34 if layout != "split" else 28, " ".join(points[:3]))
        py = y + 70 if sub_lines else y + 56
        for pt in points[:3]:
            if py + 44 > H - 150:
                break
            d.ellipse((margin, py + 4, margin + 34, py + 38), fill=accent)
            d.line((margin + 8, py + 22, margin + 15, py + 29, margin + 27, py + 13), fill=(17, 24, 39), width=5)
            d.text((margin + 50, py + 21), _trim(pt, 22 if layout == "split" else 40), font=pf, fill=ink, anchor="lm")
            py += 52
    if mark is not None:  # the business's logo with a transparent background, above the words so it never covers the photo's subject
        try:
            lg = mark
            # A logo saved with a white backdrop: clear the white connected to the edges so only the mark shows (white inside the mark stays).
            w0, h0 = lg.size
            for corner in ((0, 0), (w0 - 1, 0), (0, h0 - 1), (w0 - 1, h0 - 1)):
                r, g, bl, a = lg.getpixel(corner)
                if a > 0 and min(r, g, bl) >= 235:
                    ImageDraw.floodfill(lg, corner, (255, 255, 255, 0), thresh=40)
            lg = lg.crop(lg.getchannel("A").getbbox())  # without the empty border a small mark would be unreadable
            lg.thumbnail((230, 84), Image.LANCZOS)
            lx = margin + (tw + 76 if label else 0) if layout in ("left", "right", "split") else W - 90 - lg.width
            ly = 60 + (84 - lg.height) // 2
            seen = [p for p in lg.resize((32, 32)).getdata() if p[3] > 120]
            if seen and sum(sum(p[:3]) for p in seen) / len(seen) / 3 < 150:  # a dark mark needs a light plate
                d.rounded_rectangle((lx, ly - 12, lx + lg.width + 32, ly + lg.height + 12), radius=14, fill=(255, 255, 255))
                lx += 16
            img.paste(lg, (lx, ly), lg)
        except Exception:  # noqa: BLE001 - a logo that cannot be read is simply left off
            pass
    sfont = _font(FONTS_REG, 30 if layout != "split" else 26)
    name = _trim(clean_text(business_name), 48 if layout != "split" else 26)
    ff = _font(FONTS_BOLD, 36 if layout != "split" else 30, name)
    if layout == "bottom":
        nx = bx + tw + 48 + 28
        if photo_img is not None:  # the photo can be light here
            d.rounded_rectangle((nx - 4, 80, nx + d.textlength(name, font=ff) + 44, 138), radius=29, fill=(8, 12, 24))
            nx += 20
        d.text((nx, 80 + 29), name, font=ff, fill=ink, anchor="lm")
    else:
        name, ff = _fit_line(d, name, FONTS_BOLD, getattr(ff, "size", 30), 24, width)
        d.text((tx, H - 120), name, font=ff, fill=ink, anchor=anchor)
        if place:
            where, sfont = _fit_line(d, " ".join(w[:1].upper() + w[1:] for w in clean_text(place).split()), FONTS_REG, getattr(sfont, "size", 26), 22, width)
            d.text((tx, H - 70), where, font=sfont, fill=ink, anchor=anchor)

    out = io.BytesIO()
    img.save(out, "JPEG", quality=90, optimize=True)
    data = out.getvalue()
    if len(data) > MAX_BYTES:  # never expected for a flat card, but Google refuses more than 5 MB
        out = io.BytesIO()
        img.save(out, "JPEG", quality=70, optimize=True)
        data = out.getvalue()
    return data


def card_place(b: Any) -> str:
    """The address line printed on a post picture: the business's current street address (without the postcode), else its area and city."""
    addr = re.sub(r"[,\s]*\b\d{5,6}\b\s*$", "", str(getattr(b, "address", None) or "")).strip(" ,")
    city = getattr(b, "city", None)
    addr = re.sub(r"\b(\w+)([,\s]+\1)+$", r"\1", addr, flags=re.I)  # "Wagholi Pune, Pune"
    if addr:
        return addr if not city or city.lower() in addr.lower() else f"{addr}, {city}"
    return ", ".join(x for x in (getattr(b, "area", None), city) if x)


def for_business(b: Any, *, title: str | None, body: str | None, post_type: str = "Update", style: str | None = None, **extra: Any) -> bytes:
    if extra.get("background"):  # a photo: the designed template with the logo, the services and the area
        from . import post_template
        keep = {k: extra.get(k) for k in ("coupon", "starts_on", "ends_on", "start_time", "points", "logo", "price")}
        return post_template.render(b, photo=extra["background"], title=title, body=body, post_type=post_type, layout=extra.get("layout") or "split", **keep)
    place = card_place(b)
    return render(business_name=b.name or "", place=place or None, title=title, body=body, post_type=post_type, style=style, **extra)


def logo_bytes(b: Any) -> bytes | None:
    """The business's logo for its pictures: the one on its own website, else the profile's (often a photo there, which is left off when drawn). None without either."""
    import httpx
    from . import post_template
    if own := post_template.site_logo(getattr(b, "website", None)):
        return own
    url = getattr(b, "logo", None)
    if not url:
        return None
    try:
        r = httpx.get(url, timeout=15, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"})
        return r.content if r.status_code == 200 and (r.headers.get("content-type") or "").startswith("image/") and len(r.content) > 500 else None
    except httpx.HTTPError:
        return None
