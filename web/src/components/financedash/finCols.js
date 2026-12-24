// Names of the calculated columns, and the group-by helpers built on the engine.
import { consolidated, groupBy } from '../../lib/financeCalc.js';

export const LABELS = {
  A: 'Fee billed (A)',
  direct: 'Teamwise cost',
  supporting: 'Supporting dept cost',
  B: 'Team cost incl. supporting (B)',
  management: 'Management supporting cost',
  E: 'Total manpower cost (E)',
  F: 'Net after manpower (F)',
  C: 'Operating expenses (C)',
  G: 'Net after op. expenses (G)',
  T: 'Travel (T)',
  O: 'Other overheads (O)',
  H: 'Net after all expenses (H)',
  margin: 'Net margin %',
};

export const money = (key, label = LABELS[key]) => ({ key, label, type: 'money' });

export const derive = (row) => ({
  ...row,
  supporting: row.B - row.direct,
  management: row.E - row.B,
  margin: row.A ? row.H / row.A : null,
});

// Engine groups with a display name; `name` for a team member is already the person's name.
export function grouped(lines, calc, key, nameOf) {
  return groupBy(lines, calc, key).map((r) => derive({ ...r, label: nameOf ? nameOf(r.key, r) : r.name }));
}

export const tree = (lines, calc) => consolidated(lines, calc);

export function groupNames(names) {
  const orDash = (v) => v || 'Not recorded';
  return {
    project: (k) => (names.jobNo(k) !== '—' && k !== 'DT-INT' ? `${names.jobNo(k)} ${names.project(k)}` : names.project(k === 'Not mapped' ? '' : k) === '—' ? 'Not mapped' : names.project(k)),
    department: (k) => names.department(k),
    hod: (k) => names.person(k),
    lead: (k) => names.person(k),
    region: (k) => k,
    service: orDash,
    stage: orDash,
    month: (k) => k,
    employee: null,
  };
}
