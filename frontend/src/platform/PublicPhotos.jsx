import React, { useCallback, useEffect, useState } from 'react';
import { Camera, CheckCircle2, Clock, Loader2 } from 'lucide-react';

const base = import.meta.env.VITE_API_URL || '/api/v1';
const MAX_SIDE = 1200; // a phone's photo is several MB; the server keeps 1200 px, so no more is sent over mobile data

const readFile = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('The photo could not be read.')); r.readAsDataURL(file); });

/** The photo made small enough to send over mobile data, the right way up. A file the browser cannot draw is sent as it is. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  } catch {
    return readFile(file);
  } finally { URL.revokeObjectURL(url); }
}

async function call(path, options) {
  let r;
  try { r = await fetch(`${base}${path}`, options); } catch { throw new Error('No connection. Check your internet and try again.'); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(typeof body.detail === 'string' ? body.detail : r.status === 413 ? 'This photo is too large to send. Choose a smaller one.' : 'It did not work. Try again.'); e.status = r.status; throw e; }
  return body;
}

/** The phone page for missing photos (/add-photos/...): no sign-in. Each photo waits for approval before it goes to Google. */
export default function PublicPhotosPage({ token }) {
  const [info, setInfo] = useState(null);
  const [first, setFirst] = useState([]); // the types that were missing when the page opened: they keep their place while photos come in
  const [dead, setDead] = useState('');
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState({});
  const [shots, setShots] = useState({});
  const path = `/public/photos/${encodeURIComponent(token)}`;

  const load = useCallback(() => {
    setDead('');
    call(path).then(x => { setInfo(x); setFirst(x.types.filter(t => t.status === 'missing').map(t => t.key)); }).catch(e => setDead(e.message));
  }, [path]);
  useEffect(() => { document.title = 'Add photos'; load(); }, [load]);

  const send = async (key, file) => {
    if (!file || busy) return;
    setBusy(key);
    setSaid(s => ({ ...s, [key]: null }));
    try {
      const data = await shrink(file);
      setInfo(await call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category: key, data }) }));
      setShots(s => ({ ...s, [key]: data }));
      setSaid(s => ({ ...s, [key]: { ok: true, text: 'Received. It goes to Google after it is approved.' } }));
    } catch (e) {
      if (e.status === 404) setDead(e.message);
      else setSaid(s => ({ ...s, [key]: { ok: false, text: e.message } }));
    }
    setBusy('');
  };

  // Plain functions, not components: a component made inside a component is a new one on every render, and its file input with it.
  const pick = (k, label, big) => (
    <label className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold ${big ? 'w-full h-12 text-15 bg-indigo-600 text-white active:bg-indigo-700' : 'h-10 px-3 text-13 bg-white text-indigo-700 ring-1 ring-slate-300 active:bg-slate-100'} ${busy || !info.room ? 'opacity-50' : 'cursor-pointer'} focus-within:ring-2 focus-within:ring-indigo-400`}>
      {busy === k ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Camera size={18} aria-hidden="true" />}{busy === k ? 'Sending…' : label}
      <input type="file" accept="image/*" className="sr-only" disabled={Boolean(busy) || !info.room} onChange={e => { send(k, e.target.files?.[0]); e.target.value = ''; }} />
    </label>);
  const note = (k) => (said[k] ? <p role={said[k].ok ? 'status' : 'alert'} className={`mt-2 text-13 font-semibold ${said[k].ok ? 'text-emerald-700' : 'text-rose-700'}`}>{said[k].text}</p> : null);

  if (dead) return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 text-center">
      <h1 className="text-18 font-bold text-slate-900">Link not available</h1>
      <p className="mt-2 text-14 text-slate-600">{dead}</p>
      {!info && <button type="button" onClick={load} className="mt-4 h-10 rounded-xl bg-white px-4 text-13 font-semibold text-indigo-700 ring-1 ring-slate-300 cursor-pointer">Try again</button>}
    </div>);
  if (!info) return <div role="status" className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500"><Loader2 className="animate-spin" aria-label="Loading" /></div>;

  const todo = info.types.filter(t => first.includes(t.key));
  const rest = [...info.types.filter(t => !first.includes(t.key)), { key: 'ADDITIONAL', name: 'Anything else', hint: 'Other pictures worth showing', status: 'other', waiting: 0 }];
  const done = todo.filter(t => t.status !== 'missing').length;
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-5">
      <div className="mx-auto max-w-md space-y-4">
        <header className="flex items-center gap-3">
          {info.logo ? <img src={info.logo} alt="" referrerPolicy="no-referrer" className="w-12 h-12 rounded-full object-cover ring-1 ring-slate-200" /> : <span className="w-12 h-12 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-18 font-bold">{info.name.charAt(0).toUpperCase()}</span>}
          <div className="min-w-0"><h1 className="text-18 font-bold text-slate-900 leading-tight">{info.name}</h1><p className="text-13 text-slate-600">Photos for Google</p></div>
        </header>
        <p className="text-13.5 text-slate-700">Take real photos of the place and the work. Each one is checked before it goes to Google.</p>
        {!info.room && <p role="alert" className="rounded-xl bg-amber-50 px-3.5 py-3 text-13 text-amber-900 ring-1 ring-amber-200">Many photos are waiting for approval. More can be added once some are approved.</p>}

        {todo.length > 0 && <section aria-label="Missing photos" className="space-y-3">
          <h2 className="text-13 font-bold text-slate-500">{done === todo.length ? 'All done, thank you' : `${done} of ${todo.length} done`}</h2>
          {todo.map(t => (
            <div key={t.key} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1"><h3 className="text-15 font-bold text-slate-900">{t.name}</h3><p className="text-13 text-slate-600">{t.hint}</p></div>
                {shots[t.key] ? <img src={shots[t.key]} alt={`Your ${t.name} photo`} className="w-16 h-16 rounded-lg object-cover ring-1 ring-slate-200" /> : t.status !== 'missing' && <CheckCircle2 size={22} className="text-emerald-600" aria-label="Done" />}
              </div>
              <div className="mt-3">{pick(t.key, t.status === 'missing' ? 'Add photo' : 'Add another', t.status === 'missing')}</div>
              {note(t.key)}
            </div>))}
        </section>}

        <section aria-label="More photos" className="rounded-2xl bg-white ring-1 ring-slate-200 divide-y divide-slate-100">
          <h2 className="px-4 py-3 text-13 font-bold text-slate-500">{todo.length ? 'Add more' : 'Every type is covered. New photos are still welcome.'}</h2>
          {rest.map(t => (
            <div key={t.key} className="px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-14 font-semibold text-slate-900">{t.name}</h3>
                  <p className="flex items-center gap-1 text-12.5 text-slate-500">{t.status === 'google' ? <><CheckCircle2 size={13} className="text-emerald-600" aria-hidden="true" />On Google</> : t.status === 'waiting' ? <><Clock size={13} aria-hidden="true" />Waiting for approval</> : t.hint}</p>
                </div>
                {pick(t.key, 'Add')}
              </div>
              {note(t.key)}
            </div>))}
        </section>
      </div>
    </main>
  );
}
