"""Moved to app/seo_autopilot/site_overview.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import site_overview as _module

sys.modules[__name__] = _module
