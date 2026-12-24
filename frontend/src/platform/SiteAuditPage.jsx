import AuditReportView from './AuditReportView';
import CriticalWho from './CriticalWho';
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Globe, Loader2, Search, Check, ScanSearch, ShieldCheck, SlidersHorizontal, Download } from 'lucide-react';
import { api } from './seoApi';
import { SeoShell, Card, Button, Tabs } from './SeoUi';
import { useSiteAudit, ReportStep, LiveScan } from './WebsiteAuditTool';
import SchemaStudio from './SchemaStudio';
import BusinessUnderstanding from './BusinessUnderstanding';
import { XRay } from './PageXRayPage';
import Select from '../components/Select';
import NewAuditModal from './NewAuditModal';

const OLD_TABS = { site: 'report', business: 'report', check: 'audit', lighthouse: 'report', 'page-xray': 'xray', audit: null };
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return String(u || ''); } };
const clean = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return '';
  try { return `${new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).origin}/`; } catch { return ''; }
};

const Pill = ({ state, label, sub }) => (
  <span className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-12.5 ring-1 ${state === 'busy' ? 'ring-indigo-200 bg-indigo-50 text-indigo-900' : state === 'done' ? 'ring-emerald-200 bg-emerald-50 text-emerald-900' : 'ring-slate-200 bg-white text-slate-600'}`}>
    {state === 'busy' ? <Loader2 size={13} className="animate-spin" /> : state === 'done' ? <Check size={13} /> : null}
    <b className="font-semibold">{label}</b><span className="text-slate-500">{sub}</span>
  </span>
);

export function SiteAudit({ b, openFold }) {
  const sa = useSiteAudit(b);
  const [trigger, setTrigger] = useState({ n: 0, url: '' });
  const [xrayBusy, setXrayBusy] = useState(false);
  const [xrayTick, setXrayTick] = useState(0);
  const [picked, setView] = useState(openFold || 'audit'); // the tab on show: the site audit first, or the section a link asked for
  const [formError, setFormError] = useState('');

  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState('');
  const downloadClient = async () => { // one PDF: the site audit report with the Page X-Ray findings merged in
    setPdfBusy(true); setPdfErr('');
    try {
      const [r, merged] = await Promise.all([api(`/website-audits/${sa.report.id}/report`), b?.id && b.website ? api(`/businesses/${b.id}/flow/website-health`).catch(() => null) : null]);
      await (await import('./quickAuditPdf')).downloadMergedPdf(r, merged);
    } catch (e) { setPdfErr(e.message || 'The report could not be created.'); } finally { setPdfBusy(false); }
  };
  const [setup, setSetup] = useState(false); // the audit settings window (crawl limits, exclusions, user agent)
  const check = (cfg) => {
    const target = clean(sa.url);
    if (!target) { setFormError('Enter a website address, for example https://yourbusiness.com'); return; }
    setFormError('');
    setSetup(false);
    if (cfg && cfg.limit) {
      sa.launch(target, cfg.limit, { pages_to_crawl: cfg.pages_to_crawl, subdomains: cfg.subdomains, allow: cfg.allow, disallow: cfg.disallow, ignore_params: cfg.ignore_params, user_agent: cfg.user_agent });
      if (b.website && hostOf(target) === hostOf(b.website)) api(`/businesses/${b.id}/audit-config`, { method: 'PUT', body: cfg, repeat: true }).catch(() => { /* the schedule is not saved; the audit still runs */ });
    } else sa.launch(target, sa.crawlPages); // the site audit …
    setTrigger(t => ({ n: t.n + 1, url: target })); // … and the Page X-Ray of the homepage, from the same click
  };

  const view = !sa.report && (picked === 'report' || picked === 'audit') ? 'overview' : picked === 'audit' && sa.report?.fromBusiness ? 'report' : picked; // the audit tabs exist once there is a report
  const loading = !sa.history.data || (sa.current && !sa.audit.data);
  const failed = !sa.running && sa.audit.data?.status === 'failed';
  const busy = sa.running || sa.busy === 'start' || xrayBusy;
  const own = b.website && hostOf(clean(sa.url)) === hostOf(b.website);
  return (
    <div className="space-y-5">
      <Card>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded bg-gradient-to-br from-indigo-500 to-violet-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/20"><Globe size={18} /></div>
          <div className="min-w-0">
            <div className="text-15 font-semibold text-slate-900">Check a website</div>
            <div className="text-12.5 text-slate-500">One click runs the full site audit and Page X-Ray together. Everything appears below on this page.</div>
          </div>
        </div>
        <div className="mt-4 flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="w-full h-11 pl-10 pr-3 text-14 rounded-lg bg-white ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900 placeholder-slate-400" placeholder="https://yourbusiness.com" value={sa.url}
              onChange={e => { sa.setUrl(e.target.value); setFormError(''); }} onKeyDown={e => e.key === 'Enter' && !busy && check()} aria-label="Website address" inputMode="url" />
          </div>
          <Select value={sa.crawlPages} onChange={e => sa.setCrawlPages(Number(e.target.value))} className="h-11 px-2.5 rounded text-13 font-semibold text-slate-700 bg-white ring-1 ring-inset ring-slate-200 outline-none cursor-pointer" aria-label="Pages to crawl">
            {[5, 10, 25, 50, 100, 300].map(n => <option key={n} value={n}>{n === 300 ? 'Crawl all pages (up to 300)' : `Crawl ${n} pages`}</option>)}
          </Select>
          <Button variant="primary" className="h-11 px-6" icon={Search} busy={busy} onClick={() => check()} disabled={busy}>{busy ? 'Checking…' : 'Check website'}</Button>
          <Button className="h-11" icon={SlidersHorizontal} disabled={busy || !clean(sa.url)} onClick={() => setSetup(true)} title="Crawl limits, pages to include or skip, user agent">Audit settings</Button>
        </div>
        {(formError || sa.error) && <p className="text-12.5 text-red-600 mt-2" role="alert">{formError || sa.error}</p>}
        <p className="mt-2 text-12 text-slate-500">{own ? 'This is your business website: the results update your scores, dashboard and AI tasks.' : b.website ? <>Another site: the results are not saved to {b.name}. <button type="button" onClick={() => sa.setUrl(b.website)} className="font-medium text-indigo-700 hover:underline cursor-pointer">Use {hostOf(b.website)}</button></> : 'You can check any site.'}</p>
        {(busy || trigger.n > 0) && (
          <div className="mt-3 flex flex-wrap gap-2" aria-live="polite">
            <Pill state={sa.running || sa.busy === 'start' ? 'busy' : failed ? 'idle' : sa.audit.data?.status === 'done' ? 'done' : 'idle'} label="Site audit" sub={sa.running ? 'scanning every page' : failed ? 'could not finish' : 'whole site and speed'} />
            <Pill state={xrayBusy ? 'busy' : trigger.n > 0 ? 'done' : 'idle'} label="Page X-Ray" sub={xrayBusy ? 'reading the homepage' : 'homepage in depth'} />
          </div>
        )}
        {failed && <p className="mt-2 text-12.5 text-red-700 bg-red-50 rounded-lg px-3 py-2" role="alert">The site audit of {hostOf(sa.audit.data.target)} could not finish: {sa.audit.data.error || 'the site could not be reached.'} Check the address opens in a browser and try again.</p>}
      </Card>

      <NewAuditModal open={setup} onClose={() => setSetup(false)} target={clean(sa.url)} host={hostOf(clean(sa.url) || sa.url)} business={b} own={Boolean(own)} busy={busy} onStart={check} />

      {sa.running && <LiveScan audit={sa.audit.data} startedAt={sa.startedAt} />}

      {sa.report && !sa.report.fromBusiness && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200">
          <div className="min-w-0"><div className="text-14 font-semibold text-slate-900">Client report</div><div className="text-12.5 text-slate-500">Site audit, technical problems, Page X-Ray and what is working, merged in one PDF to share.</div></div>
          <Button variant="primary" icon={Download} busy={pdfBusy} onClick={downloadClient}>Download client report (PDF)</Button>
          {pdfErr && <div className="w-full text-12.5 text-rose-600">{pdfErr}</div>}
        </div>)}

      <CriticalWho b={b} />

      <Tabs value={view} onChange={setView} tabs={[
        ...(sa.report && !sa.report.fromBusiness ? [{ id: 'audit', label: 'Site audit' }] : []),
        { id: 'overview', label: 'Business overview' },
        ...(sa.report ? [{ id: 'report', label: 'Action plan' }] : []),
        { id: 'xray', label: 'Page X-Ray' },
        { id: 'schema', label: 'Schema' }
      ]} />

      {view === 'audit' && sa.report && !sa.report.fromBusiness && <ReportStep key={`rs-${sa.report.id}`} sa={sa} business={b} onNext={() => setView('schema')} />}
      {view === 'overview' && (
        <div className="space-y-5">
        <BusinessUnderstanding key={`bu-${b.id}-${sa.report?.id || 'none'}`} b={b} />

        {loading && !sa.running ? <div className="h-24 rounded-xl bg-slate-100 animate-pulse" role="status" aria-busy="true" /> : (
          <>
            {!sa.report && !sa.running && !busy && <Card><div className="py-6 text-center text-13 text-slate-500"><ScanSearch size={18} className="inline mr-1.5 -mt-0.5" /><ShieldCheck size={18} className="inline mr-1.5 -mt-0.5" />Press <b>Check website</b> to run the audit and Page X-Ray. The scores and what to fix appear here.</div></Card>}
          </>
        )}
        </div>
      )}
      {sa.report && view === 'report' && (sa.report.fromBusiness ? <ReportStep sa={sa} business={b} onNext={() => {}} /> : (
        <div className="space-y-5">
          <AuditReportView key={sa.report.id} auditId={sa.report.id} onRecheck={() => sa.launch(sa.report.target)} />
        </div>))}
      {/* the Page X-Ray works whichever tab is on show (it runs from the Check button), so it stays in the page and is only hidden */}
      <div hidden={view !== 'xray'}>
        <XRay key={b.id} b={b} embedded trigger={trigger} onBusy={setXrayBusy} onSaved={() => setXrayTick(t => t + 1)} />
      </div>
      {view === 'schema' && (<SchemaStudio b={b} report={sa.report} />)}
    </div>
  );
}

/**
 * Website audit and Page X-Ray on one screen: one address, one click, one page of results
 * (scores, what to fix, then the full reports folded underneath). ?tab=report|xray|schema opens that section.
 */
export default function SiteAuditPage() {
  const [params] = useSearchParams();
  const raw = params.get('tab');
  const fold = ['audit', 'report', 'xray', 'schema'].includes(raw) ? raw : OLD_TABS[raw] || null;
  return (
    <SeoShell step="website" title="Website Audit & Page X-Ray" subtitle="Check the website once: the whole-site audit and the homepage X-Ray run together and show on this page.">
      {(b) => <SiteAudit key={b.id} b={b} openFold={fold} />}
    </SeoShell>
  );
}
