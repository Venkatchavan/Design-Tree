import { API_BASE, request, toQuery } from './api.js';

// 15 Dec 2026: QS Head dashboard (structural quantity surveying / BOQ only).
const json = (method, body) => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

async function send(path, method, fields, files) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields ?? {})) if (v !== undefined && v !== '') form.append(k, v);
  for (const f of files ?? []) form.append('files', f);
  const res = await fetch(`${API_BASE}${path}`, { method, credentials: 'include', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.message ?? 'Upload failed.'), { status: res.status });
  return data;
}

async function download(path, fallbackName) {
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
  return true;
}

export const qsHeadApi = {
  meta: () => request('/api/qs-head/meta'),
  dashboard: (filters = {}) => request(`/api/qs-head/dashboard${toQuery(filters)}`),
  pending: (filters = {}) => request(`/api/qs-head/pending${toQuery(filters)}`),
  performance: (filters = {}) => request(`/api/qs-head/performance${toQuery(filters)}`),
  audit: (filters = {}) => request(`/api/qs-head/audit${toQuery(filters)}`),
  detail: (id) => request(`/api/qs-head/allocations/${id}`),
  assign: (id, body) => request(`/api/qs-head/allocations/${id}/assign`, json('POST', body)),
  hold: (id, reason) => request(`/api/qs-head/allocations/${id}/hold`, json('POST', { reason })),
  resume: (id) => request(`/api/qs-head/allocations/${id}/resume`, json('POST', {})),
  complete: (id) => request(`/api/qs-head/allocations/${id}/complete`, json('POST', {})),
  setActivity: (id, key, body) => request(`/api/qs-head/allocations/${id}/activities/${key}`, json('PUT', body)),
  startBoq: (id) => request(`/api/qs-head/allocations/${id}/boq`, json('POST', {})),
  updateBoq: (boqId, body) => request(`/api/qs-head/boq/${boqId}`, json('PUT', body)),
  addBoqFiles: (boqId, category, files) => send(`/api/qs-head/boq/${boqId}/files`, 'POST', { category }, files),
  removeBoqFile: (boqId, fileId) => request(`/api/qs-head/boq/${boqId}/files/${fileId}`, { method: 'DELETE' }),
  submitBoq: (boqId, body = {}) => request(`/api/qs-head/boq/${boqId}/submit`, json('POST', body)),
  tlReview: (boqId, body) => request(`/api/qs-head/boq/${boqId}/tl-review`, json('POST', body)),
  headReview: (boqId, body) => request(`/api/qs-head/boq/${boqId}/head-review`, json('POST', body)),
  compare: (id, from, to) => request(`/api/qs-head/allocations/${id}/compare${toQuery({ from, to })}`),
  revisions: (id) => request(`/api/qs-head/allocations/${id}/revisions`),
  downloadBoq: (boqId, format, name) => download(`/api/qs-head/boq/${boqId}/download${toQuery({ format })}`, `${name}.${format}`),
  addDocument: (id, category, note, files) => send(`/api/qs-head/allocations/${id}/documents`, 'POST', { category, note }, files),
  downloadFile: (id, fileId, name) => download(`/api/qs-head/allocations/${id}/files/${fileId}`, name || 'document'),
  addCoordination: (id, body) => request(`/api/qs-head/allocations/${id}/coordination`, json('POST', body)),
  updateCoordination: (id, cid, fields, files) => send(`/api/qs-head/allocations/${id}/coordination/${cid}`, 'PUT', fields, files),
  addFollowUp: (id, body) => request(`/api/qs-head/allocations/${id}/follow-ups`, json('POST', body)),
  updateFollowUp: (id, fid, body) => request(`/api/qs-head/allocations/${id}/follow-ups/${fid}`, json('PUT', body)),
  escalate: (id, body) => request(`/api/qs-head/allocations/${id}/escalate`, json('POST', body)),
  resolveEscalation: (id, eid, resolution) => request(`/api/qs-head/allocations/${id}/escalations/${eid}/resolve`, json('POST', { resolution })),
};
