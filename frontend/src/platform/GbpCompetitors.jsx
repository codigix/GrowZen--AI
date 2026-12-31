import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Globe, Loader2, MapPin, Minus, Phone, Plus, RotateCw, Search, Star, Users, X } from 'lucide-react';
import { Button, ErrorNote, Field, Modal, PageTools, SkPage, inputCls, useAction, useDoubleConfirm, useModulePath } from './SeoUi';
import { api, useApi, fmt, fmtDateTime } from './seoApi';
import { CsvButton } from './PositionExtras';
import { downloadCsv, SortTh, useSorted } from './DataTable';

/**
 * Who Google Maps lists beside this business: keyword by keyword in Google's own order (with this business's position), and all of them together,
 * then what their public profiles have that this one does not. Everything comes from Google Maps; one keyword searched is one Google request.
 */

const ALL = '';
const COMPARED = 10;
const clean = (t) => t.toLowerCase().split(/\s+/).filter(Boolean).join(' ');
const shortName = (n) => String(n || '').split(/\s[-–—|]\s|\s?\|\s?/)[0].trim() || n; // Maps names often carry a long list of services after a dash
const km = (m) => (m == null ? null : m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);
const host = (u) => String(u || '').replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0];
const median = (xs) => { const s = [...xs].sort((x, y) => x - y); return s.length ? Math.round((s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2) : null; };
const FIX = { reviews: ['Get reviews', '/reviews'], rating: ['Open reviews', '/reviews'], website: ['Edit profile', '/gmb-profile/profile'], photos: ['Add photos', '/media-management'] };

const Metric = ({ label, value, hint }) => (
  <div className="min-w-0 px-4 py-3">
    <div className="text-12 font-medium text-slate-500">{label}</div>
    <div className="text-20 font-bold leading-tight tabular-nums text-slate-900">{value}</div>
    {hint && <div className="text-11.5 text-slate-500">{hint}</div>}
  </div>);

const positionOf = (s) => (s.you ? { text: String(s.you), cls: s.you <= 3 ? 'bg-emerald-100 text-emerald-800' : s.you <= 10 ? 'bg-amber-100 text-amber-900' : 'bg-orange-100 text-orange-900', say: `You are number ${s.you}` }
  : s.from_pin ? { text: '20+', cls: 'bg-rose-100 text-rose-800', say: 'You are not in the first 20' } : { text: '—', cls: 'bg-slate-100 text-slate-600', say: 'Your position was not measured' });

/** The searches: the ones already looked up, then real ones to look up next. */
function Keywords({ d, now, onPick, onSearch, searching, disabled }) {
  const [text, setText] = useState('');
  const [more, setMore] = useState(false);
  const value = clean(text);
  const { followed, google, ideas } = d.suggestions;
  const suggestion = (k, note) => (
    <li key={k}>
      <button type="button" disabled={disabled} onClick={() => onSearch(k)} title={`Search Google Maps for “${k}”`} className="group flex w-full items-center gap-2 py-1.5 pl-4 pr-3.5 text-left hover:bg-slate-50 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60">
        <span className="min-w-0 flex-1"><span className="block break-words text-13 text-slate-800">{k}</span>{note && <span className="block text-11.5 text-slate-500">{note}</span>}</span>
        {searching === k ? <Loader2 size={15} className="shrink-0 animate-spin text-indigo-600" /> : <Search size={15} className="shrink-0 text-indigo-600" />}
      </button>
    </li>);
  const group = (title, note, items, foot) => items.length > 0 && <div className="pb-2 pt-3"><h3 className="px-4 text-13 font-bold text-slate-900">{title}</h3><p className="px-4 pb-1 text-12 text-slate-500">{note}</p><ul>{items}</ul>{foot}</div>;
  const item = (id, label, note, badge) => (
    <li key={id || 'all'}>
      <button type="button" aria-pressed={now === id} onClick={() => onPick(id)} className={`flex w-full items-center gap-2.5 px-4 py-2.5 text-left cursor-pointer ${now === id ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
        <span className="min-w-0 flex-1"><span className={`block break-words text-13 ${now === id ? 'font-semibold text-indigo-800' : 'font-medium text-slate-900'}`}>{label}</span><span className="block text-11.5 text-slate-500">{note}</span></span>
        {badge}
      </button>
    </li>);
  return (
    <>
      <section aria-label="Keywords" className="order-1 rounded-xl bg-white ring-1 ring-slate-200 lg:col-start-1 lg:row-start-1">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-14 font-bold text-slate-900">Keywords searched <span className="text-12.5 font-semibold tabular-nums text-slate-500">{d.searches.length}</span></h2>
          <form onSubmit={e => { e.preventDefault(); if (value) { onSearch(value); setText(''); } }} className="mt-2 flex gap-1.5">
            <input value={text} onChange={e => setText(e.target.value)} maxLength={100} placeholder="What customers type" aria-label="Keyword to search on Google Maps" className={`${inputCls} !h-9 min-w-0 flex-1 text-13`} />
            <Button type="submit" busy={!!searching && !text} disabled={!value || disabled}>Search</Button>
          </form>
        </div>
        <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto lg:max-h-[26rem]">
          {item(ALL, 'All competitors', `${d.competitors.length} business${d.competitors.length === 1 ? '' : 'es'}`, <Users size={16} className="shrink-0 text-slate-400" />)}
          {d.searches.map(s => { const p = positionOf(s); return item(s.keyword, s.keyword, p.say, <span className={`flex h-7 min-w-[2.25rem] shrink-0 items-center justify-center rounded-md px-1.5 text-12.5 font-bold tabular-nums ${p.cls}`} title={p.say}>{p.text}</span>); })}
        </ul>
      </section>
      {(followed.length > 0 || google.length > 0 || ideas.length > 0) && <section aria-label="Keywords to search next" className="order-3 divide-y divide-slate-200 rounded-xl bg-white ring-1 ring-slate-200 lg:col-start-1 lg:row-start-2">
        {group('People searched these', 'Reported by Google: your profile was shown for them.', (more ? google : google.slice(0, 6)).map(k => suggestion(k.keyword, k.impressions != null ? `Shown ${fmt(k.impressions)} times` : k.below ? `Shown fewer than ${k.below} times` : null)),
          google.length > 6 && <button type="button" onClick={() => setMore(v => !v)} className="px-4 py-1 text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{more ? 'Show fewer' : `Show all ${google.length}`}</button>)}
        {group('From your Map Rank Tracker', 'Keywords you already follow on the map.', followed.slice(0, 8).map(k => suggestion(k.keyword, k.checked ? (k.avg_rank != null ? `Average position ${k.avg_rank} on the map` : 'Not in the first 20 on the map') : 'Not checked on the map yet')))}
        {group('Ideas from your services', 'Made from your profile. Not measured by Google.', ideas.slice(0, 6).map(k => suggestion(k)))}
      </section>}
    </>);
}

const Rating = ({ value }) => (value == null ? <span className="text-slate-400">No rating</span> : <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-slate-900"><Star size={13} className="fill-amber-400 text-amber-400" />{Number(value).toFixed(1)}</span>);
const IconLink = ({ href, label, icon: Icon }) => <a href={href} target={href.startsWith('tel:') ? undefined : '_blank'} rel="noreferrer" aria-label={label} title={label} className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-indigo-700"><Icon size={15} /></a>;
const SORT = (r, k) => (k === 'name' ? shortName(r.name).toLowerCase() : k === 'seen' ? (r.you ? null : r.found_for?.length || 0) : k === 'distance' ? (r.distance_m ?? null) : k === 'reviews' ? (r.reviews || 0) : k === 'rating' ? (r.rating ?? null) : r[k]);

/** One list for both views: Google's order for a keyword, or everyone by reviews. */
function Businesses({ rows, search, onRemove }) {
  const { sorted, sort, onSort } = useSorted(rows, SORT);
  const max = Math.max(1, ...rows.map(r => r.reviews || 0));
  const distances = rows.some(r => r.distance_m != null);
  const th = 'whitespace-nowrap px-2 py-2 font-semibold sm:px-3';
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-13">
        <thead className="border-y border-slate-100 bg-slate-50 text-12 text-slate-600"><tr>
          {search && <SortTh id="position" sort={sort} onSort={onSort} className={`${th} !pl-4`}>{'#'}</SortTh>}
          <SortTh id="name" sort={sort} onSort={onSort} className={`${th} ${search ? '' : '!pl-4'}`}>Business</SortTh>
          <SortTh id="rating" sort={sort} onSort={onSort} first="desc" className={th}>Rating</SortTh>
          <SortTh id="reviews" sort={sort} onSort={onSort} first="desc" className={th}>Reviews</SortTh>
          {distances && <SortTh id="distance" sort={sort} onSort={onSort} className={`${th} hidden md:table-cell lg:hidden xl:table-cell`}>Distance</SortTh>}
          {!search && <SortTh id="seen" sort={sort} onSort={onSort} first="desc" className={`${th} hidden md:table-cell lg:hidden xl:table-cell`}>Listed for</SortTh>}
          <th className={`${th} hidden sm:table-cell`}><span className="sr-only">Links</span></th>
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {sorted.map(r => (
            <tr key={r.you ? 'you' : r.id} className={r.you ? 'bg-indigo-50' : 'hover:bg-slate-50'}>
              {search && <td className="py-2 pl-4 pr-1 align-top"><span className={`inline-flex h-7 min-w-[2rem] items-center justify-center rounded-md px-1.5 text-12.5 font-bold tabular-nums ${r.you ? 'bg-indigo-600 text-white' : r.position <= 3 ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-800'}`}>{r.position}</span></td>}
              <td className={`w-full min-w-[8.5rem] max-w-0 sm:min-w-[9rem] py-2.5 pr-3 align-top ${search ? 'pl-3' : 'pl-4'}`}>
                <div className="flex flex-wrap items-center gap-x-1.5"><span className="min-w-0 break-words font-semibold text-slate-900" title={r.name}>{r.maps_link ? <a href={r.maps_link} target="_blank" rel="noreferrer" className="hover:text-indigo-700 hover:underline">{shortName(r.name)}</a> : shortName(r.name)}</span>
                  {r.you && <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-11 font-bold text-white">You</span>}{r.source === 'manual' && <span className="text-11.5 text-slate-500">added by you</span>}</div>
                {(r.category || r.address) && <div className="truncate text-12 text-slate-500" title={r.address || ''}>{[r.category, r.address].filter(Boolean).join(' · ')}</div>}
              </td>
              <td className="whitespace-nowrap px-2 py-2.5 align-top sm:px-3"><Rating value={r.rating} /></td>
              <td className="px-2 py-2.5 align-top sm:px-3"><div className="flex items-center gap-2"><span className="min-w-[2.5rem] tabular-nums text-slate-900">{fmt(r.reviews || 0)}</span><span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 xl:block" aria-hidden="true"><span className={`block h-full rounded-full ${r.you ? 'bg-indigo-600' : 'bg-slate-400'}`} style={{ width: `${((r.reviews || 0) / max) * 100}%` }} /></span></div></td>
              {distances && <td className="hidden whitespace-nowrap px-3 py-2.5 align-top tabular-nums text-slate-700 md:table-cell lg:hidden xl:table-cell">{r.you ? '' : km(r.distance_m) || '—'}</td>}
              {!search && <td className="hidden whitespace-nowrap px-3 py-2.5 align-top text-12.5 text-slate-700 md:table-cell lg:hidden xl:table-cell">{r.you ? '' : r.found_for?.length ? <span title={r.found_for.map(f => `${f.keyword}: position ${f.position}`).join('\n')}>{r.found_for.length} keyword{r.found_for.length === 1 ? '' : 's'}, best {Math.min(...r.found_for.map(f => f.position))}</span> : '—'}</td>}
              <td className="hidden py-1.5 pr-3 align-top sm:table-cell"><div className="flex justify-end">
                {r.website && <IconLink href={r.website} label={`Open ${host(r.website)}`} icon={Globe} />}
                {!r.you && r.phone && <IconLink href={`tel:${r.phone}`} label={`Call ${r.phone}`} icon={Phone} />}
                {onRemove && !r.you && <button type="button" onClick={() => onRemove(r)} aria-label={`Leave out ${r.name}`} title="Leave out of the comparison" className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"><X size={15} /></button>}
              </div></td>
            </tr>))}
        </tbody>
      </table>
    </div>);
}

/** What the numbers of the list say, each with where to act on it. */
function Gaps({ list }) {
  const path = useModulePath();
  if (!list.length) return null;
  return (
    <ul className="divide-y divide-slate-100 border-t border-slate-100">
      {list.map(i => { const good = i.level === 'good', to = FIX[i.about]; return (
        <li key={i.title} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-2.5">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${good ? 'bg-emerald-500' : i.level === 'critical' ? 'bg-rose-500' : i.level === 'warning' ? 'bg-amber-500' : 'bg-slate-400'}`} aria-hidden="true" />
          <div className="min-w-0 flex-1 basis-64"><p className="text-13 font-semibold text-slate-900">{i.title}</p><p className="text-12.5 text-slate-600">{i.fix}</p></div>
          {!good && to && <Link to={path(to[1].slice(1))} className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">{to[0]}<ArrowRight size={13} /></Link>}
        </li>); })}
    </ul>);
}

const COLS = [['category', 'Category'], ['phone', 'Phone'], ['website', 'Website'], ['hours', 'Hours'], ['photos', 'Photos'], ['reviews', 'Reviews'], ['rating', 'Rating'], ['recent', 'New reviews'], ['attributes', 'Attributes']];
const MARK = { ok: [Check, 'text-emerald-700', 'Good'], warn: [Minus, 'text-amber-700', 'Could be better'], bad: [X, 'text-rose-700', 'Missing or weak'] };

/** The public listings side by side, check by check. Google writes the summary on a listing itself, so it is not a check here. */
function Profiles({ b, count, saved, onDone }) {
  const [busy, error, run] = useAction();
  const [fresh, setFresh] = useState(null);
  const res = fresh || saved;
  const go = () => run('read', async () => { setFresh(await api(`/businesses/${b.id}/gbp/competitors/analysis`, { method: 'POST', timeout: 120000 })); onDone(); });
  const youRow = res?.you && { name: b.name, you: true, score: res.you.score, status: Object.fromEntries(res.you.rows.map(r => [r.key, r.status])), facts: res.you.facts };
  const read = (res?.competitors || []).filter(c => !c.error && c.status);
  const failed = (res?.competitors || []).filter(c => c.error);
  const main = (res?.insights || []).filter(i => ['critical', 'warning'].includes(i.level) && i.key !== 'score'); // reviews and rating are already compared above
  const behind = COLS.filter(([k]) => !['category', 'photos', 'reviews', 'rating', 'recent'].includes(k) && res?.checks.some(c => c.key === k && c.behind)).map(([, l]) => l.toLowerCase());
  const todo = [...main.map(i => ({ ...i, about: /photo/i.test(i.title) ? 'photos' : /categor/i.test(i.title) ? 'website' : /review/i.test(i.title) ? 'reviews' : null })),
    ...(behind.length ? [{ level: 'warning', about: 'website', title: `Missing or weak on your profile: ${behind.join(', ')}`, fix: 'At least half of these competitors have them filled in.' }] : []),
    ...(res?.services_gap?.length ? [{ level: 'info', about: 'website', title: `Services they list that you do not: ${res.services_gap.join(', ')}`, fix: 'Add only the ones you really offer.' }] : [])];
  const cell = (r, k) => { const [Icon, cls, word] = MARK[r.status?.[k]] || [Minus, 'text-slate-300', 'Not read']; const extra = k === 'photos' && r.facts?.photos != null ? `, ${r.facts.photos >= 10 ? '10 or more' : r.facts.photos} photos` : k === 'category' && r.facts?.category ? `, ${r.facts.category}` : ''; return <td key={k} className="px-2 py-2.5 text-center"><span title={`${word}${extra}`} className={`inline-flex ${cls}`}><Icon size={16} strokeWidth={2.5} aria-hidden="true" /><span className="sr-only">{word}</span></span></td>; };
  return (
    <section aria-label="Profiles compared" className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1 basis-64"><h2 className="text-15 font-bold text-slate-900">What their profiles have</h2><p className="text-12.5 text-slate-500">{res ? `Public Google listings read ${fmtDateTime(res.read_at)}` : `Reads the public Google listing of you and ${count > 12 ? 'the 12 competitors seen most' : count === 1 ? 'your competitor' : `your ${count} competitors`}. Takes about half a minute.`}</p></div>
        <Button variant={res ? 'secondary' : 'primary'} icon={res ? RotateCw : undefined} busy={busy === 'read'} disabled={!count} onClick={go}>{busy === 'read' ? 'Reading…' : res ? 'Read again' : 'Compare profiles'}</Button>
      </div>
      {error && <div className="px-4 pb-3"><ErrorNote>{error}</ErrorNote></div>}
      {res && <>
        {todo.length > 0 && <Gaps list={todo} />}
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full min-w-[740px] text-13">
            <thead className="bg-slate-50 text-12 text-slate-600"><tr><th className="px-4 py-2 text-left font-semibold">Business</th>{COLS.map(([k, l]) => <th key={k} className="whitespace-nowrap px-2 py-2 text-center font-semibold">{l}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {[youRow, ...read].filter(Boolean).map((r, i) => <tr key={i} className={r.you ? 'bg-indigo-50' : ''}><td className="w-full max-w-0 px-4 py-2.5"><span className="block truncate font-semibold text-slate-900" title={r.name}>{shortName(r.name)}{r.you && <span className="ml-1.5 rounded bg-indigo-600 px-1.5 py-0.5 text-11 font-bold text-white">You</span>}</span>{r.facts?.category && <span className="block truncate text-12 text-slate-500">{r.facts.category}</span>}</td>{COLS.map(([k]) => cell(r, k))}</tr>)}
            </tbody>
          </table>
        </div>
        <div className="space-y-1 border-t border-slate-100 px-4 py-2.5 text-12 text-slate-600">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1">{Object.values(MARK).map(([Icon, cls, word]) => <span key={word} className="inline-flex items-center gap-1"><Icon size={14} strokeWidth={2.5} className={cls} />{word}</span>)}</p>
          {!youRow && <p className="text-amber-800">Your own listing could not be found on Google Maps, so only the competitors are shown. Search a keyword you appear for, then read again.</p>}
          {failed.length > 0 && <p>Could not be read: {failed.map(c => shortName(c.name)).join(', ')}.</p>}
          <p>{res.note}</p>
        </div>
      </>}
    </section>);
}

function AddCompetitor({ b, open, onClose, onDone }) {
  const blank = { name: '', rating: '', reviews: '', website: '', maps_link: '' };
  const [f, setF] = useState(blank);
  const [busy, error, run, setError] = useAction();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const save = () => run('add', async () => {
    await api(`/businesses/${b.id}/gbp/competitors`, { method: 'POST', body: { name: f.name.trim(), rating: f.rating === '' ? null : Number(f.rating), reviews: f.reviews === '' ? null : Number(f.reviews), website: f.website.trim() || null, maps_link: f.maps_link.trim() || null } });
    setF(blank); onDone(); onClose();
  });
  return (
    <Modal open={open} onClose={() => { setError(''); onClose(); }} width="max-w-lg" title="Add a competitor"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy === 'add'} disabled={!f.name.trim()} onClick={save}>Add competitor</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Field label="Business name"><input className={inputCls} value={f.name} onChange={e => set('name', e.target.value)} autoFocus /></Field></div>
        <Field label="Google rating" hint="0 to 5"><input type="number" step="0.1" min="0" max="5" className={inputCls} value={f.rating} onChange={e => set('rating', e.target.value)} /></Field>
        <Field label="Number of reviews"><input type="number" min="0" className={inputCls} value={f.reviews} onChange={e => set('reviews', e.target.value)} /></Field>
        <div className="col-span-2"><Field label="Website (optional)"><input className={inputCls} value={f.website} onChange={e => set('website', e.target.value)} placeholder="their-site.com" /></Field></div>
        <div className="col-span-2"><Field label="Google Maps link (optional)"><input className={inputCls} value={f.maps_link} onChange={e => set('maps_link', e.target.value)} placeholder="https://maps.google.com/…" /></Field></div>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </Modal>
  );
}

export default function CompetitorSection({ b }) {
  const path = useModulePath();
  const data = useApi(`/businesses/${b.id}/gbp/competitors`);
  const [busy, error, run] = useAction();
  const [picked, setPicked] = useState(null);
  const [looking, setLooking] = useState('');
  const [adding, setAdding] = useState(false);
  const [ask, confirmNode] = useDoubleConfirm();
  const d = data.data;
  const url = `/businesses/${b.id}/gbp/competitors`;
  const reload = () => data.reload(true);
  if (!d) return data.error ? <ErrorNote>{data.error.message || String(data.error)}</ErrorNote> : <SkPage header={false} />;

  const now = picked !== null && (picked === ALL || d.searches.some(s => s.keyword === picked)) ? picked : d.searches[0]?.keyword ?? ALL;
  const search = d.searches.find(s => s.keyword === now);
  const find = (keyword) => run('search', async () => { setLooking(keyword); try { await api(`${url}/search`, { method: 'POST', body: { keyword } }); await reload(); setPicked(clean(keyword)); } finally { setLooking(''); } });
  const forget = () => run('forget', async () => { await api(`${url}/searches?keyword=${encodeURIComponent(now)}`, { method: 'DELETE' }); setPicked(null); await reload(); });
  const remove = (c) => ask({ what: shortName(c.name), effect: 'It is left out of this comparison, also after new searches. The business itself is not touched.', onConfirm: () => run('remove', async () => { await api(`${url}/${c.id}`, { method: 'DELETE' }); await reload(); }) });

  const others = search ? search.results : d.competitors;
  const against = search ? search.results.slice(0, COMPARED) : d.competitors; // the first ten are what a customer looks at
  const rows = search ? [...search.results, ...(search.you ? [{ ...d.you, position: search.you }] : [])].sort((x, y) => x.position - y.position) : [...d.competitors, d.you].sort((x, y) => (y.reviews || 0) - (x.reviews || 0));
  const rated = against.filter(c => typeof c.rating === 'number');
  const avg = rated.length ? (rated.reduce((n, c) => n + c.rating, 0) / rated.length).toFixed(1) : null;
  const sites = against.filter(c => c.website).length;
  const blocked = !d.can_search || busy === 'search';
  const first = d.suggestions.google[0]?.keyword || d.suggestions.followed[0]?.keyword || d.suggestions.ideas[0];
  const exportCsv = () => downloadCsv(`maps-competitors-${search ? search.keyword : 'all'}-${b.name}`, [...(search ? ['Position on Google Maps'] : []), 'Business', 'You', 'Category', 'Address', 'Rating', 'Reviews', 'Distance (m)', 'Website', 'Phone', 'Google Maps'],
    rows.map(r => [...(search ? [r.position] : []), r.name, r.you ? 'yes' : '', r.category || '', r.address || '', r.rating ?? '', r.reviews ?? '', r.distance_m ?? '', r.website || '', r.phone || '', r.maps_link || '']));

  return (
    <div className="min-w-0">
      {confirmNode}
      <PageTools><Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add a competitor</Button></PageTools>
      <ErrorNote>{error}</ErrorNote>
      {!d.can_search && <p className="mb-3 rounded-lg bg-amber-50 px-4 py-2.5 text-13 text-amber-900 ring-1 ring-amber-200">Google Maps results are not set up on the server, so new searches cannot run. You can still add competitors by hand.</p>}
      {!d.has_pin && <p className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-13 text-amber-900 ring-1 ring-amber-200"><MapPin size={15} />Without a map pin, searches cover {d.area || 'the city'} as a whole and your own position is not measured.<Link to={path('gmb-profile/profile')} className="font-semibold underline">Set the pin</Link></p>}
      <div className="grid items-start gap-4 lg:grid-cols-[250px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <Keywords d={d} now={now} onPick={setPicked} onSearch={find} searching={busy === 'search' ? looking : ''} disabled={blocked} />
        <div className="order-2 min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <section aria-label="Competitors" className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <h2 className="break-words text-16 font-bold text-slate-900">{search ? search.keyword : 'All competitors'}</h2>
                <p className="text-12.5 text-slate-500">{search ? `Google Maps order ${search.from_pin ? 'as seen from your address' : `in ${d.area}`}, ${fmtDateTime(search.at)}` : 'Everyone found so far and those you added, most reviews first'}</p>
              </div>
              {others.length > 0 && <CsvButton label="Export" title="Download this list as a CSV file" onClick={exportCsv} />}
              {search && <Button busy={busy === 'forget'} onClick={forget}>Remove keyword</Button>}
              {search && <Button variant="primary" icon={RotateCw} busy={busy === 'search' && looking === now} disabled={blocked} onClick={() => find(now)}>Search again</Button>}
            </div>
            {others.length > 0 ? <>
              <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 border-t border-slate-100 sm:grid-cols-4 sm:divide-y-0">
                {search ? <Metric label="Your position" value={search.you || (search.from_pin ? '20+' : '—')} hint={search.you ? `of ${rows.length} listed` : search.from_pin ? 'not in the first 20' : 'needs a map pin'} />
                  : <Metric label="Your place by reviews" value={d.your_rank ? `${d.your_rank} of ${d.total}` : '—'} hint="most reviews first" />}
                <Metric label="Your reviews" value={fmt(d.you.reviews)} hint={`typical competitor ${fmt(median(against.map(c => c.reviews || 0)))}`} />
                <Metric label="Your rating" value={d.you.rating != null ? Number(d.you.rating).toFixed(1) : '—'} hint={avg ? `competitors average ${avg}` : 'no competitor is rated'} />
                <Metric label="Have a website" value={`${sites} of ${against.length}`} hint={search && search.results.length > COMPARED ? `first ${COMPARED} competitors` : 'competitors'} />
              </div>
              <Gaps list={(search ? search.insights : d.insights).filter(i => i.level !== 'good')} />
              <Businesses key={now} rows={rows} search={!!search} onRemove={search ? null : remove} />
              {search?.from_pin && <p className="border-t border-slate-100 px-4 py-2.5 text-12.5 text-slate-600">{search.you ? 'This is the view from one point, your address.' : `${shortName(b.name)} is not in the first 20 for this search, even from its own address.`} <Link to={path('rank-tracking/geo')} className="font-semibold text-indigo-600 hover:underline">See positions around you on the map</Link></p>}
            </> : (
              <div className="border-t border-slate-100 px-6 py-10 text-center">
                <Search size={24} className="mx-auto text-slate-400" />
                <h3 className="mt-2 text-15 font-bold text-slate-900">{search ? 'Google Maps listed no other business' : 'No competitors yet'}</h3>
                <p className="mx-auto mt-1 max-w-md text-13 text-slate-600">{search ? 'Try a more common way to say it.' : 'Search a keyword your customers use to see who Google Maps lists for it, and where you are in that list.'}</p>
                {!search && first && <Button className="mt-4" variant="primary" icon={Search} busy={busy === 'search'} disabled={blocked} onClick={() => find(first)}>Search “{first}”</Button>}
              </div>)}
          </section>
          {d.competitors.length > 0 && <Profiles key={b.id} b={b} count={d.competitors.length} saved={d.analysis} onDone={reload} />}
        </div>
      </div>
      <AddCompetitor b={b} open={adding} onClose={() => setAdding(false)} onDone={() => { setPicked(ALL); reload(); }} />
    </div>
  );
}
