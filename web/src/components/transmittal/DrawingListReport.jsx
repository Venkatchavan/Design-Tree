import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { transmittalRegisterApi } from '../../lib/phase3Api.js';
import { toast } from '../../lib/toast.js';
import EmptyState from '../EmptyState.jsx';
import Panel from '../Panel.jsx';
import './DrawingListReport.css';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

const BRANCHES = ['Bangalore', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata'];
const BLUE = '#2f6fb5';
const ORANGE = '#e8892b';
const GREY = '#8a98a3';

const currentMonth = () => new Date().toISOString().slice(0, 7);

function chartOptions() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } } },
    scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { ticks: { font: { size: 10 } } } },
  };
}

function SectionChart({ title, labels, series }) {
  return (
    <div className="dlr-chart">
      <Bar
        role="img"
        aria-label={`${title}: ${labels.map((l, i) => `${l} ${series.map((s) => `${s.label} ${s.data[i]}`).join(', ')}`).join('; ')}`}
        data={{ labels, datasets: series.map((s) => ({ ...s, backgroundColor: s.color })) }}
        options={chartOptions()}
      />
    </div>
  );
}

function TotalRow({ label, t, tone = 'sub' }) {
  return (
    <tr className={`dlr-${tone}`}>
      <td />
      <td colSpan={2}>{label}</td>
      <td className="num">{t.qty}</td>
      <td className="num">{t.r0}</td>
      <td className="num">{t.others}</td>
    </tr>
  );
}

function Section({ section, first, month, onDrill }) {
  const engineers = section.engineers;
  return (
    <div className="dlr-section">
      <table className="dlr-table">
        <thead>
          <tr>
            <th className="num">{first ? 'SL NO' : ''}</th>
            <th>{section.name}</th>
            <th>NAME</th>
            <th className="num">QTY</th>
            <th className="num">R0</th>
            <th>OTHER REVISIONS</th>
          </tr>
        </thead>
        <tbody>
          {engineers.map((e) => (
            <tr key={`${e.slNo}-${e.name}`}>
              <td className="num">{e.slNo}</td>
              <td>{e.branch}</td>
              <td>{e.name}</td>
              <td className="num">
                {onDrill && e.qty > 0 ? (
                  <button type="button" className="dlr-link" title={`Open ${e.name}'s transmittals for this month`} onClick={() => onDrill({ team: e.name, month })}>{e.qty}</button>
                ) : e.qty}
              </td>
              <td className="num">{e.r0}</td>
              <td>{e.othersText}</td>
            </tr>
          ))}
          {section.showSubtotal && <TotalRow label="SUBTOTAL" t={section.subtotal} />}
        </tbody>
      </table>
      {section.showChart && (
        <SectionChart
          title={`${section.name} QTY and R0 per engineer`}
          labels={engineers.map((e) => e.name)}
          series={[
            { label: 'QTY', data: engineers.map((e) => e.qty), color: BLUE },
            { label: 'R0', data: engineers.map((e) => e.r0), color: ORANGE },
          ]}
        />
      )}
    </div>
  );
}

function Closing({ report }) {
  const g = report.grandTotal;
  const rows = report.consolidated.rows;
  return (
    <>
      <table className="dlr-table dlr-closing">
        <tbody><TotalRow label="GRAND TOTAL-ALL BRANCHES" t={g} tone="total" /></tbody>
      </table>
      <div className="dlr-section">
        <table className="dlr-table">
          <thead><tr><th /><th colSpan={2}>CONSOLIDATED</th><th className="num">QTY</th><th className="num">R0</th><th className="num">OTHERS</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.dept}><td /><td colSpan={2}>{c.dept}</td><td className="num">{c.qty}</td><td className="num">{c.r0}</td><td className="num">{c.others}</td></tr>
            ))}
            <TotalRow label="GRAND TOTAL" t={report.consolidated.total} tone="total" />
          </tbody>
        </table>
        <SectionChart
          title="Consolidated QTY, R0 and Others by department"
          labels={rows.map((c) => c.dept)}
          series={[
            { label: 'QTY', data: rows.map((c) => c.qty), color: BLUE },
            { label: 'R0', data: rows.map((c) => c.r0), color: ORANGE },
            { label: 'Others', data: rows.map((c) => c.others), color: GREY },
          ]}
        />
      </div>
      {report.mep && (
        <table className="dlr-table dlr-closing">
          <thead><tr><th /><th colSpan={2}>MEP</th><th className="num">QTY</th><th className="num">R0</th><th className="num">OTHERS</th></tr></thead>
          <tbody>
            {report.mep.rows.map((m) => (
              <tr key={m.branch}><td /><td colSpan={2}>{m.branch}</td><td className="num">{m.qty}</td><td className="num">{m.r0}</td><td className="num">{m.others}</td></tr>
            ))}
            <TotalRow label="TOTAL" t={report.mep.total} tone="total" />
            <TotalRow label="TOTAL INCLUDING MEP" t={report.totalIncludingMep} tone="total" />
          </tbody>
        </table>
      )}
    </>
  );
}

// Reports > Drawing List (QTY vs R0), built live from the Transmittal Log.
// A Team Lead only ever gets their own branch from the API, so the branch
// filter is hidden for them.
export default function DrawingListReport({ isTL = false, onDrill }) {
  const [month, setMonth] = useState(currentMonth());
  const [branch, setBranch] = useState('ALL');
  const params = { month, branch: isTL ? undefined : branch };
  const q = useQuery({
    queryKey: ['drawing-list-report', month, isTL ? 'own' : branch],
    queryFn: () => transmittalRegisterApi.drawingList(params),
    enabled: /^\d{4}-\d{2}$/.test(month),
  });
  const report = q.data?.report;
  const empty = report && report.branches.length === 0;
  return (
    <Panel title="Drawing List (QTY vs R0)" sub="Built from the Transmittal Log each time it is opened; Draft and Cancelled entries are left out.">
      <div className="dlr-filters">
        <label className="dlr-field"><span>Month</span><input className="form-input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
        {!isTL && (
          <label className="dlr-field"><span>Branch</span>
            <select className="filter-select" value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="ALL">All branches</option>
              {BRANCHES.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
        )}
        <button type="button" className="approve-btn" disabled={!report} onClick={() => transmittalRegisterApi.drawingListPdf(params).catch((e) => toast.error(e.message))}>Download PDF</button>
        <button type="button" className="approve-btn" disabled={!report} onClick={() => transmittalRegisterApi.drawingListXlsx(params).catch((e) => toast.error(e.message))}>Export Excel</button>
      </div>
      {q.isLoading && <EmptyState text="Building report…" />}
      {q.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{q.error.message}</div>}
      {report && (report.warnings.length > 0 || report.issues.length > 0) && (
        <div className="dlr-warn" role="alert">
          <strong>Some entries could not be placed in this report</strong>
          {report.warnings.map((w) => <div key={w}>{w}</div>)}
          {report.issues.length > 0 && (
            <ul>
              {report.issues.map((i, n) => (
                <li key={`${i.id ?? n}`}>{[i.trNo || 'No TR no.', i.project, i.team, i.date].filter(Boolean).join(' · ')} — {i.reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {report && (
        <div className="dlr-sheet">
          <div className="dlr-title">{report.title}</div>
          {empty && <EmptyState text="No issued transmittals for this month and branch." />}
          {report.branches.map((b) => (
            <div key={b.label} className="dlr-branch">
              <div className="dlr-branch-name">{b.label}</div>
              {b.sections.map((s, si) => <Section key={s.key} section={s} first={b === report.branches[0] && si === 0} month={report.month} onDrill={onDrill} />)}
              {(b.showTotal || b.totalIncludingMep) && (
                <table className="dlr-table dlr-closing">
                  <tbody>
                    {b.showTotal && <TotalRow label="TOTAL" t={b.total} tone="total" />}
                    {b.totalIncludingMep && <TotalRow label="TOTAL INCLUDING MEP" t={b.totalIncludingMep} tone="total" />}
                  </tbody>
                </table>
              )}
            </div>
          ))}
          {!empty && <Closing report={report} />}
        </div>
      )}
    </Panel>
  );
}
