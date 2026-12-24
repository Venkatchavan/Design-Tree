import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { projectsApi } from '../lib/api.js';
import { revisionsApi } from '../lib/workApi.js';
import DataTable from '../components/DataTable.jsx';
import Panel from '../components/Panel.jsx';
import RevisionNotified from '../components/RevisionNotified.jsx';
import StatusPill, { statusTone } from '../components/StatusPill.jsx';
import Tabs from '../components/Tabs.jsx';
import { RevisionEntryPanel } from './MyTeamPage.jsx';

// 24 Dec 2026: the QS Head enters revisions and keeps the log, as on the other TL dashboards.
const TABS = [{ key: 'entry', label: 'Revision entry' }, { key: 'log', label: 'Revision log' }];
const day = (v) => (v ? String(v).slice(0, 10) : '—');
const isQs = (r) => /(^|,)\s*QS\s*(,|$)/i.test(r.service ?? '');

export default function QsRevisionsPage({ bootstrap, viewKey = 'qs-revisions' }) {
  const def = bootstrap?.views?.[viewKey];
  const [tab, setTab] = useState('entry');
  const projects = useQuery({ queryKey: ['projects-qs-revisions'], queryFn: () => projectsApi.list({}) });
  const log = useQuery({ queryKey: ['revisions', 'qs'], queryFn: () => revisionsApi.list({}) });
  const rows = (log.data?.items ?? []).filter(isQs);
  return (
    <>
      <div className="page-head">
        <div className="page-title">{def?.label ?? 'Revisions'}</div>
        <div className="page-sub">{def?.sub}</div>
      </div>
      <Tabs tabs={TABS} active={tab} onChange={setTab} label="Revisions" />
      {projects.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{projects.error.message}</div>}
      {tab === 'entry' && <RevisionEntryPanel teamProjects={projects.data?.items ?? []} canCreate hideService defaultService="QS" />}
      {tab === 'log' && (
        <Panel title="Revision log" sub="QS revisions across all projects, latest first">
          {log.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{log.error.message}</div>}
          {log.isLoading ? <p role="status">Loading…</p> : (
            <DataTable
              rows={rows}
              emptyText="No QS revisions logged yet."
              columns={[
                { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
                { key: 'stage', label: 'Stage', render: (r) => r.stage ?? '—' },
                { key: 'drawing', label: 'Drawing / deliverable', render: (r) => r.drawing ?? '—' },
                { key: 'revNo', label: 'Revision no.', render: (r) => r.revNo ?? '—' },
                { key: 'details', label: 'Details', render: (r) => r.details ?? '—' },
                { key: 'raisedBy', label: 'Raised by', render: (r) => r.raisedBy ?? '—' },
                { key: 'raised', label: 'Raised', render: (r) => day(r.dateRaised ?? r.createdAt) },
                { key: 'due', label: 'Resubmission due', render: (r) => day(r.resubmissionDue) },
                { key: 'status', label: 'Status', render: (r) => (r.status ? <StatusPill tone={statusTone(r.status)}>{r.status}</StatusPill> : '—') },
                { key: 'notified', label: 'Auto-notified', render: (r) => <RevisionNotified revision={r} /> },
              ]}
            />
          )}
        </Panel>
      )}
    </>
  );
}
