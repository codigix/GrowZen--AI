"""Moved to app/seo_autopilot/run_commit.py. This name still works: it is the same module."""
import sys

from ..seo_autopilot import run_commit as _module

sys.modules[__name__] = _module
