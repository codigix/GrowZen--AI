import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Circle, Image as ImageIcon, MessageSquare, Newspaper, PenLine, Search, ShieldCheck, Star, Store, TriangleAlert, UserCheck } from 'lucide-react';
import { Button, ErrorNote, Segmented, inputCls, useAction } from './SeoUi';
import { card, dayText, Head, link } from './GmbLive';
import { PostImg } from './PostStudio';
import { SEO_API, api, fmt, fmtDate, useApi } from './seoApi';

const STATE = {
  done: ['Done', 'bg-emerald-50 text-emerald-800', 'bg-emerald-500'],
  approved: ['Approved', 'bg-indigo-50 text-indigo-800', 'bg-indigo-500'],
  waiting: ['Needs you', 'bg-amber-50 text-amber-900', 'bg-amber-500'],
  planned: ['Planned', 'bg-slate-100 text-slate-700', 'bg-slate-400'],
  failed: ['Failed', 'bg-rose-50 text-rose-800', 'bg-rose-500']
};
const TYPE_ICON = { post: Newspaper, photo: ImageIcon, reply: MessageSquare, profile: Store, search: Search, review: Star, ask: UserCheck, remind: Bell, check: ShieldCheck, draft: PenLine, approve: UserCheck };
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EFFECT = { Strongest: 'Moves your place the most', Strong: 'Moves your place a lot', Medium: 'Moves your place some', Small: 'Moves your place a little' };

const dateOf = (s) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
const dayName = (s, how = { weekday: 'long', day: 'numeric', month: 'long' }) => dateOf(s).toLocaleDateString('en-GB', how);
const wordOf = (it) => (it.you && it.state === 'planned' ? 'Your part' : STATE[it.state][0]);

const Tile = ({ name, value, note, tone = 'text-slate-600', to, act, share }) => (
  <div className="min-w-0 bg-white px-4 py-3">
    <dt className="flex items-baseline justify-between gap-2 text-12.5 text-slate-600"><span>{name}</span>{to && <Link to={to} className={link} aria-label={`${act}: ${name}`}>{act}</Link>}</dt>
    <dd className="mt-0.5 text-22 font-bold tabular-nums text-slate-900">{value}</dd>
    {share != null && <dd className="mb-1.5 mt-1"><span className="block h-1.5 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full ${share >= 1 ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${Math.min(100, share * 100)}%` }} /></span></dd>}
    {note && <dd className={`break-words text-12.5 ${tone}`}>{note}</dd>}
  </div>);
// Four across where the card has the whole width (below 1360px), two in the side column.
const Tiles = ({ children }) => <dl className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 sm:grid-cols-4 min-[1360px]:grid-cols-2">{children}</dl>;
/** A number of the plan: how many so far, of how many aimed at. */
const Goal = ({ done, of, ...rest }) => <Tile {...rest} value={<>{done}<span className="text-13 font-semibold text-slate-600"> of {of}</span></>} share={of ? done / of : 0} />;

/** Today's position: the score, the reviews, the place on Maps and what Google reports for the last 28 days. */
export function Stand({ b, s, linked }) {
  const perf = useApi(linked ? `/businesses/${b.id}/gbp/performance?days=28` : null); // Google has figures for a connected profile only
  const d = perf.data;
  const figure = ([key, name]) => {
    const m = (d?.metrics || []).find(x => x.key === key);
    const diff = !m || m.previous == null ? null : m.total - m.previous;
    return <Tile key={key} name={name} value={m ? fmt(m.total) : '—'} tone={diff > 0 ? 'text-emerald-700 font-semibold' : diff < 0 ? 'text-rose-700 font-semibold' : 'text-slate-600'}
      note={!d ? '' : !m ? 'No figures yet' : diff == null ? 'Nothing to compare yet' : diff === 0 ? 'Same as before' : `${fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'fewer'} than before`} />;
  };
  const r = s.reviews, m = s.maps;
  return (
    <section aria-label="Where we stand" className={card}>
      <Head title="Where we stand today" note={d?.has_data ? 'Views and calls: 28 days, against the 28 before' : null}>{linked && <Link to="/gmb-profile/performance" className={link}>All figures</Link>}</Head>
      <Tiles>
        <Tile name="Local SEO score" to="/gmb-profile/local-seo" act="Details" value={<>{s.score}<span className="text-13 font-semibold text-slate-600"> of 100</span></>} />
        <Tile name="Reviews" value={<>{fmt(r.count)}{r.rating && <span className="text-13 font-semibold text-slate-600"> at {r.rating.toFixed(1)}★</span>}</>} note={r.count < r.target ? `The aim is ${r.target}` : 'Level with those ahead'} />
        <Tile name="New reviews, 30 days" value={r.new30} note={r.unanswered ? `${r.unanswered} without a reply` : r.count ? 'Every review has a reply' : null} tone={r.unanswered ? 'text-amber-800 font-semibold' : undefined} />
        <Tile name="In the first 3 on Maps" value={m.read ? <>{m.first3}<span className="text-13 font-semibold text-slate-600"> of {m.cells}</span></> : '—'}
          note={!m.areas ? 'No target areas yet' : !m.read ? 'Areas not read yet' : `${m.won} of ${m.areas} areas won`} />
        {linked && [['views', 'Profile views'], ['calls', 'Calls'], ['directions', 'Directions'], ['website_clicks', 'Website clicks']].map(figure)}
      </Tiles>
      {perf.error && <div className="px-4 pb-3"><ErrorNote>{perf.error.message}</ErrorNote></div>}
    </section>);
}

/** The month's four numbers, each against what the plan aims at. `ask` is what only a person can do today for more reviews. */
function Targets({ d, ask }) {
  const p = d.plan, past = d.kind === 'past';
  const todo = d.kind === 'current' ? ask : null;
  const made = p.improvements.filter(i => i.done).length;
  const missing = p.photos.types.filter(t => !t.done).map(t => t.name);
  const queued = (x) => [x.approved && `${x.approved} approved`, x.waiting && `${x.waiting} waiting for your yes`].filter(Boolean).join(', ');
  const go = (to, act) => (past ? {} : { to, act });
  return (
    <Tiles>
      <Goal name="Posts" done={p.posts.done} of={p.posts.planned} {...go('?tab=settings', 'Change')}
        note={past ? null : !d.per_week.posts ? 'Switched off in Settings' : queued(p.posts) || `${d.per_week.posts} a week`} />
      <Goal name="Photos" done={p.photos.done} of={p.photos.planned} {...go('/media-management?ask=1', 'Add')}
        note={past ? null : !d.per_week.photos ? 'Switched off in Settings' : [queued(p.photos), missing.length && `Missing: ${missing.join(', ')}`].filter(Boolean).join('. ') || `${d.per_week.photos} a week`} />
      <Goal name="New reviews" done={p.reviews.done} of={p.reviews.planned} {...go('?tab=reviews', todo?.do || 'Ask')} tone={todo ? 'text-amber-800 font-semibold' : undefined}
        note={todo ? todo.title : !past ? 'About one a week' : p.start.reviews === p.end.reviews ? `${p.end.reviews} in all` : `${p.start.reviews} → ${p.end.reviews} in all`} />
      <Goal name="Profile fixes" done={made} of={p.improvements.length} note={p.improvements.length ? null : 'Nothing to improve'} />
    </Tiles>);
}

/** Where customers should find the business: each area, and for how many of the searches it is in the first 3 there. */
function Areas({ areas, past }) {
  return (
    <div className="border-t border-slate-100 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3"><h3 className="text-14 font-bold text-slate-900">Areas we target</h3>{!past && <Link to="?tab=strategy" className={link} aria-label="Change the target areas">Change</Link>}</div>
      {!areas.length ? <p className="pt-1 text-13 text-slate-700">No target areas yet.</p> : (
        <ul className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{areas.map(a => (
          <li key={a.id} className={`rounded-lg px-3 py-2 ring-1 ${a.focus ? 'bg-indigo-50 ring-indigo-200' : 'ring-slate-200'}`}>
            <p className="break-words text-13 font-bold text-slate-900">{a.name}{a.km != null && <span className="font-normal text-slate-600"> · {a.km} km</span>}</p>
            <p className="text-12.5 text-slate-700">{a.top == null ? 'Not read yet' : `In the first 3 for ${a.top} of ${a.of} ${a.of === 1 ? 'search' : 'searches'}`}{a.top != null && a.start != null && a.start !== a.top ? `, ${a.top > a.start ? 'up' : 'down'} from ${a.start}` : ''}</p>
            {a.focus && <p className="text-12 font-semibold text-indigo-800">Worked on now</p>}
          </li>))}</ul>)}
    </div>);
}

/** Every improvement the month asks of the profile, the website and the listings: ticked once it is right, else with what to do. */
function Improvements({ items, levers, past }) {
  const [all, setAll] = useState(past);
  const open = items.filter(i => !i.done);
  const show = all ? items : open.slice(0, 3); // what is still to do comes first; the rest on request
  const groups = Object.entries(levers).map(([key, l]) => ({ ...l, key, list: show.filter(i => i.lever === key) })).filter(g => g.list.length);
  return (
    <div className="border-t border-slate-100 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3"><h3 className="text-14 font-bold text-slate-900">Profile improvements <span className="font-normal tabular-nums text-slate-600">{items.length - open.length} of {items.length} done</span></h3>
        {!past && items.length > show.length || (all && !past && items.length > 3) ? <button type="button" aria-expanded={all} onClick={() => setAll(v => !v)} className={`cursor-pointer ${link}`}>{all ? 'Show less' : `Show all ${items.length}`}</button> : null}</div>
      {!open.length && !all && <p className="flex items-center gap-1.5 pt-1 text-13 font-semibold text-emerald-700"><CheckCircle2 size={14} aria-hidden="true" />Nothing to improve right now</p>}
      {groups.map(g => (
        <div key={g.key} className="mt-2.5">
          <h4 className="text-13 font-bold text-slate-900">{g.title} <span className="font-normal text-slate-600">· {EFFECT[g.effect] || g.effect}</span></h4>
          {!past && <p className="text-12.5 text-slate-600"><b className="font-semibold">The app:</b> {g.does}</p>}
          <ul className="mt-1 divide-y divide-slate-100">{g.list.map(i => (
            <li key={i.id} className="flex items-start gap-2.5 py-1.5">
              {i.done ? <CheckCircle2 size={16} role="img" aria-label="Done" className="mt-0.5 shrink-0 text-emerald-600" /> : <Circle size={16} role="img" aria-label="Still to do" className="mt-0.5 shrink-0 text-slate-400" />}
              <div className="min-w-0 flex-1">
                <p className={`break-words text-13 ${i.done ? 'text-slate-600' : 'font-semibold text-slate-900'}`}>{i.title}{!i.done && i.value && <span className="font-normal text-slate-600"> · {i.value}</span>}</p>
                {!i.done && !past && i.todo && <p className="break-words text-12.5 text-slate-700">{i.todo}</p>}
              </div>
              {!i.done && !past && i.to && <Link to={i.to} className={link} aria-label={`${i.do}: ${i.title}`}>{i.do}</Link>}
            </li>))}</ul>
        </div>))}
    </div>);
}

/** A month that is over: its plan against what happened, where one was saved, and what Google reported. */
function Past({ d }) {
  const r = d.results, p = d.plan;
  const google = (v) => (r.figure_days ? fmt(v) : '—');
  const moved = (name, from, to) => (from == null || to == null ? '' : `${name}: ${from === to ? to : `${from} → ${to}`}.`);
  const said = [r.figure_days ? `Google's figures cover ${r.figure_days} day${r.figure_days === 1 ? '' : 's'} of this month.` : 'Google has no figures for this month.',
    ...(p ? [`Review replies posted: ${r.replies}. Customers asked: ${r.asked}.`, moved('Local SEO score', p.start.score, p.end.score), moved('Searches in the first 3 on Maps', p.start.first3, p.end.first3)]
      : [r.photos ? `${r.photos} photo${r.photos === 1 ? '' : 's'} added.` : '', 'No plan was saved for this month.'])].filter(Boolean).join(' ');
  return (
    <>
      {p && <Targets d={d} />}
      <Tiles>
        {!p && <><Tile name="Posts published" value={r.posts} /><Tile name="Review replies" value={r.replies} /><Tile name="New reviews" value={r.reviews} /><Tile name="Customers asked" value={r.asked} /></>}
        <Tile name="Profile views" value={google(r.views)} /><Tile name="Calls" value={google(r.calls)} /><Tile name="Directions" value={google(r.directions)} /><Tile name="Website clicks" value={google(r.website_clicks)} />
      </Tiles>
      <p className="border-t border-slate-100 px-4 py-2 text-12.5 text-slate-600">{said}</p>
    </>);
}

const FIRST = ['failed', 'waiting', 'approved', 'done', 'planned'];

/** Another day for a post or photo: the free posting days of this month, a swap with one already planned, or any day and time. An approved one stays approved. */
function Move({ it, d, bid, onMoved, onClose }) {
  const [to, setTo] = useState('');
  const [own, setOwn] = useState('');
  const [busy, error, run] = useAction();
  const all = d.days.flatMap(x => x.items.filter(i => i.type === it.type && i.when && i.when !== it.when && new Date(i.when) > new Date()).map(i => ({ ...i, date: x.date })));
  const free = all.filter(i => i.state === 'planned'), taken = all.filter(i => i.id);
  const label = (i) => `${dayName(i.date, { weekday: 'short', day: 'numeric', month: 'short' })}, ${i.time}`;
  const go = () => run('move', async () => {
    const swap = taken.find(i => String(i.id) === to);
    const r = await api(`/businesses/${bid}/autopilot/items/${it.id}/move`, { method: 'POST', body: { publish_at: to === 'own' ? new Date(own).toISOString() : swap ? swap.when : to, swap: Boolean(swap) } });
    await onMoved(r, it);
  });
  return (
    <form className="mt-2 rounded-lg bg-slate-50 px-3 py-2.5" onSubmit={e => { e.preventDefault(); go(); }}>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 basis-56 text-12.5 font-semibold text-slate-700">Move to
          <select value={to} onChange={e => setTo(e.target.value)} className={`${inputCls} mt-1 w-full font-normal`}>
            <option value="">Choose a day</option>
            {free.length > 0 && <optgroup label="Free days">{free.map(i => <option key={i.when} value={i.when}>{label(i)}</option>)}</optgroup>}
            {taken.length > 0 && <optgroup label="Swap with">{taken.map(i => <option key={i.id} value={String(i.id)}>{label(i)}: {i.name}</option>)}</optgroup>}
            <option value="own">Another day and time</option>
          </select></label>
        {to === 'own' && <label className="text-12.5 font-semibold text-slate-700">Day and time<input type="datetime-local" value={own} onChange={e => setOwn(e.target.value)} className={`${inputCls} mt-1 block font-normal`} /></label>}
        <Button size="sm" type="submit" variant="primary" busy={busy === 'move'} disabled={!to || (to === 'own' && !own)}>{it.state === 'approved' ? 'Move it' : 'Save the day'}</Button>
        <Button size="sm" type="button" variant="ghost" disabled={Boolean(busy)} onClick={onClose}>Cancel</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </form>);
}

function Items({ items, d, bid, onMoved }) {
  const [moving, setMoving] = useState(null);
  const [all, setAll] = useState(false);
  const sorted = [...items].sort((a, b) => FIRST.indexOf(a.state) - FIRST.indexOf(b.state)); // what needs a person is on top
  const show = all || items.length <= 5 ? sorted : sorted.slice(0, 4);
  return (
    <>
    <ul className="divide-y divide-slate-100">{show.map((it, i) => {
      const Icon = TYPE_ICON[it.type] || Circle;
      return (
        <li key={i} className="flex items-start gap-x-3 py-2">
          <PostImg src={it.image?.startsWith('/') ? `${SEO_API}${it.image}` : it.image} alt="" loading="lazy" className="mt-0.5 h-14 w-[74px] shrink-0 rounded-lg bg-slate-100 object-contain"><span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${STATE[it.state][1]}`}><Icon size={14} aria-hidden="true" /></span></PostImg>
          <div className="min-w-0 flex-1"><p className="break-words text-13 font-semibold text-slate-900">{it.time && <span className="mr-2 tabular-nums text-slate-600">{it.time}</span>}{it.text}</p>{it.note && <p className="break-words text-12.5 text-slate-600">{it.note}</p>}
            {it.warn && <p className="mt-0.5 flex items-start gap-1.5 break-words text-12.5 font-semibold text-amber-800"><TriangleAlert size={14} aria-hidden="true" className="mt-px shrink-0" />{it.warn}</p>}
            {it.id && (moving === it.id ? <Move it={it} d={d} bid={bid} onMoved={onMoved} onClose={() => setMoving(null)} /> : <button type="button" onClick={() => setMoving(it.id)} className={`mt-0.5 cursor-pointer ${link}`} aria-label={`Move to another day: ${it.name}`}>Move to another day</button>)}</div>
          <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-start sm:gap-3">
            <span className={`rounded px-1.5 py-0.5 text-11.5 font-semibold ${STATE[it.state][1]}`}>{wordOf(it)}</span>
            <span className="text-right sm:w-9">{it.to && <Link to={it.to} className={link} aria-label={`Open: ${it.text}`}>Open</Link>}</span>
          </div>
        </li>);
    })}</ul>
    {items.length > 5 && <button type="button" aria-expanded={all} onClick={() => setAll(v => !v)} className={`mt-1 cursor-pointer ${link}`}>{all ? 'Show less' : `Show all ${items.length}`}</button>}
    </>);
}

const some = (n, one) => `${fmt(n)} ${one}${n === 1 ? '' : 's'}`;
const figuresLine = (f) => `On Google that day: ${some(f.views, 'view')}, ${some(f.calls, 'call')}, ${some(f.directions, 'direction')}, ${some(f.website_clicks, 'website click')}.`;

/** The month as a calendar; pressing a day lists everything on it. */
function Grid({ d, pick, onPick, bid, onMoved }) {
  const lead = (dateOf(d.days[0].date).getDay() + 6) % 7;
  const tail = (7 - ((lead + d.days.length) % 7)) % 7;
  const open = d.days.find(x => x.date === pick) || d.days[0];
  return (
    <>
      <div className="grid grid-cols-7 border-t border-slate-200 bg-slate-50 text-center text-11.5 font-semibold text-slate-600">{WEEK.map(w => <span key={w} className="py-1.5">{w}</span>)}</div>
      <div className="grid grid-cols-7 gap-px border-y border-slate-200 bg-slate-200">
        {Array.from({ length: lead }, (_, i) => <span key={`a${i}`} className="bg-slate-50" />)}
        {d.days.map(x => {
          const today = x.date === d.today;
          return (
            <button key={x.date} type="button" aria-pressed={x.date === open.date} aria-label={`${dayName(x.date)}${today ? ', today' : ''}${x.festival ? `, ${x.festival}` : ''}: ${x.items.length ? x.items.map(i => `${i.text}, ${wordOf(i)}`).join('. ') : 'nothing special'}`} onClick={() => onPick(x.date)}
              className={`flex min-h-[46px] min-w-0 flex-col items-stretch justify-start gap-1 p-1 text-left cursor-pointer md:min-h-[92px] md:p-1.5 ${x.date < d.today ? 'bg-slate-50' : 'bg-white'} ${x.date === open.date ? 'ring-2 ring-inset ring-indigo-500' : 'hover:bg-indigo-50'}`}>
              <span className={`flex h-5 min-w-5 items-center justify-center self-start rounded-full text-12.5 font-bold tabular-nums ${today ? 'bg-indigo-600 px-1 text-white' : 'text-slate-700'}`}>{dateOf(x.date).getDate()}</span>
              {x.festival && <span aria-hidden="true" className="block h-1.5 w-1.5 rounded-full bg-fuchsia-600 md:h-auto md:w-auto md:rounded md:bg-fuchsia-50 md:px-1 md:py-0.5 md:text-11.5 md:font-semibold md:leading-tight md:text-fuchsia-900"><span className="hidden md:block">{x.festival}</span></span>}
              <span className="flex flex-wrap gap-0.5 md:hidden" aria-hidden="true">{x.items.slice(0, 4).map((it, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full ${STATE[it.state][2]}`} />)}</span>
              <span className="hidden min-w-0 flex-col gap-0.5 md:flex" aria-hidden="true">
                {x.items.slice(0, 3).map((it, i) => { const Icon = TYPE_ICON[it.type] || Circle; return <span key={i} className={`flex min-w-0 ${it.name ? 'items-start' : 'items-center'} gap-1 rounded px-1 py-0.5 text-11.5 font-semibold ${STATE[it.state][1]}`}><Icon size={11} className={`shrink-0 ${it.name ? 'mt-0.5' : ''}`} />{it.name ? <span className="min-w-0 flex-1 leading-tight"><span className="block tabular-nums">{it.time}</span><span className="line-clamp-2 break-words font-normal">{it.name}</span></span> : <span className="truncate">{it.short}</span>}{it.warn && <TriangleAlert size={11} className="ml-auto mt-0.5 shrink-0 text-amber-700" />}</span>; })}
                {x.items.length > 3 && <span className="text-11.5 font-semibold text-slate-600">+{x.items.length - 3} more</span>}
              </span>
            </button>);
        })}
        {Array.from({ length: tail }, (_, i) => <span key={`z${i}`} className="bg-slate-50" />)}
      </div>
      <div className="px-4 py-3" aria-live="polite">
        <h3 className="text-14 font-bold text-slate-900">{dayName(open.date)}{open.festival && <span className="font-semibold text-fuchsia-800">: {open.festival}</span>}{open.date === d.today && <span className="font-semibold text-indigo-700"> (today)</span>}</h3>
        {open.figures && <p className="text-12.5 text-slate-600">{figuresLine(open.figures)}</p>}
        {open.items.length ? <Items key={open.date} items={open.items} d={d} bid={bid} onMoved={onMoved} /> : <p className="pt-1 text-13 text-slate-700">{open.date < d.today ? 'Nothing was recorded on this day.' : 'Nothing goes out on this day.'}</p>}
      </div>
    </>);
}

/** The same days as a plain list: today and what is ahead first, the earlier days on request. */
function Days({ d, bid, onMoved }) {
  const [earlier, setEarlier] = useState(false);
  const rows = d.days.filter(x => x.items.length || x.festival || x.date === d.today);
  const before = d.kind === 'current' ? rows.filter(x => x.date < d.today) : [];
  const shown = earlier ? rows : rows.filter(x => !before.includes(x));
  return (
    <div className="border-t border-slate-100">
      {before.length > 0 && <button type="button" onClick={() => setEarlier(v => !v)} className="w-full border-b border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer">{earlier ? 'Hide the earlier days' : `Show the earlier days (${before.length})`}</button>}
      {!shown.length ? <p className="px-4 py-3 text-13 text-slate-700">Nothing is recorded or planned.</p> : (
        <ol className="divide-y divide-slate-200">{shown.map(x => (
          <li key={x.date} className={`grid gap-x-4 px-4 py-2 sm:grid-cols-[9.5rem_1fr] ${x.date === d.today ? 'bg-indigo-50/60' : ''}`}>
            <div className="pt-2"><p className="text-13 font-bold text-slate-900">{dayName(x.date, { weekday: 'short', day: 'numeric', month: 'short' })}</p>{x.festival && <p className="text-12 font-semibold text-fuchsia-800">{x.festival}</p>}{x.date === d.today && <p className="text-12 font-semibold text-indigo-700">Today</p>}</div>
            <div className="min-w-0">{x.items.length ? <Items items={x.items} d={d} bid={bid} onMoved={onMoved} /> : <p className="py-2 text-13 text-slate-700">Nothing goes out on this day.</p>}{x.figures && <p className="pb-1 text-12.5 text-slate-600">{figuresLine(x.figures)}</p>}</div>
          </li>))}</ol>)}
    </div>);
}

/** The month being looked at and what the server says about it. The page asks for it beside its other requests, not after them. */
export function useMonth(bid) {
  const [month, setMonth] = useState(null);
  const q = useApi(`/businesses/${bid}/gmb-engine/month${month ? `?month=${month}` : ''}`);
  return { ...q, month, setMonth };
}

/** The month's goals, or what a month that is over brought. */
export function MonthGoals({ d, ask }) {
  const past = d.kind === 'past';
  const saved = past || !d.plan ? null : d.plan.saved ? `Plan saved on ${fmtDate(d.plan.saved)}` : d.kind === 'next' ? 'A preview: it is saved when the month starts' : 'It is saved once automation is on';
  return (
    <section aria-label="Goals of the month" className={card}>
      <Head title={past ? `What happened in ${d.label}` : `Goals for ${d.label}`} note={saved} />
      {past ? <Past d={d} /> : d.plan ? <Targets d={d} ask={ask} /> : <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">The plan is made once the profile is connected.</p>}
    </section>);
}

/** What the month asks of the profile, and the areas it works for. */
export function MonthWork({ d }) {
  const p = d.plan, past = d.kind === 'past';
  if (!p) return null;
  return <section aria-label="Improvements and areas" className={`${card} [&>div:first-child]:border-t-0`}><Improvements key={d.month} items={p.improvements} levers={d.levers} past={past} /><Areas areas={p.areas} past={past} /></section>;
}

/** Every day of the month, with what was done or is planned. The month is chosen here; the goals beside it follow. */
export function MonthDays({ b, m, onChanged }) {
  const [view, setView] = useState('calendar');
  const [only, setOnly] = useState('posts'); // posts and photos, or also the checks and the customers to ask
  const [said, setSaid] = useState(null);
  const [picked, setPicked] = useState(null);
  const whole = m.data;
  const mine = (i) => only === 'all' || i.type === 'post' || i.type === 'photo';
  const d = { ...whole, days: whole.days.map(x => ({ ...x, items: x.items.filter(mine) })) };
  const ahead = d.days.flatMap(x => x.items.filter(i => i.type === 'post' && i.id && new Date(i.when) > new Date()).map(i => ({ ...i, date: x.date })));
  const next = d.kind === 'current' ? ahead[0] : null;
  const atRisk = ahead.filter(i => i.warn).length;
  const rule = [['Posts', 'posts'], ['Photos', 'photos']].filter(([, k]) => d.per_week[k]).map(([name, k]) => `${name}: ${dayText(d.times[k].days, d.per_week[k])} at ${d.times[k].time}`).join('. ');
  const pick = picked && picked.slice(0, 7) === d.month ? picked : (d.days.find(x => x.items.length && x.date >= d.today) || d.days.find(x => x.date === d.today) || d.days.find(x => x.items.length) || d.days[0]).date; // today, or the next day something goes out
  const busy = m.loading && m.month && m.month !== d.month;
  const turn = (to) => { m.setMonth(to); setPicked(null); setSaid(null); };
  const onMoved = async (r, it) => {
    const on = new Date(r.item.publish_at).toLocaleDateString('en-CA', { timeZone: d.timezone });
    setSaid(`${it.name} now goes out ${dayName(on)}${r.swapped ? `, and the two changed places` : ''}.${it.state === 'approved' ? '' : ' It still waits for your yes.'}`);
    await m.reload(true);
    setPicked(on);
    onChanged?.();
  };
  const showDays = d.linked || whole.days.some(x => x.items.length); // a month of empty squares says nothing
  return (
    <section aria-label="Day by day" className={card}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <h2 className="min-w-0 flex-1 basis-32 text-16 font-bold text-slate-900">{busy ? 'Loading' : d.label}</h2>
        <div role="group" aria-label="Month" className="flex items-center gap-1.5">
          <Button size="sm" icon={ChevronLeft} title="Earlier month" disabled={!d.prev || busy} onClick={() => turn(d.prev)} />
          <Button size="sm" icon={ChevronRight} title="Later month" disabled={!d.next || busy} onClick={() => turn(d.next)} />
        </div>
        {showDays && <Segmented size="sm" label="Show" value={view} onChange={setView} options={[{ id: 'calendar', label: 'Calendar', icon: false }, { id: 'list', label: 'List', icon: false }]} />}
      </div>
      {showDays && d.kind !== 'past' && d.linked && d.enabled && rule && (
        <div className="space-y-1 px-4 pb-3 text-13 text-slate-700">
          {next && <p><b className="font-semibold text-slate-900">Next post: {dayName(next.date, { weekday: 'short', day: 'numeric', month: 'short' })}, {next.time}.</b> {next.name}{next.state === 'waiting' ? ' (waits for your yes)' : ''}</p>}
          <p>{rule}. <Link to="?tab=settings" className={link}>Change days</Link></p>
          {atRisk > 0 && <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-900"><TriangleAlert size={16} aria-hidden="true" className="mt-px shrink-0" />{atRisk === 1 ? '1 post has its picture only on the computer where it was made. Keep the app running there when it goes out, or make the picture again on the live site.' : `${atRisk} posts have their pictures only on the computer where they were made. Keep the app running there when they go out, or make the pictures again on the live site.`}</p>}
        </div>)}
      {said && <p role="status" className="flex items-center gap-2 border-t border-emerald-100 bg-emerald-50 px-4 py-2 text-13 font-semibold text-emerald-800"><CheckCircle2 size={15} aria-hidden="true" />{said}</p>}
      {!showDays ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">Nothing is recorded or planned.</p> : <>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-100 px-4 py-2.5">
        <Segmented size="sm" label="On the calendar" value={only} onChange={setOnly} options={[{ id: 'posts', label: 'Posts and photos', icon: false }, { id: 'all', label: 'Everything', icon: false }]} />
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-12 text-slate-600" aria-label="Colours">{Object.entries(STATE).map(([k, [word, , dot]]) => <li key={k} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />{word}</li>)}</ul></div>
        {view === 'calendar' ? <Grid d={d} pick={pick} onPick={(x) => { setSaid(null); setPicked(x); }} bid={b.id} onMoved={onMoved} /> : <Days key={d.month} d={d} bid={b.id} onMoved={onMoved} />}
      </>}
    </section>);
}
