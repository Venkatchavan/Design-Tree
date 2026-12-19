import { API_BASE, request, toQuery } from './api.js';

// 15 Dec 2026: QA/QC Log work and the QA/QC Team Lead dashboard.
const json = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });

async function send(path, fields, files = {}) {
  const form = new FormData();
  for (const [name, list] of Object.entries(files)) for (const f of list) form.append(name, f);
  for (const [k, v] of Object.entries(fields ?? {})) if (v !== undefined && v !== null && v !== '') form.append(k, v);
  const res = await fetch(`${API_BASE}${path}`, { method: 'POST', credentials: 'include', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message ?? 'Upload failed.');
    err.status = res.status;
    throw err;
  }
  return data;
}

export const qaqcApi = {
  meta: () => request('/api/qaqc/meta'),
  // Engineer (Log work)
  myProjects: () => request('/api/qaqc/my/projects'),
  myVisits: (params = {}) => request(`/api/qaqc/my/visits${toQuery(params)}`),
  createVisit: (body) => request('/api/qaqc/my/visits', json('POST', body)),
  updateVisit: (id, body) => request(`/api/qaqc/my/visits/${id}`, json('PATCH', body)),
  uploadVisitFiles: (id, { photos = [], reports = [] }) => send(`/api/qaqc/my/visits/${id}/files`, {}, { photos, reports }),
  // 19 Dec 2026: photos of the discrepancy ticked on the visit form.
  uploadDiscrepancyPhotos: (id, files) => send(`/api/qaqc/my/visits/${id}/discrepancy-photos`, {}, { files }),
  removeVisitFile: (id, file) => request(`/api/qaqc/my/visits/${id}/files${toQuery({ file })}`, { method: 'DELETE' }),
  submitVisit: (id) => request(`/api/qaqc/my/visits/${id}/submit`, json('POST')),
  myFollowUps: (params = {}) => request(`/api/qaqc/my/follow-ups${toQuery(params)}`),
  myObservations: () => request('/api/qaqc/my/observations'),
  followUp: (id, body) => request(`/api/qaqc/visits/${id}/follow-up`, json('POST', body)),
  raiseObservation: (body) => request('/api/qaqc/observations', json('POST', body)),
  progress: (id, body) => request(`/api/qaqc/observations/${id}/progress`, json('POST', body)),
  addEvidence: (id, files, note) => send(`/api/qaqc/observations/${id}/evidence`, { note }, { files }),
  visit: (id) => request(`/api/qaqc/visits/${id}`),
  // Team Lead
  dashboard: () => request('/api/qaqc/dashboard'),
  card: (key) => request(`/api/qaqc/dashboard/${key}`),
  allocations: (params = {}) => request(`/api/qaqc/allocations${toQuery(params)}`),
  unallocated: (params = {}) => request(`/api/qaqc/allocations/unallocated${toQuery(params)}`),
  allocate: (body) => request('/api/qaqc/allocations', json('POST', body)),
  updateAllocation: (id, body) => request(`/api/qaqc/allocations/${id}`, json('PUT', body)),
  visits: (params = {}) => request(`/api/qaqc/visits${toQuery(params)}`),
  approvals: (params = {}) => request(`/api/qaqc/approvals${toQuery(params)}`),
  review: (id, body) => request(`/api/qaqc/visits/${id}/review`, json('POST', body)),
  observations: (params = {}) => request(`/api/qaqc/observations${toQuery(params)}`),
  observationAction: (id, body) => request(`/api/qaqc/observations/${id}/action`, json('POST', body)),
  followUps: (params = {}) => request(`/api/qaqc/follow-ups${toQuery(params)}`),
  performance: (params = {}) => request(`/api/qaqc/performance${toQuery(params)}`),
  reportJson: (type, params = {}) => request(`/api/qaqc/reports/${type}${toQuery(params)}`),
  // QA/QC Specifications Head
  forwarded: (params = {}) => request(`/api/qaqc/forwarded${toQuery(params)}`),
  headReview: (id, body) => request(`/api/qaqc/visits/${id}/head-review`, json('POST', body)),
};

// Plain anchors carry the HttpOnly cookie, like the other download links.
export const qaqcFileUrl = (stored) => `${API_BASE}/api/qaqc/files/${stored}`;
export const qaqcReportUrl = (type, format, params = {}) => `${API_BASE}/api/qaqc/reports/${type}${toQuery({ ...params, format })}`;
