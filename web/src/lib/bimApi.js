import { API_BASE, request, toQuery } from './api.js';

// BIM Team Lead dashboard API (/api/bim-tl).
const BASE = '/api/bim-tl';
const post = (path, body = {}) => request(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) });
const put = (path, body = {}) => request(`${BASE}${path}`, { method: 'PUT', body: JSON.stringify(body) });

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

// Saves a file from an authenticated GET (stored BIM files, PDF reports).
export async function downloadBim(path, fallbackName = 'file') {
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

export const bimApi = {
  meta: () => request(`${BASE}/meta`),
  dashboard: (f = {}) => request(`${BASE}/dashboard${toQuery(f)}`),
  card: (key, f = {}) => request(`${BASE}/cards/${key}${toQuery(f)}`),
  pool: (all = false) => request(`${BASE}/projects/pool${toQuery({ all: all ? 1 : '' })}`),
  allocations: (f = {}) => request(`${BASE}/allocations${toQuery(f)}`),
  allocation: (id) => request(`${BASE}/allocations/${id}`),
  allocate: (body) => post('/allocations', body),
  updateAllocation: (id, body) => put(`/allocations/${id}`, body),
  allocationStatus: (id, body) => post(`/allocations/${id}/status`, body),
  cancelAllocation: (id, note) => post(`/allocations/${id}/cancel`, { note }),
  workload: () => request(`${BASE}/workload`),

  tasks: (f = {}) => request(`${BASE}/tasks${toQuery(f)}`),
  task: (id) => request(`${BASE}/tasks/${id}`),
  createTask: (body) => post('/tasks', body),
  updateTask: (id, body) => put(`/tasks/${id}`, body),
  reassignTask: (id, body) => post(`/tasks/${id}/reassign`, body),
  taskStatus: (id, body) => post(`/tasks/${id}/status`, body),
  taskFollowUp: (id, body) => post(`/tasks/${id}/follow-up`, body),
  attach: (id, files) => send(`/tasks/${id}/attachments`, formOf({}, files, 'files')),

  reviews: (f = {}) => request(`${BASE}/reviews${toQuery(f)}`),
  startReview: (id) => post(`/tasks/${id}/review/start`),
  approve: (id, body) => post(`/tasks/${id}/review/approve`, body),
  returnModel: (id, body) => post(`/tasks/${id}/review/return`, body),
  forward: (id, body) => post(`/tasks/${id}/review/forward`, body),
  stageResult: (id, body) => post(`/tasks/${id}/review/stage-result`, body),
  finalize: (id, body) => post(`/tasks/${id}/review/final`, body),

  issues: (f = {}) => request(`${BASE}/issues${toQuery(f)}`),
  issue: (id) => request(`${BASE}/issues/${id}`),
  createIssue: (body) => post('/issues', body),
  assignIssue: (id, body) => post(`/issues/${id}/assign`, body),
  issueStatus: (id, body) => post(`/issues/${id}/status`, body),
  commentIssue: (id, note) => post(`/issues/${id}/comment`, { note }),
  issueFiles: (id, kind, files) => send(`/issues/${id}/files${toQuery({ kind })}`, formOf({}, files, 'files')),

  files: (f = {}) => request(`${BASE}/files${toQuery(f)}`),
  fileVersions: (id) => request(`${BASE}/files/${id}/versions`),
  uploadFile: (fields, file) => send('/files', formOf(fields, [file], 'file')),
  approveFile: (id) => post(`/files/${id}/approve`),
  downloadFile: (id, name) => downloadBim(`${BASE}/files/${id}/download`, name),
  downloadStored: (stored, name) => downloadBim(`${BASE}/download/${stored}`, name),

  followUps: (f = {}) => request(`${BASE}/follow-ups${toQuery(f)}`),
  performance: (f = {}) => request(`${BASE}/performance${toQuery(f)}`),
  escalate: (body) => post('/escalate', body),
  escalations: () => request(`${BASE}/escalations`),
  audit: (f = {}) => request(`${BASE}/audit${toQuery(f)}`),
  report: (type, f = {}) => downloadBim(`${BASE}/reports/${type}${toQuery(f)}`, `bim-${type}.pdf`),
};
