// The cascading filter bar of section 5.1: state in the URL, options, and the source records it keeps.
import { monthText, unique, byText } from './finFormat.js';

export const FILTER_KEYS = ['month', 'department', 'service', 'project', 'hod', 'lead', 'employee', 'stage'];
const PEOPLE = ['department', 'hod', 'lead', 'employee'];

export function readFilters(params, access) {
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? '']));
  if (access?.level === 'dept') filters.department = access.department ?? '';
  return filters;
}

// The people, project and stage facts of one calculated line, used to build the option lists.
function facts(line) {
  return {
    month: line.month ?? '',
    department: line.department ?? '',
    service: line.service ?? '',
    project: line.project ?? '',
    hod: line.hod ?? '',
    lead: line.lead ?? '',
    employee: line.employee ?? '',
    stage: line.stage ?? '',
  };
}

export function lineFacts(data, lines) {
  const rows = [...lines.costLines, ...lines.feeLines].map(facts);
  // People without hours or fees must still be choosable.
  for (const e of data.employees ?? []) {
    rows.push({ month: '', department: e.department ?? '', service: '', project: '', hod: e.hod ?? '', lead: e.lead ?? '', employee: e.id, stage: '' });
  }
  return rows;
}

// Each list offers what is still possible under the other choices.
export function filterOptions(rows, filters, names) {
  const options = {};
  for (const key of FILTER_KEYS) {
    const others = FILTER_KEYS.filter((k) => k !== key && filters[k]);
    const values = unique(rows.filter((r) => others.every((k) => String(r[k]) === filters[k] || (r[k] === '' && !PEOPLE.includes(k)))).map((r) => String(r[key] ?? '')));
    const label = (v) => (key === 'month' ? monthText(v) : key === 'project' ? names.project(v) : key === 'department' ? names.department(v) : ['hod', 'lead', 'employee'].includes(key) ? names.person(v) : v);
    let list = values.map((v) => ({ value: v, label: label(v) }));
    if (filters[key] && !list.some((o) => o.value === filters[key])) list.push({ value: filters[key], label: label(filters[key]) });
    if (key !== 'month') list = list.sort((a, b) => byText(a.label, b.label));
    options[key] = list;
  }
  return options;
}

export function makeNames(data) {
  const projects = new Map((data.projects ?? []).map((p) => [String(p.id), p]));
  const jobs = new Map((data.projects ?? []).filter((p) => p.jobNo).map((p) => [String(p.jobNo).toLowerCase(), p]));
  const employees = new Map((data.employees ?? []).map((e) => [String(e.id), e]));
  const departments = new Map((data.masters?.departments ?? []).map((d) => [String(d.key), d.name]));
  const projectOf = (v) => projects.get(String(v)) ?? jobs.get(String(v ?? '').toLowerCase()) ?? null;
  return {
    projectOf,
    employeeOf: (v) => employees.get(String(v)) ?? null,
    project: (v) => (v === 'DT-INT' ? 'Internal / Non-billable' : projectOf(v)?.name ?? (v || '—')),
    jobNo: (v) => (v === 'DT-INT' ? 'DT-INT' : projectOf(v)?.jobNo ?? '—'),
    person: (v) => employees.get(String(v))?.name ?? (v || '—'),
    department: (v) => departments.get(String(v)) ?? (v || '—'),
  };
}

// Source records (invoices, travel, expenses, people) under the same filters as the calculated lines.
export function filterSources(data, filtered, filters, names) {
  const byPeople = PEOPLE.some((k) => filters[k]);
  const feeInvoices = new Set(filtered.feeLines.map((l) => String(l.invoice?.id ?? l.invoice)));
  const projectMatch = (record) => {
    if (!filters.project) return true;
    const chosen = names.projectOf(filters.project);
    return String(record.project ?? '') === filters.project || (!!chosen?.jobNo && String(record.jobNo ?? '').toLowerCase() === String(chosen.jobNo).toLowerCase());
  };
  const monthMatch = (m) => !filters.month || m === filters.month;
  const personMatch = (id) => {
    const e = names.employeeOf(id);
    if (filters.employee && String(id) !== filters.employee) return false;
    return ['department', 'hod', 'lead'].every((k) => !filters[k] || String(e?.[k] ?? '') === filters[k]);
  };
  // A team, person or service choice keeps the invoices with a fee inside it (an SMEP invoice has an STR fee).
  const invoices = (data.invoices ?? []).filter((v) => (
    monthMatch(String(v.date ?? '').slice(0, 7))
    && projectMatch(v)
    && (!filters.stage || v.stage === filters.stage)
    && (!(byPeople || filters.service) || feeInvoices.has(String(v.id)))
  ));
  const slot = (employee, month, project) => `${employee}|${month}|${project}`;
  const travelled = new Set(filtered.costLines.filter((l) => l.travel).map((l) => slot(l.employee, l.month, l.project)));
  const worked = new Set(filtered.costLines.filter((l) => l.hours).map((l) => `${slot(l.employee, l.month, l.project)}|${l.stage}`));
  const serviceOf = (e) => data.masters?.departments?.find((d) => d.key === e.department)?.service || e.department;
  const travel = (data.travel ?? []).filter((t) => (
    monthMatch(t.month ?? String(t.date ?? '').slice(0, 7))
    && projectMatch(t)
    && (!filters.service || String(t.service ?? '') === filters.service)
    && (!filters.stage || travelled.has(slot(t.employee, t.month, t.project || 'DT-INT')))
    && (!byPeople || personMatch(t.employee))
  ));
  const expenses = (data.expenses ?? []).filter((x) => (
    monthMatch(x.month)
    && (x.allocation !== 'project' || projectMatch(x))
    && (!filters.department || x.allocation !== 'department' || x.department === filters.department)
    && (!filters.project || x.allocation !== 'department')
  ));
  const employees = (data.employees ?? []).filter((e) => personMatch(e.id) && (!filters.service || serviceOf(e) === filters.service));
  const allocations = (data.allocations ?? []).filter((a) => (
    monthMatch(a.month)
    && projectMatch(a)
    && (!filters.stage || a.stage === filters.stage)
    && (!filters.service || worked.has(`${slot(a.employee, a.month, a.project)}|${a.stage}`))
    && (!byPeople || personMatch(a.employee))
  ));
  return { invoices, travel, expenses, employees, allocations };
}

export function filterText(filters, fy, names) {
  const parts = [`Financial year ${fy}`];
  const label = { month: ['Month', monthText], department: ['Department', names.department], service: ['Service', String], project: ['Project', names.project], hod: ['Team Head', names.person], lead: ['Team Lead', names.person], employee: ['Employee', names.person], stage: ['Stage', String] };
  for (const key of FILTER_KEYS) if (filters[key]) parts.push(`${label[key][0]}: ${label[key][1](filters[key])}`);
  return parts.join(' · ');
}
