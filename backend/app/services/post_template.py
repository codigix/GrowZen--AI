"""The designed post picture (1200 x 900): the business's logo, the search the post is about, its heading, its first line, the services it goes with and the area, set around the photo.

Colours and fonts follow the kind of business and its own logo. Three designs: `split` (the photo in an arch), `left` (a card on the full photo) and `bottom` (the photo above, the words below).
Every word comes from the post or the profile. The fonts are kept with the app (app/assets/fonts, SIL Open Font License), so a picture looks the same on every server."""
from __future__ import annotations

import colorsys
import io
import re
import time
from collections import Counter
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

from PIL import Image, ImageDraw, ImageFont

from . import post_image as pi

W, H = pi.W, pi.H
FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
INDIC = ("C:/Windows/Fonts/Nirmala.ttc", "C:/Windows/Fonts/Nirmala.ttf", "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf", "/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf")
# kind: (words in the category, paper, heading colour, text colour, accent, heading in serif)
THEMES: tuple[tuple[str, str, tuple, tuple, tuple, tuple, bool], ...] = (
    ("fashion", r"dress|cloth|rental|bridal|wedding|boutique|saree|tailor|fashion|jewel|costume|tuxedo", (252, 247, 239), (84, 16, 38), (92, 72, 66), (178, 126, 48), True),
    ("beauty", r"beauty|salon|makeup|spa|nail|hair", (253, 244, 243), (98, 24, 52), (98, 74, 80), (196, 110, 120), True),
    ("food", r"restaurant|cafe|bakery|food|cater|sweet|hotel", (255, 248, 238), (92, 32, 14), (96, 74, 62), (204, 108, 34), True),
    ("health", r"doctor|clinic|hospital|dent|medical|surgeon|onco|physio|health|pharm|diagnos", (243, 250, 249), (12, 62, 72), (66, 92, 98), (22, 148, 140), False),
    ("other", r"", (247, 247, 252), (30, 27, 75), (76, 76, 100), (79, 70, 229), False))
SMALL = {"in", "at", "on", "of", "for", "and", "the", "a", "an", "to", "near", "me"}


def _font(text: str, serif: bool, weight: int, size: int) -> Any:
    if re.search("[\u0900-\u0dff]", text):  # Hindi, Marathi and the other Indian scripts: the design fonts do not have them
        return pi._font(INDIC + (pi.FONTS_BOLD if weight >= 600 else pi.FONTS_REG), size)
    try:
        f = ImageFont.truetype(str(FONTS / ("PlayfairDisplay.ttf" if serif else "PlusJakartaSans.ttf")), size)
        f.set_variation_by_axes([weight])
        return f
    except (OSError, NotImplementedError):
        return pi._font(pi.FONTS_BOLD if weight >= 600 else pi.FONTS_REG, size)


# ------------------------------------------------------------------------------------------------------------------- the logo
_LOGOS: dict[str, tuple[float, bytes | None]] = {}


def _clean_logo(data: bytes) -> Image.Image | None:
    """The mark without its white backdrop and empty border, or None when it is a photo or too small to print."""
    im = Image.open(io.BytesIO(data)).convert("RGBA")
    if pi.looks_like_photo(im):
        return None
    w, h = im.size
    for corner in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
        r, g, b, a = im.getpixel(corner)
        if a > 0 and min(r, g, b) >= 235:
            ImageDraw.floodfill(im, corner, (255, 255, 255, 0), thresh=40)
    box = im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
    im = im.crop(box) if box else im
    return im if max(im.size) >= 110 and min(im.size) >= 28 else None


def site_logo(website: str | None) -> bytes | None:
    """The logo the business shows on its own website (in the page or its structured data), as PNG. The largest usable one, because it has to be printed. Kept for a day."""
    if not website:
        return None
    if (kept := _LOGOS.get(website)) and time.time() - kept[0] < 86400:
        return kept[1]
    from .net import site_client
    best: Image.Image | None = None
    try:
        with site_client(15) as c:
            page = c.get(website if "://" in website else f"https://{website}")
            html = page.text[:1_500_000] if page.status_code == 200 else ""
            found = re.findall(r'"logo"\s*:\s*(?:\{[^{}]*?"url"\s*:\s*)?"([^"]+)"', html)
            for tag in re.findall(r"<img\b[^>]*>", html)[:80]:
                src = re.search(r'\bsrc="([^"]+)"', tag)
                if src and re.search(r"logo", tag, re.I):
                    found.append(src.group(1))
            for u in list(dict.fromkeys(x.replace("\\/", "/").replace("&amp;", "&") for x in found if not x.startswith("data:")))[:6]:
                try:
                    r = c.get(urljoin(str(page.url), u))
                    im = _clean_logo(r.content) if r.status_code == 200 and len(r.content) < 6_000_000 else None
                except Exception:  # noqa: BLE001 - one unreadable picture (an SVG for example): the next one is tried
                    continue
                if im is not None and (best is None or im.width * im.height > best.width * best.height):
                    best = im
    except Exception:  # noqa: BLE001 - the site does not answer: the profile's own logo is used
        return None
    out = None
    if best is not None:
        buf = io.BytesIO()
        best.save(buf, "PNG")
        out = buf.getvalue()
    _LOGOS[website] = (time.time(), out)
    return out


def _brand_colours(mark: Image.Image | None) -> tuple[tuple[int, int, int] | None, tuple[int, int, int] | None]:
    """(the darkest strong colour of the logo, its other strong colour)."""
    if mark is None:
        return None, None
    seen: Counter = Counter()
    for r, g, b, a in mark.convert("RGBA").resize((80, 80)).getdata():
        if a > 200 and colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)[1] > 0.45:
            seen[(r >> 5, g >> 5, b >> 5)] += 1
    top = [tuple(min(255, (v << 5) + 14) for v in c) for c, n in seen.most_common(6) if n > 40]
    dark = next((c for c in top if sum(c) / 3 < 95), None)
    other = next((c for c in top if sum(c) / 3 >= 60 and (dark is None or max(abs(x - y) for x, y in zip(c, dark)) > 90)), None)
    return dark, other


# ------------------------------------------------------------------------------------------------------------------- the words
def _stems(text: str) -> set[str]:
    return {w[:5] for w in re.findall(r"[^\W_]+", text.lower()) if w not in SMALL}


def _title(text: str) -> str:
    return " ".join(w if w[:1].isupper() else w if w in SMALL and i else w[:1].upper() + w[1:] for i, w in enumerate(text.split()))


def short_place(b: Any) -> str:
    """Only the locality and the city: "Wagholi, Pune"."""
    city = _title(" ".join(str(getattr(b, "city", None) or "").split()))
    parts = [_title(" ".join(p.split())) for p in str(getattr(b, "area", None) or "").split(",")]
    if not any(p and p != city and len(p) <= 24 for p in parts):  # no area on record: the word before the city in the address is the locality
        m = re.search(rf"([^\W\d_]{{4,}})[,\s]+{re.escape(city)}\b", str(getattr(b, "address", None) or ""), re.I) if city else None
        parts = [_title(m.group(1))] if m and m.group(1).lower() not in ("road", "near", "colony", city.lower()) else []
    names = [p for p in parts if p and len(p) <= 24 and not re.search(r"\d|\broad\b|\bstudio\b", p, re.I)]
    order = [*names, city] if city and city not in names else names
    return ", ".join(list(dict.fromkeys(order))[:2])


def service_names(b: Any) -> list[str]:
    """The services, short and without the place, one for each meaning ("cloths on rent in wagholi" and "Rental Clothes" are the same)."""
    here = _stems(f"{getattr(b, 'city', '') or ''} {getattr(b, 'area', '') or ''} {short_place(b)}")
    out, seen = [], []
    for s in getattr(b, "services", None) or []:
        name = re.sub(r"\s+(in|near|at)\s+.*$", "", " ".join(str((s.get("name") if isinstance(s, dict) else s) or "").split()), flags=re.I)
        key = _stems(name) - here
        if name and key and key not in seen and len(name) <= 30:
            seen.append(key)
            out.append(re.sub(r"\bCloths\b", "Clothes", _title(name)))
    return out


def subject(b: Any, title: str | None, body: str | None) -> str:
    """What the post is about in the customer's words: the service it names, the heading counting more than the text. Else the category."""
    head, text = _stems(title or ""), _stems(body or "")
    best, score = "", 0.0
    for n in service_names(b):
        k = _stems(n)
        got = (sum(2 for w in k if w in head) + sum(1 for w in k if w in text)) / len(k)
        if k <= (head | text) and got > score:
            best, score = n, got
    return best or _title(str(getattr(b, "primary_category", None) or ""))


def chips(b: Any, about: str, points: list[str] | None, count: int = 3) -> list[str]:
    """What else the business does: the lines the post talks about first, then the services nearest to the subject."""
    out, seen, near = [], [_stems(about)], _stems(about)
    rest = service_names(b)
    for x in [*(points or []), *sorted(rest, key=lambda n: -len(_stems(n) & near))]:
        x = _title(" ".join(str(x).split()))
        k = _stems(x)
        if k and k not in seen and len(x) <= 30:
            seen.append(k)
            out.append(x)
    return out[:count]


# ------------------------------------------------------------------------------------------------------------------- drawing
def _cover(im: Image.Image, w: int, h: int, fx: float = 0.5, fy: float = 0.5) -> Image.Image:
    """The photo cut to w x h around the point (fx, fy) of it."""
    k = max(w / im.width, h / im.height)
    im = im.resize((max(w, round(im.width * k)), max(h, round(im.height * k))), Image.LANCZOS)
    x = min(max(0, round(im.width * fx - w / 2)), im.width - w)
    y = min(max(0, round(im.height * fy - h / 2)), im.height - h)
    return im.crop((x, y, x + w, y + h))


def _shape(size: tuple[int, int], draw) -> Image.Image:
    """A mask with smooth edges: drawn three times as large, then reduced."""
    m = Image.new("L", (size[0] * 3, size[1] * 3), 0)
    draw(ImageDraw.Draw(m))
    return m.resize(size, Image.LANCZOS)


def _arch(w: int, h: int) -> Image.Image:
    def go(d):
        d.ellipse((0, 0, w * 3, w * 3), fill=255)
        d.rectangle((0, w * 3 // 2, w * 3, h * 3), fill=255)
    return _shape((w, h), go)


def _round(w: int, h: int, r: int) -> Image.Image:
    return _shape((w, h), lambda d: d.rounded_rectangle((0, 0, w * 3 - 1, h * 3 - 1), radius=r * 3, fill=255))


def _spaced(d: ImageDraw.ImageDraw, x: float, y: float, text: str, font: Any, fill: tuple, gap: float) -> None:
    for ch in text:
        d.text((x, y), ch, font=font, fill=fill, anchor="ls")
        x += d.textlength(ch, font=font) + gap


def _spaced_w(d: ImageDraw.ImageDraw, text: str, font: Any, gap: float) -> float:
    return sum(d.textlength(c, font=font) + gap for c in text) - gap


def _balanced(d: ImageDraw.ImageDraw, text: str, font: Any, w: int) -> list[str]:
    """Wrapped into lines of similar length, so no single word is left on the last one."""
    lines = pi._wrap(d, text, font, w)
    for narrower in range(w - 20, w // 2, -20):
        trial = pi._wrap(d, text, font, narrower)
        if len(trial) != len(lines) or any(d.textlength(x, font=font) > narrower for x in trial):
            break
        lines = trial
    return lines


class _Look:
    def __init__(self, b: Any, mark: Image.Image | None):
        cat = str(getattr(b, "primary_category", None) or "")
        self.kind, _, self.paper, self.head, self.text, self.accent, self.serif = next(t for t in THEMES if re.search(t[1], cat, re.I))
        if self.kind == "other":
            dark, other = _brand_colours(mark)
            self.head, self.accent = dark or self.head, other or dark or self.accent


def _words(img: Image.Image, look: _Look, x: int, w: int, y0: int, y1: int, *, eyebrow: str, headline: str, sub: str, tags: list[str], most: int = 76, badge: bool = False) -> None:
    """Keyword line, heading, short rule, first line of the post and the services, between y0 and y1: the largest heading that leaves room for the rest."""
    d = ImageDraw.Draw(img)
    eb = eyebrow.upper()
    es, gap = 23, 3.0
    while es > 15 and _spaced_w(d, eb, _font(eb, False, 700, es), gap) > w - (36 if badge else 0):
        es, gap = es - 1, max(1.0, gap - 0.3)
    ef = _font(eb, False, 700, es)
    cf = _font("".join(tags), False, 600, 22)

    def rows() -> list[list[tuple[str, float]]]:
        out: list[list[tuple[str, float]]] = []
        room = 0.0
        for t in tags:
            tw = d.textlength(t, font=cf) + 40
            if tw > w:
                continue
            if out and tw <= room:
                out[-1].append((t, tw))
                room -= tw + 12
            else:
                out.append([(t, tw)])
                room = w - tw - 12
        return out
    chip_rows = rows()
    best = None
    for drop in range(3):  # when it is too full: first one row of services less, then the first line of the post goes
        cr = chip_rows[:max(1, len(chip_rows) - 1)] if drop and chip_rows else chip_rows
        for size in range(most, 39, -2):
            hf = _font(headline, look.serif, 700, size)
            lines = _balanced(d, headline, hf, w)
            if len(lines) > 4 or any(d.textlength(ln, font=hf) > w for ln in lines):
                continue
            sf = _font(sub, False, 500, 27)
            sl = pi._wrap(d, sub, sf, w)[:3] if sub and drop < 2 else []
            lh = round(size * 1.16)
            total = (es + 24 if eb else 0) + len(lines) * lh + 42 + (len(sl) * 38 + 20 if sl else 0) + (len(cr) * 58 if cr else 0)
            if total <= y1 - y0:
                best = (hf, lines, lh, sf, sl, cr, total)
                break
        if best:
            break
    if best is None:
        hf = _font(headline, look.serif, 700, 40)
        best = (hf, pi._wrap(d, headline, hf, w)[:3], 46, hf, [], [], y1 - y0)
    hf, lines, lh, sf, sl, cr, total = best
    y = y0 + max(0, (y1 - y0 - total) // 2)
    if eb:
        if badge:
            bw = _spaced_w(d, eb, ef, gap) + 36
            d.rounded_rectangle((x, y - 6, x + bw, y + es + 12), radius=8, fill=look.accent)
            _spaced(d, x + 18, y + es - 1, eb, ef, (255, 255, 255), gap)
        else:
            _spaced(d, x, y + es - 2, eb, ef, look.accent, gap)
        y += es + 24
    for ln in lines:
        d.text((x, y), ln, font=hf, fill=look.head)
        y += lh
    y += 18
    d.rounded_rectangle((x, y, x + 74, y + 4), radius=2, fill=look.accent)
    y += 24
    for ln in sl:
        d.text((x, y), ln, font=sf, fill=look.text)
        y += 38
    y += 20 if sl else 0
    for row in cr:
        cx = float(x)
        for t, tw in row:
            d.rounded_rectangle((cx, y, cx + tw, y + 44), radius=22, outline=look.accent, width=2)
            d.text((cx + tw / 2, y + 22), t, font=cf, fill=look.head, anchor="mm")
            cx += tw + 12
        y += 58


def _foot(img: Image.Image, look: _Look, x: int, y: int, w: int, place: str, site: str) -> None:
    d = ImageDraw.Draw(img)
    f, g = _font(place, False, 600, 23), _font(site, False, 500, 23)
    if place:
        d.ellipse((x, y - 17, x + 16, y - 1), fill=look.accent)
        d.polygon(((x + 2, y - 5), (x + 14, y - 5), (x + 8, y + 7)), fill=look.accent)
        d.ellipse((x + 5, y - 12, x + 11, y - 6), fill=look.paper)
        d.text((x + 28, y), place, font=f, fill=look.head, anchor="ls")
    if site and (28 + d.textlength(place, font=f) + 30 + d.textlength(site, font=g) if place else d.textlength(site, font=g)) <= w:
        d.text((x + w, y), site, font=g, fill=look.text, anchor="rs")


def _mark(img: Image.Image, look: _Look, b: Any, mark: Image.Image | None, x: int, y: int, w: int, h: int) -> None:
    """The logo inside this box, left and centred on its height; without one the name is set as a wordmark."""
    if mark is not None:
        k = min(w / mark.width, h / mark.height)
        lg = mark.resize((max(1, round(mark.width * k)), max(1, round(mark.height * k))), Image.LANCZOS)
        img.paste(lg, (x, y + (h - lg.height) // 2), lg)
        return
    d = ImageDraw.Draw(img)
    name = pi.clean_text(getattr(b, "name", "") or "")
    size = 40
    while size > 20 and d.textlength(name, font=_font(name, look.serif, 700, size)) > w * 1.6:
        size -= 2
    d.text((x, y + h // 2), name, font=_font(name, look.serif, 700, size), fill=look.head, anchor="lm")


def render(b: Any, *, photo: bytes, title: str | None, body: str | None, post_type: str = "Update", coupon: str | None = None, starts_on: Any = None, ends_on: Any = None, start_time: str | None = None,
           points: list[str] | None = None, logo: bytes | None = None, layout: str = "split") -> bytes:
    text, head = pi.clean_text(body), pi.clean_text(title)
    sents = pi._sentences(text)
    headline = pi._trim(head or (sents[0] if sents else pi.clean_text(getattr(b, "name", ""))), 84).rstrip(".")
    sub = pi._trim(pi.support_line(post_type, text, headline, coupon=coupon, starts_on=starts_on, ends_on=ends_on, start_time=start_time), 105)
    mark = None
    if logo:
        try:
            mark = _clean_logo(logo)
        except Exception:  # noqa: BLE001 - unreadable: the name is set in letters instead
            mark = None
    look = _Look(b, mark)
    about, place = subject(b, title, body), short_place(b)
    town = place.split(",")[-1].strip()
    badge = {"Offer": "Special offer", "Event": "Event"}.get(post_type)
    eyebrow = badge or (f"{about} in {town}" if about and town and town.lower() not in about.lower() else about)
    tags = chips(b, about, points)
    site = re.sub(r"^www\.", "", re.sub(r"^https?://|/.*$", "", str(getattr(b, "website", None) or "").strip()))
    pic = Image.open(io.BytesIO(photo)).convert("RGB")
    say = {"eyebrow": eyebrow, "headline": headline, "sub": sub, "tags": tags, "badge": bool(badge)}

    if layout == "left":  # a card on the full photo
        img = _cover(pic, W, H)
        cw, ch = 590, 800
        shade = Image.new("L", (W, H), 0)
        shade.paste(_round(cw, ch, 30).point(lambda v: v * 70 // 255), (58, 62))
        img.paste((10, 8, 14), (0, 0), shade)
        card = Image.new("RGB", (cw, ch), look.paper)
        ImageDraw.Draw(card).rounded_rectangle((16, 16, cw - 17, ch - 17), radius=20, outline=look.accent, width=1)
        _mark(card, look, b, mark, 52, 48, 260, 140)
        _words(card, look, 52, cw - 104, 212, ch - 92, **say, most=68)
        _foot(card, look, 52, ch - 48, cw - 104, place, site)
        img.paste(card, (50, 50), _round(cw, ch, 30))
    elif layout == "bottom":  # the photo above, the words below in two columns
        img = Image.new("RGB", (W, H), look.paper)
        img.paste(_cover(pic, W, 500, 0.5, 0.33), (0, 0))
        ImageDraw.Draw(img).rectangle((0, 500, W, 505), fill=look.accent)
        mw, mh = 290, 190
        img.paste(Image.new("RGB", (mw, mh), look.paper), (60, 410), _round(mw, mh, 24))
        lg = Image.new("RGB", (mw - 40, mh - 36), look.paper)
        _mark(lg, look, b, mark, 0, 0, mw - 40, mh - 36)
        img.paste(lg, (80, 428))
        _words(img, look, 400, W - 400 - 60, 528, H - 74, **say, most=60)
        d = ImageDraw.Draw(img)
        d.rectangle((60, H - 62, W - 60, H - 61), fill=look.accent)
        _foot(img, look, 60, H - 24, W - 120, place, site)
    else:  # the photo in an arch
        img = Image.new("RGB", (W, H), look.paper)
        aw, ah, ax, ay = 500, 830, 650, 70
        ring = _arch(aw + 36, ah + 18)
        inner = Image.new("L", ring.size, 0)
        inner.paste(_arch(aw + 30, ah + 15), (3, 3))
        img.paste(look.accent, (ax - 18, ay - 18), ring)
        img.paste(look.paper, (ax - 18, ay - 18), inner)
        img.paste(_cover(pic, aw, ah, 0.67), (ax, ay), _arch(aw, ah))
        _mark(img, look, b, mark, 70, 54, 280, 160)
        _words(img, look, 70, 530, 236, H - 100, **say, most=74)
        _foot(img, look, 70, H - 48, 530, place, site)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=92, optimize=True)
    return out.getvalue()
