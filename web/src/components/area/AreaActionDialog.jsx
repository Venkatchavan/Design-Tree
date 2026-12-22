import { useState } from 'react';
import Modal from '../Modal.jsx';
import ErrorLine from '../qs/ErrorLine.jsx';
import { Field, Foot, Note } from './areaUi.jsx';
import { describeAction } from './areaActions.js';
import { useAreaMutation } from './areaHooks.js';

// 22 Dec 2026: approve, return, reopen, decide a request, delete a draft, authorise an exception.
export default function AreaActionDialog({ ctx, dialog, onClose }) {
  // Kept as opened, so the wording does not shift while the data refreshes after saving.
  const [action] = useState(() => describeAction(ctx, dialog));
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState('');
  const run = useAreaMutation(action.run);
  const submit = (event) => {
    event.preventDefault();
    const text = comment.trim();
    if (action.required && !text) { setProblem('A comment is required.'); return; }
    run.mutate(text, { onSuccess: () => { ctx.notify(action.done); onClose(); } });
  };

  return (
    <Modal title={action.title} onClose={onClose}>
      <form className="pas-form" onSubmit={submit} noValidate>
        {action.about && <div className="pas-muted pas-para">{action.about}</div>}
        {action.field && (
          <Field label={action.field} required={action.required}>
            <textarea className="form-input" rows="3" value={comment} placeholder={action.placeholder} onChange={(e) => { setProblem(''); setComment(e.target.value); }} />
          </Field>
        )}
        <Note>{action.info}</Note>
        <ErrorLine error={problem || run.error} />
        <Foot>
          <button type="button" className="approve-btn" onClick={onClose}>{action.cancel ?? 'Cancel'}</button>
          <button type="submit" className={action.danger ? 'approve-btn danger' : 'btn-primary'} disabled={run.isPending}>{action.button}</button>
        </Foot>
      </form>
    </Modal>
  );
}
