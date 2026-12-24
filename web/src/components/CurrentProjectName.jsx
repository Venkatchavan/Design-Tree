import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { projectDirectoryApi } from '../lib/projectDirectoryApi.js';
import Panel from './Panel.jsx';

// 24 Dec 2026: the SPOC records the name the project goes by now. It is kept beside the
// Salesforce name (never replaces it) and is used in the Project Directory and its Excel.
function Form({ projectId, project }) {
  const qc = useQueryClient();
  const [name, setName] = useState(project.currentName ?? '');
  const [email, setEmail] = useState(project.commonEmail ?? '');
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => projectDirectoryApi.saveCurrentName(projectId, { currentName: name.trim(), commonEmail: email.trim() }),
    onSuccess: () => { setSaved(true); return qc.invalidateQueries({ queryKey: ['project-directory', projectId] }); },
  });
  const dirty = name.trim() !== (project.currentName ?? '') || email.trim() !== (project.commonEmail ?? '');
  const change = (set) => (e) => { set(e.target.value); setSaved(false); save.reset(); };
  return (
    <Panel title="Current project name" sub="Shown in the project directory and on its Excel download. The original project name stays as it is.">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="field-grid">
          <div className="form-row">
            <label className="form-label" htmlFor="current-project-name">Current project name</label>
            <input id="current-project-name" className="form-input" maxLength={300} placeholder={project.name} value={name} onChange={change(setName)} />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="common-project-email">Common project email ID</label>
            <input id="common-project-email" type="email" className="form-input" maxLength={200} placeholder="e.g. pvrlakshya@designtreeconsultants.com" value={email} onChange={change(setEmail)} />
          </div>
        </div>
        {save.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{save.error.message}</div>}
        <button type="submit" className="btn-primary" disabled={!dirty || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
        {saved && !dirty && <span role="status" style={{ marginLeft: 10, fontSize: 13, color: 'var(--ink-muted)' }}>Saved.</span>}
      </form>
    </Panel>
  );
}

export default function CurrentProjectName({ projectId }) {
  const dir = useQuery({ queryKey: ['project-directory', projectId], queryFn: () => projectDirectoryApi.get(projectId), enabled: !!projectId });
  return dir.data ? <Form key={projectId} projectId={projectId} project={dir.data.project} /> : null;
}
