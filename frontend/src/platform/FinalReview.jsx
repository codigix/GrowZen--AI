import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Maximize2, PenLine, RefreshCw, Send, XCircle } from 'lucide-react';
import { Button } from './SeoUi';
import { api } from './seoApi';

// desktop has no width of its own: the page is as wide as the space it gets, like a browser window
export const DEVICES = [['desktop', 'Desktop', 0], ['laptop', 'Laptop', 1280], ['tablet', 'Tablet', 820], ['mobile', 'Mobile', 390]];
export const widthOf = (device) => DEVICES.find(d => d[0] === device)?.[2] || 0;
const MIN_DESKTOP = 1280;

/** The website's page as a browser window shows it: `width` pixels wide, or as wide as the space (0). It is scaled down only when the space is narrower.
 *  Links open in a new tab; scripts never run in it. */
export function ScaledSiteFrame({ html, width = 0, room = 150 }) {
  const box = useRef(null);
  const [w, setW] = useState(0);
  const [screenH, setScreenH] = useState(window.innerHeight);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    const resized = () => { setScreenH(window.innerHeight); setFull(document.fullscreenElement === el); };
    ro.observe(el);
    window.addEventListener('resize', resized);
    document.addEventListener('fullscreenchange', resized);
    return () => { ro.disconnect(); window.removeEventListener('resize', resized); document.removeEventListener('fullscreenchange', resized); };
  }, []);
  const page = width || Math.max(MIN_DESKTOP, w);
  const scale = w ? Math.min(1, w / page) : 1;
  const height = full ? screenH : Math.max(420, screenH - room);
  return (
    <div ref={box} className="group relative w-full flex justify-center bg-slate-100" data-testid="site-frame">
      {!full && <button type="button" onClick={() => box.current?.requestFullscreen?.()} title="Full screen (Esc closes it)" aria-label="Full screen"
        className="absolute bottom-3 left-3 z-10 h-9 px-3 rounded-lg bg-slate-900/80 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-900"><Maximize2 size={14} /> Full screen</button>}
      <div className="overflow-hidden bg-white" style={{ width: page * scale, height }}>
        <iframe title="Preview in your website's design" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={html}
          style={{ width: page, height: height / scale, transform: `scale(${scale})`, transformOrigin: '0 0', border: 0, background: '#fff', display: 'block', maxWidth: 'none' }} />
      </div>
    </div>
  );
}

const pause = (ms) => new Promise(r => { setTimeout(r, ms); });

/** Publish one article now, on the destination that was reviewed. Resolves to { url, article, steps } once the website has it. */
export async function publishReviewed(b, articleId, destination, version) {
  const base = `/businesses/${b.id}`;
  if (destination !== 'html') {
    return api(`${base}/articles/${articleId}/${destination === 'react' ? 'publish-react' : 'publish'}`, { method: 'POST', timeout: 180000, body: { mode: 'publish', reviewed_version: version } });
  }
  let p = await api(`${base}/html-site/articles/${articleId}/publish`, { method: 'POST', body: { reviewed_version: version } });  // uploaded and checked in the background
  const end = Date.now() + 10 * 60000;
  while (['publishing', 'uploading', 'deploying'].includes(p.status) && Date.now() < end) {
    await pause(4000);
    p = await api(`${base}/html-site/articles/${articleId}`);
  }
  if (p.status !== 'published') throw new Error(p.error || p.detail || 'The website did not confirm the article yet. Check its status in a few minutes before publishing again.');
  return { url: p.url, steps: p.steps };
}

/** The last step before a blog goes live: the saved article in the chosen website's design. "Back to Edit" changes nothing; "Confirm" sends exactly
 *  the version on screen (the server refuses it when the blog changed since).
 *  prepare(): saves what is still unsaved, first. publish(version): sends it and resolves to { url?, message?, steps? }. */
export default function FinalReview({ b, article, destination, confirmLabel = 'Confirm & Publish', prepare, publish, onBack, onClose }) {
  const [page, setPage] = useState(null);
  const [error, setError] = useState('');
  const [phase, setPhase] = useState('loading');  // loading | review | working | done | failed
  const [result, setResult] = useState(null);
  const [device, setDevice] = useState('desktop');
  const [round, setRound] = useState(0);
  const root = useRef(null);
  const sending = useRef(false);  // a double click must not publish twice
  const prepared = useRef(null);  // one save for one review, also when React runs the effect twice

  useEffect(() => {
    let stop = false;
    if (prepared.current?.round !== round) prepared.current = { round, done: Promise.resolve(prepare?.()) };
    prepared.current.done
      .then(() => api(`/businesses/${b.id}/articles/${article.id}/final-review`, { method: 'POST', timeout: 120000, body: { destination } }))
      .then(r => { if (!stop) { setPage(r); setPhase('review'); } })
      .catch(e => { if (!stop) { setError(e.message || String(e)); setPhase('failed'); } });
    return () => { stop = true; };
  }, [round]); // eslint-disable-line react-hooks/exhaustive-deps -- once per review: the version on screen must not change by itself

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    root.current?.focus();
    return () => { document.body.style.overflow = overflow; };
  }, []);

  const again = () => { setPage(null); setError(''); setPhase('loading'); setRound(n => n + 1); };
  const confirm = async () => {
    if (sending.current || !page) return;
    sending.current = true;
    setPhase('working'); setError('');
    try {
      setResult(await publish(page.version) || {});
      setPhase('done');
    } catch (e) {
      setError(e.message || String(e));
      setPhase('failed');
    } finally { sending.current = false; }
  };
  const changed = /changed after your final review/i.test(error);
  const working = phase === 'working';
  const failedSteps = (result?.steps || []).filter(s => s.ok === false);

  return createPortal(
    <div ref={root} tabIndex={-1} className="outline-none fixed inset-0 z-[80] bg-slate-100 text-slate-900 flex flex-col" role="dialog" aria-modal="true" aria-label="Final review" data-testid="final-review">
      <div className="shrink-0 border-b border-slate-200 bg-white px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-[240px]">
          <h2 className="text-[16px] font-bold">Final review</h2>
          <p className="text-[12px] text-slate-600 truncate">{page ? <>{page.destination.label}{page.destination.target ? ` · ${page.destination.target.replace(/^https?:\/\//, '')}` : ''}</> : article.title || article.keyword}</p>
        </div>
        {phase !== 'done' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button icon={PenLine} disabled={working} onClick={onBack} data-testid="back-to-edit">Back to Edit</Button>
            <Button variant="primary" icon={Send} busy={working} disabled={!page || working || changed} onClick={confirm} data-testid="confirm-publish">
              {phase === 'failed' && page && !changed ? 'Try again' : confirmLabel}
            </Button>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-3">
        {phase === 'loading' && <div className="py-24 text-center text-[13px] text-slate-600" role="status"><Loader2 size={22} className="animate-spin text-indigo-500 mx-auto mb-2" />Building the page in your website&apos;s design…</div>}
        {working && <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-[13px] text-indigo-900" role="status"><Loader2 size={15} className="animate-spin shrink-0" />Sending the version you reviewed to your website. Keep this page open.</div>}
        {phase === 'failed' && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-800" role="alert">
            <XCircle size={15} className="shrink-0" /><span className="flex-1 min-w-[220px]">{error}</span>
            {(changed || !page) && <Button size="sm" icon={RefreshCw} onClick={again}>{changed ? 'Review again' : 'Try again'}</Button>}
          </div>
        )}
        {phase === 'done' && (
          <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-3" role="status" data-testid="publish-done">
            <CheckCircle2 size={34} className="mx-auto text-emerald-600" />
            <p className="text-[16px] font-bold">{result.message || 'Your blog is published'}</p>
            <p className="text-[13px] text-slate-600">{page.blog_title}</p>
            {failedSteps.map(s => <p key={s.step} className="flex gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-left text-[12.5px] text-amber-900"><AlertTriangle size={14} className="mt-0.5 shrink-0" /><span><b>{s.step}:</b> {s.detail}</span></p>)}
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {result.url && <a href={result.url} target="_blank" rel="noreferrer" className="h-9 px-4 rounded-lg bg-indigo-600 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-indigo-700" data-testid="view-published"><ExternalLink size={14} /> View Published Blog</a>}
              <Button onClick={onClose}>Close</Button>
            </div>
          </div>
        )}
        {page && phase !== 'done' && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-[12.5px]">
              <dl className="min-w-0 flex-1 basis-[280px] grid grid-cols-[110px_1fr] gap-x-2 gap-y-1">
                <dt className="text-slate-500">Blog title</dt><dd className="font-semibold break-words">{page.blog_title}</dd>
                <dt className="text-slate-500">SEO title</dt><dd className="break-words">{page.seo_title} <span className="text-slate-500">(Google only)</span></dd>
                {page.meta_description && <><dt className="text-slate-500">Description</dt><dd className="break-words">{page.meta_description}</dd></>}
              </dl>
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200" role="group" aria-label="Screen size">
                {DEVICES.map(([id, label]) => <button key={id} type="button" aria-pressed={device === id} onClick={() => setDevice(id)} className={`px-2.5 py-1.5 rounded-md text-[12px] font-semibold cursor-pointer ${device === id ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>{label}</button>)}
              </div>
            </div>
            {!page.has_image && <p className="flex items-center gap-1.5 text-[12.5px] text-amber-800"><AlertTriangle size={14} className="shrink-0" />This blog has no featured image.</p>}
            <div className="-mx-4 sm:-mx-6"><ScaledSiteFrame html={page.html} width={widthOf(device)} room={90} /></div>
            <p className="text-[11.5px] text-slate-500">{(page.notes || []).join(' ')} Scripts of your website are switched off here, so sliders and pop-ups do not run.</p>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
