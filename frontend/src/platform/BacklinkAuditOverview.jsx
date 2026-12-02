import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, BarChart, Bar, LineChart, Line, AreaChart, Area, LabelList, ReferenceLine, XAxis, YAxis, Tooltip as RTooltip, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import Tip from './Tip';
import AuditDomains from './BacklinkAuditDomains';
import Breakdowns from './BacklinkAuditBreakdowns';
import { useApi } from './seoApi';

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const kfmt = (n) => (n == null ? '—' : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : Number(n).toLocaleString('en-US'));
const pct = (n, of) => (of ? `${(100 * n / of).toFixed(1).replace(/\.0$/, '')}%` : '0%');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const short = (w) => new Date(`${w}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const BAND_COLOR = { toxic: '#ef4444', potential: '#f97316', clean: '#10b981', disavowed: '#94a3b8' };
const RISK = { High: ['#dc2626', 'Your backlink profile needs urgent attention!'], Medium: ['#f97316', "Your backlink profile doesn't look perfect!"], Low: ['#059669', 'Your backlink profile looks healthy.'] };
const ANCHOR_LABEL = { money: 'Money', compound: 'Compound', branded: 'Branded', organic: 'Organic', other: 'Other', naked: 'Naked', empty: 'Empty' };
const AUTH_DOT = ['#10b981', '#38bdf8', '#facc15', '#fb923c', '#ef4444'];
const link = 'font-semibold text-sky-600 hover:underline cursor-pointer tabular-nums';
const ghost = 'inline-flex items-center rounded-lg px-4 py-2 text-13 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 cursor-pointer';
const cta = 'inline-flex items-center rounded-md bg-sky-500 px-3.5 py-1.5 text-13 font-semibold text-white hover:bg-sky-600 cursor-pointer';

const Hint = ({ text }) => <Tip text={text} wide><span className="ml-1 cursor-help text-12 text-slate-400">ⓘ</span></Tip>;

/** The hover card of the charts: the week, each series, the toxic share and (for the bands) the total. */
function BandTip({ active, payload, label, totals, hint }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter(p => !['share', totals ? 'total' : 'sum'].includes(p.dataKey) && p.value != null);
  const share = payload.find(p => p.dataKey === 'share');
  const total = rows.reduce((n, p) => n + (p.value || 0), 0);
  return (
    <div className="min-w-[190px] rounded-xl bg-white px-3.5 py-2.5 text-12.5 shadow-xl ring-1 ring-slate-200">
      <div className="mb-1.5 text-13 font-semibold text-slate-900">Week of {label}</div>
      {rows.slice().reverse().map(p => <div key={p.dataKey} className="flex items-center justify-between gap-6 py-px"><span className="inline-flex items-center gap-1.5 text-slate-700"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: p.stroke && p.stroke !== 'none' && !p.fill ? p.stroke : (p.color || p.fill) }} />{p.name}</span><b className="tabular-nums text-slate-900">{p.value}</b></div>)}
      {totals && <div className="mt-1.5 flex justify-between gap-6 border-t border-slate-200 pt-1.5 text-slate-700"><span>Total domains</span><b className="tabular-nums text-slate-900">{total}</b></div>}
      {share && <div className="flex justify-between gap-6 text-slate-700"><span>Toxic share</span><b className="tabular-nums text-red-700">{share.value}%</b></div>}
      {hint && <div className="mt-1.5 text-11.5 text-slate-500">{hint}</div>}
    </div>);
}

function Bars({ rows, onClick }) {
  const max = Math.max(1, ...rows.map(r => r.n));
  return (
    <ul className="space-y-4">
      {rows.map(r => (
        <li key={r.label}>
          <div className="flex items-center justify-between gap-3 text-14 text-slate-800">
            <span className="inline-flex items-center gap-2">{r.dot && <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: r.dot }} />}{r.label}{r.hint && <Hint text={r.hint} />}</span>
            <span className="inline-flex items-baseline gap-3 tabular-nums"><span className="text-13 text-slate-500">{r.share}</span>{onClick ? <button type="button" onClick={() => onClick(r)} className={link}>{fmt(r.n)}</button> : <b className="text-sky-600">{fmt(r.n)}</b>}</span>
          </div>
          <div className="mt-1.5 h-3 rounded-sm bg-slate-100"><div className="h-full rounded-sm" style={{ width: `${Math.max(r.n ? 2 : 0, 100 * r.n / max)}%`, backgroundColor: r.color || '#38bdf8' }} /></div>
        </li>))}
    </ul>
  );
}

// ------------------------------------------------------------------------------------------------------------------------ the page
export default function AuditOverview({ b, rep, go }) {
  const d = rep.data, t = d.summary;
  const ov = useApi(`/businesses/${b.id}/backlink-hub/overview?months=0`);
  const hist = useApi(`/businesses/${b.id}/backlink-hub/authority-history`);
  const [view, setView] = useState('toxicity');
  const [range, setRange] = useState(12);
  const [show, setShow] = useState({ toxic: true, potential: true, clean: true, disavowed: false });
  const [onlyToxic, setOnlyToxic] = useState(false);
  const [rows, setRows] = useState(10);
  const [anchorType, setAnchorType] = useState('');
  const [onlyErr, setOnlyErr] = useState(false);


  const total = d.domains.length;
  const errPages = d.target_pages.filter(p => p.broken);

  // ---- toxicity panel
  const [riskColor, riskLine] = RISK[t.risk] || ['#64748b', 'Not enough data to judge yet.'];
  const bandSeg = [['toxic', t.domains_toxic], ['potential', t.domains_potential], ['clean', t.domains_clean + t.domains_unknown]];
  const lastHist = hist.data?.points?.slice(-1)[0];
  const waiting = d.domains.filter(x => x.band === 'toxic' && x.group === 'review').length;
  const auth = ov.data?.authority;

  // ---- chart
  const series = useMemo(() => {
    const all = d.timeline;
    return range === 3 ? all.slice(-13) : all;
  }, [d.timeline, range]);
  const data = series.map(w => ({ ...w, label: short(w.week), total: w.toxic + w.potential + w.clean + w.disavowed, share: Math.round(1000 * w.toxic / Math.max(1, w.toxic + w.potential + w.clean + w.disavowed)) / 10, net: w.new - w.lost }));
  const legend = [['toxic', 'Toxic'], ['potential', 'Potentially toxic'], ['clean', 'Non-toxic'], ['disavowed', 'Disavowed']];

  // ---- lists
  const topDomains = d.domains.slice().sort((x, y) => y.links - x.links).filter(x => !onlyToxic || x.band === 'toxic').slice(0, 100);
  const shownDomains = topDomains.slice(0, rows);
  const anchors = d.anchors.filter(a => !anchorType || a.type === anchorType);
  const totalLinks = d.summary.toxic_links + d.summary.potential_links + d.summary.clean_links + d.summary.unknown_links;
  const typeRows = ['money', 'compound', 'branded', 'organic', 'other', 'naked', 'empty'].map(k => ({ label: ANCHOR_LABEL[k], key: k, n: d.anchor_types[k] || 0, share: pct(d.anchor_types[k] || 0, totalLinks), hint: k === 'money' ? 'Keyword or commercial phrases. Overused, they look bought or asked for.' : k === 'compound' ? 'Your brand name together with other words.' : k === 'branded' ? 'Your brand name.' : k === 'naked' ? 'A plain web address.' : k === 'empty' ? 'A link with no text (an image or an icon).' : k === 'organic' ? 'A single plain word.' : 'Any other text.' }));
  const catRows = d.categories.slice(0, 5).map(c => ({ label: c.label, n: c.domains, share: pct(c.domains, total) }));
  const authRows = d.by_authority.map((a, i) => ({ label: a.label.replace(' to ', '–'), n: a.domains, share: pct(a.domains, total), dot: AUTH_DOT[i] }));
  const attrRows = [['Follow', 'follow', '#10b981', 'Links that can pass ranking value.'], ['Nofollow', 'nofollow', '#38bdf8', 'Links marked rel="nofollow": they bring visitors and pass little value.'], ['Sponsored', 'sponsored', '#38bdf8', 'Links marked as paid or sponsored.'], ['UGC', 'ugc', '#38bdf8', 'Links marked as user-generated content (comments, forums).']]
    .map(([label, k, color, hint]) => ({ label, n: d.attributes[k], share: pct(d.attributes[k], totalLinks), color, hint }));
  const linkTypeRows = [['Text', '#38bdf8', 'Hyperlinks within text: the most common kind.'], ['Image', '#10b981', 'Images that carry a hyperlink (a link with no text).'], ['Frame', '#a78bfa', 'Links inside HTML frames. Our crawler cannot tell these apart.'], ['Form', '#fbbf24', 'Links sent through a form or search bar. Our crawler cannot tell these apart.']];
  const pagesShown = d.target_pages.filter(p => !onlyErr || p.broken).slice(0, 5);
  const tDomains = d.totals.domains, tLinks = d.totals.links;
  const toxicClass = (x) => (x.band === 'toxic' ? 'text-red-600' : x.band === 'potential' ? 'text-orange-500' : x.band === 'clean' ? 'text-emerald-600' : 'text-slate-400');
  const widget = 'rounded-xl bg-white ring-1 ring-slate-200 shadow-sm';
  const row = (label, n, dot, hint, onClick) => (
    <li className="flex items-center justify-between text-14 text-slate-800"><span className="inline-flex items-center gap-2">{dot && <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: dot }} />}{label}{hint && <Hint text={hint} />}</span>
      {onClick && n ? <button type="button" onClick={onClick} className={link}>{fmt(n)}</button> : <span className="tabular-nums text-slate-500">{fmt(n)}</span>}</li>);
  const rm = d.domains.filter(x => x.group === 'remove');
  const rmCount = (k) => rm.filter(x => x.review === k).length;
  const disDone = d.domains.filter(x => x.review === 'disavowed').length;
  const disWaiting = d.domains.filter(x => x.review === 'disavow').length;
  const disTotal = disDone + disWaiting;
  const linksOf = (f) => d.domains.filter(f).reduce((n, x) => n + x.links, 0);
  const reviewSeg = [['toxic', linksOf(x => x.band === 'toxic' && x.group === 'review'), '#ef4444', 'Toxic', 'Backlinks from toxic sites that still need a decision.'], ['potential', linksOf(x => x.band === 'potential' && x.group === 'review'), '#f97316', 'Potentially toxic', 'Backlinks from potentially toxic sites that still need a decision.'], ['clean', linksOf(x => (x.band === 'clean' || x.band === 'unknown') && x.group === 'review'), '#10b981', 'Non-toxic', 'Backlinks from sites that look fine.']];
  const reviewTotal = reviewSeg.reduce((n, r) => n + r[1], 0);
  const whiteLinks = linksOf(x => x.group === 'whitelist');

  return (
    <div className="space-y-4">
      <div className={`${widget} grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]`}>
        <div className="border-b border-slate-200 p-5 lg:border-b-0 lg:border-r" style={{ background: `linear-gradient(135deg, ${riskColor}14, transparent 55%)`, boxShadow: `inset 4px 0 0 ${riskColor}` }}>
          <div className="text-16 font-semibold text-slate-900">Overall Toxicity Score <span className="font-normal text-slate-500">({day(new Date().toISOString())})</span><Hint text="High when more than 10% of your backlinks come from toxic sites, Medium from 3% to 10%, Low below 3%." /></div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-2 rounded-lg px-3 py-1 text-28 font-bold leading-tight text-white" style={{ backgroundColor: riskColor }}>{t.risk === 'Low' ? <ShieldCheck size={22} /> : <ShieldAlert size={22} />}{t.risk || '—'}</span>
            <span className="min-w-0 flex-1 basis-56 text-14 font-medium text-slate-800">{riskLine}</span>
          </div>
          {t.toxic_share != null && (
            <div className="mt-4">
              <div className="text-13 text-slate-700"><b className="text-16 tabular-nums" style={{ color: riskColor }}>{t.toxic_share}%</b> of your backlinks ({fmt(t.toxic_links)} of {fmt(totalLinks)}) come from toxic sites</div>
              <div className="relative mt-2 h-2.5 rounded-full" style={{ background: 'linear-gradient(90deg,#10b981 0 10%,#f97316 10% 33%,#ef4444 33% 100%)' }} title="Low below 3%, Medium 3 to 10%, High above 10%">
                <span className="absolute -top-1 w-1.5 -translate-x-1/2 rounded bg-slate-900 ring-2 ring-white" style={{ left: `${Math.min(100, (t.toxic_share / 30) * 100)}%`, height: 18 }} />
              </div>
              <div className="mt-1.5 flex text-11.5 text-slate-500"><span style={{ width: '10%' }}>Low</span><span style={{ width: '23%' }}>Medium 3–10%</span><span>High over 10%</span></div>
            </div>)}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[['toxic', t.domains_toxic, 'toxic', '#dc2626'], ['potential', t.domains_potential, 'potentially toxic', '#f97316'], ['clean', t.domains_clean + t.domains_unknown, 'non-toxic', '#059669']].map(([k, n, l, c]) => (
              <button key={k} type="button" onClick={() => go('audit', k)} title={`Open the ${l} domains in the Audit tab`} className="rounded-lg bg-white/80 px-3 py-2 text-left ring-1 ring-slate-200 hover:bg-white hover:shadow-sm cursor-pointer">
                <div className="flex items-center gap-1.5 text-24 font-bold tabular-nums leading-none" style={{ color: c }}><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c }} />{kfmt(n)}</div>
                <div className="mt-1 text-12.5 text-slate-600">{pct(n, total)} {l}</div></button>))}
          </div>
          <div className="mt-3 flex h-7 overflow-hidden rounded-md" role="img" aria-label="Referring domains by toxicity">{bandSeg.map(([k, n]) => n > 0 && <button key={k} type="button" onClick={() => go('audit', k)} title={`${n} domain${n === 1 ? '' : 's'} (${pct(n, total)})`} className="grid place-items-center text-12 font-semibold text-white cursor-pointer hover:brightness-95" style={{ width: `${100 * n / Math.max(1, total)}%`, backgroundColor: BAND_COLOR[k] }}>{100 * n / Math.max(1, total) >= 12 ? n : ''}</button>)}</div>
          {waiting > 0 && <button type="button" onClick={() => go('audit', 'toxic')} className="mt-3 text-13 font-semibold hover:underline cursor-pointer" style={{ color: riskColor }}>{waiting} toxic {waiting === 1 ? 'site needs' : 'sites need'} a decision: review {waiting === 1 ? 'it' : 'them'}</button>}
        </div>
        <div className="grid divide-slate-200 sm:grid-cols-3 sm:divide-x">
          {[['Referring Domains', d.totals.domains, `${t.domains_follow_share ?? 0}% follow`, [['New', t.domains_new, () => go('audit', 'new')], ['Broken', t.domains_broken, () => go('lost', { sub: 'broken' })], ['Lost', t.domains_lost, () => go('lost', { sub: 'lost' })]], 'Different websites that link to you. New: first found in the last 30 days.'],
            ['Analyzed Backlinks', d.totals.links, `${t.links_follow_share ?? 0}% follow`, [['New', t.links_new, () => go('lost', { sub: 'new' })], ['Broken', t.links_broken, () => go('lost', { sub: 'broken' })], ['Lost', t.links_lost, () => go('lost', { sub: 'lost' })]], 'Live links our crawler has found and checked. Broken: the page they point to does not load.']].map(([label, n, f, items, hint]) => (
            <div key={label} className="p-5"><div className="text-14 text-slate-700">{label}<Hint text={hint} /></div><div className="mt-1 flex items-baseline gap-2"><span className="text-28 font-bold tabular-nums text-sky-600">{fmt(n)}</span><span className="text-12 text-slate-500">{f}</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200" title={f}><div className="h-full bg-emerald-500" style={{ width: `${parseFloat(f) || 0}%` }} /></div>
              <ul className="mt-3 space-y-2">{items.map(([l, v, fn]) => <li key={l} className="flex items-center justify-between text-14 text-slate-800"><span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: l === 'New' ? '#10b981' : l === 'Broken' ? '#f97316' : '#ef4444' }} />{l}</span>{v ? <button type="button" onClick={fn} className={link}>{fmt(v)}</button> : <span className="tabular-nums text-slate-400">0</span>}</li>)}</ul></div>))}
          <div className="p-5"><div className="text-14 text-slate-700">Authority Score<Hint text="Our own 0 to 100 score for your site, from the sites that link to it and their strength." /></div>
            <div className="mt-1 flex items-center gap-2"><svg width="30" height="30" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" fill="none" stroke="#e2e8f0" strokeWidth="4" /><circle cx="18" cy="18" r="15" fill="none" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(Number(auth?.score ?? lastHist?.score ?? 0) / 100) * 94.2} 94.2`} transform="rotate(-90 18 18)" /></svg><span className="text-28 font-bold tabular-nums text-sky-600">{auth?.score ?? lastHist?.score ?? '—'}</span>{auth?.previous != null && auth?.score != null && auth.score !== auth.previous && <span className={`text-12 font-semibold ${auth.score > auth.previous ? 'text-emerald-600' : 'text-red-600'}`}>{auth.score > auth.previous ? '▲' : '▼'} {Math.abs(auth.score - auth.previous)}</span>}</div>
            <div className="mt-2 h-20">{hist.data?.points?.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={hist.data.points.length > 1 ? hist.data.points : [...hist.data.points, ...hist.data.points]} margin={{ top: 2, bottom: 0, left: 0, right: 0 }}><YAxis hide domain={['dataMin - 3', 'dataMax + 3']} /><RTooltip formatter={(v) => [v, 'Authority Score']} labelFormatter={(_, p) => day(p?.[0]?.payload?.date)} /><Area type="monotone" dataKey="score" stroke="#38bdf8" fill="#e0f2fe" strokeWidth={2} dot={hist.data.points.length < 8} isAnimationActive={false} /></AreaChart></ResponsiveContainer> : <div className="mt-8 border-t border-slate-200" />}</div>
            <Link to="/backlinks/authority" className="mt-1 inline-block text-12.5 font-semibold text-sky-600 hover:underline">View trend</Link></div>
        </div>
      </div>

      <div className={`${widget} p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1" role="tablist">{[['dynamic', 'Profile Dynamic'], ['newlost', 'New & Lost Domains'], ['toxicity', 'Domains by Toxicity Score']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`rounded-lg px-4 py-1.5 text-14 cursor-pointer transition-colors ${view === k ? 'bg-white text-sky-700 font-semibold shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{l}</button>)}</div>
          <div className="flex items-center gap-2 text-13 text-slate-500"><span>Weekly</span><span className="inline-flex rounded-lg bg-slate-100 p-0.5">{[[3, 'Last 3M'], [12, 'Last 12M']].map(([n, l]) => <button key={n} type="button" onClick={() => setRange(n)} aria-pressed={range === n} className={`rounded-md px-3 py-1 cursor-pointer ${range === n ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'hover:text-slate-900'}`}>{l}</button>)}</span></div>
        </div>

        {/* the legend is the key figures too: this week, the change on last week, and a click shows or hides the band */}
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {(view === 'toxicity' ? legend : view === 'newlost' ? [['new', 'New domains'], ['lost', 'Lost domains'], ['net', 'Net change']] : [['total', 'Referring domains'], ['toxic', 'Toxic']]).map(([k, l]) => {
            const cur = data.length ? data[data.length - 1][k] : 0, before = data.length > 1 ? data[data.length - 2][k] : null, diff = before == null ? null : cur - before;
            const color = BAND_COLOR[k] || (k === 'new' ? '#10b981' : k === 'lost' ? '#ef4444' : k === 'net' ? '#6366f1' : k === 'total' ? '#38bdf8' : '#ef4444');
            const on = view !== 'toxicity' || show[k];
            const bad = k === 'toxic' || k === 'potential' || k === 'lost';
            return (
              <button key={k} type="button" disabled={view !== 'toxicity'} aria-pressed={on} onClick={() => setShow(p => ({ ...p, [k]: !p[k] }))} title={view === 'toxicity' ? `${on ? 'Hide' : 'Show'} ${l.toLowerCase()} in the chart` : l}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2 text-left ring-1 transition ${on ? 'bg-white ring-slate-200' : 'bg-slate-50 opacity-60 ring-slate-200'} ${view === 'toxicity' ? 'cursor-pointer hover:ring-slate-300' : 'cursor-default'}`}>
                <span className="h-9 w-1.5 rounded-full" style={{ backgroundColor: on ? color : '#cbd5e1' }} />
                <span className="min-w-0"><span className="block text-12.5 text-slate-600">{l}</span>
                  <span className="flex items-baseline gap-2"><span className="text-20 font-bold tabular-nums leading-tight text-slate-900">{cur}</span>
                    {diff ? <span className={`text-12 font-semibold tabular-nums ${(diff > 0) === bad ? 'text-red-600' : 'text-emerald-600'}`}>{diff > 0 ? '▲' : '▼'} {Math.abs(diff)}</span> : <span className="text-12 text-slate-400">no change</span>}</span></span>
              </button>);
          })}
        </div>

        <div className="mt-4 h-72">
          {!data.length ? <div className="grid h-full place-items-center text-14 text-slate-500">The chart starts after the first crawl of this site.</div> : (
            <ResponsiveContainer width="100%" height="100%">
              {view === 'toxicity'
                ? <ComposedChart data={data} margin={{ top: 22, right: 6, bottom: 0, left: -14 }} barCategoryGap="22%">
                  <defs>{Object.entries(BAND_COLOR).map(([k, c]) => <linearGradient key={k} id={`bt-${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={c} stopOpacity={1} /><stop offset="100%" stopColor={c} stopOpacity={0.78} /></linearGradient>)}</defs>
                  <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
                  <YAxis yAxisId="n" allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={false} />
                  <YAxis yAxisId="p" orientation="right" domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={42} />
                  <RTooltip content={<BandTip totals hint="Click a bar to open these sites" />} cursor={{ fill: 'rgba(148,163,184,.14)' }} />
                  {legend.filter(([k]) => show[k]).map(([k, l], i, arr) => <Bar key={k} yAxisId="n" dataKey={k} name={l} stackId="a" fill={`url(#bt-${k})`} stroke="#fff" strokeWidth={1} radius={i === arr.length - 1 ? [6, 6, 0, 0] : 0} maxBarSize={64} cursor="pointer" onClick={() => go('audit', k === 'disavowed' ? undefined : k)} />)}
                  <Line yAxisId="n" dataKey="total" stroke="none" dot={false} activeDot={false} legendType="none" isAnimationActive={false}><LabelList dataKey="total" position="top" style={{ fontSize: 12, fontWeight: 600, fill: '#334155' }} /></Line>
                  <Line yAxisId="p" type="monotone" dataKey="share" name="Toxic share" stroke="#7f1d1d" strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3, fill: '#fff', stroke: '#7f1d1d', strokeWidth: 2 }} activeDot={{ r: 5 }} />
                  <ReferenceLine yAxisId="p" y={10} stroke="#ef4444" strokeDasharray="2 4" strokeOpacity={0.5} label={{ value: 'High risk above 10%', position: 'insideTopRight', fontSize: 10.5, fill: '#b91c1c' }} />
                </ComposedChart>
                : view === 'newlost'
                  ? <ComposedChart data={data} margin={{ top: 12, right: 6, bottom: 0, left: -14 }} barCategoryGap="28%">
                    <defs><linearGradient id="nl-new" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10b981" /><stop offset="100%" stopColor="#34d399" stopOpacity={0.8} /></linearGradient><linearGradient id="nl-lost" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ef4444" /><stop offset="100%" stopColor="#f87171" stopOpacity={0.8} /></linearGradient></defs>
                    <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={false} />
                    <RTooltip content={<BandTip />} cursor={{ fill: 'rgba(148,163,184,.14)' }} />
                    <ReferenceLine y={0} stroke="#94a3b8" />
                    <Bar dataKey="new" name="New domains" fill="url(#nl-new)" radius={[6, 6, 0, 0]} maxBarSize={36} />
                    <Bar dataKey="lost" name="Lost domains" fill="url(#nl-lost)" radius={[6, 6, 0, 0]} maxBarSize={36} />
                    <Line type="monotone" dataKey="net" name="Net change" stroke="#6366f1" strokeWidth={2} dot={{ r: 3, fill: '#fff', stroke: '#6366f1', strokeWidth: 2 }} />
                  </ComposedChart>
                  : <ComposedChart data={data} margin={{ top: 12, right: 6, bottom: 0, left: -14 }}>
                    <defs><linearGradient id="pd-total" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#38bdf8" stopOpacity={0.45} /><stop offset="100%" stopColor="#38bdf8" stopOpacity={0.03} /></linearGradient><linearGradient id="pd-toxic" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ef4444" stopOpacity={0.4} /><stop offset="100%" stopColor="#ef4444" stopOpacity={0.03} /></linearGradient></defs>
                    <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={false} />
                    <RTooltip content={<BandTip />} />
                    <Area type="monotone" dataKey="total" name="Referring domains" stroke="#0ea5e9" strokeWidth={2.5} fill="url(#pd-total)" dot={{ r: 3, fill: '#fff', stroke: '#0ea5e9', strokeWidth: 2 }} activeDot={{ r: 5 }} />
                    <Area type="monotone" dataKey="toxic" name="Toxic" stroke="#ef4444" strokeWidth={2.5} fill="url(#pd-toxic)" dot={{ r: 3, fill: '#fff', stroke: '#ef4444', strokeWidth: 2 }} activeDot={{ r: 5 }} />
                  </ComposedChart>}
            </ResponsiveContainer>)}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><button type="button" onClick={() => go('audit')} className={ghost}>View full report</button>
          <span className="max-w-3xl text-11.5 text-slate-400">{view === 'toxicity' ? 'Bars: domains by toxicity (click one to open them). Dashed line: share of the domains that are toxic. ' : ''}Each week shows the domains our crawler had found by then, in the band they have today. Our first crawl of this site starts the chart.</span></div>
      </div>

      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        {/* ---- 1. Backlinks to Review */}
        <div className={`${widget} flex flex-col`}>
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3"><span className="text-16 font-semibold text-slate-900">Backlinks to Review<Hint text="The links being audited. A site you whitelist, send to Remove or disavow moves out of this count." /></span><span className="text-12 tabular-nums text-slate-500">{fmt(reviewTotal)} links</span></div>
          <div className="p-5">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Links to review by toxicity">{reviewSeg.map(([k, n, c]) => n > 0 && <div key={k} style={{ width: `${100 * n / Math.max(1, reviewTotal)}%`, backgroundColor: c }} />)}</div>
            <ul className="mt-4 space-y-3">
              {reviewSeg.map(([k, n, c, l, hint]) => (
                <li key={k} className="flex items-center justify-between text-14 text-slate-800"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c }} />{l}<Hint text={hint} /></span>
                  <span className="inline-flex items-center gap-3">{reviewTotal > 0 && <span className="text-12 tabular-nums text-slate-400">{pct(n, reviewTotal)}</span>}{n ? <button type="button" onClick={() => go('audit', k)} className={link} title={`Open these ${n} links`}>{fmt(n)}</button> : <span className="tabular-nums text-slate-400">0</span>}</span></li>))}
              <li className="flex items-center justify-between border-t border-slate-200 pt-3 text-14 text-slate-800"><span className="inline-flex items-center gap-2"><ShieldCheck size={14} className="text-emerald-600" />Whitelisted<Hint text="Backlinks you checked and decided to keep." /></span><span className="tabular-nums text-slate-500">{fmt(whiteLinks)}</span></li>
            </ul>
          </div>
          <div className="mt-auto border-t border-slate-200 p-5"><p className="text-13.5 text-slate-600">Review the quality and topic relevance of the most toxic backlinks first. Whitelist, ask for removal or disavow in one click.</p><button type="button" onClick={() => go('audit', waiting ? 'toxic' : undefined)} className={`${cta} mt-3`}>{waiting ? `Review ${waiting} toxic ${waiting === 1 ? 'site' : 'sites'}` : 'Review backlinks'}</button></div>
        </div>

        {/* ---- 2. Backlink Removal Requests */}
        <div className={`${widget} flex flex-col`}>
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3"><span className="text-16 font-semibold text-slate-900">Backlink Removal Requests<Hint text="Progress of your requests to site owners to remove a link." /></span><span className="text-12 tabular-nums text-slate-500">{rm.length ? `${pct(rmCount('removed'), rm.length)} removed` : ''}</span></div>
          <div className="flex items-center gap-4 p-5">
            <div className="relative h-28 w-28 shrink-0"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={rm.length ? REMOVE_PIE(rmCount) : [{ v: 1, c: '#e2e8f0' }]} dataKey="v" innerRadius={36} outerRadius={52} paddingAngle={rm.length > 1 ? 2 : 0} stroke="none" isAnimationActive={false}>{(rm.length ? REMOVE_PIE(rmCount) : [{ c: '#e2e8f0' }]).map((e, i) => <Cell key={i} fill={e.c} />)}</Pie></PieChart></ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><div className="text-20 font-bold leading-none text-slate-900">{rm.length}</div><div className="text-11 text-slate-500">requests</div></div></div></div>
            <ul className="flex-1 space-y-2.5">
              {[['to_contact', 'To contact', '#7dd3fc', 'Sites you decided to ask.'], ['not_replied', 'Not replied', '#38bdf8', 'You asked and there is no answer yet.'], ['replied', 'Replied', '#0ea5e9', 'The site owner answered.'], ['removed', 'Removed', '#10b981', 'The link is gone.']].map(([k, l, c, hint]) => (
                <li key={k} className="flex items-center justify-between text-14 text-slate-800"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c }} />{l}<Hint text={hint} /></span>{rmCount(k) ? <button type="button" onClick={() => go('remove')} className={link} title="Open the Remove list">{rmCount(k)}</button> : <span className="tabular-nums text-slate-400">0</span>}</li>))}
            </ul>
          </div>
          <div className="mt-auto border-t border-slate-200 p-5"><p className="text-13.5 text-slate-600">Move toxic backlinks to the Remove list and ask the site owners to take them down. We prepare the message; you send it from your own mail app.</p><button type="button" onClick={() => go('remove')} className={`${ghost} mt-3`}>Go to Remove</button></div>
        </div>

        {/* ---- 3. Items to Disavow */}
        <div className={`${widget} flex flex-col`}>
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3"><span className="text-16 font-semibold text-slate-900">Items to Disavow<Hint text="Sites you asked Google to ignore." /></span><span className="text-12 tabular-nums text-slate-500">{disTotal ? `${pct(disDone, disTotal)} uploaded` : ''}</span></div>
          <div className="p-5">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Disavow progress"><div style={{ width: `${100 * disDone / Math.max(1, disTotal)}%`, backgroundColor: '#10b981' }} /><div style={{ width: `${100 * disWaiting / Math.max(1, disTotal)}%`, backgroundColor: '#a78bfa' }} /></div>
            <ul className="mt-4 space-y-3">
              <li className="flex items-center justify-between text-14 text-slate-800"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-violet-400" />Not uploaded yet<Hint text="On the list, but not yet confirmed as uploaded to Google." /></span>{disWaiting ? <button type="button" onClick={() => go('disavow')} className={link}>{disWaiting}</button> : <span className="tabular-nums text-slate-400">0</span>}</li>
              <li className="flex items-center justify-between text-14 text-slate-800"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Disavowed<Hint text="Uploaded to Google and confirmed here." /></span>{disDone ? <button type="button" onClick={() => go('disavow')} className={link}>{disDone}</button> : <span className="tabular-nums text-slate-400">0</span>}</li>
              <li className="flex items-center justify-between border-t border-slate-200 pt-3 text-14 text-slate-800"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-red-500" />Toxic, no decision yet<Hint text="Toxic sites that are not whitelisted, in Remove or in Disavow." /></span>{waiting ? <button type="button" onClick={() => go('audit', 'toxic')} className={link}>{waiting}</button> : <span className="tabular-nums text-slate-400">0</span>}</li>
            </ul>
          </div>
          <div className="mt-auto border-t border-slate-200 p-5"><p className="text-13.5 text-slate-600">Ask Google to ignore toxic backlinks that cannot be removed: add them, export one file and upload it to the <a href="https://search.google.com/search-console/disavow-links" target="_blank" rel="noreferrer" className="text-sky-600 hover:underline">Google Disavow tool</a>.</p><button type="button" onClick={() => go('disavow')} className={`${ghost} mt-3`}>Go to Disavow</button></div>
        </div>
      </div>

      <AuditDomains b={b} rep={rep} go={go} />

      <Breakdowns rep={rep} go={go} anchorType={anchorType} setAnchorType={setAnchorType} onlyErr={onlyErr} setOnlyErr={setOnlyErr} />
    </div>
  );
}

const REMOVE_PIE = (count) => [{ v: count('to_contact'), c: '#7dd3fc' }, { v: count('not_replied'), c: '#38bdf8' }, { v: count('replied'), c: '#0ea5e9' }, { v: count('removed'), c: '#10b981' }].filter(x => x.v);
