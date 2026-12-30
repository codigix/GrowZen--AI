/**
 * The plans, described by what actually runs for each one (see the default plan schedules in the backend playbook).
 * PLACEHOLDER AMOUNTS (INR, excl. GST, billed for the whole term of 3, 6 or 12 months): set the real prices here;
 * the landing page and Connections both read them. `includes` are short feature keys.
 */
export const PLANS = [
  { name: 'Starter', terms: { 3: 2999, 6: 5499, 12: 9999 }, who: 'A single location', price: 'From ₹2,999 for 3 months + GST', includes: [
    'Monthly full audit', 'SEO Autopilot: monthly run', 'Every fix asks your approval', 'Daily review check, replies drafted', 'Weekly Google post drafts', 'Monthly report'
  ] },
  { name: 'Growth', popular: true, terms: { 3: 5999, 6: 10999, 12: 19999 }, who: 'A business with a website', price: 'From ₹5,999 for 3 months + GST', includes: [
    'Everything in Starter', 'SEO Autopilot: weekly run', 'Safe fixes applied automatically', 'One deploy per run', 'Weekly rank tracking', 'Weekly technical checks'
  ] },
  { name: 'Pro', terms: { 3: 11999, 6: 21999, 12: 39999 }, who: 'Competitive local markets', price: 'From ₹11,999 for 3 months + GST', includes: [
    'Everything in Growth', 'SEO Autopilot: your own rules', 'Automatic, ask first or never', 'Every fix verified live', 'Change history for every fix', 'Weekly AI search visibility check'
  ] },
  { name: 'Agency', terms: { 3: 24999, 6: 44999, 12: 79999 }, who: 'Agencies and freelancers', price: 'From ₹24,999 for 3 months + GST', includes: [
    'The Pro schedule for every client', 'SEO Autopilot on every client site', 'Separate rules for each client', 'Many clients in one account', 'Monthly PDF report per client', 'Team members'
  ] }
];

export const TERMS = [3, 6, 12];
export const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
