import React from 'react';
import { LinkTabs } from './SeoUi';

/** The one way keywords reach Prepare: every finder (Find Keywords, Keyword ideas, the AI plan) calls this, so the limit and the address are decided once. */
export const PREPARE_MAX = 12;
export const prepareUrl = (keywords) => `/keyword-management/prepare?k=${[...keywords].slice(0, PREPARE_MAX).map(encodeURIComponent).join('|')}`;
export const prepareLabel = (n) => (n ? `Send ${Math.min(n, PREPARE_MAX)} selected to Prepare${n > PREPARE_MAX ? ` (first ${PREPARE_MAX} of ${n})` : ''}` : 'Tick keywords to send to Prepare');

const TABS = [
  ['workspace', 'Your site & competitors', 'Keywords from your website, Search Console, your Google listing and competitors, in one list', '/keyword-management/workspace'],
  ['ideas', 'Keyword ideas & AI plan', 'Type a topic and a place: Google Keyword Planner ideas, or an AI plan for the business', '/keyword-management/magic?tab=ideas'],
  ['overview', 'One keyword in depth', 'Trend, cost, competition, the first Google results, questions and ads for one keyword', '/keyword-management/magic?tab=overview'],
  ['gap', 'Competitor gap', 'Keywords your competitors rank for and you do not', '/competitor-finder?tab=gap'],
];

/** The ways of finding keywords, as one strip. Whatever is found goes to the same Prepare step. */
export function FindTabs({ active, extra = {} }) {
  const qs = new URLSearchParams(extra).toString();
  return <LinkTabs label="Find keywords" className="!mb-0" active={active} tabs={TABS.map(([id, label, title, to]) => ({ id, label, title, replace: true, to: id === 'ideas' || id === 'overview' ? `${to.split('?')[0]}?${new URLSearchParams({ ...extra, tab: id })}` : to }))} />;
}
