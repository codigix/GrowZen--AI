import React from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, AlertTriangle, CircleDashed } from 'lucide-react';
import { SeoShell, Card, SkList } from './SeoUi';
import { useApi } from './seoApi';
import Tiles from './BacklinkTiles';
import SectorGrowth from './SectorGrowth';
import { AREAS, AREA_ORDER, areaHealth, relation, sharedAreas } from './areas';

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

export function AreaHub({ b, area }) {
  const cfg = AREAS[area];
  const r = useApi(`/businesses/${b.id}/sidebar-health`);
  if (!r.data) return <SkList rows={6} />;
  const items = r.data.items || {};
  const a = areaHealth(area, items);
  const [vWord, vText] = verdict(a);
  const next = a.rows.filter(x => x.h && x.h.tone !== 'good').sort((x, y) => (x.h.tone === 'bad' ? 0 : 1) - (y.h.tone === 'bad' ? 0 : 1) || x.step - y.step).slice(0, 5);
  const unread = a.rows.filter(x => !x.h);
  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200" aria-label={`${cfg.name} at a glance`}>
        <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${cfg.ring}, ${cfg.ring}55)` }} aria-hidden="true" />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4 p-5">
          <Ring score={a.score} color={cfg.ring} size={96} stroke={9} />
          <div className="min-w-[280px] flex-1">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-22 font-bold text-slate-900">{cfg.name}</h2><span className="text-14 text-slate-500">{cfg.long}</span><span className={`rounded-full px-2.5 py-0.5 text-12 font-semibold ring-1 ring-inset ${cfg.soft}`}>{vWord}</span></div>
            <p className="mt-1.5 max-w-3xl text-13.5 leading-relaxed text-slate-700">{cfg.purpose}</p>
            <p className="mt-1.5 rounded-lg bg-slate-50 px-3 py-1.5 text-13 text-slate-600 ring-1 ring-inset ring-slate-100"><b className="text-slate-800">The question this area answers:</b> {cfg.question}</p>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4 lg:w-auto lg:min-w-[420px]">
            {[['Healthy', a.good, `of ${a.read} read`, 'text-emerald-600 bg-emerald-50'], ['To check', a.warn, 'orange badges', 'text-orange-700 bg-orange-50'], ['Needs attention', a.bad, 'red badges', 'text-red-600 bg-red-50'], ['Not read yet', unread.length, `of ${a.total} pages`, 'text-slate-700 bg-slate-100']].map(([l, v, sub, c]) => (
              <div key={l} className={`rounded-xl px-3 py-2.5 ${c.split(' ')[1]}`}><div className={`text-24 font-bold leading-none tabular-nums ${c.split(' ')[0]}`}>{v}</div><div className="mt-1 text-12 font-semibold text-slate-700">{l}</div><div className="text-11 text-slate-500">{sub}</div></div>))}
          </div>
        </div>
        <div className="border-t border-slate-100 px-5 py-3">
          <div className="mb-1.5 flex items-center justify-between text-12 text-slate-500"><span>Progress through the flow</span><span>{cfg.steps.filter((st, i) => { const t = a.rows.filter(x => x.step === i).map(x => x.h?.tone).filter(Boolean); return t.length && t.every(z => z === 'good'); }).length} of {cfg.steps.length} steps healthy</span></div>
          <div className="flex gap-1.5" aria-hidden="true">{cfg.steps.map((st, i) => { const t = a.rows.filter(x => x.step === i).map(x => x.h?.tone).filter(Boolean); const c = !t.length ? 'bg-slate-200' : t.includes('bad') ? 'bg-red-400' : t.includes('warn') ? 'bg-orange-300' : 'bg-emerald-500'; return <span key={st.title} className={`h-2 flex-1 rounded-full ${c}`} title={`${i + 1}. ${st.title}`} />; })}</div>
        </div>
      </section>

      {next.length > 0 && (
        <Card title="Do next" subtitle="The pages in this area that need you, the most urgent first.">
          <ul className="divide-y divide-slate-100">{next.map((x, n) => (
            <li key={x.to} className="flex flex-wrap items-center gap-3 py-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-900 text-11.5 font-bold text-white">{n + 1}</span>
              {x.h.tone === 'bad' ? <AlertTriangle size={16} className="shrink-0 text-red-500" /> : <CircleDashed size={16} className="shrink-0 text-orange-500" />}
              <div className="min-w-[220px] flex-1"><div className="text-13.5 font-semibold text-slate-900">{x.label} <Badge h={x.h} /></div><div className="text-12.5 text-slate-600">{x.h.tip}</div></div>
              <Link to={x.to} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-700">Open<ArrowRight size={13} /></Link>
            </li>))}</ul>
        </Card>)}

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-15 font-semibold text-slate-900">{cfg.name} growth plan: targets and tasks</h3><Link to={`/plan/${area}`} className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline">Open the full plan<ArrowRight size={12} /></Link></div>
        <SectorGrowth b={b} area={area} name={cfg.name} />
      </div>

      <div>
        <h3 className="mb-2 text-15 font-semibold text-slate-900">The flow, step by step</h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {cfg.steps.map((st, i) => {
            const rows = a.rows.filter(x => x.step === i);
            const tones = rows.map(x => x.h?.tone).filter(Boolean);
            const state = !tones.length ? 'none' : tones.includes('bad') ? 'bad' : tones.includes('warn') ? 'warn' : tones.length === rows.length ? 'done' : 'ok';
            return (
              <section key={st.title} className={`flex flex-col overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 border-t-4 ${state === 'bad' ? 'border-red-400' : state === 'warn' ? 'border-orange-300' : state === 'done' ? 'border-emerald-500' : 'border-slate-200'}`}>
                <div className="flex items-start gap-3 border-b border-slate-100 px-4 py-3">
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-13 font-bold text-white ${state === 'bad' ? 'bg-red-500' : state === 'warn' ? 'bg-orange-400' : state === 'done' ? 'bg-emerald-500' : 'bg-slate-400'}`}>{state === 'done' ? <CheckCircle2 size={15} /> : i + 1}</span>
                  <div className="min-w-0 flex-1"><div className="text-14 font-semibold text-slate-900">{st.title}</div><div className="text-12.5 text-slate-500">{st.why}</div></div><span className="shrink-0 text-11.5 font-semibold text-slate-400">{tones.filter(z => z === 'good').length}/{rows.length}</span>
                </div>
                <ul className="flex-1 divide-y divide-slate-50 px-2 py-1">{st.pages.map(([to, label, hint]) => {
                  const others = sharedAreas(to, area);
                  return (
                    <li key={to}><Link to={to} className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50">
                      <span className="min-w-0 flex-1"><span className="block truncate text-13.5 text-slate-900">{label}</span><span className="block truncate text-11.5 text-slate-500">{hint}{others.length > 0 && <span className="text-slate-400"> · also {others.map(k => AREAS[k].name).join(', ')}</span>}</span></span>
                      <Badge h={items[to]} /><ArrowRight size={13} className="shrink-0 text-slate-300" /></Link></li>);
                })}</ul>
              </section>);
          })}
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-15 font-semibold text-slate-900">How {cfg.name} connects to the other areas</h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {AREA_ORDER.filter(k => k !== area).map(k => {
            const o = AREAS[k], oh = areaHealth(k, items);
            const shared = a.rows.filter(x => sharedAreas(x.to, area).includes(k));
            return (
              <Link key={k} to={`/areas/${k}`} className="group flex gap-3 rounded-xl bg-white p-4 ring-1 ring-slate-200 hover:ring-slate-300">
                <Ring score={oh.score} color={o.ring} size={52} stroke={6} />
                <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className="text-14 font-bold text-slate-900">{o.name}</span><span className="truncate text-12 text-slate-500">{o.long}</span></div>
                  <p className="mt-1 text-12.5 text-slate-600">{relation(area, k)}</p>
                  {shared.length > 0 && <p className="mt-1.5 text-11.5 text-slate-500">Shared pages: {shared.map(x => x.label).join(', ')}</p>}
                  <span className="mt-1.5 inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 group-hover:underline">Open {o.name}<ArrowRight size={12} /></span></div>
              </Link>);
          })}
        </div>
      </div>
    </div>
  );
}

export function Overview({ b }) {
  const r = useApi(`/businesses/${b.id}/sidebar-health`);
  if (!r.data) return <SkList rows={6} />;
  const items = r.data.items || {};
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white px-5 py-4 text-13.5 text-slate-700 ring-1 ring-slate-200">
        <b className="text-slate-900">Six areas, one visibility.</b> The website (<b>SEO</b>) and the visitor's experience (<b>SXO</b>) are the base. Clear answers (<b>AEO</b>) feed the engines that quote them: AI answers and citations (<b>GEO</b>), and the identity, feeds and agent that make you findable to assistants (<b>AIO</b>). The Business Profile and listings (<b>GMB</b>) carry all of it to local searches. Work through each area's steps; they share pages, so one fix lifts several areas.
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
  if (area && !AREAS[area]) return <Navigate to="/areas" replace />;
  const cfg = area ? AREAS[area] : null;
  return (
    <SeoShell title={cfg ? `${cfg.name}: ${cfg.long}` : 'SEO, SXO, AEO, GEO, AIO and GMB'} subtitle={cfg ? cfg.question : 'The six areas of search visibility, how each stands, and how they work together.'}>
      {(b) => (cfg ? <AreaHub key={`${b.id}-${area}`} b={b} area={area} /> : <Overview key={b.id} b={b} />)}
    </SeoShell>
  );
}
