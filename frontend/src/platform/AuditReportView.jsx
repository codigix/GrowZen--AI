import React, { useState } from 'react';
import { Download, CheckCircle2, AlertTriangle, CircleDashed, Clock, Globe, Gauge, ShieldCheck, FileText, Link2, Sparkles, ListChecks, LayoutDashboard } from 'lucide-react';
import { Card, Button, ErrorNote, SkList, useToast } from './SeoUi';
import { useApi, fmtDateTime } from './seoApi';

/**
 * The website audit report on screen, section by section in the same order and with the same figures as the PDF (see quickAuditPdf.js):
 * summary, speed, technical, on-page, off-page, AI search, action plan. Everything comes from GET /website-audits/{id}/report.
 */
const num = (v, d = '—') => (v == null || v === '' ? d : String(v));
const verdict = (s) => (s == null ? 'Not scored' : s >= 90 ? 'Excellent' : s >= 75 ? 'Good' : s >= 55 ? 'Needs improvement' : 'Poor');
const tone = (s) => (s == null ? 'slate' : s >= 75 ? 'green' : s >= 55 ? 'amber' : 'red');
const T = {
  green: { text: 'text-emerald-700', bg: 'bg-emerald-50', bar: 'bg-emerald-500', ring: '#16a34a', soft: 'ring-emerald-200' },
  amber: { text: 'text-amber-700', bg: 'bg-amber-50', bar: 'bg-amber-500', ring: '#d97706', soft: 'ring-amber-200' },
  red: { text: 'text-red-700', bg: 'bg-red-50', bar: 'bg-red-500', ring: '#dc2626', soft: 'ring-red-200' },
  slate: { text: 'text-slate-500', bg: 'bg-slate-50', bar: 'bg-slate-300', ring: '#94a3b8', soft: 'ring-slate-200' },
};
const PRIO = { High: 'bg-red-50 text-red-700 ring-red-200', Medium: 'bg-amber-50 text-amber-700 ring-amber-200', Low: 'bg-emerald-50 text-emerald-700 ring-emerald-200' };
const VITAL = { good: ['Good', 'bg-emerald-50 text-emerald-700 ring-emerald-200'], needs_improvement: ['Needs improvement', 'bg-amber-50 text-amber-700 ring-amber-200'], poor: ['Poor', 'bg-red-50 text-red-700 ring-red-200'] };
const pathOf = (u) => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return String(u || ''); } };
const pc = (v) => (v == null ? 'not measured' : `${v}% of pages`);

const Pill = ({ cls, children }) => <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-11.5 font-semibold ring-1 ring-inset ${cls}`}>{children}</span>;

function Ring({ score, size = 96 }) {
  const t = T[tone(score)];
  const r = (size - 12) / 2, c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f1f5f9" strokeWidth="9" /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={t.ring} strokeWidth="9" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - (score || 0) / 100)} /></svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-24 font-bold tabular-nums text-slate-900 leading-none">{score ?? '—'}</span><span className="text-10.5 text-slate-400">/100</span></div>
    </div>
  );
}

function Verdict({ score, headline, body }) {
  const t = T[tone(score)];
  return (
    <div className="flex flex-wrap items-center gap-5">
      <Ring score={score} />
      <div className={`flex-1 min-w-[240px] rounded-xl ${t.bg} px-5 py-4 border-l-4`} style={{ borderColor: t.ring }}>
        <div className={`text-17 font-bold ${t.text}`}>{headline}</div>
        <p className="mt-1 text-13 text-slate-700">{body}</p>
      </div>
    </div>
  );
}

const Tiles = ({ items }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
    {items.map(([l, v, sub, c]) => (
      <div key={l} className="rounded-xl bg-white ring-1 ring-slate-200 px-4 py-3 text-center border-t-4" style={{ borderTopColor: c || '#2563eb' }}>
        <div className="text-12 font-medium text-slate-500">{l}</div>
        <div className="text-24 font-bold tabular-nums leading-tight" style={{ color: c || '#0f172a' }}>{v}</div>
        {sub && <div className="text-11.5 text-slate-400">{sub}</div>}
      </div>))}
  </div>
);

const Bullets = ({ items }) => (
  <ul className="space-y-2">
    {items.map(([ok, s], i) => (
      <li key={i} className="flex items-start gap-2.5 text-13 text-slate-700">
        <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${ok === true ? 'bg-emerald-500' : ok === false ? 'bg-amber-500' : 'bg-slate-300'}`} /><span>{s}</span>
      </li>))}
  </ul>
);

function Table({ cols, rows, empty }) {
  if (!rows.length) return <p className="text-13 text-slate-500 py-2">{empty || 'Nothing to show.'}</p>;
  return (
    <div className="overflow-x-auto rounded-lg ring-1 ring-slate-200">
      <table className="w-full text-13">
        <thead className="bg-slate-50 text-12 text-slate-600"><tr>{cols.map(c => <th key={c.label} className={`px-3 py-2 font-semibold ${c.center ? 'text-center' : 'text-left'}`}>{c.label}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map((r, i) => <tr key={i} className={i % 2 ? 'bg-slate-50/50' : ''}>{r.map((c, j) => <td key={j} className={`px-3 py-2 align-top ${cols[j].center ? 'text-center' : ''} text-slate-800`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

const SECTIONS = [['summary', 'Summary', LayoutDashboard], ['speed', 'Speed', Gauge], ['technical', 'Technical', ShieldCheck], ['onpage', 'On-page', FileText], ['offpage', 'Off-page', Link2], ['ai', 'AI search', Sparkles], ['plan', 'Action plan', ListChecks]];

function Section({ id, title, sub, children }) {
  return (
    <section id={`rep-${id}`} className="scroll-mt-24">
      <Card title={title} subtitle={sub}><div className="space-y-5">{children}</div></Card>
    </section>
  );
}
const H = ({ children }) => <h4 className="text-14 font-semibold text-slate-900 pb-1.5 border-b border-slate-200">{children}</h4>;

export default function AuditReportView({ auditId, onRecheck }) {
  const rep = useApi(auditId ? `/website-audits/${auditId}/report` : null);
  const [busy, setBusy] = useState(false);
  const [toast, toastNode] = useToast();
  const r = rep.data;
  if (rep.error) return <Card><ErrorNote>{rep.error.message}</ErrorNote></Card>;
  if (!r) return <Card><SkList rows={6} /></Card>;

  const perf = r.performance || {};
  const dev = perf[perf.primary] || null;
  const cat = Object.fromEntries((r.categories || []).map(c => [c.key, c]));
  const facts = r.technical?.facts || {};
  const content = r.onpage?.content || {};
  const issues = r.technical?.issues || [];
  const au = r.offpage?.authority;
  const lk = r.offpage?.linking || {};
  const ai = r.ai || {};
  const big = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
  const download = async () => { setBusy(true); try { const m = await import('./quickAuditPdf'); await m.downloadPdf(r); toast('Report downloaded'); } catch (e) { toast(e.message || 'The report could not be created'); } finally { setBusy(false); } };
  const go = (id) => document.getElementById(`rep-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const th = T[tone(r.health)];

  return (
    <div className="space-y-4">
      {toastNode}
      <Card pad={false}>
        <div className="px-6 py-5 flex flex-wrap items-center gap-4">
          <span className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center shrink-0"><Globe size={22} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-20 font-bold text-slate-900 truncate">{r.host || r.target}</h2><Pill cls={`${th.bg} ${th.text} ${th.soft}`}>{verdict(r.health)} · {num(r.health)}/100</Pill></div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 text-12.5 text-slate-500"><span className="inline-flex items-center gap-1"><Clock size={12} />Audited {fmtDateTime(r.finished_at)}</span><span>{r.crawled} page{r.crawled === 1 ? '' : 's'} checked</span></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={Download} busy={busy} onClick={download}>Download report (PDF)</Button>
            {onRecheck && <Button onClick={onRecheck}>Re-check</Button>}
          </div>
        </div>
        <nav className="px-4 pb-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3" aria-label="Report sections">
          {SECTIONS.map(([id, l, I]) => <button key={id} type="button" onClick={() => go(id)} className="h-8 px-3 rounded-full text-12.5 font-semibold text-slate-600 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 inline-flex items-center gap-1.5 cursor-pointer"><I size={13} />{l}</button>)}
        </nav>
      </Card>

      <Section id="summary" title="Executive summary" sub="Technical health, SEO, content, speed, user experience and AI search readiness. Every figure comes from this audit's own page checks and speed tests.">
        <Verdict score={r.health} headline={verdict(r.health)} body={`${r.errors} problem${r.errors === 1 ? '' : 's'} to fix now and ${r.warnings} to improve across ${r.crawled} page${r.crawled === 1 ? '' : 's'}.${r.previous?.health != null ? ` The previous audit scored ${r.previous.health}.` : ''}`} />
        <H>Score by category</H>
        <div className="space-y-2">
          {(r.categories || []).map(c => { const t = T[tone(c.score)]; return (
            <div key={c.key} className="flex items-center gap-3 rounded-lg bg-slate-50 px-4 py-2.5">
              <span className="w-44 shrink-0 text-13 font-semibold text-slate-900">{c.label}</span>
              <span className="flex-1 h-2.5 rounded-full bg-slate-200 overflow-hidden"><span className={`block h-full rounded-full ${t.bar}`} style={{ width: `${c.score || 0}%` }} /></span>
              <span className={`w-24 text-right text-13 font-bold tabular-nums ${t.text}`}>{c.score == null ? 'Not measured' : `${c.score}/100`}</span>
            </div>); })}
        </div>
        <H>At a glance</H>
        <Tiles items={[['Problems to fix', r.errors, null, '#dc2626'], ['To improve', r.warnings, null, '#d97706'], ['Pages checked', r.crawled, null, '#2563eb'], ['Missing pages', facts.missing || 0, null, facts.missing ? '#dc2626' : '#16a34a']]} />
        {(r.trend || []).length > 1 && (<><H>Health over time</H><Table cols={[{ label: 'Audit date' }, { label: 'Health', center: true }, { label: 'Errors', center: true }, { label: 'Warnings', center: true }]} rows={r.trend.slice(-6).reverse().map(t => [t.date || '—', num(t.health), num(t.errors), num(t.warnings)])} /></>)}
      </Section>

      <Section id="speed" title="Website performance" sub="How fast the site loads and how stable and responsive it feels, measured with Google Lighthouse, plus how quickly the crawled pages answered.">
        <Tiles items={[['Mobile score', perf.mobile ? num(perf.mobile.scores.performance) : '—', '/100', '#16a34a'], ['Desktop score', perf.desktop ? num(perf.desktop.scores.performance) : '—', '/100', '#16a34a'], ['Largest content', num(dev?.metrics?.lcp), 'LCP', '#2563eb'], ['Server response', facts.response_ms != null ? `${facts.response_ms} ms` : '—', 'average', '#2563eb']]} />
        {dev ? (<>
          <H>Core Web Vitals ({perf.primary})</H>
          <Table cols={[{ label: 'Metric' }, { label: 'Result', center: true }, { label: 'Recommended', center: true }, { label: 'Status', center: true }]}
            rows={dev.vitals.map(v => [`${v.name}  ${v.label}`, num(v.value), v.target, v.status && VITAL[v.status] ? <Pill cls={VITAL[v.status][1]}>{VITAL[v.status][0]}</Pill> : 'Not measured'])} />
          {perf.mobile && perf.desktop && (<><H>Mobile and desktop scores</H><Table cols={[{ label: 'Lighthouse category' }, { label: 'Mobile', center: true }, { label: 'Desktop', center: true }]} rows={[['Performance', 'performance'], ['Accessibility', 'accessibility'], ['Best practices', 'best_practices'], ['SEO', 'seo']].map(([l, k]) => [l, num(perf.mobile.scores[k]), num(perf.desktop.scores[k])])} /></>)}
          <H>Performance insights</H>
          <Bullets items={(() => {
            const out = []; const g = (k) => dev.vitals.find(v => v.key === k);
            if (g('lcp')?.value) out.push([g('lcp').status === 'good', `The main content appears in ${g('lcp').value} on ${perf.primary} (target ${g('lcp').target}).`]);
            if (g('tbt')?.value) out.push([g('tbt').status === 'good', `Total blocking time is ${g('tbt').value}: ${g('tbt').status === 'good' ? 'pages respond quickly to taps and clicks.' : 'scripts delay how fast pages react.'}`]);
            if (g('cls')?.value) out.push([g('cls').status === 'good', `Layout shift is ${g('cls').value}: ${g('cls').status === 'good' ? 'the layout stays steady while loading.' : 'content moves around while the page loads.'}`]);
            (dev.opportunities || []).slice(0, 4).forEach(o => out.push([false, `${o.title}${o.savings_ms ? ` (could save about ${(o.savings_ms / 1000).toFixed(1)} s)` : ''}.`]));
            return out.length ? out : [[null, 'No performance insights were returned for this audit.']];
          })()} />
        </>) : <Bullets items={[[null, 'Speed was not measured for this audit: the Lighthouse test could not be completed for this site.']]} />}
      </Section>

      <Section id="technical" title="Technical SEO" sub="How search engines crawl and index the site, and the problems found, most serious first.">
        <Verdict score={cat.technical?.score} headline={`Technical health: ${verdict(cat.technical?.score)}`} body={`${facts.status?.ok ?? 0} of ${facts.pages} pages answered normally; ${facts.missing || 0} address${facts.missing === 1 ? '' : 'es'} returned an error and ${facts.noindex || 0} page${facts.noindex === 1 ? ' is' : 's are'} blocked from indexing.`} />
        <H>Key technical findings</H>
        <Table cols={[{ label: 'Issue' }, { label: 'Pages', center: true }, { label: 'Priority', center: true }]} empty="No problems were found on the pages that were checked." rows={issues.map(i => [i.title, num(i.pages), <Pill cls={PRIO[i.priority] || PRIO.Low}>{i.priority}</Pill>])} />
        <H>Crawling and security</H>
        <Table cols={[{ label: 'Check' }, { label: 'Result', center: true }]} rows={[
          ['HTTPS on every page', facts.https ? <Pill cls={PRIO.Low}>Yes</Pill> : <Pill cls={PRIO.High}>No</Pill>],
          ['XML sitemap', facts.sitemap ? <Pill cls={PRIO.Low}>Found ({facts.sitemap_pages} URLs)</Pill> : <Pill cls={PRIO.Medium}>Not found</Pill>],
          ['robots.txt', !facts.robots ? <Pill cls={PRIO.Medium}>Not found</Pill> : facts.robots_blocks_all ? <Pill cls={PRIO.High}>Blocks everything</Pill> : <Pill cls={PRIO.Low}>Allows crawling</Pill>],
          ['Pages with a canonical tag', `${facts.with_canonical} of ${facts.pages}`], ['Pages missing a mobile viewport tag', num(facts.no_viewport, '0')], ['Redirecting pages', num(facts.status?.redirect, '0')],
        ]} />
        {(r.missing_pages || []).length > 0 && (<><H>Missing pages (not counted as pages of the site)</H><Table cols={[{ label: 'Address' }, { label: 'Where it was found' }]} rows={r.missing_pages.slice(0, 25).map(m => [pathOf(m.url), `${m.found} (error ${m.status})`])} /></>)}
      </Section>

      <Section id="onpage" title="On-page SEO" sub="The titles, descriptions, headings, images and content of the pages that were crawled.">
        <Verdict score={cat.onpage?.score} headline={`On-page score: ${verdict(cat.onpage?.score)}`} body={`Average page length is ${num(content.avg_words)} words. ${content.thin || 0} page${content.thin === 1 ? ' is' : 's are'} thin (under 300 words).`} />
        <H>Highlights</H>
        <Bullets items={[
          [content.with_title === 100, `Title tag present: ${pc(content.with_title)}; length within 25–60 characters: ${pc(content.title_ok)}.`],
          [content.with_meta === 100, `Meta description present: ${pc(content.with_meta)}; length within 70–160 characters: ${pc(content.meta_ok)}.`],
          [content.one_h1 === 100, `Exactly one H1 heading: ${pc(content.one_h1)}.`],
          [content.alt_ok == null ? null : content.alt_ok === 100, content.alt_ok == null ? 'No images were found on the crawled pages.' : `${facts.images_missing_alt} of ${facts.images} images are missing alt text.`],
          [!content.duplicate_titles, `${content.duplicate_titles || 0} pages share a duplicate title and ${content.duplicate_meta || 0} share a duplicate meta description.`],
        ]} />
        <H>Pages that need work</H>
        <Table cols={[{ label: 'Page' }, { label: 'Words', center: true }, { label: 'Problems' }]} empty="No page has problems that need work." rows={(r.onpage?.pages_to_fix || []).map(p => [<span className="break-all">{pathOf(p.url)}</span>, num(p.words), p.items.join('; ')])} />
      </Section>

      <Section id="offpage" title="Off-page and authority" sub="How strong the domain is outside its own pages, and how well its pages are connected inside.">
        <Tiles items={[['Domain authority', au ? num(au.da) : '—', au ? '/100' : 'not measured', '#2563eb'], ['Page authority', au ? num(au.pa) : '—', au ? '/100' : 'not measured', '#2563eb'], ['Referring domains', au ? big(au.rd) : '—', au ? 'sites linking here' : 'not measured', '#2563eb'], ['Ranking keywords', au ? big(au.rk) : '—', au ? 'in Google' : 'not measured', '#2563eb']]} />
        <H>Internal linking</H>
        <Table cols={[{ label: 'Measure' }, { label: 'Value', center: true }]} rows={[['Average internal links per page', num(lk.avg_internal_links)], ['Average inbound links per page', num(lk.avg_inbound)], ['Pages with no inbound internal link', num(lk.orphans, '0')], ['Deepest page (clicks from the homepage)', num(lk.max_depth)], ['Pages deeper than 3 clicks', num(lk.deep, '0')]]} />
        <H>Key takeaways</H>
        <Bullets items={[
          [au ? au.da >= 30 : null, au ? `Domain authority is ${au.da}/100${au.spam != null ? ` with a ${au.spam}% spam score` : ''}.` : 'Domain authority was not available for this site, so no authority score is shown.'],
          [au && au.rd != null ? au.rd >= 50 : null, au && au.rd != null ? `${big(au.rd)} websites link to this domain${au.rk != null ? ` and it ranks for ${big(au.rk)} keywords` : ''}.` : 'Referring domains were not available for this site.'],
          [!lk.orphans, lk.orphans ? `${lk.orphans} page${lk.orphans === 1 ? ' has' : 's have'} no inbound internal link, so search engines may not find ${lk.orphans === 1 ? 'it' : 'them'}.` : 'Every crawled page is linked from another page.'],
        ]} />
      </Section>

      <Section id="ai" title="AI search and structured data" sub="How well search engines and AI answer engines can read, understand and quote the site.">
        <Verdict score={ai.score} headline={`AI search readiness: ${verdict(ai.score)}`} body={`${ai.with_schema} of ${ai.pages} pages carry structured data. Clear titles, descriptions, headings, canonical tags and open crawling help answer engines quote the site.`} />
        <H>Readiness signals</H>
        <Bullets items={[
          [ai.robots && !ai.robots_blocks_all, !ai.robots ? 'No robots.txt file was found.' : ai.robots_blocks_all ? 'robots.txt blocks all crawlers, including AI crawlers.' : 'robots.txt allows crawling.'],
          [ai.sitemap, ai.sitemap ? 'An XML sitemap is published.' : 'No XML sitemap was found.'],
          [ai.https, ai.https ? 'The site is served over HTTPS.' : 'The site is not fully served over HTTPS.'],
          [ai.with_schema === ai.pages && ai.pages > 0, `Structured data on ${ai.with_schema} of ${ai.pages} pages.`],
          [ai.with_canonical === ai.pages && ai.pages > 0, `Canonical tag on ${ai.with_canonical} of ${ai.pages} pages.`],
          [ai.llms_txt == null ? null : ai.llms_txt, ai.llms_txt == null ? 'llms.txt was not checked.' : ai.llms_txt ? 'An llms.txt file is published for AI assistants.' : 'No llms.txt file was found for AI assistants.'],
          [!(ai.ai_bots_blocked || []).length, (ai.ai_bots_blocked || []).length ? `robots.txt blocks these AI crawlers: ${ai.ai_bots_blocked.join(', ')}.` : 'No AI crawler is blocked in robots.txt.'],
          [ai.faq_pages > 0, `${ai.faq_pages} of ${ai.pages} pages have a question-style heading.`],
        ]} />
        <H>Structured data found</H>
        <Table cols={[{ label: 'Schema type' }, { label: 'Pages', center: true }]} empty="No structured data (schema.org markup) was found on the crawled pages." rows={(ai.schema_types || []).map(s => [s.type, s.pages])} />
        {(r.not_measured || []).length > 0 && (<><H>Not part of this audit</H><Bullets items={r.not_measured.map(s => [null, `${s}: not measured by this audit.`])} /></>)}
      </Section>

      <Section id="plan" title="Key recommendations and action plan" sub="The problems found, in the order to fix them. Built from this audit's findings.">
        {(r.roadmap || []).map(w => (
          <div key={w.week} className="rounded-xl ring-1 ring-slate-200 overflow-hidden">
            <div className="flex items-center gap-3 bg-slate-50 px-4 py-2.5"><span className="rounded-lg bg-blue-600 px-3 py-1 text-12 font-bold text-white">{w.week}</span><span className="text-14 font-semibold text-slate-900">{w.title}</span><span className="ml-auto text-12 text-slate-500">{w.tasks.length} task{w.tasks.length === 1 ? '' : 's'}</span></div>
            {!w.tasks.length ? <p className="px-4 py-3 text-13 text-slate-500 flex items-center gap-2"><CheckCircle2 size={14} className="text-emerald-600" />Nothing to do in this step.</p> : (
              <ul className="divide-y divide-slate-100">{w.tasks.map((t, i) => (
                <li key={i} className="px-4 py-3 flex items-start gap-3"><div className="min-w-0 flex-1"><div className="text-13 font-semibold text-slate-900">{t.title}{t.pages > 1 ? <span className="font-normal text-slate-500">  ({t.pages} pages)</span> : null}</div>{t.fix && <div className="text-12.5 text-slate-500 mt-0.5 break-words">{t.fix}</div>}</div><Pill cls={PRIO[t.priority] || PRIO.Low}>{t.priority}</Pill></li>))}</ul>)}
          </div>))}
        {!(r.roadmap || []).length && <p className="text-13 text-slate-500 flex items-center gap-2"><AlertTriangle size={14} />No action plan was built for this audit.</p>}
      </Section>
    </div>
  );
}
