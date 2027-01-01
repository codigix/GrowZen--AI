import React, { useState } from 'react';
import GmbAutomationBoard from './GmbAutomationBoard';
import GmbHistory from './GmbHistory';
import GmbPlan from './GmbPlan';
import GmbQueue from './GmbQueue';
import GmbStrategy from './GmbStrategy';
import GetReviews from './GetReviews';
import { SeoShell, Tabs, useSeoBusiness, useUrlTab } from './SeoUi';
import { useApi } from './seoApi';

const TABS = ['plan', 'queue', 'reviews', 'strategy', 'settings', 'history'];
const OLD = { playbook: 'settings', results: 'history', log: 'history' }; // tabs that were joined into another: their links still open the right place

function AutomationPage({ business: b }) {
  const [asked, setTab] = useUrlTab('plan', [...TABS, ...Object.keys(OLD)]);
  const tab = OLD[asked] || asked;
  const [past, setPast] = useState(asked === 'results' ? 'results' : 'activity');
  const autopilot = useApi(b ? `/businesses/${b.id}/autopilot` : null); // everything prepared for this profile, its settings and its counts
  const counts = autopilot.data?.counts;
  return (
    <SeoShell title="GMB automation" subtitle="What runs by itself on the Google profile, what it did, what comes next and what needs you">
      {/* Without icons, and wrapping on a narrower desktop, so no tab is hidden off the edge. */}
      <Tabs value={tab} onChange={setTab} label="GMB automation" className="mb-4 lg:flex-wrap" tabs={[
        { id: 'plan', label: 'Overview' }, { id: 'queue', label: 'Approvals', count: counts?.inbox || undefined, tone: 'amber' }, { id: 'reviews', label: 'Get reviews', count: counts?.ask || undefined },
        { id: 'strategy', label: 'Strategy' }, { id: 'settings', label: 'Settings' }, { id: 'history', label: 'History' }].map(t => ({ ...t, icon: false }))} />
      {b && tab === 'plan' && <GmbPlan b={b} inbox={autopilot.data?.inbox} onChanged={() => autopilot.reload(true)} />}
      {b && tab === 'queue' && <GmbQueue b={b} state={autopilot} />}
      {b && tab === 'reviews' && <GetReviews b={b} onCount={(ask) => autopilot.setData(d => (d && d.counts.ask !== ask ? { ...d, counts: { ...d.counts, ask } } : d))} />}
      {b && tab === 'strategy' && <GmbStrategy b={b} />}
      {b && tab === 'settings' && <GmbAutomationBoard business={b} state={autopilot} />}
      {b && tab === 'history' && <GmbHistory b={b} view={past} onView={setPast} />}
    </SeoShell>);
}

/** The project chosen in the switcher. Another project starts the page again, so the items of one never show under the name of another. */
export default function AiAgentPage() {
  const [business] = useSeoBusiness();
  return <AutomationPage key={business?.id || 'none'} business={business} />;
}
