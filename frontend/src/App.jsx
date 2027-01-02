import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Sk, SkPage, resetBusinessesStore, useBusinesses } from './platform/SeoUi';
import { api, clearApiCache } from './platform/seoApi';
import ProjectCodeHost from './platform/ProjectCodeModal';
import { resetProjectCode } from './platform/projectCode';

// Everything remembered about the previous account or project: cached answers, the project list, the selected project, and per-site
// traffic notes. Run on sign-out, when the session ends, and when a different account signs in.
const wipeClientState = () => {
  clearApiCache();
  resetProjectCode();
  resetBusinessesStore();
  try {
    ['traffic.last', 'traffic.snapshot', 'traffic.done'].forEach(k => localStorage.removeItem(k));
    Object.keys(localStorage).filter(k => /^(growzen\.dest\.|growzen\.ignored)/.test(k)).forEach(k => localStorage.removeItem(k));
    Object.keys(sessionStorage).forEach(k => sessionStorage.removeItem(k));
  } catch (e) { /* storage blocked */ }
};
import Layout from './components/Layout';
import PasswordGate from './components/PasswordGate';
const LandingPage = lazy(() => import('./public/LandingPage'));
const LegalPage = lazy(() => import('./public/LegalPage'));
const FreeAuditPage = lazy(() => import('./public/FreeAudit'));
const ClientReportPage = lazy(() => import('./platform/ClientReportPage'));
const DevAuditPage = lazy(() => import('./platform/DevAuditPage'));
const GmbDevAuditPage = lazy(() => import('./platform/GmbDevAuditPage'));
const PublicReviewPage = lazy(() => import('./platform/ReviewLink').then(m => ({ default: m.PublicReviewPage })));
const PublicPhotosPage = lazy(() => import('./platform/PublicPhotos'));
import LoginPage from './pages/LoginPage';
const OperatorReviewPage = lazy(() => import('./platform/OperatorReviewPage'));
const SeoAutopilotPage = lazy(() => import('./platform/SeoAutopilotPage'));
const ProjectSettingsPage = lazy(() => import('./platform/ProjectSettingsPage'));
const DataSourcesPage = lazy(() => import('./platform/DataSourcesPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const GetStartedPage = lazy(() => import('./pages/GetStartedPage'));


/** A self-signed-up account with no business yet is taken to the set-up steps. */
function FirstRun() {
  const { list } = useBusinesses();
  const { pathname } = useLocation();
  return list && list.length === 0 && pathname !== '/connect-result' ? <Navigate to="/get-started" replace /> : null;
}
const SeoOverviewPage = lazy(() => import('./platform/SeoOverviewPage'));
const AutomationPipelinePage = lazy(() => import('./platform/AutomationPipelinePage'));
const GbpManagerPage = lazy(() => import('./platform/GbpManagerPage'));
const ReviewManagerPage = lazy(() => import('./platform/ReviewManagerPage'));
const LocalRankTrackerPage = lazy(() => import('./platform/LocalRankTrackerPage'));
const KeywordResearchPage = lazy(() => import('./platform/KeywordResearchPage'));
const CompetitorFinderPage = lazy(() => import('./platform/CompetitorFinderPage'));
const ContentStudioPage = lazy(() => import('./platform/ContentStudioPage'));
const SiteAuditPage = lazy(() => import('./platform/SiteAuditPage'));
const PageSeoPage = lazy(() => import('./platform/PageSeoPage'));
const GrowthPlanPage = lazy(() => import('./platform/GrowthPlanPage'));
function XRayRedirect() {
  const { search, hash } = useLocation();
  const p = new URLSearchParams(search);
  p.set('tab', 'xray');
  return <Navigate to={`/website-audit?${p.toString()}${hash}`} replace />;
}
/** The old Backlink Intelligence page is now the backlink pages: each of its old views has a new address. */
const BI_VIEWS = { gap: 'opportunities', targets: 'sites', bot: 'sites', collect: 'sites', explorer: 'links', report: 'links', overview: 'links', seed: 'links' };
function BacklinkIntelRedirect() {
  const { tab } = useParams();
  return <Navigate to={`/backlinks/${BI_VIEWS[tab] || 'links'}`} replace />;
}

const BacklinkCheckerPage = lazy(() => import('./platform/BacklinkCheckerPage'));
const PageIndexingPage = lazy(() => import('./platform/PageIndexingPage'));
const SearchInsightsPage = lazy(() => import('./platform/SearchInsightsPage'));
const GrowthFixPage = lazy(() => import('./platform/GrowthFixPage'));
const BacklinksCitationsPage = lazy(() => import('./platform/BacklinksCitationsPage'));
const AreasPage = lazy(() => import('./platform/AreasPage'));
/** The Fix plan is part of the Growth Plan now: old links and bookmarks open its Fix plan tab. */
function FixPlanRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/growth${search}#fixes`} replace />;
}
function FixPlanArea() {
  const { area } = useParams();
  return <Navigate to={`/growth?area=${area}#fixes`} replace />;
}
/** The old /projects address (with or without ?tab=): the projects list is at /seo-projects. */
const ProjectsRedirect = () => <Navigate to="/seo-projects" replace />;
const SectorPlanPage = lazy(() => import('./platform/SectorPlanPage'));
const BacklinkHubPage = lazy(() => import('./platform/BacklinkHubPage'));
const BacklinkAuditPage = lazy(() => import('./platform/BacklinkAuditPage'));
const CompetitorWatchPage = lazy(() => import('./platform/CompetitorWatchPage'));
const SxoDashboardPage = lazy(() => import('./platform/SxoDashboardPage'));
const GeoTrackerPage = lazy(() => import('./platform/GeoTrackerPage'));
const ChatGPTBusinessPage = lazy(() => import('./platform/ChatGPTBusinessPage'));
const ReportsLeadsPage = lazy(() => import('./platform/ReportsLeadsPage'));
const AiAgentPage = lazy(() => import('./platform/AiAgentPage'));
const GmbQuickAuditPage = lazy(() => import('./platform/GmbQuickAuditPage'));
const BusinessOnboardingPage = lazy(() => import('./platform/BusinessOnboardingPage'));
const ProjectsPage = lazy(() => import('./platform/ProjectsPage'));
const QuickAuditPage = lazy(() => import('./platform/QuickAuditPage'));
const ProjectDashboardPage = lazy(() => import('./platform/ProjectDashboardPage'));
const ConnectionsPage = lazy(() => import('./platform/ConnectionsPage'));
const ConnectResultPage = lazy(() => import('./platform/ConnectResultPage'));
const TrafficPage = lazy(() => import('./platform/TrafficPage'));
const SeoBriefPage = lazy(() => import('./platform/ToolPages').then(m => ({ default: m.SeoBriefPage })));
const SocialPosterPage = lazy(() => import('./platform/ToolPages').then(m => ({ default: m.SocialPosterPage })));
const AdsAssistantPage = lazy(() => import('./platform/ToolPages').then(m => ({ default: m.AdsAssistantPage })));
const AiCompetitorsPage = lazy(() => import('./platform/AiCompetitorsPage'));
const AI_VIEWS = {};
const aiView = (view, title, subtitle) => { const V = AI_VIEWS[view] || (AI_VIEWS[view] = lazy(() => import('./platform/GeoTrackerPage').then(m => ({ default: () => <m.AiView view={view} title={title} subtitle={subtitle} /> })))); return <V />; };
const AiReadinessPage = lazy(() => import('./platform/AiReadinessPage'));
const AiQuestionsPage = lazy(() => import('./platform/ToolPages').then(m => ({ default: m.AiQuestionsPage })));
const FeaturePage = lazy(() => import('./platform/ToolPages').then(m => ({ default: m.FeaturePage })));
const OrganicRankingsPage = lazy(() => import('./platform/OrganicResearch').then(m => ({ default: m.OrganicRankingsPage })));
const TopPagesPage = lazy(() => import('./platform/TopPagesReport').then(m => ({ default: m.TopPagesPage })));
const toolkit = (name) => lazy(() => import('./platform/SeoToolkit').then(m => ({ default: m[name] })));
const DomainOverviewPage = toolkit('DomainOverviewPage');
const KeywordOverviewPage = toolkit('KeywordOverviewPage');
const PrepareKeywordsPage = lazy(() => import('./platform/PrepareKeywords').then(m => ({ default: m.PrepareKeywordsPage })));
const KeywordUsePage = lazy(() => import('./platform/KeywordUsePage').then(m => ({ default: m.KeywordUsePage })));
/** A moved page: the address it had, with its ?q= and other choices kept. */
const KeepSearch = ({ to }) => { const { search } = useLocation(); const [path, own = ''] = to.split('?'); const p = new URLSearchParams(own); new URLSearchParams(search).forEach((v, k) => p.set(k, v)); return <Navigate to={`${path}?${p}`} replace />; };
const KeywordStrategyBuilderPage = lazy(() => import('./platform/KeywordStrategyBuilder').then(m => ({ default: m.KeywordStrategyBuilderPage })));
const SavedKeywordsPage = lazy(() => import('./platform/SavedKeywords').then(m => ({ default: m.SavedKeywordsPage })));
const KeywordHubPage = lazy(() => import('./platform/KeywordHub').then(m => ({ default: m.KeywordHubPage })));
const KeywordMagicToolPage = lazy(() => import('./platform/KeywordMagicTool').then(m => ({ default: m.KeywordMagicToolPage })));
const PageRankingsPage = lazy(() => import('./platform/PageRankings').then(m => ({ default: m.PageRankingsPage })));

/** Page-shaped placeholder: top bar, title and subtitle, then tiles, a chart card and a table card, inside the usual page margins. */
function PageLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading">
      <div className="h-[88px] px-6 flex items-center justify-end gap-3"><Sk w="w-9" h="h-9" className="!rounded-full" /><Sk w="w-48" h="h-9" /></div>
      <div className="max-w-[1520px] mx-auto px-6 pb-6 space-y-5">
        <div className="space-y-2"><Sk w="w-56" h="h-6" /><Sk w="w-96 max-w-full" h="h-3" /></div>
        <SkPage header={false} />
      </div>
    </div>
  );
}

export default function App() {
  // undefined = checking the session, null = signed out
  // A returning user's last known profile (name and role only, no secrets) renders the app at once while /me confirms the session.
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('seo:user') || 'null') || undefined; } catch (e) { return undefined; } });
  const [showChangePassword, setShowChangePassword] = useState(false);
  const { pathname } = useLocation();

  const loadMe = useCallback(() => api('/me').then(u => { try { const prev = JSON.parse(localStorage.getItem('seo:user') || 'null'); if (prev && String(prev.id) !== String(u.id)) wipeClientState(); } catch (e) { /* ignore */ } setUser(u); try { localStorage.setItem('seo:user', JSON.stringify({ id: u.id, name: u.name, email: u.email, role: u.role, is_admin: u.is_admin, must_change_password: u.must_change_password })); } catch (e) { /* private mode */ } }).catch(() => { try { localStorage.removeItem('seo:user'); } catch (e) { /* ignore */ } setUser(null); }), []);
  useEffect(() => { loadMe(); }, [loadMe]);
  useEffect(() => {
    const out = () => { try { localStorage.removeItem('seo:user'); } catch (e) { /* ignore */ } wipeClientState(); setUser(null); };
    const openPwd = () => setShowChangePassword(true);
    window.addEventListener('seo:unauthorized', out);
    window.addEventListener('seo:change-password', openPwd);
    return () => {
      window.removeEventListener('seo:unauthorized', out);
      window.removeEventListener('seo:change-password', openPwd);
    };
  }, []);

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    try { localStorage.removeItem('seo:user'); } catch (e) { /* ignore */ }
    wipeClientState();
    setUser(null);
  };

  // Public pages: the home page and policies open without signing in (Google's OAuth review needs them).
  // A trailing slash (/privacy/) must not turn a public page into the login screen.
  const publicPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (publicPath === '/') return <Suspense fallback={<PageLoading />}><LandingPage user={user} /></Suspense>;
  if (publicPath === '/get-started') return user === undefined ? <PageLoading /> : user && !user.self_signup && String(user.role || '').toLowerCase() !== 'free' ? <Navigate to="/gmb-profile/onboarding" replace /> : <Suspense fallback={<PageLoading />}><GetStartedPage user={user} onSignedIn={loadMe} onLogout={logout} /></Suspense>; // sign-up and first set-up
  if (publicPath === '/reset-password') return <LoginPage onSignedIn={async () => { await loadMe(); window.location.assign('/dashboard'); }} />; // the link in the password email
  if (publicPath === '/privacy') return <Suspense fallback={<PageLoading />}><LegalPage kind="privacy" /></Suspense>;
  if (/^\/report\/[^/]+$/.test(publicPath)) return <Suspense fallback={<PageLoading />}><ClientReportPage token={decodeURIComponent(publicPath.slice(8))} /></Suspense>; // a client's live report: no sign-in
  if (/^\/dev-audit\/[^/]+$/.test(publicPath)) return <Suspense fallback={<PageLoading />}><DevAuditPage token={decodeURIComponent(publicPath.slice(11))} /></Suspense>; // the developer's audit page: no sign-in
  if (/^\/gmb-dev-audit\/[^/]+$/.test(publicPath)) return <Suspense fallback={<PageLoading />}><GmbDevAuditPage token={decodeURIComponent(publicPath.slice(15))} /></Suspense>; // the profile developer's fix list: no sign-in
  if (/^\/r\/[^/]+$/.test(publicPath)) return <Suspense fallback={<PageLoading />}><PublicReviewPage token={decodeURIComponent(publicPath.slice(3))} /></Suspense>; // a customer's review page: no sign-in
  if (/^\/add-photos\/[^/]+$/.test(publicPath)) return <Suspense fallback={<PageLoading />}><PublicPhotosPage token={decodeURIComponent(publicPath.slice(12))} /></Suspense>; // missing photos from a phone: no sign-in
  if (publicPath === '/terms') return <Suspense fallback={<PageLoading />}><LegalPage kind="terms" /></Suspense>;
  if (/^\/free-audit\/(seo|gmb)$/.test(publicPath)) return <Suspense fallback={<PageLoading />}><FreeAuditPage tool={publicPath.slice(12)} user={user || null} /></Suspense>; // the free audits: no sign-in to run them

  if (user === undefined) {
    // Keep the sidebar on screen while the session is checked; the page area is a neutral skeleton laid out like a real page.
    return (
      <Routes>
        <Route element={<Layout user={null} checking onLogout={() => {}} onChangePassword={() => {}} />}>
          <Route path="*" element={<PageLoading />} />
        </Route>
      </Routes>
    );
  }
  if (!user) return <LoginPage onSignedIn={loadMe} />;
  // An account made by "Continue with Google" on the free audit pages can use those pages only: the server refuses everything else, so the app is never shown to it.
  if (String(user.role || '').toLowerCase() === 'free') return <Suspense fallback={<PageLoading />}><FreeAuditPage tool="seo" user={user} onLogout={logout} /></Suspense>;

  return (
    <>
    <ProjectCodeHost />
    {user.self_signup && <FirstRun />}
    {showChangePassword && (
      <PasswordGate
        user={user}
        onClose={() => setShowChangePassword(false)}
        onChanged={() => { loadMe(); setShowChangePassword(false); }}
      />
    )}
    <Routes>
      <Route element={<Layout user={user} onLogout={logout} onChangePassword={() => setShowChangePassword(true)} />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<SeoOverviewPage />} />
        <Route path="onboarding" element={<BusinessOnboardingPage />} />
        <Route path="projects" element={<ProjectsRedirect />} />
        <Route path="seo-projects" element={<ProjectsPage />} />
        <Route path="quick-audit" element={<QuickAuditPage />} />
        <Route path="projects/:projectId" element={<ProjectDashboardPage />} />
        <Route path="projects/:projectId/:section" element={<ProjectDashboardPage />} />
        <Route path="project-dashboard" element={<Navigate to="/projects" replace />} />
        <Route path="work-plan" element={<Navigate to="/dashboard" replace />} />
        <Route path="seo-automation" element={<AutomationPipelinePage />} />
        <Route path="automation-pipeline" element={<Navigate to="/seo-automation" replace />} />
        <Route path="gmb-profile" element={<GbpManagerPage />} />
        <Route path="gmb-profile/reviews" element={<Navigate to="/reviews?tab=google" replace />} />
        <Route path="gmb-profile/onboarding" element={<GetStartedPage embedded user={user} />} />
        <Route path="gmb-profile/onboarding/accounts" element={<Navigate to="/gmb-profile/onboarding" replace />} />
        <Route path="gmb-profile/:tab" element={<GbpManagerPage />} />
        <Route path="google-posts" element={<GbpManagerPage initialTab="posts" />} />
        <Route path="media-management" element={<GbpManagerPage initialTab="photos" />} />
        <Route path="reviews" element={<ReviewManagerPage />} />
        <Route path="rank-tracking" element={<LocalRankTrackerPage />} />
        <Route path="rank-tracking/:tab" element={<LocalRankTrackerPage />} />
        <Route path="keyword-management" element={<KeywordResearchPage />} />
        <Route path="keyword-management/use/:purpose" element={<KeywordUsePage />} />
        <Route path="keyword-management/:tab" element={<KeywordResearchPage />} />
        <Route path="off-page-seo" element={<BacklinksCitationsPage />} />
        <Route path="off-page-seo/:tab" element={<BacklinksCitationsPage />} />
        <Route path="backlink-checker" element={<BacklinkCheckerPage />} />
        <Route path="competitor-finder" element={<CompetitorFinderPage />} />
        <Route path="competitor-watch" element={<CompetitorWatchPage />} />
        <Route path="traffic" element={<TrafficPage />} />
        <Route path="seo-brief" element={<SeoBriefPage />} />
        <Route path="social-poster" element={<SocialPosterPage />} />
        <Route path="ads-assistant" element={<AdsAssistantPage />} />
        <Route path="ai-readiness" element={<AiReadinessPage />} />
        <Route path="ai-questions" element={<AiQuestionsPage />} />
        <Route path="ai/visibility" element={aiView('visibility', 'Visibility Overview', 'How often AI platforms name your brand, by platform and over time')} />
        <Route path="ai/prompts" element={aiView('prompts', 'Prompt Tracking', 'The prompts you track and which AI platforms name you for each')} />
        <Route path="ai/sources" element={aiView('sources', 'Cited Sources', 'The pages and sites AI platforms link to in their answers')} />
        <Route path="ai/brand" element={aiView('mentions', 'Brand Performance', 'Where and how AI platforms mention your brand')} />
        <Route path="ai/perception" element={aiView('entity', 'Perception', 'The people, services and places AI platforms use to recognise your business')} />
        <Route path="feature/ai-competitors" element={<AiCompetitorsPage />} />
        <Route path="feature/:slug" element={<FeaturePage />} />
        <Route path="domain-overview" element={<DomainOverviewPage />} />
        <Route path="keyword-management/magic" element={<KeywordHubPage />} />
        <Route path="keyword-management/tracked" element={<SavedKeywordsPage />} />
        <Route path="keyword-management/strategy" element={<KeywordStrategyBuilderPage />} />
        <Route path="keyword-management/prepare" element={<PrepareKeywordsPage />} />
        <Route path="competitor-keywords" element={<Navigate to="/competitor-finder?tab=keywords" replace />} />
        <Route path="keyword-overview/ideas" element={<KeepSearch to="/keyword-management/magic?tab=ideas" />} />
        <Route path="organic-rankings" element={<OrganicRankingsPage />} />
        <Route path="organic-rankings/page" element={<PageRankingsPage />} />
        <Route path="organic-rankings/:tab" element={<OrganicRankingsPage />} />
        <Route path="top-pages" element={<TopPagesPage />} />
        <Route path="keyword-gap" element={<Navigate to="/competitor-finder?tab=gap" replace />} />
        <Route path="compare-domains" element={<Navigate to="/competitor-finder?tab=compare" replace />} />
        <Route path="keyword-overview" element={<KeepSearch to="/keyword-management/magic" />} />
        
        <Route path="ai-content-generation" element={<ContentStudioPage />} />
        <Route path="ai-content-generation/:tab" element={<ContentStudioPage />} />
        <Route path="content-calendar" element={<Navigate to="/ai-content-generation/calendar" replace />} />
        <Route path="website-audit" element={<SiteAuditPage />} />
        <Route path="page-seo" element={<PageSeoPage />} />
        <Route path="page-xray" element={<XRayRedirect />} />
        <Route path="serp-xray" element={<Navigate to="/keyword-overview" replace />} />
        <Route path="growth" element={<GrowthPlanPage />} />
        <Route path="plan/:sector" element={<SectorPlanPage />} />
        <Route path="autopilot" element={<Navigate to="/google-posts" replace />} />
        <Route path="growth/fix/:id" element={<GrowthFixPage />} />
        <Route path="on-page-seo" element={<Navigate to="/website-audit?tab=site" replace />} />
        <Route path="page-indexing" element={<PageIndexingPage />} />
        <Route path="areas" element={<AreasPage />} />
        <Route path="areas/:area" element={<AreasPage />} />
        <Route path="organic-traffic" element={<Navigate to="/search-insights?tab=pages" replace />} />
        <Route path="search-insights" element={<SearchInsightsPage />} />
        <Route path="projects/:id/journey" element={<Navigate to="/projects" replace />} />
        <Route path="fix-plan" element={<FixPlanRedirect />} />
        <Route path="fix-plan/:area" element={<FixPlanArea />} />
        <Route path="backlinks" element={<Navigate to="/backlinks/overview" replace />} />
        <Route path="backlinks/audit" element={<KeepSearch to="/backlink-audit" />} />
        <Route path="backlink-audit" element={<BacklinkAuditPage />} />
        <Route path="backlinks/:view" element={<BacklinkHubPage />} />
        <Route path="backlink-intelligence" element={<BacklinkIntelRedirect />} />
        <Route path="backlink-intelligence/:tab" element={<BacklinkIntelRedirect />} />
        <Route path="sxo" element={<SxoDashboardPage />} />
        <Route path="sxo/:tab" element={<SxoDashboardPage />} />
        <Route path="geo-optimization" element={<GeoTrackerPage />} />
        <Route path="geo-optimization/:tab" element={<GeoTrackerPage />} />
        <Route path="chatgpt-business" element={<ChatGPTBusinessPage />} />
        <Route path="chatgpt-business/:tab" element={<ChatGPTBusinessPage />} />
        <Route path="leads" element={<ReportsLeadsPage initialTab="leads" />} />
        <Route path="reports" element={<ReportsLeadsPage />} />
        <Route path="reports/:tab" element={<ReportsLeadsPage />} />
        <Route path="gmb-automation" element={<AiAgentPage />} />
        <Route path="gmb-quick-audit" element={<GmbQuickAuditPage />} />
        <Route path="automation" element={<Navigate to="/gmb-automation" replace />} />
        <Route path="website-builder" element={<Navigate to="/ai-content-generation/publishing" replace />} />
        <Route path="google-integrations" element={<ConnectionsPage />} />
        <Route path="weekly-review" element={<OperatorReviewPage />} />
        <Route path="seo-autopilot" element={<SeoAutopilotPage />} />
        <Route path="project-settings" element={<ProjectSettingsPage />} />
        <Route path="project-setup" element={<Navigate to="/project-settings" replace />} />
        <Route path="data-sources" element={<DataSourcesPage />} />
        <Route path="blog-publishing-settings" element={<Navigate to="/project-settings" replace />} />
        <Route path="connect-result" element={<ConnectResultPage />} />
        {user.is_admin && <Route path="users" element={<UsersPage me={user} />} />}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
    </>
  );
}
