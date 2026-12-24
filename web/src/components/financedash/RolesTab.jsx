// Who may open the dashboard, and at what level. Only the Admin changes it.
import { useState } from 'react';
import Panel from '../Panel.jsx';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import { ErrorText, Field } from './FinBits.jsx';

const LEVELS = { finance: 'Finance — view, edit and import', management: 'Management — view and export only', dept: 'Department Head — own department, view only' };

export default function RolesTab() {
  const { data, isAdmin, names } = useFin();
  const saved = data.masters?.roles ?? [];
  const [rows, setRows] = useState(saved);
  const [person, setPerson] = useState('');
  const [changed, setChanged] = useState(false);
  const [problem, setProblem] = useState('');
  const save = useFinMutation((body) => financeDashApi.saveRoles(body), { done: 'Access saved', onSuccess: () => setChanged(false) });
  const users = (data.masters?.users ?? []).filter((u) => !rows.some((r) => r.user === u.user));
  const departments = data.masters?.departments ?? [];
  const edit = (list) => { setRows(list); setChanged(true); setProblem(''); };
  const set = (user, patch) => edit(rows.map((r) => (r.user === user ? { ...r, ...patch } : r)));
  const add = () => {
    const u = users.find((x) => x.user === person);
    if (!u) return setProblem('Choose a person first.');
    setPerson('');
    return edit([...rows, { user: u.user, name: u.name, email: u.email, level: 'management', department: null }]);
  };
  const submit = () => {
    if (rows.some((r) => r.level === 'dept' && !r.department)) return setProblem('Choose the department for every Department Head.');
    return save.mutate({ roles: rows.map((r) => ({ user: r.user, level: r.level, department: r.level === 'dept' ? r.department : null })) });
  };

  return (
    <Panel title="Roles" sub="The Finance Head is the dashboard Admin and the directors have read-only access without being listed">
      <div className="fin-scroll">
        <table className="fin-table">
          <thead><tr><th scope="col">Person</th><th scope="col">Email</th><th scope="col">Access</th><th scope="col">Department</th>{isAdmin && <th scope="col">Remove</th>}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.user}>
                <td>{r.name || '—'}</td>
                <td>{r.email || '—'}</td>
                <td>
                  {isAdmin ? (
                    <select className="form-input" aria-label={`Access of ${r.name}`} value={r.level} onChange={(e) => set(r.user, { level: e.target.value })}>
                      {Object.entries(LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  ) : LEVELS[r.level] ?? r.level}
                </td>
                <td>
                  {r.level !== 'dept' ? '—' : isAdmin ? (
                    <select className="form-input" aria-label={`Department of ${r.name}`} value={r.department ?? ''} onChange={(e) => set(r.user, { department: e.target.value })}>
                      <option value="">Choose…</option>
                      {departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
                    </select>
                  ) : names.department(r.department)}
                </td>
                {isAdmin && <td><button type="button" className="approve-btn" onClick={() => edit(rows.filter((x) => x.user !== r.user))}>Remove</button></td>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={isAdmin ? 5 : 4}>No extra logins have been given access.</td></tr>}
          </tbody>
        </table>
      </div>
      {isAdmin ? (
        <div className="fin-form" style={{ marginTop: 10 }}>
          <div className="fin-form-grid">
            <Field label="Add a person">
              <select className="form-input" value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Choose…</option>
                {users.map((u) => <option key={u.user} value={u.user}>{`${u.name} (${u.email})`}</option>)}
              </select>
            </Field>
            <div className="fin-row"><button type="button" className="approve-btn" onClick={add}>Add</button></div>
          </div>
          {problem && <p className="fin-error" role="alert">{problem}</p>}
          <ErrorText error={save.error} />
          <div className="fin-row end"><button type="button" className="btn-primary" disabled={!changed || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save access'}</button></div>
        </div>
      ) : <p className="fin-note">Only the Admin changes who has access.</p>}
    </Panel>
  );
}
