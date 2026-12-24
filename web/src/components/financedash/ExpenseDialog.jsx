// Add or change a manual operating expense / overhead entry, with its supporting documents.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Modal from '../Modal.jsx';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import { ErrorText, Field } from './FinBits.jsx';
import { fyMonths, monthText, todayIst } from './finFormat.js';

function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  while (out.length < 36) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > to) break;
    out.push(key);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

function Files({ entry }) {
  const { canEdit } = useFin();
  const files = useQuery({ queryKey: ['finance-dash', 'files', entry.id], queryFn: () => financeDashApi.expenseFiles(entry.id) });
  const add = useFinMutation((list) => financeDashApi.addExpenseFiles(entry.id, list), { done: 'Document attached' });
  const remove = useFinMutation((fileId) => financeDashApi.deleteExpenseFile(entry.id, fileId), { done: 'Document removed' });
  const list = files.data?.files ?? files.data?.items ?? (Array.isArray(files.data) ? files.data : []);
  return (
    <div>
      <strong style={{ fontSize: 13 }}>Supporting documents</strong>
      {list.map((f) => {
        const id = f.id ?? f._id;
        return (
          <p key={id} className="fin-row fin-note">
            <a href={financeDashApi.fileUrl(entry.id, id)} download>{f.name ?? f.originalName ?? 'Document'}</a>
            {canEdit && <button type="button" className="fin-link" onClick={() => remove.mutate(id)}>Remove</button>}
          </p>
        );
      })}
      {!list.length && !files.isLoading && <p className="fin-note">No documents attached.</p>}
      {canEdit && (
        <Field label="Attach PDF, image, Excel or Word">
          <input className="form-input" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.xls,.xlsx,.csv,.doc,.docx" disabled={add.isPending} onChange={(e) => { const chosen = [...(e.target.files ?? [])]; if (chosen.length) add.mutate(chosen); e.target.value = ''; }} />
        </Field>
      )}
      <ErrorText error={files.error ?? add.error ?? remove.error} />
    </div>
  );
}

export default function ExpenseDialog({ kind, entry, recurring = false, defaults = {}, onClose }) {
  const { data, fy, names } = useFin();
  const months = fyMonths(fy);
  const current = todayIst().slice(0, 7);
  const start = entry?.month ?? (months.includes(current) ? current : months[0]);
  const categories = (kind === 'opex' ? data.masters?.opexCategories : data.masters?.overheadCategories) ?? [];
  const [form, setForm] = useState(() => ({
    month: start,
    to: start,
    category: entry?.category ?? defaults.category ?? categories[0] ?? '',
    description: entry?.description ?? '',
    amount: entry?.amount ?? '',
    allocation: entry?.allocation ?? 'common',
    department: entry?.department ?? '',
    project: entry?.project ?? '',
    region: entry?.region ?? '',
    reason: '',
  }));
  const [problem, setProblem] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = useFinMutation(
    (body) => (entry ? financeDashApi.updateExpense(entry.id, body) : financeDashApi.addExpense(body)),
    { done: entry ? 'Entry updated' : 'Expense added', onSuccess: onClose },
  );
  const remove = useFinMutation((reason) => financeDashApi.deleteExpense(entry.id, { reason }), { done: 'Entry deleted', onSuccess: onClose });
  // Uploaded and ledger amounts are never deleted: they are excluded, and can be reverted.
  const sourced = !!entry && entry.source !== 'manual';
  const changedBefore = Object.keys(entry?.edited ?? {}).length > 0;
  const needsReason = sourced || changedBefore;
  const exclude = useFinMutation((reason) => financeDashApi.adjust({ recordType: 'expense', id: entry.id, changes: { excluded: !entry.excluded }, reason }), { done: 'Saved', onSuccess: onClose });
  const revert = useFinMutation((reason) => financeDashApi.revert(entry.id, { recordType: 'expense', reason }), { done: 'Original values restored', onSuccess: onClose });
  const withReason = (mutation, ask) => () => {
    if (!form.reason.trim()) return setProblem(ask);
    setProblem('');
    return mutation.mutate(form.reason.trim());
  };

  const submit = (e) => {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!form.category) return setProblem('Choose a category. Add categories under Settings & Access, Masters.');
    if (String(form.amount).trim() === '' || !Number.isFinite(amount)) return setProblem('Enter the amount as a number.');
    if (form.allocation === 'department' && !form.department) return setProblem('Choose the department this cost belongs to.');
    if (form.allocation === 'project' && !form.project) return setProblem('Choose the project this cost belongs to.');
    if (!entry && recurring && form.to < form.month) return setProblem('"To month" must be the same as or after "From month".');
    if (needsReason && !form.reason.trim()) return setProblem('Write the reason for this change.');
    setProblem('');
    const body = {
      month: form.month,
      category: form.category,
      description: form.description.trim(),
      amount,
      allocation: form.allocation,
      department: form.allocation === 'department' ? form.department : null,
      project: form.allocation === 'project' ? form.project : null,
      region: form.region || null,
    };
    return save.mutate(entry
      ? { ...body, reason: form.reason.trim() }
      : { ...body, kind, ...(recurring && form.to > form.month ? { toMonth: form.to } : {}) });
  };

  return (
    <Modal title={entry ? 'Edit entry' : kind === 'opex' ? 'Add operating expense' : 'Add overhead expense'} onClose={onClose} wide>
      <form className="fin-form" onSubmit={submit}>
        <div className="fin-form-grid">
          <Field label={recurring && !entry ? 'From month' : 'Month'}><input className="form-input" type="month" value={form.month} onChange={(e) => setForm((f) => ({ ...f, month: e.target.value, to: f.to < e.target.value ? e.target.value : f.to }))} required /></Field>
          {recurring && !entry && <Field label="To month (repeats every month)"><input className="form-input" type="month" min={form.month} value={form.to} onChange={set('to')} /></Field>}
          <Field label="Category">
            <select className="form-input" value={form.category} onChange={set('category')}>
              {form.category && !categories.includes(form.category) && <option value={form.category}>{form.category}</option>}
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Description"><input className="form-input" value={form.description} maxLength={200} onChange={set('description')} /></Field>
          <Field label="Amount (₹)"><input className="form-input" type="number" step="any" value={form.amount} onChange={set('amount')} /></Field>
          <Field label="Allocation">
            <select className="form-input" value={form.allocation} onChange={set('allocation')}>
              <option value="common">Common (shared by all)</option>
              <option value="department">One department</option>
              <option value="project">One project</option>
            </select>
          </Field>
          {form.allocation === 'department' && (
            <Field label="Department">
              <select className="form-input" value={form.department} onChange={set('department')}>
                <option value="">Choose…</option>
                {(data.masters?.departments ?? []).map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
              </select>
            </Field>
          )}
          {form.allocation === 'project' && (
            <Field label="Project">
              <select className="form-input" value={form.project} onChange={set('project')}>
                <option value="">Choose…</option>
                {(data.projects ?? []).filter((p) => p.id !== 'DT-INT').map((p) => <option key={p.id} value={p.id}>{`${names.jobNo(p.id)} ${p.name}`}</option>)}
              </select>
            </Field>
          )}
          <Field label="Office region">
            <select className="form-input" value={form.region} onChange={set('region')}>
              <option value="">Company-wide</option>
              {(data.masters?.regions ?? []).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
            </select>
          </Field>
        </div>
        {recurring && !entry && monthsBetween(form.month, form.to).length > 1 && (
          <p className="fin-note">One entry of this amount will be added for each month from {monthText(form.month)} to {monthText(form.to)}.</p>
        )}
        {entry && <Field label={needsReason ? 'Reason (required)' : 'Reason'}><textarea className="form-input" value={form.reason} onChange={set('reason')} /></Field>}
        {problem && <p className="fin-error" role="alert">{problem}</p>}
        <ErrorText error={save.error ?? remove.error ?? exclude.error ?? revert.error} />
        <div className="fin-row end">
          {entry && !sourced && <button type="button" className="approve-btn" disabled={remove.isPending} onClick={withReason(remove, 'Write the reason for deleting this entry.')}>Delete entry</button>}
          {sourced && <button type="button" className="approve-btn" disabled={exclude.isPending} onClick={withReason(exclude, 'Write the reason first.')}>{entry.excluded ? 'Include again' : 'Exclude from costs'}</button>}
          {changedBefore && <button type="button" className="approve-btn" disabled={revert.isPending} onClick={withReason(revert, 'Write the reason for restoring the original values.')}>Revert to original</button>}
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
      {entry && <Files entry={entry} />}
    </Modal>
  );
}
