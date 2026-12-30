"""Moved to app/seo_autopilot/blockers.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import blockers as _module

sys.modules[__name__] = _module
