import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ErrorNote, useAction } from './SeoUi';
import { Head, card, link } from './GmbLive';
import Switch from './GmbSwitch';
import { api } from './seoApi';

const SAID = { scheduled: 'Post goes out', pending: 'Post waits for you,', applied: 'Post sent', failed: 'Post not sent,' };
const LEVEL = { peak: ['Peak', 'bg-rose-50 text-rose-800'], high: ['High', 'bg-amber-50 text-amber-900'], moderate: ['Moderate', 'bg-slate-100 text-slate-700'] };
const short = (s) => new Date(s.length > 10 ? s : `${s}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What an offer for this festival starts with. */
const offerFor = (f) => {
  const today = new Date().toLocaleDateString('en-CA');
  return { name: f.name, starts_on: f.promote > today ? f.promote : today, ends_on: f.end };
};

function Festival({ f, on, onOffer }) {
  const [word, tone] = LEVEL[f.level];
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <p className="text-13.5 font-semibold text-slate-900">{f.name}</p>
        <span className="text-12.5 tabular-nums text-slate-600">{short(f.start)}{f.end !== f.start && ` to ${short(f.end)}`}</span>
        <span className={`rounded px-1.5 py-0.5 text-11.5 font-semibold ${tone}`}>{word} demand</span>
        {on && !f.past && <button type="button" onClick={() => onOffer(offerFor(f))} className={`ml-auto cursor-pointer ${link}`} aria-label={`Add an offer for ${f.name}`}>Add an offer</button>}
      </div>
      {on && <p className="text-12.5 font-semibold text-indigo-800">{f.posts.length ? f.posts.map(p => `${SAID[p.status]} ${p.at ? short(p.at) : ''}`.trim()).join(', ') : f.past ? 'Over' : 'Its post is written at a daily round, on a free posting day'}</p>}
      <p className="break-words text-12.5 text-slate-600">Often asked for: {f.wear.charAt(0).toLowerCase() + f.wear.slice(1)}.{f.plan && ` ${f.plan}.`}{f.note && ` ${f.note}`}</p>
    </li>);
}

/** The year's festivals and wedding season. Each month is switched on by itself; a month that is off is only stored. */
export default function GmbSeason({ b, open: wanted, onOffer }) {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const [busy, error, run, setError] = useAction();
  const asked = useRef(false);
  const url = `/businesses/${b.id}/autopilot/season`;
  const take = (r) => { setRows(r.applies ? r.months : []); return r; };
  useEffect(() => {
    let live = true;
    api(url).then(r => {
      if (!live) return;
      take(r);
      setOpen((r.months.find(m => m.on) || {}).month || null);
      const f = wanted && !asked.current && r.months.flatMap(m => m.festivals).find(x => x.key === wanted);
      if (f) { asked.current = true; onOffer(offerFor(f)); } // where a notification leads
    }).catch(e => live && setError(e.message));
    return () => { live = false; };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!error && !rows?.length) return null; // not a clothes rental business, or not read yet
  const shown = (rows || []).filter((m, i) => all || i < 2 || m.on);
  const flip = (m, on) => run(m.month, async () => { take(await api(url, { method: 'PUT', body: { month: m.month, on } })); setOpen(on ? m.month : open); });
  return (
    <section aria-label="Festivals and weddings" className={card}>
      <Head title="Festivals and weddings 2027" note="A month that is on gets posts for its festivals, and one a week for the wedding season." />
      <ul className="divide-y divide-slate-100 border-t border-slate-100">{shown.map(m => (
        <li key={m.month}>
          <div className="flex items-center gap-3 px-4 py-2.5">
            <button type="button" aria-expanded={open === m.month} onClick={() => setOpen(open === m.month ? null : m.month)} className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer">
              <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open === m.month ? '' : '-rotate-90'}`} />
              <span className="min-w-0"><span className="block text-14 font-semibold text-slate-900">{m.label}</span><span className="block text-12.5 text-slate-600">{[m.festivals.length ? plural(m.festivals.length, 'festival') : '', m.weddings ? plural(m.weddings, 'wedding date') : ''].filter(Boolean).join(', ') || 'Nothing in the calendar'}{m.on ? '' : '. Stored, not used yet'}</span></span></button>
            <Switch on={m.on} label={`Festival posts in ${m.label}`} busy={busy === m.month} onChange={v => flip(m, v)} />
          </div>
          {open === m.month && m.festivals.length > 0 && <ul className="divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/60">{m.festivals.map(f => <Festival key={f.key} f={f} on={m.on} onOffer={onOffer} />)}</ul>}
        </li>))}</ul>
      {rows?.length > 2 && (all || shown.length < rows.length) && <div className="border-t border-slate-100 px-4 py-2.5"><button type="button" aria-expanded={all} onClick={() => setAll(v => !v)} className={`cursor-pointer ${link}`}>{all ? 'Show fewer months' : `Show all ${rows.length} months`}</button></div>}
      {error && <div className="px-4 pb-3"><ErrorNote>{error}</ErrorNote></div>}
    </section>);
}
