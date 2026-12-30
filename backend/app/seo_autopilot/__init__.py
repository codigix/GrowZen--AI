"""The SEO Autopilot: one folder for everything it does (engine, code fixer, problem ledger, endpoints).

router.py          its HTTP endpoints
engine.py          the run: audit, steps, policy per action
fix_agent.py       writes website code fixes (and fix_extras / fix_examples)
problem_ledger.py  every audit problem from first seen to solved
blockers.py        what holds the automation back, per project
run_commit.py      one run, one commit on the site's repository
site_ledger.py     the change record kept inside the website itself
site_overview.py   the few facts kept from an audit

The old import paths (app.services.seo_autopilot, app.services.fix_agent ...) still work: each is an alias to the module here.
"""
