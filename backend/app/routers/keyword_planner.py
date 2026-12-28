"""Google Ads Keyword Planner: search volume, competition and CPC bid ranges for a keyword."""
import logging

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db, release_connection
from ..deps import owned_business
from ..models import Keyword, KeywordReport
from ..services import google_ads_client as ads
from ..services import topic_validation

log = logging.getLogger("seo.keyword_planner")


def _business_vocab(db: Session, user: User, business_id: int | None) -> set[str] | None:
    """The business's own words (profile + recurring tracked-keyword words), or None without a business. 404 for a project the user cannot open.
    Only reads: tracked keywords are never changed here."""
    b = owned_business(db, user, business_id)
    if b is None:
        return None
    tracked = db.scalars(select(Keyword.keyword).where(Keyword.business_id == b.id)).all()
    vocab = topic_validation.business_vocabulary(topic_validation.business_profile_texts(b), list(tracked))
    return vocab or None


def _cached_difficulty(db: Session, business_id: int, keywords: list[str], country: str) -> dict[str, dict]:
    """SEO difficulty already worked out for these keywords (by the difficulty endpoints, remembered in memory for an hour: searches are never saved in the database), keyed by keyword in lower case.
    Same key as POST /businesses/{id}/seo/keyword-difficulty/batch with no places, so a score checked there shows here without a new lookup."""
    from ..services import report_cache
    out = {}
    for k in keywords:
        key = " ".join(k.lower().split())[:255]
        payload = report_cache.get(db, business_id, "difficulty", key, country, None) if key else None
        if isinstance(payload, dict) and payload.get("score") is not None:
            out[key] = {"score": payload["score"], "saved_at": payload.get("saved_at")}
    left = {" ".join(k.lower().split())[:255] for k in keywords} - set(out)
    if left:  # scores saved in the database before searches were kept in memory only
        rows = db.execute(select(KeywordReport.keyword, KeywordReport.payload, KeywordReport.fetched_at).where(
            KeywordReport.business_id == business_id, KeywordReport.kind == "difficulty", KeywordReport.country == country[:2],
            KeywordReport.places == "", KeywordReport.keyword.in_(list(left)))).all()
        for kw, payload, at in rows:
            if isinstance(payload, dict) and payload.get("score") is not None:
                out[kw] = {"score": payload["score"], "saved_at": at.isoformat() if at else None}
    return out

router = APIRouter(prefix="/keyword-planner", tags=["keyword-planner"], dependencies=[Depends(current_user)])


@router.get("/metrics")
def keyword_metrics(
    keyword: str = Query(..., description="Seed keyword to look up"),
    limit: int = Query(50, ge=1, le=1000, description="Max number of keyword ideas to return"),
    include_monthly: bool = Query(False, description="Include per-month search volume history (larger payload)"),
    country: str | None = Query(None, max_length=2, description="ISO country code for the search location (default: India)"),
):
    try:
        ideas = ads.keyword_ideas([keyword], limit=limit, include_monthly=include_monthly, geo_target=ads.geo_target_for(country))
    except ads.GoogleAdsNotConfigured as exc:
        raise HTTPException(503, str(exc)) from exc
    except ads.GoogleAdsRequestError as exc:
        raise HTTPException(502, {"error": exc.code, "messages": exc.details}) from exc

    if not ideas:
        raise HTTPException(404, "No data found for this keyword")

    return {"seed_keyword": keyword, "returned": len(ideas), "limit": limit, "keywords": ideas}


TOPIC_HISTORY_MONTHS = 24  # 15 are needed for a year-on-year comparison of 3-month averages; 24 leaves room for a missing month


@router.get("/topics")
def topics(
    keyword: str = Query(..., min_length=1, max_length=100, description="Seed keyword to find blog topics for"),
    limit: int = Query(50, ge=1, le=500, description="Max validated topics to return"),
    country: str | None = Query(None, max_length=2, description="ISO country code for the search location (default: India)"),
    min_volume: int = Query(topic_validation.DEFAULT_MIN_VOLUME, ge=0, le=100000, description="Below this many searches a month, growth figures are marked low confidence"),
    places: str | None = Query(None, max_length=300, description="Comma-separated place names (the business's city, area) that make a keyword local"),
    business_id: int | None = Query(None, description="The project: its profile and tracked keywords count for relevance, and SEO difficulty already checked for it is attached"),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Keyword Planner ideas for the seed, validated for the Topic Finder: spam removed (and listed with the reason), duplicates merged,
    relevance, 3-month and year-on-year growth from monthly averages, a confidence for the trend, intent, and paid competition / CPC kept
    apart from SEO difficulty (never computed here: only a score already checked is attached). Same Planner call as /metrics, which is unchanged."""
    business_vocab = _business_vocab(db, user, business_id)
    release_connection(db)  # the Planner call can take many seconds: the database connection is not held meanwhile
    geo = ads.geo_target_for(country)
    fetch = min(limit + 25, 1000)  # a little extra, since spam and duplicates are taken out
    history_note = None
    try:
        try:
            ideas = ads.keyword_ideas([keyword], limit=fetch, include_monthly=True, geo_target=geo, history_months=TOPIC_HISTORY_MONTHS)
        except ads.GoogleAdsRequestError as exc:  # a longer window refused: the default 12 months still give 3-month growth
            log.warning("Planner refused %s months of history (%s); retrying with the default 12", TOPIC_HISTORY_MONTHS, exc.details)
            ideas = ads.keyword_ideas([keyword], limit=fetch, include_monthly=True, geo_target=geo)
            history_note = "Only the last 12 months were available, so year-on-year growth could not be worked out."
    except ads.GoogleAdsNotConfigured as exc:
        raise HTTPException(503, str(exc)) from exc
    except ads.GoogleAdsRequestError as exc:
        raise HTTPException(502, {"error": exc.code, "messages": exc.details}) from exc

    if not ideas:
        raise HTTPException(404, "No data found for this keyword")

    place_list = [p.strip() for p in (places or "").split(",") if p.strip()]
    result = topic_validation.validate_ideas(keyword, ideas, min_volume=min_volume, places=place_list, business_vocab=business_vocab)
    rows = result["keywords"][:limit]
    country_code = (country or "IN").upper()
    if business_id is not None:
        kept = _cached_difficulty(db, business_id, [r["keyword"] for r in rows], country_code)
        for r in rows:
            r["seo_difficulty"] = kept.get(" ".join(r["keyword"].lower().split()))
    return {
        "seed_keyword": keyword,
        "country": country_code,
        "business_context": business_vocab is not None,
        "source": "Google Ads Keyword Planner",
        "returned": len(rows),
        "from_planner": len(ideas),
        "rejected": result["rejected"],
        "duplicates_merged": result["duplicates_merged"],
        "hidden_weak": sum(1 for r in rows if r["hidden_by_default"]),
        "min_volume": min_volume,
        "history_note": history_note,
        "keywords": rows,
        "notes": [
            "Growth compares the average of the last 3 months with the 3 months before; year-on-year compares it with the same 3 months a year earlier.",
            "Keyword Planner rounds volumes into steps, so a change of one step is marked as a possible rounding effect.",
            "Paid competition and CPC come from Google Ads advertisers; they are not SEO difficulty.",
        ],
    }


class ScreenIn(BaseModel):
    keywords: list[str] = Field(..., max_length=500)
    business_id: int | None = None


@router.post("/screen")
def screen(body: ScreenIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Spam and business-fit verdict for keywords such as the Topic Finder's seed chips: with business_id, a keyword sharing no word with the
    business's profile or its recurring keywords is marked hidden too. Read-only: tracked keywords are never changed or deleted."""
    vocab = _business_vocab(db, user, body.business_id)
    return {"business_context": vocab is not None, "keywords": topic_validation.screen_keywords([str(k)[:200] for k in body.keywords], vocab)}
