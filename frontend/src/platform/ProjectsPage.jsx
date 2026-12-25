import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Briefcase, Search, Plus, X, Trash2, Pencil, ArrowRight, Globe, MapPin, RotateCcw, FileDown, Loader2 } from 'lucide-react';
import { SeoShell, Card, Badge, Button, ErrorNote, SkTable, Modal, Field, inputCls, useDoubleConfirm, useSeoBusiness, useAction, useToast, refreshBusinesses } from './SeoUi';
import { encodeProjectId } from './projectUrl';
import { api, useApi, fmtDate, clearApiCache } from './seoApi';
import { usePager, Pager, useSorted, SortTh } from './DataTable';

/**
 * Projects: every project the signed-in user can open, the services (SEO, GEO, AEO, GMB) each is onboarded for, a way to remove one service
 * from a project (deleting only that service's stored data) and a way to delete the whole project.
 */
const MODULES = ['seo', 'geo', 'aeo', 'gmb'];
/** SEO and GMB are separate: each side lists only its own projects and services. */
const SIDE_MODS = { seo: ['seo', 'geo', 'aeo'], gmb: ['gmb'] };
const onSide = (p, side) => (side === 'gmb' ? p.modules.includes('gmb') : p.modules.includes('seo') || p.modules.includes('geo') || p.modules.includes('aeo') || !p.modules.length);
const META = {
  seo: { label: 'SEO', long: 'Search engine optimisation', tone: 'blue' },
  geo: { label: 'GEO', long: 'Generative engine optimisation (Gemini, Groq, NVIDIA, Claude answers)', tone: 'violet' },
  aeo: { label: 'AEO', long: 'Answer engine optimisation (Perplexity-style cited answers)', tone: 'green' },
  gmb: { label: 'GMB', long: 'Google Business Profile', tone: 'amber' }
};
const n = (v) => Number(v || 0).toLocaleString();

// What is deleted when a service is removed: shown in the confirmation so nobody is surprised.
function effectOf(mod, st = {}) {
  const s = st[mod] || {};
  if (mod === 'seo') return `${n(s.audits)} audit${s.audits === 1 ? '' : 's'}, ${n(s.keywords)} tracked keyword${s.keywords === 1 ? '' : 's'}, ${n(s.rank_scans)} rank scan${s.rank_scans === 1 ? '' : 's'}, the ranking history and the SEO schedules of this project are deleted.`;
  if (mod === 'gmb') return `The Google profile is unlinked from this project and ${n(s.reviews)} stored review${s.reviews === 1 ? '' : 's'}, ${n(s.posts)} post${s.posts === 1 ? '' : 's'} and the stored customer-action history are deleted here. Nothing is changed on Google itself.`;
  return `${n(s.answers)} stored AI answer${s.answers === 1 ? '' : 's'} for ${mod.toUpperCase()} are deleted. The tracked questions are kept while the other AI service is still on.`;
}

function Chip({ mod, on, canManage, busy, onRemove, onAdd }) {
  const m = META[mod];
  if (!on) {
    return (
      <span className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full border border-dashed border-slate-300 text-11 font-semibold text-slate-400" title={`${m.label} is not set up for this project`}>
        <span className="line-through decoration-slate-300">{m.label}</span>
        {canManage && <button type="button" disabled={busy} onClick={onAdd} title={`Add ${m.label} again`} aria-label={`Add ${m.label}`} className="w-5 h-5 rounded-full inline-flex items-center justify-center hover:bg-indigo-50 hover:text-indigo-600 cursor-pointer disabled:opacity-50"><Plus size={12} /></button>}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 h-7 pl-1 pr-0.5 rounded-full" title={m.long}>
      <Badge tone={m.tone}>{m.label}</Badge>
      {canManage && <button type="button" disabled={busy} onClick={onRemove} title={`Remove ${m.label} from this project`} aria-label={`Remove ${m.label}`} className="w-5 h-5 rounded-full inline-flex items-center justify-center text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer disabled:opacity-50"><X size={12} /></button>}
    </span>
  );
}

const projectValue = (p, k) => (k === 'name' ? p.name : k === 'plan' ? p.plan : k === 'services' ? (p.modules || []).length : k === 'health' ? (p.health == null ? null : Number(p.health)) : k === 'added' ? (p.created_at ? new Date(p.created_at).getTime() : null) : null);

function ProjectsTable({ rows: allRows, side = 'seo', busy, stage, onOpen, onRemove, onAdd, onDelete, onAudit, onEdit }) {
  const { sorted, sort, onSort } = useSorted(allRows, projectValue);
  const pager = usePager(sorted, { size: 10, resetKey: allRows.length });
  const rows = pager.rows;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-13 min-w-[960px]">
          <thead>
            <tr className="text-left text-11 uppercase tracking-wide text-slate-500 border-b border-slate-200">
              <SortTh id="name" sort={sort} onSort={onSort} className="py-2.5 px-3">Project</SortTh>
              <SortTh id="plan" sort={sort} onSort={onSort} className="py-2.5 px-3">Plan</SortTh>
              <SortTh id="services" sort={sort} onSort={onSort} first="desc" className="py-2.5 px-3">Services</SortTh>
              <th className="py-2.5 px-3 font-semibold">Market</th>
              <SortTh id="health" sort={sort} onSort={onSort} right first="desc" className="py-2.5 px-3">Health</SortTh>
              <th className="py-2.5 px-3 font-semibold ">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(p => (
              <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50/60 align-middle">
                <td className="py-3 px-3 min-w-[220px]">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded bg-gradient-to-br from-indigo-500 to-violet-500 text-white text-14 font-bold flex items-center justify-center shrink-0">{(p.name || '?').slice(0, 1).toUpperCase()}</span>
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate max-w-[260px]">{p.name}</div>
                      <div className="text-12 text-slate-500 truncate max-w-[260px] flex items-center gap-1.5">
                        {p.website && <span className="inline-flex items-center gap-1 truncate"><Globe size={11} />{String(p.website).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</span>}
                        {p.city && <span className="inline-flex items-center gap-1 shrink-0"><MapPin size={11} />{p.city}</span>}
                      </div>
                      <div className="text-11.5 text-slate-400">Added {fmtDate(p.created_at)}</div>
                      {targetText(p) && <div className="text-11.5 text-indigo-700 truncate max-w-[260px]" title={targetText(p)}>Target: {targetText(p)}</div>}
                    </div>
                  </div>
                </td>
                <td className="py-3 px-3 text-slate-700">{p.plan || '—'}</td>
                <td className="py-3 px-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SIDE_MODS[side].map(m => <Chip key={m} mod={m} on={p.modules.includes(m)} canManage={p.can_manage} busy={busy === `${p.id}-${m}`} onRemove={() => onRemove(p, m)} onAdd={() => onAdd(p, m)} />)}
                  </div>
                  {!SIDE_MODS[side].some(m => p.modules.includes(m)) && <div className="text-12 text-amber-700 mt-1">No {side === 'gmb' ? 'Google profile service' : 'SEO service'} is set up for this project.</div>}
                </td>
                <td className="py-3 px-3 text-12.5 text-slate-700 min-w-[130px]">
                  <div className="font-medium">{marketOf(p).country}</div>
                  <div className="text-11.5 text-slate-500">{marketOf(p).languages}</div>
                </td>
                <td className="py-3 px-3  tabular-nums">{p.health == null ? <span className="text-slate-400">—</span> : <span className={`inline-flex items-center gap-1.5 font-bold ${p.health >= 80 ? 'text-emerald-600' : p.health >= 60 ? 'text-amber-600' : 'text-rose-600'}`}><span className={`w-1.5 h-1.5 rounded-full ${p.health >= 80 ? 'bg-emerald-500' : p.health >= 60 ? 'bg-amber-500' : 'bg-rose-500'}`} />{p.health}</span>}</td>
                <td className="py-3 px-3">
                  <div className="flex items-center justify-end gap-1.5">
                    <Button size="sm" variant="primary" busy={busy === `rnd-${p.id}`} onClick={() => onAudit(p)} title="Audit the website, research the market and build the full report with a 90-day plan, as a PDF">
                      {busy === `rnd-${p.id}` ? <Loader2 size={12} className="animate-spin" /> : <FileDown size={12} />} Download audit
                    </Button>
                    {p.can_manage && <Button size="sm" onClick={() => onEdit(p)} title="Change this project's details"><Pencil size={12} /> Edit</Button>}
                    <Button size="sm" onClick={() => onOpen(p)}>Open <ArrowRight size={12} /></Button>
                    {p.can_manage && <Button size="sm" variant="danger" onClick={() => onDelete(p)} title="Delete this project permanently" aria-label={`Delete ${p.name}`}><Trash2 size={12} /></Button>}
                  </div>
                  {stage[p.id] && <div className={`mt-1 text-11.5 text-right ${stage[p.id].startsWith('!') ? 'text-rose-600' : 'text-slate-500'}`} role="status">{stage[p.id].replace(/^!/, '')}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager p={pager} label="projects" />
    </>
  );
}

/** Change a project's saved details. Only what was changed is sent; the name and website are also updated on the linked Google profile. */
const FIELDS = [['name', 'Project name'], ['website', 'Website'], ['city', 'City'], ['area', 'Area or locality'], ['country', 'Country code (2 letters, e.g. IN)'], ['target_audience', 'Who are the customers']];
export function EditProject({ p, onClose, onSaved }) {
  const full = useApi(`/businesses/${p.id}`);
  const [form, setForm] = useState(null);
  const [scope, setScope] = useState('');
  const [areas, setAreas] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const d = full.data;
  React.useEffect(() => { if (d && !form) { setForm(Object.fromEntries(FIELDS.map(([k]) => [k, d[k] ?? '']))); setScope(d.target_scope || 'local'); setAreas((d.target_areas || []).join(', ')); } }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setErr('');
    const body = {};
    FIELDS.forEach(([k]) => { const v = String(form[k] ?? '').trim(); if (v !== String(d[k] ?? '')) body[k] = k === 'country' ? v.toUpperCase() : v; });
    if (body.name === '') return setErr('The project needs a name.');
    if (scope !== (d.target_scope || 'local')) body.target_scope = scope;
    const list = areas.split(',').map(x => x.trim()).filter(Boolean);
    if (list.join('|') !== (d.target_areas || []).join('|')) body.target_areas = list;
    if (!Object.keys(body).length) return onClose();
    setSaving(true);
    try { await api(`/businesses/${p.id}`, { method: 'PATCH', body }); await onSaved(body.name || p.name); } catch (e) { setErr(e.message || 'The change could not be saved.'); setSaving(false); }
  };
  const linked = p.modules.includes('gmb');
  return (
    <Modal open title={`Edit ${p.name}`} onClose={onClose} width="max-w-xl"
      footer={<div className="flex justify-end gap-2 w-full"><Button size="sm" onClick={onClose}>Cancel</Button><Button size="sm" variant="primary" busy={saving} disabled={!form || saving} onClick={save}>Save changes</Button></div>}>
      {full.error ? <ErrorNote>{full.error.message}</ErrorNote> : !form ? <p className="text-13 text-slate-500">Loading the project…</p> : (
        <div className="grid gap-3">
          {FIELDS.map(([k, label]) => <Field key={k} label={label}><input className={inputCls} value={form[k]} maxLength={k === 'country' ? 2 : undefined} onChange={e => setForm({ ...form, [k]: e.target.value })} /></Field>)}
          <Field label="Where customers are">
            <select className={inputCls} value={scope} onChange={e => setScope(e.target.value)}><option value="local">Local (cities or areas)</option><option value="national">Whole country</option><option value="international">International</option></select>
          </Field>
          <Field label="Target areas (separate with commas)"><input className={inputCls} value={areas} onChange={e => setAreas(e.target.value)} /></Field>
          {linked && <p className="text-12 text-slate-500">This project has a Google profile: a changed name or website is also updated on Google.</p>}
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
    </Modal>
  );
}

/** Where the project sells, from what was saved at onboarding: the country and the languages. */
const marketOf = (p) => ({ country: p.country_name || p.country || '—', languages: p.languages || p.language || 'English' });

function Projects() {
  const list = useApi('/businesses/services');
  const [selected, choose] = useSeoBusiness();
  const navigate = useNavigate();
  const [ask, confirmNode] = useDoubleConfirm();
  const [toast, toastNode] = useToast();
  const [editing, setEditing] = useState(null);
  const [busy, error, run] = useAction();
  const [query, setQuery] = useState('');
  const [mod, setMod] = useState('all');
  const side = 'seo'; // the Projects list is SEO only
  const mods = SIDE_MODS[side];
  const [stage, setStage] = useState({});
  const say = (id, msg) => setStage(s => ({ ...s, [id]: msg }));
  const everyone = list.data || [];
  const rows = everyone.filter(p => onSide(p, side));

  const shown = useMemo(() => rows.filter(p => (mod === 'all' || p.modules.includes(mod)) && (!query || `${p.name} ${p.website || ''} ${p.city || ''} ${p.country_name || ''}`.toLowerCase().includes(query.toLowerCase()))), [rows, query, mod]);
  const count = (m) => rows.filter(p => p.modules.includes(m)).length;
  const refresh = async () => { await refreshBusinesses(); list.reload(true); };

  /** Builds the project's full R&D document: its saved data and latest audit; if no website audit exists yet, one is run first. Then the PDF is saved. */
  const audit = (p) => run(`rnd-${p.id}`, async () => {
    try {
      say(p.id, 'Collecting the project data and reviewing competitor websites…');
      let rnd = await api(`/businesses/${p.id}/rnd-report?review=true`, { timeout: 240000 });
      if (!rnd.website) {
        if (!p.website) throw new Error('Add the project website first: the audit needs it.');
        say(p.id, 'Auditing the website (about a minute)…');
        const a = await api('/website-audits', { method: 'POST', body: { url: p.website, business_id: p.id, crawl_pages: 25 } });
        const t0 = Date.now();
        let st = 'queued';
        while (st === 'queued' || st === 'running') {
          if (Date.now() - t0 > 6 * 60 * 1000) throw new Error('The website audit is taking too long. Try again in a few minutes.');
          await new Promise(res => setTimeout(res, 3000));
          const cur = await api(`/website-audits/${a.id}`);
          st = cur.status;
          if (st === 'failed') throw new Error(cur.error || 'The website audit could not finish: check the address and try again.');
        }
        say(p.id, 'Collecting the project data…');
        rnd = await api(`/businesses/${p.id}/rnd-report?review=true`, { timeout: 240000 });
      }
      say(p.id, 'Building the PDF…');
      const m = await import('./quickAuditPdf');
      await m.downloadRndPdf(rnd);
      say(p.id, 'Downloaded.');
      toast(`Audit downloaded for ${p.name}`);
    } catch (e) {
      say(p.id, `!${e.message || 'The audit could not be built.'}`);
      throw e;
    }
  });

  const open = (p) => { choose(p.id).then(ok => ok && navigate(`/projects/${encodeProjectId(p.id)}`)); };
  const remove = (p, mod) => ask({
    what: `${META[mod].label} from "${p.name}"`,
    effect: `${effectOf(mod, p.stats)} The project and its other services stay. This cannot be undone.`,
    onConfirm: () => run(`${p.id}-${mod}`, async () => { await api(`/businesses/${p.id}/services/${mod}`, { method: 'DELETE' }); toast(`${META[mod].label} removed from ${p.name}`); await refresh(); })
  });
  const add = (p, mod) => run(`${p.id}-${mod}`, async () => { await api(`/businesses/${p.id}/services/${mod}`, { method: 'PUT', body: { enabled: true } }); toast(`${META[mod].label} added to ${p.name}`); await refresh(); });
  const del = (p) => ask({
    what: `the project "${p.name}"`,
    effect: `The project and everything stored for it is deleted from the system: ${MODULES.filter(m => p.modules.includes(m)).map(m => META[m].label).join(', ') || 'no'} services, audits, keywords, rankings, reviews, articles, tasks, schedules, reports and links to its website and Google profile. Your Google Business Profile itself is not touched. This cannot be undone.`,
    onConfirm: () => run(`del-${p.id}`, async () => {
      await api(`/businesses/${p.id}`, { method: 'DELETE' });
      clearApiCache(); // nothing saved about the deleted project (or its Google account lists) is shown again
      const rest = (await refreshBusinesses()) || [];
      if (String(selected?.id ?? selected) === String(p.id) && rest.length) choose(rest[0].id);
      toast(`${p.name} deleted`);
      list.reload(true);
    })
  });

  return (
    <div className="space-y-5">
      {confirmNode}{toastNode}
      {editing && <EditProject p={editing} onClose={() => setEditing(null)} onSaved={async (name) => { setEditing(null); toast(`${name} updated`); clearApiCache(); await refresh(); }} />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="ai-glass-card rounded p-4"><div className="text-12 text-slate-500 flex items-center gap-1.5"><Briefcase size={13} /> {side === 'gmb' ? 'GMB projects' : 'SEO projects'}</div><div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{list.data ? rows.length : '—'}</div></div>
        {mods.map(m => (
          <div key={m} className="ai-glass-card rounded p-4" title={META[m].long}>
            <div className="text-12 text-slate-500">{META[m].label} <span className="text-slate-400">projects</span></div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{list.data ? count(m) : '—'}</div>
          </div>
        ))}
      </div>

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 p-4 border-b border-slate-100">
          <label className="relative flex-1 min-w-[200px] max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name, website, city or country" className="w-full h-9 pl-8 pr-3 text-13 rounded bg-white ring-1 ring-inset ring-slate-200 focus:ring-indigo-400 outline-none text-slate-900 placeholder-slate-400" />
          </label>
          <div className="flex items-center gap-1" role="group" aria-label="Filter by service">
            {['all', ...mods].map(m => (
              <button key={m} type="button" onClick={() => setMod(m)} aria-pressed={mod === m} className={`h-8 px-3 rounded-full text-12 font-semibold cursor-pointer ${mod === m ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{m === 'all' ? 'All' : META[m].label}</button>
            ))}
          </div>
          <Button size="sm" onClick={() => list.reload(true)} title="Reload"><RotateCcw size={12} /> Refresh</Button>
          <Link to={side === 'gmb' ? '/gmb-profile/onboarding' : '/onboarding'} className="ml-auto h-9 px-3.5 inline-flex items-center gap-1.5 rounded text-13 font-semibold bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm"><Plus size={14} /> New project</Link>
        </div>
        {error && <div className="p-4"><ErrorNote>{error}</ErrorNote></div>}
        {list.error ? <div className="p-4"><ErrorNote>{list.error.message}</ErrorNote></div>
          : !list.data ? <div className="p-4"><SkTable headers={['Project', 'Plan', 'Services', 'Market', 'Health', 'Actions']} rows={5} /></div>
            : !rows.length ? (
              <div className="py-14 text-center text-13 text-slate-500">
                <Briefcase size={28} className="mx-auto text-slate-300 mb-2" />
                <div className="font-semibold text-slate-700">No {side === 'gmb' ? 'GMB' : 'SEO'} projects yet</div>
                <div className="mt-1">Add a business with its website and Google profile to get started.</div>
                <Link to={side === 'gmb' ? '/gmb-profile/onboarding' : '/onboarding'} className="inline-flex mt-4 h-9 px-3.5 items-center gap-1.5 rounded text-13 font-semibold bg-indigo-600 text-white hover:bg-indigo-700"><Plus size={14} /> New project</Link>
              </div>
            ) : !shown.length ? <div className="py-12 text-center text-13 text-slate-500">No projects match the current search and filter.</div>
              : <ProjectsTable rows={shown} side={side} busy={busy} stage={stage} onOpen={open} onRemove={remove} onAdd={add} onDelete={del} onAudit={audit} onEdit={setEditing} />}
      </Card>
      <p className="text-12 text-slate-500 px-1">Removing a service deletes only what this app stored for it. The project and its other services stay, and nothing is changed on Google or on the website. Click + on a greyed service to set it up again.</p>
    </div>
  );
}

/** Who the project wants customers from, as saved when it was onboarded. */
export const targetText = (p) => {
  if (p.target_scope === 'international') return (p.target_countries || []).join(', ') || 'International';
  if (p.target_scope === 'national') return 'Whole country';
  return (p.target_areas || []).join(' · ');
};

export default function ProjectsPage() {
  return (
    <SeoShell step="details" title="Projects" subtitle="Every project you manage, the services it is set up for, and where to remove a service or the whole project" hideSwitcher portfolio needsBusiness={false}>
      <Projects />
    </SeoShell>
  );
}
