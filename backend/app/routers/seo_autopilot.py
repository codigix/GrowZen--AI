"""Moved to app/seo_autopilot/router.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import router as _module

sys.modules[__name__] = _module
