// 19 Dec 2026: S38 — the project SPOC logs a revision requested by the architect.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Panel from './Panel.jsx';
import { revisionsApi } from '../lib/workApi.js';
import { PROCESS_STAGES } from '../lib/processManual.js';
import { committedServiceNames } from '../lib/services.js';
import { ALL_SERVICE_NAMES } from '../lib/allServices.js';

export default function SpocArchitectRevisionEntry({ projectId, project }) {
  const queryClient = useQueryClient();
  const [stage, setStage] = useState('');
  const [drawing, setDrawing] = useState('');
  const [revNo, setRevNo] = useState('');
  const [service, setService] = useState('');
  const [resubmissionDue, setResubmissionDue] = useState('');
  const [details, setDetails] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const create = useMutation({
    mutationFn: (body) => revisionsApi.create(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-revisions', projectId] });
      queryClient.invalidateQueries({ queryKey: ['revisions'] });
      setErr('');
      setDone(true);
      setStage(''); setDrawing(''); setRevNo(''); setService(''); setResubmissionDue(''); setDetails('');
    },
    onError: (e) => { setDone(false); setErr(e.message); },
  });
  // 21 Dec 2026: all services are listed, whatever the project has saved.
  const services = [...new Set([...ALL_SERVICE_NAMES, ...committedServiceNames(project)])];
  function submit(e) {
    e.preventDefault();
    setErr(''); setDone(false);
    if (!stage) return setErr('Select the stage.');
    if (!drawing.trim()) return setErr('Enter the drawing / deliverable being revised.');
    if (!details.trim()) return setErr('Details are required.');
    create.mutate({
      project: String(projectId),
      raisedBy: 'Architect',
      stage,
      drawing: drawing.trim(),
      revNo: revNo.trim() || undefined,
      service: service || undefined,
      resubmissionDue: resubmissionDue || undefined,
      details: details.trim(),
      priority: 'Normal',
    });
  }
  return (
    <Panel title="Architect revision entry" sub="Log a revision requested by the architect. It is added to the Revision log and the concerned people are notified automatically.">
      <form onSubmit={submit}>
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label" htmlFor="arch-rev-stage">Stage *</label>
            <select id="arch-rev-stage" className="filter-select" style={{ width: '100%' }} value={stage} onChange={(e) => setStage(e.target.value)}>
              <option value="">Select stage</option>
              {PROCESS_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="arch-rev-drawing">Drawing / deliverable *</label>
            <input id="arch-rev-drawing" className="form-input" value={drawing} onChange={(e) => setDrawing(e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="arch-rev-no">Revision no.</label>
            <input id="arch-rev-no" className="form-input" value={revNo} onChange={(e) => setRevNo(e.target.value)} />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="arch-rev-service">Service</label>
            <select id="arch-rev-service" className="filter-select" style={{ width: '100%' }} value={service} onChange={(e) => setService(e.target.value)}>
              <option value="">All project services</option>
              {services.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="arch-rev-due">Resubmission due</label>
            <input id="arch-rev-due" type="date" className="form-input" value={resubmissionDue} onChange={(e) => setResubmissionDue(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="arch-rev-details">Details *</label>
          <textarea id="arch-rev-details" className="form-input" value={details} onChange={(e) => setDetails(e.target.value)} />
        </div>
        {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
        {done && <p role="status" style={{ fontSize: 13 }}>Architect revision logged.</p>}
        <button type="submit" className="btn-primary" disabled={create.isPending}>
          {create.isPending ? 'Saving…' : 'Log architect revision'}
        </button>
      </form>
    </Panel>
  );
}
