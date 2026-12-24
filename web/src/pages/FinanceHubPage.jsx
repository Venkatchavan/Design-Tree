import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import Tabs from '../components/Tabs.jsx';

const FinanceDashboardPage = lazy(() => import('./FinanceDashboardPage.jsx'));
const PurchaseOrdersPage = lazy(() => import('./PurchaseOrdersPage.jsx'));
const TravelBillsPage = lazy(() => import('./TravelBillsPage.jsx'));
const ProjectWiseReportPage = lazy(() => import('./ProjectWiseReportPage.jsx'));
const ProjectCostPage = lazy(() => import('./ProjectCostPage.jsx'));

// Directors keep one "Finance" menu entry. 24 Dec 2026: it opens the same five pages the
// Finance Head has in the menu.
const PAGES = [
  { key: 'dashboard', label: 'Finance Dashboard', Page: FinanceDashboardPage, viewKey: 'finance' },
  { key: 'po', label: 'Purchase Order Management', Page: PurchaseOrdersPage, viewKey: 'finance-po' },
  { key: 'bills', label: 'Travel, Bills & Reimbursements', Page: TravelBillsPage, viewKey: 'finance-bills' },
  { key: 'report', label: 'Project-wise Report', Page: ProjectWiseReportPage, viewKey: 'finance-project-report' },
  { key: 'cost', label: 'Project Cost & Performance', Page: ProjectCostPage, viewKey: 'finance-project-cost' },
];

export default function FinanceHubPage({ bootstrap, user }) {
  const [params, setParams] = useSearchParams();
  const active = PAGES.find((p) => p.key === params.get('page')) ?? PAGES[0];
  const { Page } = active;
  return (
    <div id="view-finance-hub">
      <Tabs tabs={PAGES.map(({ key, label }) => ({ key, label }))} active={active.key} onChange={(key) => setParams({ page: key })} label="Finance" />
      <Suspense fallback={<p role="status">Loading page…</p>}><Page key={active.key} bootstrap={bootstrap} user={user} viewKey={active.viewKey} /></Suspense>
    </div>
  );
}
