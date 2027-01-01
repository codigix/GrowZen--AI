import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, Check, ChevronLeft, ChevronRight, ExternalLink, Globe, Image as ImageIcon, Link2, Loader2, Play, Plus, Save, Send, Smartphone, Trash2, Upload, Video, X } from 'lucide-react';
import { Button, ErrorNote, Field, Modal, SkList, Tabs, inputCls, refreshBusinesses, useAction, useDoubleConfirm } from './SeoUi';
import { AutopilotPanel } from './AutopilotPanels';
import { AskPhone, FromWebsite } from './PhotoAsk';
import { isLinked, readBase64 } from './GbpEditors';
import { api, useApi, fmtDate } from './seoApi';

// Google's photo types, in the order a profile needs them: name, what to photograph.
const TYPES = [
  ['PROFILE', 'Logo', 'Your logo on a plain background'],
  ['COVER', 'Cover photo', 'The one picture that shows the business best'],
  ['EXTERIOR', 'Outside', 'The entrance and sign, as seen from the road'],
  ['INTERIOR', 'Inside', 'The room or shop customers walk into'],
  ['PRODUCT', 'Products', 'What you sell or rent, one at a time'],
  ['AT_WORK', 'At work', 'Your team serving a customer'],
  ['TEAMS', 'Team', 'The people customers will meet'],
  ['ADDITIONAL', 'Other', 'Anything else worth showing']
];
const TYPE_NAME = { ...Object.fromEntries(TYPES.map(([id, name]) => [id, name])), LOGO: 'Logo', CATEGORY_UNSPECIFIED: 'Other' };
const nameOf = (m) => TYPE_NAME[m.category] || (m.type === 'VIDEO' ? 'Video' : 'Other');
const isVideo = (m) => m.type === 'VIDEO';
const newest = (a, b) => new Date(b.created || 0) - new Date(a.created || 0);
const GOAL = 10;
const MAX_FILES = 6;
const MB = 1024 * 1024;

/** Google's thumbnail, then the full picture, then a plain tile. */
function Thumb({ m, contain = false }) {
  const sources = (contain ? [m.url, m.thumb] : [m.thumb, m.url]).filter(Boolean);
  const [i, setI] = useState(0);
  if (i >= sources.length) return <span className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-400 text-11 text-center px-2"><ImageIcon size={18} />Preview not available</span>;
  return <img src={sources[i]} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setI(n => n + 1)} className={`w-full h-full ${contain ? 'object-contain' : 'object-cover'}`} />;
}

function Tile({ m, onOpen, onDelete, deleting }) {
  return (
    <div className="group relative aspect-square rounded-xl overflow-hidden bg-slate-100 ring-1 ring-slate-200">
      <button type="button" onClick={onOpen} aria-label={`Open ${m.mine ? nameOf(m).toLowerCase() : 'customer'} ${isVideo(m) ? 'video' : 'photo'}`} className="block w-full h-full cursor-pointer"><Thumb m={m} /></button>
      {isVideo(m) && <span className="pointer-events-none absolute inset-0 flex items-center justify-center"><span className="w-10 h-10 rounded-full bg-slate-900/70 text-white flex items-center justify-center"><Play size={18} className="ml-0.5" /></span></span>}
      <span className="pointer-events-none absolute left-2 bottom-2 max-w-[85%] truncate rounded-full bg-slate-900/70 px-2 py-0.5 text-11 font-semibold text-white">{m.mine ? nameOf(m) : m.by || 'Customer'}</span>
      {onDelete && <button type="button" aria-label={isVideo(m) ? 'Delete video' : 'Delete photo'} title="Delete this from Google" onClick={onDelete} className="absolute right-2 top-2 w-8 h-8 rounded-full bg-white/95 shadow text-slate-600 hover:text-rose-600 flex items-center justify-center cursor-pointer lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 transition-opacity">{deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}</button>}
    </div>
  );
}

/** One photo or video, large, with the next and the previous one a key away. */
function Viewer({ list, at, setAt, onDelete }) {
  const m = at == null ? null : list[at];
  const step = (n) => setAt(i => (i + n + list.length) % list.length);
  useEffect(() => {
    if (!m) return undefined;
    const key = (e) => { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [m, list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return null;
  return (
    <Modal open title={m.mine ? nameOf(m) : `Photo by ${m.by || 'a customer'}`} onClose={() => setAt(null)} width="max-w-3xl"
      footer={<>
        {m.url && <a href={m.url} target="_blank" rel="noreferrer noopener" className="mr-auto inline-flex items-center gap-1.5 text-13 font-semibold text-indigo-600 hover:underline"><ExternalLink size={14} />Open full size</a>}
        {m.mine && <Button icon={Trash2} onClick={() => onDelete(m)}>Delete from Google</Button>}
      </>}>
      <div className="relative h-[56vh] rounded-lg bg-slate-100 overflow-hidden">
        {isVideo(m) && m.url ? <video key={m.id} controls playsInline poster={m.thumb || undefined} src={m.url} className="w-full h-full object-contain bg-slate-900" /> : <Thumb key={m.id} m={m} contain />}
        {list.length > 1 && [[-1, ChevronLeft, 'Previous', 'left-2'], [1, ChevronRight, 'Next', 'right-2']].map(([n, I, label, side]) => (
          <button key={label} type="button" aria-label={label} onClick={() => step(n)} className={`absolute top-1/2 -translate-y-1/2 ${side} w-9 h-9 rounded-full bg-white/95 shadow text-slate-700 hover:text-indigo-600 flex items-center justify-center cursor-pointer`}><I size={18} /></button>))}
      </div>
      <p className="mt-3 text-12.5 text-slate-500">{[m.created && `Added ${fmtDate(m.created)}`, m.views > 0 && `${m.views.toLocaleString('en-IN')} views`, `${at + 1} of ${list.length}`].filter(Boolean).join(' · ')}</p>
    </Modal>
  );
}

const problemOf = (f, later) => {
  const video = f.type.startsWith('video/');
  if (!video && !/^image\/(jpeg|png)$/.test(f.type)) return 'Use a JPG or PNG photo, or an MP4 video.';
  if (video && f.type !== 'video/mp4') return 'Videos must be MP4 files.';
  if (video && later) return 'A video cannot be scheduled: choose Send now.';
  if (f.size > 25 * MB) return `Over 25 MB: make the ${video ? 'video' : 'photo'} smaller first.`;
  return '';
};
const readDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(file); });

let picked = 0;
const asItems = (list) => [...list].map(file => ({ id: ++picked, file, error: '' }));

function Preview({ file }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!file.type.startsWith('image/')) return undefined;
    const u = URL.createObjectURL(file);
    setSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return src ? <img src={src} alt={file.name} className="w-full h-full object-cover" /> : <span className="w-full h-full flex items-center justify-center text-slate-400">{file.type.startsWith('image/') ? <ImageIcon size={22} /> : <Video size={22} />}</span>;
}

/** Choose photos, say what they show and when they go: nothing is sent until the button at the bottom is pressed. */
function AddPhotos({ b, type: firstType, files: firstFiles, later: startLater = false, onClose, onSent, toast }) {
  const [type, setType] = useState(firstType || 'EXTERIOR');
  const [later, setLater] = useState(startLater);
  const [files, setFiles] = useState(() => asItems(firstFiles || []).slice(0, MAX_FILES)); // { id, file, error }
  const [url, setUrl] = useState('');
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, error, run, setError] = useAction();
  const input = useRef(null);
  const single = type === 'PROFILE' || type === 'COVER'; // a profile has one of each
  const add = (chosen) => {
    const next = asItems(chosen);
    setError('');
    setFiles(l => (single ? next.slice(0, 1) : [...l, ...next].slice(0, MAX_FILES)));
  };
  const chooseType = (id) => { setType(id); if (id === 'PROFILE' || id === 'COVER') setFiles(l => l.slice(0, 1)); };
  const link = url.trim();
  const linkOk = /^https?:\/\/\S+$/.test(link);
  const bad = files.some(f => problemOf(f.file, later));
  const count = files.length;

  const send = () => run('send', async () => {
    const failed = [];
    let sent = 0;
    setProgress(0);
    for (const f of files) { // one by one: a photo Google refuses does not stop the others
      try {
        if (later) {
          const out = await api(`/businesses/${b.id}/autopilot/photos`, { method: 'POST', body: { files: [{ name: f.file.name, data: await readDataUrl(f.file), category: type }] }, timeout: 180000 });
          if (!out.added?.length) throw new Error((out.errors || []).join(' ') || 'The photo was not scheduled.');
        } else await api(`/businesses/${b.id}/gbp/media`, { method: 'POST', body: { category: type, data_base64: await readBase64(f.file), content_type: f.file.type || 'image/jpeg' }, timeout: 180000 });
        sent += 1;
      } catch (e) { failed.push({ ...f, error: e.message || 'Not sent.' }); }
      setProgress(n => n + 1);
    }
    if (!later && linkOk) {
      try { await api(`/businesses/${b.id}/gbp/media`, { method: 'POST', body: { category: type, url: link } }); sent += 1; setUrl(''); }
      catch (e) { failed.push(null); setFiles(failed.filter(Boolean)); if (sent) onSent(later, false); throw e; }
    }
    if (sent) toast(later ? `${sent} photo${sent === 1 ? '' : 's'} scheduled: approve ${sent === 1 ? 'it' : 'them'} to send ${sent === 1 ? 'it' : 'them'} to Google` : `${sent} sent to your Google Business Profile. Google may check ${sent === 1 ? 'it' : 'them'} before showing ${sent === 1 ? 'it' : 'them'}.`);
    setFiles(failed);
    if (sent) onSent(later, !failed.length);
  });

  const total = count + (!later && linkOk ? 1 : 0);
  return (
    <Modal open title="Add photos" onClose={busy ? () => {} : onClose} width="max-w-2xl"
      footer={<><Button disabled={Boolean(busy)} onClick={onClose}>Cancel</Button><Button variant="primary" icon={later ? CalendarClock : Send} busy={busy === 'send'} disabled={!total || bad} onClick={send}>{busy ? `Sending ${Math.min(progress + 1, Math.max(count, 1))} of ${Math.max(count, 1)}…` : later ? `Schedule${count ? ` ${count}` : ''}` : `Send${total ? ` ${total}` : ''} to Google`}</Button></>}>
      <div className="space-y-5">
        <div>
          <div className="mb-2 text-13 font-semibold text-slate-800">What does it show?</div>
          <div role="radiogroup" aria-label="Photo type" className="flex flex-wrap gap-1.5">
            {TYPES.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={type === id} onClick={() => chooseType(id)} className={`h-8 rounded-full px-3 text-12.5 font-semibold ring-1 ring-inset cursor-pointer ${type === id ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>{name}</button>)}
          </div>
          <p className="mt-1.5 text-12 text-slate-500">{TYPES.find(t => t[0] === type)[2]}.</p>
        </div>

        <div>
          <input ref={input} type="file" multiple={!single} accept={later ? 'image/jpeg,image/png' : 'image/jpeg,image/png,video/mp4'} className="hidden" onChange={e => { add(e.target.files || []); e.target.value = ''; }} />
          <button type="button" onClick={() => input.current?.click()} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); add(e.dataTransfer?.files || []); }}
            className={`w-full rounded-xl border-2 border-dashed px-4 py-7 text-center cursor-pointer transition-colors ${over ? 'border-indigo-400 bg-indigo-50' : 'border-slate-300 bg-slate-50 hover:border-indigo-300'}`}>
            <Upload size={22} className="mx-auto text-indigo-500" />
            <span className="mt-2 block text-13 font-semibold text-slate-800">Drop {single ? 'a photo' : 'photos'} here, or click to choose</span>
            <span className="mt-0.5 block text-12 text-slate-500">JPG or PNG, at least 250 × 250 px{later ? '' : ', or an MP4 video up to 30 seconds'}. Up to 25 MB each{single ? '' : `, ${MAX_FILES} at a time`}.</span>
          </button>
          {files.length > 0 && (
            <ul className="mt-3 grid grid-cols-3 sm:grid-cols-6 gap-2">
              {files.map(f => { const wrong = f.error || problemOf(f.file, later); return (
                <li key={f.id} className="min-w-0">
                  <div className={`relative aspect-square rounded-lg overflow-hidden bg-slate-100 ring-1 ${wrong ? 'ring-rose-400' : 'ring-slate-200'}`}>
                    <Preview file={f.file} />
                    <button type="button" disabled={Boolean(busy)} aria-label={`Remove ${f.file.name}`} onClick={() => setFiles(l => l.filter(x => x.id !== f.id))} className="absolute right-1 top-1 w-6 h-6 rounded-full bg-white/95 shadow text-slate-600 hover:text-rose-600 flex items-center justify-center cursor-pointer"><X size={13} /></button>
                  </div>
                  {wrong && <p className="mt-1 text-11 leading-tight text-rose-700">{wrong}</p>}
                </li>); })}
            </ul>)}
        </div>

        <div>
          <div className="mb-2 text-13 font-semibold text-slate-800">When should it go to Google?</div>
          <div role="radiogroup" aria-label="When to send" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {[[false, 'Send now', 'Goes to your profile as soon as you press Send.'], [true, 'Schedule', 'Gets the next free photo day and waits for your approval.']].map(([v, name, hint]) => (
              <button key={name} type="button" role="radio" aria-checked={later === v} onClick={() => setLater(v)} className={`rounded-lg px-3 py-2.5 text-left ring-1 ring-inset cursor-pointer ${later === v ? 'bg-indigo-50 ring-indigo-400' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}>
                <span className="block text-13 font-semibold text-slate-900">{name}</span><span className="block text-12 text-slate-500">{hint}</span>
              </button>))}
          </div>
        </div>

        {!later && (
          <details className="text-13">
            <summary className="cursor-pointer font-semibold text-indigo-600"><Link2 size={13} className="mr-1 inline" />Use an image link instead</summary>
            <input className={`${inputCls} mt-2 w-full`} placeholder="https://… (a public picture)" value={url} onChange={e => setUrl(e.target.value)} aria-label="Public image link" />
          </details>)}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

/** The logo and cover addresses, for a project whose profile is not linked to Google yet. */
function LogoAndCover({ b, toast }) {
  const [cover, setCover] = useState(b.cover_photo || '');
  const [logo, setLogo] = useState(b.logo || '');
  const [busy, error, run] = useAction();
  const save = () => run('save', async () => { await api(`/businesses/${b.id}`, { method: 'PATCH', body: { cover_photo: cover || null, logo: logo || null } }); await refreshBusinesses(); toast('Saved'); });
  return (
    <section className="max-w-xl rounded-xl bg-white p-5 ring-1 ring-slate-200 space-y-3">
      <div><h2 className="text-15 font-bold text-slate-900">Logo and cover photo</h2><p className="text-12.5 text-slate-500">Connect this project's Google account to manage its photos here. Until then you can keep the logo and cover addresses.</p></div>
      <Field label="Cover photo URL"><input className={inputCls} value={cover} onChange={e => setCover(e.target.value)} placeholder="https://" /></Field>
      <Field label="Logo URL"><input className={inputCls} value={logo} onChange={e => setLogo(e.target.value)} placeholder="https://" /></Field>
      <ErrorNote>{error}</ErrorNote>
      <Button variant="primary" icon={Save} busy={busy === 'save'} onClick={save}>Save</Button>
    </section>
  );
}

/** Photos of one profile. `compact` is the side panel on the overview: the gallery and the upload only. */
export default function GbpPhotos({ b, toast, compact = false }) {
  const linked = isLinked(b);
  const live = useApi(linked ? `/businesses/${b.id}/gbp/live` : null);
  const auto = useApi(linked && !compact ? `/businesses/${b.id}/autopilot` : null);
  const [tab, setTab] = useState('google'); // google | schedule
  const [show, setShow] = useState('all');
  const [adding, setAdding] = useState(null); // { type, files }
  const [at, setAt] = useState(null);
  const [round, setRound] = useState(0); // a new photo was scheduled: the scheduler reads its list again
  const [over, setOver] = useState(false);
  const [busy, error, run] = useAction();
  const [ask, confirmNode] = useDoubleConfirm();
  const asked = useApi(linked && !compact ? `/businesses/${b.id}/photo-requests` : null); // what is missing, and the phone link
  const [help, setHelp] = useState(''); // '' | 'phone' | 'web'
  const [params, setParams] = useSearchParams();
  useEffect(() => { // ?ask=1: from the automation page or its reminder
    if (compact || !params.get('ask')) return;
    setHelp('phone');
    setParams(p => { const n = new URLSearchParams(p); n.delete('ask'); return n; }, { replace: true });
  }, [compact, params, setParams]);

  const mine = useMemo(() => (live.data?.live?.media || []).map(m => ({ ...m, mine: true })).sort(newest), [live.data]);
  const customers = useMemo(() => [...(live.data?.live?.customer_media || [])].sort(newest), [live.data]);
  if (!linked) return <LogoAndCover b={b} toast={toast} />;
  if (!live.data) return live.error ? <ErrorNote>{live.error.message}</ErrorNote> : <SkList rows={5} thumb />;

  const photos = mine.filter(m => !isVideo(m)), videos = mine.filter(isVideo);
  const statusOf = Object.fromEntries((asked.data?.types || []).map(t => [t.key, t.status]));
  const has = (id) => photos.some(m => m.category === id) || (id === 'PROFILE' && (Boolean(b.logo) || photos.some(m => m.category === 'LOGO'))) || (id === 'COVER' && Boolean(b.cover_photo)) || statusOf[id] === 'google';
  const needed = TYPES.filter(([id]) => id !== 'ADDITIONAL');
  const covered = needed.filter(([id]) => has(id)).length;
  const lists = { all: mine, photos, videos, customers };
  const list = lists[show];
  const picItems = (l) => (l || []).filter(i => i.kind === 'gbp_photo').length;
  const waiting = picItems(auto.data?.inbox), failed = picItems(auto.data?.failed), queued = picItems(auto.data?.scheduled);
  const partError = live.data.live?.errors?.media;

  const refresh = async () => { try { await api(`/businesses/${b.id}/sync`, { method: 'POST' }); } catch { /* the list still reloads */ } live.reload(true); await refreshBusinesses(); };
  const sent = (later, close) => {
    if (close) setAdding(null);
    if (later) { auto.reload(true); asked.reload(true); setRound(n => n + 1); if (close && !compact) setTab('schedule'); } else refresh().then(() => asked.reload(true));
  };
  const photoAdded = () => { auto.reload(true); asked.reload(true); setRound(n => n + 1); }; // a photo joined the approval queue from the phone or the website
  const del = (m) => ask({
    what: isVideo(m) ? 'this video' : `this ${nameOf(m).toLowerCase()} photo`, effect: 'It is removed from your Google Business Profile and can no longer be shown on Google Search or Maps.',
    onConfirm: () => run(`d${m.id}`, async () => { await api(`/businesses/${b.id}/gbp/media?name=${encodeURIComponent(m.id)}`, { method: 'DELETE' }); setAt(null); toast('Deleted from your Google Business Profile'); live.reload(true); await refreshBusinesses(); })
  });
  const change = (id) => { setTab(id); if (id === 'google') live.reload(true); auto.reload(true); asked.reload(true); };

  const gallery = (
    <section aria-label="Photos on Google" onDragOver={e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={e => { const f = [...(e.dataTransfer?.files || [])]; if (f.length) { e.preventDefault(); setOver(false); setAdding({ files: f }); } }}
      className={`rounded-xl bg-white p-4 sm:p-5 ring-1 ${over ? 'ring-2 ring-indigo-400 bg-indigo-50/40' : 'ring-slate-200'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Which photos" className="flex flex-wrap gap-1.5">
          {[['all', 'All'], ['photos', 'Photos'], ['videos', 'Videos'], ['customers', 'From customers']].map(([id, name]) => (
            <button key={id} type="button" aria-pressed={show === id} onClick={() => { setShow(id); setAt(null); }} className={`h-8 rounded-full px-3 text-12.5 font-semibold ring-1 ring-inset cursor-pointer ${show === id ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>{name} <span className="opacity-60 tabular-nums">{lists[id].length}</span></button>))}
        </div>
        <Button className="ml-auto" variant="primary" icon={Plus} onClick={() => setAdding({})}>Add photos</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {partError && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-800 ring-1 ring-inset ring-amber-200">Google did not give the photo list this time: {partError}</p>}
      {show === 'customers' && <p className="mt-3 text-12.5 text-slate-500">Added by people who visited. You cannot change these; report a wrong one on Google Maps.</p>}
      <div className={`mt-4 grid gap-3 ${compact ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5'}`}>
        {list.map((m, i) => <Tile key={m.id} m={m} onOpen={() => setAt(i)} onDelete={m.mine ? () => del(m) : null} deleting={busy === `d${m.id}`} />)}
        {show !== 'customers' && (
          <button type="button" onClick={() => setAdding({})} className="aspect-square rounded-xl border-2 border-dashed border-slate-300 text-slate-500 hover:border-indigo-400 hover:text-indigo-600 hover:bg-indigo-50/40 flex flex-col items-center justify-center gap-1.5 text-center px-3 cursor-pointer">
            <Upload size={20} /><span className="text-12.5 font-semibold">Add photos</span><span className="hidden sm:block text-11.5 text-slate-400">or drop them here</span>
          </button>)}
      </div>
      {show === 'customers' && !list.length && <p className="py-8 text-center text-13 text-slate-500">No customer has added a photo yet.</p>}
    </section>);

  return (
    <div className="space-y-4">
      {confirmNode}
      {!compact && <Tabs value={tab} onChange={change} tabs={[{ id: 'google', label: `On Google (${mine.length})` }, { id: 'schedule', label: `Schedule and approvals${waiting + queued + failed ? ` (${waiting + queued + failed})` : ''}` }]} />}
      {!compact && tab === 'schedule' ? (
        <>
          <AutopilotPanel key={round} bid={b.id} feature="photos" onChanged={() => { auto.reload(true); asked.reload(true); }} />
          {auto.data && waiting + queued + failed === 0 ? (
            <div className="rounded-xl bg-white px-6 py-10 text-center ring-1 ring-slate-200">
              <CalendarClock size={26} className="mx-auto text-slate-300" />
              <p className="mt-2 text-14 font-bold text-slate-900">No photos scheduled</p>
              <p className="text-12.5 text-slate-500">Add a few at once and spread them over the coming weeks.</p>
              <Button className="mt-3" variant="primary" icon={Plus} onClick={() => setAdding({ later: true })}>Schedule photos</Button>
            </div>
          ) : <Button icon={Plus} onClick={() => setAdding({ later: true })}>Schedule more photos</Button>}
        </>
      ) : (
        <>
          {!compact && (waiting > 0 || failed > 0) && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-2.5 ring-1 ring-inset ring-amber-200">
              <span className="flex-1 min-w-[200px] text-13 text-amber-900">{[waiting > 0 && `${waiting} photo${waiting === 1 ? ' waits' : 's wait'} for your approval`, failed > 0 && `${failed} could not be sent`].filter(Boolean).join(' · ')}</span>
              <Button size="sm" onClick={() => change('schedule')}>Review</Button>
            </div>)}
          {compact ? gallery : (
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
              {gallery}
              <aside aria-label="Photo checklist" className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
                <h2 className="text-15 font-bold text-slate-900">Photo checklist</h2>
                <div className="mt-3 flex items-baseline justify-between text-12.5"><span className="font-semibold text-slate-700">{photos.length} of {GOAL} photos</span><span className="text-slate-500">{photos.length >= GOAL ? 'Goal reached' : `${GOAL - photos.length} to go`}</span></div>
                <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${photos.length >= GOAL ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${Math.min(100, (photos.length / GOAL) * 100)}%` }} /></div>
                <div className="mt-4 mb-1 text-12 font-semibold text-slate-500">{covered} of {needed.length} types covered</div>
                <ul className="divide-y divide-slate-100">
                  {needed.map(([id, name, hint]) => { const ok = has(id); return (
                    <li key={id} className="flex items-center gap-2.5 py-2">
                      <span className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center ${ok ? 'bg-emerald-100 text-emerald-700' : 'ring-1 ring-inset ring-slate-300'}`}>{ok && <Check size={12} />}</span>
                      <span className="min-w-0 flex-1"><span className={`block text-13 font-semibold ${ok ? 'text-slate-500' : 'text-slate-900'}`}>{name}</span>{!ok && <span className="block text-11.5 text-slate-500 leading-tight">{hint}</span>}</span>
                      {!ok && (statusOf[id] === 'waiting'
                        ? <button type="button" onClick={() => change('schedule')} className="shrink-0 rounded-md px-2 py-1 text-12 font-semibold text-amber-700 hover:bg-amber-50 cursor-pointer">Waiting</button>
                        : <button type="button" aria-label={`Add ${name.toLowerCase()}`} onClick={() => setAdding({ type: id })} className="shrink-0 rounded-md px-2 py-1 text-12.5 font-semibold text-indigo-600 hover:bg-indigo-50 cursor-pointer">Add</button>)}
                    </li>); })}
                </ul>
                <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3">
                  <Button variant="primary" icon={Smartphone} onClick={() => setHelp('phone')}>Take them with a phone</Button>
                  <Button icon={Globe} disabled={!b.website} onClick={() => setHelp('web')}>Pick from your website</Button>
                </div>
                <p className="mt-3 text-12 text-slate-500">Use real photos of your own place and work. Avoid stock pictures, and pictures covered with text.</p>
              </aside>
            </div>)}
        </>
      )}
      <Viewer list={list} at={at} setAt={setAt} onDelete={del} />
      {adding && <AddPhotos b={b} type={adding.type} files={adding.files} later={adding.later} toast={toast} onClose={() => setAdding(null)} onSent={sent} />}
      {help === 'phone' && <AskPhone b={b} info={asked.data} error={asked.error} reload={asked.reload} toast={toast} onClose={() => setHelp('')} onArrived={photoAdded} />}
      {help === 'web' && <FromWebsite b={b} toast={toast} onClose={() => setHelp('')} onAdded={photoAdded} />}
    </div>
  );
}
