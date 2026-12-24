import { useState } from 'react';
import ErrorLine from '../qs/ErrorLine.jsx';
import Panel from '../Panel.jsx';
import { areaApi } from '../../lib/areaApi.js';
import { ConfigForm } from './AreaConfigTab.jsx';
import { useAreaMutation } from './areaHooks.js';

// 24 Dec 2026: a Team Lead opens a project for area entry without waiting for Admin to set it up:
// choose the project, enter its towers and floors if nobody has, then enter the area.
export default function AreaStartPanel({ ctx, onStarted, onClose }) {
  const choices = ctx.state.startable ?? [];
  const [project, setProject] = useState('');
  const picked = choices.find((p) => p._id === project);
  const done = () => onStarted(project);
  const join = useAreaMutation(() => areaApi.saveConfig(project, {}), done);
  return (
    <Panel title="Enter area for a project" sub={`Choose the project. You enter ${ctx.access.dept} area for Tender and GFC; Admin enters Concept Design.`}
      actions={onClose && <button type="button" className="approve-btn" onClick={onClose}>Close</button>}>
      <div className="form-row" style={{ maxWidth: 560 }}>
        <label className="form-label" htmlFor="area-start-project">Project</label>
        <select id="area-start-project" className="filter-select" style={{ width: '100%' }} value={project} onChange={(e) => { setProject(e.target.value); join.reset(); }}>
          <option value="">Select project</option>
          {choices.map((p) => <option key={p._id} value={p._id}>{[p.name, p.code].filter(Boolean).join(' · ')}</option>)}
        </select>
      </div>
      {!choices.length && <p className="pas-muted pas-para">No projects of your branch are left to open. Ask Admin if a project is missing.</p>}
      {picked?.configured && (
        <>
          <p className="pas-muted pas-para">The towers and floors of this project are already set up.</p>
          <ErrorLine error={join.error} />
          <button type="button" className="btn-primary" disabled={join.isPending} onClick={() => join.mutate()}>{join.isPending ? 'Opening…' : 'Enter area'}</button>
        </>
      )}
      {picked && !picked.configured && <ConfigForm key={project} ctx={ctx} project={project} config={{ stageReached: 'TD' }} lead onSaved={done} />}
    </Panel>
  );
}
