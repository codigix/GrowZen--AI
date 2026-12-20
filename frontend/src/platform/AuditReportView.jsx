import React, { createContext, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, CircleDashed, Link2, Sparkles, ListChecks } from 'lucide-react';
import { Card, ErrorNote, SkList } from './SeoUi';
import { useApi } from './seoApi';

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

const SECTIONS = [['plan', 'Action plan', ListChecks], ['offpage', 'Off-page', Link2], ['ai', 'AI search', Sparkles]];

const ActiveSection = createContext('plan'); // the report shows one section at a time

function Section({ id, title, sub, children }) {
  if (useContext(ActiveSection) !== id) return null;
  return (
    <section id={`rep-${id}`} className="scroll-mt-24">
      <Card title={title} subtitle={sub}><div className="space-y-5">{children}</div></Card>
    </section>
  );
}
const H = ({ children }) => <h4 className="text-14 font-semibold text-slate-900 pb-1.5 border-b border-slate-200">{children}</h4>;

export default function AuditReportView({ auditId, onRecheck }) {
  const rep = useApi(auditId ? `/website-audits/${auditId}/report` : null);
  const [sec, setSec] = useState('plan');
  const r = rep.data;
  if (rep.error) return <Card><ErrorNote>{rep.error.message}</ErrorNote></Card>;
  if (!r) return <Card><SkList rows={6} /></Card>;

  const issues = r.technical?.issues || [];
  const au = r.offpage?.authority;
  const lk = r.offpage?.linking || {};
  const ai = r.ai || {};
  const big = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
  const counts = { technical: issues.length, plan: (r.roadmap || []).reduce((n, w) => n + (w.tasks?.length || 0), 0) };

  return (
    <ActiveSection.Provider value={sec}>
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-1.5" aria-label="Report sections">
        {SECTIONS.map(([id, l, I]) => <button key={id} type="button" aria-current={sec === id} onClick={() => setSec(id)} className={`h-8 px-3 rounded-full text-12.5 font-semibold inline-flex items-center gap-1.5 cursor-pointer ${sec === id ? 'bg-indigo-600 text-white' : 'text-slate-600 bg-white ring-1 ring-slate-200 hover:bg-indigo-50 hover:text-indigo-700'}`}><I size={13} />{l}{counts[id] ? <span className={`rounded-full px-1.5 text-11 ${sec === id ? 'bg-white/25' : 'bg-slate-200 text-slate-600'}`}>{counts[id]}</span> : null}</button>)}
      </nav>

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
        {(r.trend || []).length > 1 && (<><H>Health over time</H><Table cols={[{ label: 'Audit date' }, { label: 'Health', center: true }, { label: 'Errors', center: true }, { label: 'Warnings', center: true }]} rows={r.trend.slice(-6).reverse().map(t => [t.date || '—', num(t.health), num(t.errors), num(t.warnings)])} /></>)}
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
    </ActiveSection.Provider>
  );
}


