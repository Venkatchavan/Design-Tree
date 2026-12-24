import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { fmtDateTime } from '../../lib/financeTeamRules.js';
import Modal from '../Modal.jsx';
import { ErrorLine } from './common.jsx';
import { Check, Field, Text } from './fields.jsx';
import { useAction } from './util.js';

const AREAS = [['po', 'Purchase Order Management member'], ['bills', 'Travel, Bills & Reimbursements member']];
const TOGGLES = {
  po: [['edit', 'Create and edit POs, attach documents, mark completed'], ['pay', 'Record vendor payment'], ['download', 'Download and print reports'], ['approve', 'Approve or reject POs']],
  bills: [['edit', 'Create and edit trips and claims, attach documents'], ['verify', 'Verify bills'], ['pay', 'Record payments'], ['download', 'Download and print reports'], ['approve', 'Approve or reject claims and settlements']],
};
const LIMITS = [['poApprovalDays', 'PO approval (days from issue)'], ['claimApprovalDays', 'Claim approval (days from submission)'], ['billVerifyDays', 'Bill verification (days from receipt)'], ['paymentDays', 'Payment (days after approval)']];

function Member({ area, title, value, onChange }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [problem, setProblem] = useState(null);
  const set = (key) => (v) => onChange({ ...value, [key]: v });
  const search = async () => {
    setProblem(null);
    setFound(null);
    try {
      setFound((await financeTeamApi.searchLogins(q.trim())).items);
    } catch (err) {
      setProblem(err);
    }
  };
  return (
    <fieldset className="ft-fieldset">
      <legend>{title}</legend>
      <p className="ft-muted">
        <b>{value.name || 'No member chosen'}</b>{value.email && ` · ${value.email}`}
        {value.userId && !value.loginActive && <span className="ft-red"> · this login is switched off</span>}
      </p>
      <div className="ft-log-bar">
        <input className="form-input" type="search" data-no-expand aria-label={`${title}: search logins by email`} placeholder="Search a DT-MIS login by email" value={q}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} />
        <button type="button" className="approve-btn" disabled={q.trim().length < 3} onClick={search}>Search</button>
      </div>
      <ErrorLine error={problem} />
      {found && !found.length && <p className="ft-note">No DT-MIS login has that email. HR or Admin must create the login first.</p>}
      {!!found?.length && (
        <ul className="ft-files">
          {found.map((u) => (
            <li key={u._id}>
              <span>{u.name} · {u.email}</span>
              <button type="button" className="approve-btn" onClick={() => { onChange({ ...value, userId: u._id, name: u.name, email: u.email, loginActive: true }); setFound(null); setQ(''); }}>Choose</button>
            </li>
          ))}
        </ul>
      )}
      <div className="ft-form">
        <Text label="Designation" value={value.designation} onChange={set('designation')} />
      </div>
      <div className="ft-form">
        <Check label="Dashboard switched on (the DT-MIS login itself is not affected)" checked={value.active} onChange={set('active')} />
        {TOGGLES[area].map(([key, label]) => <Check key={key} label={label} checked={value[key]} onChange={set(key)} />)}
      </div>
    </fieldset>
  );
}

function Editor({ settings, onClose }) {
  const [form, setForm] = useState(settings);
  const [history, setHistory] = useState(settings.history);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const change = (next) => { setSaved(false); setForm(next); };
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const member = (m) => ({
        ...(m.userId ? { userId: m.userId } : {}), designation: m.designation,
        active: m.active, edit: m.edit, verify: m.verify, pay: m.pay, download: m.download, approve: m.approve,
      });
      const next = await financeTeamApi.saveSettings({
        po: member(form.po), bills: member(form.bills),
        limits: Object.fromEntries(LIMITS.map(([k]) => [k, Number(form.limits[k])])),
      });
      setForm(next);
      setHistory(next.history);
      setSaved(true);
    });
  };
  return (
    <form onSubmit={submit}>
      {AREAS.map(([area, title]) => <Member key={area} area={area} title={title} value={form[area]} onChange={(v) => change({ ...form, [area]: v })} />)}
      <fieldset className="ft-fieldset">
        <legend>Late limits</legend>
        <div className="ft-form">
          {LIMITS.map(([key, label]) => (
            <Field key={key} label={label}>
              <input className="form-input" type="number" min="1" max="365" step="1" required value={form.limits[key]} onChange={(e) => change({ ...form, limits: { ...form.limits, [key]: e.target.value } })} />
            </Field>
          ))}
        </div>
      </fieldset>
      <details>
        <summary className="ft-muted">Changes made ({history.length})</summary>
        <ul className="ft-history">{history.map((h, i) => <li key={i}>{fmtDateTime(h.at)} · {h.byName} · {h.action}</li>)}</ul>
      </details>
      <ErrorLine error={error} />
      {saved && <p className="ft-green" role="status">Saved.</p>}
      <div className="ft-buttons">
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="approve-btn" onClick={onClose}>Close</button>
      </div>
    </form>
  );
}

export default function AccessDialog({ onClose }) {
  const settings = useQuery({ queryKey: ['finance-team', 'settings'], queryFn: financeTeamApi.settings, gcTime: 0 });
  return (
    <Modal wide title="Access & Permissions" onClose={onClose}>
      <ErrorLine error={settings.error} />
      {!settings.data && !settings.error && <p role="status">Loading…</p>}
      {settings.data && <Editor settings={settings.data} onClose={onClose} />}
    </Modal>
  );
}
