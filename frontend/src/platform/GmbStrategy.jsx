import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, CheckCircle2, ChevronDown, Circle, Copy, MapPin, Plus, RefreshCw, Target } from 'lucide-react';
import { Button, ErrorNote, PageTools, SkPage, inputCls } from './SeoUi';
import { Bar, card, day, Head, link, useLive } from './GmbLive';
import PlacePicker from './PlacePicker';
import { api, fmt, useApi } from './seoApi';

/**
 * The strategy to be found on Google in the areas the business wants customers from: where it stands in each area, how each one is won, and what moves the position.
 * Server: /businesses/{id}/gmb-engine/strategy (services/gmb_strategy.py). The posts, the profile text and the review reminders follow what is chosen here.
 */

const SPOT = { top: 'bg-emerald-100 text-emerald-800', close: 'bg-amber-100 text-amber-800', behind: 'bg-orange-100 text-orange-800', unseen: 'bg-slate-100 text-slate-700' };
const STATE = { won: ['Won', 'bg-emerald-50 text-emerald-700'], close: ['Close', 'bg-amber-50 text-amber-800'], behind: ['Behind', 'bg-orange-50 text-orange-800'], unseen: ['Not seen there', 'bg-slate-100 text-slate-700'] };
const tag = 'inline-block rounded px-1.5 py-0.5 text-12 font-semibold';

const shortName = (n) => n.split(/\s[-–|(]|[,|(]/)[0].trim() || n; // “DS Mills Pvt Ltd - Saree Shop In Wagholi, Pune” is listed with its searches in the name

/** One position, with where it was at least five days before. */
function Spot({ c }) {
  if (c.state === 'new') return <span className="text-13 text-slate-600">Not read yet</span>;
  const up = c.move > 0;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span title={`Read ${day(c.at)}`} className={`inline-flex h-8 min-w-[2.5rem] items-center justify-center rounded-lg px-2 text-14 font-bold tabular-nums ${SPOT[c.state]}`}>{c.rank ?? '20+'}</span>
      {c.move ? <span className={`inline-flex items-center gap-0.5 whitespace-nowrap text-12.5 font-semibold ${up ? 'text-emerald-700' : 'text-rose-700'}`}>{up ? <ArrowUp size={13} aria-label="Better" /> : <ArrowDown size={13} aria-label="Worse" />}was {c.before.rank ?? '20+'}</span> : null}
    </span>);
}

function Area({ a, now, cols }) {
  const rivals = a.state === 'won' ? [] : a.ahead.slice(0, 3);
  return (
    <li style={{ '--cols': cols }} className={`grid gap-x-4 gap-y-3 px-4 py-4 xl:items-start xl:[grid-template-columns:var(--cols)] ${now ? 'bg-indigo-50/60' : ''}`}>
      <div className="min-w-0">
        <h3 className="break-words text-15 font-bold text-slate-900">{a.name}</h3>
        <p className="text-12.5 text-slate-600">{a.home && a.ring !== 'far' ? 'Your own area' : a.km == null ? 'Distance not known' : `${a.km} km away`}</p>
        <p className="mt-1 flex flex-wrap gap-1.5">{STATE[a.state] && <span className={`${tag} ${STATE[a.state][1]}`}>{STATE[a.state][0]}</span>}{now && <span className={`${tag} bg-indigo-600 text-white`}>Working on this now</span>}</p>
      </div>
      <dl className="grid gap-2 xl:contents">{a.cells.map(c => (
        <div key={c.keyword} className="flex items-center justify-between gap-3 xl:block"><dt className="min-w-0 break-words text-13 text-slate-700 xl:sr-only">{c.keyword}</dt><dd className="shrink-0"><Spot c={c} /></dd></div>))}</dl>
      <div className="min-w-0 text-13">
        <p className="break-words text-slate-800">{a.state !== 'won' && a.way && <b className="font-semibold text-slate-900">{a.way}. </b>}{a.how}</p>
        {rivals.length > 0 && <p className="mt-1 break-words text-12.5 text-slate-600">Ahead of you: {rivals.map(r => `${shortName(r.name)}${r.reviews != null ? ` (${fmt(r.reviews)} review${r.reviews === 1 ? '' : 's'})` : ''}`).join(', ')}</p>}
        {a.blog && <Link to={`/ai-content-generation/blog?topic=${encodeURIComponent(a.blog)}`} className={`mt-1 inline-block ${link}`}>Write a blog: {a.blog}</Link>}
      </div>
    </li>);
}

/** Which areas and searches are looked at. What is not chosen stays saved, it is only not read. */
function Choose({ b, d, onAdded, onSaved, onClose }) {
  const first = useRef(d.saved.filter(a => a.chosen).map(a => a.id));
  const [ids, setIds] = useState(first.current);
  const [words, setWords] = useState(() => Array.from({ length: d.max_searches }, (_, i) => d.searches[i] || ''));
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const more = useApi(`/businesses/${b.id}/gmb-engine/strategy/ideas`);
  const said = words.map(w => w.trim()).filter(Boolean);
  const ideas = (more.data?.ideas || []).filter(w => !said.some(s => s.toLowerCase() === w));
  const full = ids.length >= d.max_areas;
  const count = (ids.length || Math.min(d.saved.length, d.max_areas)) * (said.length || d.max_searches);
  const changed = { ...(String([...ids].sort()) !== String([...first.current].sort()) && { area_ids: ids }), ...(said.join('|') !== d.searches.join('|') && { searches: said }) };
  const act = async (label, work) => { setBusy(label); setError(null); try { await work(); } catch (e) { setError(e.message); } setBusy(null); };
  const save = (label, body) => act(label, async () => onSaved(await api(`/businesses/${b.id}/gmb-engine/strategy`, { method: 'PUT', body })));
  const add = (name, pin) => name && act('add', async () => {
    const at = pin?.lat != null ? pin : (await api(`/businesses/${b.id}/keyword-workspace/area-pin?label=${encodeURIComponent(name)}&country=${encodeURIComponent(b.country || 'IN')}`)).pin;
    if (!at) throw new Error(`${name} was not found on the map.`);
    const a = await api(`/businesses/${b.id}/area-ranks/areas`, { method: 'POST', body: { name, lat: at.lat, lng: at.lng } });
    await onAdded();
    setIds(l => (l.length < d.max_areas ? [...l, a.id] : l));
  });
  return (
    <section aria-label="Choose areas and searches" className={card.replace('overflow-hidden', '')}>
      <Head title="Choose areas and searches" note="Posts, the profile text and the weekly check follow this choice." />
      <div className="grid gap-x-8 gap-y-5 border-t border-slate-100 px-4 py-4 lg:grid-cols-2">
        <fieldset className="min-w-0">
          <legend className="text-13.5 font-bold text-slate-900">Areas <span className="font-normal text-slate-600">({ids.length} of {d.max_areas})</span></legend>
          <ul className="mt-2 divide-y divide-slate-100">{d.saved.map(a => {
            const on = ids.includes(a.id);
            return <li key={a.id}><label className={`flex min-h-[40px] items-center gap-3 text-13.5 ${!on && full ? 'text-slate-500' : 'cursor-pointer text-slate-900'}`}><input type="checkbox" checked={on} disabled={!on && full} onChange={() => setIds(l => (on ? l.filter(x => x !== a.id) : [...l, a.id]))} className="h-4 w-4 accent-indigo-600" /><span className="min-w-0 flex-1 break-words">{a.name}</span><span className="text-12.5 text-slate-600">{a.km == null ? '' : `${a.km} km`}</span></label></li>;
          })}</ul>
          {!d.saved.length && <p className="mt-2 text-13 text-slate-600">No area yet. Add the places you want customers from.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-3"><PlacePicker b={b} width={260} placeholder="Add an area" canSave={false} places={[]} onChange={add} />{busy === 'add' && <span role="status" className="text-12.5 text-slate-600">Adding</span>}</div>
          <p className="mt-2 text-12.5 text-slate-600">An area you do not tick stays saved. Remove one on the <Link to="/rank-tracking/geo" className="font-semibold text-indigo-700 hover:underline">Map rank tracker</Link>.</p>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="text-13.5 font-bold text-slate-900">Searches <span className="font-normal text-slate-600">({said.length} of {d.max_searches})</span></legend>
          <p className="mt-1 text-12.5 text-slate-600">What a customer types, without the place: each area is searched from its own centre.</p>
          <div className="mt-2 space-y-2">{words.map((w, i) => <input key={i} value={w} maxLength={80} onChange={e => setWords(l => l.map((x, n) => (n === i ? e.target.value : x)))} placeholder={`Search ${i + 1}`} aria-label={`Search ${i + 1}`} className={inputCls} />)}</div>
          {ideas.length > 0 && <div className="mt-3"><p className="text-12.5 text-slate-600">{said.length < d.max_searches ? 'Ideas from your searches and services' : 'Clear a search to use one of these'}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">{ideas.map(w => <button key={w} type="button" disabled={said.length >= d.max_searches} onClick={() => setWords(l => { const i = l.findIndex(x => !x.trim()); return l.map((x, n) => (n === i ? w : x)); })} className="inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 text-left text-12.5 font-medium text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 cursor-pointer disabled:cursor-default disabled:text-slate-500 disabled:hover:bg-white"><Plus size={13} className="shrink-0" aria-hidden="true" />{w}</button>)}</div></div>}
        </fieldset>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 px-4 py-3">
        <p className="w-full text-12.5 text-slate-600 sm:w-auto sm:min-w-0 sm:flex-1">{count} paid Google Maps requests a week, one for each area and search.</p>
        <Button size="sm" disabled={Boolean(busy)} onClick={onClose}>Cancel</Button>
        <Button size="sm" busy={busy === 'auto'} disabled={Boolean(busy)} title="The nearest areas, and the searches that fit your services best" onClick={() => save('auto', { area_ids: [], searches: [] })}>Choose for me</Button>
        <Button size="sm" variant="primary" busy={busy === 'save'} disabled={Boolean(busy) || !Object.keys(changed).length} onClick={() => save('save', changed)}>Save</Button>
        <div className="w-full empty:hidden"><ErrorNote>{error}</ErrorNote></div>
      </div>
    </section>);
}

const PAGES = { connect: 'Sync history', profile: 'Profile', reviews: 'Reviews', website: 'Website audit', listings: 'Listings', posts: 'Posts', results: 'Reports' };
const MARK = { done: 'bg-emerald-600 text-white', now: 'bg-indigo-600 text-white', next: 'bg-slate-200 text-slate-700' };

function CopyText({ text }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { window.prompt('Copy the title', text); } };
  return <button type="button" onClick={copy} className={`inline-flex items-center gap-1 ${link} cursor-pointer`}>{done ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}{done ? 'Copied' : 'Copy the title'}</button>;
}

/** The way to do it: the page of this app where it is done, or the page title to paste into the website. */
const Do = ({ you, title }) => (you.to ? <Link to={you.to} aria-label={`${you.do}: ${you.text}`} className={link}>{you.do}</Link> : title && you.text.includes(title) ? <CopyText text={title} /> : null);

/** What moves the position: what runs by itself, what only a person can do, and what is right already. */
function Moves({ moves, title, busy, onConfirm }) {
  const [open, setOpen] = useState(null);
  const grid = 'grid gap-x-6 gap-y-2.5 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_minmax(0,1fr)_6rem]';
  return (
    <section aria-label="What moves your position" className={card}>
      <Head title="What moves your position, strongest first" note="Google looks at how well you fit the search, how near you are and how well known you are. Nobody can pay for a better place on Maps." />
      <div aria-hidden="true" className={`${grid} hidden border-t border-slate-100 bg-slate-50 px-4 py-2 text-12.5 font-semibold text-slate-600 lg:grid`}><span className="pl-9">What counts</span><span>By itself</span><span>You</span><span className="text-right">Right now</span></div>
      <ol className="divide-y divide-slate-100 border-t border-slate-100">{moves.map((m, i) => {
        const on = open === m.key;
        return (
          <li key={m.key}>
            <div className={`${grid} px-4 py-3.5`}>
              <div className="flex min-w-0 items-start gap-3"><span className={`mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-12 font-bold ${MARK[m.state]}`}>{m.state === 'done' ? <Check size={14} strokeWidth={3} aria-label="Done" /> : i + 1}</span><div className="min-w-0"><h3 className="text-13.5 font-bold text-slate-900">{m.title}</h3><p className="text-12.5 text-slate-600">{m.effect}</p></div></div>
              <p className="min-w-0 pl-9 text-13 text-slate-700 lg:pl-0"><b className="font-semibold text-slate-900 lg:hidden">By itself: </b>{m.does}.</p>
              <p className="min-w-0 break-words pl-9 text-13 text-slate-900 lg:pl-0"><b className="font-semibold lg:hidden">You: </b>{on && m.you ? <span className="text-slate-600">See the list below</span> : m.you ? <>{m.you.text}. <Do you={m.you} title={title} /></> : <span className="text-slate-600">{m.state === 'done' ? 'Nothing, all is right' : 'Nothing now, it comes with time'}</span>}</p>
              <button type="button" aria-expanded={on} aria-label={`${m.title}: ${m.done} of ${m.of} right`} onClick={() => setOpen(on ? null : m.key)} className="ml-9 inline-flex h-7 items-center gap-1 justify-self-start whitespace-nowrap rounded-lg px-2 text-13 font-semibold tabular-nums text-slate-800 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 cursor-pointer lg:ml-0 lg:justify-self-end">{m.done} of {m.of}<ChevronDown size={15} aria-hidden="true" className={`text-slate-500 transition-transform ${on ? 'rotate-180' : ''}`} /></button>
            </div>
            {on && <div className="px-4 pb-4 pl-[52px]">
              <ul className="space-y-2.5">{m.checks.map(c => (
                <li key={c.text} className="flex items-start gap-2 text-13">{c.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-label="Right" /> : <Circle size={16} className="mt-0.5 shrink-0 text-slate-400" aria-label="Not yet" />}
                  <div className="min-w-0"><p className="break-words text-slate-900">{c.text}{c.value != null && <span className="text-slate-600"> ({c.value})</span>}</p>
                    {c.you && <p className="flex flex-wrap items-baseline gap-x-3 break-words text-slate-600"><span className="min-w-0">{c.you.text}</span><Do you={c.you} title={title} />
                      {c.confirm && <button type="button" disabled={Boolean(busy)} onClick={() => onConfirm(c.confirm)} className={`${link} cursor-pointer`}>It is right as it is</button>}</p>}</div></li>))}</ul>
              <Link to={m.to} className={`mt-3 inline-block ${link}`}>Open {PAGES[m.key]}</Link>
            </div>}
          </li>);
      })}</ol>
    </section>);
}

/** What is done now, in one sentence. */
const doing = (d) => {
  const f = d.focus;
  if (!d.areas.length) return 'Add the areas you want customers from, and their positions are read every week.';
  if (!d.read) return 'Your areas have not been read yet. It happens at the next daily run, or press Check positions now.';
  if (!f) return 'Every area is won. A new review every week keeps you there.';
  return f.ring === 'far' ? `The areas within reach are won. ${f.name} is too far for Maps, so a blog or Google Ads is the way there.` : `Working on ${f.name}, the nearest area not won yet. Every second post is written for it.`;
};

export default function GmbStrategy({ b }) {
  const path = `/businesses/${b.id}/gmb-engine`;
  const st = useApi(`${path}/strategy`);
  const live = useLive(b.id);
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const [message, setMessage] = useState(null);
  const run = live.data?.run;
  const going = run?.state === 'running';
  const reading = going && run.now === 'areas';

  const mark = live.data && JSON.stringify([run?.id, run?.state, Object.keys(run?.results || {}).length]); // a step has ended: read the page again
  const before = useRef(null);
  useEffect(() => {
    if (!mark) return;
    if (before.current && before.current !== mark) st.reload(true);
    before.current = mark;
  }, [mark]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (label, work) => { setBusy(label); setProblem(null); setMessage(null); try { await work(); } catch (e) { setProblem(e.message); } setBusy(null); };
  const check = () => act('check', async () => { await api(`${path}/start`, { method: 'POST', body: { step: 'areas' } }); await live.reload(); });
  const confirm = (what) => act('confirm', async () => st.setData(await api(`${path}/strategy`, { method: 'PUT', body: { confirm: what } })));
  const d = st.data;
  if (!d) return st.error ? <ErrorNote>{st.error.message}</ErrorNote> : <SkPage header={false} />;

  const stopped = ['failed', 'waiting'].includes(d.last.status) && !going ? d.last.note : null;
  const cols = `12rem repeat(${Math.max(1, d.searches.length)}, 8.5rem) minmax(0, 1fr)`;
  const figures = d.read > 0 && [['In the first 3', `${d.first3} of ${d.cells}`], ['Areas won', `${d.won} of ${d.areas.length}`], ['Last read', day(d.at)], ...(d.last.next ? [['Next', day(d.last.next)]] : [])];
  return (
    <div className="min-w-0 space-y-4">
      <PageTools><Button size="sm" variant="primary" icon={RefreshCw} busy={busy === 'check' || reading} disabled={!d.linked || !d.ready || going || !d.areas.length} title={`Looks at Google Maps from every area: up to ${d.cells || d.max_areas * d.max_searches} paid requests`} onClick={check}>Check positions now</Button></PageTools>

      <section aria-label="Goal" className={card}>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 px-4 py-4">
          <div className="flex min-w-0 flex-1 basis-80 items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Target size={22} aria-hidden="true" /></span>
            <div className="min-w-0"><h2 className="text-18 font-bold text-slate-900">Goal: the first 3 on Google Maps in your areas</h2>
              <p aria-live="polite" className="break-words text-13 text-slate-600">{reading ? run.stage?.text || 'Reading your areas' : doing(d)}</p></div>
          </div>
          {reading && run.stage?.of ? <div className="w-full sm:w-64"><p className="mb-1.5 text-12.5 font-semibold tabular-nums text-slate-700">{run.stage.n} of {run.stage.of}</p><Bar value={(run.stage.n / run.stage.of) * 100} /></div>
            : figures && <dl className="grid w-full grid-cols-2 gap-x-7 gap-y-2 sm:flex sm:w-auto">{figures.map(([k, v]) => <div key={k}><dt className="text-12.5 text-slate-600">{k}</dt><dd className="text-16 font-bold tabular-nums text-slate-900">{v}</dd></div>)}</dl>}
        </div>
        {!d.linked ? <p className="border-t border-slate-100 px-4 py-2.5 text-13 text-amber-800">This profile is not connected to Google, so nothing is read yet. <Link to="/gmb-profile/onboarding" className={link}>Connect it</Link></p>
          : !d.ready ? <p className="border-t border-slate-100 px-4 py-2.5 text-13 text-amber-800">Google Maps results are not set up on the server, so positions cannot be read.</p>
            : !d.has_pin ? <p className="border-t border-slate-100 px-4 py-2.5 text-13 text-amber-800">The map pin of the business is missing, so distances are not known. <Link to="/gmb-profile/sync" className={link}>Read Google again</Link></p>
              : stopped && <p className="border-t border-slate-100 px-4 py-2.5 text-13 text-amber-800">{stopped}</p>}
      </section>
      {message && <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-13 font-semibold text-emerald-800 ring-1 ring-emerald-200"><CheckCircle2 size={15} aria-hidden="true" />{message}</p>}
      <ErrorNote>{problem}</ErrorNote>

      {edit ? <Choose b={b} d={d} onAdded={() => st.reload(true)} onClose={() => setEdit(false)} onSaved={(x) => { st.setData(x); setEdit(false); setMessage('Saved. What is new is read at the next daily run, or press Check positions now.'); }} /> : (
        <section aria-label="Your areas" className={card}>
          <Head title="Your areas" note="Your place on Google Maps as people in each area see it. Green is the first 3."><Button size="sm" icon={MapPin} onClick={() => { setMessage(null); setEdit(true); }}>Choose areas and searches</Button></Head>
          {!d.areas.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">No area is chosen yet.</p> : <>
            <div aria-hidden="true" style={{ '--cols': cols }} className="hidden gap-x-4 border-t border-slate-100 bg-slate-50 px-4 py-2 text-12.5 font-semibold text-slate-600 xl:grid xl:items-end xl:[grid-template-columns:var(--cols)]"><span>Area</span>{d.searches.map(w => <span key={w} className="break-words">{w}</span>)}<span>How to win it</span></div>
            <ul className="divide-y divide-slate-100 border-t border-slate-100">{d.areas.map(a => <Area key={a.id} a={a} cols={cols} now={d.read > 0 && d.focus?.id === a.id && a.ring !== 'far'} />)}</ul></>}
          {d.lost?.length > 0 && <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 px-4 py-2.5 text-13 text-slate-700">
            <span>{d.lost.join(', ')}: not found on the map.</span>
            <button type="button" onClick={() => { setMessage(null); setEdit(true); }} className={`cursor-pointer ${link}`}>Add by hand</button>
            <button type="button" disabled={busy === 'confirm'} onClick={() => confirm('areas')} className={`cursor-pointer ${link}`}>Leave out</button></p>}
        </section>)}

      <Moves moves={d.moves} title={d.website?.title_idea} busy={busy} onConfirm={confirm} />
    </div>);
}
