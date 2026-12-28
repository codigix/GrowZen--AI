import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Smartphone, Monitor, Download, CheckCircle2, XCircle, CircleDashed, ArrowUp, ArrowDown, Loader2, Globe, Gauge, FileText, RotateCw, ExternalLink, Accessibility, BadgeCheck, Clock, ArrowRight } from 'lucide-react';
import { Card, Button, ScoreRing, Tabs, ErrorNote, useToast, useAction, SkList, Segmented } from './SeoUi';
import { api, useApi, usePaged, usePoll, fmtDateTime } from './seoApi';
import NewAuditModal from './NewAuditModal';
import { PagesCard } from './SitePages';
import { pathOnly as pathOf, hostOf, LEVEL_ORDER, SEVERITY_TONE as TONE } from './siteUtils';
import LighthouseDetails from './LighthouseDetails';
import DevLinkButton from './DevLinkButton';
import CategoryScores from './CategoryScores';
const DEVICE_TABS = [['mobile', Smartphone, 'Mobile'], ['desktop', Monitor, 'Desktop']];  // loaded only when the tab opens
const SiteResearch = lazy(() => import('./WorkPlanPage').then(m => ({ default: m.Research })));
import { AuditSummary } from './AuditAI';
import Select from '../components/Select';
import { downloadCsv } from './DataTable';

/**
 * Audit any website through the SEO backend: Google PageSpeed (Lighthouse) for SEO, speed,
 * accessibility and best practices, plus the backend's crawler for on-page checks on every page.
 * Results are ranked into improvements with step-by-step fixes (OnPageImprovements).
 */

const LEVELS = ['critical', 'serious', 'warning', 'info'];
const lhLevel = (s) => (s >= 90 ? 'good' : s >= 50 ? 'warning' : 'critical');
const lhWord = (s) => (s >= 90 ? 'Good' : s >= 50 ? 'Needs work' : 'Poor');
const LH_TEXT = { good: 'text-emerald-700', warning: 'text-amber-700', critical: 'text-red-600' };
const CATEGORIES = [['seo', 'SEO', Search], ['performance', 'Performance', Gauge], ['accessibility', 'Accessibility', Accessibility], ['best_practices', 'Best practices', BadgeCheck]];

/** Google's Core Web Vitals thresholds (good / poor) per lab metric, in seconds except CLS. */
const VITALS = [
  ['lcp', 'Largest Contentful Paint', 'Main content visible', 2.5, 4],
  ['tbt', 'Total Blocking Time', 'Page responds to taps', 0.2, 0.6],
  ['cls', 'Cumulative Layout Shift', 'Layout stays still', 0.1, 0.25],
  ['fcp', 'First Contentful Paint', 'First text or image', 1.8, 3],
  ['si', 'Speed Index', 'How fast it fills in', 3.4, 5.8]
];
const toSeconds = (v) => {
  const m = String(v || '').replace(/,/g, '').match(/([\d.]+)\s*(ms|s)?/);
  if (!m) return null;
  return m[2] === 'ms' ? Number(m[1]) / 1000 : Number(m[1]);
};
const vitalLevel = (v, good, poor) => (v == null ? null : v <= good ? 'good' : v <= poor ? 'warning' : 'critical');
const FIELD_WORD = { FAST: ['Good', 'good'], AVERAGE: ['Needs work', 'warning'], SLOW: ['Poor', 'critical'] };

const normalise = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    return `${new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).origin}/`; // audits always start at the homepage
  } catch (e) {
    return '';
  }
};

/** A name for suggestions on sites that aren't a saved business: the home page title's brand part, else the domain. */
function siteBrand(target, pages) {
  const home = pages.find(p => pathOf(p.url) === '/') || pages[0];
  const parts = (home?.title || '').split(/\s[|–—-]\s/).map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) return parts[parts.length - 1].slice(0, 60);
  const label = hostOf(target).split('.')[0];
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : hostOf(target);
}

function verdict(score, issues) {
  const crit = issues.filter(i => i.level === 'critical').length;
  const ser = issues.filter(i => i.level === 'serious').length;
  if (score == null) return 'Partial result: see the notes above.';
  if (crit) return `${crit} critical problem${crit === 1 ? '' : 's'} can stop this site ranking. Fix ${crit === 1 ? 'it' : 'them'} first.`;
  if (score >= 90 && !ser) return 'Strong SEO foundations. Keep content fresh and re-check after big changes.';
  if (ser) return `Solid base, but ${ser} serious issue${ser === 1 ? '' : 's'} ${ser === 1 ? 'is' : 'are'} holding rankings back.`;
  return 'Good shape overall. A few smaller fixes will polish it.';
}

function Elapsed({ since }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.round((now - since) / 1000));
  return <span className="tabular-nums">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

/** Live view while an audit runs: the page being scanned in a browser frame, and a log of every page checked. */
export function LiveScan({ audit, startedAt }) {
  const prog = audit.result?.progress || {};
  const pages = prog.pages || [];
  const latest = pages[pages.length - 1];
  const shown = [...pages].reverse().find(p => p.frameable && p.status < 400);
  const max = prog.max_pages || 10;
  const done = prog.crawl === 'done';
  const pct = done ? 100 : Math.min(95, Math.round((pages.length / Math.max(1, Math.min(max, pages.length + (prog.queued || 0)))) * 100));
  const worst = (list) => list.reduce((w, i) => (LEVEL_ORDER[i.level] < LEVEL_ORDER[w] ? i.level : w), 'info');
  const Step = ({ state, label, detail }) => (
    <div className="flex items-center gap-2.5 text-12.5">
      {state === 'running' ? <Loader2 size={14} className="animate-spin text-indigo-600 shrink-0" /> : state === true || state === 'done' ? <CheckCircle2 size={14} className="text-emerald-600 shrink-0" /> : state === false || state === 'failed' ? <XCircle size={14} className="text-red-600 shrink-0" /> : <CircleDashed size={14} className="text-slate-300 shrink-0" />}
      <span className="text-slate-800">{label}</span>{detail && <span className="text-slate-500 truncate">· {detail}</span>}
    </div>
  );
  return (
    <Card>
      <style>{'@keyframes ga-scan{0%{top:0}100%{top:calc(100% - 3px)}}'}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="min-w-0">
          <div className="text-15 font-semibold text-slate-900 flex items-center gap-2"><span className="relative flex w-2.5 h-2.5"><span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" /><span className="relative inline-flex rounded-full w-2.5 h-2.5 bg-emerald-500" /></span>Scanning {hostOf(audit.target)} live</div>
          <div className="text-12 text-slate-500">{pages.length} of up to {max} pages checked · Lighthouse on mobile & desktop</div>
        </div>
        {startedAt && <span className="text-12 text-slate-500 inline-flex items-center gap-1"><Clock size={12} /> <Elapsed since={startedAt} /></span>}
      </div>
      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-4"><div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-500 transition-all duration-700" style={{ width: `${pct}%` }} /></div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Browser frame */}
        <div className="lg:col-span-3 rounded ring-1 ring-slate-200 overflow-hidden bg-white flex flex-col min-w-0">
          <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
            <span className="flex gap-1"><i className="w-2.5 h-2.5 rounded-full bg-red-300" /><i className="w-2.5 h-2.5 rounded-full bg-amber-300" /><i className="w-2.5 h-2.5 rounded-full bg-emerald-300" /></span>
            <div className="flex-1 min-w-0 h-7 px-2.5 rounded-md bg-white ring-1 ring-inset ring-slate-200 flex items-center gap-1.5 text-11.5 text-slate-600">
              {prog.current ? <Loader2 size={11} className="animate-spin text-indigo-500 shrink-0" /> : <Globe size={11} className="text-slate-400 shrink-0" />}
              <span className="truncate ">{prog.current || shown?.url || latest?.url || audit.target}</span>
            </div>
          </div>
          <div className="relative h-[340px] bg-slate-50 overflow-hidden">
            {shown ? (
              <iframe key={shown.url} title={`Preview of ${shown.url}`} src={shown.url} referrerPolicy="no-referrer"
                // The site keeps its own origin (so its module scripts load); that is still isolated from this app,
                // except when the scanned page is on this app's origin, which gets the strict sandbox instead.
                sandbox={new URL(shown.url).origin === window.location.origin ? 'allow-scripts' : 'allow-scripts allow-same-origin'}
                className="absolute top-0 left-0 border-0 pointer-events-none origin-top-left" style={{ width: '200%', height: '200%', transform: 'scale(0.5)' }} />
            ) : latest ? (
              <div className="p-5">
                <div className="text-11 text-slate-500">This site blocks being shown inside other pages, so here is what the scanner read:</div>
                <div className="mt-3 rounded-lg bg-white ring-1 ring-slate-200 p-4">
                  <div className="text-12 text-emerald-700  truncate">{latest.url}</div>
                  <div className="text-17 text-indigo-700 font-medium leading-snug mt-0.5">{latest.title || 'No title'}</div>
                  <div className="text-12.5 text-slate-600 mt-1 line-clamp-2">{latest.meta_description || 'No meta description. Google will pick text from the page.'}</div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  {[['H1', latest.h1 || '—'], ['Words', latest.word_count], ['Images', `${latest.images - latest.images_missing_alt}/${latest.images} with alt`]].map(([k, v]) => <div key={k} className="rounded-lg bg-white ring-1 ring-slate-200 px-2 py-2"><div className="text-10.5   text-slate-500">{k}</div><div className="text-12.5 font-semibold text-slate-900 truncate">{v}</div></div>)}
                </div>
              </div>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-12.5 text-slate-500"><Loader2 size={20} className="animate-spin text-indigo-500" />Opening {hostOf(audit.target)}…</div>
            )}
            {shown && <div className="absolute bottom-2 left-2 text-10.5 font-medium text-white bg-slate-900/75 rounded-md px-2 py-1 max-w-[90%] truncate">Preview of {pathOf(shown.url)} · last page scanned</div>}
            {!done && <div className="absolute left-0 right-0 h-[3px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_12px_2px_rgba(34,211,238,0.6)]" style={{ animation: 'ga-scan 2.2s ease-in-out infinite alternate' }} />}
          </div>
        </div>

        {/* Live log */}
        <div className="lg:col-span-2 min-w-0 flex flex-col">
          <div className="space-y-1.5 mb-3">
            <Step state={prog.robots ?? (pages.length ? null : 'running')} label="robots.txt" detail={prog.robots === false ? 'not found' : null} />
            <Step state={prog.sitemap ?? (prog.robots !== undefined ? 'running' : null)} label="XML sitemap" detail={prog.sitemap === false ? 'not found' : null} />
            <Step state={prog.files ? 'done' : prog.robots !== undefined ? 'running' : null} label="Site files" detail={prog.files ? `${prog.files.found} of ${prog.files.of} in place (llms.txt, feed, icons ...)` : 'llms.txt, feed, icons, 404 page'} />
            <Step state={done ? 'done' : prog.robots !== undefined ? 'running' : null} label="Crawling pages" detail={`${pages.length} checked${prog.queued ? `, ${prog.queued} queued` : ''}`} />
            <Step state={prog.lighthouse || 'running'} label="Google Lighthouse" detail={prog.lighthouse === 'done' ? 'scores ready' : prog.lighthouse === 'failed' ? 'unavailable' : 'measuring speed & SEO'} />
          </div>
          <div className="text-11 font-semibold   text-slate-500 mb-1.5">Pages scanned</div>
          <div className="flex-1 max-h-[262px] overflow-y-auto rounded ring-1 ring-inset ring-slate-200 divide-y divide-slate-100">
            {prog.current && (
              <div className="px-3 py-2 flex items-center gap-2 bg-indigo-50/60"><Loader2 size={13} className="animate-spin text-indigo-600 shrink-0" /><span className=" text-11.5 text-indigo-800 truncate">{pathOf(prog.current)}</span></div>
            )}
            {[...pages].reverse().map(p => (
              <div key={p.url} className="px-3 py-2">
                <div className="flex items-center gap-2">
                  {p.status >= 400 ? <XCircle size={13} className="text-red-600 shrink-0" /> : p.issues.length ? <span className={`text-10 font-bold px-1.5 rounded-full ring-1 ring-inset shrink-0 ${TONE[worst(p.issues)]}`}>{p.issues.length}</span> : <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />}
                  <span className=" text-11.5 text-slate-800 truncate">{pathOf(p.url)}</span>
                  <span className="ml-auto text-10.5 text-slate-400 shrink-0 tabular-nums">{p.status >= 400 ? `HTTP ${p.status}` : `${p.word_count} words`}</span>
                </div>
                {p.issues[0] && <div className="text-11 text-slate-500 truncate pl-5 mt-0.5">{p.issues[0].title.replace(/^\/\S*:?\s/, '')}{p.issues.length > 1 ? ` +${p.issues.length - 1} more` : ''}</div>}
              </div>
            ))}
            {!pages.length && !prog.current && <div className="px-3 py-6 text-center text-12 text-slate-400">Waiting for the first page…</div>}
          </div>
        </div>
      </div>
    </Card>
  );
}

const LH_SOFT = { good: ['bg-emerald-50 text-emerald-600', 'bg-emerald-500', 'bg-emerald-50 text-emerald-700'], warning: ['bg-amber-50 text-amber-600', 'bg-amber-400', 'bg-amber-50 text-amber-700'], critical: ['bg-red-50 text-red-500', 'bg-red-500', 'bg-red-50 text-red-600'] };

/** One score: icon, label, the number, a bar and a status chip. Same height whatever the label length. */
function CategoryTile({ label, icon: Icon, score, sub }) {
  const lvl = score == null ? null : lhLevel(score);
  const [soft, bar, chip] = lvl ? LH_SOFT[lvl] : ['bg-slate-100 text-slate-400', 'bg-slate-300', 'bg-slate-100 text-slate-500'];
  return (
    <div className="rounded border border-slate-200 bg-white p-3.5 min-w-0 flex flex-col">
      <div className="flex items-center gap-2 min-w-0">
        <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${soft}`}><Icon size={14} /></span>
        <span className="text-12.5 font-semibold text-slate-600 truncate" title={label}>{label}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-1">
        <span className={`text-26 font-bold tabular-nums leading-none ${lvl ? LH_TEXT[lvl] : 'text-slate-400'}`}>{score ?? '—'}</span>
        <span className="text-11.5 text-slate-400">/100</span>
      </div>
      <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${bar}`} style={{ width: `${score ?? 0}%` }} /></div>
      <div className="mt-2.5"><span className={`inline-block text-11 font-semibold px-2 py-0.5 rounded-full ${chip}`}>{sub || (score == null ? 'Not measured' : lhWord(score))}</span></div>
    </div>
  );
}

const SPEED_KINDS = [['css_js', 'CSS and JavaScript'], ['images', 'Images'], ['fonts', 'Fonts'], ['server', 'Server and caching'], ['network', 'Network requests'], ['third_party', 'Third-party code'], ['layout', 'Layout shifts'], ['errors', 'Errors and warnings in the browser'], ['other', 'Other']];
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
const shortUrl = (u) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + x.pathname + x.search; } catch { return u; } };


/** What the finding means for this site and who fixes it, written from the problem's own files (never a fixed list of addresses). */
function solveInfo(p) {
  const items = p.items || [];
  const files = items.map(i => i.sourceLocation || i.url).filter(u => u && /^https?:/.test(u));
  const hosts = [...new Set(files.map(hostOf).filter(Boolean))];
  if (p.id === 'errors-in-console') {
    const broken = items.filter(i => /404|403|410|50\d/.test(i.description || ''));
    if (!broken.length) return null;
    const ext = [...new Set(broken.map(i => hostOf(i.sourceLocation || '')).filter(Boolean))];
    return { who: 'Agent can replace them when the address is in the code; otherwise your admin', found: `${broken.length} address${broken.length === 1 ? '' : 'es'} the page asks for no longer exist${ext.length ? `: they sit on ${ext.join(', ')}, which are other websites, so you cannot change them` : ''}. Every visitor's browser tries each one and fails, which slows the page and shows as errors.`, steps: ['Open each address above to confirm it is really gone.', 'Download or recreate the image and host it on your own site or Cloudinary.', 'Replace the dead address with the new one (in the code, or in the admin screen where the image link was saved, for example the designer logo).', 'Scan again: the error count drops to 0.'] };
  }
  if (p.id === 'cache-insight') {
    return { who: 'Agent (server setting)', found: `${files.length} file${files.length === 1 ? ' is' : 's are'} sent with no cache time${hosts.length ? ` from ${hosts.join(', ')}` : ''}, so a returning visitor downloads ${p.savings_bytes ? kb(p.savings_bytes) : 'it'} again on every visit.`, steps: ['Serve the file with Cache-Control: public, max-age=31536000 (the agent already did this for /assets/).', 'For a root file such as /headerlogo.png: add a cache rule for images in the server settings, or move the file into the build so its name changes with its content.', 'Scan again after the deploy.'] };
  }
  if (p.id === 'render-blocking-insight') return { who: 'Agent (page head) · developer for the build CSS', found: 'These files must finish downloading before anything is drawn, so the first paint waits for them.', steps: ['Load the Google font without blocking (preload, then switch the style on load).', 'Inline the small critical CSS and load the rest after the first paint.', 'Scan again to see the saved time.'] };
  if (p.id === 'unused-javascript' || p.id === 'unused-css-rules') return { who: 'Developer (build change)', found: `${p.savings_bytes ? kb(p.savings_bytes) : 'Part'} of the code is downloaded and never used on this page.`, steps: ['Split the code by page so a visitor only downloads what their page needs (route-level lazy loading, already on for most pages).', 'Load the analytics tag after the page is interactive.', 'Remove unused CSS (Tailwind content paths) and unused libraries.'] };
  if (p.id === 'total-byte-weight') return { who: 'Developer (data and images)', found: `The page pulls ${p.display_value || 'a very large amount'} of data. The biggest files are listed here.`, steps: ['Make the product and designer lists return only the fields a card needs and page them (load 12, then more).', 'Resize images to the size they are shown and serve WebP.', 'Scan again to see the total fall.'] };
  if (p.id === 'image-delivery-insight') return { who: 'Agent (image links) · admin for uploads', found: 'These images are larger than their display size or in an older format.', steps: ['For Cloudinary images, add width and quality options to the address (the agent does this).', 'For images uploaded in the admin, resize before upload or convert to WebP.'] };
  return null;
}

/** Every speed problem Lighthouse found: what it is, how much it costs, and the files behind it (CSS, JS, images, fonts, requests). */
function SpeedProblems({ problems }) {
  const [open, setOpen] = useState({});
  if (!problems?.length) return <Card title="Speed problems" subtitle="Google Lighthouse"><div className="py-3 text-13 text-emerald-700 flex items-center gap-1.5"><CheckCircle2 size={15} /> Lighthouse found no speed problems to fix.</div></Card>;
  return (
    <Card title="Speed problems" subtitle={`Google Lighthouse · ${problems.length} found, with the files that cause them`}>
      <div className="space-y-5">
        {SPEED_KINDS.map(([k, name]) => { const list = problems.filter(p => p.kind === k); if (!list.length) return null; return (
          <div key={k}>
            <div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-2">{name} ({list.length})</div>
            <div className="divide-y divide-slate-100 rounded-lg ring-1 ring-inset ring-slate-200">
              {list.map(p => { const on = open[p.id]; return (
                <div key={p.id}>
                  <button type="button" onClick={() => setOpen(o => ({ ...o, [p.id]: !on }))} aria-expanded={!!on} className="w-full flex items-start gap-3 px-3 py-2.5 text-left cursor-pointer">
                    <XCircle size={16} className={`${p.score != null && p.score < 50 ? 'text-red-600' : 'text-amber-500'} shrink-0 mt-0.5`} />
                    <span className="min-w-0 flex-1"><span className="block text-13 font-medium text-slate-900">{p.title}</span>
                      <span className="block text-12 text-slate-500">{[p.display_value, p.savings_ms ? `saves about ${(p.savings_ms / 1000).toFixed(1)} s` : '', p.savings_bytes ? `saves ${kb(p.savings_bytes)}` : '', p.item_count ? `${p.item_count} file${p.item_count === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</span></span>
                    <span className="text-11 text-slate-400 shrink-0">{on ? 'Hide' : 'Details'}</span>
                  </button>
                  {on && (
                    <div className="px-3 pb-3 pl-10">
                      {p.description && <p className="text-12 text-slate-600 leading-relaxed mb-2">{p.description}</p>}
                      {solveInfo(p) && (
                        <div className="mb-2 rounded-lg bg-indigo-50 px-3 py-2.5 ring-1 ring-indigo-100">
                          <div className="text-12 font-semibold text-indigo-900">What is going on</div>
                          <p className="text-12 text-indigo-900/90">{solveInfo(p).found}</p>
                          <div className="mt-1.5 text-12 font-semibold text-indigo-900">How to solve it <span className="ml-1 rounded bg-white px-1.5 py-0.5 text-11 font-medium text-indigo-700 ring-1 ring-indigo-200">{solveInfo(p).who}</span></div>
                          <ol className="ml-4 list-decimal text-12 text-indigo-900/90">{solveInfo(p).steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
                        </div>)}
                      {p.items.length > 0 && (
                        <ul className="grid gap-1">{p.items.map((it, i) => (
                          <li key={i} className="text-12 text-slate-700 flex flex-wrap gap-x-3 break-all">
                            {it.sourceLocation && /^https?:/.test(it.sourceLocation)
                              ? <a href={it.sourceLocation} target="_blank" rel="noreferrer" className="font-mono text-11.5 text-indigo-700 hover:underline">{shortUrl(it.sourceLocation)}</a>
                              : <span className="font-mono text-11.5">{it.url ? shortUrl(it.url) : it.label || it.groupLabel || it.node || it.description || it.source || ''}</span>}
                            {it.sourceLocation && it.description && <span className="text-red-600">{String(it.description).replace(/^Failed to load resource: the server responded with a status of /, '').replace(/^(\d+) \(.*\)$/, 'answers $1')}</span>}
                            {it.totalBytes != null && <span className="text-slate-500">{kb(it.totalBytes)}</span>}
                            {it.wastedBytes != null && <span className="text-red-600">wasted {kb(it.wastedBytes)}</span>}
                            {it.wastedMs != null && <span className="text-red-600">blocks {Math.round(it.wastedMs)} ms</span>}
                            {it.duration != null && <span className="text-slate-500">{Math.round(it.duration)} ms</span>}
                            {it.total != null && it.duration == null && <span className="text-slate-500">{Math.round(it.total)} ms{it.scripting != null ? `, script ${Math.round(it.scripting)} ms` : ''}</span>}
                            {it.cacheLifetimeMs === 0 && <span className="text-amber-700">no caching</span>}
                          </li>))}</ul>
                      )}
                      {p.item_count > p.items.length && <p className="text-11.5 text-slate-400 mt-1">Showing {p.items.length} of {p.item_count}. The full list is in the Lighthouse report below.</p>}
                    </div>
                  )}
                </div>); })}
            </div>
          </div>); })}
      </div>
    </Card>
  );
}

function Vitals({ ps }) {
  const field = ps.field || {};
  const hasField = Object.values(field).some(Boolean);
  return (
    <Card title="Core Web Vitals" subtitle={`Google Lighthouse lab test · ${ps.strategy === 'desktop' ? 'desktop' : 'mobile'}`}>
      {ps.filmstrip?.length > 0 && (
        <div className="mb-4">
          <div className="text-11 font-semibold   text-slate-500 mb-1.5">How the page loaded</div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {ps.filmstrip.map(f => (
              <figure key={f.ms} className="shrink-0 w-[58px]">
                <img src={f.data} alt={`Page at ${(f.ms / 1000).toFixed(1)} s`} className="w-full rounded ring-1 ring-slate-200 bg-white" />
                <figcaption className="text-10 text-slate-500 text-center tabular-nums mt-0.5">{(f.ms / 1000).toFixed(1)} s</figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-3">
        {VITALS.map(([k, name, hint, good, poor]) => {
          const raw = ps.metrics?.[k];
          const v = toSeconds(raw);
          const lvl = vitalLevel(v, good, poor);
          const pct = v == null ? 0 : Math.min(100, (v / (poor * 1.5)) * 100);
          return (
            <div key={k}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-13 text-slate-800">{name} <span className="text-11 text-slate-400">· {hint}</span></span>
                <span className={`text-13 font-bold tabular-nums ${lvl ? LH_TEXT[lvl] : 'text-slate-400'}`}>{raw || '—'}</span>
              </div>
              <div className="mt-1 relative h-1.5 rounded-full overflow-hidden flex">
                <div className="h-full bg-emerald-100" style={{ width: `${(good / (poor * 1.5)) * 100}%` }} />
                <div className="h-full bg-amber-100" style={{ width: `${((poor - good) / (poor * 1.5)) * 100}%` }} />
                <div className="h-full bg-red-100 flex-1" />
                {v != null && <div className={`absolute top-0 h-full w-1 rounded-full ${lvl === 'good' ? 'bg-emerald-600' : lvl === 'warning' ? 'bg-amber-500' : 'bg-red-600'}`} style={{ left: `calc(${pct}% - 2px)` }} />}
              </div>
            </div>
          );
        })}
      </div>
      {hasField && (
        <div className="mt-4 pt-3 border-t border-slate-100">
          <div className="text-11 font-semibold   text-slate-500 mb-1.5">Real visitors (Chrome UX Report)</div>
          <div className="flex flex-wrap gap-1.5">
            {[['lcp', 'LCP'], ['inp', 'INP'], ['cls', 'CLS']].map(([k, l]) => field[k] && (
              <span key={k} className={`text-11 font-semibold px-2 py-1 rounded-lg ring-1 ring-inset ${FIELD_WORD[field[k]]?.[1] === 'good' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : FIELD_WORD[field[k]]?.[1] === 'warning' ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'bg-red-50 text-red-700 ring-red-200'}`}>{l}: {FIELD_WORD[field[k]]?.[0] || field[k]}</span>
            ))}
          </div>
        </div>
      )}
      {ps.opportunities?.length > 0 && (
        <div className="mt-4 pt-3 border-t border-slate-100">
          <div className="text-11 font-semibold   text-slate-500 mb-1.5">Biggest speed wins</div>
          {ps.opportunities.map(o => (
            <div key={o.title} className="flex justify-between gap-3 py-1 text-12.5">
              <span className="text-slate-700">{o.title}</span>
              <span className="text-emerald-700 font-semibold tabular-nums shrink-0">−{(o.savings_ms / 1000).toFixed(1)} s</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function Foundations({ crawl }) {
  const pages = crawl.pages || [];
  const live = pages.filter(p => p.status < 400);
  // a page counts for the title check only when it is a page of its own: not the admin area, not noindex, and its canonical is its own address (filter and copy links name another page)
  const key = (u) => String(u || '').split('#')[0].replace(/\/+$/, '').toLowerCase();
  const own = live.filter(p => !p.noindex && !/^https?:\/\/[^/]+\/(admin|adminlogout)(\/|$)/i.test(p.url || '') && (!p.canonical || key(p.canonical) === key(p.url)));
  const byTitle = {};
  own.forEach(p => { if (p.title) (byTitle[p.title] = byTitle[p.title] || []).push(p.url); });
  const dupes = Object.entries(byTitle).filter(([, urls]) => new Set(urls.map(key)).size > 1);
  const dupeText = dupes.length ? `${dupes.length} title${dupes.length === 1 ? ' is' : 's are'} shared: ` + dupes.slice(0, 3).map(([t, urls]) => `"${t.slice(0, 50)}" on ${urls.slice(0, 3).map(u => u.replace(/^https?:\/\/[^/]+/, '') || '/').join(', ')}`).join('; ') : '';
  const rows = [
    ['Served over HTTPS', crawl.https, 'Install SSL and redirect HTTP to HTTPS.'],
    ['robots.txt found', crawl.robots_txt, 'Add a robots.txt with a Sitemap line.'],
    ['Search engines allowed', !crawl.robots_blocks_all, 'robots.txt blocks every crawler.'],
    ['XML sitemap', crawl.sitemap, 'Publish /sitemap.xml and submit it in Search Console.'],
    ['Business structured data', live.some(p => (p.schema_types || []).some(t => /LocalBusiness|Organization|Dentist|Clinic|Restaurant|Store|Hospital/.test(t))), 'Add LocalBusiness JSON-LD.'],
    ['Mobile viewport on every page', live.every(p => p.has_viewport), `${live.filter(p => !p.has_viewport).length} page(s) missing it.`],
    ['No broken pages', !(crawl.broken || []).length, `${(crawl.broken || []).length} broken URL(s) found.`],
    ['All pages indexable', !live.some(p => p.noindex), `${live.filter(p => p.noindex).length} page(s) set to noindex.`],
    ['Unique page titles', dupes.length === 0, dupeText],
    ['AI crawlers allowed', !(crawl.ai_bots_blocked || []).length, `robots.txt blocks: ${(crawl.ai_bots_blocked || []).join(', ')}.`],
    ...(crawl.files || []).map(f => [`${f.label} (${f.area})`, f.found, `${f.why} ${f.fix}`])
  ];
  const ok = rows.filter(r => r[1]).length;
  return (
    <Card title="Site foundations" subtitle={`${ok} of ${rows.length} in place`}>
      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-3"><div className={`h-full rounded-full ${ok === rows.length ? 'bg-emerald-500' : ok >= rows.length - 2 ? 'bg-amber-400' : 'bg-red-500'}`} style={{ width: `${(ok / rows.length) * 100}%` }} /></div>
      <div className="space-y-2">
        {rows.map(([l, good, hint]) => (
          <div key={l} className="flex items-start gap-2">
            {good ? <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-px" /> : <XCircle size={15} className="text-red-600 shrink-0 mt-px" />}
            <div className="min-w-0"><div className="text-13 text-slate-800">{l}</div>{!good && <div className="text-11.5 text-slate-500">{hint}</div>}</div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function LighthouseChecks({ checks }) {
  const [showPassed, setShowPassed] = useState(false);
  const failed = checks.filter(c => c.status === 'fail');
  const manual = checks.filter(c => c.status === 'manual');
  const passed = checks.filter(c => c.status === 'pass');
  const ICON = { pass: <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />, fail: <XCircle size={16} className="text-red-600 shrink-0 mt-0.5" />, manual: <CircleDashed size={16} className="text-slate-400 shrink-0 mt-0.5" /> };
  return (
    <Card title="Google's SEO checks" subtitle={`Lighthouse · ${passed.length} passed, ${failed.length} failed${manual.length ? `, ${manual.length} to check by hand` : ''}`}
      action={passed.length > 0 && <button type="button" onClick={() => setShowPassed(s => !s)} className="text-12 font-semibold text-indigo-700 hover:underline cursor-pointer">{showPassed ? 'Hide passed' : 'Show passed'}</button>}>
      <div className="divide-y divide-slate-100">
        {[...failed, ...manual, ...(showPassed ? passed : [])].map(c => (
          <div key={c.id} className="flex items-start gap-3 py-2.5">
            {ICON[c.status]}
            <div className="min-w-0">
              <div className="text-13 font-medium text-slate-900">{c.title}{c.display_value ? <span className="text-slate-500 font-normal"> · {c.display_value}</span> : null}</div>
              {c.status !== 'pass' && c.description && <div className="text-12 text-slate-500 mt-0.5 leading-relaxed">{c.description}</div>}
            </div>
          </div>
        ))}
        {failed.length === 0 && !showPassed && <div className="py-3 text-13 text-emerald-700 flex items-center gap-1.5"><CheckCircle2 size={15} /> Every automatic SEO check passed.</div>}
      </div>
    </Card>
  );
}

/** Score history as a small line: oldest left, latest right. */
function Sparkline({ values, width = 160, height = 36 }) {
  if (values.length < 2) return <span className="text-11 text-slate-400">First audit of this site</span>;
  const min = Math.min(...values, 0), max = Math.max(...values, 100);
  const x = (i) => (i / (values.length - 1)) * (width - 6) + 3;
  const y = (v) => height - 3 - ((v - min) / (max - min || 1)) * (height - 6);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = values[values.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Scores: ${values.join(', ')}`}>
      <path d={d} fill="none" stroke="#6366f1" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(values.length - 1)} cy={y(last)} r="3.5" fill="#6366f1" stroke="#fff" strokeWidth="1.5" />
    </svg>
  );
}

const scoreTone = (s) => (s == null ? 'bg-slate-100 text-slate-400' : lhLevel(s) === 'good' ? 'bg-emerald-50 text-emerald-700' : lhLevel(s) === 'warning' ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700');

/**
 * One scan drives the whole flow: the Audit step runs it (live), the Report step shows it.
 * The report is the chosen scan, else the latest scan of the business's site, else the business's
 * own latest technical + on-page audits (e.g. from scheduled runs) shown in the same shape.
 */
export function useSiteAudit(business) {
  const site = business?.website || '';
  const [url, setUrl] = useState(() => { const q = new URLSearchParams(window.location.search).get('url'); return q && (!site || hostOf(normalise(q)) === hostOf(normalise(site))) ? q : site; }); // ?url=… audits that address first, but only when it is this project's own site
  const [crawlPages, setCrawlPages] = useState(100); // the whole site, not only the home page: every page the sitemap and the links lead to, up to this many
  const [current, setCurrent] = useState(null);
  const [startedAt, setStartedAt] = useState(null);
  const audit = useApi(current ? `/website-audits/${current}` : null);
  const history = usePaged(`/website-audits?slim=true${business?.id ? `&workspace_id=${business.id}` : ''}`, 20); // slabs of 20, without each audit's large issue lists
  const [busy, error, run] = useAction();
  const techList = useApi(business ? `/businesses/${business.id}/audits?kind=technical&limit=1&slim=true` : null);
  const onpageList = useApi(business ? `/businesses/${business.id}/audits?kind=onpage&limit=1&slim=true` : null);
  const tech = useApi(techList.data?.[0]?.status === 'done' ? `/businesses/${business.id}/audits/${techList.data[0].id}` : null);
  const onpage = useApi(onpageList.data?.[0]?.status === 'done' ? `/businesses/${business.id}/audits/${onpageList.data[0].id}` : null);

  useEffect(() => { setUrl(site); }, [site]);
  // Start on the latest finished scan of the business's site.
  useEffect(() => {
    if (current || !history.data || !site) return;
    const last = history.data.find(h => h.status === 'done' && hostOf(h.target) === hostOf(normalise(site)));
    if (last) setCurrent(last.id);
  }, [history.data, site]); // eslint-disable-line react-hooks/exhaustive-deps

  const running = Boolean(audit.data && ['queued', 'running'].includes(audit.data.status));
  usePoll(() => audit.reload(true), running, 1500);
  useEffect(() => {
    if (audit.data && !running) { history.reload(true); techList.reload(true); onpageList.reload(true); }
  }, [audit.data?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const launch = (target, pages = crawlPages, options = undefined) => run('start', async () => {
    const own = site && hostOf(target) === hostOf(site);
    const r = await api('/website-audits', { method: 'POST', body: { url: target, crawl_pages: pages, ...(options ? { options } : {}), ...(business?.id ? { workspace_id: business.id } : {}), ...(own ? { business_id: business.id } : {}) } });
    setStartedAt(Date.now());
    setCurrent(r.id);
    history.reload(true);
  });
  const start = () => {
    const target = normalise(url);
    if (!target) return run('start', async () => { throw new Error('Enter a website address, e.g. https://yourbusiness.com'); });
    return launch(target);
  };

  let report = audit.data && audit.data.status === 'done' ? audit.data : null;
  if (!report && !running && !current && tech.data && onpage.data) {
    const seo = tech.data.result?.scores?.seo;
    const parts = [seo, onpage.data.score].filter(v => v != null);
    report = {
      id: `business-${onpage.data.id}`, target: site, status: 'done', fromBusiness: true,
      finished_at: [tech.data.finished_at, onpage.data.finished_at].sort().pop(),
      score: parts.length ? Math.round(parts.reduce((s, v) => s + v, 0) / parts.length) : null,
      issues: [...(tech.data.issues || []), ...(onpage.data.issues || [])],
      result: { pagespeed: tech.data.result, crawl: { ...onpage.data.result, score: onpage.data.score, crawled: (onpage.data.result?.pages || []).length } }
    };
  }
  return { url, setUrl, crawlPages, setCrawlPages, current, setCurrent, audit, history, busy, error, running, startedAt, launch, start, report };
}

/** Step 2: the report for the scan: summary, ranked improvements, Google checks, vitals, foundations, pages. */
/** What the audit found, as a report only: how serious, what it is, where. The changes to make are planned and tracked in the Growth plan. */
function Findings({ issues, business }) {
  const [lv, setLv] = useState('all');
  const list = issues.filter(i => lv === 'all' || i.level === lv);
  const n = (l) => issues.filter(i => i.level === l).length;
  const pill = (on) => `h-7 px-2.5 rounded-full text-12 font-semibold cursor-pointer ring-1 ring-inset ${on ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`;
  return (
    <Card title="Findings" subtitle="What this audit found on the site. It only reports: the changes to make are planned and tracked in the Growth plan."
      action={business ? <Link to="/plan/seo" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-700">Fix these in the Growth plan<ArrowRight size={13} /></Link> : null}>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <button type="button" className={pill(lv === 'all')} onClick={() => setLv('all')}>All {issues.length}</button>
        {LEVELS.filter(l => n(l) > 0).map(l => <button key={l} type="button" className={pill(lv === l)} onClick={() => setLv(l)}>{l[0].toUpperCase() + l.slice(1)} {n(l)}</button>)}
      </div>
      {list.length === 0 ? <p className="py-6 text-center text-13 text-emerald-700">Nothing found at this level.</p> : (
        <ul className="divide-y divide-slate-100">{list.map((i, k) => (
          <li key={k} className="flex items-start gap-3 py-2.5">
            <span className={`mt-0.5 shrink-0 text-10.5 font-bold px-1.5 py-0.5 rounded ring-1 ring-inset ${TONE[i.level] || TONE.info}`}>{i.level}</span>
            <div className="min-w-0 flex-1"><div className="text-13.5 font-semibold text-slate-900">{i.title}</div>{(i.detail || i.description) && <div className="text-12.5 text-slate-600 mt-0.5">{i.detail || i.description}</div>}</div>
          </li>))}</ul>)}
    </Card>
  );
}

export function ReportStep({ sa, business, onNext }) {
  const [toast, toastNode] = useToast();
  const [tab, setTab] = useState('fixes'); // fixes | pages | speed | google
  const [pdfBusy, setPdfBusy] = useState(''); // the text shown on the download button while the report is built
  const a = sa.report;
  const byDevice = a?.result?.pagespeed_devices;
  const devicesAvailable = byDevice ? Object.keys(byDevice).filter(d => byDevice[d]) : [];
  const [device, setDevice] = useState('mobile');
  const ps = (byDevice?.[device]) || (byDevice && byDevice[devicesAvailable[0]]) || a?.result?.pagespeed;
  const crawl = a?.result?.crawl;
  const pages = crawl?.pages || [];
  // Each device has its own Lighthouse scores and issues (same shared crawl), so the overall score, verdict and issue counts
  // switch with the device toggle instead of always showing the device the audit happened to run first.
  const scoreByDevice = a?.result?.score_by_device;
  const issuesByDevice = a?.result?.issues_by_device;
  const crawlIssues = a?.result?.crawl_issues;
  const displayScore = scoreByDevice?.[device] ?? a?.score;
  const issues = useMemo(() => {
    const list = issuesByDevice?.[device] && crawlIssues ? [...issuesByDevice[device], ...crawlIssues] : (a?.issues || []);
    return [...list].sort((x, y) => (LEVEL_ORDER[x.level] ?? 9) - (LEVEL_ORDER[y.level] ?? 9));
  }, [a, device]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = Object.fromEntries(LEVELS.map(l => [l, issues.filter(i => i.level === l).length]));
  const prev = a && !a.fromBusiness ? (sa.history.data || []).find(h => h.target === a.target && h.id !== a.id && h.status === 'done' && new Date(h.finished_at) < new Date(a.finished_at)) : null;
  const delta = prev && displayScore != null && prev.score != null ? displayScore - prev.score : null;
  // Suggestions use the saved business when the audited site is its website, else the site's own brand.
  const subject = useMemo(() => {
    if (!a) return null;
    if (business?.website && hostOf(business.website) === hostOf(a.target)) return business;
    return { name: siteBrand(a.target, pages), website: a.target };
  }, [a, business, pages]);

  if (!a) return <Card><div className="py-12 text-center text-13 text-slate-500">{sa.running ? 'The audit is still running. The report opens here when it finishes.' : 'Run an audit first to get the report.'}</div></Card>;
  if (a.status === 'failed') return <Card><ErrorNote>The audit failed: {a.error || 'the site could not be reached.'}</ErrorNote></Card>;

  const downloadPdf = async () => {
    setPdfBusy('Preparing the report…');
    try {
      const { jsPDF } = await import('jspdf'); // the PDF library (~800 KB) is fetched only when a report is exported
      const { buildAuditPdf } = await import('./auditPdf');
      const own = business?.website && hostOf(business.website) === hostOf(a.target);
      let shots = 0; // screenshots are taken of the project's own pages only, and no more than 8 per report (each one starts a browser)
      const getShot = !own || !business?.id ? null : async (url) => {
        if (shots >= 8) return null;
        shots += 1;
        setPdfBusy(`Taking screenshot ${shots} of up to 8…`);
        const r = await api(`/businesses/${business.id}/audit/screenshot`, { method: 'POST', body: { url }, timeout: 90000 });
        return r.image;
      };
      const doc = await buildAuditPdf({
        jsPDF, audit: { target: a.target, date: fmtDateTime(a.finished_at) }, issues, score: displayScore, delta, verdict: verdict(displayScore, issues),
        scores: ps ? CATEGORIES.map(([k, l]) => [l, ps.scores[k]]) : [], onpage: crawl?.score, categories: a.result?.categories, pageCount: pages.length,
        vitals: ps ? `LCP ${ps.metrics.lcp || '—'} · TBT ${ps.metrics.tbt || '—'} · CLS ${ps.metrics.cls || '—'}  (${ps.strategy || 'mobile'})  ·  ${pages.length} pages crawled` : '',
        getShot,
      });
      doc.save(`seo-audit-${hostOf(a.target)}-${(a.finished_at || '').slice(0, 10)}.pdf`);
      toast('Audit report downloaded');
    } catch (e) { toast(e.message || 'The report could not be created'); } finally { setPdfBusy(''); }
  };
  const downloadChecklist = async () => {
    setPdfBusy('Preparing the checklist report…');
    try {
      const { jsPDF } = await import('jspdf');
      const { buildChecklistPdf } = await import('./auditChecklistPdf');
      const doc = buildChecklistPdf({ jsPDF, target: a.target, date: fmtDateTime(a.finished_at).slice(0, 10), onpage: crawl?.score, lighthouse: ps ? CATEGORIES.map(([k, l]) => [`${l} (Lighthouse)`, ps.scores[k]]) : [], categories: a.result?.categories || [], home: pages[0] || null, pageCount: pages.length });
      doc.save(`seo-checklist-${hostOf(a.target)}-${(a.finished_at || '').slice(0, 10)}.pdf`);
      toast('Checklist report downloaded');
    } catch (e) { toast(e.message || 'The report could not be created'); } finally { setPdfBusy(''); }
  };
  const rerun = () => sa.launch(normalise(a.target));
  const showTab = (t) => { setTab(t); document.getElementById('report-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  return (
    <div className="space-y-5">
      <Card pad={false}>
        {/* Site, when and how it was audited, and the two actions */}
        <div className="px-6 pt-5 pb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center shrink-0"><Globe size={20} /></span>
            <div className="min-w-0">
              <a href={a.target} target="_blank" rel="noreferrer" className="text-17 font-semibold text-slate-900 hover:text-indigo-600 inline-flex items-center gap-1.5 max-w-full"><span className="truncate">{a.target.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span><ExternalLink size={13} className="text-slate-400 shrink-0" /></a>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-12 text-slate-500">
                <span className="inline-flex items-center gap-1"><Clock size={12} /> Audited {fmtDateTime(a.finished_at)}</span>
                {devicesAvailable.length <= 1 && ps?.strategy && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">{ps.strategy === 'desktop' ? <Monitor size={11} /> : <Smartphone size={11} />}{ps.strategy}</span>}
                {crawl && <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">{pages.length} page{pages.length === 1 ? '' : 's'} crawled</span>}
                {a.fromBusiness && <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600 font-medium">Scheduled audit</span>}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {devicesAvailable.length > 1 && (
              <Segmented label="Lighthouse device" value={device} onChange={setDevice} options={DEVICE_TABS.map(([d, I, l]) => ({ id: d, label: l, icon: I, disabled: !byDevice[d] }))} />
            )}
            {business?.id && <DevLinkButton business={business} toast={toast} />}
            <Button size="sm" icon={Download} busy={Boolean(pdfBusy)} disabled={Boolean(pdfBusy)} onClick={downloadPdf} title="A report with each issue explained, where to change it, the target, and screenshots of your own pages">{pdfBusy || "PDF report"}</Button>
            <Button size="sm" icon={Download} disabled={Boolean(pdfBusy) || !a.result?.categories?.length} onClick={downloadChecklist} title="Every check in twenty categories: failed, warnings, passed and not measured, with the points each fix is worth">Checklist report</Button>
            <Button size="sm" icon={Download} onClick={() => downloadCsv(`seo-audit-issues-${hostOf(a.target)}`, ['Severity', 'Issue'], issues.map(i => [i.level, i.title]))} disabled={!issues.length}>Issues CSV</Button>
            <Button size="sm" variant="primary" icon={RotateCw} busy={sa.busy === 'start' || sa.running} onClick={rerun}>Re-check</Button>
          </div>
        </div>
        {a.error && <div className="mx-6 mt-4 text-12 text-amber-800 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded px-3 py-2">Part of the audit didn't finish, so some scores are missing: {a.error}
          {/ERR_TIMED_OUT|FAILED_DOCUMENT_REQUEST|ERR_CONNECTION|508|503/i.test(String(a.error)) && <div className="mt-1.5 font-medium">In plain words: Google could not open the website in time. This is almost always the web hosting being slow or at its resource limit, not a mistake in the audit. Wait a few minutes, make sure nothing else is crawling the site, then press Re-check. If it keeps happening, ask the hosting company to raise the limits or move to a bigger plan.</div>}</div>}

        <div className={`p-6 grid grid-cols-1 gap-6 items-center ${ps?.screenshot ? 'xl:grid-cols-[300px_minmax(0,1fr)_150px]' : 'xl:grid-cols-[300px_minmax(0,1fr)]'}`}>
          <div className="flex items-center gap-4">
            <ScoreRing score={displayScore ?? 0} label="Overall" size={116} level={lhLevel(displayScore ?? 0)} />
            <div className="min-w-0">
              <span className={`inline-block text-12 font-bold px-2.5 py-0.5 rounded-full ${LH_SOFT[lhLevel(displayScore ?? 0)][2]}`}>{lhWord(displayScore ?? 0)}</span>
              <div className="text-13 text-slate-600 mt-1.5 leading-snug">{verdict(displayScore, issues)}</div>
              {delta !== null && delta !== 0 && <div className={`mt-1.5 text-12 font-semibold inline-flex items-center gap-1 ${delta > 0 ? 'text-emerald-700' : 'text-red-600'}`}>{delta > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(delta)} since {fmtDateTime(prev.finished_at)}</div>}
              <div className="mt-2 flex flex-wrap gap-1">{LEVELS.map(l => counts[l] > 0 && <span key={l} className={`text-10.5 font-bold  px-1.5 py-0.5 rounded ring-1 ring-inset ${TONE[l]}`}>{counts[l]} {l}</span>)}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-5 gap-3">
            {CATEGORIES.map(([k, l, I]) => <CategoryTile key={k} label={l} icon={I} score={ps?.scores?.[k] ?? null} />)}
          </div>
          {ps?.screenshot && (
            <a href={a.target} target="_blank" rel="noreferrer" className="hidden xl:block rounded overflow-hidden border border-slate-200 bg-white shadow-card hover:shadow-card-hover transition-shadow" title="What Google's Chrome saw">
              <div className="h-5 bg-slate-100 flex items-center gap-1 px-2"><span className="w-1.5 h-1.5 rounded-full bg-red-400" /><span className="w-1.5 h-1.5 rounded-full bg-amber-400" /><span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /></div>
              <img src={ps.screenshot} alt={`Screenshot of ${hostOf(a.target)}`} className="w-full max-h-[230px] object-cover object-top" />
            </a>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <div className="xl:col-span-2 space-y-5 min-w-0">
          <AuditSummary report={a} ps={ps} pages={pages} issues={issues} onTab={showTab} />
          <CategoryScores categories={a.result?.categories} pages={pages.length} />
          <div id="report-tabs" className="scroll-mt-24">
            <Tabs value={tab} onChange={setTab} tabs={[
              { id: 'fixes', label: 'Findings', count: issues.length },
              { id: 'research', label: 'Website R&D' },
              { id: 'pages', label: 'Pages', count: pages.length },
              { id: 'speed', label: 'Speed', count: (ps?.speed_problems || []).length },
              { id: 'google', label: 'Google checks', count: (ps?.seo_checks || []).filter(c => c.status === 'fail').length }
            ]} />
          </div>
          {tab === 'research' && (business ? <Suspense fallback={<SkList rows={4} />}><SiteResearch key={business.id} b={business} /></Suspense> : null)}
          {tab === 'fixes' && <Findings issues={issues} business={business} />}
          {tab === 'pages' && (pages.length ? <PagesCard pages={pages} siteIssues={issues} /> : <Card><div className="py-8 text-center text-13 text-slate-500">No pages were crawled in this audit.</div></Card>)}
          {tab === 'speed' && (ps ? <><Vitals ps={ps} /><SpeedProblems problems={ps.speed_problems} /></> : <Card><div className="py-8 text-center text-13 text-slate-500">Google Lighthouse didn't finish for this audit, so there are no speed results. Re-run the audit.</div></Card>)}
          {tab === 'google' && <>{ps && <LighthouseChecks checks={ps.seo_checks || []} />}<LighthouseDetails auditId={ps?.lighthouse_audit_id} target={normalise(a.target)} pages={pages} strategy={ps?.strategy || 'mobile'} fallbackReason={ps?.fallback_reason} /></>}
        </div>
        <aside className="space-y-5 min-w-0 xl:sticky xl:top-24">
          {crawl && <Foundations crawl={crawl} />}
          <Card title="Next" subtitle="After the audit">
            <div className="space-y-2">
              <Button className="w-full" variant="primary" icon={ArrowRight} onClick={() => onNext('schema')}>Structured data (schema)</Button>
            </div>
          </Card>
        </aside>
      </div>
      {toastNode}
    </div>
  );
}
