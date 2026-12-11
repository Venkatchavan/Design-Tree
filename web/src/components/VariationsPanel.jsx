import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import Field from './Field.jsx';
import { fmtDashDate } from '../lib/dates.js';

const fmtSq = (n) => (n == null || n === '' ? '—' : `${Number(n).toLocaleString('en-IN')} sq.ft`);
const isSet = (v) => v != null && v !== '';

// Read-only project area variance log for every login: the QS area figures, the
// area revision history and the recorded variations. Admin edits the area through
// the area-only QS panel; nobody records variations from this panel.
export default function VariationsPanel({ variations = [], serviceDashboards = [] }) {
  const d = serviceDashboards.find((x) => x.service === 'QS') ?? {};
  const hasArea = isSet(d.boqBuiltUpArea) && isSet(d.workOrderQuotedArea);
  const variance = hasArea ? Number(d.boqBuiltUpArea) - Number(d.workOrderQuotedArea) : null;
  const variancePct = hasArea && Number(d.workOrderQuotedArea) > 0 ? (variance / Number(d.workOrderQuotedArea)) * 100 : null;
  const sign = variance != null && variance < 0 ? '−' : '+';
  const varianceText = variance == null
    ? '—'
    : `${sign}${Math.abs(variance).toLocaleString('en-IN')} sq.ft${variancePct == null ? '' : ` (${sign}${Math.abs(variancePct).toFixed(1)}%)`}`;
  const revisions = d.areaRevisions ?? [];

  return (
    <Panel title="Project area variance log" sub="Work order area against the BOQ built-up area, with every area revision and variation recorded">
      <div className="field-grid">
        <Field label="Work order quoted area" value={d.workOrderQuotedArea != null ? fmtSq(d.workOrderQuotedArea) : null} />
        <Field label="BOQ built-up area" value={d.boqBuiltUpArea != null ? fmtSq(d.boqBuiltUpArea) : null} />
        <Field label="Variance" value={varianceText} />
        <Field label="Initial area" value={fmtSq(d.initialArea)} />
        <Field label={`Revised area${d.revisedAreaLabel ? ` (${d.revisedAreaLabel})` : ''}`} value={fmtSq(d.revisedArea)} />
        <Field label="Final area" value={d.areaFinal || 'Pending'} />
      </div>

      <div className="section-label" style={{ marginTop: 12 }}>Area revisions</div>
      <DataTable
        columns={[
          { key: 'date', label: 'Date', render: (r) => fmtDashDate(r.date) },
          { key: 'name', label: 'Revision', render: (r) => r.name || '—' },
          { key: 'reason', label: 'Reason', render: (r) => r.reason || '—' },
          { key: 'preparedBy', label: 'Prepared by', render: (r) => r.preparedBy || '—' },
          { key: 'approvedBy', label: 'Approved by', render: (r) => r.approvedBy || '—' },
          { key: 'document', label: 'Document', render: (r) => r.document || '—' },
        ]}
        rows={revisions}
        emptyText="No area revisions recorded yet."
      />

      <div className="section-label" style={{ marginTop: 12 }}>Variation records</div>
      <DataTable
        columns={[
          { key: 'date', label: 'Date', render: (v) => fmtDashDate(v.effectiveDate) },
          { key: 'service', label: 'Service', render: (v) => v.service || '—' },
          { key: 'reason', label: 'Reason', render: (v) => v.reason || '—' },
          { key: 'areaChange', label: 'Area change', render: (v) => v.areaChange || '—' },
          { key: 'requestedBy', label: 'Requested by', render: (v) => v.requestedBy || '—' },
        ]}
        rows={variations}
        emptyText="No variations recorded for this project yet."
      />
    </Panel>
  );
}
