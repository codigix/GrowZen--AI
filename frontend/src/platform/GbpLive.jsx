import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Star, Image as ImageIcon, MessageSquare, Phone, Navigation, MousePointerClick, Search, Eye, MapPin, Globe, ExternalLink, AlertTriangle, PlugZap, Newspaper, Tag, CalendarX } from 'lucide-react';
import { Card, Badge, Button, ErrorNote, useAction, SkPage } from './SeoUi';
import { api, useApi, fmtDateTime, fmt } from './seoApi';
import { usePager, Pager, useSorted, SortTh } from './DataTable';

/**
 * "Live from Google": everything read from the project's Google Business Profile after its Google account is
 * connected: profile, hours, photos, posts, attributes, the searches that found it, reviews and 30 days of
 * customer actions. Data: GET /businesses/{id}/gbp/live (stored by POST /businesses/{id}/sync, which also runs
 * on the schedule). The page re-syncs by itself when the stored data is older than STALE_MIN.
 */

const STALE_MIN = 10;
const TODAY = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'][new Date().getDay()];
const DAY_NAMES = { MONDAY: 'Mon', TUESDAY: 'Tue', WEDNESDAY: 'Wed', THURSDAY: 'Thu', FRIDAY: 'Fri', SATURDAY: 'Sat', SUNDAY: 'Sun' };
const hm = (t) => (t ? `${String(t.hours || 0).padStart(2, '0')}:${String(t.minutes || 0).padStart(2, '0')}` : '');
const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const pretty = (id) => String(id || '').replace(/^has_|^is_|^pay_|^wi_fi$/g, m => (m === 'wi_fi' ? 'Wi-Fi' : '')).replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
const POST_TONE = { LIVE: 'green', PROCESSING: 'amber', REJECTED: 'red' };

const kwImpr = (k, key) => (key === 'keyword' ? k.keyword : k.impressions ?? (k.below != null ? k.below - 0.5 : null));

/** The searches that showed the profile: sortable, searchable and paged (Google rounds low values to "< n"). */
/** A wrapped list of chips that shows the first few and folds the rest. */
function Chips({ items, limit = 10, mb = false }) {
  const [all, setAll] = useState(false);
  return (
    <div className={mb ? 'mb-3' : ''}>
      <div className="flex flex-wrap gap-1.5">{all ? items : items.slice(0, limit)}</div>
      {items.length > limit && <button type="button" onClick={() => setAll(v => !v)} className="mt-1.5 cursor-pointer text-12 font-semibold text-indigo-600 hover:underline">{all ? 'Show fewer' : `+${items.length - limit} more`}</button>}
    </div>
  );
}

/** The ten searches that showed the profile most, as bars; the full sortable list opens below on demand. */
function TopSearches({ keywords }) {
  const [open, setOpen] = useState(false);
  const val = (k) => k.impressions ?? (k.below != null ? k.below - 0.5 : 0);
  const top = [...keywords].sort((a, b) => val(b) - val(a)).slice(0, 10);
  const max = Math.max(1, ...top.map(val));
  return (
    <div>
      <ul className="space-y-1.5 px-5 py-3">
        {top.map(k => (
          <li key={k.keyword} className="grid grid-cols-[minmax(0,13rem)_1fr_3.5rem] items-center gap-3 text-13 sm:grid-cols-[minmax(0,16rem)_1fr_4rem]">
            <span className="truncate text-slate-800" title={k.keyword}>{k.keyword}</span>
            <div className="h-2.5 rounded-full bg-slate-100"><div className="h-2.5 rounded-full bg-indigo-500" style={{ width: `${Math.max(3, (val(k) / max) * 100)}%` }} /></div>
            <span className="text-right font-bold tabular-nums text-slate-900">{k.impressions != null ? fmt(k.impressions) : `< ${k.below}`}</span>
          </li>))}
      </ul>
      <div className="border-t border-slate-100 px-5 py-2"><button type="button" onClick={() => setOpen(v => !v)} className="cursor-pointer text-12.5 font-semibold text-indigo-600 hover:underline">{open ? 'Hide the full list' : `All ${keywords.length} searches`}</button></div>
      {open && <TopSearches keywords={keywords} />}
    </div>
  );
}

function SearchKeywordsTable({ keywords, pad }) {
  const [q, setQ] = useState('');
  const kept = useMemo(() => { const n = q.trim().toLowerCase(); return n ? keywords.filter(k => String(k.keyword).toLowerCase().includes(n)) : keywords; }, [keywords, q]);
  const { sorted, sort, onSort } = useSorted(kept, kwImpr);
  const pager = usePager(sorted, { size: 10, resetKey: q });
  return (
    <>
      {keywords.length > 10 && <div className={`${pad} py-2 border-b border-slate-100`}><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search these keywords" aria-label="Search these keywords" className="h-8 w-full max-w-xs px-3 text-13 rounded-md border border-slate-200 bg-white focus:border-indigo-400 outline-none" /></div>}
      <div className="max-h-80 overflow-auto"><table className="w-full text-13"><thead className="sticky top-0 bg-slate-50 text-11.5 text-slate-500"><tr><SortTh id="keyword" sort={sort} onSort={onSort} className={`${pad} py-2`}>Search</SortTh><SortTh id="impressions" sort={sort} onSort={onSort} right first="desc" className={`${pad} py-2`}>Impressions</SortTh></tr></thead>
        <tbody className="divide-y divide-slate-100">{pager.rows.map(k => <tr key={k.keyword}><td className={`${pad} py-2 text-slate-800`}>{k.keyword}</td><td className={`${pad} py-2  tabular-nums`}>{k.impressions != null ? fmt(k.impressions) : <span className="text-slate-400">&lt; {k.below}</span>}</td></tr>)}
          {!pager.rows.length && <tr><td colSpan={2} className="px-5 py-6 text-center text-slate-500">No keyword matches.</td></tr>}</tbody></table></div>
      <Pager p={pager} label="keywords" />
    </>
  );
}

function Tile({ icon: Icon, label, value, sub, tone = 'indigo' }) {
  const tones = { indigo: 'bg-indigo-50 text-indigo-500', emerald: 'bg-emerald-50 text-emerald-500', amber: 'bg-amber-50 text-amber-500', sky: 'bg-sky-50 text-sky-500', violet: 'bg-violet-50 text-violet-500' };
  return (
    <div className="ai-glass-card rounded p-3.5 flex items-center gap-3 min-w-0">
      <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${tones[tone]}`}><Icon size={17} /></span>
      <div className="min-w-0"><div className="text-11.5 font-semibold  tracking-wide text-slate-400 truncate">{label}</div><div className="text-20 leading-tight font-bold text-slate-900 tabular-nums">{value ?? '—'}</div>{sub && <div className="text-11.5 text-slate-500 truncate">{sub}</div>}</div>
    </div>
  );
}

const Label = ({ children }) => <div className="text-11 font-semibold   text-slate-400 mb-1.5">{children}</div>;

function Hours({ hours, special }) {
  const by = {};
  (hours?.periods || []).forEach(p => { (by[p.openDay] = by[p.openDay] || []).push(hm(p.openTime) === '00:00' && ['24:00', '00:00'].includes(hm(p.closeTime)) ? 'Open 24 hours' : `${hm(p.openTime)}–${hm(p.closeTime)}`); });
  return (
    <div>
      <ul className="text-13 divide-y divide-slate-100">
        {Object.keys(DAY_NAMES).map(d => <li key={d} className={`flex justify-between py-1.5 px-2 -mx-2 rounded ${d === TODAY ? 'bg-indigo-50' : ''}`}><span className={d === TODAY ? 'font-semibold text-indigo-700' : 'text-slate-600'}>{DAY_NAMES[d]}{d === TODAY ? ' · today' : ''}</span><span className={by[d] ? 'text-slate-900 tabular-nums' : 'text-slate-400'}>{by[d] ? by[d].join(', ') : 'Closed'}</span></li>)}
      </ul>
      {special?.length > 0 && (
        <div className="mt-3">
          <Label>Special hours</Label>
          <ul className="text-12.5 space-y-1">{special.slice(0, 6).map(s => <li key={s.date} className="flex justify-between"><span className="text-slate-600 inline-flex items-center gap-1.5"><CalendarX size={12} className="text-slate-400" />{s.date}</span><span className="text-slate-900">{s.closed ? 'Closed' : `${s.open}–${s.close}`}</span></li>)}</ul>
        </div>
      )}
    </div>
  );
}

/** Last month's views, calls, directions and website clicks from Google, each against the month before. */
function PerformanceStrip({ b }) {
  const months = useApi(`/businesses/${b.id}/gbp/reports/growth?months=2`).data?.months || [];
  const last = months[months.length - 1], prev = months[months.length - 2];
  if (!last) return null;
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <div className="mb-2 text-14 font-bold text-slate-900">Last month <span className="ml-1 text-12 font-normal text-slate-500">vs the month before</span></div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-3">
        {[['Profile views', 'views'], ['Calls', 'calls'], ['Directions', 'directions'], ['Website clicks', 'website_clicks']].map(([l, k]) => { const v = last[k] ?? 0, pv = prev?.[k]; const ch = pv ? Math.round(((v - pv) / pv) * 100) : null; return (<div key={k} className="border-l-2 border-indigo-100 pl-3"><div className="text-20 font-bold leading-tight text-slate-900">{v.toLocaleString()}</div><div className="text-12 text-slate-500">{l}</div>{ch != null && <div className={`text-12 font-semibold ${ch >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{ch >= 0 ? '▲' : '▼'} {Math.abs(ch)}%</div>}</div>); })}
      </div>
    </div>
  );
}

export default function GbpLive({ b, toast, onConnect }) {
  const data = useApi(`/businesses/${b.id}/gbp/live`);
  const [busy, error, run] = useAction();
  const [allPhotos, setAllPhotos] = useState(false);
  const tried = useRef(false);
  const d = data.data;
  const live = d?.live;
  const connected = Boolean(d?.linked && d?.connection && d.connection.status === 'active');
  const stale = connected && (!live?.synced_at || Date.now() - new Date(live.synced_at).getTime() > STALE_MIN * 60000);

  const sync = (quiet = false) => run('sync', async () => {
    const r = await api(`/businesses/${b.id}/sync`, { method: 'POST' });
    data.reload(true);
    if (!quiet) toast(`Synced from Google: ${r.reviews} reviews, ${r.photos ?? 0} photos, ${r.posts ?? 0} posts, ${r.keywords ?? 0} search keywords`);
    return r;
  });
  // Pull fresh data when the page opens on stale data, then keep it fresh while the page stays open.
  useEffect(() => { if (stale && !tried.current) { tried.current = true; sync(true); } }, [stale]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!connected) return undefined;
    const t = setInterval(() => { if (document.visibilityState === 'visible') sync(true); }, STALE_MIN * 60000);
    return () => clearInterval(t);
  }, [connected, b.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return data.error ? <ErrorNote>{data.error.message}</ErrorNote> : <SkPage statLabels={["Rating", "Photos", "Calls · 30 days", "Directions · 30 days", "Website clicks", "Search views", "Maps views", "Bookings"]} chart={false} table={0} />;

  if (!d.linked) {
    return (
      <Card><div className="py-6 text-center max-w-md mx-auto">
        <span className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center mx-auto mb-3"><PlugZap size={22} /></span>
        <div className="text-15 font-semibold text-slate-900">{b.name} isn't connected to a Google account yet</div>
        <p className="text-13 text-slate-500 mt-1">Sign in with the Google account that manages this profile. Its photos, posts, hours, reviews, search keywords and customer actions then load here live.</p>
        <Button className="mt-4" variant="primary" icon={PlugZap} onClick={() => onConnect?.('google')}>Connect Google account</Button>
      </div></Card>
    );
  }

  const m = d.metrics;
  const p = d.profile;
  const errors = Object.entries(live?.errors || {});
  const media = live?.media || [];
  const cust = [...(live?.customer_media || [])].sort((x, y) => new Date(y.created || 0) - new Date(x.created || 0));
  const posts = live?.posts || [];
  const keywords = live?.search_keywords || [];
  const split = d.rating_split;
  const totalReviews = Object.values(split).reduce((a, v) => a + v, 0) || 1;

  return (
    <div className="space-y-3">
      {/* The bar above already shows the connection and Sync now: only a problem is said here */}
      {(!connected || d.connection?.last_error) && (
        <div className="rounded bg-amber-50 ring-1 ring-inset ring-amber-200 px-4 py-2.5 flex flex-wrap items-center gap-3 text-13 text-amber-900">
          <AlertTriangle size={16} className="shrink-0 text-amber-600" />
          <span className="flex-1 min-w-[200px]"><b>{connected ? 'Google reported a problem' : 'Google access needs attention'}</b>{d.connection?.last_error ? `: ${d.connection.last_error}` : ' · reconnect the account to read this profile again.'}</span>
          {!connected && <Button size="sm" variant="primary" icon={PlugZap} onClick={() => onConnect?.('google')}>Reconnect</Button>}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      {errors.length > 0 && (
        <div className="rounded bg-amber-50 ring-1 ring-inset ring-amber-200 px-4 py-3 text-12.5 text-amber-900">
          <b>Google didn't return everything.</b> The rest loaded fine.
          <ul className="mt-1 space-y-0.5">{errors.map(([k, v]) => <li key={k}><b className="capitalize">{k.replace('_', ' ')}:</b> {v}</li>)}</ul>
        </div>
      )}

      {/* Key numbers: reputation on the left, the last 30 days of customer activity on the right */}
      {(() => {
        const Stat = ([Ic, tone, label, value, sub]) => (
          <div key={label} className="flex items-center gap-2.5 px-3.5 py-3 min-w-0" title={`${label}: ${value ?? '—'} (${sub})`}>
            <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${tone}`}><Ic size={16} /></span>
            <div className="min-w-0">
              <div className="text-18 leading-tight font-bold text-slate-900 tabular-nums">{value ?? '—'}</div>
              <div className="text-11.5 font-semibold text-slate-600 truncate">{label}</div>
            </div>
          </div>);
        const rep = [[Star, 'bg-amber-50 text-amber-600', 'Rating', m.rating ? `${m.rating}★` : '—', `${fmt(m.review_count || 0)} reviews${m.unreplied_reviews ? ` · ${m.unreplied_reviews} unreplied` : ''}`], [ImageIcon, 'bg-violet-50 text-violet-600', 'Photos', m.photo_count, `${posts.length} posts`]];
        const act = [[Phone, 'bg-emerald-50 text-emerald-600', 'Calls', fmt(m.calls_30), 'last 30 days'], [Navigation, 'bg-sky-50 text-sky-600', 'Directions', fmt(m.directions_30), 'last 30 days'], [MousePointerClick, 'bg-indigo-50 text-indigo-600', 'Website clicks', fmt(m.website_clicks_30), 'last 30 days'],
          [Search, 'bg-violet-50 text-violet-600', 'Search views', fmt(m.views_search_30), 'last 30 days'], [MapPin, 'bg-emerald-50 text-emerald-600', 'Maps views', fmt(m.views_maps_30), 'last 30 days'], [Eye, 'bg-amber-50 text-amber-600', 'Bookings', fmt(m.bookings_30), 'last 30 days']];
        return (
          <div className="rounded-xl bg-white ring-1 ring-slate-200 grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 divide-x divide-y xl:divide-y-0 divide-slate-100 overflow-hidden">{[...rep, ...act].map(Stat)}</div>);
      })()}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3 items-start">
        <div className="space-y-3 min-w-0">
        <Card title="Profile on Google" subtitle="As it is on Google right now">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 text-13">
            <div><Label>Business</Label><div className="font-semibold text-slate-900">{p.name}</div><div className="mt-1 flex flex-wrap gap-1.5">{p.primary_category && <Badge tone="blue">{p.primary_category}</Badge>}{p.secondary_categories.map(c => <Badge key={c} tone="gray">{c}</Badge>)}</div></div>
            <div><Label>Contact</Label><div className="space-y-1 text-slate-700"><div className="flex items-center gap-2"><Phone size={13} className="text-slate-400" />{p.phone || '—'}</div><div className="flex items-center gap-2 truncate"><Globe size={13} className="text-slate-400" />{p.website ? <a href={p.website} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline truncate">{p.website}</a> : '—'}</div></div></div>
            <div className="md:col-span-2"><Label>Address</Label><div className="text-slate-700 flex items-start gap-2"><MapPin size={13} className="text-slate-400 mt-0.5" />{p.address || '—'}{p.service_area ? <span className="text-slate-400"> · serves {p.service_area}</span> : null}</div></div>
            <div className="md:col-span-2"><Label>Description</Label><p className="text-slate-700 leading-relaxed line-clamp-4" title={p.description || undefined}>{p.description || <span className="text-slate-400">No description on Google.</span>}</p></div>
            {(live?.attributes?.length > 0 || live?.service_items?.length > 0) && (
              <div className="md:col-span-2">
                {live.attributes?.length > 0 && <><Label>Attributes</Label><Chips mb items={live.attributes.map(a => <span key={a.id} className="px-2 py-0.5 rounded-full text-12 bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center gap-1"><Tag size={10} />{pretty(a.id).replace(/^Url /, '')}{a.values?.length && a.values[0] !== true ? `: ${a.values.map(v => String(v).replace(/^(sms|tel|mailto):/, '')).join(', ')}` : ''}</span>)} /></>}
                {live.service_items?.length > 0 && <><Label>Services</Label><Chips items={live.service_items.map((s, i) => <span key={i} className="px-2 py-0.5 rounded-full text-12 bg-indigo-50 text-indigo-700 border border-indigo-100" title={s.description || ''}>{pretty(s.name)}</span>)} /></>}
              </div>
            )}
          </div>
        </Card>
        <Card title={`Photos (${media.length})`} subtitle="Live from the profile, with how often each was viewed"
          action={media.length > 8 && <button type="button" onClick={() => setAllPhotos(v => !v)} className="text-12 font-semibold text-indigo-600 hover:underline cursor-pointer">{allPhotos ? 'Show fewer' : `Show all ${media.length}`}</button>}>
          {media.length ? (
            <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-2">
              {(allPhotos ? media : media.slice(0, 8)).map(x => (
                <a key={x.id} href={x.url} target="_blank" rel="noreferrer" className="group relative block aspect-square rounded overflow-hidden bg-slate-100" title={`${x.category || 'Photo'}${x.views ? ` · ${fmt(x.views)} views` : ''}`}>
                  <img src={x.thumb || x.url} alt={x.category || 'Photo'} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                  <span className="absolute left-1 bottom-1 px-1.5 py-0.5 rounded bg-slate-900/70 text-white text-10 font-semibold">{x.category ? String(x.category).replace(/_/g, ' ').toLowerCase() : 'photo'}{x.views ? ` · ${fmt(x.views)}` : ''}</span>
                </a>
              ))}
            </div>
          ) : <p className="text-13 text-slate-500 py-6 text-center">{live?.errors?.media ? 'Google did not return the photos (see above).' : 'No photos on the profile yet.'}</p>}
        </Card>
        {(cust.length > 0 || live?.errors?.customer_media) && (
          <Card title={`Customer photos (${cust.length})`} subtitle="Added by people who visited, newest first. Only Google can remove them.">
            {cust.length ? (
              <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-2">
                {cust.slice(0, 16).map(x => (
                  <a key={x.id} href={x.url} target="_blank" rel="noreferrer" className="group relative block aspect-square rounded overflow-hidden bg-slate-100" title={`${x.by || 'A customer'}${x.created ? ` · ${new Date(x.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`}>
                    <img src={x.thumb || x.url} alt="Customer photo" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                    {x.by && <span className="absolute left-1 bottom-1 max-w-[90%] truncate px-1.5 py-0.5 rounded bg-slate-900/70 text-white text-10 font-semibold">{x.by}</span>}
                  </a>))}
              </div>
            ) : <p className="text-13 text-slate-500 py-4 text-center">Google did not return customer photos: {String(live.errors.customer_media).slice(0, 160)}</p>}
          </Card>)}
        <Card title="Searches that found the profile" subtitle="Last 3 full months, by monthly impressions" pad={false}>
          {keywords.length ? (
            <SearchKeywordsTable keywords={keywords} pad="px-5" />
          ) : <p className="text-13 text-slate-500 px-5 py-8 text-center">{live?.errors?.search_keywords ? 'Google did not return the search keywords (see above).' : 'No search data yet.'}</p>}
        </Card>
        </div>
        <div className="space-y-3 min-w-0">
        {connected && <PerformanceStrip b={b} />}
        <Card title="Opening hours"><Hours hours={p.hours} special={p.special_hours} /></Card>
        <Card title="Reviews" subtitle={`${fmt(m.review_count || 0)} on Google`}>
          <div className="grid grid-cols-1 gap-4">
            <div>
              <div className="flex items-baseline gap-1.5"><span className="text-26 font-bold text-slate-900">{m.rating ?? '—'}</span><Star size={16} className="fill-amber-400 text-amber-400" /></div>
              <ul className="mt-2 space-y-1.5">{[5, 4, 3, 2, 1].map(n => <li key={n} className="flex items-center gap-2 text-12"><span className="w-3 text-slate-500">{n}</span><span className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-amber-400" style={{ width: `${(split[String(n)] / totalReviews) * 100}%` }} /></span><span className="w-6  tabular-nums text-slate-500">{split[String(n)]}</span></li>)}</ul>
            </div>
            <ul className="space-y-2.5">
              {d.recent_reviews.length ? d.recent_reviews.slice(0, 3).map(r => (
                <li key={r.id} className="text-13">
                  <div className="flex items-center gap-2"><span className="font-semibold text-slate-900">{r.author || 'Google user'}</span><span className="text-amber-500 tabular-nums">{'★'.repeat(r.rating)}</span><span className="text-11.5 text-slate-400">{r.date}</span>{!r.replied && <Badge tone="amber">No reply</Badge>}</div>
                  {r.body && <p className="text-slate-600 line-clamp-2">{r.body}</p>}
                  {r.reply && <p className="mt-1 pl-3 border-l-2 border-slate-200 text-12.5 text-slate-500 line-clamp-2"><MessageSquare size={11} className="inline mr-1" />{r.reply}</p>}
                </li>
              )) : <li className="text-13 text-slate-500 py-4 text-center">No reviews yet.</li>}
            </ul>
          </div>
        </Card>
        <Card title={`Posts (${posts.length})`} subtitle="Updates, offers and events on the profile">
          {posts.length ? (
            <ul className="space-y-2.5">
              {posts.slice(0, 4).map(x => (
                <li key={x.id} className="flex gap-3">
                  <span className="w-9 h-9 rounded-full bg-sky-50 text-sky-500 flex items-center justify-center shrink-0"><Newspaper size={15} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5"><Badge tone={POST_TONE[x.state] || 'gray'}>{(x.state || 'LIVE').toLowerCase()}</Badge><span className="text-11.5 text-slate-400">{x.type?.toLowerCase()} · {fmtDateTime(x.created)}</span></div>
                    <p className="text-13 text-slate-700 line-clamp-2 mt-0.5">{x.summary || x.title}</p>
                    {x.url && <a href={x.url} target="_blank" rel="noreferrer" className="text-12 font-semibold text-indigo-600 hover:underline inline-flex items-center gap-1">Open <ExternalLink size={10} /></a>}
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-13 text-slate-500 py-6 text-center">{live?.errors?.posts ? 'Google did not return the posts (see above).' : 'No posts yet.'}</p>}
        </Card>
        </div>
      </div>
    </div>
  );
}
