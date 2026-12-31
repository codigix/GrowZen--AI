"""A background photo for a post picture, drawn by NVIDIA's image models (build.nvidia.com, NVIDIA_API_KEY).

The post's own words are still printed by post_image.render on top, so the headline and the business name are always
exact and readable; the model only supplies the scene. It is asked for no text, no letters, no logos."""
from __future__ import annotations

import base64
import io
import logging
import re
from typing import Any

import httpx
from PIL import Image

from ..config import get_settings
from . import openai_image

log = logging.getLogger("nvidia_image")
BASE = "https://ai.api.nvidia.com/v1/genai"
# Tried in order; the first that answers wins. (model path, request builder)
MODELS = (
    ("black-forest-labs/flux.2-klein-4b", lambda p, seed: {"prompt": p, "width": 1024, "height": 768, "steps": 4}),
)


class NvidiaImageError(Exception):
    pass


def available() -> bool:
    return bool(get_settings().nvidia_api_key) or openai_image.available()


def prompt_for(category: str | None, topic: str, place: str | None, post_type: str = "Update") -> str:
    kind = {"Offer": "a bright, inviting promotional scene", "Event": "a lively event atmosphere"}.get(post_type, "a clean, professional marketing photo")
    where = f" in {place}" if place else ""
    return (f"{kind} for a {category or 'local business'}{where}, about: {topic[:160]}. Realistic photograph, natural light, shallow depth of field, "
            "the subject on the right side of the frame, a calm out-of-focus background on the left, high quality, no borders, no frames, no boxes. "
            "No text, no letters, no words, no logos, no watermarks.")


def _image_from(data: dict[str, Any]) -> bytes | None:
    b64 = None
    if isinstance(data.get("artifacts"), list) and data["artifacts"]:
        a = data["artifacts"][0]
        if a.get("finishReason") not in (None, "SUCCESS"):
            raise NvidiaImageError(f"The image model refused this prompt ({a.get('finishReason')}).")
        b64 = a.get("base64")
    b64 = b64 or data.get("image") or (data.get("data") or [{}])[0].get("b64_json")
    return base64.b64decode(b64) if b64 else None


def background(category: str | None, topic: str, place: str | None, post_type: str = "Update", seed: int = 0) -> bytes:
    """A 1200 x 900 JPEG scene, or NvidiaImageError with the reason."""
    key = get_settings().nvidia_api_key
    if not key:
        raise NvidiaImageError("Add NVIDIA_API_KEY to the server settings to draw pictures with NVIDIA.")
    return _draw(prompt_for(category, topic, place, post_type))


def _draw(prompt: str) -> bytes:
    key = get_settings().nvidia_api_key
    if not key:
        raise NvidiaImageError("Add NVIDIA_API_KEY to the server settings to draw pictures with NVIDIA.")
    seed = 0
    last = ""
    for model, build in MODELS:
        try:
            r = httpx.post(f"{BASE}/{model}", headers={"Authorization": f"Bearer {key}", "Accept": "application/json"}, json=build(prompt, seed), timeout=90)
        except httpx.HTTPError as exc:
            last = f"{model}: {exc.__class__.__name__}"
            continue
        if r.status_code in (401, 403):
            raise NvidiaImageError("NVIDIA did not accept the API key (or it has no access to image models). Check NVIDIA_API_KEY.")
        if r.status_code >= 400:
            try:
                last = f"{model}: {r.json().get('detail') or r.json().get('title') or r.status_code}"
            except ValueError:
                last = f"{model}: HTTP {r.status_code}"
            log.info("nvidia image %s", last)
            continue
        raw = _image_from(r.json())
        if raw:
            img = Image.open(io.BytesIO(raw)).convert("RGB")
            img = img.resize((1200, 900), Image.LANCZOS)
            out = io.BytesIO()
            img.save(out, "JPEG", quality=92)
            return out.getvalue()
        last = f"{model}: no image returned"
    raise NvidiaImageError(f"NVIDIA could not draw the picture ({last}).")


HEALTH = ("doctor", "clinic", "hospital", "dentist", "medical", "surgeon", "oncolog", "physician", "health", "therapist", "pharmacy")


def real_points(points: Any, said: str) -> list[str]:
    """Only the lines whose every word is in the post or the business's services: the AI once printed a "Free Fitting Session" nobody promised."""
    known = {w[:5] for w in re.findall(r"[^\W_]+", said.lower())}
    out = [str(x).strip()[:32] for x in (points if isinstance(points, list) else []) if str(x).strip()]
    return [x for x in out if all(len(w) < 3 or w[:5] in known for w in re.findall(r"[^\W_]+", x.lower()))][:3]


def plan_for(b: Any, title: str | None, body: str | None, post_type: str = "Update") -> dict[str, Any]:
    """What the picture shows and says, worked out from THIS post and the business's own services: {"scene": photo prompt, "points": up to 3 short service lines}.
    The points come only from the post's words and the services the business lists, never invented."""
    from . import ai
    cat = (getattr(b, "primary_category", None) or "").strip()
    place = ", ".join(x for x in (getattr(b, "area", None), getattr(b, "city", None)) if x)
    services = ", ".join(str(s.get("name")) for s in (getattr(b, "services", None) or []) if isinstance(s, dict) and s.get("name"))[:300]
    health = any(h in cat.lower() for h in HEALTH)
    rule = ("This is a healthcare business: show a calm, clean, EMPTY Indian clinic or consultation room (Indian decor, no people at all). NEVER show patients, doctors, faces, bodies, wounds, scans or procedures. " if health
            else "Show the service being done or enjoyed in an Indian setting. If a person fits the service, describe ONE Indian person (South Asian features and skin tone, wearing attire that suits the service and occasion, for example Indian bridal or festive wear for weddings), natural and respectful, not a stereotype. ")
    scene, points = "", []
    try:
        out = ai.complete_json("You art-direct photos for Google Business Profile posts in India. Reply with JSON {\"scene\": \"...\", \"points\": [\"...\"]}. "
                               "scene: ONE sentence (max 45 words) describing a realistic photo that fits the post. "
                               f"{rule}Never include text, letters, logos, prices or brand names in the scene. "
                               "points: 2 or 3 very short lines (max 4 words each, Title Case) naming the services or benefits the post talks about; use ONLY what the post text or the listed services say, never invent offers, prices or claims.",
                               f"Business: {getattr(b, 'name', '')} ({cat or 'local business'}{', ' + place if place else ''}). Listed services: {services or 'not listed'}.\n"
                               f"Post type: {post_type}. Post title: {title or '-'}\nPost text: {(body or '')[:900]}", max_tokens=300)
        scene = str(out.get("scene") or "").strip()
        points = real_points(out.get("points"), " ".join([title or "", body or "", services]))
    except Exception:  # noqa: BLE001 - the plain prompt below is used instead
        pass
    if not scene:
        scene = prompt_for(cat, (title or body or "")[:160], place or None, post_type)
        return {"scene": scene + " Set in India.", "points": points}
    prefix = "Interior still-life of an empty, unoccupied Indian room with nobody in it, no people, no human figures, no hands, no reflections of people. " if health else "Photographed in India. "
    return {"scene": (f"{prefix}{scene} Realistic photograph, natural light, shallow depth of field, the subject on the right side of the frame, a calm out-of-focus background on the left, "
                      "high quality, no borders, no frames, no boxes. No text, no letters, no words, no logos, no watermarks." + (" No people." if health else "")), "points": points}


def draw(prompt: str) -> bytes:
    """Draw the photo for an already written prompt: OpenAI first when it is set up, NVIDIA when it is not or could not."""
    if openai_image.available():
        try:
            return openai_image.draw(prompt)
        except openai_image.OpenAIImageError as exc:
            if not get_settings().nvidia_api_key:
                raise NvidiaImageError(str(exc)) from exc
            log.warning("%s NVIDIA is tried next.", exc)
    return _draw(prompt)
