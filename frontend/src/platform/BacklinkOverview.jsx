import React, { useEffect, useMemo, useRef, useState } from 'react';
import Flag, { Country } from './CountryFlag';
import Tiles from './BacklinkTiles';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Download, Printer, ArrowDown, ArrowRight, ArrowUp, BarChart3, ChevronDown, ExternalLink, Globe, Link2, ShieldCheck, TrendingUp, Info, Loader2, Maximize2, Minus, Plus, Search, X } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, Legend, AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, RadarChart, PolarGrid, PolarAngleAxis, Radar, PieChart, Pie, Cell } from 'recharts';
import { Card, Badge, Button, ErrorNote, Modal, SkList } from './SeoUi';
import StatTip from './StatTip';
import Tip from './Tip';
import { api, useApi, fmt } from './seoApi';
import { downloadCsv, usePager, Pager, useSorted, SortTh } from './DataTable';
import Select from '../components/Select';

const kfmt = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : Number(n).toLocaleString('en-US'));
const MONTH = (m) => { const [y, mo] = m.split('-'); return new Date(Number(y), Number(mo) - 1, 1).toLocaleString('en', { month: 'short', year: 'numeric' }); };
const AXIS = { fontSize: 11, fill: '#64748b' };
const INDIGO = '#6366f1';
const TLD_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#a855f7', '#0ea5e9', '#94a3b8'];

const CC_OF = { India: 'IN', 'United Kingdom': 'GB', 'United States': 'US', Germany: 'DE', France: 'FR', Australia: 'AU', Canada: 'CA', 'United Arab Emirates': 'AE', Singapore: 'SG', Italy: 'IT', Spain: 'ES', Netherlands: 'NL', Brazil: 'BR', Russia: 'RU', Japan: 'JP', China: 'CN', Pakistan: 'PK', Bangladesh: 'BD', Indonesia: 'ID', Turkey: 'TR', Mexico: 'MX', 'South Africa': 'ZA', Nigeria: 'NG', Kenya: 'KE', Malaysia: 'MY', Philippines: 'PH', Poland: 'PL', Sweden: 'SE', Switzerland: 'CH' };
const flag = (name) => { const cc = CC_OF[name]; return cc ? <Flag code={cc} size={18} /> : '🌐'; };
const TINT = { indigo: ['bg-indigo-50', 'text-indigo-600'], violet: ['bg-violet-50', 'text-violet-600'], sky: ['bg-sky-50', 'text-sky-600'], emerald: ['bg-emerald-50', 'text-emerald-600'], amber: ['bg-amber-50', 'text-amber-600'] };

function Change({ v, unit = '%', none = 'No earlier reading to compare with yet' }) {
  if (v == null) return <span className="text-12 text-slate-400" title={none}>–</span>;
  if (v === 0) return <span className="text-12 font-semibold text-slate-500 tabular-nums" title="No change">0{unit === '%' ? '%' : ''}</span>;
  const up = v > 0;
  return <span className={`inline-flex items-center gap-0.5 text-12 font-semibold tabular-nums ${up ? 'text-emerald-600' : 'text-rose-600'}`}>{up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{up ? '+' : ''}{v}{unit === '%' ? '%' : unit ? ` ${unit}` : ''}</span>;
}

/** One figure of the row of cards: a tinted icon, the label, the value (a link when it has a page), its change, and a small line of how it grew. */
function KpiShell({ icon: Icon, tint = 'indigo', label, hint, to, children, tip }) {
  const [bg, fg] = TINT[tint];
  const [pos, setPos] = useState(null);
  const box = useRef(null);
  const show = () => {
    if (!tip || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - 298, r.left));
    setPos(r.top > 190 ? { left, bottom: window.innerHeight - r.top + 8 } : { left, top: r.bottom + 8 });
  };
  return (
    <div ref={box} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)} className="rounded-xl bg-white ring-1 ring-slate-200 shadow-sm px-4 py-3.5 min-w-0 relative" title={tip ? undefined : hint} data-tip={tip ? 'yes' : undefined}>
      <StatTip tip={tip} pos={pos} />
      <div className="flex items-start gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${bg} ${fg}`}><Icon size={19} /></span>
        <div className="min-w-0 flex-1">
          <div className="text-13 text-slate-600 truncate">{to ? <Link to={to} className="hover:text-indigo-700 hover:underline">{label}</Link> : label}</div>
          {children}
        </div>
      </div>
    </div>
  );
}

function Kpi({ icon, tint, label, value, change, unit, none, sub, tone = 'text-slate-900', hint, to, spark, sparkKey, color = INDIGO, tip }) {
  return (
    <KpiShell icon={icon} tint={tint} label={label} hint={hint} to={to} tip={tip}>
      <div className="flex items-baseline gap-2">{to ? <Link to={to} className={`text-24 font-bold tabular-nums leading-tight hover:underline ${tone}`}>{value}</Link> : <span className={`text-24 font-bold tabular-nums leading-tight ${tone}`}>{value}</span>}{change !== undefined && <Change v={change} unit={unit} none={none} />}</div>
      {sub && <div className="text-11.5 text-slate-500 truncate">{sub}</div>}
      {spark && spark.length > 1 && <div className="h-9 -mx-1 mt-1"><ResponsiveContainer width="100%" height="100%"><LineChart data={spark} margin={{ top: 4, bottom: 2, left: 2, right: 2 }}><Line type="monotone" dataKey={sparkKey} stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>}
    </KpiShell>
  );
}


/** One figure of the strip: its name with an (i), the value, and the card that opens over it when the pointer rests on it. */
function StripStat({ label, hint, to, tip, children }) {
  const [pos, setPos] = useState(null);
  const box = useRef(null);
  const show = () => {
    if (!tip || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - 298, r.left));
    setPos(r.top > 190 ? { left, bottom: window.innerHeight - r.top + 8 } : { left, top: r.bottom + 8 });
  };
  return (
    <div ref={box} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)} data-tip={tip ? 'yes' : undefined} className="relative min-w-0 px-5 py-4">
      <StatTip tip={tip} pos={pos} />
      <div className="flex items-center gap-1 whitespace-nowrap text-14 text-slate-800">{to ? <Link to={to} className="hover:text-indigo-700 hover:underline">{label}</Link> : label}<Tip text={hint}><span className="cursor-help text-12 text-slate-400" aria-label={`About ${label}`}>\ⓘ</span></Tip></div>
      {children}
    </div>
  );
}

function StripValue({ value, to, change, unit, none, muted }) {
  const cls = `text-2xl font-bold tabular-nums leading-tight ${muted ? 'text-slate-400' : 'text-indigo-600'}`;
  return <div className="mt-0.5 flex items-baseline gap-1.5">{to ? <Link to={to} className={`${cls} hover:underline`}>{value}</Link> : <span className={cls}>{value}</span>}{change !== undefined && <Change v={change} unit={unit} none={none} />}</div>;
}

/** Organic traffic: the Google clicks of the last 28 days, with the country split behind the figure (Search Console). */
function OrganicStat({ t, traffic, tip }) {
  const [open, setOpen] = useState(false);
  const o = traffic?.organic;
  const clicks = o?.clicks ?? t.organic_clicks_28d;
  const list = o?.countries || [];
  return (
    <StripStat label="Organic Traffic" to="/organic-rankings" tip={tip} hint="Clicks from Google Search to the website in the last 28 days (Search Console)">
      <div className="mt-0.5 flex items-baseline gap-1.5">
        <button type="button" disabled={!list.length} onClick={() => setOpen(v => !v)} aria-expanded={open} className={`flex items-baseline gap-1 text-2xl font-bold tabular-nums leading-tight ${clicks != null ? 'text-indigo-600' : 'text-slate-400'} ${list.length ? 'cursor-pointer hover:underline' : 'cursor-default'}`}>
          {clicks != null ? fmt(clicks) : 'n/a'}{list.length > 0 && <ChevronDown size={16} className="text-slate-500" />}</button>
        {clicks != null && <Change v={o?.change ?? null} none="Needs 28 earlier days of Search Console data" />}
      </div>
      <span className="text-11.5 text-slate-500">{clicks != null ? 'Google clicks, 28 days' : traffic ? <Link to="/backlink-audit" className="hover:underline">connect Search Console</Link> : 'reading Search Console\…'}</span>
      {open && list.length > 0 && <div className="absolute left-3 top-full z-20 mt-1 w-60 rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200">
        {list.map(c => <Link key={c.country} to={`/organic-rankings?country=${encodeURIComponent(c.country)}`} className="flex items-center justify-between px-3 py-1.5 text-13 hover:bg-slate-50"><span className="text-slate-800"><Country code={c.country} name={countryName(c.country)} /></span><span className="tabular-nums text-slate-600">{fmt(c.clicks)}</span></Link>)}</div>}
    </StripStat>
  );
}

const RISK_TEXT = { High: 'text-red-600', Medium: 'text-orange-500', Low: 'text-emerald-600' };
/** The Overall Toxicity Score from the Backlink Audit: High, Medium or Low, and what is behind it. */
function ToxicityStat({ report, loading }) {
  const [open, setOpen] = useState(false);
  const sm = report?.summary;
  return (
    <StripStat label="Overall Toxicity Score" to="/backlink-audit" hint="High when more than 10% of your backlinks come from toxic sites, Medium from 3% to 10%, Low below 3% (Backlink Audit)">
      {loading ? <div className="mt-0.5 text-28 font-bold leading-tight text-slate-300">\…</div>
        : !sm || !sm.risk ? <Link to="/backlink-audit" className="mt-1.5 inline-block text-14 font-semibold text-indigo-600 hover:underline">Set up Backlink Audit</Link>
          : (
            <>
              <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className={`mt-0.5 inline-flex items-center gap-1 text-2xl font-bold leading-tight cursor-pointer hover:underline ${RISK_TEXT[sm.risk]}`}>{sm.risk}<ChevronDown size={18} /></button>
              <span className="block text-11.5 text-slate-500">{sm.toxic_share}% of links from toxic sites</span>
              {open && (
                <div role="dialog" aria-label="Overall Toxicity Score" className="absolute left-3 top-full z-20 mt-1 w-64 rounded-lg bg-white p-3 text-13 shadow-lg ring-1 ring-slate-200">
                  <div className="mb-2 text-slate-600">{sm.toxic_links} of {sm.toxic_links + sm.potential_links + sm.clean_links + sm.unknown_links} backlinks come from toxic sites.</div>
                  {[['Toxic', sm.domains_toxic, 'bg-red-500'], ['Potentially toxic', sm.domains_potential, 'bg-orange-400'], ['Non-toxic', sm.domains_clean + sm.domains_unknown, 'bg-emerald-500']].map(([l, n, c]) => <Link key={l} to="/backlink-audit?tab=audit" className="flex items-center justify-between py-1 hover:text-indigo-700"><span className="inline-flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${c}`} />{l} domains</span><b className="tabular-nums">{n}</b></Link>)}
                  <Link to="/backlink-audit" className="mt-2 inline-flex rounded-lg bg-slate-900 px-3 py-1.5 text-12.5 font-medium text-white hover:bg-slate-700">Open Backlink Audit</Link>
                </div>)}
            </>)}
    </StripStat>
  );
}

/** The Authority Score through time: the readings we keep (one a day while the page is used), up to now. */
function AuthorityTrend({ points, score }) {
  if (!points.length) return <Empty>No reading of the Authority Score yet.</Empty>;
  const many = points.length > 1;
  return (
    <div>
      <div className="h-52"><ResponsiveContainer width="100%" height="100%"><LineChart data={points} margin={{ left: 0, right: 12, top: 12, bottom: 0 }}>
        <CartesianGrid stroke="#eef2f7" vertical={false} /><XAxis dataKey="date" tick={AXIS} minTickGap={36} tickFormatter={(x) => new Date(`${x}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} />
        <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={AXIS} width={34} /><Tooltip labelFormatter={(x) => new Date(`${x}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} />
        <Line type="monotone" dataKey="score" name="Authority Score" stroke="#6366f1" strokeWidth={2.5} dot={{ r: many ? 3 : 5, fill: '#6366f1' }} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>
      <p className="text-11.5 text-slate-500">{many ? `${points.length} readings, from ${new Date(`${points[0].date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.` : `One reading so far (${score ?? '\—'}). A reading is kept each day this page is used, so the line builds up over time.`}</p>
    </div>
  );
}

const RANGE_OPTIONS = [['all', 'All time'], ['year', 'Last 1 year']];
/** The time filter of one card or figure: all the history, or only the last year. */
function RangeSelect({ value, onChange, loading }) {
  return (
    <span className="inline-flex items-center gap-1.5" role="group" aria-label="Time range of the whole page">
      <span className="text-12.5 text-slate-500">Show</span>
      <span className="inline-flex rounded-lg bg-slate-100 p-0.5">{RANGE_OPTIONS.map(([k, l]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`rounded-md px-3 py-1 text-12.5 cursor-pointer ${value === k ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{l}</button>)}</span>
      {loading && <Loader2 size={13} className="animate-spin text-slate-400" aria-label="Loading" />}
    </span>
  );
}

/**
 * Gives one card (or figure) its own time range. The card is drawn by `children` with the data of that range: `d` and its parts (`t` totals, `f` follow, `p` profile) for
 * the links first found in the range, `series` and `recent` (the month by month history, cut to the last 12 months for "Last 1 year"), and `rs`, the selector to put in its header.
 * The year's data is read only when some card asks for it, and every card that asks shares that one read.
 */
function Ranged({ rng, children }) {
  const year = rng.value === 'year';
  const d = (year && rng.year.data) || rng.all.data;
  const hist = rng.all.data.series || [];
  const cut = year ? hist.slice(-12) : hist;
  const series = cut.map(x => ({ ...x, label: MONTH(x.month) }));
  const recent = hist.slice(-12).map(x => ({ ...x, label: MONTH(x.month) }));
  return children({ d, t: d.totals, f: d.follow, p: d.profile, series, recent, year, rs: null });
}

const countryName = (cc) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) || cc; } catch { return cc; } };

/** Organic traffic: the Google clicks of the last 28 days, with the country split behind a dropdown (Search Console). */
function OrganicKpi({ t, traffic, tip }) {
  const [open, setOpen] = useState(false);
  const o = traffic?.organic;
  const clicks = o?.clicks ?? t.organic_clicks_28d;
  const list = o?.countries || [];
  return (
    <KpiShell icon={TrendingUp} tint="emerald" label="Organic traffic" to="/organic-rankings" hint="Clicks from Google Search to the website in the last 28 days (Search Console)" tip={tip}>
      <button type="button" disabled={!list.length} onClick={() => setOpen(v => !v)} aria-expanded={open} className={`flex items-baseline gap-1 text-24 font-bold tabular-nums leading-tight ${clicks != null ? 'text-slate-900' : 'text-slate-400'} ${list.length ? 'cursor-pointer' : 'cursor-default'}`}>
        {clicks != null ? fmt(clicks) : 'n/a'}{list.length > 0 && <ChevronDown size={16} className="text-slate-500" />}{clicks != null && <span className="ml-1"><Change v={o?.change ?? null} none="Needs 28 earlier days of Search Console data" /></span>}</button>
      <div className="text-11.5 text-slate-500 truncate">{clicks != null ? 'Google clicks, 28 days' : 'connect Search Console'}</div>
      {open && list.length > 0 && <div className="absolute z-20 left-3 top-full mt-1 w-60 rounded-lg bg-white shadow-lg ring-1 ring-slate-200 py-1">
        {list.map(c => <div key={c.country} className="flex items-center justify-between px-3 py-1.5 text-13"><span className="text-slate-800"><Country code={c.country} name={countryName(c.country)} /></span><span className="tabular-nums text-slate-600">{fmt(c.clicks)}</span></div>)}</div>}
    </KpiShell>
  );
}

function ScoreRing({ score }) {
  const r = 26, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, score ?? 0));
  return (
    <svg viewBox="0 0 64 64" className="h-8 w-8 shrink-0" role="img" aria-label={`Authority score ${score ?? 'unknown'} of 100`}>
      <circle cx="32" cy="32" r={r} fill="none" stroke="#e2e8f0" strokeWidth="7" />
      <circle cx="32" cy="32" r={r} fill="none" stroke="#4f46e5" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 32 32)" />
    </svg>
  );
}

function Toggle({ value, onChange, options }) {
  return <div className="inline-flex gap-3 text-12.5" role="tablist">{options.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)} className={`pb-0.5 cursor-pointer border-b-2 ${value === k ? 'border-indigo-500 text-slate-900 font-semibold' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{l}</button>)}</div>;
}

function Empty({ children }) { return <p className="py-8 text-center text-13 text-slate-500">{children}</p>; }

/** The crawler's linking sites around the website: each dot is a referring domain, bigger the more links it gives, red when it looks risky. */
const CAT_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#a855f7', '#0ea5e9', '#ec4899', '#14b8a6', '#94a3b8'];
/** The crawler's linking sites around the website: each dot is a referring domain, bigger the more links it gives. Colour by kind of site, by risk or by authority; zoom; click a dot for its detail. */
function Network({ nodes, domain, tall, colorBy = 'risk', zoom = 1, onPick, picked, cats = [] }) {
  const R = 118, cx = 150, cy = 140;
  const max = Math.max(1, ...nodes.map(n => n.links));
  const pts = nodes.map((n, i) => { const a = (i / Math.max(1, nodes.length)) * Math.PI * 2 - Math.PI / 2; const r = R * (0.55 + 0.45 * ((i * 7) % 10) / 10); return { ...n, x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), s: 3 + (n.links / max) * 9 }; });
  const fill = (p) => (colorBy === 'category' ? CAT_COLORS[Math.max(0, cats.indexOf(p.category)) % CAT_COLORS.length] : colorBy === 'authority' ? (p.da == null ? '#cbd5e1' : p.da >= 50 ? '#059669' : p.da >= 25 ? '#d97706' : '#ef4444') : p.verdict === 'risky' ? '#ef4444' : p.verdict === 'useful' ? '#10b981' : '#818cf8');
  return (
    <svg viewBox="0 0 300 280" className={`w-full ${tall ? 'h-[520px]' : 'h-64'}`} role="img" aria-label="Sites that link to the website">
      <g style={{ transform: `scale(${zoom})`, transformOrigin: '150px 140px', transition: 'transform .2s' }}>
        {pts.map(p => <line key={`l${p.domain}`} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke={picked === p.domain ? '#4f46e5' : '#cbd5e1'} strokeWidth={picked === p.domain ? 1.4 : 0.8} />)}
        {pts.map(p => <circle key={p.domain} cx={p.x} cy={p.y} r={p.s} fill={fill(p)} fillOpacity={picked && picked !== p.domain ? 0.45 : 0.9} stroke={picked === p.domain ? '#312e81' : 'none'} strokeWidth="1.5" style={{ cursor: onPick ? 'pointer' : 'default' }} onClick={() => onPick && onPick(p.domain === picked ? null : p.domain)}><title>{`${p.domain}: ${p.links} link${p.links === 1 ? '' : 's'}${p.verdict ? `, ${p.verdict}` : ''}`}</title></circle>)}
        <circle cx={cx} cy={cy} r="16" fill="#4f46e5" /><text x={cx} y={cy + 30} textAnchor="middle" style={{ fontSize: 10, fontWeight: 600, fill: '#3730a3' }}>{domain}</text>
      </g>
    </svg>
  );
}

/** Where an anchor leads: the Backlinks list showing exactly those links (an anchor with no text is found by its kind). */
const anchorHref = (x, tab = 'all') => `/backlinks/links?${x.text ? `anchor=${encodeURIComponent(x.text)}` : 'anchor_type=empty'}&tab=${tab}`;
const kindHref = (k) => `/backlinks/links?anchor_type=${encodeURIComponent(k)}&tab=all`;

function Cloud({ items }) {
  if (!items.length) return <Empty>No anchor text found.</Empty>;
  const max = Math.max(...items.map(i => i.count)), min = Math.min(...items.map(i => i.count));
  const palette = ['#4f46e5', '#7c3aed', '#0ea5e9', '#0f766e', '#b45309', '#64748b'];
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-2 py-3 leading-tight">
      {items.slice(0, 30).map((i, n) => <Link key={i.text} to={anchorHref(i)} title={`${i.count} link${i.count === 1 ? '' : 's'}: click to see them`} className="font-semibold hover:underline" style={{ fontSize: `${11 + (max === min ? 6 : ((i.count - min) / (max - min)) * 20)}px`, color: palette[n % palette.length], opacity: 0.55 + 0.45 * (max === min ? 1 : (i.count - min) / (max - min)) }}>{i.text.length > 34 ? `${i.text.slice(0, 32)}…` : i.text}</Link>)}
    </div>
  );
}

function Bars({ rows, labelKey, valueKey, shareKey, tone = INDIGO, hrefOf }) {
  const max = Math.max(1, ...rows.map(r => r[valueKey]));
  return (
    <ul className="space-y-3">{rows.map(r => {
      const inner = (
        <>
          <div className="flex items-baseline justify-between text-13"><span className="text-slate-800 group-hover:text-indigo-700 group-hover:underline">{r[labelKey]}</span><span className="tabular-nums"><span className="text-slate-500 mr-3">{shareKey ? (r[shareKey] < 1 ? '<1%' : `${r[shareKey]}%`) : ''}</span><span className="text-indigo-700 font-medium">{fmt(r[valueKey])}</span></span></div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(r[valueKey] ? 2 : 0, (r[valueKey] / max) * 100)}%`, backgroundColor: tone }} /></div>
        </>);
      return <li key={r[labelKey]}>{hrefOf ? <Link to={hrefOf(r)} title={`See the ${fmt(r[valueKey])} ${r[labelKey]} sites`} className="group -mx-1.5 block rounded-md px-1.5 py-1 hover:bg-slate-50">{inner}</Link> : inner}</li>;
    })}</ul>
  );
}

/** The page's figures and top lists as one CSV file. */
function exportSummary(d, range) {
  const t = d.totals, a = d.authority;
  const rows = [['Website', d.domain], ['Period', range], ['Referring domains', t.referring_domains], ['Backlinks', t.backlinks], ['Lost backlinks', t.lost_backlinks], ['New domains (30 days)', t.new_domains_30d], ['Authority score', a.score ?? ''], ['Toxicity', t.toxicity ?? ''], ['', ''],
  ['Top anchor texts', 'Backlinks', 'Referring domains'], ...d.anchors.slice(0, 25).map(x => [x.text, x.count, x.domains]), ['', ''],
  ['Top referring domains', 'Authority', 'Backlinks'], ...[...d.network].sort((x, y) => (y.da ?? -1) - (x.da ?? -1)).slice(0, 25).map(x => [x.domain, x.da ?? '', x.links])];
  downloadCsv(`backlink-overview-${d.domain}`, ['Figure', 'Value', 'Value 2'], rows.map(r => [r[0], r[1] ?? '', r[2] ?? '']));
}
const PERIODS = [['7d', 'Last 7 days', 7], ['30d', 'Last 30 days', 30], ['3m', 'Last 3 months', 90], ['6m', 'Last 6 months', 180], ['1y', 'Last 12 months', 365], ['2y', 'Last 2 years', 730], ['all', 'All time', 0]]; // the third figure is days
const COUNTRY_TLD_OF = { 'India': '.in', 'United Kingdom': '.uk', 'United States': '.us', 'Germany': '.de', 'France': '.fr', 'Australia': '.au', 'Canada': '.ca', 'United Arab Emirates': '.ae', 'Singapore': '.sg', 'Italy': '.it', 'Spain': '.es', 'Netherlands': '.nl', 'Brazil': '.br', 'Russia': '.ru', 'Japan': '.jp', 'China': '.cn', 'Pakistan': '.pk', 'Bangladesh': '.bd', 'Indonesia': '.id', 'Turkey': '.tr', 'Mexico': '.mx', 'South Africa': '.za', 'Nigeria': '.ng', 'Kenya': '.ke', 'Malaysia': '.my', 'Philippines': '.ph', 'Poland': '.pl', 'Sweden': '.se', 'Switzerland': '.ch' }; // an unknown country is searched by its name
const TLD_COUNTRY = Object.fromEntries(Object.entries(COUNTRY_TLD_OF).map(([n, t]) => [t.slice(1), n])); // .in -> India; a general ending (.com) has no country
const PALETTE = ['#6366f1', '#2dd4bf', '#f59e0b', '#ec4899', '#0ea5e9'];

/** The row above the overview: your website, and up to four competitors to put beside it. */
function CompareBar({ b, you, chosen, onCompare, onCancel }) {
  const tracked = useApi(`/businesses/${b.id}/backlink-intel/targets`);
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState(() => [...chosen, '', '', '', ''].slice(0, 4));
  const list = (tracked.data || []).filter(x => x.is_competitor).map(x => x.domain);
  const go = () => { const c = vals.map(v => v.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean); if (c.length) { setOpen(false); onCompare([...new Set(c)].slice(0, 4)); } };
  const window_ = (
    <Modal open={open} title="Compare with competitors" onClose={() => setOpen(false)} width="max-w-xl"
      footer={<><Button onClick={() => { setOpen(false); setVals(['', '', '', '']); if (chosen.length) onCancel(); }}>{chosen.length ? 'Stop comparing' : 'Cancel'}</Button><Button variant="primary" onClick={go} disabled={!vals.some(v => v.trim())}>Compare</Button></>}>
      <div className="space-y-3">
        <span className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-50 pl-2 pr-3 text-13 ring-1 ring-inset ring-slate-300"><span className="rounded bg-indigo-100 px-1.5 text-11 font-semibold text-indigo-700">You</span>{you}</span>
        {vals.map((v, i) => (
          <label key={i} className="relative block"><span className="absolute left-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full" style={{ backgroundColor: v.trim() ? PALETTE[i + 1] : '#cbd5e1' }} />
            <input value={v} onChange={e => setVals(x => x.map((y, k) => (k === i ? e.target.value : y)))} onKeyDown={e => e.key === 'Enter' && go()} list="bl-competitors" placeholder="Add competitor, for example rival.com" aria-label={`Competitor ${i + 1}`} className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-13 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" /></label>))}
        <datalist id="bl-competitors">{list.map(d => <option key={d} value={d} />)}</datalist>
        <p className="text-11.5 text-slate-500">Authority and referring domains come from Moz, visits from Similarweb. The links themselves (backlinks, hosting, kinds, categories) are shown for the websites our crawler tracks; the others say "not read yet".</p>
      </div>
    </Modal>
  );
  if (chosen.length) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-4 py-2.5 ring-1 ring-slate-200">
        <span className="text-13 font-semibold text-slate-900">Comparing</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1 text-13 ring-1 ring-slate-200"><span className="rounded bg-indigo-100 px-1.5 text-11 font-semibold text-indigo-700">You</span>{you}</span>
        {chosen.map((c, i) => <span key={c} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1 text-13 ring-1 ring-slate-200"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: PALETTE[i + 1] }} />{c}</span>)}
        <span className="ml-auto flex gap-2"><Button size="sm" onClick={() => setOpen(true)}>Edit competitors</Button><Button size="sm" onClick={() => { setVals(['', '', '', '']); onCancel(); }}>Stop comparing</Button></span>
        {window_}
      </div>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-indigo-300 bg-white px-3 text-13 font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer" title="Compare your links with up to 4 competitors"><Plus size={14} />Compare competitors</button>
      {window_}
    </>
  );
}

/** Your website beside the competitors chosen: one row of figures each, then the same breakdowns side by side. */
function CompareView({ b, domains }) {
  const [res, setRes] = useState({ state: 'loading' });
  const key = domains.join(',');
  React.useEffect(() => {
    let live = true;
    setRes({ state: 'loading' });
    api(`/businesses/${b.id}/backlink-hub/compare`, { method: 'POST', body: { domains }, timeout: 180000 }).then(x => { if (live) setRes({ state: 'ready', ...x }); }).catch(e => { if (live) setRes({ state: 'error', message: e.message }); });
    return () => { live = false; };
  }, [key, b.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [hidden, setHidden] = useState({});
  if (res.state === 'loading') return <Card><p className="py-12 text-center text-13 text-slate-500 inline-flex items-center justify-center gap-2 w-full"><Loader2 size={16} className="animate-spin" />Reading Moz, Similarweb and your crawler's links for {1 + domains.length} websites… about 30 seconds.</p></Card>;
  if (res.state === 'error') return <Card><ErrorNote>{res.message}</ErrorNote></Card>;
  const ps = res.profiles;
  const colour = (i) => PALETTE[i % PALETTE.length];
  const cell = (p, v, fmtFn = kfmt) => (v == null ? <span className="text-slate-300">n/a</span> : fmtFn(v));
  const months = [...new Set(ps.flatMap(p => (p.crawler?.series || []).map(x => x.month)))].sort();
  const lineData = months.map(m => ({ month: m, label: MONTH(m), ...Object.fromEntries(ps.map(p => { const pts = p.crawler?.series || []; const last = pts.filter(x => x.month <= m).slice(-1)[0]; return [p.domain, last ? last.domains : null]; })) }));
  const cats = [...new Set(ps.flatMap(p => Object.keys(p.crawler?.categories || {})))];
  const catRows = cats.map(c => ({ c, v: ps.map(p => p.crawler?.categories?.[c] ?? 0) })).sort((x, y) => y.v.reduce((a, n) => a + n, 0) - x.v.reduce((a, n) => a + n, 0)).slice(0, 8);
  const ranges = ['81 - 100', '61 - 80', '41 - 60', '21 - 40', '0 - 20'];
  const Stack = ({ p, parts }) => {
    const tot = parts.reduce((a, [, v]) => a + (v || 0), 0);
    if (!p.crawler) return <div className="h-7 rounded bg-slate-100 text-11.5 text-slate-400 flex items-center px-3">not read yet</div>;
    return <div className="flex h-7 rounded overflow-hidden bg-slate-100" title={parts.map(([l, v]) => `${l}: ${fmt(v || 0)}`).join(' · ')}>{parts.map(([l, v, c]) => (v ? <div key={l} style={{ width: `${(v * 100) / Math.max(1, tot)}%`, backgroundColor: c }} /> : null))}</div>;
  };
  return (
    <div className="space-y-4">
      <Card pad={false}>
        <div className="overflow-x-auto"><table className="w-full text-13 min-w-[760px]">
          <thead className="text-12 text-slate-500 border-b border-slate-200"><tr><th className="px-5 py-2.5 text-left font-medium">Domain/URL</th>{['Authority Score', 'Referring Domains', 'Backlinks', 'Referring IPs', 'Monthly Visits', 'Organic Traffic'].map(h => <th key={h} className="px-4 py-2.5 text-right font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{ps.map((p, i) => (
            <tr key={p.domain} className="hover:bg-slate-50"><td className="px-5 py-2.5"><span className="inline-flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: colour(i) }} />{p.you ? <span className="font-semibold">{p.domain}</span> : <a href={`https://${p.domain}`} target="_blank" rel="noreferrer" className="hover:underline">{p.domain}</a>}{p.you && <span className="rounded bg-indigo-100 text-indigo-700 px-1.5 text-11 font-semibold">You</span>}</span></td>
              <td className="px-4 py-2.5  tabular-nums font-semibold" title="Our Authority Score from Moz figures">{cell(p, p.authority.score, String)}</td>
              <td className="px-4 py-2.5  tabular-nums text-indigo-700" title={`Moz: sites linking to the whole website${p.crawler ? `. Our crawler holds ${p.crawler.domains} of them.` : ''}`}>{cell(p, p.authority.rd)}</td>
              <td className="px-4 py-2.5  tabular-nums text-indigo-700" title="Live links our crawler holds">{p.crawler ? kfmt(p.crawler.links) : <span className="text-slate-300" title="This website's links are not read by our crawler yet">not read</span>}</td>
              <td className="px-4 py-2.5  tabular-nums text-indigo-700" title="Addresses the linking sites are hosted on (our crawler's links)">{p.crawler ? kfmt(p.crawler.ips) : <span className="text-slate-300">not read</span>}</td>
              <td className="px-4 py-2.5  tabular-nums text-indigo-700" title={p.visits?.month ? `Estimated, ${p.visits.month} (Similarweb)` : 'No estimate'}>{cell(p, p.visits?.visits)}</td>
              <td className="px-4 py-2.5  tabular-nums" title={p.you ? 'Clicks from Google, last 28 days (Search Console)' : 'Needs a traffic database'}>{p.you && p.organic_clicks != null ? <span className="text-indigo-700">{fmt(p.organic_clicks)}</span> : <span className="text-slate-300">n/a</span>}</td></tr>))}</tbody></table></div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Card title="Authority Score" subtitle="Today. Earlier scores are not kept, so there is no trend to draw.">
          <ul className="space-y-3">{ps.map((p, i) => <li key={p.domain} className="grid grid-cols-[150px_1fr_36px] items-center gap-3 text-13"><span className="truncate" title={p.domain}>{p.domain}</span><div className="h-3 rounded bg-slate-100 overflow-hidden"><div className="h-full rounded" style={{ width: `${p.authority.score ?? 0}%`, backgroundColor: colour(i) }} /></div><span className=" tabular-nums font-semibold">{p.authority.score ?? '—'}</span></li>)}</ul>
        </Card>
        <Card title="Referring domains" subtitle="Counted from the month our crawler first saw each linking site (websites the crawler tracks)">
          {lineData.length < 2 ? <Empty>Our crawler first saw these links in {months[0] ? MONTH(months[0]) : 'one month'}, so there is no history to draw yet.</Empty> : (
            <div className="h-56"><ResponsiveContainer width="100%" height="100%"><LineChart data={lineData} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}><CartesianGrid stroke="#eef2f7" vertical={false} /><XAxis dataKey="label" tick={AXIS} /><YAxis tick={AXIS} width={38} allowDecimals={false} /><Tooltip />{ps.map((p, i) => !hidden[p.domain] && p.crawler && <Line key={p.domain} type="monotone" dataKey={p.domain} stroke={colour(i)} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />)}</LineChart></ResponsiveContainer></div>)}
          <div className="mt-2 flex flex-wrap gap-4 text-12.5">{ps.map((p, i) => <label key={p.domain} className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={!hidden[p.domain]} onChange={() => setHidden(h => ({ ...h, [p.domain]: !h[p.domain] }))} style={{ accentColor: colour(i) }} />{p.domain}</label>)}</div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Card title="Backlink types" subtitle="What the links are made of, read from the anchor">
          <div className="flex flex-wrap gap-4 text-12 text-slate-600 mb-3">{[['Text', '#4f46e5'], ['Web address', '#818cf8'], ['No text (image or icon)', '#c7d2fe']].map(([l, c]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c }} />{l}</span>)}</div>
          <ul className="space-y-3">{ps.map(p => <li key={p.domain} className="grid grid-cols-[130px_1fr] items-center gap-3 text-13"><span className="truncate" title={p.domain}>{p.domain}</span><Stack p={p} parts={[['Text', p.crawler?.kinds?.Text, '#4f46e5'], ['Web address', p.crawler?.kinds?.['Web address'], '#818cf8'], ['No text (image or icon)', p.crawler?.kinds?.['No text (image or icon)'], '#c7d2fe']]} /></li>)}</ul>
        </Card>
        <Card title="Link attributes" subtitle="Follow links pass value; nofollow, sponsored and UGC do not">
          <div className="flex flex-wrap gap-4 text-12 text-slate-600 mb-3">{[['Follow', '#a5b4fc'], ['Nofollow + sponsored + UGC', '#d8b4fe']].map(([l, c]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c }} />{l}</span>)}</div>
          <ul className="space-y-3">{ps.map(p => <li key={p.domain} className="grid grid-cols-[130px_1fr] items-center gap-3 text-13"><span className="truncate" title={p.domain}>{p.domain}</span><Stack p={p} parts={[['Follow', p.crawler?.follow?.follow, '#a5b4fc'], ['Nofollow', p.crawler?.follow?.nofollow, '#d8b4fe']]} /></li>)}</ul>
        </Card>
      </div>

      <Card pad={false} title="Top categories of referring domains" subtitle="How many linking sites of each kind (websites the crawler tracks)">
        <div className="overflow-x-auto"><table className="w-full text-13"><thead className="text-12 text-slate-500 border-b border-slate-200"><tr><th className="px-5 py-2 text-left font-medium">Categories</th>{ps.map((p, i) => <th key={p.domain} className="px-4 py-2 text-right font-medium"><span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: colour(i) }} />{p.domain}</span></th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{catRows.length ? catRows.map(r => <tr key={r.c} className="hover:bg-slate-50"><td className="px-5 py-2.5">{r.c}</td>{r.v.map((n, i) => <td key={i} className={`px-4 py-2.5  tabular-nums ${n ? 'text-indigo-700' : 'text-slate-400'}`} style={n ? { backgroundColor: `${colour(i)}1a` } : undefined}>{ps[i].crawler ? n : '—'}</td>)}</tr>) : <tr><td colSpan={ps.length + 1}><Empty>No linking sites read yet.</Empty></td></tr>}</tbody></table></div>
      </Card>

      <Card pad={false} title="Referring domains by Authority" subtitle="Domain Authority (Moz) of the linking sites we have a figure for">
        <div className="overflow-x-auto"><table className="w-full text-13"><thead className="text-12 text-slate-500 border-b border-slate-200"><tr><th className="px-5 py-2 text-left font-medium">Range</th>{ps.map((p, i) => <th key={p.domain} className="px-4 py-2 text-right font-medium"><span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: colour(i) }} />{p.domain}</span></th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{ranges.map(rg => <tr key={rg} className="hover:bg-slate-50"><td className="px-5 py-2.5">{rg}</td>{ps.map((p, i) => { const n = p.crawler?.by_authority?.find(x => x.range === rg)?.domains; return <td key={p.domain} className={`px-4 py-2.5  tabular-nums ${n ? 'text-indigo-700' : 'text-slate-400'}`} style={n ? { backgroundColor: `${colour(i)}1a` } : undefined}>{p.crawler ? n ?? 0 : '—'}</td>; })}</tr>)}</tbody></table></div>
      </Card>

      <Card pad={false} title="Top link building opportunities" subtitle="Websites that link to a competitor and not to you">
        {res.opportunities.length === 0 ? <Empty>No website links to a tracked competitor without linking to you. Competitors the crawler does not track yet have no links to compare: add them under Tracked sites.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-13"><thead className="text-12 text-slate-500 border-b border-slate-200"><tr><th className="px-5 py-2 text-left font-medium">Referring domain</th><th className="px-3 py-2  font-medium">AS</th>{ps.map((p, i) => <th key={p.domain} className="px-4 py-2 text-right font-medium"><span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: colour(i) }} />{p.domain}</span></th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{res.opportunities.map(o => <tr key={o.domain} className="hover:bg-slate-50"><td className="px-5 py-2.5"><a href={`https://${o.domain}`} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline inline-flex items-center gap-1">{o.domain}<ExternalLink size={11} className="text-slate-400" /></a></td><td className="px-3 py-2.5  tabular-nums">{o.authority ?? '—'}</td>{ps.map((p, i) => <td key={p.domain} className={`px-4 py-2.5  tabular-nums ${o.counts[p.domain] ? 'text-indigo-700' : 'text-slate-400'}`} style={o.counts[p.domain] ? { backgroundColor: `${colour(i)}1a` } : undefined}>{o.counts[p.domain] || 0}</td>)}</tr>)}</tbody></table></div>)}
        <div className="px-5 py-3 border-t border-slate-100"><Link to="/backlinks/gap" className="inline-flex rounded-lg bg-slate-900 text-white px-3 py-1.5 text-12.5 font-medium hover:bg-slate-700">Go to Backlink Gap</Link></div>
      </Card>
    </div>
  );
}

export default function BacklinkOverview({ b }) {
  const [params, setParams] = useSearchParams();
  const compare = (params.get('compare') || '').split(',').map(x => x.trim()).filter(Boolean);
  const r = useApi(`/businesses/${b.id}/backlink-hub/overview?months=0`); // all the time; each card can ask for the last year only
  const [range, setRange] = useState('all'); // one time filter for the whole page: all the history, or the last year
  const [askedYear, setAskedYear] = useState(false);
  const yearReq = useApi(askedYear ? `/businesses/${b.id}/backlink-hub/overview?months=365` : null);
  useEffect(() => { if (range === 'year') setAskedYear(true); }, [range]);
  const rng = { all: r, year: yearReq, value: range };
  const traffic = useApi(`/businesses/${b.id}/backlink-hub/traffic`); // visits and clicks by country come from outside sources, so they fill in after the page is up
  const ga = useApi(`/businesses/${b.id}/backlink-hub/traffic/ga4`); // the visits that came from other websites, read from Google Analytics
  const outb = useApi(`/businesses/${b.id}/backlink-hub/outbound`);
  const audit = useApi(`/businesses/${b.id}/backlink-hub/audit/report`); // the Overall Toxicity Score: read apart, it fills in when ready
  const hist = useApi(`/businesses/${b.id}/backlink-hub/authority-history`);
  const nav = useNavigate();
  const [show, setShow] = useState({ new: true, lost: true });
  const d = r.data;
  if (r.error) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!d) return <SkList rows={6} />;
  if (d.state === 'no_target') return <Card><p className="py-8 text-center text-13 text-slate-500">Add the project's website first, so there is a site to read the links of.</p></Card>;
  const t = d.totals, a = d.authority, f = d.follow, p = d.profile;
  // hover cards: this month against last month (from the history of links by the month they were first found), and the earlier readings we keep
  const ymOf = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  const nowD = new Date(), prevD = new Date(nowD.getFullYear(), nowD.getMonth() - 1, 1);
  const monthName = (dt) => dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const asOf = (key, ym) => (d.series || []).reduce((v, x) => (x.month <= ym ? x[key] : v), 0);
  const diffOf = (cur, prev) => ({ abs: cur - prev, pct: prev ? Math.round((Math.abs(cur - prev) * 100) / prev) : null });
  const monthTip = (key, desc) => { if (!(d.series || []).length) return undefined; const c = asOf(key, ymOf(nowD)), pv = asOf(key, ymOf(prevD)); return { desc, rows: [[`Current (${monthName(nowD)})`, fmt(c)], [`Previous (${monthName(prevD)})`, fmt(pv)]], diff: diffOf(c, pv) }; };
  const o = traffic.data?.organic;
  const tips = {
    domains: monthTip('domains', 'Different websites that link to you, counted from the month each was first found.'),
    backlinks: monthTip('backlinks', 'Live links to your website that our crawler has found, counted from the month each was first found.'),
    visits: traffic.data?.visits?.visits ? { desc: 'Estimated visits to your website in a month (Similarweb).', rows: [['Current', fmt(traffic.data.visits.visits)]], ...(traffic.data.visits.change != null ? { note: `${traffic.data.visits.change > 0 ? '+' : ''}${traffic.data.visits.change}% against the month before.` } : {}) } : undefined,
    organic: o?.clicks != null && o.previous != null ? { desc: 'Clicks from Google Search in the last 28 days (Search Console).', rows: [['Current (28 days)', fmt(o.clicks)], ['Previous (28 days)', fmt(o.previous)]], diff: diffOf(o.clicks, o.previous) } : undefined,
    outbound: outb.data?.state === 'ok' && outb.data.previous != null ? { desc: 'Websites your own pages link to.', rows: [['Now', fmt(outb.data.count ?? outb.data.domains.length)], ['A month ago', fmt(outb.data.previous)]], diff: diffOf(outb.data.count ?? outb.data.domains.length, outb.data.previous) } : undefined
  };
  const radar = [{ axis: 'Link power', v: a.radar.link_power }, { axis: 'Organic traffic', v: a.radar.organic_traffic }, { axis: 'Natural profile', v: a.radar.natural_profile }];
  const tox = audit.data?.summary?.risk ? ({ High: 70, Medium: 40, Low: 10 })[audit.data.summary.risk] : t.toxicity; // the network badge follows the audit's verdict when it is there
  const trend = (() => { const pts = (hist.data?.points || []).map(x => ({ date: x.date, score: x.score })); const today = new Date().toISOString().slice(0, 10); if (a.score != null && !pts.some(x => x.date === today)) pts.push({ date: today, score: a.score }); return pts; })();
  const oneYearAgo = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const bar = <CompareBar key={compare.join(',')} b={b} you={d.domain} chosen={compare} onCompare={c => setParams({ compare: c.join(',') })} onCancel={() => setParams({})} />;
  if (compare.length) return <div className="space-y-4">{bar}<CompareView b={b} domains={compare} /></div>;
  return (
    <div className="space-y-4">
      {/* one slim toolbar under the tabs: the time filter on the left, the actions on the right */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <RangeSelect value={range} onChange={setRange} loading={range === 'year' && !yearReq.data && !yearReq.error} />
        <div className="flex flex-wrap items-center gap-2">
          {bar}
          <Button size="sm" icon={Download} onClick={() => exportSummary((range === 'year' && yearReq.data) || d, range === 'year' ? 'Last 1 year' : 'All time')} title="Download the figures and top lists of this page as a CSV file">Export to CSV</Button>
          <Button size="sm" icon={Printer} onClick={() => window.print()} title="Print this page or save it as a PDF">Export to PDF</Button>
        </div>
      </div>

      {/* the figures: one card, six figures */}
      <div className="rounded-xl bg-white ring-1 ring-slate-200 shadow-sm grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 divide-x divide-y xl:divide-y-0 divide-slate-200 [&>*]:border-slate-200">
        <Ranged rng={rng}>{({ d, t, rs }) => (
          <StripStat label="Referring Domains" to="/backlinks/domains" tip={tips.domains} hint="Different websites that link to you, among the links our crawler has found">
            <StripValue to="/backlinks/domains" value={kfmt(t.referring_domains)} change={t.domains_change ?? (t.referring_domains || null)} unit={t.domains_change == null ? '' : undefined} none="No links were found in this period" />
            <Link to="/backlinks/domains?status=new" className="text-11.5 text-slate-500 hover:underline">{t.new_domains_30d} new in 30 days</Link>
            </StripStat>
        )}</Ranged>
        <Ranged rng={rng}>{({ d, t, rs }) => (
          <StripStat label="Backlinks" to="/backlinks/links" tip={tips.backlinks} hint="Live links to your website that our crawler has found">
            <StripValue to="/backlinks/links" value={kfmt(t.backlinks)} change={t.links_change ?? (t.backlinks || null)} unit={t.links_change == null ? '' : undefined} none="No links were found in this period" />
            <Link to="/backlinks/links?status=lost" className="text-11.5 text-slate-500 hover:underline">{t.lost_backlinks} lost</Link>
            </StripStat>
        )}</Ranged>
        {ga.data?.state === 'ok' ? (
          <StripStat label="Visits from backlinks" to="/traffic" tip={{ desc: 'Visits to your website that came from other websites (source / medium “referral” in Google Analytics, without search engines) in the last 28 days.', rows: [['From other websites', fmt(ga.data.sessions)], ['Before (28 days)', fmt(ga.data.previous)], ['All visits', fmt(ga.data.total_sessions)], ...ga.data.sources.slice(0, 5).map(x => [x.source, fmt(x.sessions)])], note: 'Read from Google Analytics. The list shows the sites the visits came from.' }} hint="Visits that came to your website from other websites, last 28 days (Google Analytics)">
            <StripValue to="/traffic" value={kfmt(ga.data.sessions)} change={ga.data.change ?? undefined} />
            <span className="text-11.5 text-slate-500" title={ga.data.sources.map(x => `${x.source}: ${x.sessions}`).join(', ')}>{ga.data.share != null ? `${ga.data.share}% of all visits · ` : ''}28 days, Google Analytics</span>
          </StripStat>
        ) : (
          <StripStat label="Monthly Visits" to="/traffic" tip={tips.visits} hint="Estimated visits a month from Similarweb">
            <StripValue to="/traffic" value={traffic.data?.visits?.visits ? kfmt(traffic.data.visits.visits) : traffic.data ? 'n/a' : '…'} muted={!traffic.data?.visits?.visits}
              change={traffic.data?.visits?.visits && traffic.data?.visits?.change != null ? Math.round(traffic.data.visits.change * 1000) / 10 : undefined} />
            <span className="text-11.5 text-slate-500" title={ga.data?.message || ''}>{traffic.data?.visits?.visits ? `estimated${traffic.data.visits.month ? `, ${traffic.data.visits.month}` : ''}` : ga.data && ga.data.state !== 'ok' ? 'connect Google Analytics for real visits' : traffic.data ? 'no estimate for this small site' : 'reading…'}</span>
          </StripStat>
        )}
        <OrganicStat t={t} traffic={traffic.data} tip={tips.organic} />
        <StripStat label="Outbound Domains" to="/backlinks/outbound" tip={tips.outbound} hint="Websites your own pages link to, read now from your pages">
          <StripValue to="/backlinks/outbound" value={outb.data?.state === 'ok' ? fmt(outb.data.count ?? outb.data.domains.length) : outb.error ? 'n/a' : '…'} muted={outb.data?.state !== 'ok'}
            change={outb.data?.state === 'ok' ? (outb.data.change ?? null) : undefined} none="Our first reading is today: the change shows after a month" />
          <span className="text-11.5 text-slate-500">{outb.data?.state === 'ok' ? `${fmt(outb.data.total_links)} links from ${outb.data.pages} pages` : outb.error ? 'could not read your pages' : 'reading your pages…'}</span>
        </StripStat>
        <ToxicityStat report={audit.data} loading={!audit.data && !audit.error} />
      </div>

      {/* authority, its trend and the network */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <Card id="authority-card" title={<Link to="/backlinks/authority" className="hover:text-indigo-700 hover:underline">Authority Score</Link>} subtitle="How reputable the site is, 0 to 100">
          <div className="flex flex-wrap items-center gap-2"><Link to="/backlinks/authority" className="text-24 font-bold tabular-nums text-slate-900 hover:underline">{a.score ?? '\—'}</Link>
            {a.verdict && <Link to="/backlinks/authority" className={`rounded-full px-2.5 py-0.5 text-12 font-medium ${a.verdict === 'Balanced' ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'}`} title="The weakest side of the score">{a.verdict}</Link>}
            <Change v={a.change ?? null} unit="pts" none="Our first reading is today: the change shows after a month" /></div>
          <div className="h-48"><ResponsiveContainer width="100%" height="100%"><RadarChart data={radar} outerRadius="70%"><PolarGrid stroke="#e2e8f0" /><PolarAngleAxis dataKey="axis" tick={{ fontSize: 11, fill: '#64748b' }} /><Radar dataKey="v" stroke={INDIGO} fill={INDIGO} fillOpacity={0.3} /><Tooltip formatter={(v) => [v, 'out of 100']} /></RadarChart></ResponsiveContainer></div>
          <p className="text-11.5 text-slate-500">Our own score from Moz: Domain Authority {a.da ?? '\—'}, {fmt(a.rd ?? t.referring_domains)} referring domains, {a.ranking_keywords != null ? `${fmt(a.ranking_keywords)} ranking keywords` : 'its Search Console clicks'}.</p>
          <Link to="/backlinks/authority" className="mt-2 inline-flex rounded-lg bg-slate-900 text-white px-3 py-1.5 text-12.5 font-medium hover:bg-slate-700">View full report</Link>
        </Card>
        <Ranged rng={rng}>{({ year, rs }) => (
          <Card range={rs} title={<Link to="/backlinks/authority" className="hover:text-indigo-700 hover:underline">Authority Score Trend</Link>} subtitle={year ? 'Last 12 months' : 'Every reading we have kept'} action={<Link to="/backlinks/authority" className="text-12.5 font-semibold text-indigo-700 hover:underline">View full report \→</Link>}>
            <AuthorityTrend points={year ? trend.filter(x => x.date >= oneYearAgo) : trend} score={a.score} />
          </Card>
        )}</Ranged>
        <Ranged rng={rng}>{({ d, t, rs }) => (
          <Card range={rs} title={<Link to="/backlinks/graph" className="hover:text-indigo-700 hover:underline">Network Graph</Link>} subtitle="The sites that link to you" action={tox != null && <Badge tone={tox >= 60 ? 'red' : tox >= 30 ? 'amber' : 'green'}>{tox >= 60 ? 'Dangerous' : tox >= 30 ? 'Needs attention' : 'Good'}</Badge>}>
            {d.network.length ? <><Network nodes={d.network.slice(0, 40)} domain={d.domain} /><div className="flex items-center gap-3"><Link to="/backlinks/graph" className="inline-flex rounded-lg bg-slate-900 text-white px-3 py-1.5 text-12.5 font-medium hover:bg-slate-700">View full report</Link>
              <span className="text-12.5 text-slate-500 inline-flex items-center gap-1"><ShieldCheck size={14} />Toxicity {tox ?? 'n/a'} · <Link to="/backlink-audit" className="font-semibold text-indigo-700 hover:underline">Backlink audit</Link></span></div></> : <Empty>No linking sites yet.</Empty>}
          </Card>
        )}</Ranged>
      </div>

      {/* growth */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {[['domains', 'Referring domains', '#3b82f6', 'gradD', '/backlinks/domains'], ['backlinks', 'Backlinks', '#8b5cf6', 'gradB', '/backlinks/links']].map(([k, title, color, gid, href]) => (
          <Ranged key={k} rng={rng}>{({ d, t, series, rs }) => (<Card range={rs} title={<Link to={href} className="hover:text-indigo-700 hover:underline">{title}</Link>} subtitle="Counted from the month our crawler first saw each link" >
            {series.length < 2 ? <Empty>Our crawler first saw these links in {series[0] ? MONTH(series[0].month) : 'one month'}, so there is no earlier history to draw. It fills in as months pass. Now: <b className="text-slate-800">{fmt(series[0]?.[k] ?? 0)}</b>.</Empty> : (
              <div className="h-56"><ResponsiveContainer width="100%" height="100%"><AreaChart data={series} margin={{ left: 0, right: 14, top: 14, bottom: 0 }}>
                <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.35} /><stop offset="100%" stopColor={color} stopOpacity={0.02} /></linearGradient></defs>
                <CartesianGrid stroke="#eef2f7" vertical={false} /><XAxis dataKey="label" tick={AXIS} minTickGap={28} /><YAxis tick={AXIS} width={38} allowDecimals={false} /><Tooltip />
                <Area type="monotone" dataKey={k} name={title} stroke={color} strokeWidth={2.5} fill={`url(#${gid})`} dot={{ r: 3, fill: '#fff', stroke: color, strokeWidth: 2 }} activeDot={{ r: 5 }} /></AreaChart></ResponsiveContainer></div>
            )}
          </Card>)}</Ranged>))}
      </div>

      {/* where, what kind, how marked */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <Ranged rng={rng}>{({ d, t, rs }) => (
          <Card range={rs} title={<Link to="/backlinks/countries" className="hover:text-indigo-700 hover:underline">Referring domains by country</Link>} subtitle="From country endings such as .in or .uk">
            {d.countries.length === 0 ? <Empty>None of the linking sites has a country ending.</Empty> : (() => {
              const other = Math.max(0, t.referring_domains - d.countries.reduce((n, c) => n + c.domains, 0));
              const rows = [...d.countries.slice(0, 4), ...(other ? [{ country: 'Other', domains: other, share: Math.round((other * 100) / Math.max(1, t.referring_domains)) }] : [])];
              return (
                <table className="w-full text-13"><thead><tr className="text-left text-11.5 text-slate-500"><th className="py-1 font-medium">Country</th><th className="py-1 font-medium text-right">Ref. domains</th><th className="py-1 font-medium text-right">Share</th></tr></thead>
                  <tbody>{rows.map(c => <tr key={c.country} className="border-t border-slate-100"><td className="py-2"><Link to={c.country === 'Other' ? '/backlinks/domains' : `/backlinks/domains?q=${encodeURIComponent(COUNTRY_TLD_OF[c.country] || c.country)}`} className="inline-flex items-center gap-2 text-slate-800 hover:text-indigo-700 hover:underline"><span className="text-16">{c.country === 'Other' ? '🌐' : flag(c.country)}</span>{c.country}</Link></td><td className="py-2 text-right tabular-nums text-indigo-700">{c.domains}</td><td className="py-2 text-right tabular-nums text-slate-500">{c.share}%</td></tr>)}</tbody></table>);
            })()}
            <Link to="/backlinks/countries" className="mt-3 inline-flex items-center gap-1 text-13 font-semibold text-indigo-700 hover:underline">View full report<ArrowRight size={14} /></Link>
          </Card>
        )}</Ranged>
        <Ranged rng={rng}>{({ d, t, rs }) => (
          <Card range={rs} title={<Link to="/backlinks/types" className="hover:text-indigo-700 hover:underline">Backlink types</Link>} subtitle="What the links are made of, read from the anchor" action={<Link to="/backlinks/types" className="text-12.5 font-semibold text-indigo-700 hover:underline">View full report →</Link>}>
            {(() => {
              const at = d.anchor_types || {}, tot = Math.max(1, t.backlinks);
              const naked = at.naked || 0, none = at.empty || 0, text = Math.max(0, t.backlinks - naked - none);
              const parts = [['Text', text, '#2563eb'], ['Web address', naked, '#60a5fa'], ['No text (image or icon)', none, '#c4b5fd']].filter(x => x[1] > 0);
              return (
                <div className="grid grid-cols-[130px_1fr] items-center gap-3">
                  <div className="relative h-32"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={parts.map(([n, v]) => ({ n, v }))} dataKey="v" nameKey="n" innerRadius={40} outerRadius={60} paddingAngle={1} stroke="none">{parts.map(([n, , c]) => <Cell key={n} fill={c} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><div className="text-18 font-bold tabular-nums text-slate-900 leading-none">{kfmt(t.backlinks)}</div><div className="text-11 text-slate-500">Backlinks</div></div></div></div>
                  <ul className="space-y-1.5 text-13">{parts.map(([n, v, c]) => <li key={n} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: c }} /><span className="flex-1 truncate text-slate-700">{n}</span><span className="tabular-nums text-slate-500">{Math.round((v * 100) / tot)}%</span><span className="tabular-nums text-indigo-700 w-9 text-right">{v}</span></li>)}</ul>
                </div>);
            })()}
          </Card>
        )}</Ranged>
        <Ranged rng={rng}>{({ d, t, f, rs }) => (
          <Card range={rs} title={<Link to="/backlinks/attributes" className="hover:text-indigo-700 hover:underline">Link attributes</Link>} subtitle="How the links are marked" action={<Link to="/backlinks/attributes" className="text-12.5 font-semibold text-indigo-700 hover:underline">View full report →</Link>}>
            {f.follow_share != null && f.follow_share > 95 && <div className="mb-3 flex items-center gap-2 rounded-lg bg-amber-50 ring-1 ring-amber-200 px-3 py-2 text-12.5 text-amber-900"><AlertTriangle size={14} />Do-follow share is too high: a natural profile has some nofollow links too.</div>}
            <ul className="space-y-3.5">{[['Follow', f.follow, '#22c55e', 'dofollow'], ['Nofollow', f.nofollow, '#3b82f6', 'nofollow'], ['Sponsored', f.sponsored, '#a78bfa', 'sponsored'], ['UGC', f.ugc, '#a78bfa', 'ugc']].map(([l, v, c, k]) => (
              <li key={l} className="grid grid-cols-[84px_1fr_48px_40px] items-center gap-2 text-13">{v ? <Link to={`/backlinks/links?follow=${k}`} className="text-slate-800 hover:text-indigo-700 hover:underline">{l}</Link> : <span className="text-slate-800">{l}</span>}<div className="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${f.total ? (v * 100) / f.total : 0}%`, backgroundColor: c }} /></div><span className="tabular-nums text-slate-500 text-right">{f.total ? (v && (v * 100) / f.total < 1 ? '<1%' : `${Math.round((v * 1000) / f.total) / 10}%`) : '0%'}</span><span className="tabular-nums text-indigo-700 text-right">{fmt(v)}</span></li>))}</ul>
          </Card>
        )}</Ranged>
      </div>

      {/* the anchors and the sites that give the most */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Ranged rng={rng}>{({ d, t, rs }) => (
          <Card range={rs} pad={false} title="Top anchor texts" action={<Link to="/backlinks/anchors" className="text-12.5 font-semibold text-indigo-700 hover:underline">View full report →</Link>}>
            {d.anchors.length === 0 ? <Empty>No anchor text found.</Empty> : (
              <table className="w-full text-13"><thead className="text-11.5 text-slate-500"><tr className="border-b border-slate-100"><th className="px-5 py-2 text-left font-medium">Anchor text</th><th className="px-3 py-2 text-right font-medium">Backlinks</th><th className="px-3 py-2 text-right font-medium">Referring domains</th><th className="px-5 py-2 text-left font-medium w-40">Share</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{d.anchors.slice(0, 6).map(x => {
                  const sh = Math.round((x.count * 1000) / Math.max(1, t.backlinks)) / 10; return (
                    <tr key={x.text} className="hover:bg-slate-50"><td className="px-5 py-2.5 max-w-[240px] truncate"><Link to={`/backlinks/links?q=${encodeURIComponent(x.text)}`} className="text-slate-900 hover:text-indigo-700 hover:underline" title={x.text}>{x.text}</Link></td><td className="px-3 py-2.5 text-right tabular-nums">{fmt(x.count)}</td><td className="px-3 py-2.5 text-right tabular-nums">{fmt(x.domains)}</td>
                      <td className="px-5 py-2.5"><span className="flex items-center gap-2"><span className="w-10 tabular-nums text-slate-600">{sh}%</span><span className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-indigo-500" style={{ width: `${Math.min(100, sh * 2)}%` }} /></span></span></td></tr>);
                })}</tbody></table>)}
          </Card>
        )}</Ranged>
        <Ranged rng={rng}>{({ d, t, rs }) => (
          <Card range={rs} pad={false} title="Top referring domains" action={<Link to="/backlinks/domains" className="text-12.5 font-semibold text-indigo-700 hover:underline">View full report →</Link>}>
            {d.network.length === 0 ? <Empty>No linking sites yet.</Empty> : (
              <table className="w-full text-13"><thead className="text-11.5 text-slate-500"><tr className="border-b border-slate-100"><th className="px-5 py-2 text-left font-medium">Referring domain</th><th className="px-3 py-2 text-left font-medium w-36">Authority score</th><th className="px-3 py-2 text-right font-medium">Backlinks</th><th className="px-5 py-2 text-left font-medium">Country</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{[...d.network].sort((x, y) => (y.da ?? -1) - (x.da ?? -1) || y.links - x.links).slice(0, 6).map(x => {
                  const country = TLD_COUNTRY[x.domain.split('.').pop()]; return (
                    <tr key={x.domain} className="hover:bg-slate-50"><td className="px-5 py-2.5 max-w-[220px] truncate"><a href={`https://${x.domain}`} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline inline-flex items-center gap-1" title={x.domain}>{x.domain}<ExternalLink size={11} className="text-slate-400 shrink-0" /></a></td>
                      <td className="px-3 py-2.5"><span className="flex items-center gap-2"><span className="w-7 tabular-nums text-slate-800">{x.da ?? '—'}</span><span className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${x.da ?? 0}%` }} /></span></span></td>
                      <td className="px-3 py-2.5 text-right tabular-nums"><Link to={`/backlinks/links?q=${encodeURIComponent(x.domain)}`} className="hover:underline text-indigo-700">{fmt(x.links)}</Link></td>
                      <td className="px-5 py-2.5 whitespace-nowrap text-slate-700">{country ? <span><span className="mr-1.5">{flag(country)}</span>{country}</span> : <span className="text-slate-400">—</span>}</td></tr>);
                })}</tbody></table>)}
          </Card>
        )}</Ranged>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {[['domains', 'New and lost referring domains', 'new_domains', 'lost_domains'], ['links', 'New and lost backlinks', 'new_links', 'lost_links']].map(([k, title, nk, lk]) => (
          <Ranged key={k} rng={rng}>{({ d, recent, year, rs }) => (<Card range={rs} title={title} subtitle={year ? 'Last 12 months' : 'All time'} action={<span className="flex items-center gap-3 text-12.5">{[['new', 'New', '#6366f1'], ['lost', 'Lost', '#ef4444']].map(([s, l, c]) => <label key={s} className="inline-flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={show[s]} onChange={() => setShow(x => ({ ...x, [s]: !x[s] }))} style={{ accentColor: c }} />{l}</label>)}</span>}>
            <div className="h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={recent} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}><CartesianGrid stroke="#eef2f7" vertical={false} /><XAxis dataKey="label" tick={AXIS} /><YAxis tick={AXIS} width={38} allowDecimals={false} /><Tooltip />{show.new && <Bar dataKey={nk} name="New" fill="#6366f1" cursor="pointer" onClick={x => nav(k === 'domains' ? `/backlinks/domains?month=${x.month}` : '/backlinks/links?status=live')} />}{show.lost && <Bar dataKey={lk} name="Lost" fill="#ef4444" cursor="pointer" onClick={() => nav(k === 'domains' ? '/backlinks/domains?status=lost' : '/backlinks/links?status=lost')} />}</BarChart></ResponsiveContainer></div>
            <p className="mt-1 text-11.5 text-slate-500">New: first seen that month. Lost: no longer found by a later check.</p>
          </Card>)}</Ranged>))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Ranged rng={rng}>{({ d, t, rs }) => (
          <Card range={rs} title="Categories of referring domains" subtitle="What kind of site links to you">{d.categories.length ? <><Bars rows={d.categories} labelKey="label" valueKey="domains" shareKey="share" hrefOf={r => `/backlinks/domains?cat=${encodeURIComponent(r.label)}`} /><Link to="/backlinks/domains" className="mt-4 inline-flex rounded-lg bg-slate-900 text-white px-3 py-1.5 text-12.5 font-medium hover:bg-slate-700">View full report</Link></> : <Empty>No linking sites yet.</Empty>}</Card>
        )}</Ranged>
        <Ranged rng={rng}>{({ d, rs }) => (
          <Card range={rs} title="Referring domains by Authority" subtitle={`Domain Authority (Moz) of the sites that link to you${d.authority_unknown ? `; ${d.authority_unknown} have no figure yet` : ''}`}>
            <ul className="space-y-2">{d.by_authority.map(x => {
              const tot = Math.max(1, d.authority_known); return (
                <li key={x.range} className="grid grid-cols-[64px_1fr_44px_36px] items-center gap-2 text-13">{x.domains ? <Link to={`/backlinks/domains?da=${x.range.replace(/\s/g, '')}`} className="text-slate-800 hover:text-indigo-700 hover:underline">{x.range}</Link> : <span className="text-slate-800">{x.range}</span>}<div className="h-2.5 rounded bg-slate-100 overflow-hidden"><div className="h-full" style={{ width: `${(x.domains * 100) / tot}%`, backgroundColor: '#a5b4fc' }} /></div><span className=" tabular-nums text-slate-500">{x.domains ? `${Math.round((x.domains * 100) / tot)}%` : '0%'}</span><span className=" tabular-nums text-indigo-700">{x.domains}</span></li>);
            })}</ul>
          </Card>
        )}</Ranged>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Ranged rng={rng}>{({ d, rs }) => (
          <Card range={rs} title="TLD distribution" subtitle="The ending of the linking sites' addresses">
            {d.tlds.length === 0 ? <Empty>No linking sites yet.</Empty> : (
              <div className="grid grid-cols-[170px_1fr] items-center gap-4">
                <div className="h-40"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={d.tlds} dataKey="domains" nameKey="tld" innerRadius={42} outerRadius={70} paddingAngle={1}>{d.tlds.map((x, i) => <Cell key={x.tld} fill={TLD_COLORS[i % TLD_COLORS.length]} />)}</Pie><Tooltip formatter={(v, n) => [`${v} domains`, `.${n}`]} /></PieChart></ResponsiveContainer></div>
                <table className="w-full text-13"><thead><tr className="text-left text-11.5 text-slate-500"><th className="py-1 font-medium">TLD</th><th className="py-1 font-medium text-right">Referring domains</th></tr></thead>
                  <tbody>{d.tlds.map((x, i) => <tr key={x.tld} className="border-t border-slate-100"><td className="py-1.5"><span className="inline-flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: TLD_COLORS[i % TLD_COLORS.length] }} />{x.tld === 'other' ? 'other' : `.${x.tld}`}</span></td><td className="py-1.5  tabular-nums"><span className="text-slate-500 mr-3">{x.share}%</span><span className="text-indigo-700">{x.domains}</span></td></tr>)}</tbody></table>
              </div>)}
          </Card>
        )}</Ranged>
        <Ranged rng={rng}>{({ d, rs }) => (
          <Card range={rs} pad={false} title="Top pages" subtitle="The pages of your website with the most referring domains">
            {d.pages.length === 0 ? <Empty>No links to any page yet.</Empty> : (
              <>
                <table className="w-full text-13"><thead className="bg-slate-50 text-11.5 uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-2 text-left font-medium">URL</th><th className="px-3 py-2  font-medium">Referring domains</th><th className="px-5 py-2 text-right font-medium">Backlinks</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">{d.pages.slice(0, 10).map(x => <tr key={x.url}><td className="px-5 py-2.5 max-w-[260px] truncate"><a href={x.url} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline inline-flex items-center gap-1" title={x.url}>{x.url}<ExternalLink size={11} className="text-slate-400" /></a></td><td className="px-3 py-2.5  tabular-nums text-indigo-700"><Link to={`/backlinks/links?q=${encodeURIComponent(x.url)}`} className="hover:underline" title="See the links to this page">{fmt(x.domains)}</Link></td><td className="px-5 py-2.5  tabular-nums"><Link to={`/backlinks/links?q=${encodeURIComponent(x.url)}`} className="hover:underline">{fmt(x.links)}</Link></td></tr>)}</tbody></table>
                <div className="px-5 py-3"><Link to="/backlinks/pages" className="inline-flex rounded-lg bg-slate-900 text-white px-3 py-1.5 text-12.5 font-medium hover:bg-slate-700">View full report</Link></div>
              </>)}
          </Card>
        )}</Ranged>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Ranged rng={rng}>{({ d, p, rs }) => (
          <Card range={rs} title="Link profile distribution" subtitle="Where the linking sites are hosted (read from DNS)">
            <div className="space-y-3">{[['Ref. domains', p.domains], ['Ref. IPs', p.ips], ['Ref. subnets', p.subnets]].map(([l, v]) => (
              <div key={l}><div className="flex items-baseline justify-between"><span className="text-12.5 text-slate-600">{l}</span><span className="text-20 font-bold tabular-nums text-indigo-700">{fmt(v)}</span></div><div className="mt-1 h-3 rounded bg-slate-100 overflow-hidden"><div className="h-full bg-indigo-300" style={{ width: `${p.domains ? (v * 100) / p.domains : 0}%` }} /></div></div>))}</div>
            <p className="mt-2 text-11.5 text-slate-500">{p.resolved} of {p.domains} sites answered the address lookup. Many links from one IP or subnet look like a link network.</p>
          </Card>
        )}</Ranged>
        <Card title="Similar profiles" subtitle="Sites our crawler knows that are linked from the same websites">
          {d.similar.length === 0 ? <Empty>No other site in the crawler shares your linking sites yet.</Empty> : (
            <table className="w-full text-13"><thead><tr className="text-left text-11.5 text-slate-500 border-b border-slate-200"><th className="py-1.5 font-medium">Site</th><th className="py-1.5 font-medium text-right">Shared sites</th><th className="py-1.5 font-medium text-right">Its referring domains</th></tr></thead>
              <tbody>{d.similar.map(x => <tr key={x.domain} className="border-b border-slate-100"><td className="py-1.5"><a href={`https://${x.domain}`} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline inline-flex items-center gap-1">{x.domain}<ExternalLink size={11} className="text-slate-400" /></a></td><td className="py-1.5  tabular-nums">{x.shared} <span className="text-slate-400">({x.share}%)</span></td><td className="py-1.5  tabular-nums">{fmt(x.referring_domains)}</td></tr>)}</tbody></table>)}
        </Card>
      </div>

      <div className="flex items-start gap-2 rounded-lg bg-slate-50 ring-1 ring-slate-200 px-3 py-2 text-12.5 text-slate-600"><Info size={15} className="mt-0.5 shrink-0" /><span>Every figure here counts links our own crawler has found for {d.domain}. Tools with their own web-wide index show many more links; these are the ones we have seen and can check. Monthly visits are an estimate from Similarweb, organic traffic is from Search Console and outbound domains are read from your own pages. The earlier history of the Authority Score is not shown because we keep none.</span></div>
    </div>
  );
}

/** The one overview data set every tab of the Backlinks page reads (kept in the page's cache, so moving between tabs does not ask again). */
function useOverview(b) {
  const r = useApi(`/businesses/${b.id}/backlink-hub/overview`);
  return { r, d: r.data };
}

function Gate({ r, d, children }) {
  if (r.error) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!d) return <SkList rows={5} />;
  if (d.state === 'no_target') return <Card><p className="py-8 text-center text-13 text-slate-500">Add the project's website first, so there is a site to read the links of.</p></Card>;
  return children;
}

function SimpleTable({ columns, rows, name, empty, size = 25, searchOf, bar }) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => (q.trim() && searchOf ? rows.filter(r => searchOf(r).toLowerCase().includes(q.trim().toLowerCase())) : rows), [rows, q, searchOf]);
  // every column that has a plain value (the one its CSV file uses) sorts; a table with a date shows the newest first until a head is clicked
  const byHead = useMemo(() => Object.fromEntries(columns.map(c => [c.h, c])), [columns]);
  const sortKeys = useMemo(() => columns.filter(c => c.csv).map(c => c.h), [columns]);
  const valueOf = useMemo(() => (r, h) => { const c = byHead[h]; return c?.csv ? c.csv(r) : undefined; }, [byHead]);
  const { sorted, sort, onSort } = useSorted(shown, valueOf, undefined, sortKeys);
  const pager = usePager(sorted, { size, resetKey: `${name}|${q}|${sort?.key}|${sort?.dir}` });
  return (
    <>
      {(searchOf || bar) && <div className="px-4 py-3 flex flex-wrap items-center gap-3 border-b border-slate-100">
        {searchOf && <label className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Filter" aria-label="Filter" className="h-9 w-64 pl-9 pr-3 text-13 rounded-lg ring-1 ring-inset ring-slate-300 outline-none focus:ring-2 focus:ring-indigo-400" /></label>}
        {bar}
        <span className="ml-auto text-12.5 text-slate-500 tabular-nums">{fmt(shown.length)} of {fmt(rows.length)}</span></div>}
      {!shown.length ? <Empty>{rows.length ? 'Nothing matches the filter.' : empty}</Empty> : (
        <>
          <div className="overflow-x-auto"><table className="w-full text-13">
            <thead className="bg-slate-50 text-11.5 uppercase tracking-wide text-slate-500"><tr>{columns.map(c => (c.csv ? <SortTh key={c.h} id={c.h} sort={sort} onSort={onSort} right={c.right} first={c.right || /seen|date|found|created|updated/i.test(c.h) ? 'desc' : 'asc'} className="px-4 py-2.5">{c.h}</SortTh> : <th key={c.h} className={`px-4 py-2.5 font-medium ${c.right ? 'text-right' : 'text-left'}`}>{c.h}</th>))}</tr></thead>
            <tbody className="divide-y divide-slate-100">{pager.rows.map((r, i) => <tr key={i} className="hover:bg-slate-50 align-top">{columns.map(c => <td key={c.h} className={`px-4 py-2.5 ${c.right ? ' tabular-nums' : ''} ${c.cls || ''}`}>{c.cell(r)}</td>)}</tr>)}</tbody></table></div>
          <div className="border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 pr-4"><Pager p={pager} label="rows" />
            <button type="button" onClick={() => downloadCsv(name, columns.map(c => c.h), shown.map(r => columns.map(c => (c.csv ? c.csv(r) : String(c.cell(r) ?? '')))))} className="text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer">Export CSV</button></div>
        </>)}
    </>
  );
}

const ago = (iso) => { if (!iso) return '—'; const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000); if (d < 1) return 'today'; if (d < 31) return `${d}d ago`; return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

const A_TYPE = { branded: 'Brand', naked: 'Web address', money: 'Keyword', generic: 'Generic', compound: 'Brand + words', organic: 'Natural', empty: 'No text', other: 'Other' };

export function GraphTab({ b }) {
  const { r, d } = useOverview(b);
  const [colorBy, setColorBy] = useState('category');
  const [zoom, setZoom] = useState(1);
  const [picked, setPicked] = useState(null);
  const [find, setFind] = useState('');
  return (
    <Gate r={r} d={d}>
      {d && d.state === 'ok' && (() => {
        const g = d.graph, cats = (g.categories || []).map(x => x.label), node = d.network.find(n => n.domain === picked);
        const tone = g.verdict === 'Good' ? { box: 'ring-emerald-200', head: 'bg-emerald-50 text-emerald-800', dot: 'bg-emerald-500', icon: ShieldCheck } : g.verdict === 'Dangerous' ? { box: 'ring-rose-200', head: 'bg-rose-50 text-rose-800', dot: 'bg-rose-500', icon: AlertTriangle } : { box: 'ring-amber-200', head: 'bg-amber-50 text-amber-800', dot: 'bg-amber-500', icon: AlertTriangle };
        const VIcon = tone.icon;
        const nodes = d.network;
        const risky = nodes.filter(n => n.verdict === 'risky').length, useful = nodes.filter(n => n.verdict === 'useful').length, strong = nodes.filter(n => (n.da ?? 0) >= 50).length;
        const links = nodes.reduce((n, x) => n + (x.links || 0), 0);
        const dotOf = (n) => (colorBy === 'category' ? CAT_COLORS[Math.max(0, cats.indexOf(n.category)) % CAT_COLORS.length]
          : colorBy === 'risk' ? (n.verdict === 'risky' ? '#ef4444' : n.verdict === 'useful' ? '#10b981' : '#818cf8')
            : n.da == null ? '#cbd5e1' : n.da >= 50 ? '#059669' : n.da >= 25 ? '#d97706' : '#ef4444');
        const list = nodes.slice().sort((x, y) => y.links - x.links).filter(n => !find.trim() || n.domain.toLowerCase().includes(find.trim().toLowerCase()) || (n.category || '').toLowerCase().includes(find.trim().toLowerCase()));
        const maxLinks = Math.max(1, ...nodes.map(n => n.links || 0));
        const legend = colorBy === 'category' ? cats.map((c, i) => [CAT_COLORS[i % CAT_COLORS.length], c]) : colorBy === 'risk' ? [['#10b981', 'Useful'], ['#818cf8', 'Not judged'], ['#ef4444', 'Risky']] : [['#059669', 'Authority 50+'], ['#d97706', '25 to 49'], ['#ef4444', 'Under 25'], ['#cbd5e1', 'No figure']];
        return (
          <div className="space-y-3">
            <Tiles cols="lg:grid-cols-5" items={[
              { label: 'Sites in the graph', value: nodes.length, sub: `The ones that give you the most links` },
              { label: 'Links from them', value: links, sub: nodes.length ? `${Math.round(links / nodes.length * 10) / 10} links per site` : '' },
              { label: 'Strong sites', value: strong, sub: 'Authority 50 or more', tone: 'text-emerald-600', onClick: () => setColorBy('authority'), active: colorBy === 'authority', hint: 'Colour the graph by authority' },
              { label: 'Judged useful', value: useful, sub: `${nodes.length - useful - risky} not judged yet`, tone: 'text-emerald-600', onClick: () => setColorBy('risk'), active: colorBy === 'risk', hint: 'Colour the graph by risk' },
              { label: 'Judged risky', value: risky, sub: risky ? 'Look at these first' : 'None looks risky', tone: 'text-red-600', onClick: () => setColorBy('risk'), active: false },
            ]} />

            <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
              <div className={`flex flex-col overflow-hidden rounded-xl bg-white ring-1 ${tone.box}`}>
                <div className={`flex items-center gap-3 px-5 py-3 ${tone.head}`}><VIcon size={22} className="shrink-0" /><div><div className="text-16 font-semibold leading-tight">{g.verdict}</div><div className="text-13">{g.verdict === 'Good' ? 'The sites that link to you look natural.' : 'Look at these signs in the sites that link to you before you ask for more links.'}</div></div></div>
                <ul className="flex-1 divide-y divide-slate-100 px-5 py-1">{g.reasons.map(x => <li key={x.text} className="flex items-start gap-2.5 py-2.5 text-13.5 text-slate-800"><span className={`mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${x.ok ? 'bg-emerald-500' : 'bg-rose-500'}`} />{x.text}</li>)}</ul>
              </div>
              <Card pad={false} title="Top categories" subtitle="What kind of site links to you"><div className="px-5 py-4"><Bars rows={g.categories} labelKey="label" valueKey="domains" shareKey="share" hrefOf={r => `/backlinks/domains?cat=${encodeURIComponent(r.label)}`} /></div></Card>
            </div>

            <Card pad={false} title="Network graph" subtitle={`The ${nodes.length} linking sites that give you the most links. Click a dot, or a site in the list, for its detail.`}
              action={<label className="flex items-center gap-2 text-12.5 text-slate-500">Colour by<Select value={colorBy} onChange={e => setColorBy(e.target.value)} className="h-8 min-w-[130px] rounded-lg bg-white px-2 text-12.5 text-slate-800 ring-1 ring-inset ring-slate-300" aria-label="Colour by"><option value="category">Kind of site</option><option value="risk">Risk</option><option value="authority">Authority</option></Select></label>}>
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px]">
                <div className="relative border-b border-slate-100 p-3 lg:border-b-0 lg:border-r">
                  <div className="absolute right-4 top-4 z-10 flex flex-col gap-1.5">{[[Plus, 'Zoom in', () => setZoom(z => Math.min(2.2, z + 0.25))], [Minus, 'Zoom out', () => setZoom(z => Math.max(0.6, z - 0.25))], [Maximize2, 'Reset the zoom', () => setZoom(1)]].map(([I, l, fn]) => <button key={l} type="button" onClick={fn} aria-label={l} title={l} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-white ring-1 ring-slate-300 hover:bg-slate-50"><I size={15} /></button>)}</div>
                  <Network nodes={nodes} domain={d.domain} tall colorBy={colorBy} zoom={zoom} onPick={setPicked} picked={picked} cats={cats} />
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-12 text-slate-600">{legend.map(([c, l]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c }} />{l}</span>)}<span className="ml-auto text-slate-400">Bigger dot: more links</span></div>
                </div>

                <div className="flex max-h-[560px] min-h-[320px] flex-col text-13">
                  {node ? (
                    <div className="space-y-3 p-5">
                      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="flex items-center gap-2 text-16 font-semibold text-slate-900"><span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: dotOf(node) }} /><span className="break-all">{node.domain}</span></div><div className="mt-0.5 text-12.5 text-slate-500">{node.category}</div></div>
                        <button type="button" onClick={() => setPicked(null)} className="shrink-0 cursor-pointer text-12.5 font-semibold text-indigo-700 hover:underline">Back to the list</button></div>
                      <div className="grid grid-cols-3 gap-2 text-center">{[['Links to you', fmt(node.links)], ['Authority', node.da ?? '—'], ['Risk', node.risk ?? '—']].map(([l, v]) => <div key={l} className="rounded-lg bg-slate-50 px-2 py-2"><div className="text-18 font-bold tabular-nums text-slate-900">{v}</div><div className="text-11.5 text-slate-500">{l}</div></div>)}</div>
                      <dl className="grid grid-cols-[100px_1fr] gap-y-2"><dt className="text-slate-500">Judged</dt><dd>{node.verdict ? <Badge tone={node.verdict === 'risky' ? 'red' : node.verdict === 'useful' ? 'green' : 'gray'}>{node.verdict}</Badge> : 'not yet'}</dd><dt className="text-slate-500">Share of links</dt><dd className="tabular-nums">{links ? Math.round(1000 * node.links / links) / 10 : 0}% of the graph</dd></dl>
                      <div className="flex gap-2 pt-1"><a href={`https://${node.domain}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Open the site<ExternalLink size={12} /></a><Link to={`/backlinks/links?q=${encodeURIComponent(node.domain)}`} className="inline-flex h-8 items-center rounded-lg bg-slate-900 px-3 font-semibold text-white hover:bg-slate-700">See its links</Link></div>
                    </div>
                  ) : (
                    <>
                      <div className="border-b border-slate-100 p-3"><label className="relative block"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={find} onChange={e => setFind(e.target.value)} placeholder="Find a site or a kind of site" aria-label="Find a site in the graph" className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-13 outline-none focus:border-indigo-500" /></label>
                        <div className="mt-2 flex items-center justify-between text-12 text-slate-500"><span>{list.length} site{list.length === 1 ? '' : 's'}, most links first</span><span>Links</span></div></div>
                      <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto">
                        {!list.length && <li className="px-5 py-8 text-center text-slate-500">No site matches.</li>}
                        {list.map(n => (
                          <li key={n.domain}><button type="button" onClick={() => setPicked(n.domain)} className="grid w-full cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-2.5 px-4 py-2 text-left hover:bg-slate-50"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: dotOf(n) }} />
                            <span className="min-w-0"><span className="block truncate text-slate-900">{n.domain}</span><span className="block truncate text-11.5 text-slate-500">{n.category}{n.da != null ? ` · Authority ${n.da}` : ''}{n.verdict === 'risky' ? ' · risky' : ''}</span></span>
                            <span className="w-14 text-right"><span className="block text-13 font-semibold tabular-nums text-slate-800">{fmt(n.links)}</span><span className="mt-0.5 block h-1 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-400" style={{ width: `${Math.max(6, 100 * (n.links || 0) / maxLinks)}%` }} /></span></span></button></li>))}
                      </ul>
                    </>)}
                </div>
              </div>
            </Card>
          </div>
        );
      })()}
    </Gate>
  );
}

const A_COLOR = { branded: '#10b981', naked: '#a78bfa', organic: '#38bdf8', compound: '#f59e0b', generic: '#94a3b8', money: '#ef4444', empty: '#fbbf24', other: '#cbd5e1' };
const A_HINT = { branded: 'Your brand name. The most natural anchor there is.', naked: 'A plain web address, like codigix.co.', organic: 'A single plain word, such as "here" or "website".', compound: 'Your brand together with other words.', generic: 'Words such as "click here" or "read more".', money: 'A keyword or commercial phrase. Overused, it looks bought or asked for.', empty: 'A link with no text: an image or an icon.', other: 'Any other text.' };
const NATURAL = ['branded', 'naked', 'organic', 'compound', 'generic'];

export function AnchorsTab({ b }) {
  const { r, d } = useOverview(b);
  const [kind, setKind] = useState('');
  const [fresh, setFresh] = useState(false);
  const rows = useMemo(() => (d?.anchors || []).filter(x => (!kind || x.type === kind) && (!fresh || (x.first_seen && Date.now() - Date.parse(x.first_seen) < 30 * 86400000))), [d, kind, fresh]);
  return (
    <Gate r={r} d={d}>
      {d && d.state === 'ok' && (() => {
        const types = Object.entries(d.anchor_types).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
        const tot = Math.max(1, d.totals.backlinks);
        const typeTotal = Math.max(1, types.reduce((n, [, v]) => n + v, 0));
        const share = (k) => ((d.anchor_types[k] || 0) * 100) / typeTotal;
        const money = share('money'), natural = NATURAL.reduce((n, k) => n + share(k), 0);
        const verdict = money > 10 ? ['bad', 'High', 'More than 10% of your links use a keyword or commercial phrase. This can look like a link campaign: review them.'] : money > 5 ? ['warn', 'Watch', 'Between 5% and 10% of your links use a keyword phrase. Not harmful yet: keep new links more natural.'] : ['good', 'Healthy', 'Few of your links use a keyword phrase. Brand, web-address and plain-word anchors lead, as they should.'];
        const tone = { bad: ['bg-red-50', 'text-red-800', 'text-red-600', 'ring-red-200'], warn: ['bg-orange-50', 'text-orange-800', 'text-orange-600', 'ring-orange-200'], good: ['bg-emerald-50', 'text-emerald-800', 'text-emerald-600', 'ring-emerald-200'] }[verdict[0]];
        const newCount = d.anchors.filter(x => x.first_seen && Date.now() - Date.parse(x.first_seen) < 30 * 86400000).length;
        const topAnchor = d.anchors[0];
        const maxCount = Math.max(1, ...d.anchors.map(x => x.count));
        const stat = (label, value, sub, extra = '', to) => { const inner = <><div className="text-12.5 text-slate-600">{label}</div><div className={`text-24 font-bold tabular-nums leading-tight ${extra || 'text-slate-900'}`}>{value}</div><div className="truncate text-12 text-slate-500">{sub}</div></>; return to ? <Link to={to} className="block rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200 hover:ring-indigo-300">{inner}</Link> : <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200">{inner}</div>; };
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {stat('Different anchor texts', fmt(d.anchors.length), `${fmt(d.totals.backlinks)} backlinks use them`)}
              {stat('Natural anchors', `${Math.round(natural)}%`, 'Brand, web address, plain and generic words', natural >= 70 ? 'text-emerald-600' : 'text-orange-600')}
              {stat('Keyword (money) anchors', `${Math.round(money * 10) / 10}%`, verdict[0] === 'good' ? 'A natural level' : 'More than a natural profile has', tone[2], kindHref('money'))}
              {stat('New anchors, last 30 days', fmt(newCount), newCount ? 'First seen in the last month' : 'No new anchor text this month', newCount ? 'text-indigo-700' : 'text-slate-400')}
            </div>

            <div className={`flex items-start gap-3 rounded-lg px-4 py-2.5 text-13 ring-1 ${tone[0]} ${tone[1]} ${tone[3]}`}><span className="mt-0.5 rounded-full bg-white px-2 py-px text-11.5 font-bold uppercase">{verdict[1]}</span><span>{verdict[2]}{topAnchor && <> The anchor used most is <b>“{topAnchor.text || 'no text'}”</b> ({fmt(topAnchor.count)} links, {fmt(topAnchor.domains)} site{topAnchor.domains === 1 ? '' : 's'}).</>}</span></div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
              <Card title="Top anchors" subtitle="The words your links use, bigger the more often. Click one to see its links."><Cloud items={d.anchors} /></Card>
              <Card title="Kinds of anchor text" subtitle="A natural profile is mostly brand, web address and plain words">
                <div className="flex h-3.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Anchor text by kind">{types.map(([k, v]) => <Link key={k} to={kindHref(k)} title={`${A_TYPE[k] || k}: ${fmt(v)} (${Math.round(share(k) * 10) / 10}%)`} className="h-full hover:brightness-95" style={{ width: `${share(k)}%`, backgroundColor: A_COLOR[k] || '#94a3b8' }} />)}</div>
                <ul className="mt-3 divide-y divide-slate-100">{types.map(([k, v]) => (
                  <li key={k}><Link to={kindHref(k)} title="See the links with this kind of anchor" className="grid grid-cols-[1fr_auto] items-center gap-3 rounded px-1 py-2 hover:bg-slate-50">
                    <span className="min-w-0"><span className="flex items-center gap-2 text-13.5 text-slate-900"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: A_COLOR[k] || '#94a3b8' }} />{A_TYPE[k] || k}{k === 'money' && <span className="rounded bg-red-50 px-1.5 text-11 font-semibold text-red-700">watch</span>}</span><span className="ml-[18px] block truncate text-12 text-slate-500">{A_HINT[k] || ''}</span></span>
                    <span className="text-right tabular-nums"><b className="text-13.5 text-indigo-700">{fmt(v)}</b><span className="block text-12 text-slate-500">{Math.round((v * 1000) / tot) / 10}%</span></span></Link></li>))}</ul>
              </Card>
            </div>

            <Card pad={false} title="Anchors" subtitle={`${fmt(rows.length)}${kind || fresh ? ` of ${fmt(d.anchors.length)}` : ''} different anchor texts`}>
              <SimpleTable name="backlink-anchors" empty="No anchor text found." rows={rows} searchOf={x => x.text}
                bar={<div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Kind of anchor">
                  {[['', 'All kinds', d.anchors.length], ...types.map(([k]) => [k, A_TYPE[k] || k, d.anchors.filter(x => x.type === k).length])].map(([k, l, n]) => <button key={k || 'all'} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-12.5 cursor-pointer ring-1 ring-inset ${kind === k ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{k && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: A_COLOR[k] || '#94a3b8' }} />}{l}<span className="tabular-nums text-slate-400">{n}</span></button>)}
                  <label className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-12.5 cursor-pointer ring-1 ring-inset ${fresh ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}><input type="checkbox" className="h-3.5 w-3.5" checked={fresh} onChange={e => setFresh(e.target.checked)} />New this month <span className="tabular-nums text-slate-400">{newCount}</span></label></div>}
                columns={[{ h: 'Anchor text', cell: x => <Link to={anchorHref(x)} className="flex items-center gap-2 text-slate-900 hover:text-indigo-700 hover:underline" title="See the links with this anchor text"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: A_COLOR[x.type] || '#94a3b8' }} /><span className="truncate">{x.text || <span className="italic text-slate-500">No text</span>}</span></Link>, csv: x => x.text, cls: 'max-w-[420px]' },
                  { h: 'Kind', cell: x => <Link to={kindHref(x.type)} className="hover:text-indigo-700 hover:underline" title={`See the links with this kind of anchor. ${A_HINT[x.type] || ''}`}>{A_TYPE[x.type] || x.type}</Link>, csv: x => x.type, cls: 'text-slate-600' },
                  { h: 'Backlinks', right: true, cell: x => <div className="ml-auto w-28"><div className="flex items-baseline justify-end gap-2"><span className="text-12 text-slate-400">{Math.round((x.count * 1000) / tot) / 10}%</span><Link to={anchorHref(x)} className="font-semibold text-indigo-700 hover:underline" title="See these backlinks">{fmt(x.count)}</Link></div><div className="mt-1 h-1 rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.max(4, (100 * x.count) / maxCount)}%`, backgroundColor: A_COLOR[x.type] || '#94a3b8' }} /></div></div>, csv: x => x.count },
                  { h: 'Domains', right: true, cell: x => <Link to={anchorHref(x, 'domain')} className="text-indigo-700 hover:underline" title="See the sites that use this anchor">{fmt(x.domains)}</Link>, csv: x => x.domains },
                  { h: 'First seen', cell: x => (x.first_seen ? new Date(x.first_seen).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'), csv: x => x.first_seen || '' }, { h: 'Last seen', cell: x => ago(x.last_seen), csv: x => x.last_seen || '' }]} />
            </Card>
          </div>
        );
      })()}
    </Gate>
  );
}

export function PagesTab({ b }) {
  const r = useApi(`/businesses/${b.id}/backlink-hub/pages`);
  const [view, setView] = useState('all'); // all | linked | orphan | broken
  const d = r.data;
  const all = d?.pages || [];
  const rows = useMemo(() => all.filter(p => view === 'all' || (view === 'broken' ? p.broken : view === 'linked' ? p.backlinks > 0 : !p.backlinks)), [all, view]);
  const maxB = Math.max(1, ...all.map(p => p.backlinks || 0));
  if (!d && !r.error) return <Card><p className="py-10 text-center text-13 text-slate-500 inline-flex items-center justify-center gap-2 w-full"><Loader2 size={16} className="animate-spin" />Reading your pages, one by one… about 20 seconds.</p></Card>;
  return (
    <Gate r={r} d={d}>
      {d && d.state === 'ok' && (() => {
        const linked = all.filter(p => p.backlinks > 0).length, orphan = all.length - linked, totalLinks = all.reduce((n, p) => n + (p.backlinks || 0), 0);
        const lostValue = all.filter(p => p.broken && p.backlinks).length;
        const tog = (k) => setView(view === k ? 'all' : k);
        return (
          <div className="space-y-3">
            <Tiles cols="lg:grid-cols-5" items={[
              { label: 'Pages of your site', value: all.length, sub: 'Found by the crawler and your last scan', onClick: () => setView('all'), active: view === 'all' },
              { label: 'With backlinks', value: linked, sub: all.length ? `${Math.round(100 * linked / all.length)}% of the pages` : '', tone: 'text-emerald-600', onClick: () => tog('linked'), active: view === 'linked', bar: all.length ? 100 * linked / all.length : 0, barColor: '#10b981' },
              { label: 'Without backlinks', value: orphan, sub: orphan ? 'No other site links to them' : 'Every page has a link', onClick: () => tog('orphan'), active: view === 'orphan' },
              { label: 'Broken pages', value: d.broken, sub: lostValue ? `${lostValue} still have backlinks: value lost` : d.broken ? 'Found by your last scan' : 'Every page loads', tone: 'text-red-600', onClick: () => tog('broken'), active: view === 'broken' },
              { label: 'Backlinks in all', value: totalLinks, sub: linked ? `${Math.round(totalLinks / linked * 10) / 10} per linked page` : '' },
            ]} />
            {lostValue > 0 && <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-13 text-amber-800 ring-1 ring-amber-200"><Info size={15} className="mt-0.5 shrink-0" /><span><b>{lostValue} page{lostValue === 1 ? '' : 's'} that do not load still have backlinks.</b> The value of those links is lost. Redirect each one to a working page.</span></div>}
            <Card pad={false} title="Indexed pages" subtitle={`${fmt(rows.length)}${view !== 'all' ? ` of ${fmt(all.length)}` : ''} pages of your website. Read now from each page.`}>
              <SimpleTable name="backlink-pages" empty="No pages found yet. Run the Website Audit, or wait for the crawler to find links." rows={rows} searchOf={x => `${x.url} ${x.title || ''}`}
                bar={<div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pages">{[['all', 'All', all.length], ['linked', 'With backlinks', linked], ['orphan', 'No backlinks', orphan], ['broken', 'Broken', d.broken]].map(([k, l, n]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`rounded-full px-2.5 py-1 text-12.5 cursor-pointer ring-1 ring-inset ${view === k ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <span className="tabular-nums text-slate-400">{n}</span></button>)}</div>}
                columns={[{ h: 'Title and URL', cell: x => <div className="max-w-[460px]">{x.title && <div className="truncate font-medium text-slate-900" title={x.title}>{x.title}</div>}<a href={x.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 text-indigo-700 hover:underline" title={x.url}><span className="truncate">{x.url}</span><ExternalLink size={11} className="shrink-0 text-slate-400" /></a></div>, csv: x => x.url },
                  { h: 'Status', cell: x => (x.broken ? <Badge tone="red">{x.status ? `Broken (${x.status})` : 'Not reachable'}</Badge> : <Badge tone="green">Loads</Badge>), csv: x => x.status ?? '' },
                  { h: 'Backlinks', right: true, cell: x => <div className="ml-auto w-24"><div className={`text-right font-semibold ${x.backlinks ? 'text-indigo-700' : 'text-slate-300'}`}>{fmt(x.backlinks)}</div><div className="mt-1 h-1 rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-400" style={{ width: `${x.backlinks ? Math.max(5, (100 * x.backlinks) / maxB) : 0}%` }} /></div></div>, csv: x => x.backlinks }, { h: 'Domains', right: true, cell: x => <span className={x.domains ? '' : 'text-slate-300'}>{fmt(x.domains)}</span>, csv: x => x.domains },
                  { h: 'External links', right: true, cell: x => fmt(x.external), csv: x => x.external }, { h: 'Internal links', right: true, cell: x => fmt(x.internal), csv: x => x.internal }, { h: 'Last seen', cell: x => ago(x.last_seen), csv: x => x.last_seen || '' }]} />
            </Card>
          </div>
        );
      })()}
    </Gate>
  );
}

export function OutboundTab({ b }) {
  const r = useApi(`/businesses/${b.id}/backlink-hub/outbound`);
  const [view, setView] = useState('all'); // all | follow | nofollow
  const d = r.data;
  const all = d?.domains || [];
  const rows = useMemo(() => all.filter(x => view === 'all' || (view === 'follow' ? x.links - x.nofollow > 0 : x.nofollow >= x.links)), [all, view]);
  return (
    <Gate r={r} d={d}>
      {d && d.state === 'ok' && (() => {
        const nof = all.reduce((n, x) => n + (x.nofollow || 0), 0), links = d.total_links ?? all.reduce((n, x) => n + x.links, 0);
        const follow = Math.max(0, links - nof);
        const top = all.slice().sort((x, y) => y.links - x.links)[0];
        const maxL = Math.max(1, ...all.map(x => x.links));
        const onlyFollow = all.filter(x => x.links - x.nofollow > 0).length;
        return (
          <div className="space-y-3">
            <Tiles cols="lg:grid-cols-4" items={[
              { label: 'Outbound domains', value: all.length, sub: `Websites your pages link to`, onClick: () => setView('all'), active: view === 'all' },
              { label: 'Outbound links', value: links, sub: `From ${fmt(d.pages)} page${d.pages === 1 ? '' : 's'} of your site` },
              { label: 'Follow links out', value: follow, sub: links ? `${Math.round(100 * follow / links)}% of the links: they pass your value on` : '', tone: follow ? 'text-sky-600' : '', bar: links ? 100 * follow / links : 0, barColor: '#38bdf8', onClick: () => setView(view === 'follow' ? 'all' : 'follow'), active: view === 'follow' },
              { label: 'Nofollow links out', value: nof, sub: links ? `${Math.round(100 * nof / links)}% of the links` : '', bar: links ? 100 * nof / links : 0, barColor: '#94a3b8', onClick: () => setView(view === 'nofollow' ? 'all' : 'nofollow'), active: view === 'nofollow' },
            ]} />
            {top && <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-4 py-2.5 text-13 text-slate-700 ring-1 ring-slate-200"><Info size={15} className="mt-0.5 shrink-0 text-slate-500" /><span>You link most to <b>{top.domain}</b> ({fmt(top.links)} link{top.links === 1 ? '' : 's'} from {fmt(top.pages)} page{top.pages === 1 ? '' : 's'}). {onlyFollow ? `${onlyFollow} of ${all.length} sites get at least one follow link from you: check that you trust each of them.` : 'Every outbound link is nofollow.'}</span></div>}
            <Card pad={false} title="Outbound domains" subtitle={`${fmt(rows.length)}${view !== 'all' ? ` of ${fmt(all.length)}` : ''} websites your own pages link to, read now from ${fmt(d.pages)} pages of your site`}>
              <SimpleTable name="outbound-domains" empty="Your pages link to no other website." rows={rows} searchOf={x => `${x.domain} ${x.anchor || ''}`}
                bar={<div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Link type">{[['all', 'All', all.length], ['follow', 'Gets a follow link', onlyFollow], ['nofollow', 'Nofollow only', all.length - onlyFollow]].map(([k, l, n]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`rounded-full px-2.5 py-1 text-12.5 cursor-pointer ring-1 ring-inset ${view === k ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <span className="tabular-nums text-slate-400">{n}</span></button>)}</div>}
                columns={[{ h: 'Website', cell: x => <a href={`https://${x.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline">{x.domain}<ExternalLink size={11} className="text-slate-400" /></a>, csv: x => x.domain },
                  { h: 'Pages linking', right: true, cell: x => fmt(x.pages), csv: x => x.pages },
                  { h: 'Links', right: true, cell: x => <div className="ml-auto w-24"><div className="text-right font-semibold text-slate-900">{fmt(x.links)}</div><div className="mt-1 h-1 rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-400" style={{ width: `${Math.max(5, (100 * x.links) / maxL)}%` }} /></div></div>, csv: x => x.links },
                  { h: 'Follow', right: true, cell: x => { const f = Math.max(0, x.links - x.nofollow); return <span className={f ? 'font-medium text-sky-700' : 'text-slate-300'} title={`${f} follow, ${x.nofollow} nofollow`}>{f}</span>; }, csv: x => Math.max(0, x.links - x.nofollow) },
                  { h: 'Nofollow', right: true, cell: x => <span className={x.nofollow ? 'text-slate-700' : 'text-slate-300'}>{fmt(x.nofollow)}</span>, csv: x => x.nofollow },
                  { h: 'Example anchor', cell: x => x.anchor || '—', cls: 'text-slate-500 max-w-[260px] truncate' }]} />
            </Card>
          </div>
        );
      })()}
    </Gate>
  );
}
