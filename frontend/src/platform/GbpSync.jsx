import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { ErrorNote, SkPage, useToast } from './SeoUi';
import { api, useApi, fmt, fmtDate, fmtDateTime } from './seoApi';
import { CsvButton } from './PositionExtras';
import { downloadCsv } from './DataTable';

/**
 * Sync History: is Google's data fresh, what came in, which searches Google reported, and everything done on the profile, day by day.
 * "Sync now" is in the page heading on every GMB page, so it is not repeated here.
 */

const card = 'overflow-hidden rounded-xl bg-white ring-1 ring-slate-200';
const FIRST = 8;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const plain = (v) => String(v || '').toLowerCase().replace(/_/g, ' ');
const cap = (v) => v.replace(/^./, c => c.toUpperCase());
const quote = (xs) => xs.map(x => `“${x}”`).join(', ');
const month = (iso, year) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { month: 'short', ...(year ? { year: 'numeric' } : {}) });
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${plural(Math.round(m / 60), 'hour')} ago` : `${plural(Math.round(m / 1440), 'day')} ago`; };

/* ---- What was done, in plain words. Only actions on the Google profile are listed; the rest of the project has its own pages. ---- */

const FIELD = { phoneNumbers: 'phone numbers', title: 'name', websiteUri: 'website', profile: 'description', regularHours: 'opening hours', specialHours: 'special hours', moreHours: 'more hours', openInfo: 'opening status', serviceItems: 'services', storefrontAddress: 'address', serviceArea: 'service area', placeActionLinks: 'booking links', booking_url: 'booking link', action_links: 'booking links', additional_phones: 'extra phones' };
const fields = (l) => [...new Set((l || []).map(f => FIELD[f] || plain(f)))].join(', ');
const LISTING = { listed: 'It is there and matches', missing: 'Not found', inconsistent: 'Found, but the details differ', unchecked: 'Could not be checked' };
const errorsOf = (d) => Object.keys(d.errors || {}).map(plain).join(', ');
const AREAS = { sync: 'Syncs', profile: 'Profile', post: 'Posts', review: 'Reviews', photo: 'Photos', keyword: 'Keywords', other: 'Other' };
const kindArea = (k) => ({ gbp_post: 'post', review_reply: 'review', gbp_photo: 'photo', keyword_add: 'keyword', profile_edit: 'profile' }[k] || 'other');
const kindName = (k) => ({ gbp_post: 'post', review_reply: 'review reply', gbp_photo: 'photo', keyword_add: 'keyword', profile_edit: 'profile change' }[k] || 'item');
const coded = (d) => `${d.error || 'No reason was given.'}${d.code ? ` (code ${d.code})` : ''}`;
const SAY = {
  gbp_synced: d => ['sync', 'Synced from Google', `${plural(d.reviews ?? 0, 'review')}${d.new_reviews ? ` (${d.new_reviews} new)` : ''}, ${plural(d.photos ?? 0, 'photo')}, ${plural(d.posts ?? 0, 'post')}, ${plural(d.keywords ?? 0, 'search term')}${d.new_searches?.length ? `. New searches: ${quote(d.new_searches.slice(0, 5))}` : ''}${errorsOf(d) ? `. Not read: ${errorsOf(d)}` : ''}`],
  gbp_sync_failed: d => ['sync', 'Sync failed', coded(d)],
  gbp_state_changed: d => ['profile', d.what === 'verification' ? `Google changed the profile to ${plain(d.after)}` : `Google shows the business as ${plain(d.after)}`, d.before ? `It was ${plain(d.before)}` : ''],
  google_replaced: () => ['profile', 'Google showed different details, and they were taken over'],
  task_blocked: d => [kindArea(d.kind), `An approved ${kindName(d.kind)} was stopped before it was sent`, coded({ error: d.why, code: d.code })], draft_blocked: d => [kindArea(d.kind), `A drafted ${kindName(d.kind)} was thrown away`, d.why],
  task_outcome_unknown: d => [kindArea(d.kind), `Google did not answer when a ${kindName(d.kind)} was sent`, coded(d)],
  business_updated: d => { const sent = fields(d.pushed_to_google); return ['profile', sent ? 'Changed the profile on Google' : 'Saved project details', cap(sent || fields(d.fields) || 'no fields')]; },
  business_imported: d => ['profile', 'Imported the profile from Google', d.email ? `From ${d.email}` : ''],
  google_account_linked: () => ['profile', 'Connected a Google account'], google_disconnected: () => ['profile', 'Disconnected the Google account'],
  gbp_categories_updated: () => ['profile', 'Changed the categories'], gbp_attributes_updated: () => ['profile', 'Changed the attributes'], gbp_address_updated: () => ['profile', 'Changed the address'], gbp_service_area_updated: () => ['profile', 'Changed the service area'],
  gbp_public_applied: () => ['profile', 'Filled in details from Google Maps'], maps_profile_applied: () => ['profile', 'Filled in details from Google Maps'], maps_refreshed: () => ['sync', 'Checked the public listing on Google Maps'],
  gbp_created: () => ['profile', 'Created the profile on Google'], gbp_verification_started: () => ['profile', 'Started verification'], gbp_verification_completed: () => ['profile', 'Finished verification'], gbp_manager_added: () => ['profile', 'Added a manager'], gbp_manager_removed: () => ['profile', 'Removed a manager'],
  gbp_ai_plan: d => ['keyword', 'AI wrote recommendations', d.keywords?.length ? `For ${quote(d.keywords)}` : ''],
  ranks_checked: d => ['keyword', 'Checked positions', d.keywords ? plural(d.keywords, 'keyword') : ''],
  gbp_competitors_found: d => ['keyword', 'Searched Google Maps for competitors', d.count != null ? `${plural(d.count, 'business').replace(/ss(s)$/, 'sses')} found` : ''],
  post_created: () => ['post', 'Wrote a post'], post_edited: () => ['post', 'Edited a post'], post_published: d => ['post', 'Published a post', '', d.url], gbp_post_edited: () => ['post', 'Edited a post on Google'], gbp_post_deleted: () => ['post', 'Deleted a post from Google'], post_unscheduled: () => ['post', 'Took back a scheduled post'],
  autopilot_moved: d => ['post', 'Moved a post', d.at ? `Goes out ${fmtDateTime(d.at)}` : ''],
  autopilot_scheduled: d => ['post', 'Approved a post', d.at ? `Goes out ${fmtDateTime(d.at)}` : ''], autopilot_unscheduled: () => ['post', 'Took back a scheduled post'], autopilot_photos_queued: d => ['photo', 'Added photos to the plan', d.count ? plural(d.count, 'photo') : ''],
  gbp_media_added: () => ['photo', 'Added a photo to Google'], gbp_media_deleted: () => ['photo', 'Deleted a photo from Google'], gbp_reply_deleted: () => ['review', 'Deleted a review reply'], review_requests_added: () => ['review', 'Asked customers for a review'],
  task_applied: d => [kindArea(d.kind), `Sent an approved ${kindName(d.kind)} to Google`, d.result?.note || (d.result?.published ? 'It is published' : d.result?.posted ? 'It is posted' : ''), d.result?.url],
  task_failed: d => [kindArea(d.kind), `An approved ${kindName(d.kind)} could not be sent`, coded(d) + (d.again ? ' It is tried again by itself.' : '')],
  task_approved: d => ['other', 'Approved', d.title], task_rejected: d => ['other', 'Rejected', d.title],
  work_item_added: d => ['other', 'Added a task', d.title], work_item_updated: d => (d.changes?.status === 'done' ? ['other', 'Finished a task', d.title || ''] : null),
  citation_verified: d => ['other', `Checked the listing on ${cap(plain(d.site))}`, LISTING[d.status] || cap(plain(d.status))],
  autopilot_settings: d => ['other', 'Changed the automation settings', d.paused ? 'Paused' : d.enabled ? 'Automation is on' : 'Automation is off']
};
const explain = (a) => { const r = SAY[a.action]?.(a.detail || {}); return r && { ...a, area: r[0], what: r[1], note: r[2] || '', link: r[3] || null, bad: /failed|blocked|unknown|state_changed/.test(a.action), changes: a.detail?.changes || null }; };
/** The same thing done several times in a row is one line with a count, so ten syncs do not hide the rest. */
const fold = (list) => list.reduce((out, a) => { const p = out[out.length - 1]; if (p && !p.changes && !a.changes && p.what === a.what && p.note === a.note && p.actor === a.actor) p.times += 1; else out.push({ ...a, times: 1 }); return out; }, []);

const first = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
const dayKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/* ---- What one change replaced ---- */
const CHANGED = { name: 'Name', phone: 'Phone', additional_phones: 'More numbers', website: 'Website', description: 'Description', services: 'Services', hours: 'Opening hours', special_hours: 'Special hours', more_hours: 'More hours', open_status: 'Opening status', opening_date: 'Opening date', booking_url: 'Booking link', action_links: 'Booking and order links', labels: 'Labels', primary_category: 'Main category', secondary_categories: 'More categories', address: 'Address', reply: 'Reply', post: 'Post' };
const time = (t) => (t && typeof t === 'object' ? `${String(t.hours || 0).padStart(2, '0')}:${String(t.minutes || 0).padStart(2, '0')}` : t || '');
const show = (k, v) => {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return 'Empty';
  if (k === 'services') return v.map(s => s.name || String(s)).join(', ');
  if (k === 'action_links') return v.map(l => l.url).join(', ');
  if (k === 'special_hours') return v.map(s => `${s.date} ${s.closed ? 'closed' : `${s.open} to ${s.close}`}`).join(', ');
  if (k === 'hours' && v.periods) return v.periods.map(p => `${cap(plain(p.openDay)).slice(0, 3)} ${time(p.openTime)} to ${time(p.closeTime)}`).join(', ') || 'Empty';
  if (Array.isArray(v)) return v.map(x => (typeof x === 'object' ? Object.values(x).join(' ') : x)).join(', ');
  return typeof v === 'object' ? JSON.stringify(v) : k === 'open_status' ? cap(plain(v)) : String(v);
};

function Changes({ a, b, onUndone }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = Object.entries(a.changes).filter(([k]) => !(k === 'booking_url' && a.changes.action_links));
  const { undo, undone } = a.detail;
  const put = async () => {
    if (!window.confirm(`Put back the old ${rows.map(([k]) => (CHANGED[k] || k).toLowerCase()).join(', ')}? It is changed on Google too when the profile is connected.`)) return;
    setBusy(true); setError('');
    try { await api(`/businesses/${b.id}/gbp/history/${a.id}/undo`, { method: 'POST', body: {} }); await onUndone(); } catch (e) { setError(e.message || 'It could not be undone.'); } finally { setBusy(false); }
  };
  return (
    <div className="mt-0.5">
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1"><button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{open ? 'Hide what changed' : 'See what changed'}</button>
        {undone ? <span className="text-12.5 text-slate-600">Undone by {undone.by}, {fmtDateTime(undone.at)}</span> : undo && <button type="button" disabled={busy} onClick={put} className="text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer disabled:opacity-50">{busy ? 'Undoing' : 'Undo'}</button>}</span>
      <ErrorNote>{error}</ErrorNote>
      {open && <dl className="mt-1.5 space-y-2.5">{rows.map(([k, v]) => (
        <div key={k}><dt className="text-12.5 font-semibold text-slate-900">{CHANGED[k] || cap(plain(k))}</dt>
          <dd className="grid gap-x-4 gap-y-1 text-13 sm:grid-cols-2"><div className="min-w-0"><span className="text-12 text-slate-500">Before</span><p className="whitespace-pre-line break-words text-slate-600">{show(k, v.before)}</p></div><div className="min-w-0"><span className="text-12 text-slate-500">After</span><p className="whitespace-pre-line break-words text-slate-900">{show(k, v.after)}</p></div></dd></div>))}</dl>}
    </div>);
}

function History({ b }) {
  const [toast, toastNode] = useToast();
  const now = new Date();
  const [at, setAt] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [area, setArea] = useState('all');
  const [every, setEvery] = useState(false);
  const next = new Date(at.getFullYear(), at.getMonth() + 1, 1);
  const log = useApi(`/activity?business_id=${b.id}&limit=1000&since=${first(at)}&until=${first(next)}`);
  const items = useMemo(() => (log.data || []).map(explain).filter(Boolean), [log.data]);
  const areas = Object.keys(AREAS).filter(k => items.some(a => a.area === k));
  const on = areas.includes(area) ? area : 'all';
  const shown = on === 'all' ? items : items.filter(a => a.area === on);
  const days = useMemo(() => { const g = new Map(); for (const a of shown) { const k = dayKey(a.created_at); g.set(k, [...(g.get(k) || []), a]); } return [...g].map(([k, l]) => [k, fold(l)]); }, [shown]);
  const label = at.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const latest = next > now;
  const move = (n) => { setAt(new Date(at.getFullYear(), at.getMonth() + n, 1)); setEvery(false); };
  const cut = every ? days : days.slice(0, 7);
  const arrow = 'flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-30 disabled:cursor-default';
  return (
    <section aria-label="History" className={card}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1 basis-56"><h2 className="text-16 font-bold text-slate-900">What was done</h2><p className="text-12.5 text-slate-600">Syncs, changes, posts and replies on this profile, and who did them.</p></div>
        <div className="flex items-center"><button type="button" onClick={() => move(-1)} aria-label="Previous month" className={arrow}><ChevronLeft size={17} /></button><span className="min-w-[116px] text-center text-13 font-semibold text-slate-900">{label}</span><button type="button" onClick={() => move(1)} disabled={latest} aria-label="Next month" className={arrow}><ChevronRight size={17} /></button></div>
        {shown.length > 0 && <CsvButton label="Export" title="Download this month as a CSV file" onClick={() => downloadCsv(`profile-history-${first(at).slice(0, 7)}`, ['Date', 'Area', 'What was done', 'Details', 'By', 'Link'], shown.map(a => [fmtDateTime(a.created_at), AREAS[a.area], a.what, a.note, a.actor || '', a.link || '']))} />}
      </div>
      {areas.length > 1 && <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5 px-4 pb-3">{['all', ...areas].map(k => <button key={k} type="button" aria-pressed={on === k} onClick={() => setArea(k)} className={`h-8 rounded-lg px-3 text-12.5 font-semibold cursor-pointer ${on === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>{k === 'all' ? 'All' : AREAS[k]} <span className="font-medium tabular-nums opacity-75">{k === 'all' ? items.length : items.filter(a => a.area === k).length}</span></button>)}</div>}
      {log.error ? <div className="px-4 pb-3"><ErrorNote>{log.error.message}</ErrorNote></div> : !log.data ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-600">Loading</p>
        : !days.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">Nothing was recorded in {label}.</p> : cut.map(([day, list]) => (
          <div key={day}>
            <h3 className="border-y border-slate-100 bg-slate-50 px-4 py-1.5 text-12.5 font-semibold text-slate-700">{new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            <ul className="divide-y divide-slate-100">{list.map(a => (
              <li key={a.id} className="flex gap-3 px-4 py-2.5">
                <time dateTime={a.created_at} className="w-11 shrink-0 pt-px text-12.5 tabular-nums text-slate-500">{new Date(a.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time>
                <div className="min-w-0 flex-1"><p className={`text-13 font-semibold ${a.bad ? 'text-rose-700' : 'text-slate-900'}`}>{a.what}{a.times > 1 && <span className="font-medium text-slate-500"> {a.times} times</span>}</p>{(a.note || a.link) && <p className="break-words text-13 text-slate-700">{a.note}{a.link && <> <a href={a.link} target="_blank" rel="noreferrer noopener" className="font-semibold text-indigo-600 hover:underline">See it on Google</a></>}</p>}{a.changes && <Changes a={a} b={b} onUndone={async () => { await log.reload(true); toast('Put back'); }} />}{a.actor && <p className="text-12 text-slate-500 sm:hidden">{cap(a.actor)}</p>}</div>
                {a.actor && <span className="hidden shrink-0 text-12.5 text-slate-500 sm:block">{cap(a.actor)}</span>}
              </li>))}</ul>
          </div>))}
      {days.length > 7 && <button type="button" onClick={() => setEvery(v => !v)} className="w-full border-t border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{every ? 'Show fewer days' : `Show all ${days.length} days`}</button>}
      {toastNode}
    </section>);
}

function Searches({ d }) {
  const [all, setAll] = useState(false);
  const fresh = d.searches.filter(s => s.new).length;
  const rows = all ? d.searches : d.searches.slice(0, FIRST);
  const shown = (s) => (s.impressions != null ? fmt(s.impressions) : s.below ? `Under ${s.below}` : '—');
  return (
    <section aria-label="Searches" className={card}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3"><div className="min-w-0 flex-1 basis-56"><h2 className="text-16 font-bold text-slate-900">Searches that showed your profile</h2><p className="text-12.5 text-slate-600">From Google, {month(d.months.from)} to {month(d.months.to, true)}.{fresh > 0 ? ` ${fresh} new in the last 30 days.` : ''}</p></div><Link to="/gmb-profile/local-seo" className="text-12.5 font-semibold text-indigo-600 hover:underline">Improve these in Local SEO</Link></div>
      {!rows.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">Google has not reported any searches for this profile yet. They appear once enough people have seen it.</p> : (
        <table className="w-full text-13"><thead className="border-y border-slate-100 bg-slate-50 text-12 text-slate-600"><tr><th className="w-full px-4 py-2 text-left font-semibold">Search</th><th className="whitespace-nowrap px-3 py-2 text-right font-semibold">Times shown</th><th className="hidden whitespace-nowrap px-3 py-2 text-left font-semibold sm:table-cell">Google Maps</th><th className="hidden whitespace-nowrap px-4 py-2 text-left font-semibold md:table-cell">On your profile</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{rows.map(s => (
            <tr key={s.keyword}><td className="px-4 py-2.5"><span className="break-words font-semibold text-slate-900">{s.keyword}</span>{s.new && <span className="ml-2 rounded bg-emerald-50 px-1.5 py-0.5 text-11.5 font-semibold text-emerald-800">New</span>}{s.tracked && <span className="ml-2 text-12 text-slate-500">Tracked</span>}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-900">{shown(s)}</td>
              <td className="hidden whitespace-nowrap px-3 py-2.5 text-slate-700 sm:table-cell">{!s.maps ? 'Not checked' : s.maps.position ? `Number ${s.maps.position}` : 'Not in first 20'}</td>
              <td className="hidden whitespace-nowrap px-4 py-2.5 text-slate-700 md:table-cell">{s.fits ? `Used in ${s.used} of 5 places` : 'Not about what you offer'}</td></tr>))}</tbody></table>)}
      {d.searches.length > FIRST && <button type="button" onClick={() => setAll(v => !v)} className="w-full border-t border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{all ? 'Show fewer' : `Show all ${d.searches.length}`}</button>}
    </section>);
}

export default function GbpSync({ b }) {
  const data = useApi(`/businesses/${b.id}/gbp/sync-status`);
  const d = data.data;
  if (!d) return data.error ? <ErrorNote>{data.error.message || String(data.error)}</ErrorNote> : <SkPage header={false} />;
  const old = d.synced_at && Date.now() - new Date(d.synced_at).getTime() > 2 * 86400000;
  const unread = d.parts.filter(p => p.error);
  const problem = d.failed ? ['The last sync failed', `${coded(d.failed)} It was at ${fmtDateTime(d.failed.at)}.`] : d.linked && !d.account_ok ? ['The Google account needs to be connected again', d.account_error] : null;
  const [Icon, tone, title] = !d.linked ? [Clock, 'text-slate-500', 'Not connected to Google'] : problem ? [AlertTriangle, 'text-rose-700', problem[0]] : !d.synced_at ? [Clock, 'text-amber-700', 'Not synced yet'] : old ? [Clock, 'text-amber-700', 'Google data is out of date'] : unread.length ? [AlertTriangle, 'text-amber-700', 'Synced, but some parts could not be read'] : [CheckCircle2, 'text-emerald-700', 'Google data is up to date'];
  const auto = d.automatic ? `Syncs by itself ${d.automatic}${d.next ? `, next ${fmtDateTime(d.next)}` : ''}.` : 'It refreshes when you open the GMB Dashboard, or press Sync now.';
  return (
    <div className="min-w-0 space-y-4">
      <section aria-label="Sync status" className={card}>
        <div className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-3.5">
          <Icon size={22} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden="true" />
          <div className="min-w-0 flex-1 basis-64 -ml-3"><h2 className="text-16 font-bold text-slate-900">{title}</h2>
            {problem?.[1] && <p className="break-words text-13 text-rose-700">{problem[1]}</p>}
            <p className="text-13 text-slate-700">{!d.linked ? 'Connect the Google account that manages this profile to read its reviews, posts, photos and searches.' : `${d.synced_at ? `Read from Google ${ago(d.synced_at)}. ` : ''}${auto}`}</p>
            {d.linked && d.alerts_to && <p className="text-13 text-slate-700">If a sync or anything sent to Google fails, {d.alerts_to} gets an email.</p>}
            {d.reviewing && <p className="mt-0.5 text-13 text-amber-800">Google is still reviewing your change to {d.reviewing.what}, sent {fmtDate(d.reviewing.since)}.</p>}</div>
          {!d.linked || !d.account_ok ? <Link to="/gmb-profile/settings" className="text-13 font-semibold text-indigo-600 hover:underline">Connect Google</Link> : (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-12.5"><dt className="text-slate-500">Account</dt><dd className="break-all text-slate-900">{d.account}</dd>
              {d.verification && <><dt className="text-slate-500">Profile</dt><dd className="text-slate-900">{cap(plain(d.verification))}{d.open_status ? `, ${plain(d.open_status)}` : ''}{d.maps_url && <> · <a href={d.maps_url} target="_blank" rel="noreferrer noopener" className="font-semibold text-indigo-600 hover:underline">See it on Maps</a></>}</dd></>}</dl>)}
        </div>
        {d.parts.length > 0 && <div className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 md:grid-cols-4">{d.parts.map(p => { const changed = p.before != null && p.before !== p.count; return (
          <Link key={p.key} to={p.to} className="group bg-white px-4 py-3 hover:bg-slate-50">
            <div className="text-12 font-medium text-slate-500">{p.label}</div>
            <div className="text-20 font-bold leading-tight tabular-nums text-slate-900 group-hover:text-indigo-700">{p.error ? '—' : fmt(p.count)}</div>
            {p.error ? <div className="break-words text-12 text-amber-800" title={p.error}>Google did not give this</div> : <div className="text-12 text-slate-600">{[changed ? `Was ${fmt(p.before)} on ${fmtDate(d.earlier)}` : null, p.latest ? `${p.key === 'performance' ? 'Up to' : 'Latest'} ${fmtDate(p.latest)}` : null].filter(Boolean).map(x => <span key={x} className="block">{x}</span>)}</div>}
          </Link>); })}</div>}
      </section>
      {d.months && !d.parts.find(p => p.key === 'searches')?.error && <Searches d={d} />}
      <History b={b} />
    </div>);
}
