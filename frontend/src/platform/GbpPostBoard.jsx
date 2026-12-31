import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, Download, ExternalLink, Eye, FileText, Image as ImageIcon, LayoutGrid, List, MousePointerClick, Pencil, Plus, Search, Send, Sparkles, Trash2, TriangleAlert, Undo2 } from 'lucide-react';
import { Button, Card, ErrorNote, SkList, inputCls } from './SeoUi';
import { downloadCsv } from './DataTable';
import { PostImg } from './PostStudio';
import { fmtDateTime } from './seoApi';

const PAGE = 12;
const VIEW_KEY = 'bevisibe:posts:view'; // the last layout chosen, grid or list
const savedView = () => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } };
const LOOK = {
  live: { label: 'Live', chip: 'bg-emerald-600', tile: 'bg-emerald-50 text-emerald-600', ring: 'ring-emerald-400', icon: CheckCircle2, when: 'Posted', hint: 'On Google now' },
  scheduled: { label: 'Scheduled', chip: 'bg-indigo-600', tile: 'bg-indigo-50 text-indigo-600', ring: 'ring-indigo-400', icon: CalendarClock, when: 'Goes live', hint: 'Waiting for their time' },
  draft: { label: 'Draft', chip: 'bg-amber-500', tile: 'bg-amber-50 text-amber-600', ring: 'ring-amber-400', icon: FileText, when: 'Created', hint: 'Nothing is sent yet' },
  failed: { label: 'Failed', chip: 'bg-rose-600', tile: 'bg-rose-50 text-rose-600', ring: 'ring-rose-400', icon: TriangleAlert, when: 'Created', hint: 'Google did not take them' }
};
const lookOf = (s) => LOOK[s] || LOOK.draft;
const time = (r) => (r.when ? Date.parse(r.when) : 0);

/** One figure at the top; pressing it shows only those posts. */
function Tile({ icon: Icon, tone, ring, label, value, hint, pressed, onClick }) {
  const body = (
    <>
      <span className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 ${tone}`}><Icon size={18} /></span>
      <span className="min-w-0">
        <span className="block text-22 font-bold text-slate-900 tabular-nums leading-tight">{value}</span>
        <span className="block text-13 font-semibold text-slate-700">{label}</span>
        <span className="block text-11.5 text-slate-500 truncate">{hint}</span>
      </span>
    </>);
  const cls = 'flex items-center gap-3 rounded-xl bg-white ring-1 ring-inset px-4 py-3 text-left min-w-0';
  return onClick
    ? <button type="button" onClick={onClick} aria-pressed={pressed} className={`${cls} cursor-pointer hover:bg-slate-50 ${pressed ? `ring-2 ${ring}` : 'ring-slate-200'}`}>{body}</button>
    : <div className={`${cls} ring-slate-200`}>{body}</div>;
}

const IconBtn = ({ icon: Icon, label, onClick, href, danger = false, busy = false }) => {
  const cls = `w-8 h-8 inline-flex items-center justify-center rounded-lg cursor-pointer disabled:opacity-40 ${danger ? 'text-slate-400 hover:bg-rose-50 hover:text-rose-600' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'}`;
  return href
    ? <a href={href} target="_blank" rel="noreferrer noopener" className={cls} title={label} aria-label={label}><Icon size={15} /></a>
    : <button type="button" onClick={onClick} disabled={busy} className={cls} title={label} aria-label={label}><Icon size={15} /></button>;
};

/** The main things to do with a post. */
function PostActions({ r, linked, busy, on }) {
  const editsLive = r.live || (r.status === 'live' && r.local?.external_id);
  const editsDraft = r.local && !r.task && !r.live && r.status !== 'live' && r.status !== 'scheduled';
  const sendable = r.local && r.status !== 'live' && linked;
  if (!r.task && !editsDraft && !editsLive && !sendable) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {r.task && <Button size="sm" variant="primary" icon={Pencil} onClick={() => on.review(r.task)}>{r.status === 'scheduled' ? 'Open' : 'Edit & approve'}</Button>}
      {editsDraft && <Button size="sm" variant="primary" icon={Pencil} onClick={() => on.editDraft(r.local)}>Edit</Button>}
      {editsLive && <Button size="sm" icon={Pencil} onClick={() => on.editLive(r)}>Edit</Button>}
      {sendable && <Button size="sm" icon={Send} busy={busy === `p${r.local.id}`} onClick={() => on.publish(r.local.id)}>Post now</Button>}
      {sendable && <Button size="sm" icon={CalendarClock} onClick={() => on.schedule(r.local.id)}>{r.status === 'scheduled' ? 'Change time' : 'Schedule'}</Button>}
    </div>
  );
}

/** The rest, as small icons. */
const PostIcons = ({ r, busy, on }) => (
  <span className="ml-auto shrink-0 inline-flex items-center">
    {r.status === 'scheduled' && <IconBtn icon={Undo2} label="Unschedule: back to a draft, nothing is sent" busy={busy === `u${r.local.id}`} onClick={() => on.unschedule(r.local.id)} />}
    <IconBtn icon={Eye} label="Preview" onClick={() => on.preview(r)} />
    {r.url && <IconBtn icon={ExternalLink} label="Open on Google" href={r.url} />}
    {r.live ? <IconBtn danger icon={Trash2} label="Delete from your Google profile" busy={busy === `d${r.live.id}`} onClick={() => on.deleteLive(r.live)} />
      : r.local && <IconBtn danger icon={Trash2} label="Delete this post" onClick={() => on.del(r.local.id)} />}
  </span>);

const When = ({ r }) => <span className="text-11.5 text-slate-500 inline-flex items-center gap-1.5"><Clock size={12} />{r.when ? `${lookOf(r.status).when} ${fmtDateTime(r.when)}` : 'No date'}</span>;

const Cta = ({ r, ctaNames }) => {
  if (!r.cta) return <span className="text-slate-400">No button</span>;
  const cls = 'min-w-0 truncate rounded-full ring-1 ring-inset ring-slate-300 px-3 py-0.5 font-medium text-blue-700';
  return r.ctaUrl
    ? <a href={r.ctaUrl} target="_blank" rel="noreferrer noopener" title={r.ctaUrl} className={`${cls} hover:bg-slate-50`}>{ctaNames[r.cta] || r.cta}</a>
    : <span className={cls}>{ctaNames[r.cta] || r.cta}</span>;
};

const Clicks = ({ r }) => (
  <span className="shrink-0 inline-flex items-center gap-1 text-slate-500" title={r.clicks != null ? `${r.clicks} visit${r.clicks === 1 ? '' : 's'} to the button link counted by Google Analytics${r.users != null ? `, ${r.users} people` : ''}` : r.clickNote}>
    <MousePointerClick size={13} /><b className="tabular-nums text-slate-800">{r.clicks ?? '—'}</b>{r.clicks != null ? ` click${r.clicks === 1 ? '' : 's'}` : ''}
  </span>);

/** The whole picture inside a square, never cropped. */
const Picture = ({ r, small = false }) => (
  <PostImg src={r.image} loading="lazy" className="w-full h-full object-contain">
    <span className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-400"><ImageIcon size={small ? 18 : 22} /><span className="text-11 text-center leading-tight">{r.image ? 'Picture not loading' : 'No picture'}</span></span></PostImg>);

const Status = ({ r, className = '' }) => <span className={`rounded-full px-2.5 py-0.5 text-11.5 font-semibold text-white ${lookOf(r.status).chip} ${className}`}>{lookOf(r.status).label}</span>;

const PictureButton = ({ r, on, small = false }) => (
  <button type="button" onClick={() => on.preview(r)} title="See how this post looks on Google" className={`block shrink-0 rounded-lg overflow-hidden bg-slate-100 ring-1 ring-slate-200 cursor-pointer ${small ? 'w-[72px] h-[72px]' : 'w-28 h-28 sm:w-36 sm:h-36'}`}><Picture r={r} small={small} /></button>);
const Labels = ({ r }) => <><Status r={r} /><span className="text-11.5 font-semibold capitalize text-slate-500">{r.type}</span></>;

/** Grid: a square picture beside the words, the same size on every card. */
function PostCard({ r, ctaNames, linked, busy, on }) {
  return (
    <article className="flex flex-col gap-3 rounded-xl bg-white ring-1 ring-slate-200 p-3 hover:shadow-md transition-shadow">
      <div className="flex gap-3.5">
        <PictureButton r={r} on={on} />
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2"><Labels r={r} /></div>
          <h3 className="text-14 font-semibold text-slate-900 line-clamp-2 leading-snug" title={r.heading}>{r.heading}</h3>
          <p className="text-12.5 text-slate-600 line-clamp-2" title={r.text}>{r.text}</p>
          <div className="mt-auto"><When r={r} /></div>
        </div>
      </div>
      <div className="flex items-center gap-3 text-12"><Cta r={r} ctaNames={ctaNames} /><Clicks r={r} /><PostIcons r={r} busy={busy} on={on} /></div>
      <div className="mt-auto"><PostActions r={r} linked={linked} busy={busy} on={on} /></div>
    </article>
  );
}

/** List: one post on a line. */
function PostRow({ r, ctaNames, linked, busy, on }) {
  return (
    <article className="flex flex-wrap items-center gap-x-4 gap-y-3 p-3 hover:bg-slate-50/60">
      <PictureButton r={r} on={on} small />
      <div className="flex-1 min-w-[180px] space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><Labels r={r} /><When r={r} /></div>
        <h3 className="text-14 font-semibold text-slate-900 line-clamp-1" title={r.heading}>{r.heading}</h3>
        <p className="text-12.5 text-slate-600 line-clamp-1" title={r.text}>{r.text}</p>
      </div>
      <div className="flex items-center gap-3 text-12"><Cta r={r} ctaNames={ctaNames} /><Clicks r={r} /></div>
      <div className="w-full lg:w-auto lg:min-w-[340px] flex flex-wrap items-center gap-1.5"><PostActions r={r} linked={linked} busy={busy} on={on} /><PostIcons r={r} busy={busy} on={on} /></div>
    </article>
  );
}

/** The posts of one profile: the figures, then each post as a card with what can be done with it. */
export default function GbpPostBoard({ rows, loading, loadError, error, pics, drawing, clicksNote, linked, busy, ctaNames, onNew, onAiDraft, onPictures, on }) {
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [view, setView] = useState(savedView);
  const show = (v) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private window */ } };
  const count = (s) => rows.filter(r => r.status === s).length;
  const counted = rows.filter(r => r.clicks != null);
  const next = rows.filter(r => r.status === 'scheduled' && r.when).sort((a, b) => time(a) - time(b))[0];
  const noPicture = rows.filter(r => r.status !== 'live' && !r.image).length;
  const pick = (id) => { setFilter(id); setShown(PAGE); };

  const needle = q.trim().toLowerCase();
  const list = rows
    .filter(r => (filter === 'all' || r.status === filter) && (!needle || `${r.heading} ${r.text || ''}`.toLowerCase().includes(needle)))
    .sort((a, b) => (filter === 'scheduled' ? time(a) - time(b) : time(b) - time(a)));
  const exportCsv = () => downloadCsv('google-posts', ['Heading', 'Text', 'Type', 'Status', 'Date', 'Button', 'Clicks'],
    list.map(r => [r.heading, r.text || '', r.type, lookOf(r.status).label, r.when ? fmtDateTime(r.when) : '', ctaNames[r.cta] || r.cta || '', r.clicks ?? '']));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-18 font-bold text-slate-900">Google posts</h2>
          <p className="text-12.5 text-slate-500">{next ? `Next post goes live ${fmtDateTime(next.when)}.` : 'Nothing is scheduled. Write a post or let AI draft one.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={ImageIcon} busy={drawing} disabled={drawing} title="Draws a picture for each draft that has none, from what that post says. Nothing is sent to Google." onClick={onPictures}>Pictures for drafts{noPicture ? ` (${noPicture})` : ''}</Button>
          <Button variant="ai" icon={Sparkles} busy={busy === 'draft'} onClick={onAiDraft}>AI draft</Button>
          <Button variant="primary" icon={Plus} onClick={onNew}>New post</Button>
        </div>
      </div>

      <ErrorNote>{error}</ErrorNote>
      {pics && <p className={`text-12.5 rounded-lg px-3 py-2 ring-1 ring-inset ${pics.error ? 'bg-rose-50 ring-rose-200 text-red-700' : 'bg-indigo-50 ring-indigo-200 text-slate-700'}`} role="status">{pics.error ? `Pictures stopped: ${pics.error}` : pics.left === 0 ? (pics.made ? `Done: ${pics.made} picture${pics.made === 1 ? '' : 's'} made. Open a draft's Edit to see or change it.` : 'Every draft already has a picture.') : `Drawing pictures… ${pics.made} made${pics.left != null ? `, ${pics.left} to go` : ''}. Each takes about half a minute.`}</p>}

      {!rows.length && loading ? <Card className="p-4">{loadError ? <ErrorNote>{loadError}</ErrorNote> : <SkList rows={4} thumb />}</Card> : (
        <>
          <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
            {Object.entries(LOOK).map(([id, L]) => (
              <Tile key={id} icon={L.icon} tone={L.tile} ring={L.ring} label={L.label} value={count(id)} hint={L.hint} pressed={filter === id} onClick={() => pick(filter === id ? 'all' : id)} />))}
            <Tile icon={MousePointerClick} tone="bg-sky-50 text-sky-600" label="Button clicks" value={counted.length ? counted.reduce((s, r) => s + r.clicks, 0) : '—'} hint={counted.length ? `From ${counted.length} counted post${counted.length === 1 ? '' : 's'}` : 'Not counted yet'} />
          </div>
          {clicksNote && <p className="text-12 text-amber-800">{clicksNote}</p>}

          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Which posts" className="flex flex-wrap gap-1.5">
              {[['all', 'All', rows.length], ...Object.entries(LOOK).map(([id, L]) => [id, L.label, count(id)])].map(([id, label, n]) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => pick(id)} className={`h-8 px-3 rounded-full text-12.5 font-semibold cursor-pointer ring-1 ring-inset ${filter === id ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>{label} <span className="opacity-60 tabular-nums">{n}</span></button>))}
            </div>
            <div className="sm:ml-auto flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Layout" className="inline-flex rounded-lg bg-slate-200/60 p-0.5">
                {[['grid', 'Grid', LayoutGrid], ['list', 'List', List]].map(([id, label, I]) => (
                  <button key={id} type="button" aria-pressed={view === id} onClick={() => show(id)} className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-12 font-semibold cursor-pointer ${view === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}><I size={14} />{label}</button>))}
              </div>
              <label className="relative block">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input className={`${inputCls} pl-8 w-52`} value={q} onChange={e => { setQ(e.target.value); setShown(PAGE); }} placeholder="Search posts" aria-label="Search posts" />
              </label>
              <Button icon={Download} disabled={!list.length} onClick={exportCsv} title="Download the posts shown, as a CSV file">Export</Button>
            </div>
          </div>

          {!list.length ? (
            <Card className="px-6 py-10 text-center">
              <span className="mx-auto w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 inline-flex items-center justify-center"><FileText size={20} /></span>
              <p className="mt-3 text-14 font-semibold text-slate-900">{rows.length ? 'No posts match' : 'No posts yet'}</p>
              <p className="text-12.5 text-slate-500 mt-1">{rows.length ? 'Choose another filter or clear the search.' : 'A new post each week keeps your profile active.'}</p>
              <div className="mt-3 flex justify-center gap-2">{rows.length
                ? <Button onClick={() => { setQ(''); pick('all'); }}>Show all posts</Button>
                : <><Button variant="ai" icon={Sparkles} busy={busy === 'draft'} onClick={onAiDraft}>AI draft</Button><Button variant="primary" icon={Plus} onClick={onNew}>New post</Button></>}</div>
            </Card>
          ) : view === 'list' ? (
            <div className="rounded-xl bg-white ring-1 ring-slate-200 divide-y divide-slate-100 overflow-hidden">
              {list.slice(0, shown).map(r => <PostRow key={r.key} r={r} ctaNames={ctaNames} linked={linked} busy={busy} on={on} />)}
            </div>
          ) : (
            <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,360px),1fr))]">
              {list.slice(0, shown).map(r => <PostCard key={r.key} r={r} ctaNames={ctaNames} linked={linked} busy={busy} on={on} />)}
            </div>
          )}
          {list.length > shown && <div className="text-center"><Button onClick={() => setShown(n => n + PAGE)}>Show more ({list.length - shown})</Button></div>}
        </>
      )}
    </div>
  );
}
