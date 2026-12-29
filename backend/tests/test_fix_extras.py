"""Code fixes for the audit problems that had none: agent card, source maps, layout shift, author in the head, console error pointers."""
import json
from types import SimpleNamespace

from app.services import fix_extras as fx

B = SimpleNamespace(id=1, name="Acme Dental", website="https://acme.example/", description="A dental clinic in Pune.", services=[{"name": "Teeth Whitening", "description": "Whitening in one visit."}, "Braces", {"name": ""}])


def test_agent_card_uses_only_the_profile_and_is_not_repeated():
    out = fx.agent_card(B, "public/", ["package.json"])
    card = json.loads(out["public/.well-known/agent-card.json"])
    assert card["name"] == "Acme Dental" and card["url"] == "https://acme.example"
    assert [s["name"] for s in card["skills"]] == ["Teeth Whitening", "Braces"] and card["skills"][0]["description"] == "Whitening in one visit."
    assert fx.agent_card(B, "public/", ["public/.well-known/agent-card.json"]) == {}
    assert fx.agent_card(B, "public/", ["public/.well-known/mcp.json"]) == {}
    assert fx.agent_card(SimpleNamespace(name="X", website=None, services=[], description=None), "public/", []) == {}


def test_source_maps_for_next_and_vite_and_never_twice():
    files = {"next.config.mjs": "const nextConfig = {\n  reactStrictMode: true,\n};\nexport default nextConfig;\n", "vite.config.ts": "export default defineConfig({ plugins: [react()] });\n"}
    out, why = fx.source_maps(["next.config.mjs"], files.get)
    assert "productionBrowserSourceMaps: true" in out["next.config.mjs"] and "reactStrictMode" in out["next.config.mjs"] and why is None
    out, _ = fx.source_maps(["vite.config.ts"], files.get)
    assert "build: { sourcemap: true }" in out["vite.config.ts"]
    assert fx.source_maps(["next.config.mjs"], lambda p: "productionBrowserSourceMaps: true")[0] == {}
    assert fx.source_maps(["vite.config.ts"], lambda p: "build: { sourcemap: true }")[0] == {}
    assert fx.source_maps(["next.config.js"], lambda p: "module.exports = nothing")[1].startswith("Source maps: could not")


def test_layout_shift_adds_one_css_rule_and_font_swap():
    files = {"src/index.css": "body{margin:0}\n", "index.html": '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400" rel="stylesheet">'}
    out = fx.layout_shift(list(files), files.get)
    assert "height: auto" in out["src/index.css"] and out["index.html"].count("display=swap") == 1
    files["src/index.css"] = out["src/index.css"]
    files["index.html"] = out["index.html"]
    assert fx.layout_shift(list(files), files.get) == {}


def test_author_goes_into_the_next_layout_metadata_once():
    t = 'import type { Metadata } from "next";\nexport const metadata: Metadata = {\n  title: "x",\n};\n'
    out = fx.author_meta(B, ["src/app/layout.tsx"], lambda p: t)
    assert 'authors: [{ name: "Acme Dental" }]' in out["src/app/layout.tsx"]
    assert fx.author_meta(B, ["src/app/layout.tsx"], lambda p: out["src/app/layout.tsx"]) == {}


def test_console_errors_point_at_the_file_that_asks_for_the_missing_address():
    src = {"src/Head.tsx": b'<link rel="icon" href="/favicon-32.png" />'}
    notes = fx.console_pointers(["https://acme.example/favicon-32.png (404)"], list(src), src.get, "acme.example")
    assert notes and "src/Head.tsx" in notes[0]
    assert fx.console_pointers(["https://other.com/x.js (404)"], list(src), src.get, "acme.example") == []


def test_viewport_is_added_once_to_templates_with_a_head():
    files = {"index.html": "<html><head>\n<title>x</title></head>", "about.html": '<head><meta name="viewport" content="width=device-width"></head>', "dist/a.html": "<head></head>", "app.js": "<head>"}
    out = fx.viewport(list(files), files.get)
    assert list(out) == ["index.html"] and out["index.html"].count("viewport") == 1 and out["index.html"].startswith("<html><head>\n    <meta")


def test_robots_block_is_lifted_only_for_all_crawlers():
    t = "User-agent: *\nDisallow: /\n\nUser-agent: Googlebot-Image\nDisallow: /private/\nSitemap: https://a.example/sitemap.xml\n"
    out, _ = fx.robots_open(["public/robots.txt"], lambda p: t)
    assert out["public/robots.txt"].splitlines()[:2] == ["User-agent: *", "Disallow:"] and "Disallow: /private/" in out["public/robots.txt"]
    keep = "User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin/\n"
    assert fx.robots_open(["robots.txt"], lambda p: keep)[0] == {}
    nxt = "export default function robots(){ return { rules: { userAgent: '*', disallow: '/' } } }"
    assert "disallow: ''" in fx.robots_open(["src/app/robots.ts"], lambda p: nxt)[0]["src/app/robots.ts"]


def test_noindex_is_removed_only_from_planned_public_pages():
    page = 'export const metadata = {\n  title: "x",\n  robots: { index: false, follow: false },\n};\n'
    paths = ["src/app/(site)/about-us/page.tsx", "src/app/(site)/login/page.tsx", "src/app/(site)/offers/page.tsx"]
    out, notes = fx.noindex_pages(["/about-us", "/login", "/blog/category/seo", "/offers", "/ghost"], {"/about-us", "/login", "/blog/category/seo"}, paths, lambda p: page)
    assert list(out) == ["src/app/(site)/about-us/page.tsx"] and "index: true" in out["src/app/(site)/about-us/page.tsx"] and "false" not in out["src/app/(site)/about-us/page.tsx"].split("robots")[1]
    assert any("/login" in n for n in notes) and any("/offers" in n for n in notes) and any("/blog/category/seo" in n for n in notes)


def test_redirects_pair_only_exact_unique_matches_and_leave_working_pages_alone():
    live = {"/blog/seo-tips", "/blog/local-seo", "/services/local-seo", "/about"}
    pairs, left = fx.match_redirects(["/seo-tips", "/local-seo", "/gone-page", "/about"], live)
    assert pairs == {"/seo-tips": "/blog/seo-tips"}  # /local-seo matches two pages (not guessed), /about works already
    assert set(left) == {"/local-seo", "/gone-page", "/about"}


def test_redirects_are_written_for_the_host_the_site_uses_and_not_twice():
    pairs = {"/seo-tips": "/blog/seo-tips"}
    cfg = "const nextConfig = {\n  reactStrictMode: true,\n};\nexport default nextConfig;\n"
    out, _ = fx.redirect_edits(pairs, ["next.config.mjs"], lambda p: cfg)
    t = out["next.config.mjs"]
    assert "async redirects()" in t and '"/seo-tips"' in t and "permanent: true" in t and "reactStrictMode" in t
    assert fx.redirect_edits(pairs, ["next.config.mjs"], lambda p: t)[0] == {}
    has = "module.exports = {\n  async redirects() {\n    return [\n      { source: '/old', destination: '/new', permanent: true },\n    ];\n  },\n};\n"
    assert '"/seo-tips"' in fx.redirect_edits(pairs, ["next.config.js"], lambda p: has)[0]["next.config.js"]
    out, _ = fx.redirect_edits(pairs, ["vercel.json"], lambda p: '{"redirects": []}')
    assert json.loads(out["vercel.json"])["redirects"][0]["destination"] == "/blog/seo-tips"
    out, _ = fx.redirect_edits(pairs, ["netlify.toml"], lambda p: "")
    assert out["public/_redirects"] == "/seo-tips /blog/seo-tips 301\n"
    assert fx.redirect_edits(pairs, ["index.html"], lambda p: "")[1].startswith("Redirects: this site type")


def test_layout_choice_and_mounting_of_the_page_text_component():
    paths = ["src/app/layout.tsx", "src/app/(site)/layout.tsx", "src/app/(site)/about/page.tsx"]
    assert fx.next_layout(paths) == "src/app/(site)/layout.tsx" and fx.next_root(paths) == "src/"
    lay = 'import Header from "@/components/Header";\nimport Footer from "@/components/Footer";\nexport default function L({ children }) {\n  return (\n    <div>\n      <Header />\n      {children}\n      <Footer />\n    </div>\n  );\n}\n'
    out = fx.mount_seo_content(lay, "src/app/(site)/layout.tsx", "src/components/SeoContent.tsx")
    assert 'import SeoContent from "../../components/SeoContent";' in out and out.index("<SeoContent />") < out.index("<Footer />") and out.index("{children}") < out.index("<SeoContent />")
    assert fx.mount_seo_content(out, "src/app/(site)/layout.tsx", "src/components/SeoContent.tsx") is None
    nofoot = fx.mount_seo_content("import A from 'a';\nexport default function L({ children }) { return <main>{children}</main>; }\n", "app/layout.tsx", "components/SeoContent.tsx")
    assert 'from "../components/SeoContent"' in nofoot and "{children}\n        <SeoContent />" in nofoot
    assert "usePathname" in fx.NEXT_SEO_COMPONENT and 'from "../seo-content.json"' in fx.NEXT_SEO_COMPONENT and "\\/+$" in fx.NEXT_SEO_COMPONENT


def test_next_page_text_is_written_for_planned_pages_only_and_stays_off_admin(monkeypatch):
    from app.services import fix_agent as fa
    plans = [SimpleNamespace(url="https://a.example/services", plan={"primary": "dental care", "title": "T"}), SimpleNamespace(url="https://a.example/admin", plan={"primary": "x"}),
             SimpleNamespace(url="https://a.example/blog/[slug]", plan={"primary": "y"})]
    db = SimpleNamespace(scalars=lambda q: SimpleNamespace(all=lambda: plans))
    asked = []
    monkeypatch.setattr(fa, "_page_texts", lambda b, todo, have, oi, of: asked.append([p for p, _ in todo]) or {**have, "/services": {"intro": ["x"], "faq": [], "author": b.name, "updated": "1 January 2027"}})
    lay = "export default function L({ children }) { return <main>{children}</main>; }\n"
    files = {"src/app/layout.tsx": lay.encode(), "next.config.mjs": b"x"}
    ctx = {"paths": list(files), "read": files.get}
    out, done, notes = fa._content_next(db, B, ctx, lambda m: None)
    assert asked == [["/services"]] and not notes
    assert set(out) == {"src/seo-content.json", "src/components/SeoContent.tsx", "src/app/layout.tsx"} and "<SeoContent />" in out["src/app/layout.tsx"]
    assert done[0]["code"] == "content:page_text"


def test_next_page_text_is_never_written_straight_to_the_live_site():
    from app.services import fix_agent as fa
    out, done, notes = fa._content_next(SimpleNamespace(), B, {"paths": ["src/app/layout.tsx"], "read": lambda p: b"", "mode": "auto"}, lambda m: None)
    assert out == {} and done == [] and "Ask me first" in notes[0]


TEMPLATE = '''import type { Metadata } from "next";
import { getJob } from "@/lib/jobs";

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const job = getJob(params.slug);
  return {
    title: `${job.title} Job in Pune | Codigix Infotech`,
    description: job.summary,
    openGraph: { title: job.title, description: job.summary },
  };
}

export default function Page() { return null; }
'''


def test_dynamic_page_templates_get_fitted_titles_and_descriptions_once():
    paths = ["src/app/(site)/careers/[slug]/page.tsx", "src/app/(site)/about/page.tsx"]
    out = fx.fit_all_templates(paths, lambda p: TEMPLATE, "Codigix builds websites in Pune.")
    t = out["src/app/(site)/careers/[slug]/page.tsx"]
    assert "title: fitTitle(`${job.title} Job in Pune | Codigix Infotech`)" in t and 'description: fitDesc(job.summary, "Codigix builds websites in Pune.")' in t
    assert 'openGraph: { title: job.title, description: job.summary }' in t  # share tags untouched
    assert 'from "../../../../lib/growzen-seo"' in t and t.count("import ") == 3
    assert "src/lib/growzen-seo.ts" in out and "about" not in "".join(out)
    assert fx.fit_all_templates(paths, lambda p: t, "x") == {}


def test_fit_helpers_exist_in_the_written_file_and_keep_the_pages_own_words():
    ts = fx.SEO_FIT_TS
    assert "export function fitTitle" in ts and "export function fitDesc" in ts and "the brand after the last separator goes first" in ts


def test_ftp_style_hosts_list_their_files_folder_by_folder_within_limits():
    from app.services import html_deploy as hd

    tree = {".": ["index.html", "css", "node_modules", ".git", ".htaccess", "about"], "css": ["site.css", "img"], "img": ["a.png"], "about": ["index.php"]}

    class Fake(hd.Deployer):
        name = "ftp"
        def list_dir(self, path="."):
            return tree.get(path.rsplit("/", 1)[-1], [])

    d = Fake({"root": ""})
    assert sorted(d.walk_files()) == [".htaccess", "about/index.php", "css/img/a.png", "css/site.css", "index.html"]
    assert d.walk_files(max_files=2) and len(d.walk_files(max_files=2)) <= 3


def test_key_file_goes_to_the_public_folder(monkeypatch):
    from app.services import fix_agent
    assert fix_agent.key_file_path(["next.config.js", "src/app/page.tsx"], lambda p: None) == "public/{key}.txt"
    wrote = {}

    class Dep:
        name, rebuilds = "github", True
        def list_paths(self): return ["next.config.js"]
        def read(self, p): return None
        def write(self, files, msg, **k): wrote.update(files)
    monkeypatch.setattr(fix_agent, "_site", lambda db, b, any_host=False: Dep())
    out = fix_agent.place_key_file(None, None, "abc123")
    assert wrote == {"public/abc123.txt": b"abc123"} and "next deploy" in out


def test_canonical_added_to_slug_template():
    from app.services import fix_extras as fx
    src = 'export async function generateMetadata({ params }) {\n  const p = get(params.slug);\n  if (!p) return { title: "Not found" };\n  return { title: p.title, description: p.d };\n}\n'
    out = fx.add_canonical(src, "src/app/blog/[slug]/page.tsx", "https://a.example")
    assert out and "return { alternates: { canonical: `https://a.example/blog/${params.slug}` }, title: p.title" in out
    assert 'return { title: "Not found" }' in out
    assert fx.add_canonical(out, "src/app/blog/[slug]/page.tsx", "https://a.example") is None  # already has one
    des = 'export async function generateMetadata({ params }) {\n  const { slug } = await params;\n  return { title: slug, description: "x" };\n}'
    assert "${slug}" in fx.add_canonical(des, "app/(site)/services/[slug]/page.tsx", "https://a.example/")
    assert fx.add_canonical(src, "app/[...all]/page.tsx", "https://a.example") is None
    assert fx.add_canonical("export default function P(){}", "app/b/[slug]/page.tsx", "https://a.example") is None


def test_agents_md_uses_only_the_profile():
    from types import SimpleNamespace as NS
    from app.services import fix_extras as fx
    b = NS(name="Acme", website="https://a.example/", description="We fix roofs.", services=[{"name": "Roof repair"}, "Gutters"], address=None, city="Pune", phone=None, email="hi@a.example")
    out = fx.agents_md(b, "public/", ["public/llms.txt"])["public/AGENTS.md"]
    assert "# Acme" in out and "- Roof repair" in out and "- Gutters" in out and "Pune" in out and "hi@a.example" in out and "Phone" not in out and "https://a.example/llms.txt" in out
    assert fx.agents_md(b, "public/", ["public/AGENTS.md"]) == {}


def test_same_as_from_profile_only():
    from types import SimpleNamespace as NS
    from app.services import fix_agent
    assert fix_agent.same_as(NS(social_accounts={"facebook": "https://facebook.com/acme", "instagram": "@acme"})) == ["https://facebook.com/acme", "https://www.instagram.com/acme/"]
    assert fix_agent.same_as(NS(social_accounts=None)) == []
    assert "cat:eeat:address" in fix_agent.FIXERS


def test_defer_only_where_nothing_can_break():
    from app.services import fix_extras as fx
    ok = '<html><head><script src="/a.js"></script><script src="/b.js" async></script><script type="module" src="/m.js"></script><script type="application/ld+json">{}</script></head><body></body></html>'
    inline = '<html><head><script src="/a.js"></script></head><body><script>init()</script></body></html>'
    tpl = '<?php ?><html><head><script src="/a.js"></script></head></html>'
    pages = {"a.html": ok, "b.html": inline, "c.php": tpl, "dist/x.html": ok}
    out, n = fx.defer_scripts(list(pages), pages.get)
    assert list(out) == ["a.html"] and n == 1
    assert '<script src="/a.js" defer></script>' in out["a.html"] and '<script src="/b.js" async>' in out["a.html"] and 'type="module" src="/m.js" defer' not in out["a.html"]
