"""What a profile change replaced: the value before and after, kept with the history entry so it can be read later and put back."""
from __future__ import annotations

from typing import Any

from ..models import ActivityLog, Business
from .google_changes import _same

# Fields that can be put back with one click, through the same path as an edit by hand.
UNDOABLE = ("name", "phone", "additional_phones", "website", "description", "services", "hours", "special_hours", "more_hours", "open_status", "opening_date", "booking_url", "action_links", "labels")
NEEDS_OLD = ("name", "phone", "hours", "open_status")  # Google does not take these empty


class UndoError(ValueError):
    pass


def equal(field: str, a: Any, z: Any) -> bool:
    if (a or None) == (z or None):
        return True
    return bool(a) and bool(z) and field in ("name", "phone", "website", "hours") and _same(field, a, z)


def diff(b: Business, changes: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Call before the new values are saved. {field: {before, after}} for what really differs."""
    return {k: {"before": getattr(b, k, None), "after": v} for k, v in changes.items() if k in UNDOABLE and not equal(k, getattr(b, k, None), v)}


def undoable(changes: dict[str, Any] | None) -> bool:
    return bool(changes) and all(k in UNDOABLE and (k not in NEEDS_OLD or v.get("before")) for k, v in changes.items())


def detail(changes: dict[str, Any]) -> dict[str, Any]:
    """What to add to the history entry."""
    return {"changes": changes, "undo": undoable(changes)} if changes else {}


def values_to_restore(b: Business, entry: ActivityLog) -> dict[str, Any]:
    """The old values of this entry, or why it cannot be undone."""
    d = entry.detail or {}
    changes = d.get("changes") or {}
    if not d.get("undo") or not undoable(changes):
        raise UndoError("This change cannot be put back from here.")
    if d.get("undone"):
        raise UndoError("This change was already undone.")
    later = [k for k, v in changes.items() if not equal(k, getattr(b, k, None), v.get("after"))]
    if later:
        raise UndoError(f"The {', '.join(k.replace('_', ' ') for k in later)} changed again since then, so nothing was undone. Edit the profile instead.")
    return {k: v.get("before") for k, v in changes.items()}
