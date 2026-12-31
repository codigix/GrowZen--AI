import SyncNote from './SyncNote';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutDashboard, Store, BarChart3, Star, Newspaper, Image as ImageIcon, MapPinned, ArrowRight, ArrowUpRight, Copy, Phone, Navigation, MousePointerClick, Search, PlugZap, Globe, RefreshCw } from 'lucide-react';
import { ProfileStrength, MissingInfoCard, ShareProfileCard, NewReviewBanner, interactions } from './GbpOverviewExtras';
import { VerificationCard, ManagersCard, AdvertiseCard, DangerCard } from './GbpAdmin';
import { refreshBusinesses, Card, Badge, Button, ErrorNote, StatusPill, areaCls, useAction, useDoubleConfirm, SkStats, SkList, SkScore, SkCard, PageTools } from './SeoUi';
import { api, useApi, fmt } from './seoApi';
import { Growth, Tile as GrowthTile } from './ClientReportPage';
import { usePager, Pager, useSorted, SortTh } from './DataTable';
import { useGbpLive } from './AccessGate';
import { VerifyPill } from './GbpAccounts';
import { GmbSteps } from './AreasPage';
import GbpAnalytics from './GbpAnalytics';
import GbpPerformance from './GbpPerformance';
import { useGrowthReport, GrowthMain, GrowthSide } from './GbpGrowthReport';

/** Where every number on this page comes from, so a calculated or AI figure is never mistaken for Google's own. */
export const SOURCES = {
  google: { label: 'Google API', tone: 'green', hint: 'Supplied by Google Business Profile APIs' },
  calc: { label: 'Codigix calculated', tone: 'blue', hint: 'Calculated by Codigix from the data we hold; not supplied by Google' },
  ai: { label: 'AI generated', tone: 'violet', hint: 'Drafted by AI: review before use' },
  external: { label: 'External API', tone: 'orange', hint: 'From a third-party data provider' },
  crawler: { label: 'Website crawler', tone: 'gray', hint: 'Read from the client website by the Codigix crawler' },
  manual: { label: 'Manual input', tone: 'amber', hint: 'Entered by the team' },
};

export const SourceBadge = ({ type }) => {
  const s = SOURCES[type];
  return s ? <Badge tone={s.tone} title={s.hint}>{s.label}</Badge> : null;
};

export const Sources = ({ types }) => (
  <div className="flex flex-wrap items-center gap-1.5 text-11.5 text-slate-500"><Link to="/data-sources" className="hover:underline" title="Open the list of every data source and the pages that use it">Data source:</Link>{types.map(t => <Link key={t} to="/data-sources"><SourceBadge type={t} /></Link>)}</div>
);

/** Section header: title, one line, and where the data comes from. */
export const SectionHead = ({ title, subtitle, sources = [], children }) => (
  <div className="flex flex-wrap items-end gap-3 mb-3">
    <div className="flex-1 min-w-[240px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-18 font-semibold text-slate-900">{title}</h2>{sources.length > 0 && <Sources types={sources} />}</div>
      {subtitle && <p className="text-13 text-slate-500 mt-0.5">{subtitle}</p>}
    </div>
    {children}
  </div>
);

export const SECTIONS = [
  {
    group: 'Workspace', items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'profile', label: 'Business Profile', icon: Store },
      { id: 'performance', label: 'Performance', icon: BarChart3 },
      { id: 'traffic', label: 'Website traffic', icon: Globe },
      { id: 'reviews', label: 'Reviews & Reputation', icon: Star },
      { id: 'posts', label: 'Posts & Content', icon: Newspaper },
      { id: 'photos', label: 'Photos & Media', icon: ImageIcon },
    ]
  },
];
// These pages live under their own sidebars now (GMB, AI Visibility, Reports, Settings). They are still opened as /gmb-profile?tab=<id>.
export const SIDEBAR_SECTION_IDS = ['gmb-audit', 'local-seo', 'aeo', 'geo', 'competitors', 'ai', 'reports', 'tasks', 'sync', 'settings'];
export const SECTION_IDS = [...SECTIONS.flatMap(g => g.items.map(i => i.id)), ...SIDEBAR_SECTION_IDS];
// Older ?tab= links still land in the right place.
export const TAB_ALIAS = { project: 'overview', live: 'profile', hours: 'profile', faq: 'profile', audit: 'ai', insights: 'performance' };

/** Website traffic (Google Analytics 4) views, shown as an inner sidebar under the Performance item. */
export const TRAFFIC_VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'snap', label: 'Reports snapshot' },
  { id: 'rt', label: 'Realtime overview' },
  { id: 'rtp', label: 'Realtime pages' },
];

/** The website's own icon, for a project whose Google profile has no logo (yet). */
export function siteIcon(website) {
  if (!website) return null;
  try {
    const host = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname;
    return host ? `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(host)}` : null;
  } catch { return null; }
}

/** The business logo from its Google profile, or its first letter when the profile has none. */
export function BusinessAvatar({ name, src, size = 'w-11 h-11', className = '' }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  return (
    <span className={`${size} shrink-0 rounded-full bg-white ring-1 ring-slate-200 overflow-hidden flex items-center justify-center text-slate-500 font-bold ${className}`}>
      {src && !failed ? <img src={src} alt={`${name || 'Business'} logo`} className="w-full h-full object-cover" onError={() => setFailed(true)} /> : <span>{(name || '?').trim().charAt(0).toUpperCase()}</span>}
    </span>
  );
}

const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

const Loading = () => <SkList rows={3} />;

/** The state of the project's Google connection, on the heading line. The project's name is not repeated here: the page heading and the switcher already show it. */
export function ClientBar({ b, onConnect, onSync, syncing = false, version = 0 }) {
  const live = useGbpLive(b);  // the Business Profile data once the project's access steps are done; until then only what the checklist knows
  const linked = live.data ? live.data.linked : Boolean(b.gbp_location && b.connection_id);
  const reload = live.reload;
  const seen = useRef(version);
  useEffect(() => { if (seen.current !== version) { seen.current = version; reload?.(); } }, [version]); // eslint-disable-line react-hooks/exhaustive-deps -- a sync finished: re-read the header's data
  return (
    <>
      <PageTools>
        {b.gbp_location ? <SyncNote business={b} short /> : <span className="text-12 text-slate-500">Not connected to Google</span>}
        {linked ? <Button size="sm" icon={RefreshCw} busy={syncing} disabled={syncing} onClick={onSync}>{syncing ? 'Syncing…' : 'Sync now'}</Button> : <Button size="sm" variant="primary" icon={PlugZap} onClick={() => onConnect?.('google')}>Connect Google account</Button>}
      </PageTools>
      <SyncNote business={b} problems />
    </>
  );
}

function Kpi({ icon: Icon, label, value, sub }) {
  return (
    <div className="ai-glass-card rounded p-3.5 flex items-center gap-3 min-w-0">
      <span className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center shrink-0"><Icon size={17} /></span>
      <div className="min-w-0"><div className="text-11.5 font-semibold text-slate-400 truncate">{label}</div><div className="text-20 leading-tight font-bold text-slate-900 tabular-nums">{value ?? '—'}</div>{sub && <div className="text-11.5 text-slate-500 truncate">{sub}</div>}</div>
    </div>
  );
}

/** The project's progress, month by month: this month's numbers against last month, the 12-month growth chart and the table of changes. */
function ProgressByMonth({ b, go }) {
  const g = useApi(`/businesses/${b.id}/gbp/reports/growth?months=60`);
  const rows = g.data?.months || [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto"><h3 className="text-16 font-semibold text-slate-900">Progress month by month</h3><p className="text-12 text-slate-500">What customers did on the Google profile each month, and how it changed.</p></div>
        <Button size="sm" onClick={() => go('reports')}>Reports and client link</Button>
      </div>
      {!g.data ? <Card><SkList rows={4} avatar={false} /></Card> : rows.length === 0 ? null : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[['Profile views', '#6366f1', 'views'], ['Calls', '#10b981', 'calls'], ['Directions', '#f59e0b', 'directions'], ['Website clicks', '#0ea5e9', 'website_clicks']].map(([label, color, k]) => <GrowthTile key={k} icon={BarChart3} label={label} color={color} rows={rows} k={k} m={g.data.metrics?.[k]} running={g.data.running} />)}
          </div>
          <Growth rows={rows} current={g.data.month} />
        </>
      )}
    </div>
  );
}

export function OverviewSection({ b, go, onOpen }) {
  const live = useApi(`/businesses/${b.id}/gbp/live`);
  const score = useApi(`/businesses/${b.id}/gbp/score`);
  const report = useGrowthReport(b);
  const d = live.data;
  const m = d?.metrics;
  const linked = Boolean(d?.linked);
  const missing = score.data ? [...score.data.items].filter(i => !i.ok).sort((a, c) => (c.weight * (1 - c.score)) - (a.weight * (1 - a.score))).slice(0, 5) : [];
  return (
    <div className="space-y-3">
      {!d ? <div className="space-y-4"><SkStats labels={["Average rating", "Search views · 30 days", "Calls · 30 days", "Website clicks · 30 days"]} /><div className="grid grid-cols-1 xl:grid-cols-3 gap-4"><SkCard title="Profile health score" subtitle="Calculated by Codigix from the profile; not a Google score"><SkScore /></SkCard><SkCard title="Fix next" subtitle="Highest-impact gaps first" className="xl:col-span-2"><SkList rows={4} avatar={false} /></SkCard></div></div> : (
        <>
          {!linked && <div className="rounded bg-amber-50 ring-1 ring-inset ring-amber-200 px-4 py-3 text-13 text-amber-900">This client has no Google account connected, so the numbers below are empty. Use <b>Connect Google account</b> above.</div>}

          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
            {/* Left: who this is, charts, tables and results */}
            <div className="min-w-0 space-y-3">
            <div className="flex min-w-0 flex-col gap-3 rounded-2xl bg-gradient-to-br from-indigo-50 via-white to-sky-50 p-4 ring-1 ring-indigo-100">
              <NewReviewBanner b={b} />
              <div className="flex flex-wrap items-center gap-4">
                <BusinessAvatar name={b.name} src={d?.profile?.logo || b.logo || siteIcon(b.website)} size="w-14 h-14" />
                <div className="min-w-[220px] flex-1">
                  <div className="text-18 font-semibold leading-tight text-slate-900">{b.name}</div>
                  <div className="mt-0.5 text-13 text-slate-500">{[b.primaryCategory || b.primary_category, [b.area, b.city].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'No category or address yet'}</div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-12.5 text-indigo-700"><BarChart3 size={13} />{interactions(m)} customer interactions · last 30 days</div>
                </div>
                {score.data && <div className="rounded-2xl bg-white px-4 py-3 ring-1 ring-indigo-100"><ProfileStrength score={score.data.score} /></div>}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-6">
                {[[Star, 'bg-amber-50 text-amber-600', 'Average rating', m.rating ? `${m.rating}★` : '—', `${fmt(m.review_count || 0)} reviews`],
              [Search, 'bg-violet-50 text-violet-600', 'Search views', fmt(m.views_search_30), 'last 30 days'],
              [MapPinned, 'bg-sky-50 text-sky-600', 'Maps views', fmt(m.views_maps_30), 'last 30 days'],
              [Phone, 'bg-emerald-50 text-emerald-600', 'Calls', fmt(m.calls_30), 'last 30 days'],
              [Navigation, 'bg-orange-50 text-orange-600', 'Directions', fmt(m.directions_30), 'last 30 days'],
              [MousePointerClick, 'bg-indigo-50 text-indigo-600', 'Website clicks', fmt(m.website_clicks_30), 'last 30 days']].map(([Ic, tone, label, value, sub]) => (
                  <div key={label} className="flex items-center gap-2.5 rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200">
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tone}`}><Ic size={15} /></span>
                    <div className="min-w-0"><div className="truncate text-11.5 font-medium text-slate-500">{label}</div><div className="text-18 font-bold leading-tight tabular-nums text-slate-900">{value ?? '—'}</div><div className="truncate text-10.5 text-slate-400">{sub}</div></div>
                  </div>))}
              </div>
            </div>
              <GrowthMain g={report} />
              {linked && <GbpAnalytics b={b} go={go} />}
            </div>
            {/* Right: the QR people scan, and everything to act on */}
            <div className="min-w-0 space-y-3">
            <div className="relative rounded-2xl ring-2 ring-indigo-300 shadow-lg shadow-indigo-100/70">
              <span className="absolute -top-2.5 left-4 z-10 rounded-full bg-indigo-600 px-2.5 py-0.5 text-11 font-bold uppercase tracking-wide text-white">Share &amp; get found</span>
              <ShareProfileCard b={b} compact />
            </div>
              <GrowthSide g={report} />
              <MissingInfoCard b={b} d={d} />
              <GmbSteps b={b} />
            </div>
          </div>
        </>
      )}
      {d && !linked && <ProgressByMonth b={b} go={go} />}
    </div>
  );
}

const kwImpr = (k, key) => (key === 'keyword' ? k.keyword : k.impressions ?? (k.below != null ? k.below - 0.5 : null));

/** The searches that showed the profile: sortable, searchable and paged (Google rounds low values to "< n"). */
function SearchKeywordsTable({ keywords, pad }) {
  const [q, setQ] = useState('');
  const kept = useMemo(() => { const n = q.trim().toLowerCase(); return n ? keywords.filter(k => String(k.keyword).toLowerCase().includes(n)) : keywords; }, [keywords, q]);
  const { sorted, sort, onSort } = useSorted(kept, kwImpr);
  const pager = usePager(sorted, { size: 10, resetKey: q });
  return (
    <>
      {keywords.length > 10 && <div className={`${pad} py-2 border-b border-slate-100`}><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search these keywords" aria-label="Search these keywords" className="h-8 w-full max-w-xs px-3 text-13 rounded-md border border-slate-200 bg-white focus:border-indigo-400 outline-none" /></div>}
      <div className="max-h-96 overflow-auto"><table className="w-full text-13"><thead className="sticky top-0 bg-slate-50 text-11.5 text-slate-500"><tr><SortTh id="keyword" sort={sort} onSort={onSort} className={`${pad} py-2`}>Keyword</SortTh><SortTh id="impressions" sort={sort} onSort={onSort} right first="desc" className={`${pad} py-2`}>Impressions</SortTh></tr></thead>
        <tbody className="divide-y divide-slate-100">{pager.rows.map(k => <tr key={k.keyword}><td className={`${pad} py-2 text-slate-800`}>{k.keyword}</td><td className={`${pad} py-2  tabular-nums`}>{k.impressions != null ? fmt(k.impressions) : <span className="text-slate-400">&lt; {k.below}</span>}</td></tr>)}
          {!pager.rows.length && <tr><td colSpan={2} className="px-5 py-6 text-center text-slate-500">No keyword matches.</td></tr>}</tbody></table></div>
      <Pager p={pager} label="keywords" />
    </>
  );
}

/** Every Google performance metric Google returns for the profile. Anything it does not return is said so, never faked. */
/** A small graph of one number over the period: the line, a soft fill under it, and a dot on the last day. */
function Spark({ values, tone = '#4f46e5', width = 132, height = 40, fluid = false }) {
  const id = React.useId();
  const max = Math.max(...values, 1);
  const n = values.length;
  if (!n) return null;
  const x = (i) => (n === 1 ? width / 2 : 2 + (i / (n - 1)) * (width - 4));
  const y = (v) => height - 3 - (v / max) * (height - 8);
  const flat = max === 1 && values.every(v => v === 0);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(n - 1).toFixed(1)},${height} L${x(0).toFixed(1)},${height} Z`;
  return (
    <svg width={fluid ? '100%' : width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio={fluid ? 'none' : undefined} role="img" aria-label={`Daily values over ${n} days, highest ${max}`} className={fluid ? 'block' : 'shrink-0 overflow-visible'}>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={tone} stopOpacity="0.22" /><stop offset="100%" stopColor={tone} stopOpacity="0" /></linearGradient></defs>
      {!flat && <path d={area} fill={`url(#${id})`} />}
      <path d={line} fill="none" stroke={flat ? '#cbd5e1' : tone} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" vectorEffect={fluid ? 'non-scaling-stroke' : undefined} />
      {!flat && !fluid && <circle cx={x(n - 1)} cy={y(values[n - 1])} r="2.6" fill={tone} />}
    </svg>
  );
}

export function PerformanceMetrics({ b, children }) {
  const live = useApi(`/businesses/${b.id}/gbp/live`);
  const kws = live.data?.live?.search_keywords || [];
  return (
    <GbpPerformance b={b} keywords={kws.length ? <SearchKeywordsTable keywords={kws} pad="px-4" /> : <p className="px-5 py-8 text-center text-13 text-slate-500">No keyword data from Google yet.</p>}>
      {children}
    </GbpPerformance>
  );
}

/** "12 Nov 2026, 3:45 PM": the date and the time (in the viewer's time zone) a review or reply was posted on Google. A date without a time (older rows) shows the date only. */
const stamp = (v) => {
  if (!v) return '';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(v));
  const t = new Date(dateOnly ? `${v}T00:00:00` : v);
  if (Number.isNaN(t.getTime())) return String(v);
  const d = t.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return dateOnly ? d : `${d}, ${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
};

/** One review with its reply written, edited and posted right here (the reply goes to Google when posted). */
function ReviewRow({ b, r, toast, onChanged }) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState(r.reply || '');
  const [busy, error, run] = useAction();
  const draft = () => run('ai', async () => { const x = await api(`/businesses/${b.id}/reviews/${r.id}/draft`, { method: 'POST', body: { language: 'English' } }); setText(x.reply_text || ''); });
  const post = () => run('post', async () => {
    const out = await api(`/businesses/${b.id}/reviews/${r.id}/approve`, { method: 'POST', body: { text } });
    const res = out.task?.result;
    toast(res?.posted ? (res.confirmed === true ? 'Reply posted: Google has it on your Business Profile. Google Maps and Search can take from a few minutes to a few hours to show it.' : res.confirmed === false ? 'Reply sent to Google, but the review does not show it yet. Press Sync from Google in a minute to check.' : 'Reply sent to Google. Maps and Search can take a while to show it.') : "Reply saved, but this client isn't linked to Google, so post it from Google");
    setOpen(false); onChanged();
  });
  const [ask, confirmNode] = useDoubleConfirm();
  const remove = () => ask({ what: `your reply to ${r.author || 'this reviewer'}`, effect: 'The reply is removed from your Google Business Profile. The review itself stays.', onConfirm: () => run('del', async () => { await api(`/businesses/${b.id}/gbp/reviews/${r.id}/reply`, { method: 'DELETE' }); toast('Reply deleted from Google'); setText(''); setOpen(false); onChanged(); }) });
  return (
    <li className="text-13">
      {confirmNode}
      <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-slate-900">{r.author || 'Google user'}</span><span className="text-amber-500">{'★'.repeat(r.rating)}</span><span className="text-11.5 text-slate-400" title="When the customer posted this on Google">{stamp(r.at || r.date)}</span>{!r.replied && <Badge tone="amber">No reply</Badge>}</div>
      {r.body && <p className="text-slate-600 mt-0.5">{r.body}</p>}
      {r.reply && !open && <div className="mt-1 pl-3 border-l-2 border-slate-200"><div className="text-11.5 font-semibold text-slate-600">Your reply{r.repliedAt ? <span className="font-normal text-slate-400"> · {stamp(r.repliedAt)}</span> : null}</div><p className="text-12.5 text-slate-500">{r.reply}</p></div>}
      {open ? (
        <div className="mt-2 space-y-2">
          <textarea rows={4} className={areaCls} value={text} onChange={e => setText(e.target.value)} placeholder="Write a reply, or let AI draft one and edit it" />
          <ErrorNote>{error}</ErrorNote>
          {String(error || '').startsWith('This review') && (
            <div className="flex flex-wrap items-center gap-2 text-12.5">
              <Button size="sm" icon={Copy} onClick={() => { try { navigator.clipboard.writeText(text); toast('Reply copied: paste it under the review on Google Maps'); } catch { toast('Select the reply text and copy it'); } }}>Copy the reply</Button>
              {(b.gbp_status?.maps_url || b.gbp_status?.review_url) && <a href={b.gbp_status.maps_url || b.gbp_status.review_url} target="_blank" rel="noreferrer noopener"><Button size="sm" icon={ArrowUpRight}>Open on Google Maps</Button></a>}
            </div>)}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ai" busy={busy === 'ai'} onClick={draft}>Write with AI</Button>
            <Button size="sm" variant="primary" busy={busy === 'post'} disabled={!text.trim()} onClick={post}>{r.replied ? 'Update reply on Google' : 'Post reply to Google'}</Button>
            <Button size="sm" onClick={() => { setOpen(false); setText(r.reply || ''); }}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="mt-1.5 flex gap-3 text-12.5 font-semibold">
          <button type="button" onClick={() => setOpen(true)} className="text-indigo-600 hover:underline cursor-pointer">{r.replied ? 'Edit reply' : 'Reply'}</button>
          {r.replied && <button type="button" onClick={remove} className="text-slate-400 hover:text-red-600 cursor-pointer">Delete reply</button>}
        </div>
      )}
    </li>
  );
}

export function ReviewsSection({ b, toast = () => { }, startWithAll = false }) {
  const live = useApi(`/businesses/${b.id}/gbp/live`);
  const all = useApi(`/businesses/${b.id}/reviews`);
  const [onlyOpen, setOnlyOpen] = React.useState(!startWithAll);
  const [syncing, syncError, run] = useAction();
  const d = live.data;
  if (!d || !all.data) return all.error ? <ErrorNote>{all.error.message}</ErrorNote> : <div className="space-y-4"><SkStats labels={["Average rating", "Total reviews", "Unanswered", "Response rate"]} /><SkCard title="Reviews"><SkList rows={4} /></SkCard></div>;
  const m = d.metrics;
  const sum = all.data.summary;
  const split = d.rating_split || {};
  const total = Object.values(split).reduce((a, v) => a + v, 0) || 0;
  const rows = all.data.reviews.filter(r => !r.gone_at).map(r => ({ id: r.id, author: r.author, rating: r.rating, body: r.body, date: r.review_date, at: r.review_at, repliedAt: r.replied_at, replied: r.reply_status === 'posted', reply: r.reply_text }));
  const shown = onlyOpen ? rows.filter(r => !r.replied) : rows;
  const positive = [4, 5].reduce((s2, n) => s2 + (split[String(n)] || 0), 0);
  const negative = [1, 2].reduce((s2, n) => s2 + (split[String(n)] || 0), 0);
  const changed = () => { all.reload(true); live.reload(true); };
  const fetchNew = () => run('sync', async () => { const x = await api(`/businesses/${b.id}/sync`, { method: 'POST' }); toast(x.new_reviews ? `${x.new_reviews} new review${x.new_reviews === 1 ? '' : 's'} from Google` : x.reviews === 0 ? 'Google has not published any review for this profile yet' : 'No new reviews on Google'); changed(); });
  return (
    <div className="space-y-4">
      <SectionHead title="Reviews & Reputation" subtitle="Rating, distribution, and replies you write here go to Google" sources={['google', 'calc', 'ai']} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Star} label="Average rating" value={m.rating ? `${m.rating}★` : '—'} sub="Google API" />
        <Kpi icon={Star} label="Total reviews" value={fmt(m.review_count || 0)} sub="Google API" />
        <Kpi icon={Star} label="Unanswered" value={fmt(sum.awaiting_reply)} sub="Codigix calculated" />
        <Kpi icon={Star} label="Response rate" value={sum.count ? `${sum.reply_rate}%` : '—'} sub={`Of ${sum.count} reviews · Codigix calculated`} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        <Card title="Rating distribution" action={<SourceBadge type="google" />}>
          <ul className="space-y-1.5">{[5, 4, 3, 2, 1].map(n => <li key={n} className="flex items-center gap-2 text-12"><span className="w-3 text-slate-500">{n}</span><span className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-amber-400" style={{ width: `${total ? ((split[String(n)] || 0) / total) * 100 : 0}%` }} /></span><span className="w-8  tabular-nums text-slate-500">{split[String(n)] || 0}</span></li>)}</ul>
          <div className="mt-3 flex flex-wrap gap-2 text-12"><StatusPill level="good">{positive} positive (4-5★)</StatusPill><StatusPill level={negative ? 'critical' : 'good'}>{negative} negative (1-2★)</StatusPill></div>
          <p className="text-11.5 text-slate-500 mt-2">Positive / negative is counted from star ratings. AI only drafts a reply: you edit it and choose to post.</p>
        </Card>
        <Card title="Reviews" className="xl:col-span-2" action={<Button size="sm" busy={syncing === 'sync'} onClick={fetchNew}>Fetch new reviews from Google</Button>}>
          <ErrorNote>{syncError}</ErrorNote>
          {sum.count === 0 && d.linked && (b.review_count || 0) > 0 && (
            <div className="mb-3 rounded-lg bg-sky-50 ring-1 ring-sky-200 px-4 py-3 text-13 text-sky-900">
              <div className="font-semibold">Google counts {b.review_count} review{b.review_count === 1 ? '' : 's'}{b.rating ? ` (${b.rating}★)` : ''}, but has not released the text yet</div>
              <p className="mt-1 text-12.5 text-sky-800">The total is already on Google. The review itself (name, text, date) usually follows within hours. Press <b>Fetch new reviews from Google</b> again later and it will appear here, with a bell alert.</p>
            </div>
          )}
          {sum.count === 0 && d.linked && !((b.review_count || 0) > 0) && (
            <div className="mb-3 rounded-lg bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-13 text-amber-900">
              <div className="font-semibold">Google has not published a review for this profile yet</div>
              <p className="mt-1 text-12.5 text-amber-800">This page shows exactly what Google returns, and it returned none. A review you just posted can take from a few minutes to a couple of days to appear, and Google holds back some: reviews from the account that manages the profile, from brand-new accounts, or ones flagged by its spam filter. Also check it was posted on this exact listing (open the review link above and look for the same address). Press <b>Fetch new reviews from Google</b> again later.</p>
            </div>
          )}
          <div className="flex gap-1 mb-3">
            {[[true, `Unanswered (${sum.awaiting_reply})`], [false, `All (${sum.count})`]].map(([v, l]) => (
              <button key={String(v)} type="button" onClick={() => setOnlyOpen(v)} className={`h-8 px-3 rounded text-12.5 font-semibold cursor-pointer ${onlyOpen === v ? 'bg-indigo-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{l}</button>
            ))}
          </div>
          {shown.length === 0 ? <p className="text-13 text-slate-500 py-6 text-center">{onlyOpen ? 'Every review has a reply.' : 'No reviews yet.'}</p> : (
            <ul className="space-y-4 max-h-[32rem] overflow-y-auto pr-1">
              {shown.map(r => <ReviewRow key={`${r.id}-${r.reply || ''}`} b={b} r={r} toast={toast} onChanged={changed} />)}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Sections whose work happens in a dedicated tool: say what is there and where it comes from, then open it. */
const TOOLS = {
  'local-seo': {
    title: 'Local SEO', subtitle: 'Rankings, keywords, NAP and citations for this client', sources: ['external', 'crawler', 'calc'], cards: [
      ['Map rank tracking', 'Google Maps rank, geo-grid ranking by location pin.', '/rank-tracking/geo', 'external'],
      ['Citations & NAP consistency', 'Listings, backlinks and name-address-phone matching.', '/off-page-seo/citations', 'crawler'],
    ]
  },
  aeo: {
    title: 'AEO: Answer Engine Optimization', subtitle: 'Questions and answers that answer engines can use', sources: ['crawler', 'ai', 'calc'], cards: [
      ['FAQs, answers and FAQ schema', 'Manage Q&A for this client; copy ready-made FAQ schema.', 'profile:faq', 'manual'],
      ['AI content & FAQ generation', 'Draft answers from the profile, with nothing invented.', '/ai-content-generation', 'ai'],
    ]
  },
  geo: {
    title: 'GEO: Generative Engine Optimization', subtitle: 'Visibility in AI search such as ChatGPT, Gemini and Perplexity', sources: ['external', 'ai', 'calc'], cards: [
      ['AI search visibility tracking', 'Whether and where this brand is cited by AI answers.', '/geo-optimization', 'external'],
    ]
  },
  competitors: {
    title: 'Competitor Analysis', subtitle: 'Find, add and compare competitors', sources: ['external', 'manual'], cards: [
      ['Maps competitors', 'Compare rating, reviews and photos with the nearby competitors on Google Maps.', '/gmb-profile/competitors', 'external'],
    ]
  },
  reports: {
    title: 'Reports', subtitle: 'Client-wise reports, exports and history', sources: ['calc'], cards: [
      ['Reports & report history', 'Audit, local SEO, review, performance and ranking reports; PDF export.', '/reports', 'calc'],
      ['Leads', 'Leads attributed to this client.', '/leads', 'manual'],
    ]
  },
};

export function ToolSection({ id, go }) {
  const t = TOOLS[id];
  return (
    <div>
      <SectionHead title={t.title} subtitle={t.subtitle} sources={t.sources} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {t.cards.map(([title, text, to, src]) => (
          <Card key={title} title={title} action={<SourceBadge type={src} />}>
            <p className="text-13 text-slate-600">{text}</p>
            {to.startsWith('profile:') ? <Button className="mt-3" size="sm" onClick={() => go('profile', to.split(':')[1])}>Open <ArrowRight size={13} className="ml-1" /></Button>
              : <Link to={to}><Button className="mt-3" size="sm">Open <ArrowRight size={13} className="ml-1" /></Button></Link>}
          </Card>
        ))}
      </div>
    </div>
  );
}

const nice = (v) => String(v || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

const ROLE = { PRIMARY_OWNER: 'Primary owner', OWNER: 'Owner', CO_OWNER: 'Owner', MANAGER: 'Manager', SITE_MANAGER: 'Site manager', COMMUNITY_MANAGER: 'Site manager' };

export function SettingsSection({ b, onConnect, toast = () => { } }) {
  const live = useGbpLive(b);
  const d = live.data;
  return (
    <div className="space-y-4">
      <SectionHead title="Settings & Integrations" subtitle="Google account, permissions and mapped location for this client" sources={['google', 'manual']} />
      {!d ? <SkList rows={4} avatar={false} /> : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          <Card title="Connected Google account">
            {d.linked ? (
              <dl className="text-13 grid grid-cols-[140px_1fr] gap-y-2">
                <dt className="text-slate-500">Account</dt><dd className="text-slate-900">{d.connection?.email || '—'}</dd>
                <dt className="text-slate-500">Status</dt><dd><Badge tone={d.connection?.status === 'active' ? 'green' : 'amber'}>{d.connection?.status || 'unknown'}</Badge></dd>
                <dt className="text-slate-500">Access role</dt><dd className="text-slate-900">{ROLE[d.status?.account_role] || (d.status?.account_type === 'PERSONAL' ? 'Personal Google account (Google gives no role for these)' : 'Not given by Google')}</dd>
                <dt className="text-slate-500">Google profile</dt><dd className="text-slate-900">{b.gbp_location ? (d.status?.maps_url ? <a href={d.status.maps_url} target="_blank" rel="noreferrer" className="font-semibold text-indigo-600 hover:underline">{b.name}</a> : b.name) : '—'}{b.gbp_location && b.address && <span className="block text-12.5 text-slate-500">{b.address}</span>}</dd>
                <dt className="text-slate-500">Verification</dt><dd><VerifyPill state={d.verification} /></dd>
              </dl>
            ) : <p className="text-13 text-slate-600">No Google account is connected to this client.</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="primary" icon={PlugZap} onClick={() => onConnect?.('google')}>{d.linked ? 'Connect another account / add locations' : 'Connect Google account'}</Button>
              <Link to="/google-integrations"><Button>All connected accounts</Button></Link>
            </div>
          </Card>
          <Card title="Integrations">
            <p className="text-13 text-slate-600">Search Console, WordPress publishing and other connections are managed on the integrations page. Disconnecting a Google account is done there (admin only).</p>
            <Link to="/google-integrations"><Button className="mt-3">Open integrations</Button></Link>
          </Card>
          {d.linked && <VerificationCard b={b} state={d.verification} onChanged={() => live.reload(true)} toast={toast} />}
          {d.linked && <ManagersCard b={b} toast={toast} />}
          <AdvertiseCard />
          {d.linked && <div className="xl:col-span-2"><DangerCard b={b} onChanged={async () => { await refreshBusinesses(); live.reload(true); }} toast={toast} /></div>}
        </div>
      )}
    </div>
  );
}
