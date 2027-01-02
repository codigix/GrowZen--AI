import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, MessageCircle, RefreshCw } from 'lucide-react';
import { Button, ErrorNote, Modal, SkList, inputCls, useAction } from './SeoUi';
import { api } from './seoApi';

/** Take the missing photos with a phone: the private link as a QR code, on WhatsApp or copied. `info` comes from /photo-requests and is asked again while this is open. */
export function AskPhone({ b, info, error: loadError, reload, onClose, onArrived, toast }) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, error, run] = useAction();
  const box = useRef(null);
  const waiting = info ? info.types.reduce((n, t) => n + t.waiting, 0) : null;
  const start = useRef(null); // how many photos waited when this window was opened
  if (start.current == null && waiting != null) start.current = waiting;
  const arrived = waiting != null ? Math.max(0, waiting - start.current) : 0;

  useEffect(() => {
    let live = true;
    if (info?.link) QRCode.toDataURL(info.link, { width: 360, margin: 1 }).then(d => { if (live) setQr(d); }).catch(() => setQr(''));
    return () => { live = false; };
  }, [info?.link]);
  useEffect(() => { // a photo taken on the phone shows here without a reload
    const t = setInterval(() => { if (!document.hidden) reload(true); }, 5000);
    return () => clearInterval(t);
  }, [reload]);
  useEffect(() => { if (arrived) onArrived(); }, [arrived]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async () => {
    try { await navigator.clipboard.writeText(info.link); } catch { box.current?.select(); if (!document.execCommand('copy')) return toast('Select the link and copy it'); }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const renew = () => run('renew', async () => { await api(`/businesses/${b.id}/photo-requests/link`, { method: 'POST' }); await reload(true); toast('New link made. The old one no longer works.'); });

  return (
    <Modal open title={`Photos of ${b.name} with a phone`} onClose={onClose} width="max-w-xl" footer={<Button onClick={onClose}>Close</Button>}>
      {!info ? (loadError ? <ErrorNote>{loadError.message}</ErrorNote> : <SkList rows={3} avatar={false} />) : (
        <div className="space-y-4">
          <p className="text-13.5 text-slate-800">{info.missing.length ? <>Missing: <b>{info.missing.join(', ')}</b>.</> : 'Every type of photo is there. New ones are still welcome.'}</p>
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <div className="w-44 h-44 shrink-0 rounded-xl bg-white ring-1 ring-slate-200 flex items-center justify-center">{qr ? <img src={qr} alt="QR code of the photo link" className="w-40 h-40" /> : <span className="text-12 text-slate-500">QR code</span>}</div>
            <div className="min-w-0 flex-1 w-full space-y-2">
              <p className="text-13 text-slate-700">Scan it with your phone's camera, or send the link to whoever is at the place.</p>
              <div className="flex flex-wrap gap-2">
                <a href={`https://wa.me/?text=${encodeURIComponent(info.message)}`} target="_blank" rel="noreferrer noopener" className="inline-flex h-9 items-center gap-2 rounded bg-emerald-600 px-4 text-13 font-semibold text-white no-underline hover:bg-emerald-700"><MessageCircle size={14} />Send on WhatsApp</a>
                <Button icon={copied ? Check : Copy} onClick={copy}>{copied ? 'Copied' : 'Copy link'}</Button>
              </div>
              <input ref={box} readOnly value={info.link} aria-label="Photo link" onFocus={e => e.target.select()} className={`${inputCls} text-12 text-slate-600`} />
              <a href={info.link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline"><ExternalLink size={13} />See the page the phone shows</a>
            </div>
          </div>
          {!info.anywhere && <p className="rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-900 ring-1 ring-inset ring-amber-200">This link opens only on phones on the same Wi-Fi as this computer. On your live site it works anywhere.</p>}
          {arrived > 0 && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-13 font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">{arrived} photo{arrived === 1 ? '' : 's'} arrived. {arrived === 1 ? 'It waits' : 'They wait'} for your approval.</p>}
          <div className="border-t border-slate-100 pt-3 text-12 text-slate-500">
            <p>Whoever has the link can add photos for {info.days} days. Nothing goes to Google without your approval.</p>
            <button type="button" onClick={renew} disabled={Boolean(busy)} className="mt-1 inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline cursor-pointer disabled:opacity-50"><RefreshCw size={12} className={busy ? 'animate-spin' : ''} />Make a new link and stop this one</button>
          </div>
          <ErrorNote>{error}</ErrorNote>
        </div>)}
    </Modal>
  );
}

const CHOICES = [['PRODUCT', 'Products'], ['AT_WORK', 'At work'], ['EXTERIOR', 'Outside'], ['INTERIOR', 'Inside'], ['TEAMS', 'Team'], ['COVER', 'Cover photo'], ['PROFILE', 'Logo'], ['ADDITIONAL', 'Other']];
const AT_ONCE = 6;

/** The pictures on the business's own website: tick the ones that are really theirs, and they join the approval queue. With `onPick`, one is chosen for a post instead. */
export function FromWebsite({ b, onClose, onAdded, toast, onPick }) {
  const [page, setPage] = useState('');
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState([]); // addresses
  const [category, setCategory] = useState('PRODUCT');
  const [notes, setNotes] = useState([]);
  const [pages, setPages] = useState([]); // other pages of the website worth reading, as found on the ones read so far
  const [shown, setShown] = useState(''); // '' is the home page
  const [extra, setExtra] = useState(false); // also the logos, drawings and screenshots
  const [busy, error, run] = useAction();
  const one = Boolean(onPick) || category === 'COVER' || category === 'PROFILE'; // a profile has one of each
  const most = one ? 1 : AT_ONCE;

  const get = (other) => api(`/businesses/${b.id}/photo-requests/website${other ? `?page=${encodeURIComponent(other)}` : ''}`, { timeout: 150000 });
  const read = (other) => run('read', async () => {
    setPicked([]);
    setNotes([]);
    setExtra(false);
    const next = await get(other);
    setData(next);
    setShown(other);
    setPages(old => [...old, ...next.pages.filter(p => !old.some(o => o.path === p.path))].slice(0, 6));
  });
  useEffect(() => { read(''); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (url) => setPicked(l => {
    if (l.includes(url)) return l.filter(x => x !== url);
    if (most === 1) return [url];
    if (l.length >= most) { toast(`Up to ${most} at a time`); return l; }
    return [...l, url];
  });
  const choose = (next) => { setCategory(next); if (next === 'COVER' || next === 'PROFILE') setPicked(l => l.slice(0, 1)); };
  const add = () => run('add', async () => {
    const pictures = picked.map(url => ({ url, name: (data.pictures.find(p => p.url === url)?.alt || '').slice(0, 200) }));
    const out = await api(`/businesses/${b.id}/photo-requests/website`, { method: 'POST', body: { category, pictures }, timeout: 180000 });
    if (out.added.length) {
      toast(`${out.added.length} picture${out.added.length === 1 ? ' is' : 's are'} waiting for your approval`);
      onAdded();
    }
    if (!out.errors.length) return onClose();
    setNotes(out.errors);
    setData(await get(shown)); // what was added is marked
    setPicked([]);
    return undefined;
  });

  const all = extra || category === 'PROFILE'; // a logo is what one looks for under Logo
  const list = (data?.pictures || []).filter(p => all || !p.drawn || picked.includes(p.url));
  const aside = (data?.pictures.length || 0) - list.length;
  const left = data?.left_out;
  const skipped = left ? [[left.stock, 'stock picture'], [left.small, 'small picture'], [left.unread, 'picture that did not load', 'pictures that did not load']].filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many || `${one}s`}`).join(', ') : '';
  return (
    <Modal open title={`Pictures from ${b.name}'s website`} onClose={busy === 'add' ? () => {} : onClose} width="max-w-3xl"
      footer={<><span className="mr-auto self-center text-12.5 text-slate-500">{onPick ? 'Choose one photo' : picked.length ? `${picked.length} ticked` : 'Tick the pictures that are your own'}</span><Button onClick={onClose} disabled={busy === 'add'}>Close</Button><Button variant="primary" busy={busy === 'add'} disabled={!picked.length || Boolean(busy)} onClick={onPick ? () => onPick(picked[0]) : add}>{onPick ? 'Use this photo' : `Add ${picked.length || ''} for approval`}</Button></>}>
      <div className="space-y-4">
        <p className="text-13 text-slate-700">{onPick ? 'The words of the post are set beside the photo you choose.' : 'Tick only pictures of your own products, work and place: Google removes pictures that are not real.'}</p>
        <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); read(page.trim()); }}>
          <label className="min-w-0 basis-full sm:basis-0 sm:flex-1 text-12 font-semibold text-slate-600">Another page of your website
            <input className={`${inputCls} mt-1 w-full font-normal`} value={page} onChange={e => setPage(e.target.value)} placeholder="/collections" />
          </label>
          <Button type="submit" busy={busy === 'read'} disabled={Boolean(busy)}>Read page</Button>
          {!onPick && <label className="text-12 font-semibold text-slate-600">What they show
            <select className={`${inputCls} mt-1 block !w-40 font-normal`} value={category} onChange={e => choose(e.target.value)}>{CHOICES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          </label>}
        </form>
        {(pages.length > 0 || shown) && (
          <div className="flex flex-wrap items-center gap-1.5 text-12.5">
            <span className="text-slate-500">Read another page:</span>
            {[...(shown ? [{ path: '', label: 'Home page' }] : []), ...pages.filter(p => p.path !== shown)].map(p => (
              <button key={p.path} type="button" disabled={Boolean(busy)} onClick={() => { setPage(p.path); read(p.path); }} className="h-7 rounded-full bg-white px-3 font-semibold text-indigo-700 ring-1 ring-inset ring-slate-200 hover:bg-indigo-50 cursor-pointer disabled:opacity-50">{p.label}</button>))}
          </div>)}
        <ErrorNote>{error}</ErrorNote>
        {notes.length > 0 && <ul role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-900 ring-1 ring-inset ring-amber-200">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        {busy === 'read' && <div role="status"><p className="mb-2 text-13 text-slate-600">Reading your website. This can take up to a minute.</p><SkList rows={3} thumb /></div>}
        {busy !== 'read' && data && (
          <>
            {list.length === 0 && <p className="py-6 text-center text-13 text-slate-500">{aside ? 'No photo found on this page.' : 'No picture on this page is big enough.'} Try another page, such as your products or gallery page.</p>}
            <ul className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {list.map(p => { const on = picked.includes(p.url); return (
                <li key={p.url}>
                  <button type="button" aria-pressed={on} disabled={p.added && !onPick} onClick={() => toggle(p.url)} title={p.alt || undefined}
                    className={`relative block w-full aspect-square overflow-hidden rounded-xl bg-slate-100 ring-2 cursor-pointer disabled:cursor-default ${on ? 'ring-indigo-500' : 'ring-transparent hover:ring-slate-300'}`}>
                    <img src={p.url} alt={p.alt || 'Picture from the website'} loading="lazy" referrerPolicy="no-referrer" className={`w-full h-full object-cover ${p.added && !onPick ? 'opacity-40' : ''}`} />
                    {on && <span className="absolute right-1.5 top-1.5 w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center"><Check size={14} /></span>}
                    <span className="absolute left-1.5 bottom-1.5 rounded-full bg-slate-900/70 px-2 py-0.5 text-11 font-semibold text-white">{p.added && !onPick ? 'Already added' : `${p.width}×${p.height}`}</span>
                  </button>
                </li>); })}
            </ul>
            {aside > 0 && <button type="button" onClick={() => setExtra(true)} className="text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">Also show {aside} logo{aside === 1 ? '' : 's'}, drawing{aside === 1 ? '' : 's'} or screenshot{aside === 1 ? '' : 's'}</button>}
            <p className="text-12 text-slate-500 break-words">Read from {data.page}.{skipped && ` Left out: ${skipped}.`}</p>
          </>)}
      </div>
    </Modal>
  );
}
