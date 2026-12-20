import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, Copy, Loader2, ShieldCheck } from 'lucide-react';
import { SEO_API } from './seoApi';

/**
 * The page for whoever fixes the Google Business Profile (/gmb-dev-audit/<token>), no sign-in: each change from the GMB audit with a check box.
 * Tick a change when it is done, press "Check again": the profile is read again and every ticked change is cross-checked (Verified fixed, or Still open).
 */
const SEV = { bad: ['Urgent', 'bg-red-600'], warn: ['Recommended', 'bg-amber-500'] };
const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const tone = (n) => (n >= 80 ? 'text-emerald-600' : n >= 55 ? 'text-amber-600' : 'text-red-600');

function Change({ c, onTick, busy }) {
  const [sev, bg] = SEV[c.severity] || SEV.warn;
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); } catch { /* the text is selectable */ } };
  const state = !c.done ? null : c.verified === true ? ['Verified fixed', 'text-emerald-700 bg-emerald-50'] : c.verified === false ? ['Still open: the check still finds it', 'text-red-700 bg-red-50'] : ['Ticked: not checked yet', 'text-slate-600 bg-slate-100'];
  return (
    <article className={`bg-white ring-1 overflow-hidden ${c.verified === false ? 'ring-red-300' : c.verified ? 'ring-emerald-300' : 'ring-slate-200'}`}>
      <div className={`h-1 ${c.verified ? 'bg-emerald-500' : bg}`} />
      <div className="p-4 flex gap-3">
        <input type="checkbox" checked={c.done} disabled={busy} onChange={e => onTick(c, e.target.checked)} className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-indigo-600" aria-label={`Mark done: ${c.title}`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start gap-2">
            <h3 className={`text-14 font-semibold flex-1 min-w-[200px] ${c.done ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{c.title}</h3>
            <span className={`text-10 font-bold uppercase tracking-wide text-white px-2 py-0.5 rounded ${bg}`}>{sev}</span>
          </div>
          <div className="text-12 text-slate-500 mt-0.5">{c.check}</div>
          {state && <div className={`inline-block mt-2 text-12 font-semibold px-2 py-0.5 rounded ${state[1]}`}>{state[0]}{c.checked_at ? ` · ${when(c.checked_at)}` : c.done_at ? ` · ${when(c.done_at)}` : ''}</div>}
          {c.problem && <p className="mt-2 text-13 text-slate-700"><b>Problem:</b> {c.problem}</p>}
          {c.gain && <p className="mt-1 text-12.5 text-slate-500"><b>Why it matters:</b> {c.gain}</p>}
          {(c.fixes || []).map((f, i) => (
            <div key={i} className="mt-2 text-13 text-slate-800">
              <p><b>Fix:</b> {f.what}</p>
              {f.example && <div className="mt-1 rounded bg-indigo-50 ring-1 ring-indigo-100 p-2.5"><div className="flex items-center justify-between"><span className="text-11 font-bold uppercase tracking-wide text-indigo-700">Use this text</span><button type="button" onClick={() => copy(f.example)} className="inline-flex items-center gap-1 text-12 font-semibold text-indigo-700 hover:underline cursor-pointer"><Copy size={12} />Copy</button></div><pre className="mt-1 whitespace-pre-wrap break-words font-sans text-13 text-slate-800">{f.example}</pre></div>}
            </div>))}
        </div>
      </div>
    </article>
  );
}

export default function GmbDevAuditPage({ token }) {
  const url = `${SEO_API}/public/gmb-dev-audit/${encodeURIComponent(token)}`;
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => fetch(url).then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'This link is not valid.'); return r.json(); }).then(setD).catch(e => setErr(e.message)), [url]);
  useEffect(() => { load(); }, [load]);

  const tick = async (c, done) => {
    setBusy(c.key);
    setD(x => ({ ...x, changes: x.changes.map(y => (y.key === c.key ? { ...y, done, verified: null, checked_at: null } : y)) }));
    try { const r = await fetch(`${url}/fix`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: c.key, done }) }); if (!r.ok) throw new Error('Could not save the tick.'); const j = await r.json(); setD(x => ({ ...x, progress: j.progress })); } catch (e) { setNote(e.message); load(); } finally { setBusy(''); }
  };
  const recheck = async () => {
    setBusy('recheck'); setNote('');
    try { const r = await fetch(`${url}/recheck`, { method: 'POST' }); const j = await r.json(); if (!r.ok) throw new Error(j.detail || 'The profile could not be checked.'); setD(j); const p = j.progress; setNote(`Checked: ${p.verified} verified fixed, ${p.still_open} still open${j.synced === false ? '. Google could not be re-read, so the stored profile was used.' : '.'}`); } catch (e) { setNote(e.message); } finally { setBusy(''); }
  };

  if (err) return <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6"><div className="bg-white p-8 ring-1 ring-slate-200 max-w-md text-center"><AlertTriangle className="mx-auto text-amber-500" /><p className="mt-3 text-14 text-slate-700">{err}</p></div></main>;
  if (!d) return <main className="min-h-screen bg-slate-50 flex items-center justify-center"><Loader2 className="animate-spin text-slate-400" /></main>;
  const p = d.progress, pct = p.total ? Math.round(100 * p.done / p.total) : 100;
  const groups = [...new Set(d.changes.map(c => c.check))];
  return (
    <main className="min-h-screen bg-slate-50 pb-16">
      <header className="bg-white border-b border-slate-200">
        <div className="mx-auto max-w-4xl px-4 py-5 flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1"><div className="text-12 font-semibold uppercase tracking-wide text-indigo-600">Google Business Profile fixes</div><h1 className="text-20 font-bold text-slate-900 truncate">{d.business}</h1><div className="text-12.5 text-slate-500">Read {when(d.read_at)}</div></div>
          <div className="text-center"><div className={`text-32 font-bold leading-none ${tone(d.score)}`}>{d.score ?? '—'}</div><div className="text-11 text-slate-500">profile score</div></div>
          <button type="button" onClick={recheck} disabled={busy === 'recheck'} className="inline-flex h-10 items-center gap-2 rounded-md bg-indigo-600 px-4 text-14 font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer">{busy === 'recheck' ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}Check again</button>
        </div>
      </header>
      <div className="mx-auto max-w-4xl px-4 mt-5 space-y-4">
        <section className="bg-white ring-1 ring-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-13"><b className="text-slate-900">{p.done} of {p.total} changes ticked</b><span className="text-slate-500">{p.verified} verified fixed{p.still_open ? ` · ${p.still_open} still open` : ''}</span></div>
          <div className="mt-2 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-indigo-500" style={{ width: `${pct}%` }} /></div>
          <p className="mt-2 text-12.5 text-slate-500">Make each change on the Google profile, tick it here, then press <b>Check again</b>: the profile is read again and each ticked change is cross-checked.</p>
          {note && <p role="status" className="mt-2 text-13 font-medium text-slate-800">{note}</p>}
        </section>
        {d.changes.length === 0 && <div className="bg-white ring-1 ring-emerald-200 p-6 text-center text-14 text-emerald-700"><ShieldCheck className="mx-auto mb-2" />No changes are left: the profile passes every check that could be read.</div>}
        {groups.map(g => (
          <section key={g} className="space-y-2"><h2 className="text-13 font-bold uppercase tracking-wide text-slate-600 px-1">{g}</h2>
            {d.changes.filter(c => c.check === g).map(c => <Change key={c.key} c={c} onTick={tick} busy={busy === c.key} />)}</section>))}
        {(d.resolved || []).length > 0 && <section className="bg-emerald-50 ring-1 ring-emerald-200 p-4"><h2 className="flex items-center gap-2 text-14 font-semibold text-emerald-800"><CheckCircle2 size={16} />Fixed and verified ({d.resolved.length})</h2><p className="text-12.5 text-emerald-800/80 mt-1">These were ticked, and the new check no longer finds them.</p></section>}
      </div>
    </main>
  );
}
