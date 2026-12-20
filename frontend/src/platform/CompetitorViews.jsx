import React, { useState } from 'react';
import { Search, Gauge, ShieldCheck } from 'lucide-react';
import { Card, Badge, Button, Tabs } from './SeoUi';
import { MapsTable, RankingsTable } from './CompetitorTables';

import { usePager, useSorted, downloadCsv } from './DataTable';
import { slugOf, csvBtn, running, hostOf, Pos } from './competitorShared';

export function VisibilityBars({ rows }) {
  const top = Math.max(1, ...rows.map(r => r.value));
  return (
    <ul className="space-y-2">
      {rows.map(r => (
        <li key={r.label} className="grid grid-cols-[minmax(0,150px)_1fr_44px] items-center gap-3" title={`${r.label}: ${r.value}% visibility${r.sub ? ` · ${r.sub}` : ''}`}>
          <span className={`text-12.5 truncate ${r.mine ? 'font-bold text-emerald-800' : 'text-slate-700'}`}>{r.label}</span>
          <span className="h-2.5 rounded-full bg-slate-100 overflow-hidden"><span className={`block h-full rounded-full ${r.mine ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${Math.max(r.value > 0 ? 2 : 0, (r.value / top) * 100)}%` }} /></span>
          <span className="text-right text-12.5 font-semibold text-slate-800 tabular-nums">{r.value}%</span>
        </li>
      ))}
    </ul>
  );
}

/** Keywords + location + run. Inline when there is no research yet, in a modal afterwards. */

export function Tile({ label, value, sub, tone = 'text-slate-900' }) {
  return (
    <div className="ai-glass-card rounded px-4 py-3 min-w-0">
      <div className="text-11 font-semibold  tracking-wide text-slate-500 truncate">{label}</div>
      <div className={`text-22 font-bold tabular-nums leading-tight ${tone}`}>{value}</div>
      <div className="text-11.5 text-slate-500 truncate" title={sub}>{sub}</div>
    </div>
  );
}

/* ── Tabs ─────────────────────────────────────────────────────────────── */

export function Overview({ r, goto }) {
  const s = r.summary;
  const business = r.organic_competitors.filter(d => d.type === 'business').slice(0, 6);
  const bars = [{ label: `${r.business.name} (you)`, value: s.visibility, mine: true, sub: `${s.keywords_ranked} of ${s.keywords_total} keywords shown on Google (Search Console)` },
  ...business.map(d => ({ label: d.domain, value: d.visibility, sub: `${d.keywords_top10} keywords on page 1` }))].sort((a, b) => b.value - a.value);
  const maps = [{ label: `${r.business.name} (you)`, value: s.local_visibility, mine: true }, ...r.local_competitors.slice(0, 5).map(e => ({ label: e.name, value: e.visibility }))].sort((a, b) => b.value - a.value);
  const link = (to, text) => <button type="button" onClick={() => goto(to)} className="text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer whitespace-nowrap">{text}</button>;
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="On Google" subtitle="Share of clicks you could expect for these keywords" action={link('competitors', 'All competitors →')}><VisibilityBars rows={bars} /></Card>
        <Card title="On Google Maps" subtitle="Who Maps shows first" action={link('maps', 'Details →')}><VisibilityBars rows={maps} /></Card>
      </div>
      <Card title="What to do first" subtitle="The biggest gaps to close" action={link('plan', 'Full plan →')}>
        {r.actions.length ? (
          <ol className="grid gap-x-8 gap-y-4 md:grid-cols-2">
            {r.actions.slice(0, 4).map((a, i) => (
              <li key={i} className="flex gap-3 text-13">
                <span className="w-6 h-6 rounded-full bg-indigo-50 text-indigo-700 text-12 font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                <span className="min-w-0"><span className="block font-semibold text-slate-900">{a.title}</span><span className="block text-12.5 text-slate-500 line-clamp-3">{a.why}</span></span>
              </li>
            ))}
          </ol>
        ) : <p className="text-13 text-slate-500">No gaps found for these keywords.</p>}
      </Card>
    </div>
  );
}

export function KeywordsTab({ r, onKeyword, onIdeas }) {
  return (
    <div className="space-y-2">
      <p className="text-12.5 text-slate-500">Your {r.keywords.length} researched keywords: where you and the main competitors rank on Google. Click a keyword for the full Google and Maps results.</p>
      <RankingsTable r={r} onKeyword={onKeyword} onIdeas={onIdeas} />
      <div className="flex flex-wrap gap-3 text-11.5 text-slate-500"><span className="inline-flex items-center gap-1.5"><Pos value={1} /> top 3</span><span className="inline-flex items-center gap-1.5"><Pos value={7} /> page 1</span><span className="inline-flex items-center gap-1.5"><Pos /> not in the results</span></div>
    </div>
  );
}

export const CRITERIA = [
  ['services', 'Product relevance', 'Very high', 'Do they sell what you sell (a clothes rental is not a clothes shop)'],
  ['area', 'Location relevance', 'Very high', 'The same customers: how near they are to the place searched'],
  ['keywords', 'Keyword overlap', 'High', 'The share of your searches they show up for'],
  ['serp', 'SERP overlap', 'High', 'How high they rank on the same results pages (Google Maps)'],
  ['category', 'Category relevance', 'High', 'Their Google category against your categories'],
  ['intent', 'Search intent match', 'High', 'Would a customer be happy with either (rent versus buy)'],
  ['page', 'Top-page relevance', 'Medium', 'What their home page says against your services and searches'],
  ['opportunity', 'Missing keyword opportunity', 'Medium', 'Searches they rank for that you do not (needs their keywords read)'],
  ['traffic', 'Organic traffic strength', 'Medium', 'Estimated organic visits from their keywords, else the strength of their site']
];
export const MATCH_TONE = { direct: 'green', related: 'amber', unrelated: 'gray' };

export function HowChosen({ r }) {
  const [open, setOpen] = useState(false);
  const rel = r.relevance;
  if (!rel) return null;
  const n = rel.counts || {};
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5">
      <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className="w-full flex flex-wrap items-center gap-x-3 text-left cursor-pointer">
        <span className="text-12.5 font-semibold text-slate-900">How these were chosen</span>
        <span className="text-12 text-slate-500">{n.direct || 0} direct · {n.related || 0} related · {rel.other || 0} left out{rel.ai ? ' · judged by AI' : ''}{rel.rental ? ' · rental business: shops that only sell are left out' : ''}</span>
        <span className="ml-auto text-12 font-semibold text-indigo-700">{open ? 'Hide' : 'Details'}</span>
      </button>
      {open && (
        <div className="mt-2 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 pb-1">
          {CRITERIA.map(([k, label, level, hint]) => (
            <div key={k} className="rounded bg-slate-50 px-3 py-2"><div className="flex items-center justify-between gap-2"><span className="text-13 font-semibold text-slate-900">{label}</span><span className="text-11 font-semibold text-indigo-700">{level}</span></div><div className="text-12 text-slate-500 mt-0.5">{hint}{k === 'authority' ? ' (read when already known)' : ''}</div></div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MatchCell({ rel }) {
  if (!rel) return <span className="text-slate-400">—</span>;
  const tip = Object.entries(rel.factors || {}).map(([k, v]) => `${(CRITERIA.find(c => c[0] === k) || [k, k])[1]}: ${v}`).join('\n');
  return (
    <div title={tip} className="min-w-[110px]">
      <div className="flex items-center gap-2"><span className="font-semibold tabular-nums">{rel.score}</span><Badge tone={MATCH_TONE[rel.label] || 'gray'}>{rel.label_text}</Badge></div>
      <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><span className={`block h-full rounded-full ${rel.label === 'direct' ? 'bg-emerald-500' : rel.label === 'related' ? 'bg-amber-400' : 'bg-slate-300'}`} style={{ width: `${rel.score}%` }} /></div>
    </div>
  );
}

export function OtherPlaces({ r }) {
  const [open, setOpen] = React.useState(false);
  const list = r.other_places || [];
  if (!list.length) return null;
  return (
    <Card pad={false}>
      <button type="button" onClick={() => setOpen(v => !v)} className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer">
        <span className="text-13.5 font-semibold text-slate-900">{list.length} other business{list.length === 1 ? '' : 'es'} on Google Maps, left out as not real competitors</span>
        <span className="text-12.5 font-semibold text-indigo-700">{open ? 'Hide' : 'Show why'}</span>
      </button>
      {open && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {list.map(e => (
            <li key={e.name} className="px-4 py-2.5 flex items-start gap-3">
              <div className="flex-1 min-w-0"><div className="text-13 font-medium text-slate-800">{e.name}</div><div className="text-12 text-slate-500">{e.relevance?.kind ? `${e.relevance.kind} · ` : ''}{e.relevance?.reason}</div></div>
              <MatchCell rel={e.relevance} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export const SCORE_WORD = { queued: 'Queued…', running: 'Auditing…', done: 'Audited', failed: 'Failed' };

/** Audit your site and every Maps competitor in one go, then see them side by side: the scores of each audited site against yours. */
export function MapsAudit({ r, kit }) {
  const sites = r.local_competitors; // every one: a site audit when it has a website, its Google listing when it has none
  const regOf = (e) => kit.registered.find(c => (e.website ? hostOf(c.website) === (e.domain || hostOf(e.website)) : (c.place_id && c.place_id === e.cid) || (!c.website && c.name === e.name)));
  const regs = sites.map(regOf).filter(Boolean);
  const done = regs.filter(c => kit.auditMap[c.id]?.status === 'done');
  const busy = regs.filter(c => running(kit.auditMap[c.id]?.status)).length + (running(kit.ourAudit?.status) ? 1 : 0);
  const sc = kit.scorecard;
  const noSite = r.local_competitors.filter(e => !e.website).length;
  const rowsByKey = {};
  for (const cmp of sc?.items || []) for (const m of cmp.overall?.scores || []) {
    rowsByKey[m.key] = rowsByKey[m.key] || { key: m.key, label: m.label, ours: m.ours, theirs: [] };
    rowsByKey[m.key].theirs.push({ name: cmp.competitor?.name || cmp.competitor?.target, value: m.competitor });
  }
  const metrics = Object.values(rowsByKey);
  return (
    <section className="ai-glass-card rounded px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1"><span className="text-13.5 font-semibold text-slate-900">Audit and compare</span> <span className="text-12 text-slate-500">· {`${sites.length} Maps competitor${sites.length === 1 ? '' : 's'} · ${done.length} audited${busy ? ` · ${busy} running now` : ''}`}</span></div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon={Gauge} busy={busy > 0} disabled={!sites.length || busy > 0} onClick={kit.onAuditAll} title="Audits each competitor (its website, or its Google listing when it has none) and your own website">Audit your site and all {sites.length}</Button>
          <Button size="sm" icon={ShieldCheck} busy={sc?.loading} disabled={!done.length || kit.ourAudit?.status !== 'done' || busy > 0} onClick={kit.onScorecard} title="Compares the website audits with yours. A competitor with no website is compared on its own row">Compare all side by side</Button>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5 text-11.5">
        <span className={`px-2 py-0.5 rounded-full ${kit.ourAudit?.status === 'done' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{kit.ourAudit?.status === 'done' ? 'Your site is audited' : kit.hasSite ? 'Your site is audited with the first audit' : 'Add your website to compare site audits'}</span>
        {noSite > 0 && <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800">{noSite} without a website: read from Google Maps</span>}
      </div>
      {sc?.error && <p className="mt-2 text-13 text-red-600" role="alert">{sc.error}</p>}
      {metrics.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
          <div className="px-3 py-2 border-b border-slate-100 flex justify-end">{csvBtn(() => downloadCsv(`competitor-site-scores-${slugOf(r.business?.name)}`, ['Score (0-100)', 'You', ...sc.items.map(i => i.competitor?.name || i.competitor?.target)], metrics.map(m => [m.label, m.ours ?? '', ...m.theirs.map(x => x.value ?? '')])))}</div>
          <table className="w-full text-13 min-w-[560px]">
            <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><th className="px-3 py-2 text-left font-semibold">Score (0-100)</th><th className="px-3 py-2 text-center font-semibold text-emerald-700">You</th>{sc.items.map(i => <th key={i.competitor?.audit_id} className="px-3 py-2 text-center font-semibold max-w-[140px] truncate" title={i.competitor?.name}>{i.competitor?.name || i.competitor?.target}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {metrics.map(m => {
                const best = Math.max(m.ours ?? -1, ...m.theirs.map(x => x.value ?? -1));
                const cell = (v, you) => <td key={`${m.key}-${you ? 'you' : v?.name}`} className={`px-3 py-2 text-center tabular-nums ${(you ? m.ours : v.value) === best && best >= 0 ? 'font-bold text-emerald-700 bg-emerald-50/60' : 'text-slate-700'}`}>{(you ? m.ours : v.value) ?? '—'}</td>;
                return <tr key={m.key}><td className="px-3 py-2 font-medium text-slate-900">{m.label}</td>{cell(null, true)}{m.theirs.map(x => cell(x, false))}</tr>;
              })}
            </tbody>
          </table>
          <p className="px-3 py-2 text-11.5 text-slate-500 border-t border-slate-100">The best score in each row is highlighted. Press Compare on a single competitor below for the full side by side: speed measures, matched pages and keyword gaps.</p>
        </div>
      )}
    </section>
  );
}

export function MapsTab({ r, kit }) {
  const maxReviews = Math.max(1, ...r.local_competitors.map(e => e.reviews || 0), r.business.reviews || 0);
  const you = { name: `${r.business.name} (you)`, rating: r.business.rating, reviews: r.business.reviews || 0, appearances: r.summary.local_ranked, best: Math.min(...Object.values(r.you.local), Infinity), visibility: r.summary.local_visibility, mine: true };
  const rows = [you, ...r.local_competitors].sort((a, b) => (a.mine ? -1 : b.mine ? 1 : (b.relevance?.score ?? 0) - (a.relevance?.score ?? 0) || b.visibility - a.visibility));
  const nearOnly = r.local_competitors.some(e => e.distance_m != null);
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const shownRows = rows.filter(e => !needle || e.mine || `${e.name} ${e.category || ''}`.toLowerCase().includes(needle));
  const mapVal = (e, k) => (k === 'name' ? e.name : k === 'match' ? (e.mine ? null : e.relevance?.score) : k === 'dist' ? e.distance_m : k === 'vis' ? e.visibility : k === 'best' ? (Number.isFinite(e.best) ? e.best : null) : k === 'res' ? e.appearances : k === 'rating' ? e.rating : k === 'rev' ? e.reviews : k === 'site' ? (e.domain || e.website) : k === 'audit' ? (e.mine || !kit ? null : (() => { const reg = kit.registered.find(c => (e.website ? hostOf(c.website) === (e.domain || hostOf(e.website)) : (c.place_id && c.place_id === e.cid) || (!c.website && c.name === e.name))); const a = reg && kit.auditMap[reg.id]; return a ? (SCORE_WORD[a.status] || a.status) : 'Not audited'; })()) : undefined);
  const { sorted, sort, onSort } = useSorted(shownRows, mapVal);
  const pager = usePager(sorted, { size: 25, resetKey: `${needle}|${sort?.key}|${sort?.dir}` });
  return (
    <div className="space-y-4">
      <HowChosen r={r} />
      {kit && <MapsAudit r={r} kit={kit} />}
      {r.local_competitors.length === 0 && <Card><p className="text-13 text-slate-600">No real competitor was found on Google Maps for these searches. {r.other_places?.length ? 'The businesses that came up sell something different: see the list below.' : ''}</p></Card>}
      {nearOnly && <p className="text-12.5 text-slate-600">Only businesses within about {Math.round((r.radius_m || 4000) / 100) / 10} km of {r.center?.chosen ? 'the chosen place' : r.business.name} are counted: the ones its customers can actually choose between.</p>}
      <MapsTable r={r} />
      <OtherPlaces r={r} />
    </div>
  );
}
