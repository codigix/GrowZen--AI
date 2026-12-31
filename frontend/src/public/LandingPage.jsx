import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight, ScanSearch, Search, Store, MapPin, Star, Sparkles, Bot, FileBarChart, ShieldCheck, CheckCircle2, Menu, X, Building2, Wand2, LineChart, Mail, XCircle, Gauge, Layers,
  TrendingUp, Workflow, BarChart3, FileText, Lock, RotateCcw, Shield, ClipboardCheck, Eye, ListChecks, Globe, LayoutDashboard as LayoutDashboardIcon
} from 'lucide-react';
import { SITE, GOOGLE_ACCESS } from './site';
import { PLANS, TERMS, inr } from '../platform/plans';
import { api } from '../platform/seoApi';

/**
 * The public home page. Flat colours, one accent, no sections that hide their text.
 * Nothing here shows a number or a result that is not real: the product is described in words, and the audit box on top runs the real free audit.
 */

/* ── Brand ──────────────────────────────────────────────────────────────── */
export const Logo = ({ className = '', iconSize = 'w-10 h-10', textSize = 'text-2xl', showSubtitle = true }) => (
  <span className={`inline-flex items-center gap-3 select-none ${className}`}>
    <span className={`${iconSize} shrink-0 flex items-center justify-center`}>
      <img src="/bevisibe-mark.png" alt="bevisibe Logo" className="w-full h-full object-contain" />
    </span>
    <span className="flex flex-col text-left leading-none">
      <span className="flex items-center gap-1.5">
        <span className={`font-display font-extrabold tracking-tight text-slate-900 ${textSize}`}>bevisibe</span>
        <span className="text-10 font-black px-1.5 py-0.5 rounded-md text-white bg-indigo-600">AI</span>
      </span>
      {showSubtitle && <span className="text-9.5 tracking-[0.18em] text-indigo-600 font-bold mt-1">Google Profile + SEO</span>}
    </span>
  </span>
);

const BTN = 'bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition-colors';
const BTN_LIGHT = 'bg-white border border-slate-300 text-slate-800 font-semibold hover:bg-slate-50 transition-colors';

const Heading = ({ eyebrow, title, text, dark = false, center = true }) => (
  <div className={`max-w-3xl mb-12 ${center ? 'mx-auto text-center' : ''}`}>
    <div className={`text-12 font-bold tracking-[0.14em] uppercase ${dark ? 'text-indigo-300' : 'text-indigo-600'}`}>{eyebrow}</div>
    <h2 className={`mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight font-display ${dark ? 'text-white' : 'text-slate-900'}`}>{title}</h2>
    {text && <p className={`mt-3 text-lg leading-relaxed ${dark ? 'text-slate-300' : 'text-slate-600'}`}>{text}</p>}
  </div>
);

/* ── The audit, first thing on the page ───────────────────────────────────── */
function HeroAudit() {
  const [tool, setTool] = useState('seo');
  const [value, setValue] = useState('');
  const navigate = useNavigate();
  const go = (e) => { e.preventDefault(); const q = value.trim(); navigate(`/free-audit/${tool}${q ? `?q=${encodeURIComponent(q)}` : ''}`); };
  const gmb = tool === 'gmb';
  const I = gmb ? Search : ScanSearch;
  return (
    <div className="rounded-2xl bg-white border border-slate-200 shadow-lg p-4 sm:p-5 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex gap-1 p-1 rounded-lg bg-slate-100" role="tablist" aria-label="What to audit">
          {[['seo', 'Website SEO', ScanSearch], ['gmb', 'Google Business Profile', MapPin]].map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tool === id} onClick={() => { setTool(id); setValue(''); }}
              className={`h-9 px-3.5 rounded-md text-13 font-semibold inline-flex items-center gap-2 cursor-pointer ${tool === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}><Icon size={14} />{label}</button>))}
        </div>
        <span className="text-12 font-semibold text-emerald-700">Free · 3 audits · no account</span>
      </div>
      <form onSubmit={go} className="mt-3 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 flex-1 basis-60">
          <I size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={value} onChange={e => setValue(e.target.value)} aria-label={gmb ? 'Business name and area' : 'Website address'}
            placeholder={gmb ? 'Business name and area, for example Sharma Dental Pune' : 'Your website address, for example example.com'}
            className="h-12 w-full rounded-lg border border-slate-300 pl-10 pr-3 text-15 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-400" />
        </div>
        <button type="submit" className={`h-12 px-6 inline-flex items-center justify-center gap-2 rounded-lg text-14 cursor-pointer ${BTN}`}>Run free audit <ArrowRight size={15} /></button>
      </form>
      <p className="mt-2.5 text-12 text-slate-500">See your score and your three biggest findings now. Continue with Google to unlock every fix and download the PDF.</p>
    </div>
  );
}

/* ── The right-hand panel: bevisibe's OWN project, from the database (GET /public/growth: that one project only) ──
   Nothing here is typed in. If it cannot be loaded, or a figure was not measured, the panel says so. */
const STEP_SECONDS = 2.4;
const CYCLE = STEP_SECONDS * 5 + 2;
const RUN = [
  { icon: ScanSearch, title: 'Audit', says: 'Crawls every page and lists the problems by priority' },
  { icon: ClipboardCheck, title: 'Decide', says: 'Applies your rule: automatic, ask first or never' },
  { icon: Wand2, title: 'Fix', says: 'Applies the fixes in one deploy and logs every change' },
  { icon: Eye, title: 'Verify', says: 'Opens the live page and confirms the change is there' },
  { icon: ListChecks, title: 'Track', says: 'The next audit marks the problem solved' }
];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => 1 - Math.pow(1 - clamp(x), 3);
const dayLabel = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');

function GrowthChart({ seo, local, draw }) {
  const W = 320; const H = 96; const P = 6;
  const days = [...new Set([...seo, ...local].map(p => p.day))].sort();
  if (days.length < 2) return <div className="h-24 flex items-center justify-center text-12 text-slate-400">Not enough days measured yet</div>;
  const x = (d) => P + (days.indexOf(d) / (days.length - 1)) * (W - 2 * P - 34);
  const y = (v) => P + (1 - v / 100) * (H - 2 * P);
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)} ${y(p.score).toFixed(1)}`).join(' ');
  const end = (pts) => pts[pts.length - 1];
  const line = (pts, color) => pts.length > 0 && (
    <g>
      <path d={path(pts)} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - draw} vectorEffect="non-scaling-stroke" />
      {draw > 0.98 && <><circle cx={x(end(pts).day)} cy={y(end(pts).score)} r="3.5" fill="#fff" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" /><text x={x(end(pts).day) + 7} y={y(end(pts).score) + 4} fontSize="11" fontWeight="700" fill={color}>{end(pts).score}</text></>}
    </g>);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-28" preserveAspectRatio="none" role="img" aria-label="SEO score and Local score of bevisibe over the days measured">
      {[0, 50, 100].map(v => <line key={v} x1={P} x2={W - 34} y1={y(v)} y2={y(v)} stroke="#e2e8f0" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />)}
      {line(seo, '#4f46e5')}{line(local, '#0d9488')}
    </svg>
  );
}

function LiveRun() {
  const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [g, setG] = React.useState(undefined); // undefined = loading, null = could not load
  const [t, setT] = React.useState(reduced ? CYCLE : 0);
  const [age, setAge] = React.useState(reduced ? 9 : 0);
  React.useEffect(() => { api('/public/growth').then(setG).catch(() => setG(null)); }, []);
  React.useEffect(() => {
    if (reduced) return undefined;
    let raf; let last = 0; const start = performance.now();
    const loop = (now) => { if (now - last > 60) { last = now; const s = Math.max(0, now - start) / 1000; setT(s % CYCLE); setAge(s); } raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [reduced]);
  const up = reduced || !g ? 1 : ease((age - 0.3) / 1.6);        // count-up and line draw-in, once, after the data arrives
  const stepNow = clamp(Math.floor(t / STEP_SECONDS), 0, 4);
  const finished = t >= STEP_SECONDS * 5;
  const ok = g && g.found;
  const seo = ok ? g.seo : []; const local = ok ? g.local : [];
  const last = (a) => (a.length ? a[a.length - 1] : null);
  const first = (a) => (a.length ? a[0] : null);
  const A = ok ? g.actions : null;
  const tile = (label, value, sub, tone) => (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="text-11.5 font-semibold text-slate-500">{label}</div>
      <div className={`mt-1 font-extrabold tabular-nums leading-none ${value == null ? 'text-14 text-slate-400' : `text-3xl ${tone}`}`}>{value == null ? 'not measured' : value}</div>
      <div className="mt-1.5 text-11.5 text-slate-500">{sub}</div>
    </div>
  );
  const scaled = (v) => (v == null ? null : Math.round(v * up));
  const seoNow = last(seo);
  return (
    <div className="rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 border-b border-slate-200">
        <span className="flex gap-1.5" aria-hidden><i className="w-2.5 h-2.5 rounded-full bg-rose-400" /><i className="w-2.5 h-2.5 rounded-full bg-amber-400" /><i className="w-2.5 h-2.5 rounded-full bg-emerald-400" /></span>
        <span className="mx-auto text-11.5 font-medium text-slate-500">bevisibe · our own growth</span>
        <span className="inline-flex items-center gap-1.5 text-10.5 font-bold text-emerald-800 bg-emerald-100 rounded px-1.5 py-0.5"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />LIVE</span>
      </div>

      <div className="p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0"><div className="text-14 font-bold text-slate-900 truncate">{ok ? g.name : 'bevisibe'}</div><div className="text-11.5 text-slate-500 truncate">{ok ? `${g.host} · tracked ${g.tracked_days} days, ${dayLabel(g.since)} to ${dayLabel(g.until)}` : 'Our own website, tracked with our own software'}</div></div>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-11.5 font-bold shrink-0 ${finished ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'}`}>
            <span className={`w-2 h-2 rounded-full ${finished ? 'bg-emerald-500' : 'bg-indigo-500 animate-pulse'}`} />{finished ? 'Loop complete' : `Autopilot · ${RUN[stepNow].title}`}
          </span>
        </div>

        {(g === null || (g && !g.found)) && <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-12.5 text-amber-800">Our own growth figures could not be loaded just now. Nothing is shown rather than a guess.</div>}

        <div className="grid grid-cols-3 gap-2.5">
          {tile('Latest site audit', ok ? scaled(g.site_audit.score) : null, ok && g.site_audit.at ? `out of 100, ${dayLabel(g.site_audit.at)}` : 'out of 100', 'text-slate-900')}
          {tile('SEO score tracked', ok && seoNow ? scaled(seoNow.score) : null, ok && first(seo) ? `was ${first(seo).score} on ${dayLabel(first(seo).day)}` : 'out of 100', 'text-indigo-600')}
          {tile('Growth actions verified', ok ? scaled(A.verified) : null, ok ? `of ${A.total} tracked` : 'on the live site', 'text-emerald-600')}
        </div>

        <div className="rounded-xl border border-slate-200 p-3.5">
          <div className="flex items-center justify-between text-12.5"><span className="font-semibold text-slate-800">Score by day</span>
            <span className="flex items-center gap-3 text-11.5 text-slate-600"><span className="inline-flex items-center gap-1.5"><i className="w-3 h-0.5 bg-indigo-600 rounded" />SEO</span><span className="inline-flex items-center gap-1.5"><i className="w-3 h-0.5 bg-teal-600 rounded" />Local</span></span></div>
          <div className="mt-2">{ok ? <GrowthChart seo={seo} local={local} draw={up} /> : <div className="h-28" />}</div>
          <div className="text-11.5 text-slate-500">{ok ? `Measured on the days the tracker ran. SEO ${first(seo)?.score ?? 'n/a'} to ${seoNow?.score ?? 'n/a'}, Local ${first(local)?.score ?? 'n/a'} to ${last(local)?.score ?? 'n/a'}.` : ''}</div>
        </div>

        <div>
          <div className="flex items-center gap-1" aria-hidden>
            {RUN.map((s, i) => {
              const st = finished || i < stepNow ? 'done' : i === stepNow ? 'active' : 'wait';
              return (
                <React.Fragment key={s.title}>
                  <div className={`flex-1 min-w-0 rounded-lg px-2 py-1.5 text-center transition-colors duration-300 ${st === 'done' ? 'bg-emerald-50 text-emerald-700' : st === 'active' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
                    <s.icon size={14} className="mx-auto" /><div className="mt-0.5 text-10.5 font-semibold truncate">{s.title}</div>
                  </div>
                  {i < RUN.length - 1 && <span className="w-1.5 h-0.5 bg-slate-300 shrink-0" />}
                </React.Fragment>);
            })}
          </div>
          <div className="mt-2 text-12.5 text-slate-600 min-h-[20px]"><b className="text-slate-900">{RUN[stepNow].title}:</b> {RUN[stepNow].says}</div>
        </div>
      </div>
      <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-11.5 text-slate-500">This is bevisibe's own website, read from our database and refreshed every 10 minutes. No client is shown.</div>
    </div>
  );
}

/* ── Free versus unlocked ─────────────────────────────────────────────────── */
const FREE_ROWS = [
  ['Run the audit', 'Free, 3 times per tool, no account', 'Same 3 per tool: signing in adds none'],
  ['Overall score and the score of each area', true, true],
  ['Your three biggest findings', true, true],
  ['Every finding with exactly what to change', false, true],
  ['Page-by-page detail and the speed breakdown', false, true],
  ['Download the report (PDF) and the data', false, true]
];
const Cell = ({ v }) => (typeof v === 'string' ? <span className="text-13 text-slate-700">{v}</span> : v ? <CheckCircle2 size={18} className="text-emerald-600 mx-auto" /> : <Lock size={15} className="text-slate-400 mx-auto" />);

function FreeSection() {
  return (
    <section id="free-audit" className="py-20 bg-white border-y border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Heading eyebrow="Free tools" title="Audit your website and Google profile, free" text="Two audits, 3 runs each. Continue with Google to unlock the full report and download it." />
        <div className="grid lg:grid-cols-5 gap-8 items-start">
          <div className="lg:col-span-3 rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-12 font-bold text-slate-600">
                <tr><th className="px-4 py-3">What you get</th><th className="px-4 py-3 text-center w-40">No account</th><th className="px-4 py-3 text-center w-40">Google sign-in</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {FREE_ROWS.map(([label, a, b]) => (
                  <tr key={label}><td className="px-4 py-3 text-14 text-slate-800">{label}</td><td className="px-4 py-3 text-center"><Cell v={a} /></td><td className="px-4 py-3 text-center"><Cell v={b} /></td></tr>))}
              </tbody>
            </table>
          </div>
          <div className="lg:col-span-2 grid gap-4">
            {[
              { to: '/free-audit/seo', icon: ScanSearch, title: 'Free SEO audit', text: 'Speed, search readiness, security, content and AI readiness for any website.' },
              { to: '/free-audit/gmb', icon: MapPin, title: 'Free Google Business Profile audit', text: 'Score a profile and compare it with the businesses near it on Google Maps.' }
            ].map(t => (
              <Link key={t.to} to={t.to} className="group rounded-2xl border border-slate-200 bg-white p-5 flex items-start gap-4 hover:border-indigo-300 transition-colors">
                <span className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0"><t.icon size={20} /></span>
                <span className="min-w-0 flex-1"><span className="block text-16 font-bold text-slate-900">{t.title}</span><span className="block text-13.5 text-slate-600 mt-0.5">{t.text}</span></span>
                <ArrowRight size={18} className="text-slate-400 group-hover:text-indigo-600 mt-1 shrink-0" />
              </Link>))}
            <p className="text-12.5 text-slate-500">Continue with Google asks only for your name and email. Audits are held in memory for an hour and are never saved.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── What it covers ───────────────────────────────────────────────────────── */
const AREAS = [
  { icon: Store, title: 'Google Business Profile', text: 'Manage every client\'s profile from one workspace and publish changes straight to Google.',
    points: ['Edit hours, categories, services, address and attributes', 'Photos and posts, with approval where it matters', 'Reviews: positive replies run on their own, the rest wait for you', 'Local rank grid, citations and a profile health score'] },
  { icon: TrendingUp, title: 'SEO', text: 'Find what holds the website back, then track where it ranks.',
    points: ['Technical crawl with Core Web Vitals, and page indexing', 'Keyword research, mapping and rank tracking', 'Competitors, backlinks and a spam-only disavow file', 'Fixes ranked by impact, with the page each belongs to'] },
  { icon: FileText, title: 'Blogs & content', text: 'Plan what to write, write it from real business facts, publish on a schedule.',
    points: ['Topic research from trending searches', 'AI articles that never invent services or facts', 'Content calendar and publishing to the website', 'Track the links each post earns'] },
  { icon: Bot, title: 'AI search', text: 'Be named when people ask ChatGPT, Gemini and Google\'s AI answers.',
    points: ['AI visibility: prompts, cited sources, brand mentions', 'AI readiness: llms.txt, bot access, structured data', 'ChatGPT business claim, profile and feed', 'Search experience: Core Web Vitals and conversions'] },
  { icon: BarChart3, title: 'Traffic & market', text: 'See who visits, what brings them, and what competitors change.',
    points: ['Website traffic and where visitors come from', 'Search Console and Analytics in one view', 'Domain overview, organic rankings, top pages', 'Competitor watch'] },
  { icon: FileBarChart, title: 'Results & reports', text: 'Show clients the results and keep the team organised.',
    points: ['Dashboard of every client over any date range', 'Growth Plan and weekly review', 'Client reports with PDF export, sent on a schedule', 'Leads, approval queue, activity log, team permissions'] }
];

function Areas() {
  return (
    <section id="features" className="py-20 bg-body">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Heading eyebrow="One workspace" title="Google Business Profile and the whole SEO process, together" text="Everything a client needs, from the Google profile to the website, in one place." />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {AREAS.map(a => (
            <div key={a.title} className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col">
              <span className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><a.icon size={20} /></span>
              <h3 className="mt-4 text-18 font-bold text-slate-900 font-display">{a.title}</h3>
              <p className="mt-1 text-14 text-slate-600 leading-relaxed">{a.text}</p>
              <ul className="mt-4 space-y-2 text-13.5 text-slate-700">
                {a.points.map(p => <li key={p} className="flex items-start gap-2"><CheckCircle2 size={15} className="text-indigo-600 shrink-0 mt-0.5" /><span>{p}</span></li>)}
              </ul>
            </div>))}
        </div>
      </div>
    </section>
  );
}

/* ── SEO Autopilot ────────────────────────────────────────────────────────── */
const LOOP = [
  { icon: ScanSearch, title: 'Audit', text: 'Crawls the site every day and lists every problem with the page it is on.' },
  { icon: ClipboardCheck, title: 'Decide', text: 'Looks up your rule for that kind of action: automatic, ask first, or never.' },
  { icon: Wand2, title: 'Fix', text: 'Changes the site itself, or opens a change for you to approve. One run, one deploy.' },
  { icon: Eye, title: 'Verify live', text: 'Reads the live page afterwards. If an old version still shows, it says why: cache, a redirect or the template.' },
  { icon: ListChecks, title: 'Track', text: 'A problem is solved only when the next audit no longer finds it. Otherwise it tries again, then hands it to a person.' }
];
const DOES = [
  { icon: FileText, title: 'Fixes the website', text: 'Titles, meta descriptions, canonical tags, structured data (with address and social profiles), script loading, and the code of the site\'s own templates.' },
  { icon: Globe, title: 'Gets pages found', text: 'Checks the sitemap, submits new and changed pages through IndexNow, places the key file itself, and inspects pages in Google Search Console.' },
  { icon: Sparkles, title: 'Publishes blog posts', text: 'Turns a keyword that needs a page into a blog post written from the business\'s real details, and publishes it to the site.' },
  { icon: Bot, title: 'Prepares for AI search', text: 'Adds the files and markup AI tools read, such as AGENTS.md and structured data, so the business is easier to quote.' },
  { icon: RotateCcw, title: 'Repairs broken links', text: 'Adds a redirect only for an address that currently gives a "not found" error, so a working page is never moved.' },
  { icon: ShieldCheck, title: 'Says what it cannot do', text: 'When a fix needs a developer or a connection, it tells you who has to act and why, instead of going quiet.' }
];
const CONNECT = ['WordPress', 'Shopify', 'Webflow', 'GitHub', 'GitLab', 'Netlify', 'React and Next.js sites', 'FTP / SFTP'];
const PROMISES = [
  'Never changes the address of an existing page, so links and rankings you already have are safe.',
  'New pages are blog posts only, and only from facts the business has given: nothing is invented.',
  'Every change is written to a change log kept inside the website, and can be undone.',
  'Anything uncertain waits for your approval, or is left alone.'
];

function Autopilot({ to, signedIn }) {
  return (
    <section id="autopilot" className="py-24 bg-slate-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Heading dark eyebrow="New: SEO Autopilot" title="SEO that runs itself, inside your rules"
          text="An agent audits the website every day, fixes what is safe, publishes content, and checks the live site to make sure each fix worked." />

        {/* The loop */}
        <ol className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {LOOP.map((s, i) => (
            <li key={s.title} className="relative rounded-2xl bg-slate-800 border border-slate-700 p-5">
              <div className="flex items-center justify-between">
                <span className="w-10 h-10 rounded-xl bg-indigo-500 text-white flex items-center justify-center"><s.icon size={19} /></span>
                <span className="text-13 font-bold text-slate-500">STEP {i + 1}</span>
              </div>
              <h3 className="mt-3.5 text-17 font-bold text-white font-display">{s.title}</h3>
              <p className="mt-1.5 text-13.5 text-slate-300 leading-relaxed">{s.text}</p>
              {i < LOOP.length - 1 && <ArrowRight size={16} className="hidden lg:block absolute -right-3 top-1/2 -translate-y-1/2 text-slate-500 z-10" />}
            </li>))}
        </ol>

        {/* What it does, and how you control it */}
        <div className="mt-8 grid lg:grid-cols-5 gap-5">
          <div className="lg:col-span-3 rounded-2xl bg-slate-800 border border-slate-700 p-6">
            <h3 className="text-18 font-bold text-white font-display">What it does for you</h3>
            <div className="mt-5 grid sm:grid-cols-2 gap-x-6 gap-y-5">
              {DOES.map(d => (
                <div key={d.title} className="flex items-start gap-3">
                  <span className="w-9 h-9 rounded-lg bg-slate-700 text-indigo-300 flex items-center justify-center shrink-0"><d.icon size={17} /></span>
                  <div><div className="text-14.5 font-semibold text-white">{d.title}</div><p className="mt-0.5 text-13 text-slate-300 leading-relaxed">{d.text}</p></div>
                </div>))}
            </div>
          </div>

          <div className="lg:col-span-2 flex flex-col gap-5">
            <div className="rounded-2xl bg-white p-6">
              <div className="flex items-center justify-between gap-2"><h3 className="text-18 font-bold text-slate-900 font-display">You set the rules</h3><span className="text-11 font-semibold text-slate-500">Example of the setting</span></div>
              <p className="mt-1 text-13.5 text-slate-600">For each kind of action, choose what the agent may do.</p>
              <ul className="mt-4 space-y-3">
                {[['Fix titles, descriptions and tags', 0], ['Add structured data', 0], ['Publish blog posts', 1], ['Change template code', 1]].map(([label, on]) => (
                  <li key={label} className="flex items-center justify-between gap-3">
                    <span className="text-13.5 text-slate-800">{label}</span>
                    <span className="inline-flex rounded-lg bg-slate-100 p-0.5 text-11.5 font-semibold shrink-0">
                      {['Automatic', 'Ask first', 'Never'].map((o, k) => <span key={o} className={`px-2.5 py-1 rounded-md ${k === on ? 'bg-indigo-600 text-white' : 'text-slate-500'}`}>{o}</span>)}
                    </span>
                  </li>))}
              </ul>
              <p className="mt-4 text-12 text-slate-500">Each project has its own rules, and automation is switched on per project, only when you allow it.</p>
            </div>
            <div className="rounded-2xl bg-slate-800 border border-slate-700 p-6">
              <h3 className="text-16 font-bold text-white font-display">Connects to your site</h3>
              <div className="mt-3 flex flex-wrap gap-2">{CONNECT.map(c => <span key={c} className="px-3 py-1.5 rounded-full bg-slate-700 text-12.5 font-medium text-slate-100">{c}</span>)}</div>
              <p className="mt-3 text-12.5 text-slate-400">On a site kept in Git, one run becomes one commit, so the host builds once.</p>
            </div>
          </div>
        </div>

        {/* Promises */}
        <div className="mt-5 rounded-2xl bg-slate-800 border border-slate-700 p-6">
          <h3 className="text-18 font-bold text-white font-display">Built to be safe on a live website</h3>
          <ul className="mt-4 grid md:grid-cols-2 gap-x-8 gap-y-3">
            {PROMISES.map(p => <li key={p} className="flex items-start gap-2.5 text-14 text-slate-200"><CheckCircle2 size={17} className="text-emerald-400 shrink-0 mt-0.5" /><span>{p}</span></li>)}
          </ul>
        </div>

        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link to={to} className={`px-8 py-3 inline-flex items-center justify-center gap-2 rounded-lg text-15 ${BTN}`}>{signedIn ? 'Open SEO Autopilot' : 'Get started with SEO Autopilot'} <ArrowRight size={16} /></Link>
          <Link to="/free-audit/seo" className="px-8 py-3 inline-flex items-center justify-center gap-2 rounded-lg text-15 font-semibold text-white border border-slate-500 hover:bg-slate-800">See what it would fix: free audit</Link>
        </div>
      </div>
    </section>
  );
}

/* ── How it works ─────────────────────────────────────────────────────────── */
const STEPS = [
  { icon: Building2, title: 'Connect the client', text: 'Sign in with the Google account that manages the profile, pick the locations, add the website.' },
  { icon: ScanSearch, title: 'Audit everything', text: 'Profile health, reviews, rankings, a website crawl, keywords and competitors. Try it first with the free audits.' },
  { icon: Wand2, title: 'Improve from one place', text: 'Edit the profile, publish posts, write content, and let SEO Autopilot fix the website.' },
  { icon: LineChart, title: 'Run and report', text: 'Routine work runs on its own, risky items wait for approval, and the dashboard and monthly report show the results.' }
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="py-20 bg-white border-y border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Heading eyebrow="Workflow" title="From connecting a client to reporting results" />
        <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-slate-200 p-6">
              <div className="flex items-center justify-between"><span className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center"><s.icon size={20} /></span><span className="text-2xl font-black text-slate-300 font-display">0{i + 1}</span></div>
              <h3 className="mt-4 text-17 font-bold text-slate-900 font-display">{s.title}</h3>
              <p className="mt-1.5 text-14 text-slate-600 leading-relaxed">{s.text}</p>
            </li>))}
        </ol>
      </div>
    </section>
  );
}

/* ── Before / after ───────────────────────────────────────────────────────── */
function Compare() {
  const before = ['Logging in to each Google account to edit a profile', 'One tool for rankings, another for audits, another for reviews', 'Review replies written from scratch, days late', 'A ranking drop found only after calls fall', 'Reports assembled by hand each month'];
  const after = ['Every client\'s Google profile, reviews and rankings in one workspace', 'Profile edits, photos and posts sent to Google when you save', 'Routine tasks, such as positive-review replies and the weekly post, run by themselves', 'Site audits, keywords, competitors and backlinks, with SEO Autopilot fixing the website', 'Client reports with PDF export, plus leads and conversions'];
  return (
    <section className="py-20 bg-body">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Heading eyebrow="The shift" title="Stop juggling separate tools for every client" />
        <div className="grid md:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white border border-slate-200 p-7">
            <div className="text-12 font-bold tracking-wider uppercase text-rose-600">Separate tools</div>
            <ul className="mt-4 space-y-3.5">{before.map(p => <li key={p} className="flex items-start gap-3 text-15 text-slate-600"><XCircle size={18} className="text-rose-500 shrink-0 mt-0.5" />{p}</li>)}</ul>
          </div>
          <div className="rounded-2xl bg-white border-2 border-indigo-600 p-7">
            <div className="text-12 font-bold tracking-wider uppercase text-indigo-600">The bevisibe workspace</div>
            <ul className="mt-4 space-y-3.5">{after.map(p => <li key={p} className="flex items-start gap-3 text-15 text-slate-800"><CheckCircle2 size={18} className="text-indigo-600 shrink-0 mt-0.5" />{p}</li>)}</ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Google safety ────────────────────────────────────────────────────────── */
function Safety() {
  return (
    <section id="security" className="py-20 bg-white border-y border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Heading eyebrow="Security & compliance" title="How bevisibe uses and protects Google data" text="We follow the Google API Services User Data Policy, including the Limited Use requirements." />
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {GOOGLE_ACCESS.map(a => (
            <div key={a.product} className="rounded-2xl bg-slate-50 border border-slate-200 p-6">
              <div className="flex items-center justify-between gap-2"><h3 className="text-16 font-bold text-slate-900 font-display">{a.product}</h3><ShieldCheck size={19} className="text-indigo-600 shrink-0" /></div>
              <code className="mt-2.5 block w-fit max-w-full text-11.5 text-indigo-700 bg-white border border-slate-200 rounded-md px-2.5 py-1 break-all">{a.scope}</code>
              <p className="mt-3 text-14 text-slate-600 leading-relaxed"><strong className="text-slate-900">What we use it for:</strong> {a.use}</p>
              <p className="mt-3 text-13 text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 flex items-start gap-2"><CheckCircle2 size={15} className="shrink-0 mt-0.5" /><span>{a.never}</span></p>
            </div>))}
        </div>
        <div className="mt-6 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-6 text-14 text-slate-700 leading-relaxed">
          <h4 className="text-16 font-bold text-slate-900 flex items-center gap-2 font-display"><Shield size={18} className="text-indigo-600" />Google Limited Use commitment</h4>
          <p className="mt-2">bevisibe's use and transfer to any other app of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer" className="text-indigo-700 underline font-semibold">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
          <p className="mt-2">Your Google data is never sold, never shared with advertisers, and never used to train public AI models. Revoke access any time at <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer" className="text-indigo-700 underline font-semibold">myaccount.google.com/permissions</a>. Read our <Link to="/privacy" className="text-indigo-700 underline font-semibold">Privacy Policy</Link>.</p>
        </div>
      </div>
    </section>
  );
}

/* ── Pricing ──────────────────────────────────────────────────────────────── */
function Pricing({ to, signedIn }) {
  const [term, setTerm] = useState(6);
  return (
    <section id="pricing" className="py-20 bg-body">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Heading eyebrow="Plans" title="Plans for growing businesses and agencies" text="Pick the plan that fits your clients; change it any time." />
        <div className="flex justify-center mb-8">
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1" role="group" aria-label="Billing term">
            {TERMS.map(m => <button key={m} type="button" onClick={() => setTerm(m)} aria-pressed={term === m} className={`px-5 h-10 rounded-lg text-14 font-semibold ${term === m ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{m} months{m === 12 && <span className={`ml-2 text-11 font-bold rounded px-1.5 py-0.5 ${term === 12 ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-700'}`}>Best value</span>}</button>)}
          </div>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
          {PLANS.map(p => (
            <div key={p.name} className={`relative rounded-2xl bg-white p-7 flex flex-col ${p.popular ? 'border-2 border-indigo-600 shadow-lg' : 'border-2 border-slate-200'}`}>
              {p.popular && <span className="absolute -top-3 left-6 text-11 font-bold px-3 py-1 rounded-full bg-indigo-600 text-white">Recommended</span>}
              <h3 className="text-xl font-bold text-slate-900 font-display">{p.name}</h3>
              <p className="text-13 text-slate-500 mt-1 min-h-[40px]">{p.who}</p>
              <div className="mt-4"><div className="text-32 font-extrabold text-slate-900 font-display leading-none">{inr(p.terms[term])}</div><div className="mt-1.5 text-12.5 text-slate-500">for {term} months + GST</div><div className="text-12.5 text-slate-500">About {inr(Math.round(p.terms[term] / term))} a month, billed once for the term</div></div>
              <ul className="mt-5 pt-5 border-t border-slate-200 space-y-2.5 text-14 text-slate-600 flex-1">
                {p.includes.map(f => <li key={f} className="flex items-start gap-2.5"><CheckCircle2 size={16} className="text-indigo-600 shrink-0 mt-0.5" /><span>{f}</span></li>)}
              </ul>
              <Link to={to} className={`mt-7 h-11 inline-flex items-center justify-center rounded-lg text-14 ${p.popular ? BTN : BTN_LIGHT}`}>{signedIn ? 'Access plan' : 'Get started'}</Link>
            </div>))}
        </div>
        <p className="mt-6 text-center text-14 text-slate-600"><b className="text-slate-900">Our recommendation:</b> Growth on a 12 month term for most businesses with a website. It runs SEO Autopilot weekly and applies the safe fixes for you, and adds weekly rank tracking and technical checks, and the longer term has the lowest monthly cost. Choose Starter for a single location, Pro for competitive markets and Agency for many clients.</p>
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            [Lock, 'Secure payments', 'Payments are handled by our payment provider. Your card details never reach our servers.'],
            [FileText, 'Tax invoice for every payment', 'A GST invoice is issued for each payment, ready for your accounts.'],
            [RotateCcw, 'Pay once for the term', 'Pick a 3, 6 or 12 month term and pay once for it. Amounts shown exclude GST.'],
            [ShieldCheck, 'No hidden charges', 'You see the full amount before you pay. Nothing is added later.']
          ].map(([I, t, d]) => (
            <div key={t} className="flex items-start gap-3"><span className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0"><I size={18} /></span><div><div className="text-14 font-semibold text-slate-900">{t}</div><div className="text-13 text-slate-500 mt-0.5">{d}</div></div></div>))}
        </div>
      </div>
    </section>
  );
}

/* ── Questions, all open ──────────────────────────────────────────────────── */
const FAQS = [
  { q: 'Are the SEO audit and the Google Business Profile audit really free?', a: 'Yes. Paste a website address (or search for a business on Google Maps) and run it: no account is needed, and you can run each tool 3 times. You see the overall score, the score for each area and your three biggest findings straight away. To see every finding with exactly what to change, and to download the PDF report, continue with Google: it takes one click and we only read your name and email.' },
  { q: 'What does "Continue with Google" give me on the free audit?', a: 'It unlocks the full report of the audit you just ran: every finding with its fix, the page-by-page detail, and the PDF and data downloads. Signing in does not add audits: every account has the same 3 free audits per tool. It creates a free account that can use the audit tools only; it does not connect your Google Business Profile or touch any of your data.' },
  { q: 'What does bevisibe AI include?', a: 'Two things in one workspace. First, Google Business Profile management: connect a client’s Google account, edit the profile, photos and posts, and handle reviews. Second, the SEO process around it: site audits, page indexing, organic and local rankings, keyword research, competitor and backlink analysis, AI content and blogs, AI search visibility, traffic, leads and client reports. SEO Autopilot ties the website side together by auditing, fixing and publishing within your rules.' },
  { q: 'What is SEO Autopilot, and does it change my website without asking?', a: 'SEO Autopilot audits the website every day and fixes the problems it can fix safely, such as titles, descriptions, structured data and canonical tags. For each kind of action you choose: do it automatically, ask me first, or never. It works with WordPress, Shopify, Webflow and sites kept on GitHub or GitLab. Every change is recorded and can be undone, and a problem is marked solved only when the next audit no longer finds it.' },
  { q: 'Does bevisibe AI change my Google profile without my permission?', a: 'Routine, low-risk items run on their own by default: replies to 4-5★ reviews and the weekly post. Anything riskier waits for your approval first: replies to 1-3★ reviews, profile changes, website fixes and outreach. Details you edit yourself, such as hours, phone or description, are saved and sent to your Google Business Profile when you press Save. You can change which items run automatically, or switch autopilot off, in the Playbook.' },
  { q: 'How does bevisibe comply with Google OAuth & API Limited Use Policies?', a: 'We strictly adhere to Google API Services User Data Policy, including Limited Use requirements. Google data accessed through our platform is used solely to provide your requested features (ranking intelligence, profile management, and review syncing). We never sell your data, never use it for advertising, and never use client data to train public AI models.' },
  { q: 'Can marketing agencies manage multiple client locations?', a: 'Yes. bevisibe AI is built for agencies, multi-location franchises and local marketing consultants. You can switch between client businesses with one click, assign team member permissions, and generate white-label monthly PDF reports.' },
  { q: 'How accurate is the AI-generated local content and review replies?', a: 'bevisibe enforces a strict Fact-Locking system. AI drafts are grounded strictly in your verified business profile data, operating hours, real reviews, and actual geographic service areas. It never invents services or makes false promises.' },
  { q: 'Can I disconnect my Google accounts or delete my data at any time?', a: 'Yes. You can revoke Google permissions at any moment from your bevisibe dashboard or at myaccount.google.com/permissions. You can also request total account deletion, and all stored data is permanently scrubbed within 30 days.' }
];

function Faq() {
  return (
    <section id="faq" className="py-20 bg-white border-t border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Heading eyebrow="Answers" title="Frequently asked questions" text="What is included, how the free audits work, and how Google data is used." />
        <dl className="grid md:grid-cols-2 gap-x-10 gap-y-8">
          {FAQS.map(f => (
            <div key={f.q}>
              <dt className="text-16 font-bold text-slate-900 font-display">{f.q}</dt>
              <dd className="mt-1.5 text-14.5 text-slate-600 leading-relaxed">{f.a}</dd>
            </div>))}
        </dl>
        <p className="mt-10 text-center text-14.5 text-slate-500">Have a custom agency requirement? <a href={SITE.email ? `mailto:${SITE.email}` : undefined} className="text-indigo-700 font-bold hover:underline">Contact our team</a></p>
      </div>
    </section>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────────── */
export default function LandingPage({ user }) {
  const [menu, setMenu] = useState(false);
  const signedIn = Boolean(user);
  const free = String(user?.role || '').toLowerCase() === 'free';
  const start = signedIn && !free ? '/dashboard' : free ? '/free-audit/seo' : '/get-started';
  const startLabel = signedIn ? (free ? 'Free audits' : 'Command Center') : 'Get Started';
  const nav = [['#free-audit', 'Free Audit'], ['#features', 'Features'], ['#autopilot', 'Autopilot'], ['#how-it-works', 'How It Works'], ['#security', 'Google Safety'], ['#pricing', 'Pricing'], ['#faq', 'FAQ']];

  return (
    <div className="min-h-screen bg-body text-slate-800 selection:bg-indigo-100 font-sans antialiased overflow-x-hidden">
      <div className="bg-slate-900 text-slate-200 text-13 px-4 h-11 flex items-center">
        <div className="max-w-7xl mx-auto w-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-10.5 font-bold shrink-0"><Sparkles size={11} /> NEW</span>
            <span className="truncate"><b className="text-white">SEO Autopilot</b><span className="hidden sm:inline"> audits your site daily and fixes what is safe to fix.</span></span>
          </div>
          <div className="hidden lg:flex items-center gap-5 text-12.5 text-slate-300 shrink-0">
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={13} className="text-emerald-400" />3 free audits per tool</span>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={13} className="text-emerald-400" />Connects to {CONNECT.length} site platforms</span>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={13} className="text-emerald-400" />Every change logged</span>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <a href="#autopilot" className="hidden md:inline-flex font-semibold text-indigo-300 hover:text-white items-center gap-1">See how it works <ArrowRight size={12} /></a>
            <Link to="/free-audit/seo" className="h-8 px-3.5 inline-flex items-center gap-1.5 rounded-md bg-white text-slate-900 font-semibold text-13 hover:bg-indigo-50">Free audit <ArrowRight size={12} /></Link>
          </div>
        </div>
      </div>

      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a href="#top" aria-label="bevisibe AI home"><Logo iconSize="w-10 h-10" textSize="text-xl" /></a>
          <nav className="hidden xl:flex items-center gap-1">
            {nav.map(([href, label]) => <a key={href} href={href} className="px-3 py-2 rounded-md text-13.5 font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100">{label}</a>)}
          </nav>
          <div className="flex items-center gap-2.5">
            {!signedIn && <Link to="/login" className="hidden sm:inline-flex px-4 py-2 text-14 font-semibold text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100">Sign In</Link>}
            <Link to={start} className={`h-11 px-5 inline-flex items-center gap-2 rounded-lg text-14 ${BTN}`}><span>{startLabel}</span><ArrowRight size={15} /></Link>
            <button type="button" onClick={() => setMenu(m => !m)} className="xl:hidden p-2.5 rounded-lg text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer" aria-label="Toggle navigation menu">{menu ? <X size={20} /> : <Menu size={20} />}</button>
          </div>
        </div>
        {menu && (
          <div className="xl:hidden bg-white border-t border-slate-200 px-5 py-3">
            {nav.map(([href, label]) => <a key={href} href={href} onClick={() => setMenu(false)} className="block py-2.5 text-15 font-medium text-slate-800 border-b border-slate-100">{label}</a>)}
            {!signedIn && <Link to="/login" className="block py-2.5 text-15 font-semibold text-indigo-700">Sign In</Link>}
          </div>)}
      </header>

      <main id="top">
        {/* Hero: the audit first */}
        <section id="overview" className="py-6 sm:py-8 bg-body lg:min-h-[calc(100vh-108px)] flex items-center">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-slate-200 text-12 font-bold tracking-wider text-slate-700"><span className="w-2 h-2 rounded-full bg-emerald-500" />FREE SEO AUDIT + GOOGLE PROFILE AUDIT</div>
              <h1 className="mt-4 text-4xl sm:text-5xl xl:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.08] font-display">
                Is your website and Google profile <span className="text-indigo-600">ready to rank?</span>
              </h1>
              <p className="mt-3 text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">Get your score in about a minute, with the three biggest things to fix. Then run the whole SEO process for every client from one workspace.</p>
              <div className="mt-5 max-w-2xl"><HeroAudit /></div>
              <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-13 text-slate-600 font-medium">
                <span className="inline-flex items-center gap-2"><CheckCircle2 size={16} className="text-emerald-600" />3 free audits, no account</span>
                <span className="inline-flex items-center gap-2"><CheckCircle2 size={16} className="text-indigo-600" />Official Google APIs</span>
                <span className="inline-flex items-center gap-2"><CheckCircle2 size={16} className="text-teal-600" />Audits are never saved</span>
              </div>
            </div>
            <div className="lg:col-span-6"><LiveRun /></div>
          </div>
        </section>

        {/* Works with */}
        <section className="py-7 bg-white border-y border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4">
            <span className="text-14 font-semibold text-slate-600">Works with the Google services your clients already use:</span>
            <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-2 text-14 font-medium text-slate-500">
              <span className="inline-flex items-center gap-2"><Store size={16} className="text-blue-600" />Business Profile</span>
              <span className="inline-flex items-center gap-2"><TrendingUp size={16} className="text-indigo-600" />Search Console</span>
              <span className="inline-flex items-center gap-2"><MapPin size={16} className="text-rose-600" />Maps</span>
              <span className="inline-flex items-center gap-2"><Gauge size={16} className="text-amber-500" />Lighthouse</span>
              <span className="inline-flex items-center gap-2"><Bot size={16} className="text-emerald-600" />Gemini & Groq</span>
            </div>
          </div>
        </section>

        <FreeSection />
        <Areas />
        <Autopilot to={start} signedIn={signedIn} />
        <HowItWorks />
        <Compare />
        <Safety />
        <Pricing to={start} signedIn={signedIn} />
        <Faq />

        {/* Final call */}
        <section className="py-16 bg-slate-900">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight font-display">Start with a free audit</h2>
            <p className="mt-3 text-lg text-slate-300 max-w-2xl mx-auto">See where your website and Google profile stand today. When you want it fixed and kept fixed, the whole workspace is one sign-in away.</p>
            <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link to="/free-audit/seo" className={`w-full sm:w-auto px-8 py-3 inline-flex items-center justify-center gap-2 rounded-lg text-15 ${BTN}`}>Run a free audit <ArrowRight size={16} /></Link>
              <Link to={start} className="w-full sm:w-auto px-8 py-3 inline-flex items-center justify-center gap-2 rounded-lg text-15 font-semibold text-white border border-slate-500 hover:bg-slate-800">{signedIn ? startLabel : 'Sign in to the workspace'}</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="grid md:grid-cols-2 lg:grid-cols-5 gap-10">
            <div className="lg:col-span-2 space-y-4">
              <Logo iconSize="w-12 h-12" textSize="text-2xl" />
              <p className="text-14 text-slate-500 leading-relaxed max-w-sm">Google Business Profile management and the complete SEO process: local rankings, site audits, SEO Autopilot, keywords, content, AI search, competitors and reports.</p>
              <div className="text-13 text-slate-500">A product of <strong className="text-slate-800">{SITE.company}</strong>.</div>
            </div>
            <div>
              <div className="text-13 font-bold text-slate-800 mb-4 font-display">Platform</div>
              <ul className="space-y-2.5 text-14 text-slate-500">
                <li><Link to="/free-audit/seo" className="hover:text-indigo-600">Free SEO Audit</Link></li>
                <li><Link to="/free-audit/gmb" className="hover:text-indigo-600">Free Google Profile Audit</Link></li>
                <li><a href="#autopilot" className="hover:text-indigo-600">SEO Autopilot</a></li>
                <li><a href="#features" className="hover:text-indigo-600">Features</a></li>
                <li><a href="#pricing" className="hover:text-indigo-600">Pricing Plans</a></li>
              </ul>
            </div>
            <div>
              <div className="text-13 font-bold text-slate-800 mb-4 font-display">Legal & safety</div>
              <ul className="space-y-2.5 text-14 text-slate-500">
                <li><Link to="/privacy" className="hover:text-indigo-600">Privacy Policy</Link></li>
                <li><Link to="/terms" className="hover:text-indigo-600">Terms of Service</Link></li>
                <li><a href="#security" className="hover:text-indigo-600">Google Limited Use</a></li>
              </ul>
            </div>
            <div>
              <div className="text-13 font-bold text-slate-800 mb-4 font-display">Connect</div>
              <ul className="space-y-2.5 text-14 text-slate-500">
                {SITE.email && <li><a href={`mailto:${SITE.email}`} className="hover:text-indigo-600 flex items-center gap-1.5 break-all"><Mail size={14} className="shrink-0" /><span>{SITE.email}</span></a></li>}
                {SITE.address && <li className="text-13">{SITE.address}</li>}
                <li className="pt-1"><Link to={start} className="inline-flex items-center gap-1.5 text-indigo-700 font-semibold hover:underline"><span>{signedIn ? 'Open the workspace' : 'Sign in to your account'}</span><ArrowRight size={13} /></Link></li>
              </ul>
            </div>
          </div>
          <div className="mt-12 pt-7 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-12.5 text-slate-500">
            <span>© {new Date().getFullYear()} {SITE.company}. All rights reserved.</span>
            <span>{SITE.name} is not affiliated with or endorsed by Google LLC.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
