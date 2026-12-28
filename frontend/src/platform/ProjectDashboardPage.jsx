import React from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PlugZap, XCircle, Globe, MapPin, Phone, ListChecks, ArrowRight, ArrowUpRight, ArrowDownRight, Star, ScanSearch, FileText, TrendingUp, Link2, BarChart3, CheckCircle2, AlertTriangle } from 'lucide-react';
import { SeoShell, useSeoBusiness, Card, Badge, ScoreRing, scoreWord, SkStats, SkCard, Tabs } from './SeoUi';
import { useApi, api, fmt } from './seoApi';
import { useCountries } from './countries';
import { decodeProjectId } from './projectUrl';
import ProgressSection, { Attention } from './ProjectProgress';
import GrowthProgress from './GrowthProgress';
import { FixStats } from './FixInsights';
import { SideContext } from './side';
import { useProjectData, AreaGrid, ConnectionStrip } from './ProjectAreas';
import TabStats from './ProjectTabs';
import ClearCacheButton from './ClearCacheButton';
import { Journey, Scoreboard } from './ProjectOverview';

const AREA_LABEL = { technical: 'Technical SEO', onpage: 'On-page SEO', gbp: 'Google Business Profile', content: 'Content', speed: 'Site speed', geo: 'AI search (GEO)', aeo: 'Answer engines (AEO)', local: 'Local SEO', backlinks: 'Backlinks', reviews: 'Reviews' };
const label = (k) => AREA_LABEL[k] || String(k).replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
const tone = (s) => (s >= 80 ? 'green' : s >= 60 ? 'amber' : 'red');

function Delta({ now, before }) {
  if (!before && !now) return null;
  const d = (now || 0) - (before || 0);
  if (!d) return <span className="text-11.5 text-slate-400">same as the 30 days before</span>;
  const up = d > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={`text-11.5 font-semibold inline-flex items-center gap-0.5 ${up ? 'text-emerald-600' : 'text-red-600'}`}><Icon size={13} />{up ? '+' : ''}{fmt(d)} vs the 30 days before</span>;
}

function Stat({ icon: Icon, label: l, value, children }) {
  return (
    <div className="ai-glass-card rounded p-4 flex items-start gap-3 min-w-0">
      <span className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center shrink-0"><Icon size={17} /></span>
      <div className="min-w-0">
        <div className="text-12 font-semibold text-slate-500 truncate">{l}</div>
        <div className="text-24 leading-tight font-bold text-slate-900 tabular-nums">{value ?? '—'}</div>
        {children}
      </div>
    </div>
  );
}

const LINKS = [
  ['Website audit', '/website-audit', ScanSearch, 'Site health, errors and warnings'],
  ['Position tracking', '/rank-tracking/landscape', TrendingUp, 'Where you rank on Google'],
  ['Blogs', '/ai-content-generation/blog', FileText, 'Write and publish articles'],
  ['Backlinks', '/backlinks/links', Link2, 'Links pointing to the site'],
  ['Website traffic', '/traffic', BarChart3, 'Visits and where they come from']
];

function Connections({ b }) {
  const c = useApi(`/businesses/${b.id}/connections`);
  if (c.error) return null;
  const d = c.data;
  return (
    <Card title="Connections" subtitle={d ? `${d.connected} of ${d.total} connected for this project` : 'Checking…'}>
      {!d ? <p className="text-13 text-slate-400">Checking…</p> : (
        <ul className="divide-y divide-slate-100">
          {d.connections.filter(x => x.key !== 'gbp').map(x => (
            <li key={x.key} className="py-2.5 flex items-start gap-3">
              {x.connected ? <CheckCircle2 size={17} className="text-emerald-600 mt-0.5 shrink-0" /> : x.level === 'warn' ? <AlertTriangle size={17} className="text-amber-500 mt-0.5 shrink-0" /> : <XCircle size={17} className="text-slate-300 mt-0.5 shrink-0" />}
              <div className="flex-1 min-w-0"><div className="text-13 font-semibold text-slate-900 flex flex-wrap items-center gap-2">{x.label}<Badge tone={x.connected ? 'green' : x.level === 'warn' ? 'amber' : 'gray'}>{x.connected ? 'Connected' : 'Not connected'}</Badge></div><div className="text-12 text-slate-500">{x.detail}</div></div>
              {!x.connected && x.to && <Link to={x.to} className="text-12.5 font-semibold text-indigo-600 hover:underline inline-flex items-center gap-1 shrink-0"><PlugZap size={13} />Connect</Link>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function TargetMarket({ b }) {
  const countries = useCountries();
  const name = (c) => (countries || []).find(x => x.code === c)?.name || c;
  const scope = b.target_scope || 'local';
  const places = scope === 'international' ? (b.target_countries || []).map(name) : scope === 'local' ? (b.target_areas || []) : [];
  return (
    <Card title="Target market" subtitle="Where this project wants customers from (set when it was onboarded)">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="blue">{scope === 'local' ? 'Local' : scope === 'national' ? 'National' : 'International'}</Badge>
        {places.map(p => <span key={p} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-12.5 text-slate-700"><MapPin size={12} />{p}</span>)}
        {scope === 'national' && <span className="text-13 text-slate-600">Customers from across the whole country.</span>}
        {scope !== 'national' && places.length === 0 && <span className="text-13 text-slate-500">No target {scope === 'local' ? 'areas' : 'countries'} saved yet.</span>}
      </div>
    </Card>
  );
}

const TABS = [['overview', 'Overview'], ['seo', 'SEO'], ['backlinks', 'Backlinks'], ['ai', 'AI search'], ['sxo', 'SXO'], ['traffic', 'Search & traffic'], ['progress', 'Progress'], ['setup', 'Setup']];
const AREA_TABS = ['seo', 'backlinks', 'ai', 'sxo', 'traffic'];

/** One screen at a time instead of one long page. */
function TabBar({ tab, setTab }) {
  return (
    <Tabs label="Project dashboard sections" className="!mb-0" value={tab} onChange={setTab} tabs={TABS} />
  );
}

function ProjectDashboard({ b, tab, setTab }) {
  const P = useProjectData(b);
  const ov = P.ov;
  const d = ov.data;
  if (ov.error) return <Card><p className="text-13 text-red-600">{ov.error.message}</p></Card>;
  if (!d) return <div className="space-y-4"><SkStats labels={['Overall score', 'Calls · 30 days', 'Directions · 30 days', 'Website clicks · 30 days']} /><SkCard title="Loading this project…"><div className="h-24" /></SkCard></div>;

  const cur = d.insights?.last_30 || {};
  const prev = d.insights?.previous_30 || {};
  const areas = Object.entries(d.areas || {}).filter(([k, a]) => a.score != null && k !== 'gbp' && k !== 'local');
  const failed = Object.entries(d.failed || {});
  const fixes = d.profile?.top_fixes || [];
  const tasks = d.pending_tasks || [];
  const noData = !areas.length;

  return (
    <div className="space-y-5">
      <div className="ai-glass-card rounded p-5 flex flex-wrap items-center gap-5">
        <ScoreRing score={d.seo_score?.score ?? d.last_audit?.score ?? 0} size={104} label={(d.seo_score?.score ?? d.last_audit?.score) == null ? 'No SEO score' : scoreWord(d.seo_score?.score ?? d.last_audit?.score)} />
        <div className="flex-1 min-w-[240px] space-y-1.5">
          <h2 className="text-20 font-semibold text-slate-900">{b.name}</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-13 text-slate-600">
            {b.website && <a href={b.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-indigo-600 hover:underline"><Globe size={14} />{b.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>}
            {(b.area || b.city) && <span className="inline-flex items-center gap-1.5"><MapPin size={14} />{[b.area, b.city].filter(Boolean).join(', ')}</span>}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(d.seo_score?.score ?? d.last_audit?.score) != null && <Badge tone={tone(d.seo_score?.score ?? d.last_audit?.score)}>SEO score {d.seo_score?.score ?? d.last_audit?.score}/100{d.seo_score?.score == null && d.last_audit?.at ? ` · ${new Date(d.last_audit.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</Badge>}
            <Badge tone="blue">{(b.target_scope || 'local') === 'local' ? 'Local' : b.target_scope === 'national' ? 'National' : 'International'} target</Badge>
            {b.created_at && <Badge tone="gray">Started {new Date(b.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</Badge>}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-2.5"><span className="text-12.5 text-slate-600">A screen shows something old or removed? Clear what the software remembers for this project.</span><ClearCacheButton b={b} /></div>

      <TabBar tab={tab} setTab={setTab} />

      {tab === 'overview' && <div className="space-y-5"><Journey P={P} onTab={setTab} last={d.last_audit} /><div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-5 items-start"><GrowthProgress bid={b.id} compact /><Attention b={b} /></div><Scoreboard P={P} onTab={setTab} /><ProgressSection b={b} view="overview" /></div>}
      {AREA_TABS.includes(tab) && <TabStats P={P} tab={tab} />}
      {tab === 'progress' && <div className="space-y-6"><GrowthProgress bid={b.id} panesOnly title="How the scores moved" /><FixStats b={b} /><ProgressSection b={b} view="progress" /></div>}

      {tab === 'setup' && (
        <div className="space-y-5">
      {noData && (
        <div className="rounded bg-sky-50 ring-1 ring-inset ring-sky-100 px-4 py-3 text-13 text-sky-900">
          Nothing has been measured for this project yet. Run a <Link to="/website-audit" className="font-semibold underline">website audit</Link>: the numbers appear here.
        </div>
      )}

      <div id="setup" className="scroll-mt-24 grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <TargetMarket b={b} />
        <Connections b={b} />
      </div>

      <div>
        <h3 className="text-15 font-semibold text-slate-900 mb-2">Work on this project</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {LINKS.map(([t, to, I, hint]) => (
            <Link key={to} to={to} className="ai-glass-card rounded p-4 flex items-center gap-3 hover:ring-1 hover:ring-indigo-200">
              <span className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center shrink-0"><I size={17} /></span>
              <span className="min-w-0 flex-1"><span className="block text-13.5 font-semibold text-slate-900">{t}</span><span className="block text-12 text-slate-500">{hint}</span></span>
              <ArrowRight size={15} className="text-slate-300" />
            </Link>
          ))}
        </div>
      </div>
        </div>
      )}
    </div>
  );
}

export default function ProjectDashboardPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [selected, choose] = useSeoBusiness();
  const want = decodeProjectId(projectId) || 0;
  const have = Number(selected?.id ?? selected) || null;
  const asked = React.useRef(false);
  const { section } = useParams(); // /projects/CODE/backlinks: the section is part of the address, not a ?tab=
  const [params] = useSearchParams();
  const asked0 = section || params.get('tab'); // an old ?tab= address still opens the right section
  const asked_ = asked0 === 'audit' ? 'seo' : asked0; // the site audit is part of the SEO tab now
  const tab = TABS.some(([id]) => id === asked_) ? asked_ : 'overview';
  const setTab = (id) => navigate(`/projects/${projectId}${id === 'overview' ? '' : `/${id}`}`, { replace: true });
  React.useEffect(() => { // the address names the project: make it the selected one (two-step check included); if that is declined, go back to the list
    if (!want) { navigate('/seo-projects', { replace: true }); return; } // not a project code
    if (have === want || asked.current) return;
    asked.current = true;
    choose(want).then(ok => { if (!ok) navigate('/seo-projects', { replace: true }); });
  }, [want, have, choose, navigate]);
  return (
    <SeoShell title="SEO project dashboard" subtitle="The SEO of this project: website health, rankings, backlinks, AI search, SXO, traffic and what to do next" hideSwitcher>
      {(b) => (b && b.id === want ? (
        <SideContext.Provider value={{ side: 'seo', setSide: () => {} }}><ProjectDashboard key={b.id} b={b} tab={tab} setTab={setTab} /></SideContext.Provider>
      ) : null)}
    </SeoShell>
  );
}
