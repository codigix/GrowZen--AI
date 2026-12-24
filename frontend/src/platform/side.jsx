import React, { createContext, useContext } from 'react';

/**
 * SEO and GMB are two separate products inside one project. A page that both of them use (reports, progress, onboarding, connections) shows ONE side at a time:
 * the side follows the menu section you are in (SEO or GMB), is remembered, and can be switched with <SideSwitch /> at the top of the page.
 */
export const SideContext = createContext({ side: 'seo', setSide: () => { } });
export const useSide = () => useContext(SideContext);

export const SIDES = [['seo', 'SEO · website'], ['gmb', 'GMB · Google profile']];

export function SideSwitch({ className = '' }) {
  const { side, setSide } = useSide();
  return (
    <div role="tablist" aria-label="Show" className={`inline-flex rounded-lg bg-slate-100 p-0.5 ${className}`}>
      {SIDES.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={side === k} onClick={() => setSide(k)}
          className={`h-8 px-3.5 rounded-md text-13 font-semibold cursor-pointer ${side === k ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800'}`}>{l}</button>))}
    </div>
  );
}

/** Shows its children only on that side. */
export function ForSide({ is, children }) {
  const { side } = useSide();
  return side === is ? <>{children}</> : null;
}

/** A route or a few words: which side does it belong to? Used to sort checklist items. */
const GMB_ROUTE = /^\/(gmb|google-posts|media-management|reviews|plan\/gmb|fix-plan\/gmb|rank-tracking\/geo|off-page-seo\/citations)/;
const GMB_WORDS = /google (business )?profile|google maps|google post|reviews?\b|listings?\b|citation|nap\b|photos?\b|opening hours|map pack|\bgbp\b|\bgmb\b/i;
export const sideOfItem = (to, text = '') => (GMB_ROUTE.test(to || '') || GMB_WORDS.test(text || '') ? 'gmb' : 'seo');
