"""Website traffic (Google Analytics 4) for a connected Google account / website.

GET /analytics/ga4/start?email=...        -> Google sign-in URL that grants the Analytics permission (needed once per account)
GET /analytics/ga4/by-email?business_id=...  -> the GA4 overview of ONE project's own website (users, sessions, channels, countries, pages, devices, sources)
      optional: property_id=123456789  days=28
GET /analytics/ga4/realtime?business_id=...&property_id=...

Only a project whose access checklist is complete (see app/access.py) gets data: its website, the Google account linked to it, the Analytics
and Search Console permissions, a GA4 property that measures the site, and the site verified in Search Console. The website and the account
are the project's own: they cannot be typed in, so nothing about another site can be read through this route.
"""
import re
import secrets
import time
from typing import Any
from urllib.parse import urlencode

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..config import get_settings
from ..conn_access import only_my_connections, owns_connection
from ..db import get_db
from ..deps import only_mine, owned_business
from .. import access
from ..models import Business, GoogleConnection
from ..serialize import row
from ..services import ga4, gbp
from ..services.gsc import host_of

router = APIRouter(prefix="/analytics/ga4", tags=["ga4-by-email"])


@router.get("/start")
def start(email: str | None = None, user: User = Depends(current_user)):
    """Google's sign-in URL asking for read-only Analytics access, on top of what the account already granted.
    The existing /connections/google/callback finishes it and stores the new permission on the same connection."""
    s = get_settings()
    if not s.google_oauth_enabled:
        raise HTTPException(400, "Google sign-in is not set up: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.")
    if not s.token_encryption_key:
        raise HTTPException(400, "Add TOKEN_ENCRYPTION_KEY to the backend settings first.")
    state = jwt.encode({"sub": user.id, "purpose": "ga4", "nonce": secrets.token_urlsafe(8), "exp": int(time.time()) + 600}, gbp._state_secret(), algorithm="HS256")
    params = {"client_id": s.google_client_id, "redirect_uri": gbp._redirect_uri(), "response_type": "code", "access_type": "offline", "prompt": "consent",
              "include_granted_scopes": "true", "scope": gbp.ALL_SCOPES, "state": state}
    if email:
        params["login_hint"] = email
    return {"url": f"{gbp.AUTH_URL}?{urlencode(params)}"}


@router.get("/by-email")
def ga4_by_email(business_id: int = Query(ge=1), property_id: str | None = Query(None, pattern=r"^\d{3,20}$"), days: int = Query(28, ge=1, le=3700),
                 db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The Google Analytics 4 report of the project's own website (a property that measures it), once the project's access checklist is complete."""
    b = owned_business(db, user, business_id)
    props = access.ga4_properties(db, user, b)  # 409 access_incomplete until every website step is done
    if property_id:
        props = [p for p in props if p["property"] == f"properties/{property_id}"]
        if not props:
            raise HTTPException(404, "That Analytics property does not measure this project's website.")
    conn = b.connection
    try:
        ga = ga4.Ga4(conn)
        reports = [{"property_name": p["name"], "account": p["account"], "websites": p["hosts"]} | ga4.report(ga, p["property"], days) for p in props[:5]]
    except ga4.Ga4Error as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"email": conn.email, "matched": True, "connection": {k: v for k, v in row(conn).items() if k in ("id", "email", "display_name", "status", "last_sync_at")},
            "businesses": [{"id": b.id, "name": b.name, "website": b.website}], "reports": reports}


@router.get("/realtime")
def ga4_realtime(business_id: int = Query(ge=1), property_id: str = Query(pattern=r"^\d{3,20}$"), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """GA4 Realtime overview + Realtime pages for one property of the project's website (the property id comes from /by-email)."""
    b = owned_business(db, user, business_id)
    if f"properties/{property_id}" not in {p["property"] for p in access.ga4_properties(db, user, b)}:
        raise HTTPException(404, "That Analytics property does not measure this project's website.")
    try:
        return ga4.realtime_report(ga4.Ga4(b.connection), f"properties/{property_id}")
    except ga4.Ga4Error as exc:
        raise HTTPException(502, str(exc)) from exc


# ---- Traffic acquisition explorer: one report, any dimension, any filter (the same table as Analytics' Reports > Acquisition > Traffic acquisition)
ACQ_DIMENSIONS = {
    "sessionDefaultChannelGroup": "Channel group", "sessionSourceMedium": "Source / medium", "sessionSource": "Source", "sessionMedium": "Medium",
    "sessionCampaignName": "Campaign", "landingPagePlusQueryString": "Landing page", "country": "Country", "city": "City", "deviceCategory": "Device",
    "browser": "Browser", "operatingSystem": "Operating system", "language": "Language", "newVsReturning": "New or returning",
}
ACQ_METRICS = ["sessions", "totalUsers", "newUsers", "engagedSessions", "engagementRate", "userEngagementDuration", "eventsPerSession", "eventCount", "keyEvents"]


def _acq_row(raw: dict[str, Any], dim: str) -> dict[str, Any]:
    ses = raw.get("sessions") or 0
    return {"name": raw.get(dim, ""), "sessions": int(ses), "users": int(raw.get("totalUsers") or 0), "new_users": int(raw.get("newUsers") or 0),
            "engaged": int(raw.get("engagedSessions") or 0), "engagement_rate": round(100 * (raw.get("engagementRate") or 0), 2),
            "avg_time": round((raw.get("userEngagementDuration") or 0) / ses, 1) if ses else 0, "events_per_session": round(raw.get("eventsPerSession") or 0, 2),
            "events": int(raw.get("eventCount") or 0), "key_events": int(raw.get("keyEvents") or 0)}


@router.get("/acquisition")
def ga4_acquisition(business_id: int = Query(ge=1), dimension: str = Query("sessionDefaultChannelGroup"), q: str = Query("", max_length=120),
                    f: list[str] = Query(default=[], max_length=6), sort: str = Query("sessions"), desc: bool = Query(True), limit: int = Query(25, ge=1, le=250),
                    db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Traffic acquisition for the project's property, for the period chosen in the page header: any one dimension, a text search on it, and drill-down filters
    (f = "dimension:value", each an exact match). Every row has sessions, users, engagement, events and key events; `totals` is the same filter without the dimension."""
    from datetime import datetime, timedelta  # noqa: PLC0415

    from ..services import report_filter  # noqa: PLC0415
    if dimension not in ACQ_DIMENSIONS:
        raise HTTPException(422, "That dimension is not available.")
    sort_key = {"sessions": "sessions", "users": "totalUsers", "new_users": "newUsers", "engaged": "engagedSessions", "engagement_rate": "engagementRate", "avg_time": "userEngagementDuration",
                "events_per_session": "eventsPerSession", "events": "eventCount", "key_events": "keyEvents"}.get(sort, "sessions")
    b = owned_business(db, user, business_id)
    props = access.ga4_properties(db, user, b)
    if not props:
        raise HTTPException(404, "No Google Analytics property measures this website.")
    prop = props[0]["property"]
    ga = ga4.Ga4(b.connection)
    today = datetime.now(ga.timezone(prop)).date()
    flt = report_filter.current()
    end = min(flt.end, today) if flt.has_period else today - timedelta(days=1)
    start = max(min(flt.start, end) if flt.has_period else end - timedelta(days=27), ga4.MIN_DATE)
    exprs: list[dict[str, Any]] = []
    for item in f:
        d, _, v = item.partition(":")
        if d in ACQ_DIMENSIONS and v:
            exprs.append({"filter": {"fieldName": d, "stringFilter": {"matchType": "EXACT", "value": v}}})
    if q.strip():
        exprs.append({"filter": {"fieldName": dimension, "stringFilter": {"matchType": "CONTAINS", "value": q.strip(), "caseSensitive": False}}})
    dim_filter = {"andGroup": {"expressions": exprs}} if exprs else None

    def body(dims: list[str] | None, lim: int) -> dict[str, Any]:
        bd = ga4._body(start, end, ACQ_METRICS, dims, lim)
        if dim_filter:
            bd["dimensionFilter"] = dim_filter
        return bd
    try:
        rows = ga.run(prop, {**body([dimension], limit), "orderBys": [{"metric": {"metricName": sort_key}, "desc": desc}]})
        tot = ga.run(prop, body(None, 1))
    except ga4.Ga4Error as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"dimension": dimension, "dimension_label": ACQ_DIMENSIONS[dimension], "dimensions": ACQ_DIMENSIONS, "period": {"start": start.isoformat(), "end": end.isoformat()},
            "rows": [_acq_row(r, dimension) for r in rows], "totals": _acq_row(tot[0], "name") if tot else None, "filters": f, "query": q}
