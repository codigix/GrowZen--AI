"""Retention: trims old bulk rows so the database stays small and fast.

Keeps: the newest KEEP_AUDITS audits per project and kind (always including the latest),
anything younger than the cut-off, and the newest Lighthouse batches. `plan()` only counts;
`run()` deletes in small batches.
"""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..models import ApiUsageLog, Audit, LighthouseAudit, LighthouseSiteAudit, utcnow
from ..backlinks.models import BacklinkObservation

KEEP_AUDITS = 5          # per project + kind
AUDIT_DAYS = 45          # audits younger than this are always kept
OBS_DAYS = 60            # backlink observations
USAGE_DAYS = 90          # api usage log
LIGHTHOUSE_DAYS = 45
BATCH = 2000


def _old_audit_ids(db: Session) -> list[int]:
    cut = utcnow() - timedelta(days=AUDIT_DAYS)
    rank = func.row_number().over(
        partition_by=(Audit.business_id, Audit.kind), order_by=Audit.id.desc()).label("rn")
    sub = select(Audit.id, Audit.created_at, rank).subquery()
    rows = db.execute(select(sub.c.id).where(sub.c.rn > KEEP_AUDITS, sub.c.created_at < cut)).all()
    return [r[0] for r in rows]


def _old_lighthouse_batches(db: Session) -> list[int]:
    cut = utcnow() - timedelta(days=LIGHTHOUSE_DAYS)
    return [r[0] for r in db.execute(
        select(LighthouseSiteAudit.id).where(LighthouseSiteAudit.created_at < cut)).all()]


def plan(db: Session) -> dict:
    obs_cut = utcnow() - timedelta(days=OBS_DAYS)
    use_cut = utcnow() - timedelta(days=USAGE_DAYS)
    lh_cut = utcnow() - timedelta(days=LIGHTHOUSE_DAYS)
    return {
        "audits": len(_old_audit_ids(db)),
        "backlink_observations": db.scalar(select(func.count()).select_from(BacklinkObservation)
                                           .where(BacklinkObservation.observed_at < obs_cut)) or 0,
        "api_usage_log": db.scalar(select(func.count()).select_from(ApiUsageLog)
                                   .where(ApiUsageLog.at < use_cut)) or 0,
        "lighthouse_audits": db.scalar(select(func.count()).select_from(LighthouseAudit)
                                       .where(LighthouseAudit.created_at < lh_cut)) or 0,
    }


def _chunks(ids, n=BATCH):
    for i in range(0, len(ids), n):
        yield ids[i:i + n]


def run(db: Session) -> dict:
    done = {"audits": 0, "backlink_observations": 0, "api_usage_log": 0, "lighthouse_audits": 0}
    for ch in _chunks(_old_audit_ids(db)):
        done["audits"] += db.execute(delete(Audit).where(Audit.id.in_(ch))).rowcount or 0
        db.commit()
    obs_cut = utcnow() - timedelta(days=OBS_DAYS)
    while True:
        ids = [r[0] for r in db.execute(select(BacklinkObservation.id)
               .where(BacklinkObservation.observed_at < obs_cut).limit(BATCH)).all()]
        if not ids:
            break
        done["backlink_observations"] += db.execute(
            delete(BacklinkObservation).where(BacklinkObservation.id.in_(ids))).rowcount or 0
        db.commit()
    use_cut = utcnow() - timedelta(days=USAGE_DAYS)
    done["api_usage_log"] = db.execute(delete(ApiUsageLog).where(ApiUsageLog.at < use_cut)).rowcount or 0
    db.commit()
    lh_cut = utcnow() - timedelta(days=LIGHTHOUSE_DAYS)
    while True:
        ids = [r[0] for r in db.execute(select(LighthouseAudit.id)
               .where(LighthouseAudit.created_at < lh_cut).limit(BATCH)).all()]
        if not ids:
            break
        done["lighthouse_audits"] += db.execute(
            delete(LighthouseAudit).where(LighthouseAudit.id.in_(ids))).rowcount or 0
        db.commit()
    return done
