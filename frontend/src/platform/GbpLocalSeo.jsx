import React, { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CheckCircle2, ChevronDown, Info, Minus, Plus, RotateCw, Trash2 } from 'lucide-react';
import { Button, ErrorNote, Modal, PageTools, SkPage, inputCls, useAction, useDoubleConfirm, useToast } from './SeoUi';
import { api, useApi, fmt, fmtDate, fmtDateTime } from './seoApi';
import { CsvButton } from './PositionExtras';
import { downloadCsv } from './DataTable';

/**
 * Local SEO for the Google profile: every real keyword of the business with its Google Maps position and where on the profile its words are used,
 * one score with what it is made of, and the next steps. Google has no keyword box: a profile shows for a search through these places.
 */

const EDIT = '/gmb-profile/profile?sub=edit';
const PARTS = [['profile', 'Google profile'], ['reviews', 'Reviews'], ['citations', 'Listings'], ['website', 'Website'], ['rankings', 'Rankings']];
const LEVEL = { good: ['bg-emerald-500', 'Strong'], warning: ['bg-amber-500', 'Needs work'], critical: ['bg-rose-500', 'Weak'], none: ['bg-slate-300', 'Not measured'] };
const DOT = { critical: 'bg-rose-500', warning: 'bg-amber-500', info: 'bg-slate-400' };
const GROUPS = [
  ['tracked', 'Your keywords', 'Tracked: positions are kept, so you can see them change.'],
  ['google', 'People searched these', 'Reported by Google: your profile was shown for them.'],
  ['looked_up', 'Already looked up on Google Maps', 'From the Map Rank Tracker and Maps Competitors.'],
  ['idea', 'Ideas from your services', 'Made from your profile. Not measured by Google.']];
const PLACES = [['services', 'Services'], ['description', 'Description'], ['category', 'Category'], ['posts', 'Posts'], ['reviews', 'Reviews']];
const FIRST = 6;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const quote = (xs) => xs.map(x => `“${x}”`).join(', ');

/** The one thing to do next for a keyword: where it is offered first, then where it is talked about. */
const nextStep = (r) => (!r.services ? ['Add it as a service', EDIT] : !r.posts ? ['Write a post about it', `/google-posts?topic=${encodeURIComponent(r.keyword)}`]
  : !r.description ? ['Mention it in the description', EDIT] : !r.reviews ? ['Get more reviews', '/reviews?tab=requests'] : null);

function Maps({ m }) {
  if (!m) return <span className="text-12.5 text-slate-500">Not checked</span>;
  const cls = m.position == null ? 'bg-rose-100 text-rose-800' : m.position <= 3 ? 'bg-emerald-100 text-emerald-800' : m.position <= 10 ? 'bg-amber-100 text-amber-900' : 'bg-orange-100 text-orange-900';
  return <span title={`${m.position == null ? 'Not in the first 20' : `Number ${m.position}`} from your address, ${fmtDate(m.at)}`} className={`inline-flex h-7 min-w-[2.25rem] items-center justify-center rounded-md px-1.5 text-12.5 font-bold tabular-nums ${cls}`}>{m.position ?? '20+'}</span>;
}

const Used = ({ value, label }) => (value
  ? <span className="inline-flex items-center justify-center gap-1 font-semibold tabular-nums text-emerald-700" title={`Used: ${label}`}>{typeof value === 'number' ? value : <Check size={16} strokeWidth={2.5} aria-hidden="true" />}<span className="sr-only">Used in {label}</span></span>
  : <span className="inline-flex text-slate-400" title={`Not used: ${label}`}><Minus size={15} aria-hidden="true" /><span className="sr-only">Not used in {label}</span></span>);

/** Everything known about one keyword: each place on the profile, what is missing there, and where to change it. */
function Details({ r, web, onRemove }) {
  const typed = r.keyword.split(/\s+/);
  const asTyped = (xs) => quote(xs.map(x => typed.find(w => w.startsWith(x)) || x)); // compared by word stem, shown as the customer types it
  const lines = [
    ['Services', r.services ? `In “${r.services}”` : `No service has ${asTyped(r.service_words) || 'these words'} together. Add one if you offer it.`, r.services, ['Edit services', EDIT]],
    ['Description', r.description ? 'Has the words of this search' : `Missing ${asTyped(r.missing)}. Work it into a normal sentence, not a list of keywords.`, r.description, ['Edit description', EDIT]],
    ['Category', r.category ? 'Your categories match this search' : 'None of your categories matches. Change it only if another one describes you better.', r.category, ['Edit categories', EDIT]],
    ['Posts', r.posts ? `Used in ${plural(r.posts, 'post')}` : 'No post is about this yet', r.posts, ['Write a post', `/google-posts?topic=${encodeURIComponent(r.keyword)}`]],
    ['Reviews', r.reviews ? `Mentioned in ${plural(r.reviews, 'review')}` : 'No customer mentions it yet. It comes by itself with more reviews: Google does not allow asking for certain words.', r.reviews, ['Get more reviews', '/reviews?tab=requests']]
  ];
  return (
    <div className="px-4 pb-4 pt-1">
      <ul className="divide-y divide-slate-200 rounded-lg bg-white ring-1 ring-slate-200">
        {lines.map(([name, text, ok, [label, to]]) => (
          <li key={name} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 text-13">
            <span className="flex w-28 shrink-0 items-center gap-2 font-semibold text-slate-900">{ok ? <Check size={15} strokeWidth={2.5} className="text-emerald-700" /> : <Minus size={15} className="text-slate-400" />}{name}</span>
            <span className="min-w-0 flex-1 basis-56 text-slate-700">{text}</span>
            <Link to={to} className="text-12.5 font-semibold text-indigo-600 hover:underline">{label}</Link>
          </li>))}
      </ul>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-12.5 text-slate-600">
        {r.maps && <span>{r.maps.position != null ? `Number ${r.maps.position} on Google Maps` : 'Not in the first 20 on Google Maps'} from your address, {fmtDate(r.maps.at)}{r.maps.first && r.maps.position !== 1 ? `. First: ${r.maps.first}` : ''}</span>}
        {web && <span>Google Search: {web}</span>}
        {onRemove && <button type="button" onClick={onRemove} className="ml-auto inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-rose-700 cursor-pointer"><Trash2 size={13} />Stop tracking</button>}
      </div>
    </div>);
}

function Keywords({ b, plan, positions, busy, onTrack, onCheck, onRemove }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState({});
  const [other, setOther] = useState(false);
  const web = Object.fromEntries((positions?.rows || []).filter(r => r.checked && b.website).map(r => [r.keyword, r.organic.label]));
  const tracked = plan.rows.filter(r => r.group === 'tracked');
  const typed = [...new Set(text.split(/[\n,]+/).map(x => x.trim()).filter(Boolean))].slice(0, 20);
  const submit = (e) => { e.preventDefault(); if (typed.length) onTrack(typed, 'add').then(() => setText('')); };
  const exportCsv = () => downloadCsv(`local-keywords-${b.name}`, ['Keyword', 'Where it comes from', 'Position on Google Maps (from your address)', 'Checked', ...PLACES.map(([, l]) => l), 'Next step'],
    plan.rows.map(r => [r.keyword, GROUPS.find(g => g[0] === r.group)[1], r.maps ? r.maps.position ?? 'not in the first 20' : '', r.maps ? fmtDate(r.maps.at) : '', ...PLACES.map(([k]) => (typeof r[k] === 'number' ? r[k] : r[k] ? 'yes' : 'no')), nextStep(r)?.[0] || 'covered']));
  return (
    <section aria-label="Keywords" className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
        <div className="min-w-0 flex-1 basis-64"><h2 className="text-16 font-bold text-slate-900">Keywords and where you use them</h2><p className="text-12.5 text-slate-500">Google has no keyword box. It matches a search to the words in these five places.</p></div>
        <form onSubmit={submit} className="flex w-full gap-1.5 sm:w-auto"><input value={text} onChange={e => setText(e.target.value)} maxLength={600} placeholder="Add keywords, separated by commas" aria-label="Keywords to track" className={`${inputCls} !h-9 min-w-0 flex-1 text-13 sm:w-72`} /><Button type="submit" variant="primary" busy={busy === 'add'} disabled={!typed.length || !!busy}>Track</Button></form>
        {plan.rows.length > 0 && <CsvButton label="Export" title="Download the keywords as a CSV file" onClick={exportCsv} />}
      </div>
      <table className="w-full text-13">
        <thead className="border-y border-slate-100 bg-slate-50 text-12 text-slate-600"><tr>
          <th className="w-full px-4 py-2 text-left font-semibold">Keyword</th><th className="whitespace-nowrap px-2 py-2 text-left font-semibold">Google Maps</th>
          {PLACES.map(([k, l]) => <th key={k} className="hidden min-w-[78px] px-2 py-2 text-center font-semibold lg:table-cell">{l}</th>)}
          <th className="hidden min-w-[190px] px-3 py-2 text-left font-semibold md:table-cell">Next step</th><th className="px-2 py-2"><span className="sr-only">Actions</span></th>
        </tr></thead>
        {GROUPS.map(([id, title, note]) => {
          const rows = plan.rows.filter(r => r.group === id);
          if (!rows.length && id !== 'tracked') return null;
          const shown = id === 'tracked' || all[id] ? rows : rows.slice(0, FIRST);
          return (
            <tbody key={id} className="divide-y divide-slate-100 border-b border-slate-200 last:border-b-0">
              <tr><th colSpan={9} scope="rowgroup" className="px-4 pb-1.5 pt-3 text-left font-normal"><span className="text-13 font-bold text-slate-900">{title}</span> <span className="tabular-nums text-12.5 text-slate-500">{rows.length}</span><span className="block text-12 text-slate-500">{note}</span></th></tr>
              {!rows.length && <tr><td colSpan={9} className="px-4 pb-3.5 pt-1.5 text-13 text-slate-600">Nothing tracked yet. Press <b>Track</b> beside a keyword below, or type your own above.</td></tr>}
              {shown.map(r => {
                const step = nextStep(r), on = open === r.keyword;
                return (
                  <Fragment key={r.keyword}>
                    <tr className={on ? 'bg-slate-50' : 'hover:bg-slate-50'}>
                      <td className="px-4 py-2.5"><button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.keyword)} className="group flex w-full items-start gap-2 text-left cursor-pointer"><ChevronDown size={15} className={`mt-0.5 shrink-0 text-slate-400 transition-transform ${on ? '' : '-rotate-90'}`} /><span className="min-w-0"><span className="block break-words font-semibold text-slate-900 group-hover:text-indigo-700">{r.keyword}</span><span className="block text-11.5 text-slate-500">{[r.impressions != null ? `Shown ${fmt(r.impressions)} times` : r.below ? `Shown fewer than ${r.below} times` : null].filter(Boolean).join('')}<span className="lg:hidden">{r.impressions != null || r.below ? ' · ' : ''}Used in {r.used} of 5</span></span></span></button></td>
                      <td className="whitespace-nowrap px-2 py-2.5"><Maps m={r.maps} /></td>
                      {PLACES.map(([k, l]) => <td key={k} className="hidden px-1 py-2.5 text-center lg:table-cell"><Used value={r[k]} label={l} /></td>)}
                      <td className="hidden whitespace-nowrap px-3 py-2.5 md:table-cell">{step ? <Link to={step[1]} className="text-12.5 font-semibold text-indigo-600 hover:underline">{step[0]}</Link> : <span className="text-12.5 font-semibold text-emerald-700">Used everywhere</span>}</td>
                      <td className="py-1.5 pl-1 pr-3 text-right">{id === 'tracked'
                        ? <button type="button" disabled={!!busy} onClick={() => onCheck([r.keyword], r.keyword)} aria-label={`Check ${r.keyword} now`} title="Check the position now" className="inline-flex h-9 w-9 items-center justify-center rounded-md text-indigo-600 hover:bg-indigo-50 cursor-pointer disabled:opacity-40"><RotateCw size={15} className={busy === r.keyword ? 'animate-spin' : ''} /></button>
                        : <Button size="sm" icon={Plus} busy={busy === r.keyword} disabled={!!busy} onClick={() => onTrack([r.keyword], r.keyword)} title="Track this keyword and check its position">Track</Button>}</td>
                    </tr>
                    {on && <tr className="bg-slate-50 !border-t-0"><td colSpan={9} className="p-0"><Details r={r} web={web[r.keyword]} onRemove={r.id ? () => onRemove(r) : null} /></td></tr>}
                  </Fragment>);
              })}
              {id !== 'tracked' && rows.length > FIRST && <tr><td colSpan={9} className="px-4 py-2"><button type="button" onClick={() => setAll(a => ({ ...a, [id]: !a[id] }))} className="text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{all[id] ? 'Show fewer' : `Show all ${rows.length}`}</button></td></tr>}
            </tbody>);
        })}
      </table>
      <div className="space-y-1 border-t border-slate-100 px-4 py-2.5 text-12.5 text-slate-600">
        <p>Compared with your saved profile, {plural(plan.profile.posts, 'post')} and {plural(plan.profile.reviews, 'review')}. A number is how many posts or reviews use the words.{tracked.length > 0 && positions?.last_checked_at ? ` Last check ${fmtDateTime(positions.last_checked_at)}.` : ''}</p>
        {plan.other.length > 0 && <p><button type="button" aria-expanded={other} onClick={() => setOther(o => !o)} className="font-semibold text-indigo-600 hover:underline cursor-pointer">{other ? 'Hide' : 'Show'} {plan.other.length} {plan.other.length === 1 ? 'search' : 'searches'} left out</button>: not about what you offer.{other && <span className="mt-1 block break-words text-slate-700">{plan.other.join(' · ')}</span>}</p>}
      </div>
    </section>);
}

export default function LocalSeoSection({ b }) {
  const base = `/businesses/${b.id}`;
  const data = useApi(`${base}/gbp/local-seo`);
  const plan = useApi(`${base}/gbp/local-seo/keyword-plan`);
  const [busy, error, run] = useAction();
  const [how, setHow] = useState(false);
  const [every, setEvery] = useState(false);
  const [toast, toastNode] = useToast();
  const [ask, confirmNode] = useDoubleConfirm();
  const d = data.data, p = plan.data;
  const failed = data.error || plan.error;
  if (!d || !p) return failed ? <ErrorNote>{failed.message || String(failed)}</ErrorNote> : <SkPage header={false} />;

  const reload = () => Promise.all([data.reload(true), plan.reload(true)]);
  const read = (keywords) => api(`${base}/seo/check-ranks`, { method: 'POST', body: keywords ? { keywords } : {}, timeout: 180000 });
  const check = (keywords, tag) => run(tag, async () => { const r = await read(keywords); await reload(); toast(r.already_running ? r.message || 'A check is already running' : `${plural(r.checked, 'keyword')} checked`); });
  // Tracking is kept even when the check cannot run: the reason is shown.
  const track = (list, tag) => run(tag, async () => {
    const clean = list.map(k => k.toLowerCase().split(/\s+/).join(' '));
    await api(`${base}/keywords`, { method: 'POST', body: clean.map(keyword => ({ keyword })) });
    try { await read(clean); toast(`${plural(clean.length, 'keyword')} tracked and checked`); } catch (e) { throw new Error(`${plural(clean.length, 'keyword')} tracked, but the position could not be read: ${e.message}`); } finally { await reload(); }
  });
  const remove = (r) => ask({ what: r.keyword, effect: 'It is removed from your saved keywords everywhere in this project. You can track it again later.', onConfirm: () => run('remove', async () => { await api(`${base}/keywords/${r.id}`, { method: 'DELETE' }); await reload(); }) });
  const tracked = p.rows.filter(r => r.group === 'tracked').length;
  const steps = d.actions.filter(a => !a.action); // tracking and checking are done in the keyword list itself
  const [, word] = LEVEL[d.level] || LEVEL.none;

  return (
    <div className="min-w-0 space-y-4">
      {confirmNode}
      {tracked > 0 && <PageTools><Button size="sm" icon={RotateCw} busy={busy === 'all'} disabled={!!busy} onClick={() => check(null, 'all')} title="One Google Maps request for each tracked keyword, up to 25">Check positions ({Math.min(25, tracked)})</Button></PageTools>}
      <ErrorNote>{error}</ErrorNote>

      <section aria-label="Local SEO score" className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
        <div className="grid grid-cols-2 gap-px bg-slate-100 sm:grid-cols-3 xl:grid-cols-6">
          <div className="bg-white px-4 py-3">
            <div className="flex items-center gap-1 text-12 font-medium text-slate-500">Local SEO score<button type="button" onClick={() => setHow(true)} aria-label="How the score is worked out" title="How the score is worked out" className="-my-1 flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-indigo-600 cursor-pointer"><Info size={14} /></button></div>
            <div className="text-26 font-bold leading-tight tabular-nums text-slate-900">{d.score ?? '—'}<span className="text-13 font-medium text-slate-500"> of 100</span></div>
            <div className="text-11.5 text-slate-600">{word}</div>
          </div>
          {PARTS.map(([k, label]) => { const x = d.parts[k], [dot, w] = LEVEL[x.level]; return (
            <Link key={k} to={x.to} className="group bg-white px-4 py-3 hover:bg-slate-50">
              <div className="flex items-center gap-1.5 text-12 font-medium text-slate-500"><span className={`h-2 w-2 rounded-full ${dot}`} title={w} />{label}</div>
              <div className="text-20 font-bold leading-tight tabular-nums text-slate-900 group-hover:text-indigo-700">{x.score ?? '—'}</div>
              <div className="text-11.5 text-slate-500">{x.detail}</div>
            </Link>); })}
        </div>
      </section>

      <Keywords b={b} plan={p} positions={d.positions} busy={busy} onTrack={track} onCheck={check} onRemove={remove} />

      <section aria-label="Next steps" className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
        <h2 className="px-4 py-3 text-16 font-bold text-slate-900">Do these next</h2>
        {steps.length === 0 ? <p className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 text-13 text-emerald-800"><CheckCircle2 size={16} />Nothing urgent. Keep posting and collecting reviews.</p> : (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {(every ? steps : steps.slice(0, 5)).map(a => (
              <li key={a.key} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-2.5">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[a.level] || DOT.info}`} aria-hidden="true" />
                <div className="min-w-0 flex-1 basis-64"><p className="text-13 font-semibold text-slate-900">{a.title}</p><p className="text-12.5 text-slate-600">{a.fix}</p></div>
                {a.to && <Link to={a.to} className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">Open<span className="sr-only"> {a.title}</span><ArrowRight size={13} /></Link>}
              </li>))}
          </ul>)}
        {steps.length > 5 && <button type="button" onClick={() => setEvery(v => !v)} className="w-full border-t border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{every ? 'Show fewer' : `Show all ${steps.length}`}</button>}
      </section>

      <Modal open={how} onClose={() => setHow(false)} title="How the score is worked out" width="max-w-xl">
        <p className="text-13 text-slate-700">{d.note}</p>
        <ul className="mt-3 divide-y divide-slate-100">{d.method.map(m => <li key={m.part} className="flex gap-3 py-2.5 text-13"><span className="w-10 shrink-0 font-bold tabular-nums text-slate-900">{m.weight}%</span><span className="text-slate-700"><b className="text-slate-900">{Object.fromEntries(PARTS)[m.part]}.</b> {m.based_on}</span></li>)}</ul>
      </Modal>
      {toastNode}
    </div>
  );
}
