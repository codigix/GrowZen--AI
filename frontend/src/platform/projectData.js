import { useApi } from './seoApi';

// One home for the project's shared data. Every page that shows these figures reads them through these hooks, so they all use the same address:
// the request is made once, kept for a short while, and every page shows the same numbers. Add a page's own query only for data that is really its own.
export const PATHS = {
  fixPlan: (id) => `/businesses/${id}/fix-plan`,
  audit: (id) => `/businesses/${id}/audit-overview`,
  backlinks: (id, months = 0) => `/businesses/${id}/backlink-hub/overview?months=${months}`,
  geo: (id) => `/businesses/${id}/geo`
};

/** The fix list ("what to fix"): the Growth Plan, the area pages, SXO and GEO all show it. */
export const useFixPlan = (b) => useApi(b ? PATHS.fixPlan(b.id) : null);
/** The finished Website Audit's overview: health, issues, pages to improve. */
export const useAuditOverview = (b) => useApi(b ? PATHS.audit(b.id) : null);
/** The Backlinks totals and breakdowns. `months` 0 is all time; pass `skip` to not ask; `quiet` to not block the page loader. */
export const useBacklinkOverview = (b, months = 0, skip = false, quiet = false) => useApi(b && !skip ? PATHS.backlinks(b.id, months) : null, quiet ? { quiet: true } : undefined);
/** The saved AI answers (prompts, results, share of voice) behind every AI / GEO / AEO page. */
export const useGeoData = (b) => useApi(b ? PATHS.geo(b.id) : null);
