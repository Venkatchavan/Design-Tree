import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { qaqcApi, qaqcReportUrl } from '../../lib/qaqcApi.js';
import DataTable from '../DataTable.jsx';
import Panel from '../Panel.jsx';
import Modal from '../Modal.jsx';
import { ErrorLine } from './QaqcCommon.jsx';

// The eight downloadable reports (doc section 10).
export function Reports({ meta }) {
  const [f, setF] = useState({ from: '', to: '', branch: '', employee: '' });
  const [view, setView] = useState(null);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  const branches = [...new Set(meta.engineers.map((e) => e.branch).filter(Boolean))];
  return (
    <Panel title="Reports" sub="Download any report as Excel or PDF, or view it on screen. The filters below apply to every report.">
      <div className="fu-filters">
        <input type="date" className="form-input" aria-label="From date" value={f.from} onChange={(e) => set('from', e.target.value)} style={{ maxWidth: 160 }} />
        <input type="date" className="form-input" aria-label="To date" value={f.to} onChange={(e) => set('to', e.target.value)} style={{ maxWidth: 160 }} />
        <select className="filter-select" aria-label="Branch" value={f.branch} onChange={(e) => set('branch', e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}</select>
        <select className="filter-select" aria-label="Employee" value={f.employee} onChange={(e) => set('employee', e.target.value)}><option value="">All employees</option>{meta.engineers.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}</select>
      </div>
      <div className="qaqc-scroll">
        <DataTable
          rows={meta.reportTypes.map((r) => ({ ...r, key: r.key }))}
          columns={[
            { key: 'label', label: 'Report' },
            {
              key: 'act', label: '',
              render: (r) => (
                <div className="qaqc-actions" style={{ margin: 0 }}>
                  <button type="button" className="approve-btn" onClick={() => setView(r)}>View</button>
                  <a className="approve-btn" href={qaqcReportUrl(r.key, 'xlsx', params)} download>Excel</a>
                  <a className="approve-btn" href={qaqcReportUrl(r.key, 'pdf', params)} download>PDF</a>
                </div>
              ),
            },
          ]}
        />
      </div>
      {view && <ReportView report={view} params={params} onClose={() => setView(null)} />}
    </Panel>
  );
}

function ReportView({ report, params, onClose }) {
  const q = useQuery({ queryKey: ['qaqc', 'report', report.key, params], queryFn: () => qaqcApi.reportJson(report.key, params) });
  return (
    <Modal title={report.label} onClose={onClose} wide>
      <ErrorLine error={q.error} />
      <p className="qaqc-muted">{q.data ? `${q.data.rows.length} rows` : 'Loading…'}</p>
      {q.data && (
        <div className="qaqc-scroll">
          <DataTable
            emptyText="No records match these filters."
            rows={q.data.rows.slice(0, 500).map((r, i) => ({ ...r, key: i }))}
            columns={q.data.columns.map((c) => ({ key: c.key, label: c.label }))}
          />
        </div>
      )}
      <div className="qaqc-actions">
        <a className="approve-btn" href={qaqcReportUrl(report.key, 'xlsx', params)} download>Excel</a>
        <a className="approve-btn" href={qaqcReportUrl(report.key, 'pdf', params)} download>PDF</a>
      </div>
    </Modal>
  );
}
