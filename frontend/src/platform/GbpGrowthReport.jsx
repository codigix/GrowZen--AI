import React, { useState } from 'react';
import { Play, Plus } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, Area, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, BarChart, Cell, LabelList } from 'recharts';
import { Card, Badge, Button, Segmented, useAction } from './SeoUi';
import { api, useApi } from './seoApi';

// Business Growth Report for the GMB project dashboard. Every number comes from the profile check
// (/gbp/score) and the local search check (/gbp/local-seo); anything not measured says so.
const tone = (s) => (s == null ? 'bg-slate-200' : s >= 75 ? 'bg-emerald-500' : s >= 50 ? 'bg-amber-500' : 'bg-rose-500');
const item = (score, key) => score?.items?.find(i => i.key === key);
const pct = (i) => (i ? Math.round(i.score * 100) : null);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m) => { const [y, n] = String(m).split('-'); return `${MONTHS[(Number(n) || 1) - 1]} ${String(y).slice(2)}`; };

/** All the data and actions of the growth report, read once so the left and right halves of the page stay in step. */
export function useGrowthReport(b) {
  const score = useApi(`/businesses/${b.id}/gbp/score`);
  const local = useApi(`/businesses/${b.id}/gbp/local-seo`);
  const [busy, error, run] = useAction();
  const [kw, setKw] = useState('');
  const [note, setNote] = useState('');
  const s = score.data, d = local.data, pos = d?.positions, sm = pos?.summary, rows = pos?.rows || [];
  const reload = () => local.reload(true);

  const addKeywords = () => run('add', async () => {
    const list = [...new Set(kw.split(/[\n,]+/).map(x => x.trim()).filter(Boolean))].slice(0, 20);
    if (!list.length) return;
    await api(`/businesses/${b.id}/keywords`, { method: 'POST', body: list.map(keyword => ({ keyword })) });
    setKw(''); setNote(`Added ${list.length}. Checking where you rank…`);
    await api(`/businesses/${b.id}/seo/check-ranks`, { method: 'POST', body: {} }).then(() => setNote(`Added and checked ${list.length}.`)).catch(e => setNote(`Added. ${e.message}`));
    reload();
  });
  const track = (list) => run('add', async () => {
    await api(`/businesses/${b.id}/keywords`, { method: 'POST', body: list.map(keyword => ({ keyword })) });
    setNote(`Added ${list.length}. Checking where you rank…`);
    await api(`/businesses/${b.id}/seo/check-ranks`, { method: 'POST', body: {} }).then(() => setNote(`Added and checked ${list.length}.`)).catch(e => setNote(`Added. ${e.message}`));
    reload();
  });
  const check = () => run('check', async () => { await api(`/businesses/${b.id}/seo/check-ranks`, { method: 'POST', body: {} }); setNote('Rankings checked.'); reload(); });

  const parts = d?.parts || {};
  const cats = [
    ['Business profile', s?.score ?? parts.profile?.score ?? null],
    ['Reviews & reputation', parts.reviews?.score ?? null],
    ['Photos & media', pct(item(s, 'photos'))],
    ['Local SEO', parts.rankings?.score ?? null],
    ['Content activity', pct(item(s, 'posts'))],
  ];
  const top3 = sm?.checked ? Math.round((sm.in_pack / sm.checked) * 100) : null;
  const opps = (d?.actions || []).map(a => ({ key: a.key, title: a.title, level: a.level === 'critical' ? 'High' : 'Medium' }));
  const tiles = [
    ['Keywords tracked', sm ? sm.keywords : '…'],
    ['In Maps top 3', !sm ? '…' : sm.checked ? `${sm.in_pack} of ${sm.checked}` : 'Not checked'],
    ['Top 3 visibility', !sm ? '…' : top3 == null ? 'Not checked' : `${top3}%`],
    ['Outside top 20', !sm ? '…' : sm.checked ? sm.not_found : 'Not checked'],
  ];
  const bars = cats.map(([label, v]) => ({ label, measured: v != null, score: v ?? 0, text: v == null ? 'not measured' : v, color: v == null ? '#cbd5e1' : v >= 75 ? '#10b981' : v >= 50 ? '#f59e0b' : '#f43f5e' }));
  const weakest = [...bars].filter(x => x.measured).sort((x, y) => x.score - y.score)[0];
  const tilesTone = ['border-indigo-500', 'border-sky-500', 'border-emerald-500', 'border-amber-500'];
  return { b, s, d, sm, rows, tiles, tilesTone, bars, weakest, cats, opps, busy, error, kw, setKw, note, addKeywords, track, check };
}

/** Left side: numbers, charts and the ranking table. */
export function GrowthMain({ g }) {
  const { b, s, d, sm, rows, tiles, tilesTone, bars, weakest, cats, busy, check } = g;
  return (
    <Card title="Business growth report" subtitle={`${b.name} · measured from the Google profile, Google Maps checks and monthly results`}>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {tiles.map(([l, v], i) => <div key={l} className={`rounded-xl border-l-4 bg-slate-50 px-3 py-2 ${tilesTone[i]}`}><div className="text-11.5 font-medium text-slate-500">{l}</div><div className="text-20 font-bold tabular-nums text-slate-900">{v}</div></div>)}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-5">
        <div className="rounded-xl ring-1 ring-slate-200 p-3 lg:col-span-2">
          <div className="flex items-baseline justify-between"><div className="text-13 font-semibold text-slate-800">Audit category scores</div><div className="text-11.5 text-slate-500">out of 100</div></div>
          <div className="mt-2 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} layout="vertical" margin={{ top: 4, right: 36, left: 0, bottom: 0 }} barCategoryGap={10}>
                <CartesianGrid horizontal={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="label" width={118} tick={{ fontSize: 12, fill: '#334155' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: 'rgba(99,102,241,0.06)' }} formatter={(v, n, it) => [it.payload.measured ? `${v}/100` : 'Not measured', 'Score']} />
                <Bar dataKey="score" radius={[0, 6, 6, 0]} barSize={18} background={{ fill: '#f1f5f9', radius: 6 }}>
                  {bars.map(x => <Cell key={x.label} fill={x.color} />)}
                  <LabelList dataKey="text" position="right" style={{ fontSize: 12, fontWeight: 700, fill: '#0f172a' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-11.5 text-slate-500">
            <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-emerald-500" />75+ strong</span>
            <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-amber-500" />50 to 74 fair</span>
            <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-rose-500" />under 50 weak</span>
            {weakest && <span className="ml-auto text-slate-700">Weakest: <b>{weakest.label}</b></span>}
          </div>
        </div>
        <KeywordSnapshot g={g} />
      </div>
    </Card>
  );
}

/** Right side: what to do next. Opportunities, suggested searches and the box to add keywords. */
export function GrowthSide({ g }) {
  const { s, d, opps, busy, error, kw, setKw, note, addKeywords, track } = g;
  return (
    <>
      <Card title="Growth opportunities" subtitle="Biggest gaps first">
        {!s && !d ? <p className="text-13 text-slate-500">Loading…</p> : opps.length === 0 ? <p className="text-13 text-slate-500">Nothing to fix right now.</p> : (
          <ul className="divide-y divide-slate-100">{opps.slice(0, 6).map(o => <li key={o.key} className="flex items-center gap-3 py-1.5"><span className="flex-1 text-12.5 leading-snug text-slate-800">{o.title}</span><Badge tone={o.level === 'High' ? 'red' : 'amber'}>{o.level}</Badge></li>)}</ul>
        )}
      </Card>
      <Card title="Track more keywords" subtitle="Add the searches you want to rank for">
        {(d?.suggestions || []).length > 0 && (
          <div className="mb-3">
            <div className="mb-1.5 flex items-center justify-between text-12 text-slate-500"><span>Suggested searches for this business (not tracked yet)</span><button type="button" disabled={busy === 'add'} onClick={() => track(d.suggestions.slice(0, 10))} className="font-semibold text-indigo-600 hover:underline cursor-pointer">Track all</button></div>
            <div className="flex flex-wrap gap-1.5">{d.suggestions.slice(0, 10).map(k => <button key={k} type="button" disabled={busy === 'add'} onClick={() => track([k])} className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-12 text-slate-700 hover:bg-slate-50 cursor-pointer"><Plus size={11} />{k}</button>)}</div>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <textarea value={kw} onChange={e => setKw(e.target.value)} rows={3} placeholder="One per line or comma-separated (e.g. dentist in Pune)" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-13" />
          <Button variant="primary" icon={Plus} busy={busy === 'add'} disabled={!kw.trim()} onClick={addKeywords}>Add &amp; check</Button>
        </div>
        {(note || error) && <p className="mt-2 text-12.5 text-slate-600">{error || note}</p>}
      </Card>
    </>
  );
}

const ageLabel = (iso) => { if (!iso) return null; const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };

const posColor = (p) => (p <= 3 ? '#10b981' : p <= 10 ? '#6366f1' : '#f59e0b');

/** The tracked searches as a bar chart: the closer to #1, the longer the bar. Switch between Google Maps and Google Search. */
function KeywordSnapshot({ g }) {
  const { rows, sm, busy, check } = g;
  const [src, setSrc] = useState('maps');
  const [all, setAll] = useState(false);
  const pick = (r) => (src === 'maps' ? { checked: r.checked && r.maps?.checked, found: r.maps?.found, pos: r.maps?.position } : { checked: r.checked, found: r.organic?.found, pos: r.organic?.position });
  const list = rows.map(r => ({ r, ...pick(r) })).sort((x, y) => (x.found === y.found ? (x.pos ?? 99) - (y.pos ?? 99) : x.found ? -1 : 1));
  const shown = all ? list : list.slice(0, 8);
  const found = list.filter(x => x.found).length, top3 = list.filter(x => x.found && x.pos <= 3).length;
  const last = ageLabel(sm && g.d?.positions?.last_checked_at);
  return (
    <div className="rounded-xl ring-1 ring-slate-200 p-3 lg:col-span-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto"><div className="text-13 font-semibold text-slate-800">Keyword ranking snapshot</div><div className="text-11.5 text-slate-500">{rows.length} tracked · {top3} in the top 3 · {found} in the top 20{last ? ` · checked ${last}` : ''}</div></div>
        <Segmented size="sm" label="Where to rank" value={src} onChange={setSrc} options={[{ id: 'maps', label: 'Google Maps' }, { id: 'google', label: 'Google Search' }]} />
        <Button size="sm" variant="secondary" icon={Play} busy={busy === 'check'} disabled={!sm?.keywords} onClick={check}>Check now</Button>
      </div>
      {rows.length === 0 ? <p className="mt-3 text-13 text-slate-500">No keywords are tracked yet. Add the searches you want to rank for on the right.</p> : (
        <>
          <ul className="mt-3 space-y-2">
            {shown.map(({ r, checked, found, pos }) => (
              <li key={r.keyword} className="grid grid-cols-[minmax(0,10rem)_1fr_5.5rem] items-center gap-3 sm:grid-cols-[minmax(0,14rem)_1fr_6rem]">
                <span className="truncate text-13 text-slate-800" title={r.keyword}>{r.keyword}</span>
                <div className="h-3 rounded-full bg-slate-100">{found && <div className="h-3 rounded-full" style={{ width: `${Math.max(6, ((21 - pos) / 20) * 100)}%`, background: posColor(pos) }} />}</div>
                <span className={`text-right text-12.5 tabular-nums ${found ? 'font-bold text-slate-900' : 'text-slate-400'}`}>{!checked ? 'Not checked' : found ? `#${pos}` : 'Not in top 20'}</span>
              </li>))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-11.5 text-slate-500">
            <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-emerald-500" />Top 3</span>
            <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-indigo-500" />4 to 10</span>
            <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-amber-500" />11 to 20</span>
            <span>A longer bar is closer to #1</span>
            {list.length > 8 && <button type="button" onClick={() => setAll(v => !v)} className="ml-auto cursor-pointer text-12.5 font-semibold text-indigo-600 hover:underline">{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
          </div>
        </>
      )}
    </div>
  );
}
