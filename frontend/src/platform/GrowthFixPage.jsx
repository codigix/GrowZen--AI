import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Ban, Check, CheckCircle2, Clock, Download, ExternalLink, FileText, Loader2, MapPin, RefreshCw, ShieldCheck, Sparkles, Wrench } from 'lucide-react';
import { SeoShell, Button } from './SeoUi';
import { api } from './seoApi';
import { downloadFile } from './DataTable';

const arr = (v) => (Array.isArray(v) ? v : []);
const fmtWhen = (iso) => { if (!iso) return ''; const t = new Date(iso); return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }); };
const SEV = { critical: ['Critical', 'bg-red-50 text-red-700'], serious: ['Serious', 'bg-orange-50 text-orange-700'], warning: ['Warning', 'bg-amber-50 text-amber-700'], info: ['Improvement', 'bg-slate-100 text-slate-700'] };
const AUDIENCE = { developer: 'For your web developer or host', owner: 'You can do this yourself' };
const Card = ({ children, className = '' }) => <section className={`bg-white rounded-xl border border-slate-200 shadow-sm min-w-0 ${className}`}>{children}</section>;
const Chip = ({ children, cls = 'bg-slate-100 text-slate-700' }) => <span className={`inline-flex items-center gap-1 text-12 rounded-full px-2.5 py-1 leading-none font-medium whitespace-nowrap ${cls}`}>{children}</span>;
const inApp = (link) => !!link && !/^\/(page-xray|website-audit)(\?|$)/.test(link);


const SCOPE_TONE = { page: 'bg-indigo-600 text-white', pages: 'bg-indigo-600 text-white', server: 'bg-slate-800 text-white', file: 'bg-amber-500 text-white', profile: 'bg-emerald-600 text-white', external: 'bg-sky-600 text-white', app: 'bg-violet-600 text-white' };

/** Exactly where the change is made: which page(s), which part of the page or site, how to get there on this site's platform, and what not to touch. */
function WhereCard({ t }) {
  if (!t) return null;
  return (
    <Card className="p-5 sm:p-6 border-indigo-200 ring-1 ring-indigo-100">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className={`inline-flex items-center gap-1.5 text-12 rounded-full px-3 py-1 font-semibold ${SCOPE_TONE[t.scope] || SCOPE_TONE.page}`}><MapPin size={13} />Where to make this change</span>
        <Chip>{t.scope_label}</Chip>
        {t.platform && t.scope !== 'profile' && t.scope !== 'app' && t.scope !== 'external' && <Chip cls="bg-slate-50 text-slate-600">Your site: {t.platform}</Chip>}
      </div>
      <h3 className="text-16 font-semibold text-slate-900 leading-snug">{t.headline}</h3>
      {arr(t.pages).length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
          {t.pages.map(p => (
            <li key={p.url} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 bg-white">
              <FileText size={15} className="text-slate-400 shrink-0" aria-hidden="true" />
              <span className="text-13.5 font-semibold text-slate-900">{p.label}</span>
              <a href={p.url} target="_blank" rel="noreferrer" className="text-13 text-indigo-700 hover:underline break-all inline-flex items-center gap-1">{p.url}<ExternalLink size={12} /></a>
            </li>
          ))}
        </ul>
      )}
      <dl className="mt-4 grid gap-3 text-13.5">
        <div><dt className="text-12 font-semibold uppercase tracking-wide text-slate-500">Which part</dt><dd className="mt-0.5 text-slate-800 leading-relaxed">{t.place}</dd></div>
        <div><dt className="text-12 font-semibold uppercase tracking-wide text-slate-500">How to get there</dt><dd className="mt-0.5 text-slate-800 leading-relaxed">{t.how_to_open}</dd></div>
        {t.not_here && <div className="flex gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-slate-700"><Ban size={15} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" /><span>{t.not_here}</span></div>}
      </dl>
    </Card>
  );
}

const FILE_MIME = { txt: 'text/plain', xml: 'application/xml', json: 'application/json', md: 'text/markdown', html: 'text/html', js: 'text/javascript', conf: 'text/plain', htaccess: 'text/plain', css: 'text/css' };
/** The name of the file a code block is meant to become ("llms.txt", "robots.txt", "sitemap.xml", ".htaccess"), found in where it goes or in its label; null when it is a snippet to paste, not a file. */
const fileNameOf = (blk) => {
  for (const t of [blk.where, blk.label]) {
    const m = String(t || '').match(/(?:^|[\s"'`(\/])(\.htaccess|[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:txt|xml|json|md|html|js|conf|css))(?=$|[\s"'`).,:;])/);
    if (m) return m[1];
  }
  return null;
};

function CodeBlock({ blk }) {
  const [state, setState] = useState(''); // '' | 'ok' | 'failed'
  const pre = useRef(null);
  const file = fileNameOf(blk);
  const save = () => downloadFile(file, blk.text, FILE_MIME[file.split('.').pop().toLowerCase()] || 'text/plain');
  const copy = async () => {
    try { await navigator.clipboard.writeText(blk.text); setState('ok'); } catch {
      // The browser refused: select the text so Ctrl+C does it.
      try { const r = document.createRange(); r.selectNodeContents(pre.current); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); } catch { /* nothing to select */ }
      setState('failed');
    }
    setTimeout(() => setState(''), 2600);
  };
  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 bg-slate-50 border-b border-slate-200 px-3.5 py-2.5">
        <div className="min-w-0 flex-1"><div className="text-13 font-semibold text-slate-900">{blk.label}</div>{blk.where && <div className="text-12 text-slate-500 break-words">Put it in: {blk.where}</div>}</div>
        {state === 'failed' && <span className="text-12 text-amber-700" role="status">Copy was blocked: the text is selected, press Ctrl+C</span>}
        {file && <Button size="sm" variant="primary" icon={Download} onClick={save}>Download {file}</Button>}
        <Button size="sm" variant={file ? undefined : state === 'ok' ? undefined : 'primary'} icon={state === 'ok' ? Check : undefined} onClick={copy}>{state === 'ok' ? 'Copied' : 'Copy'}</Button>
      </div>
      <pre ref={pre} className="m-0 p-3.5 text-12.5 leading-relaxed text-slate-800 bg-white overflow-x-auto whitespace-pre-wrap break-words font-mono max-h-[420px]">{blk.text}</pre>
    </div>
  );
}

export function Fix({ b, id: idProp = null, embedded = false }) {
  const params = useParams();
  const id = idProp ?? params.id;
  const [d, setD] = useState(null);
  const [sol, setSol] = useState(null);
  const [state, setState] = useState('loading'); // loading | working | ready | error
  const [error, setError] = useState('');
  const [check, setCheck] = useState(null);
  const [checking, setChecking] = useState(false);
  const started = useRef('');

  const build = useCallback(async (force) => {
    setState('working'); setError('');
    try { const r = await api(`/businesses/${b.id}/growth/actions/${id}/solution`, { method: 'POST', body: {}, timeout: 120000 }); setSol(r.solution); setState('ready'); } catch (e) { setError(e.message || 'The solution could not be worked out.'); setState('error'); }
  }, [b.id, id]);

  useEffect(() => {
    let live = true;
    started.current = '';
    setD(null); setSol(null); setCheck(null); setState('loading');
    api(`/businesses/${b.id}/growth/actions/${id}`).then(r => {
      if (!live) return;
      setD(r);
      if (r.solution) { setSol(r.solution); setState('ready'); } else if (started.current !== id) { started.current = id; build(); }
    }).catch(e => { if (live) { setError(e.message || 'Could not load the task.'); setState('error'); } });
    return () => { live = false; };
  }, [b.id, id, build]);

  const runCheck = async () => {
    setChecking(true); setCheck(null);
    try { const r = await api(`/businesses/${b.id}/growth/actions/${id}/verify`, { method: 'POST', body: {}, timeout: 120000 }); setCheck(r.result); setD(x => ({ ...x, action: r.action })); } catch (e) { setCheck({ passed: null, details: e.message || 'The check could not run.' }); } finally { setChecking(false); }
  };

  if (!d && state === 'error') return <Card className="p-8 text-center max-w-xl mx-auto"><AlertTriangle size={26} className="mx-auto text-red-500" /><p className="mt-2 text-14 text-slate-700">{error}</p><div className="mt-4"><Link to="/growth#issues"><Button icon={ArrowLeft}>Back to issues</Button></Link></div></Card>;
  if (!d) return <div className="space-y-4" role="status" aria-busy="true"><div className="h-24 rounded-xl bg-slate-100 animate-pulse" /><div className="h-64 rounded-xl bg-slate-100 animate-pulse" /></div>;

  const a = d.action;
  const sv = SEV[d.severity] || SEV.warning;
  const done = a.status === 'verified';
  return (
    <div className="space-y-5 max-w-4xl">
      {!embedded && <Link to="/growth#issues" className="inline-flex items-center gap-1.5 text-13 font-semibold text-indigo-600 hover:underline"><ArrowLeft size={14} />All issues</Link>}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 mb-2"><Chip cls={sv[1]}>{sv[0]}</Chip>{done && <Chip cls="bg-emerald-50 text-emerald-700"><CheckCircle2 size={12} />Fixed</Chip>}
          {sol?.minutes ? <Chip><Clock size={12} />about {sol.minutes} min</Chip> : null}{sol?.audience && <Chip cls="bg-indigo-50 text-indigo-700">{AUDIENCE[sol.audience] || ''}</Chip>}{sol?.ai_used && <Chip cls="bg-violet-50 text-violet-700"><Sparkles size={12} />AI-written</Chip>}</div>
        <h2 className="text-20 font-semibold text-slate-900 leading-snug">{sol?.title || a.title}</h2>
        <p className="mt-2 text-14 text-slate-600 leading-relaxed">{sol?.summary || a.why}</p>
        {sol?.stack && sol.audience === 'developer' && <p className="mt-2 text-12.5 text-slate-500">Your site: {sol.stack.note}.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {inApp(a.link) && <Link to={a.link} target="_blank" rel="noopener noreferrer"><Button variant="primary" icon={ExternalLink}>Open where it is done</Button></Link>}
          <Button variant={inApp(a.link) ? undefined : 'primary'} icon={checking ? Loader2 : ShieldCheck} disabled={checking} onClick={runCheck}>{checking ? 'Checking the live data…' : 'Check now'}</Button>
        </div>
        {check && (
          <div className={`mt-4 rounded-lg border px-3.5 py-3 text-13 ${check.passed ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : check.passed === false ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-700'}`} role="status">
            <b>{check.passed ? 'Fixed: the live data confirms it.' : check.passed === false ? 'Not fixed yet.' : 'Could not be checked right now.'}</b> {check.details}
          </div>
        )}
      </Card>

      {state === 'working' || state === 'loading' ? (
        <Card className="p-8 text-center"><Loader2 size={26} className="mx-auto animate-spin text-indigo-600" /><p className="mt-3 text-14 font-medium text-slate-800">Working out the exact fix for your site…</p><p className="text-12.5 text-slate-500">Reading your live page and profile; AI writes only the wording.</p></Card>
      ) : state === 'error' ? (
        <Card className="p-6"><div className="flex gap-2 text-14 text-slate-800"><AlertTriangle size={18} className="text-amber-500 shrink-0 mt-0.5" /><div><b>The exact solution could not be built.</b><p className="mt-1 text-13 text-slate-600">{error}</p></div></div>
          <div className="mt-4 flex flex-wrap gap-2"><Button icon={RefreshCw} onClick={() => build()}>Try again</Button></div>
          {arr(a.how).length > 0 && <div className="mt-5"><div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-1">Meanwhile, the general steps</div><ol className="list-decimal pl-5 space-y-1 text-13.5 text-slate-700">{a.how.map((h, i) => <li key={i}>{h}</li>)}</ol></div>}</Card>
      ) : sol && (
        <>
          <WhereCard t={sol.target} />
          <Card className="p-5 sm:p-6">
            <h3 className="text-15 font-semibold text-slate-900 mb-3 flex items-center gap-2"><Wrench size={16} className="text-indigo-600" />Do this</h3>
            <ol className="space-y-2.5">{arr(sol.steps).map((s, i) => <li key={i} className="flex gap-3 text-14 text-slate-800 leading-relaxed"><span className="w-6 h-6 rounded-full bg-indigo-50 text-indigo-700 text-12 font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span><span className="min-w-0">{s}</span></li>)}</ol>
          </Card>
          {arr(sol.blocks).length > 0 && <div className="space-y-4">{sol.blocks.map((blk, i) => <CodeBlock key={i} blk={blk} />)}</div>}
          <Card className="p-5 sm:p-6">
            <h3 className="text-15 font-semibold text-slate-900 mb-1">How it is confirmed</h3>
            <p className="text-13.5 text-slate-700">{d.closes_when}</p>
            <p className="mt-1 text-12.5 text-slate-500">Marking it done is never proof: the issue closes only when the live data shows it is fixed. Built {fmtWhen(sol.built_at)}.</p>
            <div className="mt-3"><Button size="sm" icon={RefreshCw} onClick={() => build()}>Build the solution again</Button></div>
          </Card>
        </>
      )}
    </div>
  );
}

export default function GrowthFixPage() {
  return (
    <SeoShell step="fix" title="Fix guide" subtitle="The exact change for your site, ready to paste, with the live check that confirms it.">
      {(b) => <Fix key={b.id} b={b} />}
    </SeoShell>
  );
}
