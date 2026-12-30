import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, Phone, ExternalLink, MapPin, Star, CheckCircle2, PlugZap, AlertTriangle, RefreshCw, Eye, MousePointerClick, MessageSquare, Layers, Search, LayoutDashboard, ClipboardCheck, MessageCircle, Trash2, Plus } from 'lucide-react';
import { Card, Button, Badge, ErrorNote, SkList, Segmented, Modal, useAction, refreshBusinesses, useSeoBusiness } from './SeoUi';
import DataTable from './DataTable';
import { api, useApi } from './seoApi';
import { Delta, Spark } from './StatBits';
import { BusinessAvatar } from './GbpWorkspace';

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
const ago = (iso) => { if (!iso) return 'never'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const sum3 = (x) => (x.calls || 0) + (x.directions || 0) + (x.website_clicks || 0);

function Tile({ icon: Icon, label, value, color, sub, delta, onClick, active }) {
  const Wrap = onClick ? 'button' : 'div';
  return (
    <Wrap type={onClick ? 'button' : undefined} onClick={onClick} className={`rounded-xl bg-white ring-1 px-4 py-3 min-w-0 text-left border-l-4 ${active ? 'ring-indigo-300' : 'ring-slate-200'} ${onClick ? 'cursor-pointer hover:ring-indigo-300 hover:shadow-sm transition' : ''}`} style={{ borderLeftColor: color }}>
      <div className="flex items-center gap-1.5 text-12 font-semibold text-slate-500"><Icon size={13} style={{ color }} />{label}</div>
      <div className="mt-1 flex items-baseline gap-2"><span className="text-24 leading-tight font-bold tabular-nums text-slate-900">{value}</span>{delta}</div>
      {sub && <div className="text-11.5 text-slate-500 mt-0.5 truncate">{sub}</div>}
    </Wrap>
  );
}

/** Offboarding: take a business off the GMB dashboard and clear its GMB data, optionally deleting the whole business. Google itself is never changed. */
function OffboardModal({ p, onClose, onDone }) {
  const [mode, setMode] = useState('gmb');
  const [busy, error, run] = useAction();
  if (!p) return null;
  const go = () => run('off', async () => {
    if (mode === 'all') await api(`/businesses/${p.id}`, { method: 'DELETE' });
    else await api(`/businesses/${p.id}/services/gmb`, { method: 'DELETE' });
    await refreshBusinesses();
    onDone(mode === 'all' ? `${p.name} deleted from the system` : `${p.name} offboarded: GMB data cleared`);
  });
  const opt = (id, title, text) => (
    <label className={`flex gap-3 rounded-lg px-4 py-3 ring-1 ring-inset cursor-pointer ${mode === id ? 'bg-rose-50 ring-rose-300' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}>
      <input type="radio" name="off" className="mt-1 accent-rose-600" checked={mode === id} onChange={() => setMode(id)} />
      <span><span className="block text-13.5 font-semibold text-slate-900">{title}</span><span className="block text-12.5 text-slate-600 mt-0.5">{text}</span></span>
    </label>
  );
  return (
    <Modal open onClose={onClose} width="max-w-lg" title={`Offboard ${p.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={Trash2} busy={busy === 'off'} onClick={go}>{mode === 'all' ? 'Delete business' : 'Offboard from GMB'}</Button></>}>
      <div className="space-y-3">
        {opt('gmb', 'Remove from GMB (keep the business)', 'Unlinks the Google profile and deletes the stored reviews, posts and insights. The business stays for SEO, GEO and AEO.')}
        {opt('all', 'Delete the whole business', 'Removes the business from the system with everything stored for it: audits, keywords, rankings, GMB data and settings.')}
        <p className="text-12 text-slate-500">Your Google Business Profile itself is not changed or deleted. This cannot be undone here; to add it back, onboard it again.</p>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

/** One business as a card: name, status, address, hours, phone, rating and website. */
function BusinessCard({ p, onOpen, go, onOffboard }) {
  const addr = p.address || [p.city].filter(Boolean).join(', ');
  const n = p.profile?.reviews || 0;
  const site = p.website ? (/^https?:/.test(p.website) ? p.website : `https://${p.website}`) : null;
  const Row = ({ icon: I, children }) => <div className="flex items-start gap-2 text-12.5 text-slate-600"><I size={14} className="text-slate-400 shrink-0 mt-0.5" /><span className="min-w-0">{children}</span></div>;
  return (
    <div onClick={(e) => { if (!e.target.closest('a,button')) onOpen(p.id); }} className="rounded-xl bg-white ring-1 ring-slate-200 p-4 flex flex-col gap-3 hover:ring-indigo-300 hover:shadow-md transition min-w-0 cursor-pointer">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BusinessAvatar name={p.name} src={p.logo} size="w-10 h-10" />
          <div className="min-w-0">
            <button type="button" onClick={() => onOpen(p.id)} className="block max-w-full text-left text-14 font-bold text-slate-900 hover:text-indigo-700 cursor-pointer leading-snug truncate">{p.name}</button>
            <div className="text-11.5 text-slate-500 truncate">{p.category || '—'}</div>
          </div>
        </div>
        <span title={p.attention.join('\n')} className="shrink-0"><Badge tone={p.attention.length ? 'amber' : 'green'}>{p.attention.length ? `${p.attention.length} to fix` : 'All good'}</Badge></span>
      </div>
      <div className="space-y-1.5 min-h-[88px]">
        <Row icon={MapPin}><span className="line-clamp-2">{addr || 'No address'}</span></Row>
        <Row icon={Phone}>{p.phone || 'No phone'}</Row>
        <Row icon={Clock}>{p.hours || 'Hours not set'}</Row>
      </div>
      {p.attention.length > 0 && <div className="rounded-md bg-amber-50 px-2.5 py-1.5 text-12 text-amber-800 truncate" title={p.attention.join('\n')}>{p.attention[0]}{p.attention.length > 1 ? ` +${p.attention.length - 1} more` : ''}</div>}
      <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between text-12.5">
        <span className="inline-flex items-center gap-1 text-slate-700"><Star size={14} className="text-amber-400" fill="currentColor" />{n ? <><b>{p.profile?.rating}</b><span className="text-slate-500">({fmt(n)} reviews)</span></> : <span className="text-slate-500">No reviews yet</span>}</span>
        {site && <a href={site} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-600 hover:underline">Website <ExternalLink size={12} /></a>}
      </div>
      <div className="flex items-center gap-1.5">
        <Button size="sm" variant="primary" icon={LayoutDashboard} onClick={() => onOpen(p.id)}>Dashboard</Button>
        <Button size="sm" icon={ClipboardCheck} onClick={() => go(p.id, '/gmb-profile/gmb-audit')}>Audit</Button>
        <Button size="sm" icon={MessageCircle} onClick={() => go(p.id, '/gmb-profile/reviews')}>Reviews</Button>
        <button type="button" title="Offboard: remove from GMB and clear its data" aria-label={`Offboard ${p.name}`} onClick={() => onOffboard(p)} className="ml-auto h-8 w-8 inline-flex items-center justify-center rounded-lg text-rose-700 ring-1 ring-inset ring-rose-200 hover:bg-rose-50 cursor-pointer"><Trash2 size={14} /></button>
      </div>
    </div>
  );
}

/** GMB dashboard: key totals, then one short row per connected project with its actions. */
export default function GbpPortfolio({ onOpen }) {
  const data = useApi('/gbp/portfolio');
  const navigate = useNavigate();
  const [, pickBusiness] = useSeoBusiness();
  const [only, setOnly] = useState('all');
  const [off, setOff] = useState(null);
  const [view, setView] = useState('grid');
  const [q, setQ] = useState('');
  const [metric, setMetric] = useState('actions');
  const [notice, setNotice] = useState('');
  const [live, setLive] = useState({ busy: false, failed: [], at: null });
  const d = data.data;
  // Live figures: the connected projects are read from Google now (those synced in the last 10 minutes are skipped), then the page reloads. The button forces it.
  const syncNow = async (force) => {
    setLive(s => ({ ...s, busy: true }));
    try {
      const r = await api(`/gbp/portfolio/refresh?max_age=${force ? 0 : 10}`, { method: 'POST' });
      setLive({ busy: false, failed: r.failed || [], at: r.at });
    } catch (e) { setLive({ busy: false, failed: [{ id: 0, error: e.message }], at: null }); }
    data.reload(true);
  };
  const first = useRef(false);
  useEffect(() => { if (!first.current) { first.current = true; syncNow(false); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const t = d?.totals;
  const rows = useMemo(() => (d?.projects || [])
    .filter(p => only === 'all' || (only === 'attention' ? p.attention.length : only === 'connected' ? p.google.linked : !p.google.linked))
  , [d, only]);
  // Month by month: one column per saved calendar month (the same months for every business). A month with no saved Google data shows a dash: not measured.
  const monthKeys = (d?.projects?.[0]?.months || []).map(m => m.month);
  const monthLabel = (k, last) => `${new Date(`${k}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}${last ? ' (so far)' : ''}`;
  // One graph per business instead of one column per month: the line runs over the months that have saved Google data (a month without data is skipped, not drawn as zero).
  const series = (p) => (p.months || []).map(m => m?.[metric]).map(v => (v == null ? null : v));
  const latest = (p) => { const v = series(p); let i = v.length - 1; while (i >= 0 && v[i] == null) i--; return { i, now: i >= 0 ? v[i] : null, before: i > 0 ? v[i - 1] : null, v }; };
  const firstLbl = monthKeys.length ? monthLabel(monthKeys[0], false) : '';
  const lastLbl = monthKeys.length ? monthLabel(monthKeys[monthKeys.length - 1], false) : '';
  const monthCols = [
    { id: 'now', header: metric === 'actions' ? 'Actions this month' : 'Views this month', right: true, value: p => latest(p).now, className: 'px-3 py-3 text-right whitespace-nowrap',
      cell: p => { const l = latest(p); if (l.now == null) return <span className="text-slate-300" title="Not measured: no Google data saved yet">—</span>; return <div><b className="text-15 tabular-nums text-slate-900">{fmt(l.now)}</b>{l.before != null && <div className="text-11"><Delta now={l.now} before={l.before} /></div>}</div>; } },
    { id: 'trend', header: `Trend ${firstLbl && lastLbl ? `(${firstLbl} to ${lastLbl})` : ''}`, csv: false, className: 'px-3 py-3 min-w-[170px]',
      cell: p => { const pts = series(p).filter(v => v != null); if (pts.length < 2) return <span className="text-11.5 text-slate-400">Needs 2 months of data</span>; const up = pts[pts.length - 1] >= pts[0]; return <div title={`${pts.length} months with data: ${pts.map(fmt).join(', ')}`}><Spark values={pts} tone={up ? '#059669' : '#e11d48'} width={150} height={38} /></div>; } },
  ];
  const go = (id, path) => { pickBusiness(id); navigate(path); window.scrollTo({ top: 0 }); };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="mr-auto" />
        {d && <span className="text-12 text-slate-400">Updated {ago(d.generated_at)}</span>}
        {live.busy && <span className="text-12 text-indigo-600">Reading Google…</span>}
        <Button size="sm" icon={RefreshCw} disabled={live.busy} onClick={() => syncNow(true)}>Refresh from Google</Button>
      </div>
      <ErrorNote>{data.error?.message}</ErrorNote>
      {live.failed.length > 0 && <div role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-800 ring-1 ring-amber-200">Google could not be read for {live.failed.length} project{live.failed.length === 1 ? '' : 's'}; their figures are from the last successful sync. {live.failed[0].error}</div>}

      {!d ? <Card><SkList rows={5} /></Card> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <Tile icon={Layers} label="Connected businesses" value={t.projects} color="#6366f1" sub="linked to Google" />
            <Tile icon={AlertTriangle} label="Need attention" value={t.needs_attention} color={t.needs_attention ? '#f59e0b' : '#10b981'} sub={t.needs_attention ? 'click to list them' : 'all clear'} onClick={t.needs_attention ? () => setOnly(only === 'attention' ? 'all' : 'attention') : undefined} active={only === 'attention'} />
            <Tile icon={MessageSquare} label="Reviews to reply (all profiles)" value={t.reviews_waiting} color={t.reviews_waiting ? '#f43f5e' : '#10b981'} sub={t.reviews_waiting ? `${t.replied_30d} replied in 30 days · click to answer` : `${t.replied_30d} replied in 30 days`} onClick={t.reviews_waiting ? () => navigate('/gmb-profile/reviews') : undefined} />
            <Tile icon={MousePointerClick} label="Customer actions (30 d)" value={fmt(t.actions[0])} color="#0ea5e9" delta={<Delta now={t.actions[0]} before={t.actions[1]} />} sub="calls, directions, clicks" />
          </div>

          {notice && <div role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-12.5 text-emerald-800 ring-1 ring-emerald-200">{notice}</div>}
          <Card pad={false} title={`Connected businesses (${rows.length})`}
            subtitle={metric === 'actions' ? 'Customer actions (calls, direction requests, website clicks): this month and the trend over the saved months.' : 'Profile views (Google Search and Maps): this month and the trend over the saved months.'}
            action={<div className="flex flex-wrap items-center gap-2"><Segmented size="sm" label="View" value={view} onChange={setView} options={[['grid', 'Grid'], ['table', 'Table']]} />{view === 'table' && <Segmented size="sm" label="Graph shows" value={metric} onChange={setMetric} options={[['actions', 'Customer actions'], ['views', 'Profile views']]} />}<Segmented size="sm" label="Show businesses" value={only} onChange={setOnly} options={[['all', 'All'], ['attention', 'Need attention']]} /></div>}>
            {view === 'grid' ? (
              <div className="p-4 space-y-3">
                <div className="relative max-w-xs"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search businesses" className="w-full h-9 pl-9 pr-3 rounded-lg ring-1 ring-slate-200 text-13 focus:outline-none focus:ring-indigo-300" /></div>
                {(() => { const s = q.trim().toLowerCase(); const list = s ? rows.filter(p => [p.name, p.address, p.city, p.phone, p.category].some(v => (v || '').toLowerCase().includes(s))) : rows;
                  return list.length ? <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">{list.map(p => <BusinessCard key={p.id} p={p} onOpen={onOpen} go={go} onOffboard={setOff} />)}</div> : <p className="text-13 text-slate-500 py-6 text-center">No connected business yet. Onboard one from GMB Onboarding.</p>; })()}
              </div>
            ) : (
            <DataTable bare rows={rows} rowKey={p => p.id} pageSize={10} sizes={[10, 25, 50]} exportName="gmb-businesses" label="businesses" searchPlaceholder="Search businesses" minWidth={980} columnsMenu={false} headClass="bg-slate-100 text-slate-700"
              empty="No connected business yet. Onboard one from GMB Onboarding."
              columns={[
                { id: 'business', header: 'Business', value: p => p.name, className: 'px-3 py-3 min-w-[240px]', cell: p => (
                  <button type="button" onClick={() => onOpen(p.id)} className="flex items-center gap-2.5 text-left cursor-pointer group">
                    <BusinessAvatar name={p.name} src={p.logo} size="w-9 h-9" />
                    <span className="min-w-0"><span className="block text-13 font-semibold text-slate-900 group-hover:text-indigo-700 truncate">{p.name}</span><span className="block text-11.5 text-slate-500 truncate">{[p.category, p.city].filter(Boolean).join(' · ') || '—'}</span></span>
                  </button>) },
                ...monthCols,
                { id: 'attention', header: 'Needs attention', value: p => p.attention.length, className: 'px-3 py-3 min-w-[190px] max-w-[240px]', cell: p => (p.attention.length ? <span className="text-12 text-amber-800" title={p.attention.join('\n')}>{p.attention[0]}{p.attention.length > 1 ? ` +${p.attention.length - 1} more` : ''}</span> : <Badge tone="green">All good</Badge>) },
                { id: 'open', header: 'Action', csv: false, right: true, className: 'px-3 py-3 text-right whitespace-nowrap', cell: p => (
                  <div className="inline-flex items-center gap-1.5">
                    <Button size="sm" variant="primary" icon={LayoutDashboard} onClick={() => onOpen(p.id)}>Dashboard</Button>
                    <Button size="sm" icon={ClipboardCheck} onClick={() => go(p.id, '/gmb-profile/gmb-audit')}>Audit</Button>
                    <Button size="sm" icon={MessageCircle} onClick={() => go(p.id, '/gmb-profile/reviews')}>Reviews</Button>
                    <button type="button" title="Offboard: remove from GMB and clear its data" aria-label={`Offboard ${p.name}`} onClick={() => setOff(p)} className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg text-12 font-semibold text-rose-700 ring-1 ring-inset ring-rose-200 hover:bg-rose-50 cursor-pointer"><Trash2 size={13} />Offboard</button>
                  </div>) },
              ]} />
            )}
          </Card>
          <OffboardModal key={off?.id} p={off} onClose={() => setOff(null)} onDone={(m) => { setOff(null); setNotice(m); data.reload(true); }} />
        </>
      )}
    </div>
  );
}
