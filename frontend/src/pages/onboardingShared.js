import { Calendar, MessageCircle, Star, TrendingUp } from 'lucide-react';
import { api } from '../platform/seoApi';

/** What both onboarding screens share: the public sign-up page (GetStartedPage) and the steps inside the app (OnboardingSteps). */

export const CATEGORIES = ['Dentist', 'Hospital', 'Eye care center', 'Medical clinic', 'Physiotherapist', 'Dermatologist', 'Restaurant', 'Cafe', 'Bakery', 'Hotel', 'Gym', 'Beauty salon',
  'Real estate agency', 'School', 'Coaching center', 'Car repair', 'Electrician', 'Plumber', 'Interior designer', 'Lawyer', 'Accountant', 'Software company', 'Manufacturer', 'Retail store'];

// [value saved on the business, title, icon, one line about it]
export const GOALS = [
  ['More enquiries', 'Get More Enquiries', MessageCircle, 'Calls and messages from your profile'],
  ['Google visibility', 'Improve Google Visibility', TrendingUp, 'Show higher in Search and Maps'],
  ['More bookings', 'Increase Bookings', Calendar, 'More appointments and orders'],
  ['More reviews', 'Grow Reviews', Star, 'More ratings, and replies to them']
];

export const AUTOMATIONS = [
  ['profile', 'Optimize Google Business Profile', 'Suggests better details and descriptions'],
  ['posts', 'Create Weekly Google Posts', 'Drafts a post each week for your approval'],
  ['replies', 'Set Up Review Responses', 'Drafts a reply to each new review'],
  ['keywords', 'Target Local Keywords', 'Suggests local search phrases to target']
];

// The other Google services one sign-in covers (keys of `permissions` on GET /connections).
export const GOOGLE_SERVICES = [
  ['search_console', 'Search Console', 'Search queries, clicks and positions of the website'],
  ['analytics', 'Analytics', 'Website traffic for the Traffic & Market pages'],
  ['google_ads', 'Google Ads', 'Ad account data for the Ad pages'],
  ['send_email', 'Gmail', 'Sending email from the connected account']
];

// Each line of the analysis is read from what the server has really finished: nothing is animated by the clock.
export const CHECKS = [
  ['Analysing Google Business Profile', (d) => d.audit('gbp'), 'Google profile'],
  ['Crawling Your Website', (d) => d.audit('technical') && d.audit('onpage'), 'website crawl'],
  ['Finding Local Competitors', (d) => d.audit('rankings'), 'competitors'],
  ['Researching Keywords', (d) => ['done', 'failed'].includes(d.research), 'keywords'],
  ['Generating Growth Strategy', (d) => d.tasks > 0, 'growth plan']
];

// Inside the app this is GMB onboarding, so only Google Business Profile work is checked: no website crawl or website keyword research.
export const GMB_CHECKS = [
  ['Analysing Google Business Profile', (d) => d.audit('gbp'), 'Google profile'],
  ['Checking Google Maps Ranking and Competitors', (d) => d.audit('rankings'), 'Maps ranking'],
  ['Checking Business Listings', (d) => d.audit('citations'), 'listings'],
  ['Building Your Google Profile Plan', (d) => d.tasks > 0, 'growth plan']
];
const GMB_AUDITS = ['gbp', 'rankings', 'citations'];

export async function readAnalysis(id) {
  const [audits, research, plan] = await Promise.all([api(`/businesses/${id}/audits?limit=30&slim=true`), api(`/businesses/${id}/research`), api(`/businesses/${id}/workplan`)]);
  return { running: audits.some((a) => a.status === 'running') || ['queued', 'running'].includes(research.status), any: audits.length > 0 || research.status !== 'none', audit: (kind) => audits.some((a) => a.kind === kind && ['done', 'failed'].includes(a.status)), research: research.status, gmbRunning: audits.some((a) => a.status === 'running' && GMB_AUDITS.includes(a.kind)), gmbAny: audits.some((a) => GMB_AUDITS.includes(a.kind)), tasks: plan.items.length + plan.backlog_elsewhere.length };
}

export const complete = (data, checks = CHECKS) => checks.every(([, ready]) => ready(data));

/** Starts whatever has not run yet: the missing audits and research, else only the growth plan. */
export async function startAnalysis(id, data) {
  const missing = ['gbp', 'technical', 'onpage', 'rankings'].filter((kind) => !data.audit(kind));
  const research = !['done', 'failed'].includes(data.research);
  if (missing.length) await api(`/businesses/${id}/audits`, { method: 'POST', body: data.any ? { kinds: missing } : {} });
  if (research) await api(`/businesses/${id}/research`, { method: 'POST', body: {} });
  if (!missing.length && !research) await api(`/businesses/${id}/workplan/generate`, { method: 'POST', body: {} });
}

export const planFromChecks = (id) => api(`/businesses/${id}/workplan/generate`, { method: 'POST', body: {} });

/** The GMB run: the missing profile audits, else only the plan. */
export async function startGmbAnalysis(id, data) {
  const missing = GMB_AUDITS.filter((kind) => !data.audit(kind));
  if (missing.length) await api(`/businesses/${id}/audits`, { method: 'POST', body: { kinds: missing } });
  else await planFromChecks(id);
}

export const ONBOARDING_FLAG = 'bevisibe:onboarding'; // set before leaving for Google, so the connect page sends the person back here
export const RETURN_STEP = `${ONBOARDING_FLAG}:step`; // which step they left from

// Leaves for Google's sign-in; the connect page brings the person back to this path, on the step they left from.
export async function goToGoogle(step) {
  try { sessionStorage.setItem(ONBOARDING_FLAG, window.location.pathname); sessionStorage.setItem(RETURN_STEP, String(step)); } catch (e) { /* private window */ }
  window.location.assign((await api('/connections/google/start?account=other')).url);
}

export const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-13 text-slate-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-200 disabled:bg-slate-50';
export const label = 'block text-12 font-semibold text-slate-700 mb-1';
