import { highlights } from './auditHighlights';
import React, { useState } from 'react';
import { ScanSearch, Globe, Gauge, Search, ShieldCheck, Bot, Layers, CheckCircle2, AlertTriangle, XCircle, RefreshCw, ArrowRight, Clock, Download, FileJson } from 'lucide-react';
import { SeoShell, Card, Badge, ScoreRing, Button, ErrorNote, useAction, scoreLevel } from './SeoUi';
import { api, useApi, usePoll, fmtDateTime } from './seoApi';

/**
 * Quick audit: any website, no project and no onboarding. One address in, one overall report out (an overall score, how the site does in each area,
 * what to fix first and what already works). Nothing here depends on a project; the scan belongs to the person who ran it.
 */

const hostOf = (u) => { try { return new URL(u.includes('://') ? u : `https://${u}`).hostname.replace(/^www\./, ''); } catch { return u || ''; } };
/** What was typed, as a full address the server accepts: "example.com" becomes "https://example.com/". Returns '' when it cannot be a website. */
const addressOf = (v) => {
  const raw = String(v || '').trim().replace(/\s+/g, '');
  if (!raw) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return '';
    return u.href;
  } catch { return ''; }
};
const verdict = (s) => (s == null ? 'Not scored' : s >= 90 ? 'Excellent' : s >= 75 ? 'Good' : s >= 55 ? 'Needs work' : 'Poor');
const TONE = { good: 'green', warning: 'amber', serious: 'amber', critical: 'red' };
const tone = (s) => (s == null ? 'gray' : TONE[scoreLevel(s)]);
const BAR = { green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-rose-500', gray: 'bg-slate-200' };

const TILE = { green: 'bg-emerald-50 text-emerald-600', amber: 'bg-amber-50 text-amber-600', red: 'bg-rose-50 text-rose-600', gray: 'bg-slate-100 text-slate-400' };
const EDGE = { green: 'border-l-emerald-500', amber: 'border-l-amber-500', red: 'border-l-rose-500', gray: 'border-l-slate-200' };
function Area({ icon: Icon, label, score, note }) {
  const t = tone(score);
  return (
    <div className={`min-w-0 rounded-lg border-l-4 bg-white px-4 py-3.5 shadow-sm ring-1 ring-slate-200 ${EDGE[t]}`}>
      <div className="flex items-center gap-2.5 text-13 font-semibold text-slate-700"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TILE[t]}`}><Icon size={16} /></span><span className="truncate">{label}</span></div>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-26 font-bold text-slate-900 tabular-nums leading-none">{score == null ? '—' : score}</span>
        {score != null && <span className="text-12 text-slate-400">/ 100</span>}
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${BAR[t]}`} style={{ width: `${score == null ? 0 : Math.max(4, score)}%` }} /></div>
      <div className={`mt-2 text-12 font-medium leading-snug ${t === 'green' ? 'text-emerald-700' : t === 'amber' ? 'text-amber-700' : t === 'red' ? 'text-rose-700' : 'text-slate-500'}`}>{note}</div>
    </div>
  );
}

const PRIO = { High: 'red', Medium: 'amber', Low: 'green' };
const VITAL = { good: ['Good', 'green'], needs_improvement: ['Needs improvement', 'amber'], poor: ['Poor', 'red'] };
const pc = (v) => (v == null ? 'not measured' : `${v}% of pages`);
const nf = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const pathOf = (u) => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return String(u || ''); } };

function Section({ n, id, title, subtitle, children }) {
  return (
    <section id={id} className="space-y-4 scroll-mt-20">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-12 font-bold text-white tabular-nums">{n}</span>
        <div className="min-w-0"><h2 className="text-18 font-semibold leading-tight text-slate-900 tracking-tight">{title}</h2>{subtitle && <p className="mt-0.5 text-13 text-slate-500">{subtitle}</p>}</div>
      </div>
      {children}
    </section>
  );
}
const SECTIONS = [['summary', 'Summary'], ['performance', 'Performance'], ['technical', 'Technical'], ['onpage', 'On-page'], ['offpage', 'Off-page'], ['ai', 'AI & data']];
/** Jump links to each part of the report: stays in view while scrolling. */
function JumpBar() {
  const go = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <nav aria-label="Report sections" className="sticky top-0 z-20 -mx-1 overflow-x-auto rounded-lg bg-white/90 px-2 py-2 shadow-sm ring-1 ring-slate-200 backdrop-blur">
      <ul className="flex min-w-max items-center gap-1">{SECTIONS.map(([id, label]) => <li key={id}><button type="button" onClick={() => go(id)} className="h-8 cursor-pointer rounded-full px-3.5 text-13 font-semibold text-slate-600 hover:bg-indigo-50 hover:text-indigo-700">{label}</button></li>)}</ul>
    </nav>
  );
}
function Stat({ label, value, sub, score }) {
  return (
    <div className="min-w-0 rounded-lg bg-white px-4 py-3.5 shadow-sm ring-1 ring-slate-200">
      <div className="text-12 font-semibold text-slate-500 truncate">{label}</div>
      <div className="mt-1 text-26 font-bold tabular-nums leading-tight text-slate-900">{value ?? '—'}{score != null && <span className="text-12 text-slate-400 font-normal"> /100</span>}</div>
      {sub && <div className="text-11.5 text-slate-400 truncate">{sub}</div>}
    </div>
  );
}
function Table({ cols, rows, empty }) {
  if (!rows.length) return <div className="text-13 text-slate-500 py-2">{empty}</div>;
  return (
    <div className="overflow-x-auto"><table className="w-full text-13">
      <thead><tr className="text-left text-11.5 font-semibold text-slate-500 bg-slate-50">{cols.map(c => <th key={c} className="px-3 py-2">{c}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className="px-3 py-2 align-top text-slate-700">{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}
const Tick = ({ ok, children }) => (
  <li className="flex gap-2 text-13 text-slate-700">
    {ok === true ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-500" /> : ok === false ? <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-500" /> : <Clock size={15} className="mt-0.5 shrink-0 text-slate-400" />}
    <span>{children}</span>
  </li>
);

function downloadJson(d) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }));
  a.download = `website-audit-${hostOf(d.target).replace(/[^a-z0-9.-]/gi, '-')}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function Report({ r, onAgain, running }) {
  const [pdfBusy, pdfError, runPdf] = useAction();
  const [all, setAll] = useState(false);
  const perf = r.performance || {};
  const dev = perf[perf.primary] || null;
  const facts = r.technical?.facts || {};
  const content = r.onpage?.content || {};
  const lk = r.offpage?.linking || {};
  const au = r.offpage?.authority;
  const ai = r.ai || {};
  const issues = r.technical?.issues || [];
  const shown = all ? issues : issues.slice(0, 12);
  const errorPages = (facts.status?.client_error || 0) + (facts.status?.server_error || 0);
  return (
    <div className="space-y-9">
      <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
        <div className="bg-gradient-to-r from-slate-900 via-indigo-900 to-violet-900 px-6 py-6 text-white">
          <div className="flex flex-wrap items-center gap-x-7 gap-y-5">
            <ScoreRing score={r.health ?? 0} size={112} label="Overall" />
            <div className="min-w-0 flex-1 basis-64">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="truncate text-24 font-bold leading-tight tracking-tight">{r.host || hostOf(r.target)}</h2>
                <Badge tone={tone(r.health)}>{verdict(r.health)}</Badge>
              </div>
              <p className="mt-1.5 inline-flex items-center gap-1.5 text-13 text-indigo-100"><Clock size={13} />Audited {fmtDateTime(r.finished_at)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={Download} busy={pdfBusy === 'pdf'} onClick={() => runPdf('pdf', async () => { const m = await import('./quickAuditPdf'); await m.downloadPdf(r); })}>Download PDF report</Button>
              <Button icon={FileJson} onClick={() => downloadJson(r)}>Data (JSON)</Button>
              <Button icon={RefreshCw} onClick={onAgain} busy={running}>Audit again</Button>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 divide-x divide-slate-200">
          {[['Problems to fix now', r.errors, r.errors ? 'text-rose-600' : 'text-emerald-600'], ['Things to improve', r.warnings, r.warnings ? 'text-amber-600' : 'text-emerald-600'], ['Pages checked', r.crawled, 'text-slate-900']].map(([l, v, c]) => (
            <div key={l} className="px-5 py-4 text-center"><div className={`text-26 font-bold tabular-nums leading-none ${c}`}>{v}</div><div className="mt-1.5 text-12.5 font-medium text-slate-500">{l}</div></div>))}
        </div>
        {pdfError && <div className="px-5 pb-4"><ErrorNote>{pdfError}</ErrorNote></div>}
      </div>

      <JumpBar />

      <Findings r={r} />

      <Section n={1} id="summary" title="Executive summary" subtitle="Audit score by category">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(r.categories || []).map((c, i) => <Area key={c.key} icon={[Search, Layers, Globe, Gauge, ShieldCheck, Bot, Layers][i] || Layers} label={c.label} score={c.score} note={c.score == null ? 'Not measured for this site' : verdict(c.score)} />)}
        </div>
      </Section>

      <Section n={2} id="performance" title="Website performance" subtitle="Google Lighthouse on mobile and desktop, and how quickly the crawled pages answered">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Mobile score" value={perf.mobile?.scores?.performance} score={perf.mobile?.scores?.performance} />
          <Stat label="Desktop score" value={perf.desktop?.scores?.performance} score={perf.desktop?.scores?.performance} />
          <Stat label="Largest content appears" value={dev?.metrics?.lcp} sub="LCP" />
          <Stat label="Average server response" value={perf.response_ms != null ? `${perf.response_ms} ms` : null} sub={perf.slowest_ms ? `slowest ${perf.slowest_ms} ms` : 'crawled pages'} />
        </div>
        {dev ? (
          <Card title={`Core Web Vitals (${perf.primary})`}>
            <Table cols={['Metric', 'Result', 'Recommended', 'Status']} rows={dev.vitals.map(v => [<span key="n"><b>{v.name}</b> <span className="text-slate-500">{v.label}</span></span>, v.value || '—', v.target, v.status ? <Badge key="s" tone={VITAL[v.status][1]}>{VITAL[v.status][0]}</Badge> : <span className="text-slate-400">Not measured</span>])} />
            {(dev.opportunities || []).length > 0 && (
              <div className="mt-4"><div className="text-12 font-semibold text-slate-500 mb-1.5">Biggest speed gains</div>
                <ul className="space-y-1.5">{dev.opportunities.map(o => <Tick key={o.title} ok={false}>{o.title}{o.savings_ms ? <span className="text-slate-400"> · could save about {(o.savings_ms / 1000).toFixed(1)} s</span> : null}</Tick>)}</ul></div>
            )}
          </Card>
        ) : <Card><p className="text-13 text-slate-500">Speed was not measured: the Lighthouse test could not complete for this site.</p></Card>}
      </Section>

      <Section n={3} id="technical" title="Technical SEO" subtitle="How search engines crawl and index the site, and the problems found, most serious first">
        <Card>
          {issues.length ? (
            <>
              <ul className="space-y-2.5">{shown.map((i, k) => (
                <li key={k} className={`flex items-start justify-between gap-4 rounded-lg border-l-4 bg-slate-50/70 px-4 py-3 ${i.priority === 'High' ? 'border-l-rose-500' : i.priority === 'Medium' ? 'border-l-amber-500' : 'border-l-emerald-500'}`}>
                  <div className="min-w-0"><div className="text-14 font-semibold text-slate-900">{i.title}</div><div className="mt-1 text-12 text-slate-400">{i.pages} page{i.pages === 1 ? '' : 's'} affected</div></div>
                  <Badge tone={PRIO[i.priority]}>{i.priority}</Badge>
                </li>))}</ul>
              {issues.length > 12 && <div className="pt-3"><Button onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${issues.length} problems`}</Button></div>}
            </>
          ) : <div className="text-13 text-slate-500 inline-flex items-center gap-2"><CheckCircle2 size={16} className="text-emerald-500" />No problems were found on the pages that were checked.</div>}
        </Card>
        <Card title="Crawling and security">
          <ul className="grid gap-2 sm:grid-cols-2">
            <Tick ok={facts.https}>{facts.https ? 'HTTPS on every page' : 'Not every page is on HTTPS'}</Tick>
            <Tick ok={facts.sitemap}>{facts.sitemap ? `XML sitemap found (${facts.sitemap_pages} URLs)` : 'No XML sitemap found'}</Tick>
            <Tick ok={facts.robots && !facts.robots_blocks_all}>{!facts.robots ? 'No robots.txt found' : facts.robots_blocks_all ? 'robots.txt blocks everything' : 'robots.txt allows crawling'}</Tick>
            <Tick ok={!facts.no_viewport}>{facts.no_viewport ? `${facts.no_viewport} page(s) without a mobile viewport tag` : 'Every page has a mobile viewport tag'}</Tick>
            <Tick ok={!errorPages}>{errorPages} page(s) returned an error; {facts.status?.redirect || 0} redirect</Tick>
            <Tick ok={!facts.noindex}>{facts.noindex ? `${facts.noindex} page(s) blocked from indexing` : 'No page is blocked from indexing'}</Tick>
          </ul>
        </Card>
      </Section>

      {(r.missing_pages || []).length > 0 && (
        <Card title="Missing pages" subtitle="Addresses that answered with an error. They are not counted as pages of the site.">
          <Table cols={['Address', 'Where it was found']} rows={r.missing_pages.map(m => [<span key="u" className="break-all">{pathOf(m.url)}</span>, `${m.found} (error ${m.status})`])} />
        </Card>
      )}

      <Section n={4} id="onpage" title="On-page SEO" subtitle="Titles, descriptions, headings, images and content on the crawled pages">
        <div className="grid gap-5 xl:grid-cols-2">
          <Card title="Highlights">
            <ul className="space-y-2">
              <Tick ok={content.with_title === 100}>Title tag present: {pc(content.with_title)}; length 25–60 characters: {pc(content.title_ok)}</Tick>
              <Tick ok={content.with_meta === 100}>Meta description present: {pc(content.with_meta)}</Tick>
              <Tick ok={content.one_h1 === 100}>Exactly one H1: {pc(content.one_h1)}</Tick>
              <Tick ok={content.alt_ok == null ? null : content.alt_ok === 100}>{content.alt_ok == null ? 'No images on the crawled pages' : `${facts.images_missing_alt} of ${facts.images} images have no alt text`}</Tick>
              <Tick ok={!content.duplicate_titles}>{content.duplicate_titles || 0} pages share a title; {content.duplicate_meta || 0} share a description</Tick>
              <Tick ok={!content.thin}>Average {content.avg_words ?? '—'} words per page; {content.thin || 0} thin page(s) under 300 words</Tick>
            </ul>
          </Card>
          <Card title="Pages that need work">
            <Table cols={['Page', 'Words', 'Problems']} empty="No page has problems that need work." rows={(r.onpage?.pages_to_fix || []).map(p => [<span key="u" className="break-all">{pathOf(p.url)}</span>, p.words ?? '—', p.items.join('; ')])} />
          </Card>
        </div>
      </Section>

      <Section n={5} id="offpage" title="Off-page and authority" subtitle="How strong the domain is, and how well its own pages link together">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Domain authority" value={au?.da} score={au?.da} sub={au ? null : 'not measured'} />
          <Stat label="Page authority" value={au?.pa} score={au?.pa} sub={au ? null : 'not measured'} />
          <Stat label="Referring domains" value={au ? nf(au.rd) : null} sub={au ? 'sites linking here' : 'not measured'} />
          <Stat label="Ranking keywords" value={au ? nf(au.rk) : null} sub={au ? 'in Google' : 'not measured'} />
        </div>
        <Card title="Internal linking">
          <ul className="grid gap-2 sm:grid-cols-2">
            <Tick ok={!lk.orphans}>{lk.orphans ? `${lk.orphans} page(s) have no inbound internal link` : 'Every crawled page is linked from another page'}</Tick>
            <Tick ok={null}>Average {lk.avg_internal_links ?? '—'} internal links per page; {lk.avg_inbound ?? '—'} inbound</Tick>
            <Tick ok={!lk.deep}>{lk.deep ? `${lk.deep} page(s) are deeper than 3 clicks` : 'No page is deeper than 3 clicks'} (deepest: {lk.max_depth ?? '—'})</Tick>
          </ul>
        </Card>
      </Section>

      <Section n={6} id="ai" title="AI search and structured data" subtitle="How well search engines and AI answers can read and quote the site">
        <div className="grid gap-5 xl:grid-cols-2">
          <Card title="Readiness signals">
            <ul className="space-y-2">
              <Tick ok={ai.robots && !ai.robots_blocks_all}>{!ai.robots ? 'No robots.txt' : ai.robots_blocks_all ? 'robots.txt blocks all crawlers' : 'robots.txt allows crawling'}</Tick>
              <Tick ok={ai.sitemap}>{ai.sitemap ? 'XML sitemap published' : 'No XML sitemap'}</Tick>
              <Tick ok={ai.https}>{ai.https ? 'Served over HTTPS' : 'Not fully on HTTPS'}</Tick>
              <Tick ok={ai.pages > 0 && ai.with_schema === ai.pages}>Structured data on {ai.with_schema} of {ai.pages} pages</Tick>
              <Tick ok={ai.pages > 0 && ai.with_canonical === ai.pages}>Canonical tag on {ai.with_canonical} of {ai.pages} pages</Tick>
              <Tick ok={ai.llms_txt == null ? null : ai.llms_txt}>{ai.llms_txt == null ? 'llms.txt was not checked' : ai.llms_txt ? 'llms.txt file published for AI assistants' : 'No llms.txt file for AI assistants'}</Tick>
              <Tick ok={!(ai.ai_bots_blocked || []).length}>{(ai.ai_bots_blocked || []).length ? `robots.txt blocks AI crawlers: ${ai.ai_bots_blocked.join(', ')}` : 'No AI crawler is blocked in robots.txt'}</Tick>
              <Tick ok={ai.pages > 0 && ai.faq_pages > 0}>{ai.faq_pages} of {ai.pages} pages have a question-style heading</Tick>
            </ul>
          </Card>
          <Card title="Structured data found">
            <Table cols={['Schema type', 'Pages']} empty="No structured data (schema.org) was found on the crawled pages." rows={(ai.schema_types || []).map(s => [s.type, s.pages])} />
          </Card>
        </div>
      </Section>

      {(r.not_measured || []).length > 0 && <Section n={7} id="plan" title="Not measured" subtitle="Not part of a quick audit"><p className="text-13 text-slate-600">{r.not_measured.join('; ')}.</p></Section>}
    </div>
  );
}

function Findings({ r }) {
  const hl = highlights(r);
  const [all, setAll] = useState(false);
  const count = (p) => hl.problems.filter(x => x.priority === p).length;
  const shown = all ? hl.problems : hl.problems.slice(0, 10);
  const areas = [...new Set(hl.problems.map(x => x.area))];
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-rose-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-rose-100 bg-rose-50/60 px-5 py-4">
          <div className="min-w-0 flex-1"><h3 className="text-16 font-bold text-rose-900">Negative audit: {hl.problems.length} problem{hl.problems.length === 1 ? '' : 's'} found</h3><p className="text-12.5 text-rose-800/80">What is hurting this site in search, worst first.</p></div>
          {[['High', count('High'), 'bg-rose-600 text-white'], ['Medium', count('Medium'), 'bg-amber-100 text-amber-800'], ['Low', count('Low'), 'bg-slate-100 text-slate-700']].map(([l, n, c]) => <span key={l} className={`rounded-full px-3 py-1 text-12.5 font-semibold ${c}`}>{n} {l}</span>)}
        </div>
        {areas.length > 1 && <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-5 py-2.5">{areas.map(a => <span key={a} className="rounded-md bg-slate-100 px-2 py-0.5 text-12 text-slate-600">{a} · {hl.problems.filter(x => x.area === a).length}</span>)}</div>}
        {hl.problems.length === 0 ? <p className="px-5 py-5 text-13 text-slate-500">No problems were found on the pages checked.</p> : (
          <ul className="divide-y divide-slate-100">{shown.map((p, i) => (
            <li key={i} className="flex items-start gap-3 px-5 py-3"><span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500" />
              <div className="min-w-0 flex-1"><div className="text-13.5 font-semibold text-slate-900 break-words">{p.label}{p.pages > 1 ? <span className="font-normal text-slate-400"> · {p.pages} pages</span> : null}</div>
                </div>
              <div className="flex shrink-0 flex-col items-end gap-1"><Badge tone={PRIO[p.priority] || 'gray'}>{p.priority}</Badge><span className="text-11 text-slate-400">{p.area}</span></div></li>))}</ul>)}
        {hl.problems.length > 10 && <button type="button" onClick={() => setAll(v => !v)} className="w-full border-t border-slate-100 px-5 py-2.5 text-13 font-semibold text-indigo-700 hover:bg-slate-50">{all ? 'Show fewer' : `Show all ${hl.problems.length} problems`}</button>}
      </div>
      <div className="overflow-hidden rounded-xl border border-emerald-200 bg-white shadow-sm">
        <div className="border-b border-emerald-100 bg-emerald-50/60 px-5 py-4"><h3 className="text-16 font-bold text-emerald-900">Positive audit: {hl.wins.length} thing{hl.wins.length === 1 ? '' : 's'} working</h3><p className="text-12.5 text-emerald-800/80">The strengths to keep and to show the client.</p></div>
        {hl.wins.length === 0 ? <p className="px-5 py-5 text-13 text-slate-500">Nothing stands out yet.</p> : (
          <ul className="grid gap-x-6 px-5 py-2 md:grid-cols-2">{hl.wins.map((w, i) => <li key={i} className="flex items-start gap-3 border-b border-slate-100 py-2.5"><span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" /><span className="text-13 text-slate-800">{w}</span></li>)}</ul>)}
      </div>
    </div>
  );
}

export default function QuickAuditPage() {
  const [url, setUrl] = useState('');
  const [current, setCurrent] = useState(null);       // { id, url, status }
  const [busy, error, run, setError] = useAction();
  const report = useApi(current?.status === 'done' ? `/website-audits/quick/${current.id}/report?authority=true` : null);

  const start = (target) => run('start', async () => {
    const r = await api('/website-audits/quick', { method: 'POST', body: { url: target, crawl_pages: 25 } });
    setCurrent({ id: r.id, url: r.url || target, status: 'queued' });
  });
  const submit = (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    const full = addressOf(url);
    if (!full) { setError('That does not look like a website address. Try something like example.com or https://example.com.'); return; }
    setError(''); setUrl(full); start(full);
  };

  const waiting = current && (current.status === 'queued' || current.status === 'running');
  usePoll(async () => {
    let a;
    try { a = await api(`/website-audits/quick/${current.id}`); } catch (e) {
      // The result is held in the server's memory only; a server restart drops it. Run it again once, then say so.
      if (String(e?.status) === '404' || /expired/i.test(e?.message || '')) {
        if (!current.retried) { const r = await api('/website-audits/quick', { method: 'POST', body: { url: current.url, crawl_pages: 25 } }); setCurrent({ id: r.id, url: r.url || current.url, status: 'queued', retried: true }); }
        else setCurrent(c => (c ? { ...c, status: 'failed', error: 'The server restarted while this audit was running. Run it again.' } : c));
        return;
      }
      throw e;
    }
    if (a.status !== current.status) setCurrent(c => (c && c.id === a.id ? { ...c, status: a.status, error: a.error } : c));
  }, Boolean(waiting), 3000);

  return (
    <SeoShell title="Quick Audit" subtitle="Audit any website in a minute: no project and no setup needed" needsBusiness={false} portfolio>
      <div className="space-y-5 min-w-0">
        <div className="overflow-hidden rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 p-6 shadow-sm sm:p-8">
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="text-24 font-bold leading-tight tracking-tight text-white">Audit any website in a minute</h2>
            <p className="mt-1.5 text-14 text-indigo-100">Speed, search readiness, security, content and AI readiness in one report. No project and no setup, and nothing is saved.</p>
            <form onSubmit={submit} className="mt-5 flex flex-wrap items-center gap-2.5 rounded-xl bg-white p-2 shadow-lg">
              <div className="relative min-w-0 flex-1 basis-64">
                <Globe size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={url} onChange={e => setUrl(e.target.value)} placeholder="Paste any website address, for example example.com" aria-label="Website address"
                  className="h-11 w-full rounded-lg border-0 bg-transparent pl-10 pr-3 text-15 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-300" />
              </div>
              <Button variant="primary" icon={ScanSearch} busy={busy === 'start' || Boolean(waiting)} type="submit" disabled={!url.trim() || Boolean(waiting)}>Run audit</Button>
            </form>
          </div>
        </div>

        <ErrorNote>{error}</ErrorNote>

        {!current && !error && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[[Gauge, 'Speed', 'Lighthouse on mobile and desktop, and Core Web Vitals.'], [Search, 'Search readiness', 'Titles, descriptions, headings, links and indexing on every page.'], [ShieldCheck, 'Security and crawling', 'HTTPS, robots.txt, the sitemap and broken pages.'], [Bot, 'AI readiness', 'Structured data, llms.txt and whether AI crawlers can read the site.']].map(([Icon, h, d]) => (
              <div key={h} className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><Icon size={20} /></span>
                <h3 className="mt-3 text-15 font-semibold text-slate-900">{h}</h3><p className="mt-1 text-13 text-slate-500">{d}</p>
              </div>))}
          </div>
        )}

        {waiting && (
          <Card>
            <div className="py-8 text-center" role="status" aria-live="polite">
              <div className="mx-auto h-8 w-8 rounded-full border-2 border-indigo-200 border-t-indigo-500 animate-spin" />
              <p className="mt-3 text-14 font-semibold text-slate-900">Auditing {hostOf(current.url)}…</p>
              <p className="mt-1 text-12.5 text-slate-500">Checking the pages, how fast they load and how they look to search engines. This takes about a minute.</p>
            </div>
          </Card>
        )}

        {current?.status === 'failed' && (
          <Card>
            <div className="py-6 text-center">
              <XCircle size={26} className="mx-auto text-rose-500" />
              <p className="mt-2 text-14 font-semibold text-slate-900">The audit could not finish</p>
              <p className="mt-1 text-12.5 text-slate-500">{current.error || 'The website did not answer. Check the address and try again.'}</p>
              <div className="mt-3"><Button icon={ArrowRight} onClick={() => start(current.url)}>Try again</Button></div>
            </div>
          </Card>
        )}

        {current?.status === 'done' && report.error && <ErrorNote>{report.error.message}</ErrorNote>}
        {current?.status === 'done' && report.data && <Report r={report.data} running={busy === 'start'} onAgain={() => start(current.url)} />}
      </div>
    </SeoShell>
  );
}
