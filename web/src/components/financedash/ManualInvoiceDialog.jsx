// One manual invoice line or credit / debit note, until it arrives from Salesforce.
import { useState } from 'react';
import Modal from '../Modal.jsx';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import { ErrorText, Field } from './FinBits.jsx';
import { FEE_KEYS, PACKAGES, PROJECT_TYPES, STAGES, TEAM_LABEL } from './invoiceFields.js';
import { rejected } from './importResult.js';
import { todayIst, unique } from './finFormat.js';

export default function ManualInvoiceDialog({ note, onClose }) {
  const { data, names } = useFin();
  const [form, setForm] = useState({ kind: note ? 'credit' : 'invoice', invoiceNo: '', date: todayIst(), project: '', jobNo: '', projectType: 'Residential', service: 'SMEP', stage: '', salesAmount: '', invoiceAmount: '', refInvoice: '', reason: '' });
  const [teams, setTeams] = useState({});
  const [problem, setProblem] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const projects = (data.projects ?? []).filter((p) => p.id !== 'DT-INT');
  const save = useFinMutation(async (row) => {
    const result = await financeDashApi.importConfirm({ type: 'sales', source: 'manual', rows: [row] });
    const why = rejected(result);
    if (why) throw new Error(why);
    return result;
  }, { done: note ? 'Note added' : 'Invoice line added', onSuccess: onClose });

  const chooseProject = (e) => {
    const p = projects.find((x) => String(x.id) === e.target.value);
    setForm((f) => ({ ...f, project: e.target.value, jobNo: p?.jobNo ?? '', projectType: PROJECT_TYPES.find((t) => t.toLowerCase() === String(p?.projectType ?? '').toLowerCase()) ?? f.projectType }));
  };
  const submit = (e) => {
    e.preventDefault();
    const sales = Number(form.salesAmount);
    if (!form.invoiceNo.trim()) return setProblem('Enter the invoice or note number.');
    if (!form.date) return setProblem('Choose the date.');
    if (!form.jobNo.trim()) return setProblem('Choose the project or type the JOB number.');
    if (form.salesAmount === '' || !Number.isFinite(sales)) return setProblem('Enter the Sales Amount (taxable value) as a number.');
    if (form.kind !== 'invoice' && !form.reason.trim()) return setProblem('Write the reason for the note.');
    setProblem('');
    const p = projects.find((x) => String(x.id) === form.project);
    const sign = form.kind === 'credit' ? -1 : 1;
    return save.mutate({
      kind: form.kind,
      invoiceNo: form.invoiceNo.trim(),
      date: form.date,
      jobNo: form.jobNo.trim(),
      projectName: p?.name ?? '',
      client: p?.client ?? '',
      projectType: form.projectType,
      service: form.service,
      stage: form.stage,
      salesAmount: sign * Math.abs(sales),
      invoiceAmount: sign * Math.abs(Number(form.invoiceAmount) || 0),
      refInvoice: form.refInvoice.trim(),
      reason: form.reason.trim(),
      teams: Object.fromEntries(Object.entries(teams).filter(([, v]) => v)),
    });
  };
  const people = unique((data.employees ?? []).map((x) => x.name));

  return (
    <Modal title={note ? 'Add credit / debit note' : 'Add invoice line'} onClose={onClose} wide>
      <form className="fin-form" onSubmit={submit}>
        <div className="fin-form-grid">
          {note && (
            <Field label="Note type">
              <select className="form-input" value={form.kind} onChange={set('kind')}>
                <option value="credit">Credit note (reduces billing)</option>
                <option value="debit">Debit note (adds billing)</option>
              </select>
            </Field>
          )}
          <Field label={note ? 'Note no.' : 'Invoice no.'}><input className="form-input" value={form.invoiceNo} maxLength={80} onChange={set('invoiceNo')} /></Field>
          <Field label="Date"><input className="form-input" type="date" value={form.date} onChange={set('date')} /></Field>
          <Field label="Project">
            <select className="form-input" value={form.project} onChange={chooseProject}>
              <option value="">Choose…</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{`${names.jobNo(p.id)} ${p.name}`}</option>)}
            </select>
          </Field>
          <Field label="JOB no."><input className="form-input" value={form.jobNo} onChange={set('jobNo')} /></Field>
          <Field label="Project type">
            <select className="form-input" value={form.projectType} onChange={set('projectType')}>{PROJECT_TYPES.map((v) => <option key={v}>{v}</option>)}</select>
          </Field>
          <Field label="Service">
            <select className="form-input" value={form.service} onChange={set('service')}>{PACKAGES.map((v) => <option key={v}>{v}</option>)}</select>
          </Field>
          <Field label="Stage">
            <select className="form-input" value={form.stage} onChange={set('stage')}>
              <option value="">Not stated</option>
              {STAGES.map((v) => <option key={v}>{v}</option>)}
            </select>
          </Field>
          <Field label="Sales amount (₹)"><input className="form-input" type="number" step="any" value={form.salesAmount} onChange={set('salesAmount')} /></Field>
          <Field label="Invoice amount with GST (₹)"><input className="form-input" type="number" step="any" value={form.invoiceAmount} onChange={set('invoiceAmount')} /></Field>
          {note && <Field label="Against invoice no."><input className="form-input" value={form.refInvoice} onChange={set('refInvoice')} /></Field>}
        </div>
        <p className="fin-note">Name the team for each service billed. Names must match DT-MIS.</p>
        <div className="fin-form-grid">
          {FEE_KEYS.map((k) => (
            <Field key={k} label={`${TEAM_LABEL[k]} team`}>
              <input className="form-input" list="fin-people" value={teams[k] ?? ''} onChange={(e) => setTeams((t) => ({ ...t, [k]: e.target.value }))} />
            </Field>
          ))}
        </div>
        <datalist id="fin-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
        {note && <Field label="Reason (required)"><textarea className="form-input" value={form.reason} onChange={set('reason')} /></Field>}
        {problem && <p className="fin-error" role="alert">{problem}</p>}
        <ErrorText error={save.error} />
        <div className="fin-row end">
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
