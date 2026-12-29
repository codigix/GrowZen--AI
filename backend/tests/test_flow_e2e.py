"""One whole code-fix run on a throwaway Next.js-style site held in memory: the audit finds problems, the fix agent writes the files, the problem tracker follows them.
No network, no real site: it shows where the pieces do not fit together."""
import json

from app import models
from app.db import SessionLocal
from app.services import fix_agent, problem_ledger
from app.services import seo_autopilot as sa

FILES = {
    "package.json": '{"dependencies":{"next":"14.0.0"}}',
    "next.config.js": "module.exports = {\n};\n",
    "src/app/layout.tsx": "import './globals.css';\nexport default function Root({ children }) {\n  return (\n    <html lang=\"en\">\n      <body>\n        {children}\n      </body>\n    </html>\n  );\n}\n",
    "src/app/page.tsx": "export default function Home() { return <main><h1>Roof repair</h1></main>; }\n",
    "src/app/blog/[slug]/page.tsx": "export async function generateMetadata({ params }) {\n  const p = get(params.slug);\n  return { title: p.title + ' | Acme Roofing Services Pune India', description: p.d };\n}\nexport default function P() { return null; }\n",
    "public/robots.txt": "User-agent: *\nDisallow: /\n",
    "public/sitemap.xml": "<urlset></urlset>",
}


class Dep:
    name, rebuilds, branch, repo = "netlify", True, "main", "x/y"

    def __init__(self): self.files = {k: v.encode() for k, v in FILES.items()}; self.writes = []
    def check(self): return True
    def list_paths(self): return sorted(self.files)
    def read(self, p): return self.files.get(p)
    def write(self, files, msg, **k):
        self.writes.append((sorted(files), msg))
        self.files.update(files)


ISSUES = [{"code": c, "level": "critical", "title": t} for c, t in [
    ("robots_blocks_all", "robots.txt blocks everything"), ("no_viewport", "/ has no viewport"), ("cat:geo:agents_md", "No AGENTS.md"), ("cat:geo:mcp", "No agent card"),
    ("missing_canonical", "Missing canonical"), ("cat:eeat:address", "No physical address"), ("no_localbusiness_schema", "No LocalBusiness"),
    ("http_error", "/gone returns 404"), ("http_error", "/api returns 503"), ("lighthouse:render-blocking-insight", "Render blocking"), ("title_length", "Long title")]]


def test_whole_code_fix_run(monkeypatch):
    db = SessionLocal()
    b = models.Business(name="Acme Roofing", website="https://acme.example", description="We fix roofs in Pune.", city="Pune", address="1 Main Road", phone="123", services=[{"name": "Roof repair"}], social_accounts={"facebook": "https://facebook.com/acme"})
    db.add(b); db.commit()
    dep = Dep()
    monkeypatch.setattr(fix_agent, "_site", lambda db_, b_, any_host=False: dep)
    monkeypatch.setattr(sa, "_issues", lambda db_, b_: ISSUES)
    monkeypatch.setattr(sa, "progress", lambda *a, **k: None)
    monkeypatch.setattr(sa, "reach", lambda db_, b_: (True, True, False))
    r = fix_agent.run(db, b, "auto")
    print("RESULT", json.dumps(r, default=str)[:900])
    print("WRITES", dep.writes)
    for p in ("public/robots.txt", "public/AGENTS.md", "src/app/blog/[slug]/page.tsx", "src/app/layout.tsx"):
        print("----", p, "\n", (dep.files.get(p) or b"").decode()[:700])
    # the tracker, fed the same audit after the run
    ap = db.get(models.Business, b.id).seo_autopilot or {}
    led = problem_ledger.reconcile(db, db.get(models.Business, b.id))
    print("LEDGER", led["counts"], [(x["code"], x["state"]) for x in led["rows"]])
    assert dep.writes, "nothing was written"
    states = {x["code"]: x["state"] for x in led["rows"]}
    assert states["robots_blocks_all"] != "queued", "a fixed problem is still waiting for the agent"
    assert states["http_error:server"] == "needs_person"
    # the audit finds the same problems again after the next run: the fixes that did not clear are re-run, up to the limit
    b2 = db.get(models.Business, b.id)
    led2 = problem_ledger.reconcile(db, b2)
    print("LEDGER2", led2["counts"])
    s2 = {x["code"]: x for x in led2["rows"]}
    assert not any(x["state"] == "stalled" for x in led2["rows"]), "a problem the agent looked at is called stalled"
    assert s2["no_viewport"]["state"] == "needs_person" and "nothing it can change" in s2["no_viewport"]["reason"]
