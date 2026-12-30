"""Payment for the complete report (Rs 99). No payment provider is connected yet, so `enabled()` is False and nothing can be unlocked.

When a provider is added, only this file changes: `enabled()` becomes True when its keys are configured, and `is_paid()` answers from the provider's VERIFIED payment (signature checked on the server),
never from anything the browser sends.
"""
from .report_pack import PRICE_INR


def enabled() -> bool:
    return False


def is_paid(owner: str, tool: str, token: str) -> bool:
    return False


def price() -> int:
    return PRICE_INR
