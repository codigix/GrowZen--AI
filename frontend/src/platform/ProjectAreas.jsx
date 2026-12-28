import React from 'react';
import { Link } from 'react-router-dom';
import { Globe, MapPin, Link2, Sparkles, MessagesSquare, Gauge, Search, BarChart3, FileText, Target, Star, ScanSearch, PlugZap, CheckCircle2, XCircle, AlertTriangle, ArrowRight, Activity, Layers } from 'lucide-react';
import { Card, Badge } from './SeoUi';
import { useApi, fmt } from './seoApi';
import { useFixPlan, useBacklinkOverview, useGeoData } from './projectData';
import AreaReport from './AreaReport';

/**
 * Everything the platform knows about one project, area by area: SEO, Google profile (GMB), backlinks, AI search (GEO, AEO, AIO),
 * SXO, Search Console, Analytics, content and leads. Each area reads its own real source. An area that cannot be read says so and
 * says why (not connected, nothing measured yet), with the link that fixes it: nothing is guessed or filled in.
 */

const num = (v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v));
const toneOf = (s) => (s == null ? 'text-slate-400' : s >= 80 ? 'text-emerald-600' : s >= 60 ? 'text-amber-600' : 'text-red-600');
const pctDelta = (now, before) => (before ? Math.round(((now - before) / before) * 100) : null);

/** All the project's data in one place. Every request is cached for a short time, so the tabs share it. */
export function useProjectData(b) {
  const id = b.id;
  const ov = useApi(`/businesses/${id}/overview`);
  const dash = useApi(`/businesses/${id}/dashboard?range=all`);
  const conn = useApi(`/businesses/${id}/connections`);
  const sites = useApi('/businesses/site-audit');
  const ins = useApi(`/businesses/${id}/search-insights`);
  const fix = useFixPlan(b);
  const bl = useBacklinkOverview(b);
  const geo = useGeoData(b);
  return { b, ov, dash, conn, sites, ins, fix, bl, geo };
}

/** The per-area summaries. Each has a state: ok (numbers), empty (connected but nothing measured yet) or off (cannot be read, with the reason). */
export function summarize(P) {
  const { b, ov, dash, conn, sites, ins, fix, bl, geo } = P;
  const counts = dash.data?.counts || {};
  const row = (sites.data || []).find(r => r.id === b.id);
  const m = row?.metrics || {};
  const link = (key) => (conn.data?.connections || []).find(c => c.key === key);
  const fixArea = (...keys) => (fix.data?.areas || []).filter(a => keys.includes(a.key));
  const fixOpen = (...keys) => (fix.data?.open || []).filter(x => keys.includes(x.area));
  const scoreOf = (...keys) => { const s = fixArea(...keys).filter(a => a.scored && a.score?.now != null).map(a => a.score.now); return s.length ? Math.round(s.reduce((x, y) => x + y, 0) / s.length) : null; };
  const out = {};

  // ---- SEO (the website)
  {
    const health = num(m.site_health?.value);
    out.seo = !b.website
      ? { state: 'off', reason: 'This project has no website, so there is nothing to audit.', to: '/projects', cta: 'Add the website' }
      : health == null
        ? { state: 'empty', reason: 'The website has not been audited yet.', to: '/website-audit', cta: 'Run the audit', facts: [['Keywords tracked', fmt(counts.keywords_tracked ?? 0)], ['Pages known', fmt(counts.pages_known ?? 0)]] }
        : { state: 'ok', value: `${health}%`, tone: toneOf(health), label: 'Site health', change: m.site_health?.delta,
            facts: [['SEO score (website audits only)', ov.data?.seo_score?.score != null ? `${ov.data.seo_score.score}/100 · ${ov.data.seo_score.parts.map(x => `${x.label} ${x.score}`).join(', ')}${ov.data.seo_score.not_audited?.length ? ` · not audited: ${ov.data.seo_score.not_audited.join(', ')}` : ''}` : 'not audited'], ['Errors', m.errors?.value ?? '—'], ['Warnings', m.warnings?.value ?? '—'], ['Pages crawled', fmt(row?.pages_crawled ?? 0)], ['Keywords in top 10', `${counts.ranking_top10 ?? 0} of ${counts.keywords_tracked ?? 0}`], ['Pages indexed', counts.pages_known ? `${counts.pages_indexed ?? 0} of ${counts.pages_known}` : '—']] };
  }

  // ---- Google Business Profile (GMB)
  {
    const gbp = link('gbp'), profile = ov.data?.profile;
    const cur = ov.data?.insights?.last_30 || {};
    const hasProfile = profile?.score != null || b.gbp_location || b.place_id;
    out.gmb = !hasProfile
      ? { state: 'off', reason: gbp?.detail || 'No Google profile is linked to this project.', to: '/gmb-profile', cta: 'Link the profile' }
      : { state: 'ok', value: profile?.score != null ? `${profile.score}/100` : '—', tone: toneOf(profile?.score), label: 'Profile score',
          note: !(b.gbp_location && b.connection_id) ? 'Only the public Google Maps listing is read. Connect the owner account to see calls and clicks.' : null,
          facts: [['Rating', counts.rating != null ? `${counts.rating} (${fmt(counts.reviews ?? 0)} reviews)` : '—'], ['Reviews to reply', counts.reviews_unreplied ?? 0], ['Calls · 30 days', b.gbp_location && b.connection_id ? fmt(cur.calls ?? 0) : '—'], ['Directions · 30 days', b.gbp_location && b.connection_id ? fmt(cur.directions ?? 0) : '—'], ['Posts published', counts.posts_published ?? 0]] };
  }

  // ---- Backlinks
  {
    const t = bl.data?.totals, a = bl.data?.authority;
    out.backlinks = bl.error
      ? { state: 'off', reason: bl.error.message || 'The backlink crawler could not be reached.', to: '/backlinks/links', cta: 'Open backlinks' }
      : !bl.data ? { state: 'loading' }
      : !t || !(t.backlinks || t.referring_domains)
        ? { state: 'empty', reason: 'No backlinks have been found for this website yet. The crawler reads them on its next sync.', to: '/backlinks/links', cta: 'Open backlinks' }
        : { state: 'ok', value: fmt(t.backlinks), label: 'Backlinks', tone: 'text-slate-900',
            facts: [['Referring domains', fmt(t.referring_domains)], ['Domain rating', a?.da ?? '—'], ['Authority score', a?.score ?? '—'], ['New domains · 30 days', t.new_domains_30d ?? '—'], ['Lost backlinks', t.lost_backlinks ?? '—']] };
  }

  // ---- AI search: GEO, AEO and AIO
  {
    const sov = geo.data?.share_of_voice, engines = geo.data?.engines || [], on = engines.filter(e => e.connected);
    const ran = (geo.data?.results || []).length > 0;
    out.geo = geo.error ? { state: 'off', reason: geo.error.message, to: '/geo-optimization', cta: 'Open AI search' }
      : !geo.data ? { state: 'loading' }
      : engines.length && !on.length ? { state: 'off', reason: `No AI engine is connected on the server (${engines.map(e => e.env).join(', ')}), so AI answers cannot be checked.`, to: '/connections', cta: 'Connect an AI engine' }
      : !ran ? { state: 'empty', reason: 'The AI answers have not been checked for this project yet.', to: '/geo-optimization', cta: 'Check AI answers', facts: [['Engines connected', `${on.length} of ${engines.length}`], ['Prompts', (geo.data.prompts || []).length]] }
      : { state: 'ok', value: `${sov?.overall ?? 0}%`, tone: toneOf(sov?.overall), label: 'Share of AI answers',
          facts: [['Engines connected', `${on.length} of ${engines.length}`], ['Prompts tracked', (geo.data.prompts || []).length], ['Answers read', (geo.data.results || []).length], ...Object.entries(sov?.per_engine || {}).slice(0, 3).map(([e, v]) => [e, `${v}%`])] };

    const aeo = scoreOf('aeo'), openA = fixOpen('aeo').length;
    out.aeo = !b.website ? { state: 'off', reason: 'AEO checks the website, and this project has none.', to: '/projects', cta: 'Add the website' }
      : fix.error ? { state: 'off', reason: fix.error.message, to: '/fix-plan/seo', cta: 'Open the fix plan' }
      : !fix.data ? { state: 'loading' }
      : aeo == null && !openA ? { state: 'empty', reason: 'The pages have not been checked for answer-engine readiness yet.', to: '/page-xray', cta: 'Scan the homepage' }
      : { state: 'ok', value: aeo != null ? `${aeo}/100` : '—', tone: toneOf(aeo), label: 'Answer-engine score', facts: [['Open problems', openA], ['Fixed so far', (fix.data.closed || []).filter(x => x.area === 'aeo').length]] };

    out.aio = { state: 'empty', reason: 'Google AI Overviews are read per keyword (SERP features in Position Tracking). There is no project-wide figure yet.', to: '/rank-tracking/landscape', cta: 'Open Position Tracking' };
  }

  // ---- SXO (the visitor's experience of the site)
  {
    const perf = num(m.performance?.value), v = m.core_web_vitals?.value;
    out.sxo = !b.website ? { state: 'off', reason: 'SXO reads the website, and this project has none.', to: '/projects', cta: 'Add the website' }
      : perf == null && v == null ? { state: 'empty', reason: 'Speed and Core Web Vitals have not been measured yet. They come with the website audit.', to: '/sxo', cta: 'Open SXO' }
      : { state: 'ok', value: perf != null ? `${perf}%` : '—', tone: toneOf(perf), label: 'Site performance',
          facts: [['Core Web Vitals passing', v != null ? `${v}%` : '—'], ['Internal linking', m.internal_linking?.value != null ? `${m.internal_linking.value}%` : '—'], ['HTTPS', m.https?.value != null ? `${m.https.value}%` : '—'], ['Structured data', m.markups?.value != null ? `${m.markups.value}%` : '—']] };
  }

  // ---- Search Console and Analytics (read through the Google account). The answer is {data: {search_console, analytics}, fetched_at, refreshing, error}.
  {
    const pay = ins.data?.data;
    const sc = pay?.search_console, ga = pay?.analytics;
    const waiting = (to) => (ins.error ? { state: 'off', reason: ins.error.message, to, cta: 'Open' }
      : !ins.data ? { state: 'loading' }
      : !pay ? (ins.data.refreshing ? { state: 'empty', reason: 'Being read from Google now: this fills in within a minute.', to, cta: 'Open' } : { state: 'empty', reason: ins.data.error || 'Not read from Google yet.', to, cta: 'Open' })
      : null);
    const gate = (part, name, to) => waiting(to) || (!part || (part.state && part.state !== 'ok') ? { state: 'off', reason: part?.message || `${name} is not connected for this project.`, to, cta: 'Connect' } : null);
    const g1 = gate(sc, 'Search Console', '/search-insights');
    const ov = sc?.overview, tot = ov?.totals, prev = ov?.previous;
    const scDays = sc?.period?.days;
    out.search = g1 || (ov?.state && ov.state !== 'ok' ? { state: 'empty', reason: ov.message || 'Search Console has no data for this site yet.', to: '/search-insights', cta: 'Open' }
      : { state: 'ok', value: fmt(tot?.clicks ?? 0), tone: 'text-slate-900', label: `Google clicks · ${scDays || 28} days`, sub: `Search Console, last ${scDays || 28} days`, change: ov?.change?.clicks ?? pctDelta(tot?.clicks, prev?.clicks), changePct: true,
        facts: [['Impressions', fmt(tot?.impressions ?? 0)], ['Average position', tot?.position != null ? Number(tot.position).toFixed(1) : '—'], ['Click rate', tot?.ctr != null ? `${(tot.ctr * (tot.ctr <= 1 ? 100 : 1)).toFixed(1)}%` : '—']] });
    const g2 = gate(ga, 'Google Analytics', '/traffic');
    const t = ga?.totals;
    const gaDays = ga?.period?.days;
    out.traffic = g2 || { state: 'ok', value: fmt(t?.sessions ?? 0), tone: 'text-slate-900', label: `Sessions · ${gaDays || 28} days`, sub: `Analytics 4, last ${gaDays || 28} days`, change: pctDelta(t?.sessions, t?.previous?.sessions), changePct: true,
      facts: [['Users', fmt(t?.users ?? 0)], ['Engagement rate', t?.engagement_rate != null ? `${t.engagement_rate}%` : '—'], ['Page views', fmt(t?.page_views ?? 0)], ['Key events', fmt(t?.key_events ?? 0)]] };
  }

  // ---- Content and leads
  out.content = { state: (counts.articles || counts.posts_published) ? 'ok' : 'empty', value: fmt(counts.articles ?? 0), tone: 'text-slate-900', label: 'Blog articles', reason: 'No articles or posts have been written for this project yet.', to: '/ai-content-generation/blog', cta: 'Write one',
    facts: [['Published on the site', counts.articles_live ?? 0]] };
  out.leads = { state: counts.leads ? 'ok' : 'empty', value: fmt(counts.leads ?? 0), tone: 'text-slate-900', label: 'Leads', reason: 'No leads have been recorded for this project yet.', to: '/leads', cta: 'Open leads',
    facts: [['Backlink checks', counts.backlink_checks ?? 0], ['Approvals waiting', counts.approvals_waiting ?? 0], ['Fixes done', `${counts.fixes_done ?? 0} of ${counts.fixes_total ?? 0}`]] };
  return out;
}

const AREAS = [
  { id: 'seo', title: 'SEO', sub: 'Website health and rankings', icon: Globe, tab: 'seo' },
  { id: 'backlinks', title: 'Backlinks', sub: 'Who links to the site', icon: Link2, tab: 'backlinks' },
  { id: 'geo', title: 'GEO · AI search', sub: 'Named in ChatGPT, Gemini and others', icon: Sparkles, tab: 'ai' },
  { id: 'aeo', title: 'AEO · answer engines', sub: 'Pages ready to be quoted as answers', icon: MessagesSquare, tab: 'ai' },
  { id: 'aio', title: 'AIO · AI Overviews', sub: 'Google’s AI answer box', icon: Layers, tab: 'ai' },
  { id: 'sxo', title: 'SXO · experience', sub: 'Speed, vitals and usability', icon: Gauge, tab: 'sxo' },
  { id: 'search', title: 'Google Search', sub: 'Search Console, last 28 days', icon: Search, tab: 'traffic' },
  { id: 'traffic', title: 'Website traffic', sub: 'Analytics 4, last 28 days', icon: BarChart3, tab: 'traffic' },
  { id: 'content', title: 'Content', sub: 'Blogs and articles', icon: FileText, tab: null }
];

/** The state of an area in words, so a missing figure is never just a dash. */
function StateChip({ s }) {
  if (s.state === 'ok') return <Badge tone="green">Live data</Badge>;
  if (s.state === 'off') return <Badge tone="gray">Not connected</Badge>;
  if (s.state === 'loading') return <Badge tone="gray">Reading…</Badge>;
  return <Badge tone="amber">Not measured yet</Badge>;
}

function Change({ s }) {
  if (s.change == null || s.change === 0) return null;
  const up = s.change > 0;
  return <span className={`text-12 font-semibold tabular-nums ${up ? 'text-emerald-600' : 'text-red-500'}`}>{up ? '+' : ''}{s.change}{s.changePct ? '%' : ''}</span>;
}

export function AreaCard({ a, s, onTab }) {
  const Icon = a.icon;
  const open = a.tab ? <button type="button" onClick={() => onTab(a.tab)} className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">Details <ArrowRight size={13} /></button> : null;
  return (
    <div className="ai-glass-card flex min-w-0 flex-col rounded p-4">
      <div className="flex items-start gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><Icon size={17} /></span>
        <div className="min-w-0 flex-1"><div className="truncate text-14 font-semibold text-slate-900">{a.title}</div><div className="truncate text-12 text-slate-500">{s.sub || a.sub}</div></div>
        <StateChip s={s} />
      </div>
      <div className="mt-3 flex-1">
        {s.state === 'ok' || (s.facts && s.state === 'empty') ? (
          <>
            {s.state === 'ok' && <div className="flex items-baseline gap-2"><span className={`text-26 font-bold tabular-nums leading-none ${s.tone || 'text-slate-900'}`}>{s.value}</span><span className="text-12 text-slate-500">{s.label}</span><Change s={s} /></div>}
            {s.state === 'empty' && <p className="flex items-start gap-1.5 text-12.5 text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{s.reason}</p>}
            {s.note && <p className="mt-1.5 text-11.5 text-amber-700">{s.note}</p>}
            {s.facts && <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5">{s.facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="truncate text-11.5 text-slate-500">{k}</dt><dd className="truncate text-13 font-semibold tabular-nums text-slate-900">{v}</dd></div>)}</dl>}
          </>
        ) : s.state === 'loading' ? (
          <div className="h-14 animate-pulse rounded bg-slate-100" />
        ) : (
          <p className={`flex items-start gap-1.5 text-12.5 ${s.state === 'off' ? 'text-slate-600' : 'text-amber-800'}`}>{s.state === 'off' ? <XCircle size={14} className="mt-0.5 shrink-0 text-slate-400" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}{s.reason}</p>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
        {s.state !== 'ok' && s.to ? <Link to={s.to} className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">{s.state === 'off' ? <PlugZap size={13} /> : <ScanSearch size={13} />}{s.cta || 'Open'}</Link> : <span />}
        {open}
      </div>
    </div>
  );
}

export function AreaGrid({ P, onTab }) {
  const S = summarize(P);
  return (
    <section aria-label="Every area of this project">
      <div className="mb-3"><h2 className="text-15 font-semibold text-slate-900">Every area at a glance</h2><p className="text-12 text-slate-500">Each card reads its own source. When something cannot be read, the card says why and links to the fix.</p></div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{AREAS.map(a => <AreaCard key={a.id} a={a} s={S[a.id]} onTab={onTab} />)}</div>
    </section>
  );
}

/** What this project is connected to, as chips with the reason on hover and a link for each one that is not. */
export function ConnectionStrip({ P }) {
  const c = (P.conn.data?.connections || []).filter(x => x.key !== 'gbp'); // the Google profile is a GMB connection
  const eng = P.geo.data?.engines || [];
  const on = eng.filter(e => e.connected).length;
  const chip = (ok, warn) => (ok ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : warn ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-slate-100 text-slate-600 ring-slate-200');
  if (P.conn.error && !c.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200">
      <span className="text-12 font-semibold uppercase tracking-wide text-slate-500">Connections</span>
      {c.map(x => {
        const body = <>{x.connected ? <CheckCircle2 size={13} /> : x.level === 'warn' ? <AlertTriangle size={13} /> : <XCircle size={13} />}{x.label}</>;
        const cls = `inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-12 font-semibold ring-1 ring-inset ${chip(x.connected, x.level === 'warn')}`;
        return !x.connected && x.to ? <Link key={x.key} to={x.to} title={x.detail} className={`${cls} hover:opacity-80`}>{body}</Link> : <span key={x.key} title={x.detail} className={cls}>{body}</span>;
      })}
      {eng.length > 0 && <Link to="/connections" title={`AI engines with a key on the server: ${eng.filter(e => e.connected).map(e => e.engine).join(', ') || 'none'}`} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-12 font-semibold ring-1 ring-inset hover:opacity-80 ${chip(on === eng.length, on > 0)}`}><Sparkles size={13} />AI engines {on}/{eng.length}</Link>}
      {!P.conn.data && !P.conn.error && <span className="text-12 text-slate-400">Checking…</span>}
    </div>
  );
}

function Tile({ icon: Icon, label, value, hint, tone = 'text-slate-900' }) {
  return (
    <div className="ai-glass-card flex min-w-0 items-center gap-3 rounded p-3.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><Icon size={18} /></span>
      <span className="min-w-0"><span className="block truncate text-12 font-medium text-slate-500">{label}</span><span className={`block text-20 font-bold leading-tight tabular-nums ${tone}`}>{value ?? '—'}</span>{hint && <span className="block truncate text-11.5 text-slate-500">{hint}</span>}</span>
    </div>
  );
}

/** The eight figures every project owner asks for first. */
export function KeyFigures({ P }) {
  const S = summarize(P);
  const c = P.dash.data?.counts || {};
  const cur = P.ov.data?.insights?.last_30 || {};
  const actions = (cur.calls || 0) + (cur.directions || 0) + (cur.website_clicks || 0);
  const gmbOn = Boolean(P.b.gbp_location && P.b.connection_id);
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
      <Tile icon={Activity} label="SEO score" value={P.ov.data?.seo_score?.score != null ? `${P.ov.data.seo_score.score}/100` : '—'} tone={toneOf(P.ov.data?.seo_score?.score)} hint="Website audits only" />
      <Tile icon={Globe} label="Site health" value={S.seo.state === 'ok' ? S.seo.value : '—'} tone={S.seo.state === 'ok' ? S.seo.tone : undefined} hint={S.seo.state === 'ok' ? `${S.seo.facts[1][1]} errors · ${S.seo.facts[2][1]} warnings` : 'Not audited'} />
      <Tile icon={Search} label="Keywords tracked" value={fmt(c.keywords_tracked ?? 0)} hint={`${c.ranking_top3 ?? 0} in top 3 · ${c.ranking_top10 ?? 0} in top 10`} />
      <Tile icon={Link2} label="Backlinks" value={S.backlinks.state === 'ok' ? S.backlinks.value : '—'} hint={S.backlinks.state === 'ok' ? `${S.backlinks.facts[0][1]} referring domains` : 'Not read yet'} />
      <Tile icon={Sparkles} label="AI answers" value={S.geo.state === 'ok' ? S.geo.value : '—'} tone={S.geo.state === 'ok' ? S.geo.tone : undefined} hint={S.geo.state === 'ok' ? 'Share of AI answers' : S.geo.state === 'off' ? 'Not connected' : 'Not checked yet'} />
      <Tile icon={Target} label="Leads" value={fmt(c.leads ?? 0)} hint="All time" />
    </div>
  );
}

/** One area in full: its own numbers, the reason when it cannot be read, and the real problems still open in it. */
export function AreaDetail({ P, area }) {
  const S = summarize(P);
  const map = {
    seo: { ids: ['seo'], report: ['seo', '#6366f1', 'SEO'] },
    backlinks: { ids: ['backlinks'] },
    ai: { ids: ['geo', 'aeo', 'aio'], report: ['ai', '#8b5cf6', 'AI search'] },
    sxo: { ids: ['sxo'], report: ['sxo', '#f59e0b', 'SXO'] },
    traffic: { ids: ['search', 'traffic'] }
  }[area];
  const cards = AREAS.filter(a => map.ids.includes(a.id));
  const profileFixes = [];
  const engines = area === 'ai' ? (P.geo.data?.engines || []) : [];
  return (
    <div className="space-y-4">
      <div className={`grid grid-cols-1 gap-3 ${{ 1: 'md:grid-cols-1', 2: 'md:grid-cols-2', 3: 'md:grid-cols-2 xl:grid-cols-3' }[Math.min(3, cards.length)]}`}>{cards.map(a => <AreaCard key={a.id} a={{ ...a, tab: null }} s={S[a.id]} onTab={() => {}} />)}</div>
      {engines.length > 0 && (
        <Card title="AI engines" subtitle="Which engines can be asked from this platform. An engine without a key on the server is not connected.">
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {engines.map(e => <li key={e.engine} className="flex items-center gap-2 rounded bg-slate-50 px-3 py-2 text-13 ring-1 ring-inset ring-slate-200">{e.connected ? <CheckCircle2 size={15} className="text-emerald-600" /> : <XCircle size={15} className="text-slate-400" />}<span className="font-semibold text-slate-800">{e.engine}</span><span className="ml-auto text-11.5 text-slate-500">{e.connected ? 'Connected' : `Add ${e.env}`}</span></li>)}
          </ul>
        </Card>)}
      {profileFixes.length > 0 && (
        <Card title="Profile fixes" subtitle="The biggest gaps on the Google profile">
          <ul className="divide-y divide-slate-100">{profileFixes.slice(0, 6).map((f, i) => <li key={i} className="flex items-start gap-3 py-2.5"><Star size={15} className="mt-0.5 shrink-0 text-amber-500" /><div className="min-w-0"><div className="text-13 font-medium text-slate-800">{typeof f === 'string' ? f : (f.label || f.title || 'Profile check')}</div>{f.fix && <div className="text-12 text-slate-500">{f.fix}</div>}</div></li>)}</ul>
        </Card>)}
      {area === 'backlinks' && <Link to="/backlinks/links" className="inline-flex h-9 items-center gap-1.5 rounded bg-slate-900 px-3.5 text-13 font-semibold text-white hover:bg-slate-800"><Link2 size={14} />Open every backlink</Link>}
      {area === 'traffic' && <div className="flex flex-wrap gap-2"><Link to="/search-insights" className="inline-flex h-9 items-center gap-1.5 rounded bg-slate-900 px-3.5 text-13 font-semibold text-white hover:bg-slate-800"><Search size={14} />Search & visitor insights</Link><Link to="/traffic" className="inline-flex h-9 items-center gap-1.5 rounded bg-white px-3.5 text-13 font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-50"><BarChart3 size={14} />Website traffic</Link></div>}
      {map.report && <AreaReport b={P.b} area={map.report[0]} color={map.report[1]} name={map.report[2]} />}
    </div>
  );
}
