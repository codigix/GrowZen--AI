import { MousePointerClick, ShieldAlert, ScanLine, MessageSquare, BarChart3, House, Settings, Megaphone, Newspaper, MessageCircle, LayoutGrid, Activity, Award, Bookmark, Bot, Building2, CalendarDays, Columns3, FileBarChart, FileText, Globe, Layers, LayoutDashboard, Lightbulb, Link2, MapPin, Plug, Radar, ScanSearch, Search, Send, Sparkles, Star, Store, Swords, Target, TrendingUp, Users, Wand2, Workflow } from 'lucide-react';

// The sidebar's sections and pages. Kept apart from Layout so the breadcrumbs can read the same map without a circular import.
export const SIDEBAR_GROUPS = [
  {
    title: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/growth', label: 'Growth Plan', icon: Target, badge: 'New' },
      { to: '/projects', label: 'Projects', icon: Layers },
      { to: '/tracking-overview', label: 'Tracking Overview', icon: MapPin },
      { to: '/onboarding', label: 'Business Onboarding', icon: Building2, badge: 'Phase 1' }
    ]
  },
  {
    title: 'Site Performance',
    items: [
      { to: '/website-audit', label: 'Website Audit & X-Ray', icon: ScanSearch },
      { to: '/rank-tracking/landscape', label: 'Position Tracking', icon: MapPin },
      { to: '/traffic', label: 'Website Traffic', icon: Activity, badge: 'New' },


    ]
  },
  {
    title: 'Competitive Analysis',
    items: [
      { to: '/domain-overview', label: 'Domain Overview', icon: Globe },
      { to: '/organic-rankings', label: 'Organic Rankings', icon: TrendingUp },
      { to: '/top-pages', label: 'Top Pages', icon: FileText },
      { to: '/competitor-finder', label: 'FInd Competitors ', icon: Swords },
      { to: '/competitor-watch', label: 'Competitor Watch', icon: Radar, badge: 'New' }
    ]
  },
  {
    title: 'Keyword Research',
    items: [
      { to: '/keyword-management/magic', label: 'Keyword Magic Tool', icon: Wand2, also: ['/keyword-overview'] },
      { to: '/keyword-management/magic2', label: 'Keyword Magic Tool 2.0', icon: Wand2, badge: 'New' },
      { to: '/keyword-management/strategy', label: 'Keyword Strategy Builder', icon: Layers },
      { to: '/keyword-management/tracked', label: 'Saved Keywords', icon: Bookmark }
    ]
  },
  {
    title: 'Content Ideas',
    items: [
      { to: '/ai-content-generation/trends', label: 'Topic Research', icon: Lightbulb },
      { to: '/ai-content-generation/blog', label: 'SEO Writing Assistant', icon: Sparkles, badge: 'AI' },
      { to: '/ai-content-generation/calendar', label: 'Content Calendar & CMS', icon: CalendarDays }
    ]
  },
  {
    title: 'Link Building',
    items: [
      { to: '/backlinks/links', label: 'Backlinks', icon: Link2, badge: 'New' },
      { to: '/backlink-audit', label: 'Backlink Audit', icon: ShieldAlert, badge: 'New' },
      { to: '/backlink-checker', label: 'Backlink Checker', icon: Link2, badge: 'New' },
      { to: '/off-page-seo/outreach', label: 'Outreach', icon: Send }
    ]
  },
  {
    title: 'Local SEO & Maps',
    items: [
      { to: '/gmb-profile', label: 'GBP Profile Manager', icon: Store },
      { to: '/reviews', label: 'Reviews & Reputation', icon: Star },
      { to: '/off-page-seo/citations', label: 'Local Citations & NAP', icon: Award }
    ]
  },
  {
    title: 'AI & Automation',
    items: [
      { to: '/geo-optimization', label: 'AI Search Visibility', icon: Radar },
      { to: '/automation', label: 'AI Tasks & Approvals', icon: Bot },
      { to: '/automation-pipeline', label: 'Automation Pipeline', icon: Workflow }
    ]
  },
  {
    title: 'Business Results',
    items: [
      { to: '/leads', label: 'Leads & Conversions', icon: Target },
      { to: '/reports', label: 'Analytics & Client Reports', icon: FileBarChart }
    ]
  },
  {
    title: 'Administration',
    items: [
      { to: '/google-integrations', label: 'Integrations & APIs', icon: Plug },
      { to: '/users', label: 'Team & Permissions', icon: Users, adminOnly: true }
    ]
  }
];

import { soon } from './featureCatalog';

const BY_TO = Object.fromEntries(SIDEBAR_GROUPS.flatMap(grp => grp.items).map(i => [i.to, i]));
const page = (to, extra = {}) => ({ ...(BY_TO[to] || { to, label: to }), ...extra });

/**
 * The far-left rail: each entry opens its own panel of pages. A page can appear under more than one section (as in the tools this layout
 * follows); only sections with pages that exist here are listed.
 */
const link = (to, label) => ({ to, label });
/** A pointer to a page another section owns (the Blogs section owns the writing pages, Traffic & Market the traffic ones): it is listed here so the path is not lost,
 *  but pressing it opens that section, and the page is never shown as belonging to this one. */
const go = (to, label, section) => ({ to, label, elsewhere: section });

export const SIDEBAR_SECTIONS = [
  { id: 'home', label: 'Home', title: 'Home', icon: House, groups: [{ items: [page('/dashboard'), page('/growth'), page('/projects'), page('/tracking-overview'), page('/onboarding'), link('/gmb-profile/overview', 'GMB Dashboard')] }] },
  {
    id: 'seo', label: 'SEO', title: 'SEO', icon: TrendingUp, groups: [
      { items: [link('/plan/seo', 'Growth Plan')] },
      { items: [link('/areas/seo', 'SEO overview')] },
      { title: 'On-page · Audit', items: [page('/website-audit', { label: 'Website audit' }), link('/page-indexing', 'Page Indexing')] },
      { title: 'Competitors', items: [page('/competitor-finder'), go('/competitor-watch', 'Competitor Watch', 'traffic'), link('/competitor-finder?tab=keywords', 'Competitor Keywords'), link('/organic-rankings/page', 'Organic Rankings')] },
      {
        title: 'Keywords', items: [
          { to: '/keyword-management/workspace', label: 'Find Keywords', also: ['/keyword-management/ai', '/keyword-management/discover', '/keyword-management/planner', '/keyword-management/explorer'] },
          { to: '/keyword-management/magic', label: 'Keywords Magic Tool', also: ['/keyword-overview'] },
          { to: '/keyword-management/magic2', label: 'Keywords Magic Tool 2.0', badge: 'New' },
          link('/keyword-management/prepare', 'Prepare Keywords'),
          link('/keyword-management/strategy', 'Strategy Builder'),
          page('/keyword-management/tracked', { label: 'My Keywords' }),
          link('/keyword-management/topics', 'Keyword Topics'),
          { to: '/keyword-management/mapping', label: 'Keyword Mapping', also: ['/keyword-management/use'] }]
      },
      { title: 'On-page · Update', items: [go('/ai-content-generation/blog', 'Write content', 'Blogs')] },
      { title: 'Tracking', items: [page('/rank-tracking/landscape', { label: 'Position Tracking', also: ['/rank-tracking'] }), link('/keyword-management/status', 'Keyword Status'), link('/search-insights', 'Search & Visitor Insights'), link('/traffic', 'Website Traffic')] },
      { title: 'Off-page · Links', items: [{ to: '/backlinks/overview', label: 'Backlinks', also: ['/backlinks/links', '/backlinks/graph', '/backlinks/anchors', '/backlinks/pages', '/backlinks/outbound', '/backlinks/sites'] }, link('/backlinks/domains', 'Referring Domains'), link('/backlink-audit', 'Backlink Audit'), link('/backlinks/opportunities', 'Link Opportunities'), link('/backlinks/gap', 'Competitor Gap'), page('/off-page-seo/outreach'), link('/off-page-seo/citations', 'Local Listings'), page('/backlink-checker')] },
    ]
  },
  {
    id: 'GMB', label: 'GMB', title: 'GMB', icon: MapPin, groups: [
      { items: [link('/plan/gmb', 'Growth Plan')] },
      { items: [link('/areas/gmb', 'GMB overview')] },
      {
        items: [{ to: '/gmb-profile/project', label: 'Project Overview', also: ['/gmb-profile/gmb-audit', '/gmb-profile/profile'] }, link('/gmb-profile/performance', 'Performance'),
        page('/reviews', { label: 'Reviews & Reputation' }), page('/google-posts', { label: 'Posts' }), page('/media-management', { label: 'Photos' })]
      },
      { title: 'Listings & Rankings', items: [page('/off-page-seo/citations', { label: 'Listing Management' }), link('/rank-tracking/geo', 'Map Rank Tracker'), link('/gmb-profile/competitors', 'Maps Competitors')] },
      { title: 'Optimization', items: [link('/gmb-profile/local-seo', 'Local SEO'), link('/gmb-profile/ai', 'AI Recommendations')] },
      { title: 'Manage', items: [page('/automation', { label: 'AI Tasks & Approvals' }), link('/gmb-profile/tasks', 'Tasks & Activities'), link('/gmb-profile/sync', 'Sync History'), link('/gmb-profile/reports', 'Reports')] },
      { title: 'Settings', items: [link('/gmb-profile/settings', 'Settings & Integrations')] }
    ]
  },
  {
    id: 'Blogs', label: 'Blogs', title: 'Blogs', icon: FileText, groups: [
      { items: [link('/plan/blogs', 'Growth Plan')] },
      { items: [link('/ai-content-generation/trends', 'Topic Finder'), link('/ai-content-generation/blog', 'AI Article Generator'), link('/seo-brief', 'SEO Brief Generator')] },
      { items: [link('/ai-content-generation/articles', 'Written, Not Posted'), link('/ai-content-generation/posted', 'Posted Blogs'), link('/ai-content-generation/promote', 'Promote & Track Links'), link('/ai-content-generation/calendar', 'Content Calendar'), link('/ai-content-generation/publishing', 'Publishing Setup')] }
    ]
  },
  {
    id: 'ai', label: 'AI', title: 'AI Visibility', icon: Sparkles, groups: [
      { title: '1 · AI readiness', items: [page('/website-audit', { label: 'Site Audit' }), link('/page-xray', 'Page X-Ray'), link('/geo-optimization/files', 'llms.txt')] },
      { title: '2 · AI research', items: [link('/geo-optimization', 'Visibility Overview'), link('/ai-questions', 'Prompt Research'), soon('ai-competitors')] },
      { title: '3 · Create for AI', items: [link('/seo-brief', 'SEO Brief Generator'), go('/ai-content-generation/blog', 'Content Creation (Blogs)', 'Blogs')] },
      { title: '4 · Monitor in AI', items: [link('/geo-optimization/prompts', 'Prompt Tracking'), link('/geo-optimization/sources', 'Cited Sources'), soon('ai-brand'), soon('ai-perception'), soon('ai-narrative')] },
      { title: 'Automation', items: [page('/automation'), page('/automation-pipeline')] }
    ]
  },
  {
    id: 'sxo', label: 'SXO', title: 'Search Experience (SXO)', icon: MousePointerClick, groups: [
      { items: [link('/plan/sxo', 'Growth Plan')] },
      { items: [link('/sxo', 'SXO Dashboard'), link('/areas/sxo', 'SXO overview')] },
      { title: 'Measure the experience', items: [link('/sxo/search', 'Search Experience'), link('/sxo/behavior', 'User Behaviour'), link('/sxo/content', 'Content Engagement'), link('/sxo/conversions', 'Conversion Tracking'), link('/sxo/ux', 'Page Experience (UX)'), link('/sxo/vitals', 'Core Web Vitals')] },
      { title: 'Improve', items: [link('/sxo/audit', 'SXO Audit'), link('/sxo/recommendations', 'Recommendations'), page('/website-audit', { label: 'Site Audit' }), link('/page-xray', 'Page X-Ray'), link('/serp-xray', 'SERP X-Ray'), link('/keyword-management/mapping', 'Keyword Mapping'), link('/seo-brief', 'SEO Brief Generator'), link('/on-page-seo', 'On-page SEO'), link('/leads', 'Leads & Conversions')] }
    ]
  },
  {
    id: 'aeo', label: 'AEO', title: 'Answer Engine (AEO)', icon: Lightbulb, groups: [
      { items: [link('/plan/aeo', 'Growth Plan')] },
      { items: [link('/areas/aeo', 'AEO overview')] },
      { title: '1 · Answer readiness', items: [link('/page-xray', 'Page X-Ray'), link('/gmb-profile/aeo', 'AEO score')] },
      { title: '2 · Question research', items: [link('/ai-questions', 'Prompt Research'), link('/serp-xray', 'SERP X-Ray')] },
      { title: '3 · Write the answers', items: [link('/seo-brief', 'SEO Brief Generator'), go('/ai-content-generation/blog', 'Content Creation (Blogs)', 'Blogs')] },
      { title: '4 · Monitor', items: [link('/geo-optimization/prompts', 'Prompt Tracking'), link('/search-insights', 'Search & Visitor Insights')] }
    ]
  },
  {
    id: 'geo', label: 'GEO', title: 'Generative Engine (GEO)', icon: Globe, groups: [
      { items: [link('/plan/geo', 'Growth Plan')] },
      { items: [link('/areas/geo', 'GEO overview')] },
      { title: 'Dashboard', items: [link('/geo-optimization', 'GEO Dashboard'), link('/geo-optimization/visibility', 'AI Visibility'), link('/geo-optimization/prompts', 'Prompt Tracking')] },
      { title: 'Mentions & competitors', items: [link('/geo-optimization/mentions', 'Brand Mentions'), link('/geo-optimization/sources', 'AI Citations'), link('/geo-optimization/competitors', 'Competitor Analysis')] },
      { title: 'Improve', items: [link('/geo-optimization/content', 'AI Content Analysis'), link('/geo-optimization/entity', 'Entity Analysis'), link('/geo-optimization/audit', 'GEO Audit'), link('/geo-optimization/recommendations', 'Recommendations'), link('/geo-optimization/files', 'llms.txt'), link('/ai-questions', 'Prompt Research')] }
    ]
  },
  {
    id: 'chatgpt', label: 'ChatGPT', title: 'ChatGPT', icon: MessageSquare, groups: [
      { items: [link('/plan/chatgpt', 'Growth Plan')] },
      { items: [link('/chatgpt-business/claim', 'Claim & Verification'), link('/chatgpt-business/profile', 'Profile & Policies'), link('/chatgpt-business/feed', 'Product / Service Feed'), link('/chatgpt-business/agent', 'Business Agent & Insights')] }
    ]
  },
  {
    id: 'traffic', label: 'Traffic & Market', title: 'Traffic & Market', icon: BarChart3, groups: [
      { items: [link('/plan/traffic', 'Growth Plan')] },
      { items: [page('/traffic', { label: 'Traffic Analytics' }), page('/domain-overview', { label: 'My Search Performance', also: ['/organic-rankings', '/top-pages'] }), page('/competitor-watch', { label: 'Competitor Watch' })] },
      { title: 'Traffic Distribution', items: ['tm-ai-traffic', 'tm-referral', 'tm-organic-search', 'tm-paid-search', 'tm-organic-social', 'tm-paid-social', 'tm-email', 'tm-display', 'tm-sources'].map(soon) },
      { title: 'Pages and Categories', items: [link('/organic-rankings/subdomains', 'Subfolders & Subdomains'), soon('tm-page-groups')] },
      { title: 'Regional Trends', items: ['tm-usa', 'tm-business-regions', 'tm-geo-regions'].map(soon) },
      { title: 'Audience Profile', items: ['tm-demographics', 'tm-overlap', 'tm-socio', 'tm-behavior'].map(soon) },
      { title: 'Advanced', items: [soon('tm-daily'), link('/compare-domains', 'Industry & Bulk Analysis'), soon('tm-api'), soon('tm-trending')] }
    ]
  },


  {
    id: 'ad', label: 'Ad', title: 'Advertising', icon: Megaphone, groups: [
      { items: [link('/plan/ads', 'Growth Plan')] },
      { items: [soon('ads-start')] },
      { items: [link('/ads-assistant', 'Ads Launch Assistant'), soon('ads-agent'), soon('ads-research'), soon('ads-pla'), soon('ads-adclarity')] }
    ]
  },
  {
    id: 'aipr', label: 'AI PR', title: 'AI PR', icon: Newspaper, groups: [
      { items: [link('/plan/aipr', 'Growth Plan')] },
      { items: [soon('pr-dashboard'), link('/geo-optimization/sources', 'AI-Cited Media')] },
      { title: 'Media Database', items: [soon('pr-contacts'), soon('pr-lists')] },
      { title: 'Emails', items: [soon('pr-emails'), soon('pr-senders')] },
      { title: 'Media Monitoring', items: [soon('pr-monitoring'), soon('pr-alerts')] }
    ]
  },
  {
    id: 'social', label: 'Social', title: 'Social', icon: MessageCircle, groups: [
      { items: [link('/plan/social', 'Growth Plan')] },
      { items: [soon('social-dashboard')] },
      { title: 'Core', items: [link('/social-poster', 'Social Poster'), soon('social-tracker'), soon('social-insights'), soon('social-analytics')] },
      { title: 'Advanced', items: [soon('social-influencers'), soon('social-monitoring')] }
    ]
  },
  {
    id: 'reports', label: 'Reports', title: 'Reports', icon: FileBarChart, groups: [
      { items: [link('/reports', 'My Reports'), link('/gmb-profile/reports', 'GBP Reports'), link('/reports/progress', 'Weekly & Monthly Progress'), link('/reports/tasks', 'All Tasks'), link('/reports/leads', 'Leads Report'), page('/leads', { label: 'Leads & Conversions' })] },
      { title: 'Top Templates', items: [link('/traffic', 'Google Analytics 4'), link('/domain-overview', 'Google Search Console'), link('/reports', 'Monthly SEO')] },
      { items: [soon('report-create'), soon('report-templates'), soon('report-themes')] }
    ]
  },
  { id: 'apps', label: 'Apps', title: 'App Center', icon: LayoutGrid, groups: [{ items: [soon('apps-store'), soon('apps-mine'), page('/google-integrations')] }] },
  { id: 'settings', label: 'Settings', title: 'Settings', icon: Settings, groups: [{ items: [page('/google-integrations'), link('/data-sources', 'Data Source Map'), link('/gmb-profile/settings', 'GBP Settings & Integrations'), page('/users')] }] }
];
