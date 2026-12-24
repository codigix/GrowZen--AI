import { useCrumb } from './crumbs';
import React, { useState } from 'react';
import { Download, Phone, MessageCircle, FileText, Navigation, CalendarCheck, Plus } from 'lucide-react';
import { Reports as ProgressReports } from './WorkPlanPage';
import ProcessTasks from './ProcessTasks';
import { useUrlTab, SeoShell, Card, Tabs, Stat, Badge, Button, Modal, Field, inputCls, ErrorNote, StatusPill, useToast, useAction, SkTable, SkPage } from './SeoUi';
import { api, useApi, fmtDate } from './seoApi';
import Select from '../components/Select';
import { useSide, SideSwitch } from './side';

const TYPE_ICON = { call: Phone, whatsapp: MessageCircle, form: FileText, direction: Navigation, booking: CalendarCheck, other: FileText };
const STATUS_TONE = { new: 'blue', contacted: 'amber', won: 'green', lost: 'gray' };
const change = (a, b) => (b ? Math.round(((a - b) / b) * 100) : 0);
const thisMonth = () => new Date().toISOString().slice(0, 7);

function Reports({ b, tab }) {
  const { side } = useSide();
  const [month, setMonth] = useState(thisMonth());
  const rep = useApi(`/businesses/${b.id}/report?month=${month}`);
  const leads = useApi(`/businesses/${b.id}/leads`);
  const [adding, setAdding] = useState(null);
  const [typeFilter, setTypeFilter] = useState('all');
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();

  const pdf = () => run('pdf', async () => {
    const r = await api(`/businesses/${b.id}/report.pdf?month=${month}`, { raw: true });
    const blob = await r.blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${b.name}-${month}.pdf`; a.click(); URL.revokeObjectURL(a.href);
    toast('Report PDF downloaded');
  });
  const csv = () => run('csv', async () => {
    const r = await api(`/businesses/${b.id}/report.csv?month=${month}`, { raw: true });
    const blob = await r.blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${b.name}-${month}.csv`; a.click(); URL.revokeObjectURL(a.href);
    toast('Report downloaded: opens in Excel or Google Sheets');
  });
  const addLead = () => run('add', async () => { await api(`/businesses/${b.id}/leads`, { method: 'POST', body: adding }); setAdding(null); leads.reload(true); toast('Lead added'); });
  const setStatus = (l, status) => run(`s${l.id}`, async () => { const out = await api(`/businesses/${b.id}/leads/${l.id}?status=${status}`, { method: 'PATCH' }); leads.setData(list => list.map(x => x.id === l.id ? out : x)); });
  const shown = (leads.data || []).filter(l => typeFilter === 'all' || l.lead_type === typeFilter);
  const s = rep.data;
  const isGbp = (k) => /^(gbp|local|reviews?|maps)/i.test(String(k || ''));
  const fixes = s ? s.top_fixes.filter(x => isGbp(x.area) === (side === 'gmb')) : [];
  const scoreRows = s ? Object.entries(s.scores).filter(([k]) => isGbp(k) === (side === 'gmb')) : [];
  const nums = scoreRows.map(([, v]) => v).filter(v => typeof v === 'number');
  const avg = nums.length ? Math.round(nums.reduce((a, c) => a + c, 0) / nums.length) : null;

  return (
    <>
      {tab === 'report' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <label className="text-13 text-gray-600 flex items-center gap-2">Month <input type="month" className={`${inputCls} w-40`} value={month} max={thisMonth()} onChange={e => e.target.value && setMonth(e.target.value)} /></label>
            <Button variant="primary" icon={Download} busy={busy === 'pdf'} onClick={pdf}>Download PDF report</Button>
            <Button icon={Download} busy={busy === 'csv'} onClick={csv}>Download Excel (CSV)</Button>
          </div>
          <ErrorNote>{error || rep.error?.message}</ErrorNote>
          {!s ? <SkPage header={false} statLabels={["Calls", "Directions", "Website clicks", "Profile views", "Leads"]} chart={false} tableTitle="Leads" tableHeaders={["Name", "Source", "Status", "Date"]} /> : (
            <>
              {side === 'gmb' && <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4 mt-2">
                <Stat icon={Phone} label="Calls" value={s.insights.calls} delta={change(s.insights.calls, s.previous.calls)} hint="vs last month" />
                <Stat icon={Navigation} label="Directions" value={s.insights.directions} delta={change(s.insights.directions, s.previous.directions)} />
                <Stat label="Website clicks" value={s.insights.website_clicks} delta={change(s.insights.website_clicks, s.previous.website_clicks)} />
                <Stat label="Profile views" value={s.insights.views.toLocaleString('en-IN')} delta={change(s.insights.views, s.previous.views)} />
                <Stat label="Leads" value={s.leads} hint={`${s.new_reviews} new reviews`} />
              </div>}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <Card title={side === "gmb" ? "What to do on the Google profile" : "In plain words"} subtitle={side === "gmb" ? "From the profile audit" : "Written by the Reporter agent"} className="xl:col-span-2">
                  {side === "seo" && <p className="text-13 text-gray-700 leading-relaxed whitespace-pre-line">{s.plain_words}</p>}
                  <div className="mt-4 text-13 font-medium text-gray-900">Next steps</div>
                  {fixes.length === 0 ? <div className="text-12 text-gray-500 mt-1">Run an audit to get next steps.</div> : (
                    <ul className="mt-1 space-y-1.5">{fixes.map((f, i) => <li key={i} className="flex gap-2 text-13"><StatusPill level={f.level || 'info'}>{f.area}</StatusPill><span className="text-gray-800">{f.title}</span></li>)}</ul>
                  )}
                </Card>
                <Card title="Scores">
                  <div className="text-3xl font-semibold text-gray-900">{avg ?? "—"}<span className="text-sm text-gray-500 font-normal">/100 {side === "gmb" ? "profile" : "website"}, average of the scores below</span></div>
                  <div className="mt-3 space-y-1.5 text-13">{scoreRows.map(([k, v]) => <div key={k} className="flex justify-between"><span className="text-gray-600 capitalize">{k}</span><span className="tabular-nums">{v ?? '—'}</span></div>)}</div>
                  {side === "seo" && s.keywords.length > 0 && <><div className="mt-4 text-12 text-gray-500">Keyword positions</div><div className="mt-1 space-y-1 text-12">{s.keywords.map(k => <div key={k.keyword} className="flex justify-between"><span className="truncate">{k.keyword}</span><span className="tabular-nums">#{k.rank}</span></div>)}</div></>}
                </Card>
              </div>
            </>
          )}
        </>
      )}

      {tab === 'leads' && (
        <Card title={`Leads (${shown.length})`} action={<Button size="sm" variant="primary" icon={Plus} onClick={() => setAdding({ lead_type: 'call', name: '', contact: '', message: '', source: 'Google Business Profile' })}>Add lead</Button>}>
          <div className="flex flex-wrap gap-1 mb-3">{['all', 'call', 'whatsapp', 'form', 'direction', 'booking'].map(t => <button key={t} onClick={() => setTypeFilter(t)} className={`h-7 px-2.5 text-xs rounded border capitalize cursor-pointer ${typeFilter === t ? 'bg-gray-900 text-white border-gray-900' : 'bg-white border-gray-300 text-gray-700'}`}>{t}</button>)}</div>
          <ErrorNote>{error}</ErrorNote>
          {!leads.data ? <SkTable cols={['w-1/3','w-1/4','w-16','w-16']} rows={6} /> : shown.length === 0 ? <div className="py-8 text-center text-13 text-gray-500">No leads yet.</div> : (
            <div className="divide-y divide-gray-100">
              {shown.map(l => { const I = TYPE_ICON[l.lead_type] || Phone; return (
                <div key={l.id} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="w-7 h-7 rounded bg-gray-100 text-gray-600 flex items-center justify-center shrink-0"><I size={13} /></span>
                  <div className="flex-1 min-w-[200px]"><div className="text-13 text-gray-900">{l.name || 'Unknown'} <span className="text-gray-400 text-12">· {l.contact || '—'}</span></div><div className="text-12 text-gray-500">{l.message || '—'} · {l.source} · {fmtDate(l.lead_date)}</div></div>
                  <Select className="h-7 px-1.5 text-xs border border-gray-300 rounded bg-white" value={l.status} onChange={e => setStatus(l, e.target.value)} aria-label="Lead status">{['new', 'contacted', 'won', 'lost'].map(x => <option key={x} value={x}>{x}</option>)}</Select>
                  <Badge tone={STATUS_TONE[l.status]}>{l.status}</Badge>
                </div>
              ); })}
            </div>
          )}
        </Card>
      )}

      <Modal open={Boolean(adding)} title="Add lead" onClose={() => setAdding(null)} footer={<><Button onClick={() => setAdding(null)}>Cancel</Button><Button variant="primary" busy={busy === 'add'} onClick={addLead}>Add</Button></>}>
        {adding && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type"><Select className={inputCls} value={adding.lead_type} onChange={e => setAdding({ ...adding, lead_type: e.target.value })}>{Object.keys(TYPE_ICON).map(t => <option key={t} value={t}>{t}</option>)}</Select></Field>
            <Field label="Source"><Select className={inputCls} value={adding.source} onChange={e => setAdding({ ...adding, source: e.target.value })}>{['Google Business Profile', 'Website', 'Google Ads', 'WhatsApp'].map(t => <option key={t}>{t}</option>)}</Select></Field>
            <Field label="Name"><input className={inputCls} value={adding.name} onChange={e => setAdding({ ...adding, name: e.target.value })} /></Field>
            <Field label="Phone / email"><input className={inputCls} value={adding.contact} onChange={e => setAdding({ ...adding, contact: e.target.value })} /></Field>
            <div className="col-span-2"><Field label="Note"><input className={inputCls} value={adding.message} onChange={e => setAdding({ ...adding, message: e.target.value })} /></Field></div>
          </div>
        )}
      </Modal>
      {toastNode}
    </>
  );
}

export default function ReportsLeadsPage() {
  const { side } = useSide();
  const [tabRaw, setTab] = useUrlTab('report', ['report', 'tasks', 'progress', 'leads']);
  // SEO and GMB each have their own reports: SEO = monthly SEO report, all tasks, weekly and monthly progress; GMB = the Google profile report and the leads.
  const mine = side === 'gmb' ? ['report', 'leads'] : ['report', 'tasks', 'progress'];
  const tab = mine.includes(tabRaw) ? tabRaw : 'report';
  const LABEL = { report: side === 'gmb' ? 'Google profile report' : 'Monthly SEO report', tasks: 'All tasks', progress: 'Weekly & monthly progress', leads: 'Leads' };
  useCrumb(LABEL[tab]);
  return (
    <SeoShell step={side === 'seo' ? 'report' : null} title={side === 'gmb' ? 'GMB reports & leads' : 'SEO reports'} subtitle={side === 'gmb' ? 'Calls, directions, profile views and leads from the Google profile, plus the monthly PDF' : 'Scores, keyword positions and what to fix on the website, plus the monthly PDF'}>
      {(b) => (
        <>
          <div className="mb-3"><SideSwitch /></div>
          <Tabs value={tab} onChange={setTab} tabs={mine.map(id => ({ id, label: LABEL[id] }))} />
          {tab === 'tasks' ? <ProcessTasks b={b} /> : tab === 'progress' ? <ProgressReports key={b.id} b={b} /> : <Reports key={b.id} b={b} tab={tab} />}
        </>
      )}
    </SeoShell>
  );
}
