import React, { Suspense, lazy } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SeoShell, LinkTabs } from './SeoUi';
import { KeywordMagicBody } from './KeywordMagicTool';

const Overview = lazy(() => import('./SeoToolkit').then(m => ({ default: m.KeywordOverviewBody })));

/** One keyword page: Overview is one keyword in depth (trend, cost, the Google results, questions, ads); Keyword ideas is every idea around it to filter and save. They share the keyword in the address. */
const TABS = [['overview', 'Overview', 'One keyword in depth: searches and trend, cost, competition, the first results on Google, questions and ads'], ['ideas', 'Keyword ideas', 'Every idea around it, with filters, difficulty and save to your workspace']];

export function KeywordHubPage() {
  const [params] = useSearchParams();
  const tab = params.get('tab') === 'ideas' ? 'ideas' : 'overview';
  const rest = Object.fromEntries([...params].filter(([k]) => k !== 'tab' && k !== 'view'));
  return (
    <SeoShell title="Keyword Magic Tool" subtitle="Look at one keyword in depth, then browse every keyword idea around it">
      {(b) => (
        <div className="space-y-4">
          <LinkTabs label="Keyword Magic Tool" className="!mb-0" active={tab} tabs={TABS.map(([id, l, hint]) => ({ id, label: l, title: hint, replace: true, to: `/keyword-management/magic?${new URLSearchParams({ ...rest, tab: id })}` }))} />
          <Suspense fallback={null}>{tab === 'ideas' ? <KeywordMagicBody key={b.id} b={b} /> : <Overview key={b.id} b={b} />}</Suspense>
        </div>
      )}
    </SeoShell>
  );
}
