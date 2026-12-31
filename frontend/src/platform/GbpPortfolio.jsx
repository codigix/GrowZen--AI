import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Phone, ExternalLink, MapPin, Star, CheckCircle2, AlertTriangle, RefreshCw, Eye, MousePointerClick, MessageSquare, Layers, Search, LayoutDashboard, ClipboardCheck, MessageCircle, Trash2, Plus } from 'lucide-react';
import { Card, Button, Badge, ErrorNote, SkList, Segmented, Modal, useAction, refreshBusinesses, useSeoBusiness, PageTools } from './SeoUi';
import DataTable from './DataTable';
import { api, useApi } from './seoApi';
import { Delta, Spark } from './StatBits';
import { BusinessAvatar } from './GbpWorkspace';

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
const ago = (iso) => { if (!iso) return 'never'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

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

// Where each "needs attention" line is fixed (the lines are written by the server: routers/gbp_portfolio.py).
const FIXES = [
  [/not connected|connection needs/i, '/gmb-profile/onboarding', 'Connect'],
  [/without a reply/i, '/gmb-profile/reviews', 'Reply'],
  [/no post in/i, '/google-posts', 'Write a post'],
  [/waits? for approval/i, '/gmb-automation?tab=queue', 'Approve'],
  [/profile is|under google/i, '/gmb-profile/profile', 'Check profile']
];
const fixFor = (line) => FIXES.find(([re]) => re.test(line)) || [null, '/gmb-profile/project', 'Open'];
const measured = (p) => (p.months || []).some((m) => m?.actions != null); // no saved Google day at all: a dash, never a zero

function Stat({ icon: Icon, label, value, foot, spark, tone, onClick }) {
  const Wrap = onClick ? 'button' : 'div';
  return (
    <Wrap type={onClick ? 'button' : undefined} onClick={onClick} className={`min-w-0 rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200 ${onClick ? 'cursor-pointer transition hover:shadow-md hover:ring-indigo-300' : ''}`}>
      <div className="flex items-center gap-2 text-12 font-semibold text-slate-500"><span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: `${tone}1a`, color: tone }}><Icon size={14} /></span>{label}</div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <span className="text-24 font-bold leading-none tabular-nums text-slate-900">{value}</span>
        {spark && <Spark values={spark} tone={tone} width={96} height={32} />}
      </div>
      <div className="mt-2 min-h-[18px] text-11.5 text-slate-500">{foot}</div>
    </Wrap>
  );
}

const Mini = ({ label, value, foot }) => (
  <div className="min-w-0 px-3 py-2.5">
    <div className="truncate text-11 font-semibold text-slate-500">{label}</div>
    <div className="text-16 font-bold tabular-nums text-slate-900">{value}</div>
    <div className="min-h-[18px] text-11 text-slate-500">{foot}</div>
  </div>
);

/** One business, full width: who it is, how it performed in 30 days, what to do next. */
function BusinessRow({ p, onOpen, go, onOffboard }) {
  const now = p.insights.now, before = p.insights.before;
  const has = measured(p);
  const n = p.profile?.reviews || 0;
  const site = p.website ? (/^https?:/.test(p.website) ? p.website : `https://${p.website}`) : null;
  return (
    <article className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 transition hover:shadow-md hover:ring-indigo-200">
      <div className="flex flex-wrap items-start gap-3">
        <BusinessAvatar name={p.name} src={p.logo} size="w-12 h-12" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => onOpen(p.id)} className="cursor-pointer text-left text-16 font-bold leading-snug text-slate-900 hover:text-indigo-700">{p.name}</button>
            <Badge tone={p.attention.length ? 'amber' : 'green'}>{p.attention.length ? `${p.attention.length} to fix` : 'All good'}</Badge>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-12 text-slate-500">
            <span>{p.category || 'No category'}</span>
            <span className="inline-flex items-center gap-1"><Star size={12} className="text-amber-400" fill="currentColor" />{n ? `${p.profile.rating} · ${fmt(n)} reviews` : 'No reviews yet'}</span>
            {p.phone && <span className="inline-flex items-center gap-1"><Phone size={12} />{p.phone}</span>}
            {p.hours && <span className="inline-flex items-center gap-1"><Clock size={12} />{p.hours}</span>}
            {site && <a href={site} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-600 hover:underline">Website <ExternalLink size={11} /></a>}
          </div>
          <div className="mt-0.5 flex items-start gap-1 text-12 text-slate-500"><MapPin size={12} className="mt-0.5 shrink-0" /><span className="min-w-0 truncate">{p.address || p.city || 'No address'}</span></div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="primary" icon={LayoutDashboard} onClick={() => onOpen(p.id)}>Dashboard</Button>
          <Button size="sm" icon={ClipboardCheck} onClick={() => go(p.id, '/gmb-profile/gmb-audit')}>Audit</Button>
          <Button size="sm" icon={MessageCircle} onClick={() => go(p.id, '/gmb-profile/reviews')}>Reviews</Button>
          {p.can_manage && <button type="button" title="Offboard: remove from GMB and clear its data" aria-label={`Offboard ${p.name}`} onClick={() => onOffboard(p)} className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 ring-1 ring-inset ring-slate-200 hover:bg-rose-50 hover:text-rose-700"><Trash2 size={14} /></button>}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 divide-slate-100 rounded-xl bg-slate-50 md:grid-cols-5 md:divide-x">
        <Mini label="Profile views" value={has ? fmt(now.views) : '—'} foot={has ? <Delta now={now.views} before={before.views} /> : 'No Google data yet'} />
        <Mini label="Calls" value={has ? fmt(now.calls) : '—'} foot={has ? <Delta now={now.calls} before={before.calls} /> : ''} />
        <Mini label="Directions" value={has ? fmt(now.directions) : '—'} foot={has ? <Delta now={now.directions} before={before.directions} /> : ''} />
        <Mini label="Website clicks" value={has ? fmt(now.website_clicks) : '—'} foot={has ? <Delta now={now.website_clicks} before={before.website_clicks} /> : ''} />
        <Mini label="Posts, 30 days" value={fmt(p.posts.published_30d)} foot={p.posts.scheduled ? `${p.posts.scheduled} scheduled` : p.posts.last ? `Last ${ago(p.posts.last)}` : 'None yet'} />
      </div>
    </article>
  );
}

/** Everything that needs doing, across businesses, each with the button that opens the right page. */
function TodoPanel({ rows, go }) {
  const items = rows.flatMap((p) => p.attention.map((line) => ({ p, line })));
  return (
    <section className="rounded-2xl bg-white ring-1 ring-slate-200">
      <h3 className="flex items-center justify-between border-b border-slate-100 px-4 py-3 text-13 font-bold text-slate-900">To do<span className={`rounded-full px-2 py-0.5 text-11 ${items.length ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{items.length}</span></h3>
      {!items.length ? <p className="flex items-center gap-2 px-4 py-6 text-13 font-semibold text-emerald-700"><CheckCircle2 size={16} />Nothing needs your attention.</p> : (
        <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
          {items.map(({ p, line }) => {
            const [, path, label] = fixFor(line);
            return (
              <li key={`${p.id}:${line}`} className="flex items-center gap-3 px-4 py-3">
                <AlertTriangle size={15} className="shrink-0 text-amber-500" />
                <div className="min-w-0 flex-1"><div className="text-13 font-semibold text-slate-900">{line}</div><div className="truncate text-11.5 text-slate-500">{p.name}</div></div>
                <button type="button" onClick={() => go(p.id, path)} className="shrink-0 cursor-pointer rounded-lg px-2.5 py-1.5 text-12 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-50">{label}</button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** GMB dashboard: totals, then every connected business with its figures, and one list of what needs doing. */
export default function GbpPortfolio({ onOpen }) {
  const data = useApi('/gbp/portfolio');
  const navigate = useNavigate();
  const [, pickBusiness] = useSeoBusiness();
  const [only, setOnly] = useState('all');
  const [off, setOff] = useState(null);
  const [view, setView] = useState('list');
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
  const all = d?.projects || [];
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (d?.projects || []).filter((p) => (only === 'all' || p.attention.length) && (!s || [p.name, p.address, p.city, p.phone, p.category].some((v) => (v || '').toLowerCase().includes(s))));
  }, [d, only, q]);
  // Month by month: one column per saved calendar month (the same months for every business). A month with no saved Google data shows a dash: not measured.
  const monthKeys = (d?.projects?.[0]?.months || []).map(m => m.month);
  const monthLabel = (k) => new Date(`${k}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
  const series = (p) => (p.months || []).map(m => m?.[metric]);
  const latest = (p) => { const v = series(p); let i = v.length - 1; while (i >= 0 && v[i] == null) i--; return { now: i >= 0 ? v[i] : null, before: i > 0 ? v[i - 1] : null }; };
  const span = monthKeys.length ? `(${monthLabel(monthKeys[0])} to ${monthLabel(monthKeys[monthKeys.length - 1])})` : '';
  const monthCols = [
    { id: 'now', header: metric === 'actions' ? 'Actions this month' : 'Views this month', right: true, value: p => latest(p).now, className: 'px-3 py-3 text-right whitespace-nowrap',
      cell: p => { const l = latest(p); if (l.now == null) return <span className="text-slate-300" title="Not measured: no Google data saved yet">—</span>; return <div><b className="text-15 tabular-nums text-slate-900">{fmt(l.now)}</b>{l.before != null && <div className="text-11"><Delta now={l.now} before={l.before} /></div>}</div>; } },
    { id: 'trend', header: `Trend ${span}`, csv: false, className: 'px-3 py-3 min-w-[170px]',
      cell: p => { const pts = series(p).filter(v => v != null); if (pts.length < 2) return <span className="text-11.5 text-slate-400">Needs 2 months of data</span>; return <div title={`${pts.length} months with data: ${pts.map(fmt).join(', ')}`}><Spark values={pts} tone={pts[pts.length - 1] >= pts[0] ? '#059669' : '#e11d48'} width={150} height={38} /></div>; } },
  ];
  const go = (id, path) => { pickBusiness(id); navigate(path); window.scrollTo({ top: 0 }); };
  const anyData = all.some(measured);
  const daily = (key) => (anyData ? Array.from({ length: 30 }, (_, i) => all.reduce((n, p) => n + (p.insights[key][i] || 0), 0)) : null); // all businesses added up, day by day
  const part = (k) => fmt(all.reduce((n, p) => n + (p.insights.now[k] || 0), 0));

  return (
    <div className="space-y-4">
      <PageTools>
        <span className="text-12 text-slate-500">{d ? `Last 30 days · updated ${ago(d.generated_at)}` : ''}{live.busy && <span className="ml-2 text-indigo-600">Reading Google…</span>}</span>
        <Button size="sm" icon={RefreshCw} disabled={live.busy} onClick={() => syncNow(true)}>Refresh from Google</Button>
        <Button size="sm" variant="primary" icon={Plus} onClick={() => navigate('/gmb-profile/onboarding')}>Add business</Button>
      </PageTools>
      <ErrorNote>{data.error?.message}</ErrorNote>
      {live.failed.length > 0 && <div role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-800 ring-1 ring-amber-200">Google could not be read for {live.failed.length} project{live.failed.length === 1 ? '' : 's'}; their figures are from the last successful sync. {live.failed[0].error}</div>}
      {notice && <div role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-12.5 text-emerald-800 ring-1 ring-emerald-200">{notice}</div>}

      {!d ? <Card><SkList rows={5} /></Card> : !all.length ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <Layers size={30} className="mx-auto text-indigo-600" />
          <p className="mt-2 text-14 font-bold text-slate-900">No connected business yet</p>
          <p className="mb-4 text-13 text-slate-500">Connect a Google Business Profile to see its figures here.</p>
          <Button variant="primary" icon={Plus} onClick={() => navigate('/gmb-profile/onboarding')}>Add business</Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat icon={Eye} label="Profile views" tone="#6366f1" value={anyData ? fmt(t.views[0]) : '—'} spark={daily('views')} foot={anyData ? <Delta now={t.views[0]} before={t.views[1]} /> : 'No Google data saved yet'} />
            <Stat icon={MousePointerClick} label="Customer actions" tone="#0ea5e9" value={anyData ? fmt(t.actions[0]) : '—'} spark={daily('actions')} foot={anyData ? `${part('calls')} calls · ${part('directions')} directions · ${part('website_clicks')} clicks` : 'Calls, directions, website clicks'} />
            <Stat icon={MessageSquare} label="Reviews to reply" tone={t.reviews_waiting ? '#f43f5e' : '#10b981'} value={fmt(t.reviews_waiting)} foot={`${t.replied_30d} replied in 30 days`} onClick={t.reviews_waiting ? () => navigate('/gmb-profile/reviews') : undefined} />
            <Stat icon={Layers} label="Connected businesses" tone="#10b981" value={t.projects} foot={t.needs_attention ? `${t.needs_attention} need attention` : 'All clear'} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-15 font-bold text-slate-900">Your businesses <span className="text-slate-400">({rows.length})</span></h2>
            {view === 'list' && <div className="relative w-56"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search businesses" aria-label="Search businesses" className="h-9 w-full rounded-lg bg-white pl-9 pr-3 text-13 ring-1 ring-slate-200 focus:outline-none focus:ring-indigo-300" /></div>}
            <Segmented size="sm" label="Show businesses" value={only} onChange={setOnly} options={[['all', 'All'], ['attention', 'Need attention']]} />
            <Segmented size="sm" label="View" value={view} onChange={setView} options={[['list', 'List'], ['table', 'Monthly table']]} />
          </div>

          {view === 'list' ? (
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
              <div className="min-w-0 space-y-3">
                {rows.length ? rows.map((p) => <BusinessRow key={p.id} p={p} onOpen={onOpen} go={go} onOffboard={setOff} />) : <p className="rounded-2xl bg-white py-8 text-center text-13 text-slate-500 ring-1 ring-slate-200">No business matches.</p>}
              </div>
              <TodoPanel rows={rows} go={go} />
            </div>
          ) : (
            <Card pad={false} title="Month by month" subtitle={metric === 'actions' ? 'Customer actions: calls, direction requests and website clicks.' : 'Profile views on Google Search and Maps.'}
              action={<Segmented size="sm" label="Graph shows" value={metric} onChange={setMetric} options={[['actions', 'Customer actions'], ['views', 'Profile views']]} />}>
              <DataTable bare rows={rows} rowKey={p => p.id} pageSize={10} sizes={[10, 25, 50]} exportName="gmb-businesses" label="businesses" searchPlaceholder="Search businesses" minWidth={980} columnsMenu={false} headClass="bg-slate-100 text-slate-700"
                empty="No business to show."
                columns={[
                  { id: 'business', header: 'Business', value: p => p.name, className: 'px-3 py-3 min-w-[240px]', cell: p => (
                    <button type="button" onClick={() => onOpen(p.id)} className="flex items-center gap-2.5 text-left cursor-pointer group">
                      <BusinessAvatar name={p.name} src={p.logo} size="w-9 h-9" />
                      <span className="min-w-0"><span className="block text-13 font-semibold text-slate-900 group-hover:text-indigo-700 truncate">{p.name}</span><span className="block text-11.5 text-slate-500 truncate">{[p.category, p.city].filter(Boolean).join(' · ') || '—'}</span></span>
                    </button>) },
                  ...monthCols,
                  { id: 'attention', header: 'Needs attention', value: p => p.attention.length, className: 'px-3 py-3 min-w-[190px] max-w-[240px]', cell: p => (p.attention.length ? <span className="text-12 text-amber-800" title={p.attention.join('\n')}>{p.attention[0]}{p.attention.length > 1 ? ` +${p.attention.length - 1} more` : ''}</span> : <Badge tone="green">All good</Badge>) },
                  { id: 'open', header: 'Action', csv: false, right: true, className: 'px-3 py-3 text-right whitespace-nowrap', cell: p => <Button size="sm" variant="primary" icon={LayoutDashboard} onClick={() => onOpen(p.id)}>Dashboard</Button> },
                ]} />
            </Card>
          )}
          <OffboardModal key={off?.id} p={off} onClose={() => setOff(null)} onDone={(m) => { setOff(null); setNotice(m); data.reload(true); }} />
        </>
      )}
    </div>
  );
}
