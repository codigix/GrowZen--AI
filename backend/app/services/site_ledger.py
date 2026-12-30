"""Moved to app/seo_autopilot/site_ledger.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import site_ledger as _module

sys.modules[__name__] = _module
