import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ScanSearch, MapPin, Globe, Search, Star, Lock, ArrowRight, XCircle, CheckCircle2, LogOut, Download, ListChecks, FileJson } from 'lucide-react';
import { api } from '../platform/seoApi';
import { Card, Button, ErrorNote, useAction } from '../platform/SeoUi';
import { Report as SeoReport } from '../platform/QuickAuditPage';
import { Report as GmbReport } from '../platform/GmbQuickAuditPage';
import { Logo } from './LandingPage';
import { SITE } from './site';

/**
 * The free audits for anyone: a website SEO audit and a Google Business Profile audit.
 * Running them is free, 3 times per tool. The summary is free too. The full report (every finding with its fix) and the PDF need a Google sign-in:
 * the server only sends the summary until then, so this page cannot show more than it was given.
 */

const LAST = 'bv_free_last';
const AUTH_ERRORS = {
  cancelled: 'Google sign-in was cancelled. Try again when you are ready.',
  failed: 'Google sign-in did not finish. Try again.',
  expired: 'The sign-in link expired. Try again.',
  unverified: 'Google did not confirm that email address, so we could not sign you in.',
  team: 'That email belongs to a bevisibe team account. Sign in with its password from the Sign In page.',
  disabled: 'This account is disabled.'
};
const TOOLS = {
  seo: { label: 'Website SEO audit', icon: ScanSearch, title: 'Audit any website in a minute', sub: 'Speed, search readiness, security, content and AI readiness. Nothing is saved.' },
  gmb: { label: 'Google Business Profile audit', icon: MapPin, title: 'Audit any business on Google Maps', sub: 'Reads only what Google shows the public, and compares the business with those near it. Nothing is saved.' }
};
const addressOf = (v) => {
  const raw = String(v || '').trim().replace(/\s+/g, '');
  if (!raw) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : '';
  } catch { return ''; }
};
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || ''; } };
const tone = (s) => (s == null ? 'text-slate-400' : s >= 75 ? 'text-emerald-600' : s >= 55 ? 'text-amber-600' : 'text-rose-600');
const bar = (s) => (s == null ? 'bg-slate-200' : s >= 75 ? 'bg-emerald-500' : s >= 55 ? 'bg-amber-500' : 'bg-rose-500');
const PRIO = { High: 'bg-rose-50 text-rose-700', Medium: 'bg-amber-50 text-amber-700', Low: 'bg-emerald-50 text-emerald-700' };

/** The summary a visitor sees before signing in: the score, the score per area, three findings by name, and what is locked. */
function Summary({ r, kind, onUnlock, busy }) {
  const score = kind === 'seo' ? r.health : r.score;
  const areas = kind === 'seo' ? (r.categories || []).map(c => ({ label: c.label, score: c.score })) : (r.report_card || []).map(c => ({ label: c.area, score: c.score }));
  const title = kind === 'seo' ? hostOf(r.target) : r.name;
  const sub = kind === 'seo' ? `${r.crawled ?? 0} pages read · ${r.errors ?? 0} errors · ${r.warnings ?? 0} warnings` : [r.category, r.address].filter(Boolean).join(' · ');
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-6">
          <div className="text-center"><div className={`text-5xl font-extrabold tabular-nums ${tone(score)}`}>{score ?? '—'}</div><div className="text-12 text-slate-500">out of 100</div></div>
          <div className="min-w-[220px] flex-1">
            <h2 className="text-20 font-bold text-slate-900">{title}</h2>
            <div className="text-13 text-slate-500 mt-0.5">{sub}</div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="primary" icon={Download} onClick={() => document.getElementById('complete-report')?.scrollIntoView({ behavior: 'smooth' })}>Download report (PDF) · ₹99</Button>
              {kind === 'seo' && <Button icon={FileJson} onClick={() => document.getElementById('complete-report')?.scrollIntoView({ behavior: 'smooth' })}>Download data · ₹99</Button>}
              
            </div>
            {kind === 'gmb' && <div className="mt-2 flex flex-wrap gap-x-5 text-13 text-slate-700"><span className="inline-flex items-center gap-1"><Star size={14} className="text-amber-500" /><b>{r.rating ?? '—'}</b> rating</span><span><b>{r.reviews ?? 0}</b> reviews</span><span><b>{r.photos ?? 0}</b> photos</span></div>}
          </div>
        </div>
        {areas.length > 0 && (
          <ul className="mt-5 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {areas.map(a => (
              <li key={a.label}>
                <div className="flex items-center justify-between text-13"><span className="text-slate-700">{a.label}</span><b className={`tabular-nums ${tone(a.score)}`}>{a.score ?? 'n/a'}</b></div>
                <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${bar(a.score)}`} style={{ width: `${a.score ?? 0}%` }} /></div>
              </li>))}
          </ul>)}
      </Card>

      <Card title="The biggest findings" subtitle="The three that matter most. Each one comes with its fix in the full report.">
        <ul className="space-y-2">
          {r.top_findings.map(f => (
            <li key={f.title} className="flex items-center gap-3 rounded-lg bg-slate-50 px-3.5 py-2.5">
              <XCircle size={16} className="shrink-0 text-rose-500" />
              <span className="min-w-0 flex-1 text-14 font-medium text-slate-900">{f.title}</span>
              {f.priority && <span className={`rounded-full px-2 py-0.5 text-11 font-semibold ${PRIO[f.priority] || 'bg-slate-100 text-slate-600'}`}>{f.priority}</span>}
            </li>))}
          {r.hidden?.findings > 0 && (
            <li className="flex items-center gap-3 rounded-lg border border-dashed border-slate-300 px-3.5 py-2.5 text-14 text-slate-500"><Lock size={15} className="shrink-0" />{r.hidden.findings} more finding{r.hidden.findings === 1 ? '' : 's'}, with what to change on each, are in the full report</li>)}
        </ul>
      </Card>

    </div>
  );
}


const GROUP_NOTE = { technical: 'How the site or profile is built and served', non_technical: 'Trust, reviews, photos and activity', on_page: 'Titles, descriptions, content and services', off_page: 'Authority, links and standing against competitors' };

/* The complete report (Rs 99): the counts are real, the rows behind them stay blurred until paid. Nothing readable is sent to the browser before payment. */
function PackCard({ kind, token }) {
  const [p, setP] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (token) api(`/free-audit/${kind}/${token}/pack`).then(setP).catch(() => setP(null)); }, [kind, token]);
  if (!p) return null;
  const t = p.teaser;
  const pay = async () => {
    setBusy(true); setMsg('');
    try { await api(`/free-audit/${kind}/${token}/pay`, { method: 'POST' }); } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  if (p.paid && p.pack) {
    return (
      <Card title="Your complete report" subtitle="Every finding, grouped, and your growth plan for the next 3 months.">
        <div className="space-y-6">
          {p.pack.sections.map(sec => (
            <div key={sec.key}><div className="text-14 font-bold text-slate-900">{sec.title} <span className="text-slate-400 font-medium">({sec.items.length})</span></div>
              <ul className="mt-2 space-y-2">{sec.items.map(i => <li key={i.title} className="rounded-lg bg-slate-50 px-3.5 py-2.5"><div className="text-14 font-medium text-slate-900">{i.title} <span className="text-11 text-slate-500">· {i.priority}</span></div>{i.fix && <div className="text-13 text-slate-600 mt-0.5">{i.fix}</div>}</li>)}</ul></div>))}
          <div><div className="text-14 font-bold text-slate-900">3 month growth plan</div>
            <div className="mt-2 grid gap-3 md:grid-cols-3">{p.pack.plan.map(m => <div key={m.month} className="rounded-xl border border-slate-200 p-3.5"><div className="text-12 font-bold text-indigo-600">MONTH {m.month}</div><div className="text-14 font-semibold text-slate-900">{m.title}</div><ul className="mt-2 space-y-1.5 text-13 text-slate-700">{m.tasks.map(x => <li key={x.title}>• {x.title}</li>)}</ul></div>)}</div></div>
        </div>
      </Card>
    );
  }
  return (
    <div id="complete-report"><Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 text-amber-800 px-2.5 py-1 text-11.5 font-bold"><Lock size={12} />COMPLETE REPORT</div>
          <h3 className="mt-2 text-20 font-bold text-slate-900">Everything we found, and your 3 month growth plan</h3>
          <p className="text-13.5 text-slate-600 mt-1">We found <b className="text-slate-900">{t.total} things to improve</b>{t.high > 0 && <>, <b className="text-rose-600">{t.high} of them high priority</b></>}. Each one comes with exactly what to change.</p>
        </div>
        <div className="text-right"><div className="text-3xl font-extrabold text-slate-900 leading-none">₹{p.price}</div><div className="text-11.5 text-slate-500 mt-1">one time, for this report</div></div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {t.sections.map(sec => (
          <div key={sec.key} className="rounded-xl border border-slate-200 p-3.5">
            <div className="flex items-baseline justify-between"><span className="text-13 font-bold text-slate-900">{sec.title}</span><span className="text-2xl font-extrabold text-indigo-600 tabular-nums leading-none">{sec.count}</span></div>
            <div className="mt-1 text-11.5 text-slate-500">{GROUP_NOTE[sec.key]}</div>
            <div className="mt-3 space-y-1.5 select-none pointer-events-none" aria-hidden style={{ filter: 'blur(5px)' }}>
              {Array.from({ length: Math.min(3, Math.max(1, sec.count)) }).map((_, i) => <div key={i} className="h-3 rounded bg-slate-300" style={{ width: `${92 - i * 17}%` }} />)}
            </div>
          </div>))}
      </div>

      <div className="mt-4 relative rounded-xl border border-slate-200 p-4 overflow-hidden">
        <div className="text-13 font-bold text-slate-900">Your 3 month growth plan</div>
        <div className="mt-3 grid gap-3 md:grid-cols-3 select-none pointer-events-none" aria-hidden style={{ filter: 'blur(4px)' }}>
          {t.plan.map(m => (
            <div key={m.month} className="rounded-lg bg-slate-50 p-3"><div className="text-12 font-bold text-indigo-600">MONTH {m.month}</div><div className="mt-1 h-3.5 w-4/5 rounded bg-slate-300" />
              <div className="mt-2.5 space-y-1.5">{Array.from({ length: Math.min(4, Math.max(1, m.tasks)) }).map((_, i) => <div key={i} className="h-3 rounded bg-slate-200" style={{ width: `${95 - i * 14}%` }} />)}</div></div>))}
        </div>
        <div className="absolute inset-0 flex items-center justify-center bg-white/40"><span className="inline-flex items-center gap-2 rounded-full bg-white border border-slate-200 shadow px-4 py-2 text-13 font-semibold text-slate-800"><Lock size={14} />{t.plan.reduce((a, m) => a + m.tasks, 0)} tasks, planned month by month</span></div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" icon={Download} busy={busy} onClick={pay}>Download complete report · ₹{p.price}</Button>
        <span className="text-12.5 text-slate-500">PDF and data download, every finding with its fix, 3 month plan.</span>
      </div>
      {msg && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-13 text-amber-800">{msg}</div>}
    </Card></div>
  );
}

export default function FreeAuditPage({ tool = 'seo', user = null, onLogout }) {
  const t = TOOLS[tool] || TOOLS.seo;
  const kind = TOOLS[tool] ? tool : 'seo';
  const [allow, setAllow] = useState(null);
  const [value, setValue] = useState('');
  const [current, setCurrent] = useState(null);        // seo: { id, url, status }
  const [report, setReport] = useState(null);           // the summary or the full report
  const [results, setResults] = useState(null);         // gmb: business search results
  const [notice, setNotice] = useState('');
  const [busy, error, run, setError] = useAction();
  const timer = useRef(null);
  const signedIn = Boolean(allow?.signed_in || user);
  const left = allow?.tools?.[kind]?.left;
  const out = left === 0;

  const refresh = useCallback(() => api('/free-audit/allowance').then(setAllow).catch(() => {}), []);
  useEffect(() => { refresh(); }, [refresh]);

  // Back from Google: say what happened, and reopen the audit that was open (it is held on the server for an hour).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('auth_error')) setNotice(AUTH_ERRORS[q.get('auth_error')] || AUTH_ERRORS.failed);
    if (q.get('signed_in') || q.get('auth_error')) window.history.replaceState({}, '', window.location.pathname);
    if (!q.get('signed_in')) return;
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(LAST) || 'null'); } catch { /* ignore */ }
    if (!saved || saved.tool !== kind) return;
    run('restore', async () => {
      if (kind === 'seo') { setCurrent({ id: saved.id, url: saved.url, status: 'done' }); }
      else { const r = await api(`/free-audit/gmb/${saved.id}`); if (r && (r.locked || Array.isArray(r.checks))) setReport(r); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Website audit: follow it until it finishes, then fetch its report (a summary, or the full report once signed in).
  useEffect(() => {
    if (kind !== 'seo' || !current || !['queued', 'running'].includes(current.status)) return undefined;
    const tick = async () => {
      try {
        const a = await api(`/free-audit/seo/${current.id}`);
        if (a.status !== current.status) setCurrent(c => (c && c.id === a.id ? { ...c, status: a.status, error: a.error } : c));
      } catch (e) { setCurrent(c => (c ? { ...c, status: 'failed', error: 'This audit expired. Run it again.' } : c)); }
    };
    timer.current = setInterval(tick, 3000);
    return () => clearInterval(timer.current);
  }, [kind, current]);
  useEffect(() => {
    if (kind !== 'seo' || current?.status !== 'done') return;
    api(`/free-audit/seo/${current.id}/report`).then(setReport).catch(e => setError(e.message));
  }, [kind, current?.id, current?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const beginSeo = (raw) => {
    const full = addressOf(raw);
    if (!full) { setError('That does not look like a website address. Try something like example.com.'); return; }
    setError(''); setNotice(''); setReport(null);
    run('start', async () => {
      const r = await api('/free-audit/seo', { method: 'POST', body: { url: full, crawl_pages: 15 } });
      setCurrent({ id: r.id, url: r.url || full, status: 'queued' }); refresh();
    }).then(refresh);
  };
  const startSeo = (e) => { e.preventDefault(); beginSeo(value); };

  // Sent here from the home page with something typed (?q=): start at once, so the audit begins where the visitor pressed the button.
  const sent = useRef(false);
  useEffect(() => {
    const q = (new URLSearchParams(window.location.search).get('q') || '').trim();
    if (!q || sent.current || new URLSearchParams(window.location.search).get('signed_in')) return;
    sent.current = true;
    setValue(q);
    window.history.replaceState({}, '', window.location.pathname);
    if (kind === 'seo') beginSeo(q);
    else if (q.length >= 3) run('find', async () => { setResults((await api(`/free-audit/gmb/search?q=${encodeURIComponent(q)}`)).results); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const find = () => run('find', async () => { setNotice(''); setResults((await api(`/free-audit/gmb/search?q=${encodeURIComponent(value.trim())}`)).results); });
  const auditGmb = (id) => run(`a${id}`, async () => {
    setNotice('');
    const r = await api('/free-audit/gmb', { method: 'POST', body: { place_id: id }, timeout: 90000 });
    if (!r || !(r.locked || Array.isArray(r.checks))) throw new Error('The audit could not be read just now. Please run it again.');
    setReport(r); window.scrollTo({ top: 0 }); refresh();
  });
  const again = () => { setReport(null); setCurrent(null); setResults(null); setValue(''); };

  const unlock = () => run('google', async () => {
    const id = kind === 'seo' ? current?.id : report?.id;
    try { sessionStorage.setItem(LAST, JSON.stringify({ tool: kind, id, url: current?.url })); } catch { /* ignore */ }
    window.location.assign((await api(`/auth/google/start?tool=${kind}`)).url);
  });
  const signOut = async () => { try { await (onLogout ? onLogout() : api('/auth/logout', { method: 'POST' })); } finally { window.location.assign(`/free-audit/${kind}`); } };

  const waiting = kind === 'seo' && current && ['queued', 'running'].includes(current.status);
  const full = report && !report.locked && (kind === 'gmb' ? Array.isArray(report.checks) : Boolean(report.technical || report.categories));

  return (
    <div className="min-h-screen bg-body text-slate-800 font-sans antialiased">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <Link to="/" aria-label="bevisibe AI home"><Logo light={false} iconSize="w-11 h-11" textSize="text-2xl" showSubtitle={false} /></Link>
          <div className="flex items-center gap-3 text-13">
            {signedIn ? <><span className="hidden sm:inline text-slate-600">Signed in{allow?.name || user?.name ? ` as ${allow?.name || user?.name}` : ''}</span><button type="button" onClick={signOut} className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"><LogOut size={14} />Sign out</button></>
              : <Link to="/login" className="font-semibold text-slate-600 hover:text-slate-900">Team sign in</Link>}
            <Link to="/" className="font-semibold text-indigo-600 hover:underline">Back to home</Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex gap-1 p-1 rounded-lg bg-slate-100" role="tablist" aria-label="Free audits">
            {Object.entries(TOOLS).map(([id, x]) => <Link key={id} to={`/free-audit/${id}`} role="tab" aria-selected={id === kind} className={`h-9 px-4 rounded-md text-13 font-semibold inline-flex items-center gap-2 ${id === kind ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}><x.icon size={14} />{x.label}</Link>)}
          </div>
          {allow && <span className="rounded-full bg-white ring-1 ring-slate-200 px-3 py-1.5 text-12.5 text-slate-700"><b>{allow.tools[kind].left}</b> of {allow.tools[kind].limit} free audits left</span>}
        </div>

        {!full && (
          <Card>
            <h1 className="text-24 font-bold text-slate-900">{t.title}</h1>
            <p className="mt-1 text-14 text-slate-500">{t.sub} {signedIn ? '' : 'Free: 3 audits, no account needed.'}</p>
            {out && !signedIn ? (
              <div className="mt-4 rounded-lg bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-14 text-slate-700"><b>You have used your 3 free audits.</b> Sign in with Google to see the full report of the audits you ran and to download them.</div>
                <Button variant="primary" icon={ArrowRight} busy={busy === 'google'} onClick={unlock}>Continue with Google</Button>
              </div>
            ) : out ? (
              <div className="mt-4 rounded-lg bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-14 text-slate-700"><b>You have used your 3 free audits of this kind.</b> Your reports above stay open for an hour. For more audits, and the whole SEO workspace, get a bevisibe account.</div>
                {SITE.email ? <a href={`mailto:${SITE.email}`}><Button variant="primary" icon={ArrowRight}>Contact us</Button></a> : <Link to="/"><Button variant="primary" icon={ArrowRight}>See what is included</Button></Link>}
              </div>
            ) : kind === 'seo' ? (
              <form onSubmit={startSeo} className="mt-4 flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-0 flex-1 basis-64"><Globe size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={value} onChange={e => setValue(e.target.value)} placeholder="Your website address, for example example.com" aria-label="Website address" className="h-11 w-full rounded-lg border border-slate-200 pl-10 pr-3 text-15 focus:outline-none focus:ring-2 focus:ring-indigo-300" /></div>
                <Button variant="primary" icon={ScanSearch} busy={busy === 'start' || Boolean(waiting)} type="submit" disabled={!value.trim() || Boolean(waiting)}>Run free audit</Button>
              </form>
            ) : (
              <div className="mt-4 flex flex-wrap gap-2.5">
                <div className="relative min-w-0 flex-1 basis-64"><Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={value} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && value.trim().length >= 3) find(); }} placeholder="Business name and area, for example Sharma Dental Clinic Pune" aria-label="Business name and area" className="h-11 w-full rounded-lg border border-slate-200 pl-10 pr-3 text-15 focus:outline-none focus:ring-2 focus:ring-indigo-300" /></div>
                <Button variant="primary" icon={Search} busy={busy === 'find'} disabled={value.trim().length < 3} onClick={find}>Find business</Button>
              </div>
            )}
            <ErrorNote>{error}</ErrorNote>
            {notice && <div className="mt-3 rounded-lg bg-amber-50 ring-1 ring-inset ring-amber-200 px-3.5 py-2.5 text-13 text-amber-900">{notice}</div>}
          </Card>
        )}

        {kind === 'gmb' && !report && results && (results.length === 0
          ? <Card><p className="py-4 text-center text-13 text-slate-500">Google found no business for that search. Add the area or the city.</p></Card>
          : <Card pad={false} title="Pick the right one" subtitle="Click a business to audit it. This uses one of your free audits.">
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {results.map(p => (
                <li key={p.place_id}><button type="button" onClick={() => auditGmb(p.place_id)} disabled={Boolean(busy)} className="w-full px-5 py-3 flex items-center gap-3 text-left hover:bg-slate-50 cursor-pointer disabled:cursor-wait">
                  <span className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0"><MapPin size={16} /></span>
                  <span className="min-w-0 flex-1"><span className="block text-14 font-semibold text-slate-900">{p.name}</span><span className="block text-12 text-slate-500 truncate">{[p.category, p.address].filter(Boolean).join(' · ')}</span></span>
                  <span className="text-12.5 text-slate-600 shrink-0">{p.rating ? <><Star size={12} className="inline text-amber-500 -mt-0.5" /> {p.rating} ({p.reviews})</> : 'No rating'}</span>
                  <span className="text-12.5 font-semibold text-indigo-700 shrink-0">{busy === `a${p.place_id}` ? 'Auditing…' : 'Audit'}</span>
                </button></li>))}
            </ul>
          </Card>)}

        {waiting && (
          <Card><div className="py-8 text-center" role="status" aria-live="polite"><div className="mx-auto h-8 w-8 rounded-full border-2 border-indigo-200 border-t-indigo-500 animate-spin" /><p className="mt-3 text-14 font-semibold text-slate-900">Auditing {hostOf(current.url)}…</p><p className="mt-1 text-12.5 text-slate-500">Checking the pages, how fast they load and how they look to search engines. This takes about a minute.</p></div></Card>)}
        {kind === 'seo' && current?.status === 'failed' && (
          <Card><div className="py-6 text-center"><XCircle size={26} className="mx-auto text-rose-500" /><p className="mt-2 text-14 font-semibold text-slate-900">The audit could not finish</p><p className="mt-1 text-12.5 text-slate-500">{current.error || 'The website did not answer. Check the address and try again.'}</p><div className="mt-3"><Button onClick={again}>Try another address</Button></div></div></Card>)}

        {report && <PackCard kind={kind} token={kind === 'seo' ? current?.id : report?.id} />}
        {report?.locked && (
          <div className="relative">
            <div className="select-none pointer-events-none" aria-hidden style={{ filter: 'blur(7px)' }}><Summary r={report} kind={kind} onUnlock={unlock} busy={false} /></div>
            <div className="absolute inset-x-0 top-0 flex justify-center pt-24"><button type="button" onClick={() => document.getElementById('complete-report')?.scrollIntoView({ behavior: 'smooth' })} className="inline-flex items-center gap-2 rounded-full bg-slate-900 text-white shadow-lg px-5 py-2.5 text-14 font-semibold cursor-pointer"><Lock size={15} />Your report is ready: unlock it for ₹99</button></div>
          </div>)}
        {report?.locked && <div className="text-center"><button type="button" onClick={again} className="text-13 font-semibold text-indigo-700 hover:underline cursor-pointer">{out && !signedIn ? '' : 'Audit another'}</button></div>}
        {full && kind === 'seo' && <SeoReport r={report} running={busy === 'start'} onAgain={again} />}
        {full && kind === 'gmb' && <GmbReport r={report} onBack={again} publicView />}

        {!report && !waiting && !results && (
          <div className="grid gap-3 sm:grid-cols-3 text-13 text-slate-600">
            {[['1', 'Run the audit', 'Free, 3 times, with no account.'], ['2', 'See your score', 'The overall score, each area, and your three biggest findings.'], ['3', 'Unlock everything', 'Continue with Google for every finding with its fix and the PDF report.']].map(([n, h, d]) => (
              <div key={n} className="rounded-xl bg-white p-4 ring-1 ring-slate-200"><span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-12 font-bold text-white">{n}</span><div className="mt-2 text-14 font-semibold text-slate-900">{h}</div><div className="mt-0.5">{d}</div></div>))}
          </div>)}
        <p className="text-center text-12 text-slate-400"><CheckCircle2 size={12} className="inline -mt-0.5" /> Audits are kept in memory for an hour and never saved. <Link to="/privacy" className="underline">Privacy</Link></p>
      </main>
    </div>
  );
}
