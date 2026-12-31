"""Moved to app/seo_autopilot/fix_extras.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import fix_extras as _module

sys.modules[__name__] = _module
