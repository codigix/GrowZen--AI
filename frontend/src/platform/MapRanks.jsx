import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { AlertTriangle, ArrowDown, ArrowUp, Crosshair, Grid3x3, Layers, MapPin, Plus, RotateCw } from 'lucide-react';
import { Button, ErrorNote, Modal, PageTools, STATUS, Segmented, SkPage, inputCls, useAction, useModulePath, useToast } from './SeoUi';
import AreaRanks from './AreaRanks';
import { CsvButton } from './PositionExtras';
import { downloadCsv } from './DataTable';
import { api, useApi, usePoll, fmtDate, fmtDateTime } from './seoApi';
import { marketOf } from './MarketBadge';
import Select from '../components/Select';

/**
 * Where a business shows on Google Maps for the searches its customers make: one search at a time on a map of points around the pin,
 * or area by area. Positions come from the Google Places API; keywords come from the tracked list and from the searches Google itself reports for the profile.
 */

const OUT = '#e11d48', LOW = '#ea7a34';
const band = (rank) => (rank == null ? { color: OUT, text: '#fff', label: '20+' } : rank <= 3 ? { color: STATUS.good, text: '#fff', label: rank }
  : rank <= 10 ? { color: STATUS.warning, text: '#1f2937', label: rank } : { color: LOW, text: '#fff', label: rank });
const cellsOf = (s) => (s?.points?.length || s?.grid_size ** 2 || 1);
const clean = (t) => t.toLowerCase().split(/\s+/).filter(Boolean).join(' ');
const shortName = (n) => String(n || '').split(/\s[-–—|]\s|\s?\|\s?/)[0].trim() || n; // Maps names often carry a long list of services after a dash

/** The grid on a real OpenStreetMap map: one numbered circle per point that was searched, the business pin in the middle. */
function RankMap({ points, center }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  useEffect(() => {
    const m = L.map(el.current, { scrollWheelZoom: false }).setView(center ? [center.lat, center.lng] : [22.5, 79], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors' }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(el.current);
    return () => { resize.disconnect(); m.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cLat = center?.lat, cLng = center?.lng;
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    layer.current.clearLayers();
    const size = points.length > 40 ? 28 : 36;
    const placed = points.filter(p => p.lat != null && p.lng != null);
    if (cLat != null) L.marker([cLat, cLng], { zIndexOffset: -100, title: 'Your business', icon: L.divIcon({ className: '', iconSize: [52, 52], iconAnchor: [26, 26], html: '<div style="width:52px;height:52px;border-radius:50%;border:3px solid #4338ca;background:rgba(99,102,241,.18)"></div>' }) }).addTo(layer.current);
    placed.forEach(pt => {
      const s = band(pt.rank);
      const icon = L.divIcon({ className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${s.color};color:${s.text};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font:700 12px/1 system-ui">${s.label}</div>` });
      L.marker([pt.lat, pt.lng], { icon, title: pt.rank ? `Position ${pt.rank} from here` : 'Not in the first 20 from here' }).addTo(layer.current);
    });
    const all = [...placed.map(p => [p.lat, p.lng]), ...(cLat != null ? [[cLat, cLng]] : [])];
    if (placed.length) m.fitBounds(L.latLngBounds(all).pad(0.15));
    else if (cLat != null) m.setView([cLat, cLng], 13);
  }, [points, cLat, cLng]);
  return <div ref={el} className="relative isolate z-0 h-[320px] w-full overflow-hidden bg-slate-100 sm:h-[430px]" aria-label="Your position on Google Maps, point by point" />;
}

/** How a number moved since the check before. */
function Move({ now, before, lowerIsBetter }) {
  if (now == null || before == null) return null;
  const d = Math.round((now - before) * 10) / 10;
  if (!d) return <span className="text-11.5 text-slate-500">same as before</span>;
  const good = (d < 0) === !!lowerIsBetter;
  return <span className={`inline-flex items-center gap-0.5 text-12 font-semibold ${good ? 'text-emerald-700' : 'text-rose-700'}`}>{d > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(d)}</span>;
}

const Metric = ({ label, value, move, hint }) => (
  <div className="min-w-0 px-4 py-3">
    <div className="text-12 font-medium text-slate-500">{label}</div>
    <div className="flex items-baseline gap-2"><span className="text-20 font-bold leading-tight tabular-nums text-slate-900">{value}</span>{move}</div>
    {hint && <div className="text-11.5 text-slate-500">{hint}</div>}
  </div>);

const stateOf = (r) => {
  if (!r.latest) return 'Not checked yet';
  return r.latest.found ? `Seen at ${r.latest.found} of ${cellsOf(r.latest)} points` : 'Not in the first 20';
};

/** The searches: what is tracked, what Google says people really typed, and ideas from the profile. */
function Keywords({ rows, now, onPick, google, ideas, onAdd, adding, waiting }) {
  const [text, setText] = useState('');
  const [allGoogle, setAllGoogle] = useState(false);
  const value = clean(text);
  const add = () => { if (value) { onAdd(value); setText(''); } };
  const suggestion = (k, note) => (
    <li key={k} className="flex items-center gap-2 py-1 pl-4 pr-2.5">
      <span className="min-w-0 flex-1"><span className="block break-words text-13 text-slate-800">{k}</span>{note && <span className="block text-11.5 text-slate-500">{note}</span>}</span>
      <button type="button" disabled={!!adding} onClick={() => onAdd(k)} aria-label={`Track ${k}`} title="Track this search" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-indigo-600 hover:bg-indigo-50 cursor-pointer disabled:opacity-40"><Plus size={16} /></button>
    </li>);
  return (
    <>
    <section aria-label="Keywords" className="order-1 rounded-xl bg-white ring-1 ring-slate-200 lg:col-start-1 lg:row-start-1">
      <div className="border-b border-slate-100 px-4 py-3">
        <h2 className="text-14 font-bold text-slate-900">Your keywords <span className="text-12.5 font-semibold text-slate-500 tabular-nums">{rows.length}</span></h2>
        <form onSubmit={e => { e.preventDefault(); add(); }} className="mt-2 flex gap-1.5">
          <input value={text} onChange={e => setText(e.target.value)} maxLength={100} placeholder="Add a search, e.g. lehenga on rent" aria-label="Add a keyword" className={`${inputCls} !h-9 min-w-0 flex-1 text-13`} />
          <Button type="submit" busy={!!adding} disabled={!value}>Add</Button>
        </form>
      </div>
      {rows.length === 0 ? <p className="px-4 py-3 text-13 text-slate-600">No keywords yet. Add one of the searches below to start.</p> : (
        <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto lg:max-h-96">
          {rows.map(r => {
            const on = r.keyword === now, s = r.latest ? band(r.latest.avg_rank) : null;
            return (
              <li key={r.keyword}>
                <button type="button" aria-pressed={on} onClick={() => onPick(r.keyword)} className={`flex w-full items-center gap-2.5 px-4 py-2.5 text-left cursor-pointer ${on ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
                  <span className="min-w-0 flex-1"><span className={`block break-words text-13 ${on ? 'font-semibold text-indigo-800' : 'font-medium text-slate-900'}`}>{r.keyword}</span><span className="block text-11.5 text-slate-500">{waiting.includes(r.keyword) ? 'Checking now…' : stateOf(r)}</span></span>
                  {s && <span title={r.latest.avg_rank == null ? 'Not in the first 20 at any point' : 'Average position where you are seen'} className="flex h-7 min-w-[2.25rem] shrink-0 items-center justify-center rounded-md px-1.5 text-12.5 font-bold tabular-nums" style={{ background: s.color, color: s.text }}>{s.label}</span>}
                </button>
              </li>);
          })}
        </ul>)}
    </section>
    {(google.length > 0 || ideas.length > 0) && <section aria-label="Suggested keywords" className="order-3 divide-y divide-slate-200 rounded-xl bg-white ring-1 ring-slate-200 lg:col-start-1 lg:row-start-2">
      {google.length > 0 && (
        <div className="pb-2 pt-3">
          <h3 className="px-4 text-13 font-bold text-slate-900">People searched these</h3>
          <p className="px-4 pb-1 text-12 text-slate-500">Reported by Google: your profile was shown for them.</p>
          <ul>{(allGoogle ? google : google.slice(0, 6)).map(k => suggestion(k.keyword, k.impressions != null ? `Shown ${k.impressions.toLocaleString('en-IN')} times` : k.below ? `Shown fewer than ${k.below} times` : null))}</ul>
          {google.length > 6 && <button type="button" onClick={() => setAllGoogle(v => !v)} className="px-4 py-1 text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{allGoogle ? 'Show fewer' : `Show all ${google.length}`}</button>}
        </div>)}
      {ideas.length > 0 && (
        <div className="pb-2 pt-3">
          <h3 className="px-4 text-13 font-bold text-slate-900">Ideas from your services</h3>
          <p className="px-4 pb-1 text-12 text-slate-500">Made from your profile. Not measured by Google.</p>
          <ul>{ideas.slice(0, 6).map(k => suggestion(k))}</ul>
        </div>)}
    </section>}
    </>);
}

/** Not found anywhere: what decides it, from this profile's own facts. */
function WhyNot({ b, path }) {
  const facts = [
    ['Main category', b.primaryCategory || 'Not set', `${path('gmb-profile')}?tab=profile`],
    ['Reviews', b.reviewCount ? `${b.reviewCount}${b.rating ? `, rated ${b.rating}` : ''}` : 'None yet', '/reviews']
  ];
  return (
    <div className="border-t border-slate-100 px-4 py-3">
      <p className="text-13 font-semibold text-slate-900">You are not in the first 20 results at any of these points.</p>
      <p className="mt-0.5 text-12.5 text-slate-600">Google ranks Maps results by how well the profile fits the search, how near it is, and how well known it is. Check these first:</p>
      <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-2">{facts.map(([k, v, to]) => <div key={k}><dt className="text-11.5 text-slate-500">{k}</dt><dd className="text-13 text-slate-900">{v} <Link to={to} className="ml-1 text-12.5 font-semibold text-indigo-600 hover:underline">Open</Link></dd></div>)}</dl>
    </div>);
}

function MapView({ b, info, onReload }) {
  const path = useModulePath();
  const scans = useApi(`/businesses/${b.id}/rank-scans`);
  const status = useApi('/status');
  const ready = !status.data || status.data.rank_source === 'google_places';
  const [keyword, setKeyword] = useState('');
  const [scanId, setScanId] = useState(null); // an older check of the keyword, else the latest
  const [size, setSize] = useState(3);
  const [radius, setRadius] = useState(2);
  const [waiting, setWaiting] = useState(null); // {since, keywords, at}: the checks that were started
  const [confirm, setConfirm] = useState(false);
  const [busy, error, run, setError] = useAction();
  const [toast, toastNode] = useToast();

  const all = useMemo(() => (scans.data || []).filter(s => s.data_source !== 'sample'), [scans.data]); // sample results are never shown as positions
  const hidden = (scans.data || []).length - all.length;
  const tracked = info?.keywords || [];
  const trackedKey = tracked.join('|');
  const rows = useMemo(() => {
    const by = {};
    [...all].reverse().forEach(s => { (by[clean(s.keyword)] ||= []).push(s); }); // oldest first
    return [...new Set([...trackedKey.split('|').filter(Boolean).map(clean), ...Object.keys(by)])].map(k => { const h = by[k] || []; return { keyword: k, history: h, latest: h.at(-1) }; });
  }, [all, trackedKey]);
  const have = new Set(rows.map(r => r.keyword));
  const google = (info?.google_searches || []).filter(k => !k.brand && !have.has(k.keyword));
  const listed = new Set(google.map(k => k.keyword));
  const ideas = (info?.profile_searches || []).filter(k => !have.has(k) && !listed.has(k));

  const now = keyword || rows.find(r => r.latest)?.keyword || rows[0]?.keyword || '';
  const row = rows.find(r => r.keyword === now);
  const history = row?.history || [];
  const scan = history.find(s => s.id === scanId) || row?.latest;
  const before = scan ? history[history.findIndex(s => s.id === scan.id) - 1] : null;
  const hasPin = b.lat != null && b.lng != null;
  const center = hasPin ? { lat: b.lat, lng: b.lng } : null;
  const pending = waiting ? waiting.keywords.filter(k => !all.some(s => s.id > waiting.since && clean(s.keyword) === k)) : [];

  usePoll(() => scans.reload(true), waiting != null, 3000);
  useEffect(() => {
    if (!waiting) return;
    if (!pending.length) { setWaiting(null); toast(waiting.keywords.length > 1 ? `${waiting.keywords.length} keywords checked` : 'Check finished'); } else if (Date.now() - waiting.at > 180000) { setWaiting(null); setError(`No result came back for ${pending.map(k => `“${k}”`).join(', ')}. Google may have refused the request. Try again in a few minutes.`); }
  }, [scans.data, waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  const check = (list) => run('check', async () => {
    const since = Math.max(0, ...(scans.data || []).map(s => s.id));
    const sent = [];
    try {
      for (const k of list) { await api(`/businesses/${b.id}/rank-scans`, { method: 'POST', body: { keyword: k, grid_size: size, radius_km: radius } }); sent.push(k); }
    } finally { if (sent.length) { setScanId(null); setWaiting({ since, keywords: sent, at: Date.now() }); } }
  });
  const add = (k) => run('add', async () => { await api(`/businesses/${b.id}/keywords`, { method: 'POST', body: [{ keyword: k }] }); setKeyword(k); setScanId(null); await onReload(); });
  const batch = rows.map(r => r.keyword).slice(0, 10);
  const points = size ** 2;
  const canCheck = hasPin && ready && !waiting;

  if (!info || !scans.data) return scans.error ? <ErrorNote>{scans.error}</ErrorNote> : <SkPage header={false} statLabels={['Seen at', 'Top 3', 'Average']} chartTitle="Map" tableTitle="Keywords" tableHeaders={['Keyword', 'Position']} />;
  const counts = scan ? [['1 to 3', STATUS.good, scan.points.filter(p => p.rank && p.rank <= 3).length], ['4 to 10', STATUS.warning, scan.points.filter(p => p.rank > 3 && p.rank <= 10).length], ['11 to 20', LOW, scan.points.filter(p => p.rank > 10).length], ['Not in the first 20', OUT, scan.points.filter(p => !p.rank).length]] : [];
  const best = scan ? Math.min(...scan.points.filter(p => p.rank).map(p => p.rank)) : Infinity;
  const rivals = scan?.competitors || [];
  return (
    <>
      <PageTools>{rows.length > 1 && <Button size="sm" icon={Layers} disabled={!canCheck} busy={busy === 'check' || waiting?.keywords.length > 1} onClick={() => setConfirm(true)}>Check all ({batch.length})</Button>}</PageTools>
      <ErrorNote>{error}</ErrorNote>
      {!ready && <p className="mb-3 rounded-lg bg-amber-50 px-4 py-2.5 text-13 text-amber-900 ring-1 ring-amber-200">Google Maps results are not set up on the server, so new checks cannot run. Saved checks still show.</p>}
      {!hasPin && <p className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-13 text-amber-900 ring-1 ring-amber-200"><MapPin size={15} />{b.name} has no map pin yet, and the points are placed around it.<Link to={path('gmb-profile')} className="font-semibold underline">Set the pin</Link></p>}
      <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <Keywords rows={rows} now={now} onPick={k => { setKeyword(k); setScanId(null); }} google={google} ideas={ideas} onAdd={add} adding={busy === 'add'} waiting={pending} />
        <div className="order-2 min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <section aria-label="Position on the map" className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <h2 className="break-words text-16 font-bold text-slate-900">{now || 'Add a keyword to start'}</h2>
                <p className="text-12.5 text-slate-500">{scan ? `Checked ${fmtDateTime(scan.created_at)} at ${cellsOf(scan)} points, up to ${scan.radius_km} km each way` : now ? 'Not checked yet' : 'Pick one from the list'}</p>
              </div>
              {history.length > 1 && <Select className="h-9 rounded border border-slate-200 bg-white px-2 text-12.5 text-slate-700" value={scan.id} onChange={e => setScanId(Number(e.target.value))} aria-label="Check to show">{[...history].reverse().map(s => <option key={s.id} value={s.id}>{fmtDateTime(s.created_at)}</option>)}</Select>}
              <Select className="h-9 rounded border border-slate-200 bg-white px-2 text-12.5 text-slate-700" value={size} onChange={e => setSize(Number(e.target.value))} aria-label="Number of points">{[3, 5].map(n => <option key={n} value={n}>{n * n} points</option>)}</Select>
              <Select className="h-9 rounded border border-slate-200 bg-white px-2 text-12.5 text-slate-700" value={radius} onChange={e => setRadius(Number(e.target.value))} aria-label="Distance from your business">{[1, 2, 3, 5, 8, 10].map(n => <option key={n} value={n}>{n} km</option>)}</Select>
              <Button variant="primary" icon={RotateCw} busy={busy === 'check' || pending.includes(now)} disabled={!now || !canCheck} onClick={() => check([now])} title={`Searches Google Maps from ${points} points: ${points} Google requests`}>{pending.includes(now) ? 'Checking…' : scan ? 'Check again' : 'Check now'}</Button>
            </div>
            {scan && (
              <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 border-y border-slate-100 sm:grid-cols-4 sm:divide-y-0">
                <Metric label="Seen at" value={`${scan.found} of ${cellsOf(scan)}`} hint="points" move={before && cellsOf(before) === cellsOf(scan) ? <Move now={scan.found} before={before.found} /> : null} />
                <Metric label="In the top 3 at" value={`${scan.top3} of ${cellsOf(scan)}`} hint="points" move={before && cellsOf(before) === cellsOf(scan) ? <Move now={scan.top3} before={before.top3} /> : null} />
                <Metric label="Average position" value={scan.avg_rank ?? '—'} hint={scan.avg_rank == null ? 'not seen' : 'where you are seen'} move={<Move now={scan.avg_rank} before={before?.avg_rank} lowerIsBetter />} />
                <Metric label="Best position" value={Number.isFinite(best) ? best : '—'} hint={Number.isFinite(best) ? 'at one point' : 'not seen'} />
              </div>)}
            <div className={rivals.length ? 'grid xl:grid-cols-[minmax(0,1fr)_280px]' : ''}>
              <div className="min-w-0">
                <RankMap points={scan?.points || []} center={center} />
                {scan && <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-12.5 text-slate-600">
                  {counts.map(([l, c, n]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: c }} />{l}<b className="tabular-nums text-slate-900">{n}</b></span>)}
                  <CsvButton className="ml-auto" label="Export" title="Download every point of this check as a CSV file" onClick={() => downloadCsv(`maps-grid-${scan.keyword}-${b.name}`, ['Point', 'Latitude', 'Longitude', 'Position on Google Maps (blank = not in the first 20)'], scan.points.map((p, i) => [i + 1, p.lat ?? '', p.lng ?? '', p.rank ?? '']))} />
                </div>}
              </div>
              {rivals.length > 0 && (
                <div className="border-t border-slate-100 xl:border-l xl:border-t-0">
                  <div className="flex items-center justify-between gap-2 px-4 pt-3"><h3 className="text-14 font-bold text-slate-900">Seen most here</h3><CsvButton label="CSV" title="Download these businesses" onClick={() => downloadCsv(`maps-competitors-${scan.keyword}-${b.name}`, ['Business', 'Average position', 'Points in the top 3'], rivals.map(c => [c.name, c.avg_rank ?? '', c.top3 ?? '']))} /></div>
                  <ol className="divide-y divide-slate-100 pb-1">{rivals.map(c => (
                    <li key={c.name} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="flex h-7 min-w-[2.25rem] shrink-0 items-center justify-center rounded-md bg-slate-100 px-1 text-12.5 font-bold tabular-nums text-slate-800" title="Average position">{c.avg_rank}</span>
                      <span className="min-w-0"><span className="block truncate text-13 font-medium text-slate-900" title={c.name}>{shortName(c.name)}</span><span className="block text-12 text-slate-500">Top 3 at {c.top3} of {cellsOf(scan)} points</span></span>
                    </li>))}</ol>
                </div>)}
            </div>
            {scan && !scan.found && <WhyNot b={b} path={path} />}
          </section>
          {history.filter(s => s.avg_rank != null).length > 1 && (
            <section aria-label="Average position over time" className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200">
              <h3 className="text-14 font-bold text-slate-900">Average position over time</h3>
              <p className="text-12.5 text-slate-500">Higher on the chart is better. A gap means you were not in the first 20.</p>
              <div className="mt-2 h-44"><ResponsiveContainer width="100%" height="100%"><LineChart data={history.map(s => ({ date: fmtDate(s.created_at), 'Average position': s.avg_rank }))} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} minTickGap={16} /><YAxis reversed domain={[1, 20]} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} allowDecimals={false} /><Tooltip />
                <Line type="linear" dataKey="Average position" stroke="#6658dd" strokeWidth={2} dot={{ r: 3, fill: '#fff', strokeWidth: 2 }} />
              </LineChart></ResponsiveContainer></div>
            </section>)}
          {hidden > 0 && <p className="flex items-center gap-1.5 text-12.5 text-slate-600"><AlertTriangle size={14} className="text-amber-600" />{hidden} old check{hidden === 1 ? '' : 's'} with sample data {hidden === 1 ? 'is' : 'are'} hidden, because {hidden === 1 ? 'it is' : 'they are'} not real positions.</p>}
        </div>
      </div>
      <Modal open={confirm} title={`Check ${batch.length} keywords`} onClose={() => setConfirm(false)} footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={() => { setConfirm(false); check(batch); }}>Check {batch.length} keywords</Button></>}>
        <p className="text-13 text-slate-700">Each keyword is searched on Google Maps from {points} points, so this makes about <b>{batch.length * points} Google requests</b> on your account.</p>
        {rows.length > batch.length && <p className="mt-2 text-13 text-slate-600">Only the first {batch.length} of your {rows.length} keywords are checked at once.</p>}
      </Modal>
      {toastNode}
    </>
  );
}

/** Where the business shows on Google Maps: point by point around the pin, or area by area. */
export default function MapsRanking({ b }) {
  const path = useModulePath();
  const market = marketOf(b);
  const [view, setView] = useState('map');
  const [anyway, setAnyway] = useState(false);
  const info = useApi(`/businesses/${b.id}/area-ranks`);
  return (
    <div className="min-w-0">
      <Segmented label="Maps view" value={view} onChange={setView} className="mb-3" options={[{ id: 'map', label: 'Around your business', icon: Grid3x3 }, { id: 'areas', label: 'By area', icon: MapPin }]} />
      {info.error && !info.data ? <ErrorNote>{info.error}</ErrorNote> : view === 'areas' ? <AreaRanks b={b} data={info} /> : !market.grid && !anyway ? (
        <div className="mx-auto max-w-xl rounded-xl bg-white px-6 py-8 text-center ring-1 ring-slate-200">
          <Crosshair size={24} className="mx-auto mb-2 text-slate-400" />
          <h2 className="text-15 font-bold text-slate-900">This map is for local businesses</h2>
          <p className="mt-1 text-13 text-slate-600">{b.name} is set as {market.short.toLowerCase()} ({market.label}), so its customers do not search from streets around one address. Its Google positions are a better measure.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2"><Link to={path('organic-rankings')} className="inline-flex h-9 items-center rounded bg-indigo-500 px-4 text-13 font-semibold text-white hover:bg-indigo-600">Open Organic Rankings</Link><Button onClick={() => setAnyway(true)}>Use the map anyway</Button></div>
          <p className="mt-3 text-12 text-slate-500">Also serving customers near one address? Change the market to Local in the profile.</p>
        </div>) : <MapView b={b} info={info.data} onReload={() => info.reload(true)} />}
    </div>
  );
}
