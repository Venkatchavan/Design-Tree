import { API_BASE, request, toQuery } from './api.js';

// BIM Engineer dashboard API (/api/bim-engineer). Every call is limited to the login's own records.
const BASE = '/api/bim-engineer';
const post = (path, body = {}) => request(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) });

async function send(path, form) {
  const res = await fetch(`${API_BASE}${BASE}${path}`, { method: 'POST', credentials: 'include', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message ?? (res.status === 413 ? 'The file is too large.' : 'Upload failed.'));
    err.status = res.status;
    throw err;
  }
  return data;
}
function formOf(fields, files, field) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields ?? {})) if (v !== undefined && v !== null && v !== '') form.append(k, v);
  for (const file of files ?? []) form.append(field, file);
  return form;
}

export async function downloadBimEngineer(path, fallbackName = 'file') {
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message ?? 'Download failed.');
  }
  const blob = await res.blob();
  const name = (res.headers.get('content-disposition') ?? '').match(/filename="?([^";]+)"?/i)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const bimEngineerApi = {
  meta: () => request(`${BASE}/meta`),
  dashboard: (f = {}) => request(`${BASE}/dashboard${toQuery(f)}`),
  card: (key, f = {}) => request(`${BASE}/cards/${key}${toQuery(f)}`),

  projects: (f = {}) => request(`${BASE}/projects${toQuery(f)}`),
  project: (id) => request(`${BASE}/projects/${id}`),

  tasks: (f = {}) => request(`${BASE}/tasks${toQuery(f)}`),
  task: (id) => request(`${BASE}/tasks/${id}`),
  addUpdate: (id, fields, files) => send(`/tasks/${id}/updates`, formOf(fields, files, 'files')),
  taskStatus: (id, body) => post(`/tasks/${id}/status`, body),
  submit: (id, fields, { modelFile, ifcFile, supportingDrawings = [] }) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields ?? {})) if (v !== undefined && v !== null && v !== '') form.append(k, v);
    if (modelFile) form.append('modelFile', modelFile);
    if (ifcFile) form.append('ifcFile', ifcFile);
    for (const file of supportingDrawings) form.append('supportingDrawings', file);
    return send(`/tasks/${id}/submit`, form);
  },

  issues: (f = {}) => request(`${BASE}/issues${toQuery(f)}`),
  issue: (id) => request(`${BASE}/issues/${id}`),
  createIssue: (body) => post('/issues', body),
  issueStatus: (id, body) => post(`/issues/${id}/status`, body),
  issueFiles: (id, kind, files) => send(`/issues/${id}/files${toQuery({ kind })}`, formOf({}, files, 'files')),

  files: (f = {}) => request(`${BASE}/files${toQuery(f)}`),
  fileVersions: (id) => request(`${BASE}/files/${id}/versions`),
  downloadFile: (id, name) => downloadBimEngineer(`${BASE}/files/${id}/download`, name),
  downloadStored: (stored, name) => downloadBimEngineer(`${BASE}/download/${stored}`, name),

  followUps: (f = {}) => request(`${BASE}/follow-ups${toQuery(f)}`),
  performance: () => request(`${BASE}/performance`),
  dailyLog: (f = {}) => request(`${BASE}/daily-log${toQuery(f)}`),
};
