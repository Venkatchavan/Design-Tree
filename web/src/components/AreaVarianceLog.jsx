import Panel from './Panel.jsx';
import DataTable from './DataTable.jsx';
import Field from './Field.jsx';
import { fmtDashDate } from '../lib/dates.js';
import { areaVarianceText, fmtArea } from '../lib/areaVariance.js';

// 21 Dec 2026: read-only area variance log of one project. The figures are entered by
// Admin under the "Project Area Variance" menu.
export default function AreaVarianceLog({ dashboard, title = 'Area variance' }) {
  const d = dashboard ?? {};
  return (
    <Panel title={title} sub="Revised area against the work order area, with every area revision">
      <div className="field-grid">
        <Field label="Work order area" value={fmtArea(d.workOrderQuotedArea)} />
        <Field label="Initial area" value={fmtArea(d.initialArea)} />
        <Field label={`Revised area${d.revisedAreaLabel ? ` (${d.revisedAreaLabel})` : ''}`} value={fmtArea(d.revisedArea)} />
        <Field label="Final area" value={d.areaFinal || 'Pending'} />
        <Field label="Variance" value={areaVarianceText(d)} />
      </div>
      <div className="section-label" style={{ marginTop: 12 }}>Revision history</div>
      <DataTable
        columns={[
          { key: 'date', label: 'Date', render: (r) => fmtDashDate(r.date) },
          { key: 'name', label: 'Revision', render: (r) => r.name || '—' },
          { key: 'reason', label: 'Reason', render: (r) => r.reason || '—' },
          { key: 'preparedBy', label: 'Prepared by', render: (r) => r.preparedBy || '—' },
          { key: 'approvedBy', label: 'Approved by', render: (r) => r.approvedBy || '—' },
          { key: 'document', label: 'Document', render: (r) => r.document || '—' },
        ]}
        rows={d.areaRevisions ?? []}
        emptyText="No area revisions recorded yet."
      />
    </Panel>
  );
}
