import { useState } from 'react';
import { Field } from './FinBits.jsx';
import { fyChoices } from './finFormat.js';

const LABELS = { month: 'Month', department: 'Department', service: 'Service', project: 'Project name', hod: 'Team head', lead: 'Team lead', employee: 'Employee', stage: 'Project stage' };
const ORDER = ['month', 'department', 'service', 'project', 'jobNo', 'hod', 'lead', 'employee', 'stage'];

export default function FilterBar({ fy, filters, options, names, locked, onFy, onChange, onClear }) {
  const [open, setOpen] = useState(false);
  const count = Object.entries(filters).filter(([k, v]) => v && !(locked && k === 'department')).length;
  // Project No. is the same choice as Project name, listed by job number.
  const jobs = (options?.project ?? [])
    .map((o) => ({ value: o.value, label: names?.jobNo(o.value) }))
    .filter((o) => o.label && o.label !== '—')
    .sort((a, b) => a.label.localeCompare(b.label, 'en-IN', { numeric: true }));
  return (
    <div className={`fin-filters${open ? '' : ' closed'}`} role="search" aria-label="Filters">
      <div className="fin-row between">
        <button type="button" className="approve-btn fin-filter-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>Filters{count ? ` (${count})` : ''}</button>
      </div>
      <div className="fin-filter-grid">
        <Field label="Financial year">
          <select className="filter-select" value={fy} onChange={(e) => onFy(e.target.value)}>
            {fyChoices(fy).map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </Field>
        {ORDER.map((key) => {
          const filterKey = key === 'jobNo' ? 'project' : key;
          const list = key === 'jobNo' ? jobs : options?.[key] ?? [];
          return (
            <Field key={key} label={key === 'jobNo' ? 'Project no.' : LABELS[key]}>
              <select className="filter-select" value={filters[filterKey]} disabled={locked && key === 'department'} onChange={(e) => onChange(filterKey, e.target.value)}>
                {!(locked && key === 'department') && <option value="">All</option>}
                {filters[filterKey] && !list.some((o) => o.value === filters[filterKey]) && <option value={filters[filterKey]}>{key === 'department' ? names?.department(filters[filterKey]) : filters[filterKey]}</option>}
                {list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
          );
        })}
        <button type="button" className="approve-btn" disabled={!count} onClick={onClear}>Clear filters</button>
      </div>
    </div>
  );
}
