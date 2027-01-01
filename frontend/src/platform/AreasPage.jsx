import React from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, AlertTriangle, CircleDashed, Star, Search, Phone, Navigation, MousePointerClick, Eye } from 'lucide-react';
import { SeoShell, Card, SkList } from './SeoUi';
import { useApi, fmt } from './seoApi';
import SectorGrowth from './SectorGrowth';
import { AREAS, AREA_ORDER, areaHealth } from './areas';

const TONE = { bad: 'bg-red-50 text-red-700 ring-red-300', warn: 'bg-orange-100 text-orange-800 ring-orange-300', good: 'bg-emerald-50 text-emerald-700 ring-emerald-200' };

function Badge({ h }) {
  if (!h) return <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-1.5 py-1 text-10 font-semibold leading-none text-slate-400 ring-1 ring-inset ring-slate-200" title="No reading yet for this page">—</span>;
  return <span title={h.tip} className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-10 font-bold leading-none ring-1 ring-inset ${TONE[h.tone]}`}><span className={`h-1.5 w-1.5 rounded-full bg-current ${h.tone === 'bad' ? 'animate-pulse' : ''}`} />{h.label}</span>;
}

/** A ring with the share of readable pages that are healthy. */
function Ring({ score, color, size = 84, stroke = 8 }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={score == null ? 'No reading yet' : `${score} out of 100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={stroke} />
        {score != null && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}</svg>
      <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-20 font-bold tabular-nums leading-none text-slate-900">{score ?? '—'}</div><div className="text-10 text-slate-500">health</div></div></div>
    </div>
  );
}

const verdict = (a) => (a.score == null ? ['Not started', 'Run the first reading on the pages below to see where this area stands.'] : a.bad ? ['Needs attention', `${a.bad} page${a.bad === 1 ? '' : 's'} need attention first.`] : a.warn ? ['Getting there', `${a.warn} page${a.warn === 1 ? ' has' : 's have'} something to check.`] : ['Healthy', 'Every page with a reading is healthy.']);

const stepState = (rows) => { const t = rows.map(x => x.h?.tone).filter(Boolean); return !t.length ? 'none' : t.includes('bad') ? 'bad' : t.includes('warn') ? 'warn' : t.length === rows.length ? 'done' : 'ok'; };
const DOT = { bad: 'bg-red-500', warn: 'bg-orange-400', done: 'bg-emerald-500', ok: 'bg-emerald-400', none: 'bg-slate-300' };

/** The numbers that matter for this area. The Google profile reads its own live figures; the others show how many of their pages are healthy. */
function Kpis({ b, area, a, unread }) {
  const live = useApi(`/businesses/${b.id}/gbp/live`);
  const m = area === 'gmb' ? live.data?.metrics : null;
  const tiles = m
    ? [[Star, 'text-amber-600 bg-amber-50', 'Rating', m.rating ? `${m.rating}★` : '—', `${fmt(m.review_count || 0)} reviews${m.unreplied_reviews ? ` · ${m.unreplied_reviews} to reply` : ''}`],
      [Search, 'text-violet-600 bg-violet-50', 'Search views', fmt(m.views_search_30), 'last 30 days'],
      [Phone, 'text-emerald-600 bg-emerald-50', 'Calls', fmt(m.calls_30), 'last 30 days'],
      [Navigation, 'text-orange-600 bg-orange-50', 'Directions', fmt(m.directions_30), 'last 30 days'],
      [MousePointerClick, 'text-indigo-600 bg-indigo-50', 'Website clicks', fmt(m.website_clicks_30), 'last 30 days']]
    : [[CheckCircle2, 'text-emerald-600 bg-emerald-50', 'Healthy pages', a.good, `of ${a.read} read`], [CircleDashed, 'text-orange-600 bg-orange-50', 'To check', a.warn, 'orange badges'], [AlertTriangle, 'text-red-600 bg-red-50', 'Urgent', a.bad, 'red badges'], [Eye, 'text-slate-600 bg-slate-100', 'Not read yet', unread, `of ${a.total} pages`]];
  return (
    <div className={`grid grid-cols-2 gap-3 ${tiles.length === 5 ? 'md:grid-cols-3 xl:grid-cols-5' : 'md:grid-cols-4'}`}>
      {tiles.map(([Ic, tone, l, v, sub]) => (
        <div key={l} className="flex min-w-0 items-center gap-3 rounded-xl bg-white p-3.5 ring-1 ring-slate-200">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tone}`}><Ic size={18} /></span>
          <div className="min-w-0"><div className="truncate text-12 font-semibold text-slate-500">{l}</div><div className="text-22 font-bold leading-tight tabular-nums text-slate-900">{v ?? '—'}</div><div className="truncate text-11.5 text-slate-500">{sub}</div></div>
        </div>))}
    </div>
  );
}

function StepsCard({ cfg, a, items }) {
  return (
  <div className="rounded-xl bg-white ring-1 ring-slate-200">
    <div className="border-b border-slate-100 px-4 py-3"><div className="text-14 font-semibold text-slate-900">The steps</div><div className="text-12 text-slate-500">Work top to bottom. Each page shows its health.</div></div>
    <ol className="px-4 py-3">
      {cfg.steps.map((st, i) => {
        const rows = a.rows.filter(x => x.step === i), state = stepState(rows), last = i === cfg.steps.length - 1;
        return (
          <li key={st.title} className="relative pb-4 pl-9 last:pb-0">
            {!last && <span className="absolute left-[11px] top-6 h-[calc(100%-1.25rem)] w-px bg-slate-200" aria-hidden="true" />}
            <span className={`absolute left-0 top-0 grid h-6 w-6 place-items-center rounded-full text-12 font-bold text-white ${DOT[state]}`}>{state === 'done' ? <CheckCircle2 size={14} /> : i + 1}</span>
            <div className="flex items-baseline justify-between gap-2"><span className="text-13.5 font-semibold text-slate-900">{st.title}</span><span className="shrink-0 text-11.5 font-semibold text-slate-400">{rows.filter(x => x.h?.tone === 'good').length}/{rows.length}</span></div>
            <ul className="mt-1 space-y-0.5">{st.pages.map(([to, label, hint]) => (
              <li key={to}><Link to={to} title={hint} className="group -mx-2 flex items-center gap-2 rounded-md px-2 py-1 hover:bg-slate-50"><span className="min-w-0 flex-1 truncate text-13 text-slate-700 group-hover:text-slate-900">{label}</span><Badge h={items[to]} /></Link></li>))}</ul>
          </li>);
      })}
    </ol>
  </div>
  );
}

/** The health of each GMB page, step by step (shown on the project overview). */
export function GmbSteps({ b }) {
  const r = useApi(`/businesses/${b.id}/sidebar-health`, { quiet: true });
  const cfg = AREAS.gmb;
  if (!r.data) return <SkList rows={4} />;
  const items = r.data.items || {};
  return <StepsCard cfg={cfg} a={areaHealth('gmb', items)} items={items} />;
}

export function AreaHub({ b, area }) {
  const cfg = AREAS[area];
  const r = useApi(`/businesses/${b.id}/sidebar-health`, { quiet: true });
  if (!r.data) return <SkList rows={6} />;
  const items = r.data.items || {};
  const a = areaHealth(area, items);
  const [vWord, vText] = verdict(a);
  const unread = a.rows.filter(x => !x.h).length;
  const healthySteps = cfg.steps.filter((st, i) => stepState(a.rows.filter(x => x.step === i)) === 'done').length;
  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200" aria-label={`${cfg.name} at a glance`}>
        <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${cfg.ring}, ${cfg.ring}55)` }} aria-hidden="true" />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
          <Ring score={a.score} color={cfg.ring} size={88} stroke={9} />
          <div className="min-w-[260px] flex-1">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-20 font-bold text-slate-900">{cfg.long}</h2><span className={`rounded-full px-2.5 py-0.5 text-12 font-semibold ring-1 ring-inset ${cfg.soft}`}>{vWord}</span></div>
            <p className="mt-1 max-w-3xl text-13.5 leading-relaxed text-slate-600">{cfg.purpose}</p>
            <p className="mt-1 text-12.5 text-slate-500">{vText} {healthySteps} of {cfg.steps.length} steps healthy.</p>
          </div>
        </div>
      </section>

      <Kpis b={b} area={area} a={a} unread={unread} />

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-15 font-semibold text-slate-900">Targets and tasks</h3><Link to={`/plan/${area}`} className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline">Open the full plan<ArrowRight size={12} /></Link></div>
            <SectorGrowth b={b} area={area} name={cfg.name} />
          </div>
          {cfg.practice && (
            <Card title={`What good ${cfg.name} looks like`} subtitle="Each one opens the page where you do it.">
              <ul className="grid gap-3 md:grid-cols-2">{cfg.practice.map(([t, why, to, label], i) => (
                <li key={t} className="flex gap-3 rounded-xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-100">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-12.5 font-bold text-white" style={{ background: cfg.ring }}>{i + 1}</span>
                  <div className="min-w-0"><div className="text-13.5 font-semibold text-slate-900">{t}</div><p className="mt-0.5 text-12.5 leading-relaxed text-slate-600">{why}</p><Link to={to} className="mt-1.5 inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline">{label}<ArrowRight size={12} /></Link></div>
                </li>))}</ul>
            </Card>)}
        </div>

        <aside className="min-w-0 xl:sticky xl:top-4" aria-label={`${cfg.name} steps`}><StepsCard cfg={cfg} a={a} items={items} /></aside>
      </div>
    </div>
  );
}

export function Overview({ b }) {
  const r = useApi(`/businesses/${b.id}/sidebar-health`, { quiet: true });
  if (!r.data) return <SkList rows={6} />;
  const items = r.data.items || {};
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white px-5 py-4 text-13.5 text-slate-700 ring-1 ring-slate-200">
        <b className="text-slate-900">Five areas, one visibility.</b> The website (<b>SEO</b>) and the visitor's experience (<b>SXO</b>) are the base. Clear answers (<b>AEO</b>) feed the engines that quote them: AI answers and citations (<b>GEO</b>). The Business Profile and listings (<b>GMB</b>) carry all of it to local searches. Work through each area's steps; they share pages, so one fix lifts several areas.
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {AREA_ORDER.map(k => {
          const cfg = AREAS[k], a = areaHealth(k, items), [vWord] = verdict(a);
          const worst = a.rows.filter(x => x.h && x.h.tone === 'bad').slice(0, 2);
          return (
            <Link key={k} to={`/areas/${k}`} className="group flex flex-col rounded-xl bg-white p-4 ring-1 ring-slate-200 hover:ring-slate-300">
              <div className="flex items-center gap-4"><Ring score={a.score} color={cfg.ring} size={68} stroke={7} />
                <div className="min-w-0"><div className="flex items-center gap-2"><span className="text-18 font-bold text-slate-900">{cfg.name}</span><span className={`rounded-full px-2 py-0.5 text-11.5 font-semibold ring-1 ring-inset ${cfg.soft}`}>{vWord}</span></div><div className="text-12.5 text-slate-500">{cfg.long}</div></div></div>
              <p className="mt-3 flex-1 text-12.5 text-slate-600">{cfg.question}</p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-11.5"><span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">{a.good} healthy</span>{a.warn > 0 && <span className="rounded-full bg-orange-100 px-2 py-0.5 font-semibold text-orange-800">{a.warn} to check</span>}{a.bad > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700">{a.bad} urgent</span>}<span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{cfg.steps.length} steps</span></div>
              {worst.length > 0 && <div className="mt-2 text-12 text-red-700">First: {worst.map(x => x.label).join(', ')}</div>}
              <span className="mt-3 inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 group-hover:underline">Open the {cfg.name} flow<ArrowRight size={12} /></span>
            </Link>);
        })}
      </div>
    </div>
  );
}


export default function AreasPage() {
  const { area } = useParams();
  if (area === 'gmb') return <Navigate to="/gmb-profile/overview" replace />; // the GMB overview is now the GMB Dashboard
  if (area === 'sxo') return <Navigate to="/sxo" replace />; // the SXO overview now sits on the SXO dashboard
  if (area === 'aeo' || area === 'geo') return <Navigate to="/areas/ai" replace />; // AEO and GEO are one AI Search area
  if (area && !AREAS[area]) return <Navigate to="/areas" replace />;
  const cfg = area ? AREAS[area] : null;
  if (area === 'seo') return <Navigate to="/seo-projects" replace />; // the all-projects SEO page was removed: the projects list is the SEO Projects page
  return (
    <SeoShell title={cfg ? `${cfg.name}: ${cfg.long}` : 'SEO, SXO, AI Search and GMB'} subtitle={cfg ? cfg.question : 'The four areas of search visibility, how each stands, and how they work together.'}>
      {(b) => (cfg ? <AreaHub key={`${b.id}-${area}`} b={b} area={area} /> : <Overview key={b.id} b={b} />)}
    </SeoShell>
  );
}
