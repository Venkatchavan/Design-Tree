// Rename, move or delete one line of the grid (all its months), and add a category.
import { useState } from 'react';
import Modal from '../Modal.jsx';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import { ErrorText, Field } from './FinBits.jsx';
import { unique } from './finFormat.js';

export default function LineDialog({ line, categories, onClose }) {
  const [name, setName] = useState(line.line);
  const [category, setCategory] = useState(line.category);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const sourced = line.entries.some((x) => x.source !== 'manual' || x.edited);

  const move = useFinMutation(async () => {
    for (const x of line.entries) {
      await financeDashApi.updateExpense(x.id, { category, description: name.trim(), ...(reason.trim() ? { reason: reason.trim() } : {}) });
    }
  }, { done: 'Line updated', onSuccess: onClose });
  const erase = useFinMutation(async () => {
    for (const x of line.entries) {
      if (x.source === 'manual') await financeDashApi.deleteExpense(x.id, reason.trim() ? { reason: reason.trim() } : {});
      else await financeDashApi.adjust({ recordType: 'expense', id: x.id, changes: { excluded: true }, reason: reason.trim() });
    }
  }, { done: 'Line removed', onSuccess: onClose });

  const submit = (e) => {
    e.preventDefault();
    if (name.trim() === line.line && category === line.category) return setProblem('Nothing has changed yet.');
    if (sourced && !reason.trim()) return setProblem('This line has uploaded or edited amounts. Write the reason for the change.');
    setProblem('');
    return move.mutate();
  };
  const remove = () => {
    if (!reason.trim()) return setProblem('Write the reason for removing this line.');
    setProblem('');
    return erase.mutate();
  };

  return (
    <Modal title={`Change line: ${line.line || line.category}`} onClose={onClose}>
      <form className="fin-form" onSubmit={submit}>
        <p className="fin-note">{line.entries.length} {line.entries.length === 1 ? 'entry' : 'entries'} in this year.</p>
        <Field label="Line name"><input className="form-input" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Category">
          <select className="form-input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {unique([...categories, line.category]).map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label={sourced ? 'Reason (required)' : 'Reason (required to delete)'}><textarea className="form-input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {problem && <p className="fin-error" role="alert">{problem}</p>}
        <ErrorText error={move.error ?? erase.error} />
        <div className="fin-row end">
          <button type="button" className="approve-btn" disabled={erase.isPending} onClick={remove}>Delete line</button>
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={move.isPending}>{move.isPending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function CategoryDialog({ onClose }) {
  const { data } = useFin();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const current = data.masters?.overheadCategories ?? [];
  const save = useFinMutation((list) => financeDashApi.saveMasters({ overheadCategories: list }), { done: 'Category added', onSuccess: onClose });
  const submit = (e) => {
    e.preventDefault();
    const value = name.trim();
    if (!value) return setProblem('Type the category name.');
    if (current.some((c) => c.toLowerCase() === value.toLowerCase())) return setProblem('That category is already in the list.');
    setProblem('');
    return save.mutate([...current, value]);
  };
  return (
    <Modal title="Add overhead category" onClose={onClose}>
      <form className="fin-form" onSubmit={submit}>
        <Field label="Category name"><input className="form-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        {problem && <p className="fin-error" role="alert">{problem}</p>}
        <ErrorText error={save.error} />
        <div className="fin-row end">
          <button type="button" className="approve-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>Add category</button>
        </div>
      </form>
    </Modal>
  );
}
