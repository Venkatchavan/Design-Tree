// Masters: departments, services, expense categories and regions.
import { useState } from 'react';
import Panel from '../Panel.jsx';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { useFin, useFinMutation } from './finContext.js';
import { ErrorText, Field } from './FinBits.jsx';

const toList = (s) => s.split(/[\n,]/).map((v) => v.trim()).filter(Boolean);
const lines = (s) => s.split('\n').map((v) => v.trim()).filter(Boolean);

function Save({ mutation, disabled, onClick }) {
  return (
    <>
      <ErrorText error={mutation.error} />
      <div className="fin-row end"><button type="button" className="btn-primary" disabled={disabled || mutation.isPending} onClick={onClick}>{mutation.isPending ? 'Saving…' : 'Save'}</button></div>
    </>
  );
}

function NameList({ field, label, note }) {
  const { data, canEdit } = useFin();
  const saved = (data.masters?.[field] ?? []).join('\n');
  const [text, setText] = useState(saved);
  const save = useFinMutation((body) => financeDashApi.saveMasters(body), { done: `${label} saved` });
  return (
    <Panel title={label} sub={note}>
      <div className="fin-form">
        <Field label="One per line"><textarea className="form-input" rows={Math.min(14, text.split('\n').length + 1)} value={text} readOnly={!canEdit} onChange={(e) => setText(e.target.value)} /></Field>
        {canEdit && <Save mutation={save} disabled={text === saved || !lines(text).length} onClick={() => save.mutate({ [field]: lines(text) })} />}
      </div>
    </Panel>
  );
}

// Only the fields the server stores; anything else is left out.
const departmentBody = (d) => ({ key: d.key, name: d.name.trim() || d.key, type: d.type, ...(d.service !== undefined ? { service: d.service } : {}), aliases: d.aliases ?? [], columns: d.columns ?? [] });
const regionBody = (r) => ({ key: r.key, name: r.name.trim() || r.key, office: r.office ?? '', branches: r.branches ?? [], states: r.states ?? [] });

function Rows({ field, label, note, columns, body, blank }) {
  const { data, canEdit } = useFin();
  const [rows, setRows] = useState(() => (data.masters?.[field] ?? []).map((r) => ({ ...r, ...Object.fromEntries(columns.filter((c) => c.list).map((c) => [c.key, (r[c.key] ?? []).join(', ')])) })));
  const [changed, setChanged] = useState(false);
  const save = useFinMutation((value) => financeDashApi.saveMasters(value), { done: `${label} saved`, onSuccess: () => setChanged(false) });
  const set = (i, key, value) => { setChanged(true); setRows((list) => list.map((r, j) => (j === i ? { ...r, [key]: value } : r))); };
  const submit = () => save.mutate({
    [field]: rows.map((r) => {
      const out = { ...r, ...Object.fromEntries(columns.filter((c) => c.list).map((c) => [c.key, toList(r[c.key] ?? '')])) };
      // A new row takes its name as its key; an existing key never changes.
      return body({ ...out, key: r.key || r.name.trim() });
    }).filter((r) => r.key),
  });
  return (
    <Panel title={label} sub={note}>
      <div className="fin-scroll">
        <table className="fin-table">
          <thead><tr>{columns.map((c) => <th key={c.key} scope="col">{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c.key}>
                    {!canEdit ? r[c.key] : c.options ? (
                      <select className="form-input" aria-label={`${c.label}, row ${i + 1}`} value={r[c.key] ?? ''} onChange={(e) => set(i, c.key, e.target.value)}>
                        {c.options.map((o) => <option key={o}>{o}</option>)}
                      </select>
                    ) : (
                      <input className="form-input" aria-label={`${c.label}, row ${i + 1}`} value={r[c.key] ?? ''} style={{ minWidth: c.list ? 220 : 130 }} onChange={(e) => set(i, c.key, e.target.value)} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="fin-form" style={{ marginTop: 8 }}>
          <div className="fin-row"><button type="button" className="approve-btn" onClick={() => { setChanged(true); setRows((list) => [...list, { ...blank }]); }}>+ Add row</button></div>
          <Save mutation={save} disabled={!changed} onClick={submit} />
        </div>
      )}
    </Panel>
  );
}

export default function MastersTab() {
  return (
    <>
      <Rows
        field="departments"
        label="Departments"
        note="Billable departments carry direct cost. Other names are what DT-MIS may call the department."
        columns={[{ key: 'name', label: 'Name' }, { key: 'type', label: 'Type', options: ['Billable', 'Supporting', 'Management'] }, { key: 'aliases', label: 'Other names (comma separated)', list: true }]}
        body={departmentBody}
        blank={{ name: '', type: 'Billable', aliases: '', columns: [] }}
      />
      <Rows
        field="regions"
        label="Regions"
        note="Region of revenue is the project location; region of cost is the employee’s branch."
        columns={[{ key: 'name', label: 'Region' }, { key: 'office', label: 'Office' }, { key: 'branches', label: 'Branches (comma separated)', list: true }, { key: 'states', label: 'States (comma separated)', list: true }]}
        body={regionBody}
        blank={{ name: '', office: '', branches: '', states: '' }}
      />
      <NameList field="services" label="Services" />
      <NameList field="opexCategories" label="Operating expense categories" />
      <NameList field="overheadCategories" label="Other overhead categories" />
    </>
  );
}
