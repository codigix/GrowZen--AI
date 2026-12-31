"""Moved to app/seo_autopilot/fix_agent.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import fix_agent as _module

sys.modules[__name__] = _module
