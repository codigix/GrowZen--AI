"""Moved to app/seo_autopilot/engine.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import engine as _module

sys.modules[__name__] = _module
