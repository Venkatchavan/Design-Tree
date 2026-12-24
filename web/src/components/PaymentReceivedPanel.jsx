import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { billingApi } from '../lib/phase3Api.js';
import DataTable from './DataTable.jsx';
import Panel from './Panel.jsx';

// 24 Dec 2026: Admin records money received, so "% collected" on the finance reports has a source.
const BLANK = { project: '', stage: '', service: '', amount: '', date: '', reference: '' };
const money = (v) => `₹${Number(v ?? 0).toLocaleString('en-IN')}`;

export default function PaymentReceivedPanel({ projects = [], services = [], stages = [] }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(BLANK);
  const list = useQuery({ queryKey: ['billing-payments'], queryFn: () => billingApi.payments({}) });
  const save = useMutation({
    mutationFn: () => billingApi.createPayment({
      project: form.project, amount: Number(form.amount),
      ...Object.fromEntries(['stage', 'service', 'date', 'reference'].filter((k) => form[k]).map((k) => [k, form[k]])),
    }),
    onSuccess: () => {
      setForm(BLANK);
      for (const key of ['billing-payments', 'billing-overview', 'revenue-full']) qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const select = (key, label, options, required) => (
    <div className="form-row"><label className="form-label" htmlFor={`pay-${key}`}>{label}</label>
      <select id={`pay-${key}`} required={required} className="filter-select" style={{ width: '100%' }} value={form[key]} onChange={set(key)}>
        <option value="">Select {key}</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </div>
  );
  return (
    <Panel title="Payment received" sub="Record a client payment. It updates % collected on the Project-wise Report.">
      <form className="field-grid" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {select('project', 'Project *', projects.map((p) => [p._id, `${p.name} (${p.jobNumber || p.code})`]), true)}
        {select('stage', 'Stage *', stages.map((s) => [s, s]), true)}
        {select('service', 'Service', services.map((s) => [s, s]))}
        <div className="form-row"><label className="form-label" htmlFor="pay-amount">Amount received (₹) *</label><input id="pay-amount" required type="number" min="1" step="0.01" className="form-input" value={form.amount} onChange={set('amount')} /></div>
        <div className="form-row"><label className="form-label" htmlFor="pay-date">Received on</label><input id="pay-date" type="date" className="form-input" value={form.date} onChange={set('date')} /></div>
        <div className="form-row"><label className="form-label" htmlFor="pay-ref">Reference</label><input id="pay-ref" className="form-input" placeholder="UTR / cheque / invoice no." value={form.reference} onChange={set('reference')} /></div>
        {save.isError && <div className="login-error" role="alert" style={{ display: 'block', gridColumn: '1 / -1' }}>{save.error.message}</div>}
        <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save payment'}</button>
      </form>
      <div style={{ marginTop: 14 }}>
        <DataTable
          rows={list.data?.items ?? []}
          emptyText="No payments recorded yet."
          columns={[
            { key: 'project', label: 'Project', render: (r) => r.project?.name ?? '—' },
            { key: 'stage', label: 'Stage', render: (r) => r.stage || '—' },
            { key: 'service', label: 'Service', render: (r) => r.service || '—' },
            { key: 'amount', label: 'Amount', render: (r) => money(r.amount) },
            { key: 'date', label: 'Received on', render: (r) => (r.date ? new Date(r.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—') },
            { key: 'reference', label: 'Reference', render: (r) => r.reference || '—' },
          ]}
        />
      </div>
    </Panel>
  );
}
