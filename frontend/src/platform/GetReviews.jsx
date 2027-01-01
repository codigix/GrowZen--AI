import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, Search, SlidersHorizontal, UserPlus } from 'lucide-react';
import { Button, ErrorNote, Field, LoadMore, PageTools, Segmented, SkPage, areaCls, inputCls, useAction, useDoubleConfirm, useToast } from './SeoUi';
import { Bar, card, clock, Head } from './GmbLive';
import { ShareMini, WhatsAppIcon } from './ShareKit';
import { api, fmt, useApi, usePaged } from './seoApi';

/**
 * Getting Google reviews: whom to ask today, the customer list, the message, and what came of it.
 * Server: /businesses/{id}/review-requests (services/review_requests.py). WhatsApp opens with the message ready and a person presses send there; customers with only an email are emailed by the server.
 */

const when = (iso) => { const d = new Date(iso.length === 10 ? `${iso}T12:00` : iso); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }); };
const today = (ahead = 0) => new Date(Date.now() + ahead * 864e5).toLocaleDateString('en-CA');
const onDay = (d) => (d === today(1) ? 'tomorrow' : `on ${when(d)}`);
const many = (n, one, more = `${one}s`) => `${fmt(n)} ${n === 1 ? one : more}`;
const chip = 'inline-block shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-12 font-semibold';
const CAMPAIGN = { order: ['After an order', 'bg-indigo-50 text-indigo-700'], past: ['Past customer', 'bg-slate-100 text-slate-700'] };
const waBtn = 'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-800 px-3.5 text-13 font-semibold text-white hover:bg-emerald-900 active:scale-[0.98] cursor-pointer';

/** Where a customer stands, in a few words. */
const state = (r) => {
  const mail = r.channel === 'email' ? ' by email' : '';
  if (r.status === 'waiting') return r.turn && r.turn > today() ? [`Comes up ${onDay(r.turn)}`, 'bg-slate-100 text-slate-700'] : ['Waiting', 'bg-slate-100 text-slate-700'];
  if (r.status === 'asked') return [`Asked${mail} ${when(r.asked_at)}`, 'bg-indigo-50 text-indigo-700'];
  if (r.status === 'reminded') return [`Reminded${mail} ${when(r.reminded_at)}`, 'bg-indigo-50 text-indigo-700'];
  if (r.status === 'reviewed') return ['Wrote a review', 'bg-emerald-50 text-emerald-800'];
  return r.status === 'stopped' ? ['Not asked again', 'bg-slate-100 text-slate-700'] : [r.error || 'Could not be reached', 'bg-rose-50 text-rose-700'];
};

/* ------------------------------------------------------------------------------------------------ the goal */
function Goal({ d }) {
  const g = d.goal, r = d.results;
  const first = g.now < g.first, aim = first ? g.first : g.aim, done = g.now >= g.aim;
  const cell = 'bg-white px-4 py-3';
  const big = 'mt-0.5 text-22 font-bold tabular-nums text-slate-900';
  return (
    <section aria-label="The goal" className={card}>
      <dl className="grid grid-cols-3 gap-px bg-slate-100 lg:grid-cols-[1.8fr_1fr_1fr_1fr]">
        <div className={`${cell} col-span-3 lg:col-span-1`}><dt className="text-12.5 text-slate-600">Reviews on Google</dt>
          <dd className={big}>{fmt(g.now)}{!done && <span className="text-13 font-semibold text-slate-600"> of {fmt(aim)}</span>}</dd>
          <dd className="mt-1.5"><Bar value={(g.now / aim) * 100} tone={done ? 'bg-emerald-500' : 'bg-indigo-500'} /></dd>
          <dd className="mt-1.5 text-12.5 text-slate-600">{done ? 'The aim is reached. Now one new review a week keeps it there.' : first ? `First ${g.first}, then ${fmt(g.aim)}: with fewer than ${g.first}, many people choose another business.` : 'As many as the typical business ahead of you.'}</dd></div>
        <div className={cell}><dt className="text-12.5 text-slate-600">New in 30 days</dt><dd className={big}>{fmt(g.new)}</dd><dd className={`text-12.5 ${g.new >= g.steady ? 'font-semibold text-emerald-800' : 'text-slate-600'}`}>{g.new >= g.steady ? 'Steady' : `The aim is ${g.steady}`}</dd></div>
        <div className={cell}><dt className="text-12.5 text-slate-600">Asked so far</dt><dd className={big}>{fmt(r.asked)}</dd><dd className="text-12.5 text-slate-600">{fmt(d.counts.waiting)} waiting</dd></div>
        <div className={cell}><dt className="text-12.5 text-slate-600">Wrote a review</dt><dd className={big}>{fmt(r.wrote)}</dd><dd className="text-12.5 text-slate-600">{r.asked ? `${Math.round((r.wrote / r.asked) * 100)}% of those asked` : 'Of those asked'}</dd></div>
      </dl>
    </section>);
}

/* ------------------------------------------------------------------------------------------------ adding customers */
const EMPTY = () => ({ name: '', phone: '', email: '', note: '', served_on: today() });
const sent = ({ name, phone, email, note, served_on }) => ({ name, phone, email, note, served_on: served_on || null });

/** What the pasted lines hold, before anything is saved. */
function Read({ got }) {
  const good = got.rows.filter(r => !r.why), out = got.rows.filter(r => r.why);
  const notes = [got.undated > 0 && `${got.undated} ${got.undated === 1 ? 'has' : 'have'} no date, so they are asked as past customers.`, got.twice > 0 && `${many(got.twice, 'line')} named somebody twice: everyone is asked once.`, got.more > 0 && `Only the first 500 lines are read. Add the other ${fmt(got.more)} afterwards.`].filter(Boolean);
  return (
    <div className="min-w-0 rounded-lg bg-slate-50 p-3 text-13 ring-1 ring-slate-200" aria-live="polite">
      <p className="font-bold text-slate-900">{good.length ? `${many(good.length, 'customer')} found` : 'Nobody to add in these lines'}</p>
      {good.length > 0 && <ul className="mt-1.5 divide-y divide-slate-200">{good.slice(0, 5).map((r, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-x-3 py-1.5"><b className="min-w-0 flex-1 basis-32 break-words font-semibold text-slate-900">{r.name || 'No name'}</b><span className="break-all tabular-nums text-slate-700">{r.shown || r.email}</span><span className="basis-full break-words text-12.5 text-slate-600">{[r.note, r.served_on ? when(r.served_on) : 'no date'].filter(Boolean).join(', ')}</span></li>))}
        {good.length > 5 && <li className="py-1.5 text-12.5 text-slate-600">and {many(good.length - 5, 'more', 'more')}</li>}</ul>}
      {notes.map(n => <p key={n} className="mt-1.5 text-12.5 text-slate-700">{n}</p>)}
      {out.length > 0 && <details className="mt-1.5 text-12.5"><summary className="cursor-pointer font-semibold text-amber-900">{many(out.length, 'line is', 'lines are')} left out</summary>
        <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-slate-700">{out.map((r, i) => <li key={i} className="break-words"><b className="font-semibold">{r.name || r.shown || r.email || 'No name'}</b>: {r.why}</li>)}</ul></details>}
    </div>);
}

function Add({ b, base, onAdded, onClose }) {
  const [way, setWay] = useState('list');
  const [text, setText] = useState('');
  const [got, setGot] = useState(null);
  const [one, setOne] = useState(EMPTY);
  const [yes, setYes] = useState(false);
  const [said, setSaid] = useState('');
  const [busy, error, run, setError] = useAction();
  const turn = useRef(0);
  const name = useRef(null);
  useEffect(() => { // the list is read as soon as it is pasted
    const mine = ++turn.current;
    if (!text.trim()) { setGot(null); return undefined; }
    const t = setTimeout(async () => {
      try { const d = await api(`${base}/read`, { method: 'POST', body: { text: text.slice(0, 120000) }, repeat: true }); if (mine === turn.current) { setGot(d); setError(''); } } catch (e) { if (mine === turn.current) { setGot(null); setError(e.message); } }
    }, 400);
    return () => clearTimeout(t);
  }, [text, base, setError]);
  const people = way === 'one' ? [sent(one)] : (got?.rows || []).filter(r => !r.why).map(sent);
  const ready = way === 'one' ? Boolean(one.phone.trim() || one.email.trim()) : people.length > 0;
  const set = (k) => (e) => { const v = e.target.value; setOne(o => ({ ...o, [k]: v })); setSaid(''); };
  const add = (e) => {
    e.preventDefault();
    run('add', async () => {
      const out = await api(`${base}/customers`, { method: 'POST', body: { people, consent: yes } });
      if (way === 'one' && !out.added) throw new Error(`${out.skipped[0]?.why || 'This customer was not added'}.`);
      onAdded(out, way);
      if (way === 'one') { setSaid(`${one.name.trim() || 'The customer'} is on the list.`); setOne(EMPTY()); name.current?.focus(); } else { setText(''); setGot(null); }
    });
  };
  return (
    <section aria-label="Add customers" className={card}>
      <Head title="Add customers" note="Everyone you served, happy or not. Each one is asked once, with one reminder."><Segmented size="sm" label="How" value={way} onChange={(v) => { setWay(v); setSaid(''); setError(''); }} options={[{ id: 'list', label: 'Paste a list', icon: false }, { id: 'one', label: 'One customer', icon: false }]} /></Head>
      <form onSubmit={add} className="space-y-3 border-t border-slate-100 px-4 py-4">
        {way === 'list' ? (
          <div className="grid gap-3 lg:grid-cols-2">
            <Field label="Copy the rows from Excel or your billing software and paste them here" hint="The name and WhatsApp number are enough. With the order or return date, a new customer is asked right after it.">
              <textarea rows={got ? 9 : 5} className={`${areaCls} !text-13`} value={text} onChange={e => setText(e.target.value)} spellCheck={false} placeholder={'Name\tWhatsApp\tReturn date\tItem\nPriya Kulkarni\t98220 11223\t29/12/2026\tBridal lehenga'} />
            </Field>
            {got ? <Read got={got} /> : <div className="hidden self-center text-center text-13 text-slate-600 lg:block">You see here what was found before anything is saved.</div>}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Name"><input ref={name} className={inputCls} value={one.name} onChange={set('name')} autoComplete="off" /></Field>
            <Field label="WhatsApp number"><input type="tel" className={inputCls} value={one.phone} onChange={set('phone')} autoComplete="off" /></Field>
            <Field label="Email, if there is no WhatsApp"><input type="email" className={inputCls} value={one.email} onChange={set('email')} autoComplete="off" /></Field>
            <Field label="What they bought or rented"><input className={inputCls} value={one.note} onChange={set('note')} autoComplete="off" /></Field>
            <Field label="Order or return date"><input type="date" className={inputCls} value={one.served_on} onChange={set('served_on')} /></Field>
          </div>)}
        <label className="flex cursor-pointer items-start gap-2 text-13 text-slate-800"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600" checked={yes} onChange={e => setYes(e.target.checked)} /><span>{way === 'one' ? 'This customer' : 'These customers'} agreed to get a message from {b.name.replace(/\.+$/, '')}.</span></label>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" variant="primary" icon={UserPlus} busy={busy === 'add'} disabled={!ready || !yes}>{way === 'one' ? 'Add this customer' : people.length ? `Add ${many(people.length, 'customer')}` : 'Add customers'}</Button>
          {onClose && <Button size="sm" onClick={onClose}>Close</Button>}
          {said && <span role="status" className="flex items-center gap-1.5 text-13 font-semibold text-emerald-800"><CheckCircle2 size={15} aria-hidden="true" />{said}</span>}
        </div>
      </form>
    </section>);
}

/* ------------------------------------------------------------------------------------------------ the message */
const Bubble = ({ children }) => <p className="w-fit max-w-full whitespace-pre-line break-words rounded-xl rounded-tl-sm bg-[#e7f8e1] px-3 py-2 text-13 text-slate-900 ring-1 ring-emerald-200">{children}</p>;

function Message({ b, base, d, link, onSaved, onClose }) {
  const [f, setF] = useState({ days: d.days, text: d.text, again: d.again });
  const [busy, error, run] = useAction();
  const filled = (t) => t.replaceAll('{business}.', `${b.name.replace(/\.+$/, '')}.`).replaceAll('{business}', b.name).replaceAll('{name}', 'Priya').replaceAll('{link}', link || 'https://g.page/…/review');
  const save = () => run('save', async () => { onSaved(await api(`${base}/settings`, { method: 'PUT', body: f, repeat: true })); });
  return (
    <section aria-label="Message and timing" className={card}>
      <Head title="Message and timing" note="{name}, {business} and {link} are filled in for each customer." />
      <div className="space-y-4 border-t border-slate-100 px-4 py-4">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <Field label="Ask after the order or return"><select className={`${inputCls} !w-52`} value={f.days} onChange={e => setF({ ...f, days: Number(e.target.value) })}>{[...new Set([0, 1, 2, 3, 5, 7, 14, f.days])].sort((x, y) => x - y).map(n => <option key={n} value={n}>{n === 0 ? 'The same day' : n === 1 ? 'The next day' : `${n} days later`}</option>)}</select></Field>
          <div><p className="mb-1.5 text-12 font-semibold text-slate-700">Start from a ready message</p><div className="flex flex-wrap gap-1.5">{d.ready_texts.map(t => <Button key={t.language} size="sm" aria-pressed={f.text === t.text && f.again === t.again} className={f.text === t.text && f.again === t.again ? '!border-indigo-500 !text-indigo-700' : ''} onClick={() => setF({ ...f, text: t.text, again: t.again })}>{t.language}</Button>)}</div></div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">{[['text', 'First message'], ['again', 'The one reminder, 3 days later']].map(([k, label]) => (
          <div key={k} className="min-w-0 space-y-2"><Field label={label}><textarea rows={4} maxLength={600} className={areaCls} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></Field><p className="text-12.5 text-slate-600">A customer sees:</p><Bubble>{filled(f[k])}</Bubble></div>))}</div>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex gap-2"><Button size="sm" variant="primary" busy={busy === 'save'} disabled={!f.text.trim() || !f.again.trim()} onClick={save}>Save</Button><Button size="sm" onClick={onClose}>Close</Button></div>
      </div>
    </section>);
}

/* ------------------------------------------------------------------------------------------------ one customer */
/** Correcting what is known about somebody. */
function Edit({ r, base, onSaved, onClose }) {
  const [f, setF] = useState({ name: r.name || '', phone: r.phone || '', email: r.email || '', note: r.note || '', served_on: r.served_on || '' });
  const [busy, error, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = (e) => { e.preventDefault(); run('save', async () => onSaved(await api(`${base}/customers/${r.id}`, { method: 'PATCH', body: sent(f), repeat: true }))); };
  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input className={inputCls} value={f.name} onChange={set('name')} /></Field>
        <Field label="WhatsApp number"><input type="tel" className={inputCls} value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><input type="email" className={inputCls} value={f.email} onChange={set('email')} /></Field>
        <Field label="Order or return date"><input type="date" className={inputCls} value={f.served_on} onChange={set('served_on')} /></Field>
        <div className="sm:col-span-2"><Field label="What they bought or rented"><input className={inputCls} value={f.note} onChange={set('note')} /></Field></div>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2"><Button type="submit" size="sm" variant="primary" busy={busy === 'save'}>Save</Button><Button size="sm" onClick={onClose}>Cancel</Button></div>
    </form>);
}

const wrote = (r) => ['waiting', 'asked', 'reminded', 'failed'].includes(r.status);

/** What can be said or done about one customer. The same on the list of the day and in the whole list. */
function Actions({ r, base, busy, act, onSaved, onRemove }) {
  const [edit, setEdit] = useState(false);
  if (edit) return <Edit r={r} base={base} onSaved={(out) => { onSaved(out); setEdit(false); }} onClose={() => setEdit(false)} />;
  const b = (what, label, said) => <Button key={what} size="sm" busy={busy === `${r.id}${what}`} disabled={Boolean(busy)} onClick={() => act(r, what, said)}>{label}</Button>;
  const phone = r.phone && r.channel === 'whatsapp';
  return (
    <div className="flex flex-wrap items-center gap-2">
      {r.wa && b(r.kind === 'ask' ? 'asked' : 'reminded', 'I have sent it already')}
      {wrote(r) && b('wrote', 'They wrote a review')}
      {r.status === 'reviewed' && b('not_wrote', r.by_name ? 'That review was somebody else’s' : 'They did not write one', 'Put back.')}
      {phone && ['asked', 'reminded'].includes(r.status) && b('undo', 'It was not sent', 'Put back.')}
      {phone && ['waiting', 'asked'].includes(r.status) && b('unreachable', 'Not on WhatsApp', r.email ? 'They are emailed instead.' : null)}
      {r.status !== 'stopped' && b('stop', 'Do not ask again')}
      {r.status === 'stopped' && (r.stopped_by === 'customer' ? <p className="text-13 text-slate-700">They pressed the stop link in an email, so they are not asked again.</p> : b('not_stop', 'Allow asking again'))}
      <Button size="sm" onClick={() => setEdit(true)}>Change</Button>
      {onRemove && r.status !== 'stopped' && <Button size="sm" className="!text-rose-700" onClick={() => onRemove(r)}>Remove</Button>}
    </div>);
}

/** What they bought and when, then how they are reached. */
function About({ r, date }) {
  const what = r.note ? [r.note, date].filter(Boolean).join(', ') : date && (r.kind === 'remind' ? `Asked ${when(r.asked_at)}` : `Order or return ${date}`), reach = r.name && (r.phone || r.email);
  return <span className="mt-0.5 flex flex-wrap gap-x-3 text-12.5 text-slate-600">{what && <span className="min-w-0 break-words">{what}</span>}{reach && <span className={r.phone ? 'whitespace-nowrap tabular-nums' : 'min-w-0 break-all'}>{reach}</span>}</span>;
}

/** Opens WhatsApp with the message ready, and notes that it was sent. A real link, so the phone opens the app itself. */
const Send = ({ r, act, label, going }) => <a href={r.wa} target="_blank" rel="noreferrer" aria-label={`${label} ${r.name || r.phone} on WhatsApp`} aria-disabled={going.includes(r.id)} onClick={(e) => (going.includes(r.id) ? e.preventDefault() : act(r, r.kind === 'ask' ? 'asked' : 'reminded'))} className={`${waBtn} aria-disabled:opacity-50`}><WhatsAppIcon size={16} />{label}</a>;

/* ------------------------------------------------------------------------------------------------ the list of the day */
function Today({ d, busy, going, act, base, onSaved, onSwitch, problem }) {
  const [open, setOpen] = useState(null);
  const rows = d.today;
  const people = d.counts.all > 0;
  const runs = d.on && !d.problem;
  const later = runs && d.next && d.later > 0 ? `${many(d.later, 'more waits', 'more wait')}. The next come up ${onDay(d.next)}.` : null;
  const mail = runs && d.email.waiting > 0 ? `${many(d.email.waiting, 'customer has', 'customers have')} only an email and ${d.email.waiting === 1 ? 'is' : 'are'} emailed by the server, ${d.pace} a day.${d.email.problem ? ` ${d.email.problem}` : ''}` : null;
  return (
    <section aria-label="Ask today" className={card}>
      <Head title="Ask today" note={rows.length ? 'WhatsApp opens with the message ready, you press send there.' : null}>{rows.length > 0 && <span className={`${chip} bg-amber-50 !text-13 text-amber-900`}>{many(rows.length, 'customer')}</span>}</Head>
      {problem && <div className="px-4 pb-3"><ErrorNote>{problem}</ErrorNote></div>}
      {d.problem ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-amber-900">{d.problem}</p>
        : !d.on ? <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3 text-13 text-slate-700"><span className="min-w-0 flex-1 basis-56">Review requests are switched off: nobody is asked or emailed.</span><Button size="sm" variant="primary" busy={busy === 'on'} onClick={onSwitch}>Switch on</Button></div>
          : !rows.length ? <p className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 text-13 text-slate-700"><CheckCircle2 size={15} className="shrink-0 text-emerald-600" aria-hidden="true" />{!people ? 'Nobody to ask yet. Add your customers and the first ones appear here.' : d.done.length ? `Done for today: ${many(d.done.length, 'customer')} asked.` : 'Nobody to ask today.'}</p>
            : <ul className="divide-y divide-slate-100 border-t border-slate-100">{rows.map(r => (
              <li key={r.id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(o => (o === r.id ? null : r.id))} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left">
                    <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-100 text-14 font-bold text-slate-700 sm:grid" aria-hidden="true">{(r.name || '?').charAt(0).toUpperCase()}</span>
                    <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="min-w-0 break-words text-14 font-bold text-slate-900">{r.name || r.phone}</b><span className={`${chip} ${r.kind === 'remind' ? 'bg-amber-50 text-amber-900' : CAMPAIGN[r.campaign][1]}`}>{r.kind === 'remind' ? 'Reminder' : CAMPAIGN[r.campaign][0]}</span></span>
                      <About r={r} date={r.kind === 'remind' ? `asked ${when(r.asked_at)}` : r.served_on && when(r.served_on)} /></span>
                    <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open === r.id ? 'rotate-180' : ''}`} />
                  </button>
                  <Send r={r} act={act} going={going} label={r.kind === 'remind' ? 'Remind' : 'Ask'} />
                </div>
                {open === r.id && <div className="mt-3 space-y-3"><Bubble>{r.text}</Bubble><Actions r={r} base={base} busy={busy} act={act} onSaved={onSaved} /></div>}
              </li>))}</ul>}
      {(later || mail) && <div className="space-y-1 border-t border-slate-100 px-4 py-2.5 text-12.5 text-slate-600">{later && <p>{later}</p>}{mail && <p>{mail}</p>}</div>}
      {rows.length > 0 && <p className="border-t border-slate-100 px-4 py-2.5 text-12.5 text-slate-600">Easiest on the phone that has the business’s WhatsApp: open this page there and each message takes two taps. At most {d.pace} new ones a day, because many reviews at once look bought to Google.</p>}
      {d.done.length > 0 && <div className="border-t border-slate-100 px-4 py-2.5"><h3 className="text-12.5 font-semibold text-slate-700">Asked today</h3>
        <ul>{d.done.map(r => <li key={r.id} className="flex items-center gap-3 py-1 text-13"><CheckCircle2 size={14} className="shrink-0 text-emerald-600" aria-hidden="true" /><span className="min-w-0 flex-1 break-words text-slate-800">{r.name || r.phone}<span className="text-slate-600">, {clock(r.reminded_at || r.asked_at)}</span></span>
          <button type="button" disabled={Boolean(busy)} onClick={() => act(r, 'undo', 'Put back.')} className="shrink-0 cursor-pointer text-12.5 font-semibold text-indigo-700 hover:underline disabled:opacity-50" aria-label={`${r.name || r.phone}: not sent, put back`}>Not sent? Put back</button></li>)}</ul></div>}
    </section>);
}

/* ------------------------------------------------------------------------------------------------ everyone */
const SHOW = [['all', 'All'], ['waiting', 'Waiting'], ['asked', 'Asked'], ['reviewed', 'Wrote'], ['out', 'Not asked']];

function Customers({ d, list, show, setShow, q, setQ, busy, going, act, base, onSaved, onRemove }) {
  const [open, setOpen] = useState(null);
  const rows = list.data;
  return (
    <section aria-label="Customers" className={card}>
      <Head title="Customers"><label className="relative w-full sm:w-56"><Search size={14} aria-hidden="true" className="absolute left-2.5 top-2.5 text-slate-500" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, number or item" aria-label="Search the customers" className={`${inputCls} !pl-8`} /></label></Head>
      <div className="px-4 pb-3"><Segmented size="sm" label="Show" value={show} onChange={(v) => { setShow(v); setOpen(null); }} options={SHOW.map(([id, label]) => ({ id, label, icon: false, count: d.counts[id] }))} /></div>
      {list.error && <div className="px-4 pb-3"><ErrorNote>{list.error.message}</ErrorNote></div>}
      {rows && !rows.length && <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">{q.trim() ? 'Nobody fits this search.' : 'Nobody here.'}</p>}
      {rows?.length > 0 && <ul className="divide-y divide-slate-100 border-t border-slate-100">{rows.map(r => {
        const [word, tone] = state(r);
        const facts = [['Email', r.phone && r.email], ['Asked', r.asked_at && `${when(r.asked_at)}${r.asked_by && r.asked_by !== 'email' ? ` by ${r.asked_by}` : ''}`], ['Reminded', r.reminded_at && when(r.reminded_at)], ['Wrote', r.reviewed_at && `${when(r.reviewed_at)}${r.by_name ? ', found by the name on the review' : ''}`]].filter(x => x[1]);
        return (
          <li key={r.id}>
            <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(o => (o === r.id ? null : r.id))} className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50">
              <span className="min-w-0 flex-1"><span className="block break-words text-13.5 font-semibold text-slate-900">{r.name || r.phone || r.email}</span><About r={r} date={r.served_on && when(r.served_on)} /></span>
              <span className={`${chip} ${tone}`}>{word}</span><ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open === r.id ? 'rotate-180' : ''}`} />
            </button>
            {open === r.id && <div className="space-y-3 px-4 pb-4">{facts.length > 0 && <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-13">{facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-12.5 text-slate-600">{k}</dt><dd className="break-words font-semibold text-slate-900">{v}</dd></div>)}</dl>}
              {r.wa && <Send r={r} act={act} going={going} label="Ask now" />}
              <Actions r={r} base={base} busy={busy} act={act} onSaved={onSaved} onRemove={onRemove} /></div>}
          </li>);
      })}</ul>}
      {list.hasMore && <div className="border-t border-slate-100 pb-3"><LoadMore list={list} /></div>}
    </section>);
}

/* ------------------------------------------------------------------------------------------------ what came of it */
const ASKED = '#6658dd', NEW = '#0f9f84';

/** Asked and new reviews, week by week. */
function Weeks({ weeks }) {
  const top = Math.max(4, ...weeks.flatMap(w => [w.asked, w.reviews]));
  const high = Math.ceil(top / 4) * 4;
  const ticks = [high, high / 2, 0];
  const col = (n, color) => <span className="w-2.5 rounded-t sm:w-3" style={{ height: n ? `${Math.max(3, (n / high) * 100)}%` : 0, background: color }} />;
  return (
    <figure className="px-4 pb-4">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-12.5 text-slate-700"><b className="font-semibold text-slate-900">Week by week</b><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: ASKED }} aria-hidden="true" />Asked</span><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: NEW }} aria-hidden="true" />New reviews</span></figcaption>
      <div className="mt-3 flex gap-2" aria-hidden="true">
        <div className="flex h-28 flex-col justify-between text-right text-12 leading-none tabular-nums text-slate-600">{ticks.map(t => <span key={t} className="-my-1.5">{t}</span>)}</div>
        <div className="relative h-28 min-w-0 flex-1">
          {ticks.map((t, i) => <span key={t} className={`absolute inset-x-0 h-px ${t ? 'bg-slate-100' : 'bg-slate-300'}`} style={{ top: `${i * 50}%` }} />)}
          <div className="relative flex h-full">{weeks.map((w, i) => (
            <div key={w.start} className="group relative flex h-full flex-1 items-end justify-center gap-0.5 rounded hover:bg-slate-50">{col(w.asked, ASKED)}{col(w.reviews, NEW)}
              <span className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-12.5 text-slate-800 shadow-lg ring-1 ring-slate-200 group-hover:block ${i < 3 ? 'left-0' : 'right-0'}`}><b className="block font-semibold text-slate-900">Week of {when(w.start)}</b>{w.asked} asked, {many(w.reviews, 'new review')}</span>
            </div>))}</div>
        </div>
      </div>
      <div className="mt-1.5 flex justify-between pl-6 text-12 text-slate-600" aria-hidden="true"><span>{when(weeks[0].start)}</span><span>This week</span></div>
      <table className="sr-only"><caption>Asked and new reviews, week by week</caption><thead><tr><th>Week of</th><th>Asked</th><th>New reviews</th></tr></thead><tbody>{weeks.map(w => <tr key={w.start}><td>{when(w.start)}</td><td>{w.asked}</td><td>{w.reviews}</td></tr>)}</tbody></table>
    </figure>);
}

const SURE = 10; // asked in each campaign before they are compared
/** Whether two shares differ by more than chance would explain (nine times out of ten). */
const differ = (a, z) => { const p = (a.wrote + z.wrote) / (a.asked + z.asked); return p > 0 && p < 1 && Math.abs(a.share - z.share) / Math.sqrt(p * (1 - p) * (1 / a.asked + 1 / z.asked)) >= 1.65; };

function Results({ r }) {
  const rows = r.campaigns.map(c => ({ ...c, share: c.asked ? c.wrote / c.asked : 0, name: c.key === 'order' ? 'After an order' : 'Past customers' }));
  const [x, y] = [...rows].sort((p, o) => o.share - p.share);
  const best = !rows.every(c => c.asked >= SURE) ? `Which works better shows once ${SURE} customers were asked in each.` : differ(x, y) ? `“${x.name}” works better.` : 'No clear difference between the two yet.';
  return (
    <section aria-label="Results" className={card}>
      <Head title="Results" note={r.asked ? best : null} />
      {!r.asked ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">The figures start with the first customer you ask.</p> : <>
        <ul className="space-y-3 border-t border-slate-100 px-4 py-3">{rows.map(c => <li key={c.key}><p className="mb-1 flex flex-wrap justify-between gap-x-3 text-13"><b className="font-semibold text-slate-900">{c.name}</b><span className="tabular-nums text-slate-700">{c.asked ? `${fmt(c.wrote)} of ${fmt(c.asked)} wrote (${Math.round(c.share * 100)}%)` : 'Nobody asked yet'}</span></p>{c.asked > 0 && <Bar value={c.share * 100} />}</li>)}</ul>
        <Weeks weeks={r.weeks} />
        <p className="border-t border-slate-100 px-4 py-2.5 text-12.5 text-slate-600">{r.others > 0 && `${many(r.others, 'other review')} came in since then. `}A customer is matched by the name on the review. If they used another name, open them in the list and press “They wrote a review”.</p>
      </>}
    </section>);
}

/* ------------------------------------------------------------------------------------------------ the rules */
const RULES = ['Ask everyone, not only the happy ones', 'No discount, gift or money for a review', 'Do not ask for 5 stars or for certain words', 'Do not press anyone to write it in your shop', 'No number of reviews for staff to bring'];
const Rules = () => (
  <section aria-label="Google's rules" className={card}>
    <Head title="Google’s rules"><a href="https://support.google.com/contributionpolicy/answer/7400114" target="_blank" rel="noreferrer" className="text-13 font-semibold text-indigo-700 hover:underline">Read them</a></Head>
    <ul className="space-y-1.5 border-t border-slate-100 px-4 py-3 text-13 text-slate-800">{RULES.map(t => <li key={t} className="flex gap-2"><CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />{t}</li>)}</ul>
    <p className="border-t border-slate-100 px-4 py-2.5 text-12.5 text-slate-600">Google takes reviews away that break them, and can stop new ones for a while.</p>
  </section>);

/* ------------------------------------------------------------------------------------------------ the page */
/** `onCount` tells the page around it how many customers are to be asked today. */
export default function GetReviews({ b, onCount }) {
  const base = `/businesses/${b.id}/review-requests`;
  const v = useApi(base);
  const link = useApi(`/businesses/${b.id}/review-link`);
  const [show, setShow] = useState('all');
  const [q, setQ] = useState('');
  const [find, setFind] = useState('');
  const list = usePaged(`${base}/customers?show=${show}&q=${encodeURIComponent(find)}`, 10);
  const [panel, setPanel] = useState(null); // add | message
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [ask, confirmNode] = useDoubleConfirm();
  const [going, setGoing] = useState([]); // customers whose change is on its way to the server
  const way = useRef({ ids: [], crossed: false });
  const fresh = useRef(null);
  fresh.current = () => { v.reload(true); list.reload(true); };
  useEffect(() => { // back from WhatsApp, or left open: somebody else may have asked in the meantime
    const seen = () => { if (document.visibilityState === 'visible' && !way.current.ids.length) fresh.current(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  useEffect(() => { const t = setTimeout(() => setFind(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const d = v.data;
  const n = d ? d.today.length : null;
  useEffect(() => { if (n !== null) onCount?.(n); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return v.error ? <ErrorNote>{v.error.message}</ErrorNote> : <SkPage header={false} />;

  const took = (out) => { v.setData(out.view); if (out.row) list.setData(rows => rows?.map(x => (x.id === out.row.id ? out.row : x))); };
  const act = (r, what, said) => {
    const w = way.current, set = (ids) => { w.ids = ids; setGoing(ids); };
    if (w.ids.includes(r.id)) return; // pressed twice
    if (w.ids.length) w.crossed = true; // two at once: the answers may come in the wrong order
    set([...w.ids, r.id]);
    run(`${r.id}${what}`, async () => {
      try { took(await api(`${base}/customers/${r.id}/${what}`, { method: 'POST', keepalive: true })); if (said) toast(said); } catch (e) { w.crossed = true; throw e; } finally { // after an error somebody else may have done it already: show how it stands
        set(w.ids.filter(x => x !== r.id));
        if (!w.ids.length && w.crossed) { w.crossed = false; fresh.current(); }
      }
    });
  };
  const added = (out, way) => {
    took(out); list.reload(true);
    if (way === 'list') { setPanel(null); toast([`${many(out.added, 'customer')} added`, out.wrote > 0 && `${out.wrote} had written a review already`, out.skipped.length > 0 && `${out.skipped.length} left out`].filter(Boolean).join(', ')); }
  };
  const remove = (r) => ask({ what: r.name || r.phone || r.email, effect: 'The customer and what was noted about them leave the list. Their review on Google stays.', onConfirm: () => run(`${r.id}remove`, async () => { took(await api(`${base}/customers/${r.id}`, { method: 'DELETE' })); list.reload(true); }) });
  const adding = panel === 'add' || (panel === null && d.counts.all === 0);
  return (
    <div className="min-w-0 space-y-4">
      <PageTools>
        <Button size="sm" icon={SlidersHorizontal} aria-expanded={panel === 'message'} onClick={() => setPanel(p => (p === 'message' ? null : 'message'))}>Message and timing</Button>
        <Button size="sm" variant="primary" icon={UserPlus} aria-expanded={adding} onClick={() => setPanel(adding ? 'none' : 'add')}>Add customers</Button>
      </PageTools>
      <Goal d={d} />
      {adding && <Add b={b} base={base} onAdded={added} onClose={d.counts.all ? () => setPanel(null) : null} />}
      {panel === 'message' && <Message b={b} base={base} d={d} link={link.data?.share_url} onSaved={(out) => { v.setData(out); list.reload(true); setPanel(null); toast('Saved.'); }} onClose={() => setPanel(null)} />}
      <div className="grid items-start gap-4 lg:grid-cols-5">
        <div className="min-w-0 space-y-4 lg:col-span-3">
          <Today d={d} busy={busy} going={going} act={act} base={base} onSaved={took} problem={error} onSwitch={() => run('on', async () => v.setData(await api(`${base}/settings`, { method: 'PUT', body: { on: true }, repeat: true })))} />
          {d.counts.all > 0 && <Customers d={d} list={list} show={show} setShow={setShow} q={q} setQ={setQ} busy={busy} going={going} act={act} base={base} onSaved={took} onRemove={remove} />}
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Results r={d.results} />
          {link.data && <section aria-label="Your review link" className={`${card} p-4`}><ShareMini b={b} url={link.data.share_url} logo={link.data.icon} kind="review" title="Your review link and QR code" subtitle="Print the card for the counter, the bill or the parcel." message={`Thank you for choosing ${b.name}. Would you share your experience in a short Google review? ${link.data.share_url}`} subject={`How was your experience with ${b.name}?`} /></section>}
          <Rules />
        </div>
      </div>
      {confirmNode}{toastNode}
    </div>);
}
