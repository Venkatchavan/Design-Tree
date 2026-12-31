import ErrorBoundary from './components/ErrorBoundary.jsx'
import PeerDashboardPage from './pages/PeerDashboardPage.jsx';
import DtPeerReviewPage from './pages/DtPeerReviewPage.jsx';
import { lazy, Suspense, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { bootstrapApi, meApi } from './lib/api.js'
import { ACTING_SPOC, SPOC_PREFIX } from './lib/actAs.js'
import AppShell from './layout/AppShell.jsx'
import LoginSkeleton from './components/LoginSkeleton.jsx'
import ComingSoon from './pages/ComingSoon.jsx'
import LoginPage from './pages/LoginPage.jsx'
import PublicCertificatePage from './pages/PublicCertificatePage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import ProjectDetailPage from './pages/ProjectDetailPage.jsx'
import NewProjectPage from './pages/NewProjectPage.jsx'
import TeamsPage from './pages/TeamsPage.jsx'
import TeamDetailPage from './pages/TeamDetailPage.jsx'
import HRPage from './pages/HRPage.jsx'
import MyTeamPage from './pages/MyTeamPage.jsx'
import QSLogPage from './pages/QSLogPage.jsx'
import MyWorkPage from './pages/MyWorkPage.jsx'
import WorkProgressPage from './pages/WorkProgressPage.jsx'
import UpdateWorkProgressPage from './pages/UpdateWorkProgressPage.jsx'
import AdminWorkUpdatePage from './pages/AdminWorkUpdatePage.jsx'
import MyCoordinationPage from './pages/MyCoordinationPage.jsx'
import MyMeetingsPage from './pages/MyMeetingsPage.jsx'
import WorkTrackingPage from './pages/WorkTrackingPage.jsx'
import TransmittalLogPage from './pages/TransmittalLogPage.jsx'
import AdminTransmittalPage from './pages/AdminTransmittalPage.jsx'
import BillingPage from './pages/BillingPage.jsx'
import CertificatesPage from './pages/CertificatesPage.jsx'
import FinanceHubPage from './pages/FinanceHubPage.jsx'
import BillingStatusPage from './pages/BillingStatusPage.jsx'
import DesignMgmtPage from './pages/DesignMgmtPage.jsx'
import MarketingPage from './pages/MarketingPage.jsx'
import ManagementPage from './pages/ManagementPage.jsx'
import FunctionHeadPage from './pages/FunctionHeadPage.jsx'
import DeptDashboardPage from './pages/DeptDashboardPage.jsx'
import ClientPortalPage from './pages/ClientPortalPage.jsx'
import LeaveTravelPage from './pages/LeaveTravelPage.jsx'
import EmployeeSupportPage from './pages/EmployeeSupportPage.jsx'
import BranchesPage from './pages/BranchesPage.jsx'
import OfflineGate from './components/OfflineGate.jsx'
import TravelBookingPage from './pages/TravelBookingPage.jsx'
const StageTimelinePage = lazy(() => import('./pages/StageTimelinePage.jsx'))
const TravelBookingActionPage = lazy(() => import('./pages/TravelBookingActionPage.jsx'))
import AnnouncementsPage from './pages/AnnouncementsPage.jsx'
import EscalationsPage from './pages/EscalationsPage.jsx'
import QsAllocationPage from './pages/QsAllocationPage.jsx'
import QaqcTlPage from './pages/QaqcTlPage.jsx'
import QsHeadDashboardPage from './pages/QsHeadDashboardPage.jsx'
import MyQsWorksPage from './pages/MyQsWorksPage.jsx'
import ProjectAreaPage from './pages/ProjectAreaPage.jsx'
import BimTlPage from './pages/BimTlPage.jsx'
import BimEngineerPage from './pages/BimEngineerPage.jsx'
const PeerReviewCommentsPage = lazy(() => import('./pages/PeerReviewCommentsPage.jsx'))
const FinanceDashboardPage = lazy(() => import('./pages/FinanceDashboardPage.jsx'))
const PurchaseOrdersPage = lazy(() => import('./pages/PurchaseOrdersPage.jsx'))
const TravelBillsPage = lazy(() => import('./pages/TravelBillsPage.jsx'))
const ProjectWiseReportPage = lazy(() => import('./pages/ProjectWiseReportPage.jsx'))
const ProjectCostPage = lazy(() => import('./pages/ProjectCostPage.jsx'))
const QsRevisionsPage = lazy(() => import('./pages/QsRevisionsPage.jsx'))
const TlMappingPage = lazy(() => import('./pages/TlMappingPage.jsx'))
// 29 Dec 2026: Green Building, Technical Director pages
const GbsDashboardPage = lazy(() => import('./pages/GbsDashboardPage.jsx'))
const GbsAllocationPage = lazy(() => import('./pages/GbsAllocationPage.jsx'))
const GbsAttentionPage = lazy(() => import('./pages/GbsAttentionPage.jsx'))
const GbsWorkloadPage = lazy(() => import('./pages/GbsWorkloadPage.jsx'))
const GbsProjectsPage = lazy(() => import('./pages/GbsProjectsPage.jsx'))
const GbsMyDashboardPage = lazy(() => import('./pages/GbsMyDashboardPage.jsx'))
const GbsMyWorkPage = lazy(() => import('./pages/GbsMyWorkPage.jsx'))
const GbsMyPendingPage = lazy(() => import('./pages/GbsMyPendingPage.jsx'))
const GbsMyUpcomingPage = lazy(() => import('./pages/GbsMyUpcomingPage.jsx'))
const GbsMyProjectsPage = lazy(() => import('./pages/GbsMyProjectsPage.jsx'))
const GbsMyCompletedPage = lazy(() => import('./pages/GbsMyCompletedPage.jsx'))

const VIEW_COMPONENTS = {
  'peer-dashboard': PeerDashboardPage,
  'dt-peer-review': DtPeerReviewPage,
  announcements: AnnouncementsPage,
  'announcement-detail': AnnouncementsPage,
  dashboard: DashboardPage,
  'stage-timeline': StageTimelinePage,
  'project-detail': ProjectDetailPage,
  'new-project': NewProjectPage,
  teams: TeamsPage,
  'team-detail': TeamDetailPage,
  hr: HRPage,
  'my-team': MyTeamPage,
  'my-work': MyWorkPage,
  'work-progress': WorkProgressPage,
  'update-work-progress': UpdateWorkProgressPage,
  'admin-work-update': AdminWorkUpdatePage,
  'my-coordination': MyCoordinationPage,
  escalations: EscalationsPage,
  'qs-allocation': QsAllocationPage,
  'qaqc-tl': QaqcTlPage,
  'qs-head-dashboard': QsHeadDashboardPage,
  'my-qs-works': MyQsWorksPage,
  'qs-revisions': QsRevisionsPage,
  'area-sft': ProjectAreaPage,
  'bim-tl': BimTlPage,
  'bim-engineer': BimEngineerPage,
  'peer-review-comments': PeerReviewCommentsPage,
  'tl-mapping': TlMappingPage,
  'my-meetings': MyMeetingsPage,
  meetings: MyMeetingsPage,
  'qs-log': QSLogPage,
  'work-tracking': WorkTrackingPage,
  'transmittal-log': TransmittalLogPage,
  transmittal: AdminTransmittalPage,
  billing: BillingPage,
  certificates: CertificatesPage,
  finance: FinanceDashboardPage,
  'finance-po': PurchaseOrdersPage,
  'finance-bills': TravelBillsPage,
  'finance-project-report': ProjectWiseReportPage,
  'finance-project-cost': ProjectCostPage,
  'finance-hub': FinanceHubPage,
  'billing-status': BillingStatusPage,
  'design-mgmt': DesignMgmtPage,
  marketing: MarketingPage,
  management: ManagementPage,
  'qaqc-specs': FunctionHeadPage,
  'bim-head': FunctionHeadPage,
  'gbs-head': FunctionHeadPage,
  'peer-review-head': FunctionHeadPage,
  'qs-head': FunctionHeadPage,
  structural: DeptDashboardPage,
  mechanical: DeptDashboardPage,
  electrical: DeptDashboardPage,
  phe: DeptDashboardPage,
  fire: DeptDashboardPage,
  'project-portal': ClientPortalPage,
  'leave-travel': LeaveTravelPage,
  'employee-support': EmployeeSupportPage,
  branches: BranchesPage,
  'travel-booking': TravelBookingPage,
  'travel-booking-new': TravelBookingActionPage,
  'travel-booking-edit': TravelBookingActionPage,
  'travel-booking-reschedule': TravelBookingActionPage,
  'travel-booking-cancel': TravelBookingActionPage,
  'gbs-dashboard': GbsDashboardPage,
  'gbs-allocation': GbsAllocationPage,
  'gbs-attention': GbsAttentionPage,
  'gbs-workload': GbsWorkloadPage,
  'gbs-projects': GbsProjectsPage,
  'gbs-my': GbsMyDashboardPage,
  'gbs-my-work': GbsMyWorkPage,
  'gbs-my-pending': GbsMyPendingPage,
  'gbs-my-upcoming': GbsMyUpcomingPage,
  'gbs-my-projects': GbsMyProjectsPage,
  'gbs-my-completed': GbsMyCompletedPage,

}

// Non-nav views and the nav view whose presence grants their route.
const EXTRA_ROUTES = [
  { key: 'travel-booking-new', when: 'travel-booking', parent: 'travel-booking' },
  { key: 'travel-booking-edit', when: 'travel-booking', parent: 'travel-booking' },
  { key: 'travel-booking-reschedule', when: 'travel-booking', parent: 'travel-booking' },
  { key: 'travel-booking-cancel', when: 'travel-booking', parent: 'travel-booking' },

  {key:'work-tracking',when:'peer-dashboard',parent:'peer-dashboard'},
  {key:'project-detail',when:'peer-dashboard',parent:'peer-dashboard'},
  // 21 Dec 2026: Peer Review allotters have no Dashboard item; their pages open from DT Peer Review.
  {key:'work-tracking',when:'dt-peer-review',parent:'dt-peer-review',peerAllot:true},
  {key:'project-detail',when:'dt-peer-review',parent:'dt-peer-review',peerAllot:true},
  // 22 Dec 2026: the QS Head opens an engineer's My QS Works read-only.
  { key: 'my-qs-works', when: 'qs-head-dashboard', parent: 'qs-head-dashboard' },
  // 24 Dec 2026: directors open the finance dashboards from the Finance page and from alerts.
  ...['finance', 'finance-po', 'finance-bills', 'finance-project-report', 'finance-project-cost'].map((key) => ({ key, when: 'finance-hub', parent: 'finance-hub' })),
  { key: 'announcement-detail', when: 'announcements', parent: 'announcements' },
  { key: 'project-detail', when: 'dashboard', parent: 'dashboard' },
  { key: 'new-project', when: 'dashboard', parent: 'dashboard' },
  { key: 'team-detail', when: 'teams', parent: 'teams' },
]

// 'SPOC' (opens /spoc) and 'Back to my dashboard' (opens /): the sidebar loads the page again.
const FULL_LOAD_VIEWS = ['spoc-view', 'spoc-exit']

function Splash() {
  return <LoginSkeleton />
}

function ShellPage({ bootstrap, user, viewKey, activeView }) {
  const def = bootstrap.views[viewKey]
  // These are named per login in the menu; the heading path uses the same name.
  const named = ['qaqc-tl', 'qs-allocation', 'qaqc-specs', 'peer-review-head', 'qs-head-dashboard'].includes(viewKey) && bootstrap.nav.find((n) => n.view === viewKey)?.label
  const Cmp = VIEW_COMPONENTS[viewKey]
  return (
    <AppShell
      bootstrap={bootstrap}
      user={user}
      activeView={activeView ?? viewKey}
      crumbs={['DesignTree', named || def.label]}
    >
      <ErrorBoundary scope="page" resetKey={viewKey}>
        {Cmp ? (
          <Suspense fallback={<p role="status">Loading page…</p>}><Cmp bootstrap={bootstrap} user={user} viewKey={viewKey} /></Suspense>
        ) : (
          <ComingSoon title={def.label} sub={def.sub} phase={def.phase} />
        )}
      </ErrorBoundary>
    </AppShell>
  )
}

// Routes are built ONLY from views the server allows for this role —
// direct-URL probes to anything else fall through to the home page (§2.7).
function ShellRoutes({ user }) {
  const {
    data: bootstrap,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['bootstrap'],
    queryFn: bootstrapApi,
    retry: false,
  })

  if (isLoading) return <Splash />
  if (isError || !bootstrap) return <LoginPage />

  const seen = new Set()
  const allowedViews = bootstrap.nav
    .map((n) => n.view)
    // 29 Dec 2026: the SPOC menu items are full page loads, not pages of this app.
    .filter((v) => !FULL_LOAD_VIEWS.includes(v))
    .filter((v) => {
      if (seen.has(v)) return false
      seen.add(v)
      return true
    })
    // Belt-and-braces: Associate/Technical Directors never mount HR, even
    // from a stale or forged bootstrap nav (server canAccess is already false).
    // Technical/Assoc-Technical Directors also never mount design-mgmt or
    // billing-status.
    .filter((v) => {
      if (v === 'hr') {
        return user?.role !== 'associate_director' && user?.role !== 'technical_director'
      }
      if (v === 'design-mgmt' || v === 'billing-status') {
        return user?.role !== 'technical_director' && user?.role !== 'assoc_technical_director'
      }
      return true
    })
  const homePath = bootstrap.views[bootstrap.home].path

  // Only Admin may open the new-project view (matches Dashboard button + API guard).
  const PROJECT_CREATORS = new Set([
    'admin_billing',
  ])
  const extraRoutes = EXTRA_ROUTES.filter(
    ({ key, when, peerAllot }) =>
      (!peerAllot || (user?.role === 'peer_reviewer' && bootstrap.capabilities?.dtPeerReview?.allot)) &&
      bootstrap.views[key] &&
      allowedViews.includes(when) &&
      !seen.has(key) &&
      (key !== 'new-project' || PROJECT_CREATORS.has(user?.role)) &&
      (!key.startsWith('travel-booking-') || bootstrap.capabilities?.travel === 'manage'),
  )

  return (
    <Routes>
      <Route path="/" element={<Navigate to={homePath} replace />} />
      {user?.role === 'design_mgmt_head' && <>
        <Route path="/design-management" element={<Navigate to="/my-team" replace />} />
        <Route path="/teams" element={<Navigate to="/my-team" replace />} />
      </>}
      {user?.role === 'assoc_technical_director' && (
        <Route path="/teams" element={<Navigate to="/my-team" replace />} />
      )}
      {allowedViews.map((viewKey) => (
        <Route
          key={viewKey}
          path={bootstrap.views[viewKey].path}
          element={
            <ShellPage bootstrap={bootstrap} user={user} viewKey={viewKey} />
          }
        />
      ))}
      {bootstrap.capabilities?.stageTimeline && <Route path={bootstrap.views['stage-timeline'].path} element={<ShellPage bootstrap={bootstrap} user={user} viewKey="stage-timeline" activeView={bootstrap.home} />} />}
      {extraRoutes.map(({ key, parent }) => (
        <Route
          key={key}
          path={bootstrap.views[key].path}
          element={
            <ShellPage
              bootstrap={bootstrap}
              user={user}
              viewKey={key}
              activeView={parent}
            />
          }
        />
      ))}
      <Route path="*" element={<Navigate to={homePath} replace />} />
    </Routes>
  )
}

function AuthGate() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['me'],
    queryFn: meApi,
    retry: false,
  })
  // A login that is not allowed to work as SPOC (or a different person who signed in at /spoc) goes to the normal view.
  const notAllowed = ACTING_SPOC && isError && error?.status === 403 && error?.data?.code === 'SPOC_VIEW_NOT_ALLOWED'
  useEffect(() => {
    if (notAllowed) window.location.replace('/')
  }, [notAllowed])

  if (isLoading || notAllowed) return <Splash />
  // Keyed by the login: a different user signing in on this browser gets a fresh
  // shell, never the previous person's mounted pages.
  if (!isError && data?.user) return <ShellRoutes key={data.user.id} user={data.user} />
  return <LoginPage notice={error?.data?.code === 'OFFICE_NETWORK_ONLY' ? error.message : ''} />
}

export default function App() {
  return (
    <OfflineGate>
      <BrowserRouter basename={ACTING_SPOC ? SPOC_PREFIX : undefined}>
        <Routes>
          <Route path="/certificate-request/:token" element={<PublicCertificatePage />} />
          <Route path="*" element={<AuthGate className="app-watermark" />} />
        </Routes>
      </BrowserRouter>
    </OfflineGate>
  )
}
