import React, { useCallback, useEffect, useMemo, useState } from 'react';
import CategoryScores from './CategoryScores';
import { RefreshCw, ExternalLink, CheckCircle2, Loader2, Copy, AlertTriangle } from 'lucide-react';

/**
 * The developer's page for one website's SEO audit (/dev-audit/<token>), no sign-in: every finding with the page it is on, why it matters, what it is now,
 * where to change it and the target. After a change on the website, "Check again" runs a new audit; the page then shows what is fixed, what is new and what is still open.
 */
const LEVEL = { critical: ['Critical', 'bg-red-600', 'text-red-700'], serious: ['Serious', 'bg-orange-600', 'text-orange-700'], warning: ['Warning', 'bg-amber-500', 'text-amber-700'], info: ['Info', 'bg-slate-500', 'text-slate-600'] };
const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const pathOf = (u) => { try { const x = new URL(u); return `${x.pathname}${x.search}` || '/'; } catch { return u || ''; } };
const tone = (n) => (n >= 90 ? 'text-emerald-600' : n >= 50 ? 'text-amber-600' : 'text-red-600');

function Row({ k, children, accent }) {
  return <div className="grid grid-cols-1 sm:grid-cols-[150px_minmax(0,1fr)] gap-x-4 gap-y-0.5 py-1.5"><dt className="text-11 font-semibold uppercase tracking-wide text-slate-500 pt-0.5">{k}</dt><dd className={`text-13 break-words ${accent || 'text-slate-800'}`}>{children}</dd></div>;
}

function Issue({ i, isNew }) {
  const [lab, bg, fg] = LEVEL[i.level] || LEVEL.info;
  return (
    <article className="bg-white ring-1 ring-slate-200 overflow-hidden">
      <div className={`h-1 ${bg}`} />
      <div className="p-4">
        <div className="flex flex-wrap items-start gap-2">
          <h3 className="text-14 font-semibold text-slate-900 flex-1 min-w-[200px]">{i.title}</h3>
          {isNew && <span className="text-11 font-semibold rounded-full bg-indigo-100 text-indigo-700 px-2 py-0.5">New</span>}
          <span className={`text-11 font-semibold rounded-full text-white px-2.5 py-0.5 ${bg}`}>{lab}</span>
        </div>
        {i.area && <div className={`text-11 font-semibold uppercase tracking-wide mt-0.5 ${fg}`}>{i.area}</div>}
        <dl className="mt-2 divide-y divide-slate-100">
          {i.url && <Row k="Page"><a href={i.url} target="_blank" rel="noreferrer noopener" className="text-indigo-700 hover:underline inline-flex items-center gap-1">{pathOf(i.url)}<ExternalLink size={11} /></a></Row>}
          {i.why && <Row k="Why it matters">{i.why}</Row>}
          {i.current && <Row k="Right now" accent="text-red-700">{i.current}</Row>}
          {i.where && <Row k="Where to change it">{i.where}</Row>}
          {i.target && <Row k="Target" accent="text-emerald-700 font-medium">{i.target}</Row>}
          {i.fix && <Row k="What to do">{i.fix}</Row>}
          {(i.pages?.length > 1 || (i.pages?.length === 1 && !i.url)) && (
            <Row k={`Pages (${i.count || i.pages.length})`}>
              <details><summary className="text-indigo-700 cursor-pointer">Show the pages to change</summary>
                <ul className="mt-1 space-y-0.5">{i.pages.map(u => <li key={u}><a href={u} target="_blank" rel="noreferrer noopener" className="text-12.5 text-slate-700 hover:text-indigo-700 break-all">{pathOf(u)}</a></li>)}{(i.count || 0) > i.pages.length && <li className="text-12 text-slate-400">and {i.count - i.pages.length} more</li>}</ul>
              </details>
            </Row>
          )}
        </dl>
      </div>
    </article>
  );
}

const STATUS = { verified: ['Fixed and confirmed', 'bg-emerald-100 text-emerald-800'], done: ['Marked done: not confirmed yet', 'bg-amber-100 text-amber-800'], unverified: ['Not confirmed', 'bg-amber-100 text-amber-800'], failed: ['Check failed', 'bg-red-100 text-red-700'], todo: ['To do', 'bg-slate-100 text-slate-700'] };

function CopyBlock({ blk }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="mt-2 rounded-lg ring-1 ring-slate-200 overflow-hidden">
      <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 text-12 text-slate-700"><b className="truncate">{blk.label}</b>{blk.where && <span className="text-slate-500 truncate">· {blk.where}</span>}
        <button type="button" onClick={() => navigator.clipboard?.writeText(blk.text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }).catch(() => { })} className="ml-auto h-7 px-2.5 rounded-md bg-white ring-1 ring-slate-300 text-12 font-medium inline-flex items-center gap-1 cursor-pointer"><Copy size={12} />{ok ? 'Copied' : 'Copy'}</button></div>
      <pre className="max-h-72 overflow-auto bg-slate-900 text-slate-100 text-12 leading-5 p-3 whitespace-pre-wrap break-words">{blk.text}</pre>
    </div>);
}

function Fix({ it, url, onChange }) {
  const [lab, cls] = STATUS[it.status] || STATUS.todo;
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [bg] = LEVEL[it.severity] ? [LEVEL[it.severity][1]] : ['bg-slate-400'];
  const check = async () => {
    setBusy(true); setErr('');
    try {
      const r = await fetch(`${url}/fixes/${it.id}/check`, { method: 'POST' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || 'The check could not run.');
      setRes(j.result); onChange(j.item);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <article className="bg-white ring-1 ring-slate-200 overflow-hidden">
      <div className={`h-1 ${it.status === 'verified' ? 'bg-emerald-500' : bg}`} />
      <div className="p-4">
        <div className="flex flex-wrap items-start gap-2">
          <h3 className="text-14 font-semibold text-slate-900 flex-1 min-w-[200px]">{it.title}</h3>
          {it.severity && <span className={`text-11 font-semibold rounded-full text-white px-2.5 py-0.5 ${bg}`}>{(LEVEL[it.severity] || [it.severity])[0]}</span>}
          <span className={`text-11 font-semibold rounded-full px-2.5 py-0.5 ${cls}`}>{lab}</span>
          {it.minutes ? <span className="text-11 text-slate-500 py-0.5">about {it.minutes} min</span> : null}
        </div>
        {it.summary && <p className="mt-1.5 text-13 text-slate-700">{it.summary}</p>}
        {it.target && <p className="mt-1 text-12.5 text-slate-600"><b>Where:</b> {typeof it.target === 'string' ? it.target : [it.target.page, it.target.part, it.target.how].filter(Boolean).join(' · ')}</p>}
        {it.steps.length > 0 && <ol className="mt-2 list-decimal pl-5 space-y-1 text-13 text-slate-800">{it.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
        {it.blocks.map((b, i) => <CopyBlock key={i} blk={b} />)}
        {it.check && <p className="mt-2 text-12.5 text-emerald-800"><b>Done when:</b> {it.check}</p>}
        {it.also?.length > 0 && <p className="mt-1 text-12 text-slate-500">This one change also answers: {it.also.join('; ')}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={check} disabled={busy} className="h-9 px-4 rounded-lg bg-indigo-600 text-white text-13 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60">{busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}Check now</button>
          {res && <span className={`text-13 font-medium ${res.passed ? 'text-emerald-700' : res.passed === false ? 'text-red-700' : 'text-slate-600'}`}>{res.passed ? 'Confirmed on the live website.' : res.passed === false ? 'Not fixed yet on the live website.' : 'This could not be measured right now.'} {res.details ? <span className="font-normal text-slate-600">{String(res.details).slice(0, 220)}</span> : null}</span>}
          {err && <span className="text-13 text-red-700">{err}</span>}
        </div>
        {!res && it.checked_at && <p className="mt-1 text-12 text-slate-500">Last checked {when(it.checked_at)}{it.details ? `: ${String(it.details).slice(0, 160)}` : ''}</p>}
      </div>
    </article>);
}

function FixSteps({ url }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { fetch(`${url}/fixes`).then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'Could not load the fixes.'); return r.json(); }).then(setD).catch(e => setErr(e.message)); }, [url]);
  const change = (item) => setD(x => ({ ...x, items: x.items.map(i => (i.id === item.id ? { ...i, ...item, also: i.also } : i)) }));
  if (err) return <div className="rounded-xl bg-red-50 ring-1 ring-red-200 p-4 text-13 text-red-800">{err}</div>;
  if (!d) return <div className="text-13 text-slate-500"><Loader2 size={14} className="inline animate-spin mr-1.5" />Loading the fixes…</div>;
  const open = d.items.filter(i => i.status !== 'verified');
  const fixed = d.items.filter(i => i.status === 'verified');
  return (
    <section className="space-y-3">
      <div className="rounded-xl bg-white ring-1 ring-slate-200 p-4 text-13 text-slate-700">
        <b className="text-15 text-slate-900">{open.length} fix{open.length !== 1 ? 'es' : ''} to make by hand{d.minutes ? `, about ${d.minutes} minutes` : ''}</b>
        <p className="mt-1">These are the website problems the automatic agent cannot change on this site. Each one has the steps and the exact code or text to copy. After making a change on the website, press <b>Check now</b> on that fix: it reads the live site and confirms it straight away. {fixed.length > 0 ? `${fixed.length} fixed and confirmed this week are at the bottom.` : ''}</p>
      </div>
      {!open.length && <div className="rounded-xl bg-emerald-50 ring-1 ring-emerald-200 p-6 text-center text-13 text-emerald-800"><CheckCircle2 className="inline mr-1.5" size={16} />Nothing is left to fix by hand.</div>}
      {open.map(it => <Fix key={it.id} it={it} url={url} onChange={change} />)}
      {fixed.length > 0 && <><h2 className="text-14 font-semibold text-emerald-800 pt-2">Fixed and confirmed ({fixed.length})</h2>{fixed.map(it => <Fix key={it.id} it={it} url={url} onChange={change} />)}</>}
    </section>);
}

export default function DevAuditPage({ token }) {
  const base = import.meta.env.VITE_API_URL || '/api/v1';
  const url = `${base}/public/dev-audit/${encodeURIComponent(token)}`;
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [starting, setStarting] = useState(false);
  const [level, setLevel] = useState('all');
  const [showFixed, setShowFixed] = useState(true);
  const [tab, setTab] = useState('fixes');

  const load = useCallback(() => fetch(url)
    .then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'This link is not valid.'); return r.json(); })
    .then(j => { setD(j); setError(''); }).catch(e => setError(e.message)), [url]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!d?.running) return undefined; const t = setInterval(load, 4000); return () => clearInterval(t); }, [d?.running, load]); // while a check runs, its progress is read every few seconds
  useEffect(() => { if (d?.business) document.title = `${d.business}: SEO audit for developers`; }, [d?.business]);

  const recheck = async () => {
    setStarting(true); setMsg('');
    try {
      const r = await fetch(`${url}/recheck`, { method: 'POST' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'The check could not be started.');
      await load();
    } catch (e) { setMsg(e.message); } finally { setStarting(false); }
  };

  const a = d?.audit;
  const issues = a?.issues || [];
  const counts = useMemo(() => Object.fromEntries(Object.keys(LEVEL).map(k => [k, issues.filter(i => i.level === k).length])), [issues]);
  const shown = level === 'all' ? issues : issues.filter(i => i.level === level);
  const newKeys = new Set(d?.changes?.new || []);
  const fixed = d?.changes?.fixed || [];

  if (error && !d) return <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6"><div className="max-w-sm text-center"><h1 className="text-18 font-semibold text-slate-900">Link not available</h1><p className="text-14 text-slate-600 mt-2">{error}</p></div></div>;
  if (!d) return <div className="min-h-screen bg-slate-50 flex items-center justify-center text-14 text-slate-500"><Loader2 size={16} className="animate-spin mr-2" />Loading the audit…</div>;
  const prog = d.progress;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3">
          <div className="min-w-0 mr-auto">
            <h1 className="text-17 font-semibold text-slate-900 truncate">SEO audit: {d.website.replace(/^https?:\/\//, '').replace(/\/$/, '') || d.business}</h1>
            <p className="text-12 text-slate-500">For the developer of {d.business}{a ? ` · last checked ${when(a.finished_at)}` : ''}</p>
          </div>
          <button type="button" onClick={() => { navigator.clipboard?.writeText(window.location.href).then(() => setMsg('Link copied')).catch(() => { }); }} className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-13 font-medium inline-flex items-center gap-1.5 cursor-pointer"><Copy size={14} />Copy link</button>
          <button type="button" onClick={recheck} disabled={starting || d.running} className="h-9 px-4 rounded-lg bg-indigo-600 text-white text-13 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60">
            {d.running || starting ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{d.running ? 'Checking…' : 'Check again'}
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-4">
        {msg && <div className="text-13 rounded-lg bg-amber-50 text-amber-900 ring-1 ring-amber-200 px-3 py-2 flex items-center gap-2"><AlertTriangle size={14} />{msg}</div>}
        <div className="flex gap-2">{[['fixes', 'Fix steps (Growth Plan)'], ['audit', 'Audit findings']].map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`h-9 px-4 rounded-full text-13 font-semibold cursor-pointer ring-1 ring-inset ${tab === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l}</button>)}</div>
        {tab === 'fixes' ? <FixSteps url={url} /> : <>
        {d.running && (
          <div className="rounded-xl bg-indigo-50 ring-1 ring-indigo-100 px-4 py-3 text-13 text-indigo-900">
            <b>Checking the website now.</b> This takes a minute or two{prog?.pages ? `: ${prog.pages.length} pages read so far` : ''}. This page updates by itself when it is done.
          </div>
        )}
        {!a && !d.running && <div className="rounded-xl bg-white ring-1 ring-slate-200 p-8 text-center text-13 text-slate-600">No audit has been run for this website yet. Press <b>Check again</b> to run the first one.</div>}

        {a && <>
          <section className="rounded-xl bg-white ring-1 ring-slate-200 p-4 flex flex-wrap items-center gap-x-8 gap-y-3">
            <div className="text-center"><div className={`text-40 leading-none font-bold tabular-nums ${tone(a.score)}`}>{a.score ?? '–'}</div><div className="text-11 text-slate-500 mt-1">overall score</div></div>
            <div className="flex flex-wrap gap-2 flex-1 min-w-[240px]">
              {[...Object.entries(a.scores || {}).map(([k, v]) => [k.replace(/[-_]/g, ' '), v]), ...(a.onpage_score != null ? [['on-page', a.onpage_score]] : [])].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-slate-50 ring-1 ring-slate-200 px-3 py-1.5 text-center min-w-[84px]"><div className={`text-17 font-bold tabular-nums ${tone(v)}`}>{v ?? '–'}</div><div className="text-11 text-slate-500 capitalize">{k}</div></div>))}
            </div>
            <div className="text-12 text-slate-500">{a.pages} pages read{a.metrics?.lcp ? ` · LCP ${a.metrics.lcp}` : ''}</div>
          </section>

          <CategoryScores categories={a.categories} pages={a.pages} />

          {d.changes && (
            <section className="rounded-xl bg-white ring-1 ring-slate-200 p-4">
              <h2 className="text-14 font-semibold text-slate-900">Since the check before ({when(d.changes.since)})</h2>
              <div className="mt-2 flex flex-wrap gap-2 text-13">
                <span className="rounded-full bg-emerald-100 text-emerald-800 font-semibold px-3 py-1">{fixed.length} fixed</span>
                <span className="rounded-full bg-slate-100 text-slate-700 font-semibold px-3 py-1">{d.changes.still_open} still open</span>
                <span className="rounded-full bg-indigo-100 text-indigo-800 font-semibold px-3 py-1">{d.changes.new.length} new</span>
                {d.changes.score_before != null && a.score != null && <span className="rounded-full bg-slate-100 text-slate-700 px-3 py-1">score {d.changes.score_before} → <b>{a.score}</b></span>}
              </div>
            </section>
          )}

          <section>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <h2 className="text-15 font-semibold text-slate-900 mr-2">Issues to fix ({issues.length})</h2>
              {[['all', `All ${issues.length}`], ...Object.keys(LEVEL).map(k => [k, `${LEVEL[k][0]} ${counts[k]}`])].filter(([k]) => k === 'all' || counts[k]).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setLevel(k)} className={`h-8 px-3 rounded-full text-12.5 font-medium cursor-pointer ring-1 ring-inset ${level === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l}</button>))}
            </div>
            {!issues.length ? <div className="rounded-xl bg-emerald-50 ring-1 ring-emerald-200 p-6 text-center text-13 text-emerald-800"><CheckCircle2 className="inline mr-1.5" size={16} />No issues found in the last check.</div>
              : <div className="space-y-3">{shown.map(i => <Issue key={i.key} i={i} isNew={newKeys.has(i.key)} />)}</div>}
          </section>

          {fixed.length > 0 && (
            <section>
              <button type="button" onClick={() => setShowFixed(v => !v)} className="text-14 font-semibold text-emerald-800 cursor-pointer inline-flex items-center gap-1.5"><CheckCircle2 size={16} />Fixed since the check before ({fixed.length}) <span className="text-12 font-normal text-slate-500">{showFixed ? 'hide' : 'show'}</span></button>
              {showFixed && <ul className="mt-2 rounded-xl bg-white ring-1 ring-emerald-200 divide-y divide-slate-100">{fixed.map(i => <li key={i.key} className="px-4 py-2 text-13 text-slate-700 flex gap-2"><CheckCircle2 size={14} className="text-emerald-600 mt-0.5 shrink-0" /><span>{i.title}</span></li>)}</ul>}
            </section>
          )}
        </>}
        </>}
        <p className="text-12 text-slate-400 text-center pt-2">Change the website, then press <b>Check again</b>: the issues you fixed move to "Fixed". The same result is shown in the SEO software.</p>
      </main>
    </div>
  );
}
