import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BarChart3, Check, CheckCircle2, ChevronDown, Circle, Gauge, Globe, Hourglass, Image as ImageIcon, Loader2, MapPin, MessageSquare, Newspaper, PauseCircle, PenLine, PowerOff, RefreshCw, Search, Send, ShieldCheck, Star, Store, Swords, Target, UserCheck, WifiOff } from 'lucide-react';
import { Button, ErrorNote } from './SeoUi';
import { SEO_API, api, fmtDateTime } from './seoApi';
import { PostImg } from './PostStudio';

export const card = 'min-w-0 rounded-xl bg-white ring-1 ring-slate-200 overflow-hidden';
export const link = 'shrink-0 text-13 font-semibold text-indigo-700 hover:underline';
export const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const Head = ({ title, note, children }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"><div className="min-w-0 flex-1 basis-40"><h2 className="text-16 font-bold text-slate-900">{title}</h2>{note && <p className="text-12.5 text-slate-600">{note}</p>}</div>{children}</div>);

/* ------------------------------------------------------------------------------------------------ the live state */
const FAST = 1500;
const SLOW = 8000;

/** What is happening this moment: asked every 1.5 s while a run goes on and every 8 s otherwise, and not at all while the tab is hidden. */
export function useLive(bid) {
  const [state, setState] = useState({ data: null, lost: false, skew: 0 });
  const again = useRef(null);
  const load = useCallback(async () => {
    clearTimeout(again.current);
    let wait = SLOW;
    try {
      const data = await api(`/businesses/${bid}/gmb-engine/live`, { quiet: true, timeout: 20000 });
      setState({ data, lost: false, skew: new Date(data.now) - Date.now() });
      if (data.run?.state === 'running') wait = FAST;
    } catch { setState(s => ({ ...s, lost: true })); }
    clearTimeout(again.current);
    if (!document.hidden) again.current = setTimeout(load, wait);
  }, [bid]);
  useEffect(() => {
    load();
    const seen = () => { if (document.hidden) clearTimeout(again.current); else load(); };
    document.addEventListener('visibilitychange', seen);
    return () => { clearTimeout(again.current); document.removeEventListener('visibilitychange', seen); };
  }, [load]);
  return { ...state, reload: load };
}

/** The server's time, ticking every second. */
function useNow(skew, on = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!on) return undefined; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return now + skew;
}
const took = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const until = (ms) => { const m = Math.ceil(ms / 60000); return m <= 1 ? 'in a minute' : m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `in ${Math.round(m / 1440)} days`; };

/* ------------------------------------------------------------------------------------------------ the status strip */
export const Bar = ({ value, tone = 'bg-indigo-500' }) => <span className="block h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full ${tone} motion-safe:transition-[width] motion-safe:duration-700`} style={{ width: `${Math.max(3, Math.min(100, value))}%` }} /></span>;

const STRIP = { ok: 'bg-emerald-500', failed: 'bg-rose-500', waiting: 'bg-amber-500', running: 'bg-indigo-500 motion-safe:animate-pulse', queued: 'bg-indigo-200', never: 'bg-slate-300' };

/** How it stands now, with one line for the daily steps. The steps themselves (Flow) open under it. */
export function LiveStatus({ live, steps, open, onOpen }) {
  const d = live.data;
  const marks = withLive(steps, d.run);
  const many = (look) => marks.filter(s => s.look === look).length;
  const said = [`${many('ok')} of ${marks.length} steps done`, many('failed') && `${many('failed')} did not finish`, many('waiting') && `${many('waiting')} need${many('waiting') === 1 ? 's' : ''} you`].filter(Boolean).join(', ');
  const run = d.run;
  const going = run?.state === 'running';
  const now = useNow(live.skew);
  const name = (k) => steps.find(s => s.key === k)?.name || k;
  const finished = Object.keys(run?.results || {}).length;
  const next = d.next_run ? new Date(d.next_run) - now : null;
  const [Icon, tone, title, text] = !d.linked ? [PowerOff, 'bg-slate-100 text-slate-600', 'Not connected to Google', 'Connect this profile and the steps start by themselves.']
    : going ? [Loader2, 'bg-indigo-50 text-indigo-600', run.now ? name(run.now) : 'Starting', run.stopping ? 'Stops when this step is finished' : run.stage ? `${run.stage.text}${run.stage.of ? ` (${run.stage.n} of ${run.stage.of})` : ''}` : steps.find(s => s.key === run.now)?.what || 'Preparing the steps']
      : !d.enabled ? [PowerOff, 'bg-slate-100 text-slate-600', 'Automation is off', d.counts.scheduled && !d.paused ? 'Nothing new is written. What you approved already still goes out.' : 'Nothing new is written until you switch it on.']
        : d.paused ? [PauseCircle, 'bg-amber-50 text-amber-800', 'Sending to Google is paused', 'Reading and writing go on. Approved items are held.']
          : [ShieldCheck, 'bg-emerald-50 text-emerald-700', 'Automation is on', run?.state === 'interrupted' ? `The last run was interrupted${run.now ? ` at ${name(run.now)}` : ''}. The rest runs next time.` : 'It works by itself and asks you before anything goes to Google.'];
  return (
    <section aria-label="Status" className={card}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4">
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-3.5">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={22} aria-hidden="true" className={going ? 'motion-safe:animate-spin' : ''} /></span>
          <div className="min-w-0" aria-live="polite"><h2 className="text-18 font-bold text-slate-900">{going && <span className="font-semibold text-indigo-700">Running: </span>}{title}</h2><p className="break-words text-13 text-slate-600">{text}</p></div>
        </div>
        {going ? (
          <div className="w-full sm:w-72"><p className="mb-1.5 flex justify-between text-12.5 font-semibold tabular-nums text-slate-700"><span>Step {Math.min(finished + 1, run.plan.length)} of {run.plan.length}</span><span>{took(now - new Date(run.started))}</span></p><Bar value={((finished + (run.stage?.of ? (run.stage.n - 1) / run.stage.of : 0.15)) / run.plan.length) * 100} /></div>
        ) : !d.linked ? <Link to="/gmb-profile/onboarding" className={link}>Connect</Link> : next != null && (
          <dl className="flex gap-6"><div><dt className="text-12.5 text-slate-600">Next run</dt><dd className="text-16 font-bold tabular-nums text-slate-900">{next > 0 ? until(next) : 'Starting soon'}</dd>{next > 0 && <dd className="text-12.5 tabular-nums text-slate-600">{day(d.next_run)}, {clock(d.next_run)}</dd>}</div>
            {run?.ended && <div><dt className="text-12.5 text-slate-600">Last run</dt><dd className="text-16 font-bold tabular-nums text-slate-900">{fmtDateTime(run.ended)}</dd></div>}</dl>)}
        <p className={`flex items-center gap-1.5 text-12.5 font-semibold ${live.lost ? 'text-amber-800' : 'text-emerald-700'}`}>{live.lost ? <><WifiOff size={14} aria-hidden="true" />Connecting again</> : <><span className="relative flex h-2 w-2" aria-hidden="true"><span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 motion-safe:animate-ping" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>Live</>}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2">
        <span aria-hidden="true" className="flex w-full max-w-[220px] gap-1">{marks.map(s => <span key={s.key} title={s.name} className={`h-1.5 min-w-0 flex-1 rounded-full ${STRIP[s.look] || STRIP.never}`} />)}</span>
        <p className="min-w-0 flex-1 basis-40 text-13 text-slate-700">{said}</p>
        <button type="button" aria-expanded={open} onClick={onOpen} className={`inline-flex items-center gap-1 cursor-pointer ${link}`}>{open ? 'Hide the steps' : 'See the steps'}<ChevronDown size={15} aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`} /></button>
      </div>
    </section>);
}

/* ------------------------------------------------------------------------------------------------ the flow */
const ICON = { sync: RefreshCw, audit: Gauge, maps: MapPin, areas: Target, competitors: Swords, citations: Store, website: Globe, drafts: PenLine, photos: ImageIcon, ask: Star, report: BarChart3 };
const PAGE = { sync: ['/gmb-profile/sync', 'Sync history'], audit: ['/gmb-profile/local-seo', 'Local SEO'], maps: ['/rank-tracking/geo', 'Map rank tracker'], areas: ['?tab=strategy', 'Strategy'], competitors: ['/gmb-profile/competitors', 'Maps competitors'], citations: ['/off-page-seo/citations', 'Listings'], website: ['?tab=strategy', 'Strategy'], drafts: ['?tab=queue', 'Approval queue'], photos: ['/media-management?ask=1', 'Photos'], ask: ['?tab=reviews', 'Get reviews'], report: ['/gmb-profile/reports', 'Reports'] };
const LOOK = {
  running: { word: 'Running', text: 'text-indigo-700', ring: 'ring-2 ring-indigo-500 shadow-lg shadow-indigo-500/10', chip: 'bg-indigo-500 text-white', icon: Loader2 },
  queued: { word: 'Up next', text: 'text-slate-600', ring: 'ring-1 ring-slate-200', chip: 'bg-slate-100 text-slate-600', icon: Hourglass },
  ok: { word: 'Done', text: 'text-emerald-700', ring: 'ring-1 ring-slate-200', chip: 'bg-emerald-50 text-emerald-700', icon: CheckCircle2 },
  failed: { word: 'Did not finish', text: 'text-rose-700', ring: 'ring-1 ring-rose-300', chip: 'bg-rose-50 text-rose-700', icon: AlertTriangle },
  waiting: { word: 'Needs you', text: 'text-amber-800', ring: 'ring-1 ring-amber-300', chip: 'bg-amber-50 text-amber-800', icon: UserCheck },
  never: { word: 'Not run yet', text: 'text-slate-600', ring: 'ring-1 ring-slate-200', chip: 'bg-slate-100 text-slate-600', icon: Circle }
};

/** Each step with the state it has this moment: the run that goes on wins over what was saved before it. */
export const withLive = (steps, run) => steps.map(s => {
  const done = run?.results?.[s.key];
  const going = run?.state === 'running';
  if (going && run.now === s.key) return { ...s, look: 'running' };
  if (done && going) return { ...s, look: done.status, note: done.note, fresh: true };
  if (going && run.plan.includes(s.key)) return { ...s, look: 'queued' };
  return { ...s, look: s.status };
});

// The line to the next card (wide screens only). It moves while the step before it runs.
const Wire = ({ on, done }) => <span aria-hidden="true" className={`absolute -right-6 top-1/2 hidden h-0.5 w-6 xl:block ${on ? 'motion-safe:animate-wire bg-[length:12px_2px] bg-[linear-gradient(90deg,#6658dd_60%,transparent_60%)]' : done ? 'bg-emerald-300' : 'bg-slate-300'}`} />;

function StepCard({ s, n, on, wire, run, now, onPick }) {
  const l = LOOK[s.look] || LOOK.never;
  const Icon = ICON[s.key] || Circle;
  const going = s.look === 'running';
  return (
    <li className="relative">
      <button type="button" aria-pressed={on} aria-label={`${n}. ${s.name}: ${l.word}`} onClick={() => onPick(s.key)}
        className={`flex h-full w-full items-start gap-3 rounded-xl bg-white p-3 text-left cursor-pointer transition-shadow hover:shadow-md xl:min-h-[92px] ${l.ring} ${on && !going ? '!ring-2 !ring-indigo-300' : ''}`}>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${l.chip}`}><Icon size={18} aria-hidden="true" className={going && s.key === 'sync' ? 'motion-safe:animate-spin' : going ? 'motion-safe:animate-pulse' : ''} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-13.5 font-bold text-slate-900"><span className="tabular-nums" aria-hidden="true">{n}. </span>{s.name}</span>
          <span className={`mt-0.5 flex items-center gap-1 text-12.5 font-semibold ${l.text}`}><l.icon size={13} aria-hidden="true" className={going ? 'motion-safe:animate-spin' : ''} />{l.word}
            <span className="font-normal tabular-nums text-slate-600">{going && run.at ? took(now - new Date(run.at)) : s.look === 'ok' ? s.fresh ? 'just now' : s.last && day(s.last) : ''}</span></span>
          {going && run.stage?.of ? <span className="mt-1.5 block"><Bar value={(run.stage.n / run.stage.of) * 100} /></span>
            : s.note && s.look !== 'queued' && !going && <span className="mt-0.5 line-clamp-2 break-words text-12.5 text-slate-600">{s.note}</span>}
        </span>
      </button>
      {wire}
    </li>);
}

function EndCard({ icon: Icon, title, big, text, tone, to, wire }) {
  return (
    <li className="relative">
      <Link to={to} className={`flex h-full items-start gap-3 rounded-xl p-3 transition-shadow hover:shadow-md xl:min-h-[92px] ${tone}`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/80"><Icon size={18} aria-hidden="true" /></span>
        <span className="min-w-0 flex-1"><span className="block text-13.5 font-bold text-slate-900">{title}</span><span className="block text-13 font-semibold">{big}</span>{text && <span className="line-clamp-2 break-words text-12.5 text-slate-700">{text}</span>}</span>
      </Link>
      {wire}
    </li>);
}

/** The line from the end of one row to the start of the next (wide screens only). */
function Turn({ done }) {
  const tone = done ? 'bg-emerald-300' : 'bg-slate-300';
  return <div aria-hidden="true" className="relative hidden h-7 xl:block"><span className={`absolute right-[11%] top-0 h-3.5 w-0.5 ${tone}`} /><span className={`absolute left-[11%] right-[11%] top-3.5 h-0.5 ${tone}`} /><span className={`absolute left-[11%] top-3.5 h-3.5 w-0.5 ${tone}`} /></div>;
}

function Detail({ s, enabled, linked, busy, run, onRun }) {
  const l = LOOK[s.look] || LOOK.never;
  const parts = Object.entries(s.parts || {}).filter(([, p]) => p.note);
  const [to, page] = PAGE[s.key] || [];
  return (
    <div className="border-t border-slate-200 bg-white px-4 py-3.5">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-14 font-bold text-slate-900">{s.name} <span className={`text-12.5 font-semibold ${l.text}`}>{l.word}</span></p>
          <p className="text-13 text-slate-600">{s.what}. {s.every}.</p>
          {s.look === 'running' ? run.stage && <p className="mt-1.5 break-words text-13 font-semibold text-indigo-700">{run.stage.text}</p> : s.note && <p className="mt-1.5 break-words text-13 text-slate-800">{s.note}{s.code ? ` (${s.code})` : ''}</p>}
          {parts.length > 0 && s.look !== 'running' && <ul className="mt-1 space-y-0.5 text-12.5 text-slate-600">{parts.map(([k, p]) => <li key={k} className="break-words">{k.charAt(0).toUpperCase() + k.slice(1)}: {p.note}</li>)}</ul>}
        </div>
        <dl className="flex gap-6 text-12.5"><div><dt className="text-slate-600">Last</dt><dd className="font-semibold text-slate-900">{s.last ? fmtDateTime(s.last) : 'Never'}</dd></div><div><dt className="text-slate-600">Next</dt><dd className="font-semibold text-slate-900">{s.next ? day(s.next) : 'Not planned'}</dd></div></dl>
        <div className="flex items-center gap-3">{to && <Link to={to} className={link}>{page}</Link>}
          <Button size="sm" icon={RefreshCw} disabled={!linked || busy || (s.key === 'drafts' && !enabled)} onClick={() => onRun(s.key)}>Run this step</Button></div>
      </div>
    </div>);
}

export function Flow({ live, plan, busy, onRun }) {
  const d = live.data;
  const run = d.run;
  const going = run?.state === 'running';
  const now = useNow(live.skew, going);
  const [pick, setPick] = useState(null);
  const steps = withLive(plan.steps, run);
  const by = Object.fromEntries(steps.map(s => [s.key, s]));
  const auto = (going && run.now) || steps.find(s => s.look === 'failed')?.key || steps.find(s => s.look === 'waiting')?.key || null;
  const open = by[pick] || by[auto];
  useEffect(() => { if (going) setPick(null); }, [going]); // a new run is followed; choosing a card keeps that card open
  const wire = (s) => <Wire on={s.look === 'running'} done={s.look === 'ok'} />;
  const stepCard = (s, last) => <StepCard key={s.key} s={s} n={steps.indexOf(s) + 1} on={open?.key === s.key} run={run} now={now} wire={last ? null : wire(s)} onPick={(k) => setPick(p => (p === k ? null : k))} />;
  const next = (plan.coming || []).find(x => x.state === 'approved');
  const c = d.counts;
  const after = steps.filter(s => ['ask', 'report'].includes(s.key)); // these come after what was approved has gone out
  const pics = steps.find(s => s.key === 'photos'); // it brings photos in, so it stands just before the approval
  const work = steps.filter(s => !after.includes(s) && s !== pics);
  const rows = [work.slice(0, 4), work.slice(4)];
  const row = 'grid gap-2 sm:grid-cols-2 xl:grid-cols-4 xl:gap-6';
  return (
    <section aria-label="Automation flow" className={card}>
      <Head title="The daily steps" note={going ? 'The steps run one after another. You can close this page, the run goes on.' : 'It goes through these in order every day. Press one to see its result.'} />
      <div className="border-t border-slate-200 bg-slate-50 p-4 bg-[radial-gradient(#dbe0e5_1px,transparent_1px)] bg-[length:16px_16px]">
        {rows.map((r, n) => <React.Fragment key={n}><ol className={`${row} ${n ? 'mt-2 xl:mt-0' : ''}`} start={n * 4 + 1}>{r.map((s, i) => stepCard(s, i === r.length - 1))}</ol><Turn done={r.at(-1)?.look === 'ok'} /></React.Fragment>)}
        <ol className={`${row} mt-2 xl:mt-0 ${pics ? 'xl:!grid-cols-5' : ''}`} start={work.length + 1}>
          {pics && stepCard(pics, false)}
          <EndCard icon={UserCheck} title="You approve" to="?tab=queue" big={c.waiting ? `${c.waiting} waiting for you` : 'Nothing is waiting'} text={plan.auto_posts || plan.auto_replies ? 'Routine items you allowed skip this' : 'Nothing passes without your yes'} tone={c.waiting ? 'bg-amber-50 ring-1 ring-amber-300 text-amber-800' : 'bg-white ring-1 ring-slate-200 text-emerald-700'} wire={<Wire done={!c.waiting} />} />
          <EndCard icon={d.paused ? PauseCircle : Send} title="Goes to Google" to={c.failed ? '?tab=queue&show=failed' : c.scheduled ? '?tab=queue&show=approved' : '/google-posts'} big={c.failed ? `${c.failed} could not be sent` : d.paused ? 'Paused' : c.scheduled ? `${c.scheduled} approved` : 'Nothing approved yet'} text={c.failed ? c.scheduled ? `${c.scheduled} approved` : null : next && !d.paused ? `Next ${day(next.at)}, ${clock(next.at)}` : null}
            tone={c.failed ? 'bg-rose-50 ring-1 ring-rose-300 text-rose-700' : c.scheduled && !d.paused ? 'bg-emerald-50 ring-1 ring-emerald-300 text-emerald-700' : 'bg-white ring-1 ring-slate-200 text-slate-700'} wire={<Wire done={c.scheduled > 0} />} />
          {after.map((s, i) => stepCard(s, i === after.length - 1))}
        </ol>
      </div>
      {open && <Detail s={open} enabled={d.enabled} linked={d.linked} busy={busy || going} run={run} onRun={onRun} />}
    </section>);
}

/* ------------------------------------------------------------------------------------------------ approvals, right here */
export const KIND = { gbp_post: 'Google post', gbp_photo: 'Photo', review_reply: 'Review reply', profile_edit: 'Profile change', keyword_add: 'Search to follow' };
export const KIND_ICON = { gbp_post: Newspaper, gbp_photo: ImageIcon, review_reply: MessageSquare, profile_edit: Store, keyword_add: Search };
export const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
/** “Mon, Wed or Fri” when more days are allowed than are used. */
export const dayText = (l, n) => { const d = DAYS.filter(([k]) => (l || []).includes(k)).map(([, name]) => name); return d.length < 2 ? d.join('') : `${d.slice(0, -1).join(', ')} ${d.length > n ? 'or' : 'and'} ${d.at(-1)}`; };
/** The picture of an item, for PostImg. */
export const pictureOf = (it) => (it.kind === 'gbp_photo' ? `${SEO_API}${it.preview}` : it.card ? `${SEO_API}${it.card}` : it.needs_picture ? null : it.image_url); // the logo is not the picture of a post
export const servicesOf = (it) => (it.added_services || []).map(s => (typeof s === 'string' ? { name: s } : s)).filter(s => s.name);
export const nameOf = (it) => {
  if (it.kind === 'gbp_post') return it.headline || (it.text ? `${it.text.slice(0, 70)}…` : it.title);
  if (it.kind === 'review_reply') return `Reply to ${it.review?.author || 'a customer'}`;
  if (it.kind === 'keyword_add') return it.keyword || it.title;
  if (it.kind === 'gbp_photo') return it.name ? `Photo: ${it.name}` : it.title;
  const added = servicesOf(it);
  if (!it.changes?.description && added.length === 1) return `New service: ${added[0].name}`;
  return [it.changes?.description && 'New description', added.length && `${added.length} new service${added.length === 1 ? '' : 's'}`].filter(Boolean).join(' and ') || it.title;
};
const YES = { gbp_post: 'Approve', gbp_photo: 'Approve', review_reply: 'Approve and send now', profile_edit: 'Approve and change Google now', keyword_add: 'Follow this search' };

function Waiting({ it, bid, onDone }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const Icon = KIND_ICON[it.kind] || Newspaper;
  const name = `${nameOf(it)}${it.kind === 'review_reply' && it.review?.rating ? `, ${it.review.rating}★` : ''}`;
  const late = it.publish_at && new Date(it.publish_at) < new Date();
  const pic = pictureOf(it);
  const free = ['gbp_post', 'gbp_photo'].includes(it.kind) && (late || !it.publish_at);
  const act = async (what) => {
    setBusy(what); setError(null);
    try {
      const r = await api(`/businesses/${bid}/autopilot/items/${it.id}/${what}`, { method: 'POST', body: what === 'approve' && free ? { free: true } : {} });
      if (r.status === 'failed') setError(r.result?.error || 'It could not be sent.'); else onDone(what === 'reject' ? 'Rejected.' : r.status === 'scheduled' && r.publish_at ? `Approved. It goes out ${day(r.publish_at)}, ${clock(r.publish_at)}.` : 'Approved and done.');
    } catch (e) { setError(e.message); }
    setBusy(null);
  };
  const off = Boolean(busy) || it.drawing; // what is approved must be what is sent, so its picture is waited for
  const added = servicesOf(it).map(s => s.name);
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 cursor-pointer">
        <PostImg src={pic} alt="" loading="lazy" className="h-12 w-16 shrink-0 rounded-lg bg-slate-100 object-contain"><span className="flex h-12 w-16 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Icon size={18} aria-hidden="true" /></span></PostImg>
        <span className="min-w-0 flex-1"><span className="line-clamp-2 text-13.5 font-semibold text-slate-900">{name}</span><span className="block text-12.5 text-slate-600">{KIND[it.kind] || 'Item'}{it.publish_at ? late ? ', its day has passed' : `, ${day(it.publish_at)} ${clock(it.publish_at)}` : ''}{it.needs_picture ? <b className="font-semibold text-amber-800">, needs a picture</b> : it.risk === 'high' ? <b className="font-semibold text-rose-700">, read it carefully</b> : ''}</span></span>
        <span className="hidden shrink-0 text-13 font-semibold text-indigo-700 sm:block min-[1360px]:hidden">{open ? 'Close' : 'Review'}</span><ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="space-y-3 px-4 pb-4">
        <PostImg src={pic} alt="The picture" className="max-h-80 w-full rounded-lg bg-slate-50 object-contain">{pic && <p className="text-13 text-slate-700">The picture could not be loaded here.</p>}</PostImg>
        {it.review?.text && <blockquote className="border-l-2 border-slate-300 pl-3 text-13 text-slate-700">{it.review.text}</blockquote>}
        {it.text && <p className="whitespace-pre-line break-words text-13.5 text-slate-900">{it.text}</p>}
        {it.changes?.description && <div className="text-13"><p className="font-semibold text-slate-900">New description</p><p className="break-words text-slate-800">{it.changes.description}</p></div>}
        {added.length > 0 && <p className="text-13 text-slate-800"><b className="font-semibold text-slate-900">New services:</b> {added.join(', ')}</p>}
        {it.reason && <p className="text-13 text-slate-700">{it.reason}</p>}
        {it.risk === 'high' && it.risk_why && <p className="text-12.5 text-rose-700">{it.risk_why}</p>}
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap items-center gap-2">
          {it.needs_picture ? <Link to={`?tab=queue&item=${it.id}`} className={link}>Create its picture first</Link> : YES[it.kind] && <Button size="sm" variant="primary" icon={Check} busy={busy === 'approve'} disabled={off} onClick={() => act('approve')}>{free ? 'Approve for the next free day' : it.kind === 'gbp_post' || it.kind === 'gbp_photo' ? `Approve for ${day(it.publish_at)}` : YES[it.kind]}</Button>}
          <Button size="sm" busy={busy === 'reject'} disabled={off} onClick={() => act('reject')}>Reject</Button>
          {it.drawing && <span className="text-12.5 text-slate-600">Its picture is being drawn</span>}
          {!it.needs_picture && <Link to={`?tab=queue&item=${it.id}`} className={`${link} ml-auto`}>Edit in the queue</Link>}</div>
      </div>}
    </li>);
}

export function Approvals({ bid, items, onDone, message }) {
  const rows = (items || []).slice(0, 4);
  return (
    <section aria-label="Waiting for your approval" className={card}>
      <Head title={items?.length ? `${items.length} waiting for your approval` : 'Waiting for your approval'} note="Nothing goes to Google before you say yes.">{(items || []).length > 0 && <Link to="?tab=queue" className={link}>{items.length > 4 ? `See all ${items.length}` : 'Open approvals'}</Link>}</Head>
      {message && <p role="status" className="flex items-center gap-2 border-t border-emerald-100 bg-emerald-50 px-4 py-2 text-13 font-semibold text-emerald-800"><CheckCircle2 size={15} aria-hidden="true" />{message}</p>}
      {!items ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-600">Loading</p> : !rows.length ? <p className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 text-13 text-slate-700"><CheckCircle2 size={15} className="text-emerald-600" aria-hidden="true" />You are up to date. New items appear here as soon as they are written.</p>
        : <ul className="divide-y divide-slate-100 border-t border-slate-100">{rows.map(it => <Waiting key={it.id} it={it} bid={bid} onDone={onDone} />)}</ul>}
    </section>);
}

/* ------------------------------------------------------------------------------------------------ the live feed */
const DOT = { ok: 'bg-emerald-500', wait: 'bg-amber-500', bad: 'bg-rose-500', info: 'bg-slate-400' };

export function Feed({ live }) {
  const rows = live.data.feed.slice(0, 6);
  const seen = useRef(null);
  if (!seen.current) seen.current = new Set(live.data.feed.map(r => r.id)); // only what arrives while the page is open is marked as new
  const now = useNow(live.skew);
  const ago = (iso) => { const m = Math.floor((now - new Date(iso)) / 60000); return m < 1 ? 'Now' : m < 60 ? `${m} min` : new Date(iso).toDateString() === new Date(now).toDateString() ? clock(iso) : fmtDateTime(iso); };
  return (
    <section aria-label="Live activity" className={card}>
      <Head title="Latest activity"><Link to="?tab=history" className={link}>See all</Link></Head>
      {!rows.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">Nothing has happened yet. Every step shows here the moment it runs.</p> : (
        <ol aria-label="Newest first" className="border-t border-slate-100 px-4 py-2">{rows.map((r, i) => (
          <li key={r.id} className={`relative flex gap-3 rounded-lg py-2 pr-2 transition-colors ${seen.current.has(r.id) ? '' : 'bg-indigo-50'}`}>
            <span className="relative flex w-3 shrink-0 justify-center" aria-hidden="true">{i < rows.length - 1 && <span className="absolute top-3 -bottom-3 w-px bg-slate-200" />}<span className={`relative mt-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${DOT[r.tone]}`} /></span>
            <div className="min-w-0 flex-1"><p className="text-13 font-semibold text-slate-900">{r.title}{r.by && <span className="font-normal text-slate-600"> by {r.by}</span>}</p>{r.text && <p className="line-clamp-2 break-words text-12.5 text-slate-600">{r.text}</p>}</div>
            <time dateTime={r.at} title={fmtDateTime(r.at)} className="shrink-0 text-12.5 tabular-nums text-slate-600">{ago(r.at)}</time>
          </li>))}</ol>)}
    </section>);
}
