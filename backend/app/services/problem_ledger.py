"""Moved to app/seo_autopilot/problem_ledger.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import problem_ledger as _module

sys.modules[__name__] = _module
