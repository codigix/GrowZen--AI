import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, ExternalLink, Loader2, RefreshCw, Send, XCircle, Pencil, Ban } from 'lucide-react';
import { Badge, Button, Card, Field, Modal, inputCls } from './SeoUi';
import { api, usePoll } from './seoApi';
import FinalReview, { publishReviewed } from './FinalReview';
import Select from '../components/Select';
import { TimeAmPm } from './ScheduleTime';

/** Publishing status of an article in GrowZen (from the server: publishing_status). */
export const PUB_STATUS = {
  draft: ['Draft', 'gray'],
  scheduled: ['Scheduled', 'amber'],
  publishing: ['Publishing', 'blue'],
  published: ['Published', 'green'],
  failed: ['Failed', 'red']
};
const DOT = { draft: 'bg-slate-400', scheduled: 'bg-amber-500', publishing: 'bg-blue-500', published: 'bg-emerald-500', failed: 'bg-rose-500' };
const CHIP = {
  scheduled: 'bg-amber-50 border-amber-500 text-amber-900 hover:bg-amber-100',
  publishing: 'bg-blue-50 border-blue-500 text-blue-900 hover:bg-blue-100',
  published: 'bg-emerald-50 border-emerald-500 text-emerald-900 hover:bg-emerald-100',
  failed: 'bg-rose-50 border-rose-500 text-rose-900 hover:bg-rose-100'
};
const TILE = {
  scheduled: 'bg-amber-50/70 border-amber-200 text-amber-900',
  publishing: 'bg-blue-50/70 border-blue-200 text-blue-900',
  published: 'bg-emerald-50/70 border-emerald-200 text-emerald-900',
  failed: 'bg-rose-50/70 border-rose-200 text-rose-900'
};
const DEST_LABEL = { react: 'React.js Website', html: 'HTML Website', wordpress: 'WordPress', github: 'GitHub', ghost: 'Ghost', shopify: 'Shopify', webhook: 'Signed webhook' };

export const tzShort = (tz) => (tz === 'Asia/Kolkata' ? 'IST' : tz || '');
const fmtDay = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
/** "Wed, 05 Nov 2026 · 10:00 IST · React.js Website" */
export const scheduleText = (s) => s ? `${fmtDay(s.date)} · ${s.time} ${tzShort(s.timezone)} · ${DEST_LABEL[s.destination] || s.destination}` : '';

/** Now in the publishing time zone, as "YYYY-MM-DD" and "HH:MM" (only for defaults and the early check; the server decides). */
function nowIn(tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
const addDays = (ymd, n) => { const d = new Date(`${ymd}T00:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const pad = (n) => String(n).padStart(2, '0');
/** Today's date and almost exactly the current time (one minute ahead, so it is always still in the future when the
 * dialog opens), e.g. 16:41 -> 16:42, 23:59 -> 00:00 next day. */
function nextSlot(tz) {
  const now = nowIn(tz);
  const [h, m] = now.time.split(':').map(Number);
  const mins = h * 60 + m + 1;
  return mins >= 1440 ? { date: addDays(now.date, 1), time: `${pad(Math.floor((mins - 1440) / 60))}:${pad((mins - 1440) % 60)}` }
    : { date: now.date, time: `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}` };
}
/** A complete date + time that is still in the future (in the publishing time zone). */
const isFuture = (date, time, tz) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^\d{2}:\d{2}$/.test(time || '')) return false;
  const now = nowIn(tz);
  return `${date} ${time}` > `${now.date} ${now.time}`;
};
/** Keep a valid future date/time as it is; anything already passed becomes the next available slot. */
const validWhen = (date, time, tz) => (isFuture(date, time, tz) ? { date, time } : nextSlot(tz));

/**
 * Schedule / reschedule (mode "schedule") or publish right away (mode "publish") one article.
 * `article` may be left out (e.g. clicking an empty day on the calendar): the dialog then asks which draft to
 * schedule first, and `presetDate` ("YYYY-MM-DD") fills in the day that was clicked.
 */
export function ScheduleModal({ b, article, presetDate, mode = 'schedule', onClose, onDone, onEdit, toast }) {
  const [dest, setDest] = useState(null);  // { destinations, timezone }
  const [loadErr, setLoadErr] = useState('');
  const [picked, setPicked] = useState(null);  // the article chosen in the "which draft?" list, when `article` was not given
  const art = article || picked;
  const current = art?.schedule;
  const [form, setForm] = useState({ date: '', time: '10:00', destination: '' });
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/businesses/${b.id}/articles/destinations`).then(d => {
      setDest(d);
      // the saved schedule when it is still ahead; a day clicked on the calendar; otherwise the next available slot
      const when = current ? validWhen(current.date, current.time, d.timezone)
        : presetDate ? { date: presetDate, time: nextSlot(d.timezone).date === presetDate ? nextSlot(d.timezone).time : '10:00' }
        : nextSlot(d.timezone);
      setForm({
        ...when,
        destination: (current && d.destinations.some(x => x.id === current.destination) ? current.destination : d.destinations[0]?.id) || ''
      });
    }).catch(e => setLoadErr(e.message || String(e)));
  }, [b.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // "which draft?" picker: only fetched when the dialog was opened without one (a day clicked on the calendar)
  const [drafts, setDrafts] = useState(null);
  const [draftsErr, setDraftsErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    if (article) return;
    api(`/businesses/${b.id}/articles`).then(r => setDrafts((r.articles || [])
      .filter(x => x.status === 'completed' && (!x.publishing_status || x.publishing_status === 'draft' || x.publishing_status === 'failed'))))
      .catch(e => setDraftsErr(e.message || String(e)));
  }, [b.id, article]);
  const shownDrafts = (drafts || []).filter(x => !q.trim() || (x.title || x.keyword || '').toLowerCase().includes(q.trim().toLowerCase()));

  const tz = dest?.timezone || 'Asia/Kolkata';
  const now = nowIn(tz);
  const chosen = dest?.destinations.find(x => x.id === form.destination);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));
  // a picked date/time that has already passed is replaced by the next available slot (no error text)
  const setWhen = (k) => (e) => {
    const v = e.target.value;
    setForm(f => {
      const next = { ...f, [k]: v };
      if (!next.date || !next.time) return next;  // still being typed
      return { ...next, ...validWhen(next.date, next.time, tz) };
    });
  };

  const submit = () => {
    if (!art) return;
    setError('');
    if (mode === 'schedule' && !isFuture(form.date, form.time, tz)) {
      setForm(f => ({ ...f, ...nextSlot(tz) }));  // the time passed while the dialog was open: suggest the next slot, save on the next click
      return;
    }
    setReviewing(true);
  };
  // called by the final review with the version it showed
  const send = async (version) => {
      let r, body = { ...form, reviewed_version: version };
      if (mode === 'schedule') {
        try {
          r = await api(`/businesses/${b.id}/articles/${art.id}/schedule`, { method: 'PUT', body });
        } catch (e) {
          if (!/future/i.test(e.message || '')) throw e;
          body = { ...body, ...nextSlot(tz) };  // the server's clock says it just passed: move to the next slot once
          setForm(f => ({ ...f, ...nextSlot(tz) }));
          r = await api(`/businesses/${b.id}/articles/${art.id}/schedule`, { method: 'PUT', body });
        }
        toast?.(`Scheduled for ${scheduleText(r.article.schedule)}.`);
      } else {
        r = await publishReviewed(b, art.id, form.destination, version);
        toast?.('Published on your website.');
      }
      onDone?.(r.article);
      return mode === 'schedule' ? { message: `Scheduled for ${scheduleText(r.article.schedule)}` } : { url: r.url || r.article?.wp_url || r.article?.react_url, steps: r.steps };
  };

  const title = mode === 'publish' ? 'Publish now' : current && ['scheduled', 'failed'].includes(art?.publishing_status) ? 'Reschedule article'
    : !article ? 'Schedule a blog post' : 'Schedule article';
  if (reviewing) {
    return <FinalReview b={b} article={art} destination={form.destination} confirmLabel={mode === 'schedule' ? 'Confirm & Schedule' : undefined} publish={send}
      onBack={() => { onClose(); onEdit?.(art.id); }} onClose={onClose} />;
  }
  return (
    <Modal open title={title} onClose={onClose} footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" icon={mode === 'publish' ? Send : CalendarDays}
          disabled={!art || !dest || !form.destination || (mode === 'schedule' && (!form.date || !form.time))} onClick={submit}>
          Continue to final review
        </Button>
      </>
    }>
      <div className="space-y-3 text-[12.5px]">
        {!article && !picked && (
          <>
            <p className="text-slate-600">{presetDate ? `Pick a draft to schedule for ${fmtDay(presetDate)}:` : 'Pick a draft to schedule:'}</p>
            <label className="relative block">
              <input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder="Search title or keyword" aria-label="Search drafts" />
            </label>
            {draftsErr && <p className="text-rose-700">{draftsErr}</p>}
            {!drafts && !draftsErr && <div className="flex items-center gap-2 text-slate-500"><Loader2 size={13} className="animate-spin" /> Loading your articles…</div>}
            {drafts && drafts.length === 0 && (
              <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">No draft articles to schedule yet. Write one first on the AI Blog &amp; Article Writer tab.</p>
            )}
            {drafts && drafts.length > 0 && (
              <ul className="max-h-[260px] overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                {shownDrafts.length === 0 && <li className="px-3 py-3 text-slate-400 text-center">No match</li>}
                {shownDrafts.map(x => (
                  <li key={x.id}>
                    <button type="button" onClick={() => setPicked(x)} className="w-full text-left px-3 py-2.5 hover:bg-indigo-50 cursor-pointer flex items-center gap-2">
                      <span className="flex-1 min-w-0 truncate font-semibold text-slate-800">{x.title || x.keyword}</span>
                      {x.publishing_status === 'failed' && <Badge tone="red">Failed</Badge>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {art && (
          <>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-slate-900 truncate">{art.title || art.keyword}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{mode === 'publish'
                  ? 'The article goes live on the website right away, with its featured image and SEO fields.'
                  : 'GrowZen keeps the article and publishes it automatically at this time. Nothing is sent to the website before then.'}</div>
              </div>
              {!article && <button type="button" onClick={() => setPicked(null)} className="shrink-0 text-indigo-600 hover:underline cursor-pointer">Change</button>}
            </div>
            {loadErr && <p className="text-rose-700">{loadErr}</p>}
            {!dest && !loadErr && <div className="flex items-center gap-2 text-slate-500"><Loader2 size={13} className="animate-spin" /> Loading destinations…</div>}
            {dest && !dest.destinations.length && (
              <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">No website is connected to this account. Connect WordPress or the React.js website first (open the article → Publish &amp; Schedule).</p>
            )}
            {dest && dest.destinations.length > 0 && (
              <>
                <Field label="Publishing destination" hint={chosen?.target ? `Target: ${chosen.target.replace(/^https?:\/\//, '')}` : undefined}>
                  <Select className={inputCls} value={form.destination} onChange={set('destination')}>
                    {dest.destinations.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                  </Select>
                </Field>
                {mode === 'schedule' && (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Publication date"><input type="date" className={inputCls} min={now.date} value={form.date} onChange={setWhen('date')} /></Field>
                    <Field label={`Publication time (${tzShort(tz)})`}><TimeAmPm value={form.time} onChange={v => setWhen('time')({ target: { value: v } })} /></Field>
                  </div>
                )}
                {mode === 'schedule' && <p className="flex items-center gap-1.5 text-[11px] text-slate-500"><Clock size={12} /> Times are in {tz}{tz === 'Asia/Kolkata' ? ' (India Standard Time)' : ''}.</p>}
              </>
            )}
          </>
        )}
        {error && <p className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{error}</p>}
      </div>
    </Modal>
  );
}

/** Cancel / retry calls shared by the list and the calendar. */
export const cancelSchedule = (b, id) => api(`/businesses/${b.id}/articles/${id}/schedule`, { method: 'DELETE' });
export const retrySchedule = (b, id) => api(`/businesses/${b.id}/articles/${id}/schedule/retry`, { method: 'POST' });

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** The Publishing Calendar: articles scheduled in GrowZen, on their dates, with their status. */
export function PublishingCalendar({ b, onOpenArticle, toast }) {
  const [month, setMonth] = useState(() => monthOf(new Date()));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);       // the calendar entry shown in the details dialog
  const [editing, setEditing] = useState(null);  // { article, mode } for the schedule dialog
  const [busy, setBusy] = useState('');
  const load = (quiet) => {
    if (!quiet) setError('');
    return api(`/businesses/${b.id}/articles/calendar?month=${month}`).then(setData).catch(e => setError(e.message || String(e)));
  };
  useEffect(() => { setData(null); load(); }, [b.id, month]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = (data?.entries || []).some(e => e.publishing_status === 'publishing' || e.publishing_status === 'scheduled');
  usePoll(() => load(true), live, 30000);  // only to show what the backend scheduler did; publishing never depends on this page

  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const days = new Date(y, m, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const cells = Math.ceil((offset + days) / 7) * 7;
  const byDay = useMemo(() => {
    const out = {};
    for (const e of data?.entries || []) (out[Number(e.date.slice(8, 10))] ||= []).push(e);
    return out;
  }, [data]);
  const today = nowIn(data?.timezone);
  const shift = (n) => setMonth(monthOf(new Date(y, m - 1 + n, 1)));
  const counts = (data?.entries || []).reduce((acc, e) => ({ ...acc, [e.publishing_status]: (acc[e.publishing_status] || 0) + 1 }), {});

  const act = async (key, fn, done) => {
    setBusy(key);
    try { await fn(); toast?.(done); setOpen(null); await load(true); } catch (e) { toast?.(e.message || String(e)); } finally { setBusy(''); }
  };
  const asArticle = (e) => ({ id: e.article_id, title: e.title, publishing_status: e.publishing_status, schedule: e });

  return (
    <div className="space-y-5">
      <Card
        title={(
          <span className="inline-flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"><CalendarDays size={17} /></span>
            <span className="leading-tight">
              <span className="block text-[17px] font-bold text-slate-900">{first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span>
              <span className="block text-[11.5px] font-medium text-slate-500">Publishing Calendar</span>
            </span>
          </span>
        )}
        subtitle="Articles scheduled in GrowZen (published automatically at their time) and articles already published to your website."
        action={
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600"><Clock size={11} />Times in {tzShort(data?.timezone || 'Asia/Kolkata')}</span>
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5">
              <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={() => shift(-1)} aria-label="Previous month" />
              <Button size="sm" variant="ghost" onClick={() => setMonth(monthOf(new Date()))}>Today</Button>
              <Button size="sm" variant="ghost" icon={ChevronRight} onClick={() => shift(1)} aria-label="Next month" />
            </div>
            <Button size="sm" icon={RefreshCw} onClick={() => load()} aria-label="Refresh" />
          </div>
        }
      >
        {/* the month at a glance: one tile per status */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4" data-testid="calendar-counts">
          {['scheduled', 'publishing', 'published', 'failed'].map(s => (
            <div key={s} className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 ${TILE[s]}`}>
              <span className={`w-2.5 h-2.5 rounded-full ${DOT[s]}`} />
              <span className="text-[12px] font-semibold flex-1">{PUB_STATUS[s][0]}</span>
              <span className="text-[20px] font-bold tabular-nums">{counts[s] || 0}</span>
            </div>
          ))}
        </div>
        {!data && !error && <div className="mb-3 inline-flex items-center gap-1.5 text-[12px] text-slate-500"><Loader2 size={12} className="animate-spin" /> Loading…</div>}
        {error && <p className="mb-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[12px]">{error}</p>}

        <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
          {/* the month grid */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
            <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500 text-center">
              {WEEK.map((d, i) => <div key={d} className={`py-2.5 ${i >= 5 ? 'text-indigo-500' : ''}`}>{d}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {Array.from({ length: cells }, (_, i) => {
                const day = i - offset + 1;
                const valid = day >= 1 && day <= days;
                const dateStr = `${month}-${String(day).padStart(2, '0')}`;
                const isToday = valid && today.date === dateStr;
                const past = valid && dateStr < today.date;
                const weekend = i % 7 >= 5;
                const schedulable = valid && dateStr >= today.date;  // today or a future day, this month or any month reached with the arrows
                return (
                  <div key={i} className={`group relative min-h-[112px] p-2 border-slate-100 ${i % 7 ? 'border-l' : ''} ${i >= 7 ? 'border-t' : ''} ${!valid ? 'bg-slate-50/60' : isToday ? 'bg-indigo-50/60' : weekend ? 'bg-slate-50/40' : 'bg-white'} ${schedulable ? 'hover:bg-indigo-50/40' : ''} transition-colors`}>
                    {valid && (
                      <>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className={`grid h-7 min-w-7 px-1 place-items-center rounded-full text-[12px] font-bold tabular-nums ${isToday ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30' : past ? 'text-slate-400' : 'text-slate-700'}`}>{day}</span>
                          {schedulable && (
                            <button type="button" onClick={() => setEditing({ article: null, mode: 'schedule', presetDate: dateStr })}
                              title="Schedule a blog post for this day" aria-label={`Schedule a blog post for ${dateStr}`}
                              className="h-6 w-6 grid place-items-center rounded-lg text-[15px] leading-none font-bold text-indigo-600 bg-white ring-1 ring-indigo-200 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-indigo-600 hover:text-white cursor-pointer transition-all">+</button>
                          )}
                        </div>
                        <div className="space-y-1">
                          {(byDay[day] || []).map(e => (
                            <button key={e.id} type="button" onClick={() => setOpen(e)} title={`${e.title} · ${PUB_STATUS[e.publishing_status]?.[0]} · ${e.time}`}
                              className={`w-full text-left pl-2 pr-1.5 py-1 rounded-md border-l-[3px] text-[10.5px] leading-tight cursor-pointer transition-colors ${CHIP[e.publishing_status] || CHIP.scheduled}`}>
                              <span className="block font-bold tabular-nums">{e.time}</span>
                              <span className="block truncate font-medium">{e.title}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* this month as a list, in date order */}
          <aside className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3" aria-label="This month" data-testid="calendar-agenda">
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-bold text-slate-900">This month</div>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">{data?.entries?.length || 0}</span>
            </div>
            {data && !data.entries.length ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-[12px] text-slate-500">
                <CalendarDays size={20} className="mx-auto mb-1.5 text-slate-400" />
                Nothing scheduled this month. Hover a day and click <b className="text-indigo-600">+</b> to schedule a draft for it.
              </div>
            ) : (
              <ul className="space-y-1.5 max-h-[560px] overflow-auto">
                {[...(data?.entries || [])].sort((a, z) => `${a.date} ${a.time}`.localeCompare(`${z.date} ${z.time}`)).map(e => (
                  <li key={e.id}>
                    <button type="button" onClick={() => setOpen(e)} className="w-full flex items-start gap-2.5 rounded-xl p-2 text-left hover:bg-slate-50 cursor-pointer">
                      <span className="shrink-0 w-11 rounded-lg bg-slate-100 py-1 text-center leading-tight">
                        <span className="block text-[9.5px] font-bold uppercase text-slate-500">{new Date(`${e.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short' })}</span>
                        <span className="block text-[15px] font-bold text-slate-900 tabular-nums">{Number(e.date.slice(8, 10))}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-semibold text-slate-800">{e.title}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500"><span className={`w-1.5 h-1.5 rounded-full ${DOT[e.publishing_status]}`} />{PUB_STATUS[e.publishing_status]?.[0]} · <span className="tabular-nums">{e.time}</span></span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </Card>

      {open && (
        <Modal open title={open.publishing_status === 'published' ? 'Published article' : 'Scheduled article'} onClose={() => setOpen(null)} footer={
          <>
            {['scheduled', 'failed'].includes(open.publishing_status) && (
              <Button icon={Ban} busy={busy === 'cancel'} onClick={() => act('cancel', () => cancelSchedule(b, open.article_id), 'Schedule cancelled: the article is a draft again.')}>Cancel schedule</Button>
            )}
            {['scheduled', 'failed'].includes(open.publishing_status) && (
              <Button icon={CalendarDays} onClick={() => { setEditing({ article: asArticle(open), mode: 'schedule' }); setOpen(null); }}>Reschedule</Button>
            )}
            {open.publishing_status === 'failed' && (
              <Button variant="primary" icon={RefreshCw} busy={busy === 'retry'} onClick={() => act('retry', async () => {
                const r = await retrySchedule(b, open.article_id);
                if (r.article.publishing_status !== 'published') throw new Error(r.error || 'Publishing failed again.');
              }, 'Published.')}>Retry now</Button>
            )}
            <Button variant={open.publishing_status === 'failed' ? 'secondary' : 'primary'} icon={Pencil} onClick={() => { onOpenArticle?.(open.article_id); setOpen(null); }}>Review &amp; edit</Button>
          </>
        }>
          <div className="space-y-3 text-[12.5px]">
            <div className="flex items-start gap-2">
              <Badge tone={PUB_STATUS[open.publishing_status]?.[1]}>{open.publishing_status === 'publishing' && <Loader2 size={11} className="animate-spin" />}{PUB_STATUS[open.publishing_status]?.[0]}</Badge>
              <span className="font-semibold text-slate-900">{open.title}</span>
            </div>
            <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-[12px]">
              <dt className="text-slate-500">Publication</dt><dd className="text-slate-800">{fmtDay(open.date)} · {open.time} {tzShort(open.timezone)}{open.direct ? ' · published directly' : open.publishing_status === 'published' ? ' · published by the scheduler' : ''}</dd>
              <dt className="text-slate-500">Destination</dt><dd className="text-slate-800">{DEST_LABEL[open.destination] || open.destination}</dd>
              {open.attempts > 0 && <><dt className="text-slate-500">Attempts</dt><dd className="text-slate-800">{open.attempts}</dd></>}
              {open.url && <><dt className="text-slate-500">Published URL</dt><dd><a href={open.url} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline inline-flex items-center gap-1 break-all">{open.url} <ExternalLink size={10} /></a></dd></>}
              {open.post_id && <><dt className="text-slate-500">Website post</dt><dd className="text-slate-800">#{open.post_id}</dd></>}
              {open.finished_at && open.publishing_status === 'published' && !open.direct && <><dt className="text-slate-500">Published at</dt><dd className="text-slate-800">{new Date(open.finished_at).toLocaleString('en-GB', { timeZone: open.timezone, dateStyle: 'medium', timeStyle: 'short' })} {tzShort(open.timezone)}</dd></>}
            </dl>
            {open.error && <p className="flex items-start gap-1.5 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800"><XCircle size={13} className="shrink-0 mt-0.5" />{open.error}</p>}
          </div>
        </Modal>
      )}
      {editing && <ScheduleModal b={b} article={editing.article} presetDate={editing.presetDate} mode={editing.mode} toast={toast} onClose={() => setEditing(null)} onDone={() => load(true)} onEdit={onOpenArticle} />}
    </div>
  );
}
