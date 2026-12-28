import React, { useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { SeoShell, Tabs } from './SeoUi';
import SectorGrowth from './SectorGrowth';
import MeasurePlan from './MeasurePlan';
import { Views as FixPlanViews } from './FixPlanPage';
import SectorHero from './SectorHero';
import DevLinkButton from './DevLinkButton';


/**
 * Every sector's own growth plan at /plan/<sector>. The search areas read the project growth plan filtered to their own area; the others read their own measurements.
 * Where the sector has fixes or the website audit behind it, they are tabs of the same plan: [name, kind, the fix-plan area it owns or null, whether the website audit belongs to it].
 */
const SECTORS = {
  seo: ['SEO', 'area', 'seo', false], gmb: ['GMB', 'area', 'gmb', false],
  sxo: ['Search Experience (SXO)', 'measure', null, false], ai: ['AI Search', 'area', null, false], blogs: ['Blogs', 'measure', null, false], traffic: ['Traffic & Market', 'measure', null, false], aipr: ['AI PR', 'measure', null, false],
  chatgpt: ['ChatGPT', 'measure', 'chatgpt', false], ads: ['Advertising', 'measure', null, false], social: ['Social', 'measure', null, false],
};

function Plan({ b, sector, name, kind, fixArea, audit }) {
  const [tab, setTab] = useState(fixArea ? 'fixes' : 'plan'); // the fixes come first, the growth plan after them
  const tabs = [...(fixArea ? [{ id: 'fixes', label: '1 · Fixes & upgrades' }] : []), { id: 'plan', label: fixArea ? '2 · Growth plan' : 'Targets & tasks' }];
  const main = kind === 'area' ? <SectorGrowth b={b} area={sector} name={name} /> : <MeasurePlan b={b} sector={sector} name={name} />;
  if (tabs.length === 1) return main;
  const intro = { plan: 'After the fixes: daily, weekly and monthly work and targets. A task closes when a real check passes.',
    fixes: 'Every change to make, and what each is worth. After changing something press "Check my fixes": a fix counts only when the check confirms it.' }[tab];
  return (
    <div className="space-y-3">
      <SectorHero b={b} area={fixArea} name={name} />
      <div className="flex flex-wrap items-end gap-x-6"><Tabs label={`${name} plan`} className="!mb-0 shrink-0" value={tab} onChange={setTab} tabs={tabs} />{tab === 'plan' && <p className="mb-2 ml-auto min-w-[240px] max-w-xl flex-1 text-12 text-slate-500">{intro}</p>}
        {fixArea === 'seo' && <div className="mb-2 ml-auto flex items-center gap-2"><span className="hidden text-12 text-slate-500 2xl:inline">Send every manual fix, with steps and code to copy, to your website developer:</span><DevLinkButton business={b} /></div>}</div>
      {tab === 'plan' && main}
      {tab === 'fixes' && <FixPlanViews b={b} defaultView="all" defaultArea={fixArea} />}
    </div>
  );
}

export default function SectorPlanPage() {
  const { sector } = useParams();
  if (sector === 'aeo' || sector === 'geo') return <Navigate to="/plan/ai" replace />; // AEO and GEO share one AI Search plan
  const cfg = SECTORS[sector];
  if (!cfg) return <Navigate to="/growth" replace />;
  const [name, kind, fixArea, audit] = cfg;
  return (
    <SeoShell title={`${name} Growth Plan`} subtitle={`Targets, tasks and fixes for ${name} only. Other sectors keep their own plan.`}>
      {(b) => <Plan key={`${b.id}-${sector}`} b={b} sector={sector} name={name} kind={kind} fixArea={fixArea} audit={audit} />}
    </SeoShell>
  );
}
