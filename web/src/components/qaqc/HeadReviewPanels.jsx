import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { projectsApi } from '../../lib/api.js';
import { discApi, visitsApi, weeklyReportApi } from '../../lib/functionsApi.js';
import DataTable from '../DataTable.jsx';
import Panel from '../Panel.jsx';
import StatusPill from '../StatusPill.jsx';
import HeadForwarded from './HeadForwarded.jsx';
import { ErrorLine } from './QaqcCommon.jsx';
import { fmt } from './qaqcFormat.js';

// 24 Dec 2026: the QA/QC Specifications page is removed for the Specifications Head. The
// Discrepancy log moves to My team, with the reports that wait for this login's approval.
const items = (d) => (Array.isArray(d) ? d : d?.items ?? []);
const id = (v) => String(v?._id ?? v ?? '');

export default function HeadReviewPanels() {
  const qc = useQueryClient();
  const discs = useQuery({ queryKey: ['functions-discrepancies'], queryFn: () => discApi.list({}) });
  const weekly = useQuery({ queryKey: ['weekly-reports'], queryFn: () => weeklyReportApi.list({}) });
  const visits = useQuery({ queryKey: ['functions-visits'], queryFn: () => visitsApi.list({}) });
  const projects = useQuery({ queryKey: ['projects-qaqc-head'], queryFn: () => projectsApi.list({}) });
  const names = new Map(items(projects.data).map((p) => [id(p), p.name]));
  const projectName = (r) => r.project?.name ?? names.get(id(r.project)) ?? '—';
  const approve = useMutation({
    mutationFn: (rid) => weeklyReportApi.approve(rid, { status: 'Approved' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['weekly-reports'] }),
  });
  const visitCount = (r) => items(visits.data).filter((v) => {
    const d = String(v.visitDate ?? v.date ?? v.createdAt ?? '').slice(0, 10);
    return id(v.project) === id(r.project) && (!r.weekStart || d >= String(r.weekStart).slice(0, 10)) && (!r.weekEnd || d <= String(r.weekEnd).slice(0, 10));
  }).length;
  return (
    <>
      <Panel title="Discrepancy log" sub="Every QA/QC and drawing discrepancy, latest first">
        <ErrorLine error={discs.error} />
        <DataTable
          rows={items(discs.data)}
          emptyText={discs.isLoading ? 'Loading…' : 'No discrepancies logged.'}
          columns={[
            { key: 'discId', label: 'Ref', render: (r) => r.discId ?? '—' },
            { key: 'issue', label: 'Discrepancy', render: (r) => r.issue ?? r.title ?? r.description ?? '—' },
            { key: 'project', label: 'Project', render: projectName },
            { key: 'severity', label: 'Severity', render: (r) => r.severity ?? '—' },
            { key: 'raised', label: 'Raised', render: (r) => fmt(r.raised ?? r.createdAt) },
            { key: 'due', label: 'Due', render: (r) => fmt(r.targetDate ?? r.due) },
            { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
          ]}
        />
      </Panel>
      <HeadForwarded />
      <Panel title="Weekly reports" sub="Submitted by the QA/QC team for approval">
        <ErrorLine error={weekly.error ?? approve.error} />
        <DataTable
          rows={items(weekly.data)}
          emptyText={weekly.isLoading ? 'Loading…' : 'No weekly reports yet.'}
          columns={[
            { key: 'week', label: 'Week', render: (r) => r.weekLabel || `${fmt(r.weekStart)} – ${fmt(r.weekEnd)}` },
            { key: 'project', label: 'Project', render: projectName },
            { key: 'visits', label: 'Visits', render: visitCount },
            { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status}>{r.status}</StatusPill> },
            { key: 'submitted', label: 'Submitted', render: (r) => fmt(r.submittedAt ?? r.createdAt) },
            { key: 'action', label: '', render: (r) => (r.status === 'Submitted' ? <button type="button" className="approve-btn" disabled={approve.isPending} onClick={() => approve.mutate(id(r))}>Approve</button> : '—') },
          ]}
        />
      </Panel>
    </>
  );
}
