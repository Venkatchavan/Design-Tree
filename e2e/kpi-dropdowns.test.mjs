// Phase 3 KPI dropdowns: render the real pages with fixed API data and check that every
// summary card lists exactly as many rows as the number on it.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const web = resolve(import.meta.dirname, '../web');
const fromWeb = createRequire(resolve(web, 'package.json'));
const load = (id) => import(pathToFileURL(fromWeb.resolve(id)));

let server;
let lib;

before(async () => {
  const { createServer } = await load('vite');
  const { default: react } = await load('@vitejs/plugin-react');
  // Imported the way the pages import them, so both sides share one router and query client.
  const libs = {
    name: 'test-libs',
    resolveId: (id) => (id === 'virtual:libs' ? id : null),
    load: (id) => (id === 'virtual:libs' ? 'export * as query from "@tanstack/react-query"; export * as router from "react-router-dom";' : null),
  };
  server = await createServer({
    root: web, configFile: false, appType: 'custom', logLevel: 'error', plugins: [react(), libs],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    // Loaded by Node, so the test and the pages share one React, router and query client.
    ssr: { external: ['react', 'react-dom', 'react-router', 'react-router-dom', '@tanstack/react-query'] },
  });
  const { query, router } = await server.ssrLoadModule('virtual:libs');
  lib = { React: fromWeb('react'), dom: fromWeb('react-dom/server'), query, router };
});
after(async () => { await server?.close(); });

async function render(file, props, seeded) {
  const { React, dom, query, router } = lib;
  const { default: Component } = await server.ssrLoadModule(file);
  const client = new query.QueryClient();
  for (const [key, data] of seeded) client.setQueryData(key, data);
  return dom.renderToStaticMarkup(
    React.createElement(query.QueryClientProvider, { client },
      React.createElement(router.MemoryRouter, null, React.createElement(Component, props))),
  );
}

// Each card: its label, the value shown and the text of its dropdown rows (null = no dropdown).
function cardsOf(html) {
  return html.split('<div class="kpi-card').slice(1).map((chunk) => {
    const label = /class="kpi-label">([^<]*)/.exec(chunk)[1];
    const value = /class="kpi-value plain">([^<]*)/.exec(chunk)[1];
    const rows = chunk.includes('class="kpi-drop"')
      ? chunk.split('class="kpi-drop-row"').slice(1).map((row) => row.replace(/^[^>]*>/, '').replace(/<[^>]*>/g, ' ').trim())
      : null;
    return { label, value, rows };
  });
}

// `expected` is [label, count] per card, in screen order.
function assertCounts(cards, expected) {
  assert.deepEqual(cards.map((c) => c.label), expected.map(([label]) => label));
  cards.forEach((card, i) => {
    const count = expected[i][1];
    assert.equal(card.value, String(count), `${card.label}: number on the card`);
    assert.ok(card.rows, `${card.label}: has a dropdown`);
    // An empty list shows one "No …" line.
    assert.equal(card.rows.length, count || 1, `${card.label}: rows in the dropdown`);
    if (!count) assert.match(card.rows[0], /^(No|Nothing) /);
  });
  return cards;
}

const project = (n) => ({ _id: `p${n}`, name: `Project ${n}`, jobNumber: `DT-${n}` });
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));

test('Billing Status: the three cards list the stages they count', async () => {
  const stage = (billingReadiness, i) => ({ _id: `${billingReadiness}${i}`, billingReadiness, service: 'STR', stage: `S${i}`, project: project(i) });
  const items = [...many(2, (i) => stage('Billed', i)), ...many(1, (i) => stage('Ready for billing', i)), ...many(3, (i) => stage('Pending', i))];
  const html = await render('/src/pages/BillingStatusPage.jsx', { bootstrap: {} }, [[['billing-status-stages', ''], { items }]]);
  const [billed] = assertCounts(cardsOf(html), [['Billed', 2], ['Ready for billing', 1], ['Pending (stage in progress)', 3]]);
  assert.match(billed.rows[0], /STR · S0.*Project 0.*DT-0/);
});

test('Travel request log: status cards list their requests', async () => {
  const statuses = ['Pending', 'Pending', 'Approved', 'Completed', 'Completed', 'Completed'];
  const items = statuses.map((status, i) => ({ _id: `r${i}`, status, reqType: 'LA', amount: 100, employee: { firstName: 'Asha', lastName: `${i}` } }));
  const html = await render('/src/pages/TravelRequestLog.jsx', { canWrite: false }, [[['allowances-all'], { items }]]);
  assertCounts(cardsOf(html), [['Pending', 2], ['Approved', 1], ['Rejected', 0], ['Completed', 3]]);
});

test('Department dashboard: stage, GFC and response cards match their filters', async () => {
  const data = {
    stages: [
      { stage: 'CD', status: 'completed', project: project(1) },
      { stage: 'DD', status: 'on track', project: project(2) },
      { stage: 'GFC', status: 'delayed', project: project(3) },
    ],
    gfc: [{ title: 'Issued one', status: 'issued' }, { title: 'Open one', status: 'open' }],
    awaiting: [{ description: 'Query A' }, { description: 'Query B' }],
  };
  const html = await render('/src/pages/DeptDashboardPage.jsx', { viewKey: 'structural' }, [[['reports-department', 'Structural'], data]]);
  assertCounts(cardsOf(html), [['Active stages', 2], ['On-time stages (derived)', 2], ['Pending GFC drawings', 1], ['Awaiting responses', 2]]);
});

test('Escalation dashboard: every count card lists its escalations', async () => {
  const at = '2026-12-01T00:00:00Z';
  const items = [
    { _id: 'a', number: 'E-1', subject: 'One', status: 'Submitted', overdue: true, createdAt: at },
    { _id: 'b', number: 'E-2', subject: 'Two', status: 'Resolved', createdAt: at, acknowledgedAt: '2026-12-02T00:00:00Z', resolvedAt: '2026-12-04T00:00:00Z' },
    { _id: 'c', number: 'E-3', subject: 'Three', status: 'In Progress', createdAt: at, acknowledgedAt: '2026-12-04T00:00:00Z' },
  ];
  const html = await render('/src/pages/EscalationsPage.jsx', {}, [
    [['escalation-meta'], { statuses: [], priorities: [], categories: [], levels: [], myLevel: 1 }],
    [['escalations'], { items }],
  ]);
  const cards = cardsOf(html);
  assertCounts(cards.slice(0, 5), [['Total escalations', 3], ['Pending', 2], ['Overdue', 1], ['Awaiting acknowledgement', 1], ['Resolved / closed', 1]]);
  // The two averages list the escalations they are taken over.
  assert.deepEqual(cards.slice(5).map((c) => [c.value, c.rows.length]), [['2.0', 2], ['3.0', 1]]);
});

test('Peer review comments: status cards list their comments', async () => {
  const statuses = ['New', 'New', 'In Progress', 'Closed'];
  const items = statuses.map((status, i) => ({ _id: `c${i}`, tab: 'drawings', status, ref: `D-${i}`, service: 'Structural', target: '2000-01-01', project: project(i), assignedTo: [], history: [] }));
  const html = await render('/src/components/PeerReviewComments.jsx', {}, [[['peer-review-comments', 'all', ''], { items, canCreate: false }]]);
  assertCounts(cardsOf(html), [
    ['Total comments', 4], ['New', 2], ['Pending with Team', 0], ['In progress', 1], ['Addressed by team', 0],
    ['Resubmitted', 0], ['Further revision', 0], ['Closed', 1], ['Overdue', 3],
  ]);
});

test('every page and component with summary cards still loads', async () => {
  const pages = ['BillingStatusPage', 'BillingPage', 'DashboardPage', 'DeptDashboardPage', 'DesignMgmtPage', 'EscalationsPage', 'FunctionHeadPage', 'HRPage', 'LeaveTravelPage', 'ManagementPage', 'MarketingPage', 'MyMeetingsPage', 'MyQsWorksPage', 'MyWorkPage', 'MyTeamPage', 'ProjectDetailPage', 'TransmittalLogPage', 'TravelRequestLog', 'WorkProgressPage', 'WorkTrackingPage'];
  const components = ['DtPeerReview', 'DtPeerReviewOverview', 'PeerReviewComments', 'QaqcServicePanel', 'bim/tl/PerformanceTab', 'design/DesignHeadUpdates', 'myqsworks/MyPerformanceTab', 'myqsworks/TimesheetTab', 'qaqc/QaqcLogWork', 'work/LoginHoursReport'];
  for (const file of [...pages.map((p) => `/src/pages/${p}.jsx`), ...components.map((c) => `/src/components/${c}.jsx`)]) {
    const mod = await server.ssrLoadModule(file);
    assert.equal(typeof (mod.default ?? mod.DesignKpiRow), 'function', file);
  }
});
