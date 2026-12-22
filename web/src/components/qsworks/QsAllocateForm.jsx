// 22 Dec 2026: "Allocate a DT-MIS project for BOQ" (spec 5.3), used by the TL page and the dashboard.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { qsWorksApi } from '../../lib/qsWorksApi.js';
import { PRIORITIES } from '../../lib/qsWorkRules.js';
import { DtTag, ErrorLine } from './QsWorksCommon.jsx';
import { addDays, todayKey, useQsAction } from './qsWorksUtil.js';

const blank = (project = '') => ({ project, stage: '', requiredBy: addDays(todayKey(), 21), priority: 'Medium', scope: '' });

export default function QsAllocateForm({ stages, preselect = '', onSent, onCancel }) {
  const [form, setForm] = useState(() => blank(preselect));
  const projectsQ = useQuery({ queryKey: ['qs-works', 'allocatable-projects'], queryFn: qsWorksApi.allocatableProjects });
  const projects = projectsQ.data?.items ?? [];
  const picked = projects.find((p) => p._id === form.project);
  // The project's DT-MIS stage is filled in; the TL may change it.
  const stage = form.stage || picked?.stage || '';
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = useQsAction(
    () => qsWorksApi.createRequest({
      project: form.project,
      stage,
      requiredBy: form.requiredBy,
      priority: form.priority,
      ...(form.scope.trim() ? { scope: form.scope.trim() } : {}),
    }),
    { onDone: (r) => { setForm(blank()); onSent?.(r.item); } },
  );
  const ready = picked && stage && form.requiredBy;
  const readOnly = (id, label, value) => (
    <div className="form-row">
      <label className="form-label" htmlFor={`qsw-alloc-${id}`}>{label}</label>
      <input id={`qsw-alloc-${id}`} className="form-input" readOnly tabIndex={-1} value={value ?? ''} />
    </div>
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }} noValidate>
      <div className="form-row">
        <label className="form-label" htmlFor="qsw-alloc-project">DT-MIS project *</label>
        <select id="qsw-alloc-project" className="filter-select qsw-full" value={picked ? form.project : ''} onChange={(e) => setForm((f) => ({ ...f, project: e.target.value, stage: '' }))}>
          <option value="">{projectsQ.isLoading ? 'Loading…' : projects.length ? 'Select project' : 'No project without an open BOQ request'}</option>
          {projects.map((p) => <option key={p._id} value={p._id}>{p.code ? `${p.code} – ${p.name}` : p.name}</option>)}
        </select>
      </div>
      {preselect && form.project === preselect && projectsQ.data && !picked && (
        <div className="qsw-note">This project already has an open BOQ request, or it is not in your project list.</div>
      )}
      <div className="field-grid">
        {readOnly('code', 'Project code', picked?.code)}
        {readOnly('wo', 'Work order', picked?.workOrderNo)}
        {readOnly('branch', 'Branch', picked?.branch)}
        {readOnly('client', 'Client', picked?.client)}
        <div className="form-row">
          <label className="form-label" htmlFor="qsw-alloc-stage">Design stage *</label>
          <select id="qsw-alloc-stage" className="filter-select qsw-full" value={stage} onChange={(e) => set('stage', e.target.value)}>
            <option value="">Select stage</option>
            {(stages ?? []).map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="qsw-alloc-required">BOQ required by *</label>
          <input id="qsw-alloc-required" type="date" className="form-input" min={todayKey()} value={form.requiredBy} onChange={(e) => set('requiredBy', e.target.value)} />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="qsw-alloc-priority">Priority</label>
          <select id="qsw-alloc-priority" className="filter-select qsw-full" value={form.priority} onChange={(e) => set('priority', e.target.value)}>
            {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
          </select>
        </div>
      </div>
      <div className="form-row">
        <label className="form-label" htmlFor="qsw-alloc-scope">Scope of BOQ / instructions to QS</label>
        <textarea id="qsw-alloc-scope" className="form-input" rows={3} maxLength={4000} value={form.scope}
          placeholder="e.g. Structural BOQ for GFC set R1 – substructure & superstructure" onChange={(e) => set('scope', e.target.value)} />
      </div>
      <ErrorLine error={projectsQ.error || save.error} />
      <div className="qsw-row">
        <button type="submit" className="btn-primary" disabled={!ready || save.isPending}>{save.isPending ? 'Sending…' : 'Send to QS team'}</button>
        {onCancel && <button type="button" className="approve-btn" onClick={onCancel}>Cancel</button>}
      </div>
      <p className="qsw-sub"><DtTag /> Code, work order, branch, stage and client are taken from the project record in DT-MIS.</p>
    </form>
  );
}
