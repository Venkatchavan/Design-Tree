// 22 Dec 2026: project documents, stored as links (spec 5.9).
import { useState } from 'react';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { DOC_TYPES } from '../../lib/qsWorkRules.js';
import { ErrorLine, LinkText } from './QsWorksCommon.jsx';
import { fmt, useQsAction } from './qsWorksUtil.js';

export function DocumentAddForm({ requestId, projects }) {
  const [pick, setPick] = useState('');
  const [form, setForm] = useState({ type: DOC_TYPES[0], title: '', link: '' });
  const target = requestId ?? pick;
  const add = useQsAction(
    () => qsWorksApi.addDocument(target, { type: form.type, title: form.title.trim(), link: form.link.trim() }),
    { onDone: () => { setForm((f) => ({ ...f, title: '', link: '' })); setPick(''); } },
  );
  return (
    <div className="qsw-box">
      <div className="qsw-row">
        {!requestId && (
          <select className="filter-select" aria-label="Document project" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Project…</option>
            {(projects ?? []).map((r) => <option key={r._id} value={r._id}>{r.project?.name} · {r.number}</option>)}
          </select>
        )}
        <select className="filter-select" aria-label="Document type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          {DOC_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <input className="form-input qsw-grow" aria-label="Document title" maxLength={300} placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <input className="form-input qsw-grow" aria-label="Document link" maxLength={2000} placeholder="https://… or \\server\share\…" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} />
        <button type="button" className="btn-primary" disabled={add.isPending || !target || !form.title.trim() || !form.link.trim()} onClick={() => add.mutate()}>{add.isPending ? 'Adding…' : 'Add link'}</button>
      </div>
      <ErrorLine error={add.error} />
    </div>
  );
}

function DeleteButton({ requestId, doc }) {
  const [sure, setSure] = useState(false);
  const del = useQsAction(() => qsWorksApi.deleteDocument(requestId, doc._id));
  return (
    <>
      <button type="button" className="qsw-btn-danger" disabled={del.isPending} onBlur={() => setSure(false)}
        onClick={() => (sure ? del.mutate() : setSure(true))}>{del.isPending ? 'Deleting…' : sure ? 'Confirm delete' : 'Delete'}</button>
      <ErrorLine error={del.error} />
    </>
  );
}

export default function QsDocuments({ rows, requestId, showProject, canDelete, onOpen }) {
  if (!rows?.length) return <p className="qsw-empty">No project documents.</p>;
  const deletable = rows.some((d) => canDelete?.(d));
  return (
    <div className="qsw-scroll">
      <table className="data fu-stack">
        <thead>
          <tr>{showProject && <th>Project</th>}<th>Type</th><th>Title</th><th>Added</th><th>By</th>{deletable && <th>Actions</th>}</tr>
        </thead>
        <tbody>
          {rows.map((d) => {
            const rid = requestId ?? d.request?._id;
            return (
              <tr key={d._id}>
                {showProject && (
                  <td data-label="Project"><button type="button" className="qsw-link" onClick={() => onOpen(rid)}>{d.project?.name || d.request?.number}</button></td>
                )}
                <td data-label="Type">{d.type || '—'}</td>
                <td data-label="Title"><LinkText link={d.link}>{d.title}</LinkText></td>
                <td data-label="Added">{fmt(d.at)}</td>
                <td data-label="By">{d.byName || '—'}</td>
                {deletable && <td data-label={canDelete(d) ? 'Actions' : ''}>{canDelete(d) && <DeleteButton requestId={rid} doc={d} />}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
