import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import Field from './Field.jsx';
import StatusPill from './StatusPill.jsx';
import { fmtDashDate } from '../lib/dates.js';
import { principalLeadRows } from '../lib/projectRoster.js';

// 19 Dec 2026: the team / scope-status edit form is removed; the panel is read-only.
export default function DesignTeamPanel({ service, dashboard, principalTeamLeads, teamMembers, employees, drawings, acks, readOnly = false }) {
  const codes = service.codes;
  const d = dashboard ?? {};

  const ptl = principalLeadRows(principalTeamLeads)
    .filter((t) => codes.includes(String(t.service ?? '')))
    .flatMap((t) => [t.name, ...(t.names ?? [])])
    .filter(Boolean)
    .join(', ');
  const expById = new Map((employees ?? []).map((e) => [String(e._id), e.experience]));

  return (
    <>
      <Panel title="Team">
        <div className="field-grid">
          <Field label="Technical director" value={d.technicalDirector} />
          <Field label="Principal team lead" value={ptl} />
          <Field label="Designers" value={d.designers} />
          <Field label="Drafters" value={d.drafters} />
        </div>
        {readOnly && (
          <>
            <div className="section-label" style={{ marginTop: 12 }}>Project team members</div>
            {(teamMembers ?? []).length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No team members allocated for this service.</p>
            ) : (
              (teamMembers ?? []).map((m, i) => {
                const e = m.employee && typeof m.employee === 'object' ? m.employee : {};
                const name = [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—';
                const id = String(m.employee?._id ?? m.employee ?? '');
                const exp = m.employee?.experience ?? expById.get(id);
                return (
                  <div key={id || i} style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 14 }}>{name}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>{exp ? `${exp} exp.` : '—'}</div>
                  </div>
                );
              })
            )}
          </>
        )}
      </Panel>

      {!readOnly && (
      <Panel title="Project team members">
        <DataTable
          columns={[
            { key: 'name', label: 'Name', render: (m) => {
              const e = m.employee && typeof m.employee === 'object' ? m.employee : {};
              return [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId || '—';
            } },
            { key: 'experience', label: 'Experience', render: (m) => {
              const id = String(m.employee?._id ?? m.employee ?? '');
              const exp = m.employee?.experience ?? expById.get(id);
              return exp ? `${exp} exp.` : '—';
            } },
          ]}
          rows={teamMembers ?? []}
          emptyText="No team members allocated for this service."
        />
      </Panel>
      )}

      <Panel title="Scope status">
        <div className="field-grid">
          <Field label="Status" value={d.scopeStatus ? <StatusPill status={d.scopeStatus}>{d.scopeStatus}</StatusPill> : null} />
          <Field label="Start date" value={fmtDashDate(d.scopeStartDate)} />
          <Field label="Completed" value={fmtDashDate(d.scopeCompletedDate)} />
          {(d.milestoneLabel || d.milestoneValue) && (
            <Field label={d.milestoneLabel || 'Milestone'} value={d.milestoneValue} />
          )}
        </div>
      </Panel>

      <Panel title="Drawings submitted">
        <DataTable
          columns={[
            { key: 'stage', label: 'Stage', render: (r) => r.stage || '—' },
            { key: 'drawingNo', label: 'Drawing no.', render: (r) => r.drawingNo || '—' },
            { key: 'rev', label: 'Rev', render: (r) => r.rev || '—' },
            { key: 'date', label: 'Submitted', render: (r) => fmtDashDate(r.date ?? r.createdAt, '2-digit') },
            { key: 'to', label: 'To', render: (r) => r.issuedTo || '—' },
            { key: 'method', label: 'Method', render: (r) => r.method || '—' },
            { key: 'ack', label: 'Ack.', render: (r) => (acks.has(String(r._id)) ? 'Received' : 'Pending') },
          ]}
          rows={drawings}
          emptyText="No drawings submitted for this service yet."
        />
      </Panel>
    </>
  );
}
