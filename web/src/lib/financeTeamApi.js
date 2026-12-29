import { API_BASE, request, toQuery } from './api.js';

// 24 Dec 2026: Purchase Order Management and Travel, Bills & Reimbursements.
// `kind` is one of 'po', 'trips', 'claims', 'client-claims'.
const BASE = '/api/finance-team';
const send = (method, path, body = {}) => request(`${BASE}${path}`, { method, body: JSON.stringify(body) });

export const financeTeamApi = {
  meta: () => request(`${BASE}/meta`),
  list: (kind) => request(`${BASE}/${kind}`),
  create: (kind, body) => send('POST', `/${kind}`, body),
  update: (kind, id, body) => send('PUT', `/${kind}/${id}`, body),
  // Rows read from an Excel file: { fileName, dryRun, rows: [{ row, values }] } -> { results, imported }.
  importRows: (kind, body) => send('POST', `/${kind}/import`, body),
  decide: (kind, id, body) => send('POST', `/${kind}/${id}/decision`, body),
  verify: (id, body) => send('POST', `/trips/${id}/verify`, body),
  complete: (id, body) => send('POST', `/po/${id}/complete`, body),
  travelBookings: () => request(`${BASE}/travel-bookings`),
  log: (tab) => request(`${BASE}/log${toQuery({ tab })}`),
  settings: () => request(`${BASE}/settings`),
  saveSettings: (body) => send('PUT', '/settings', body),
  searchLogins: (q) => request(`${BASE}/settings/users${toQuery({ q })}`),
  downloadCheck: (area) => request(`${BASE}/download-check${toQuery({ area })}`),
  removeFile: (kind, id, fileId) => send('DELETE', `/${kind}/${id}/files/${fileId}`),
  fileUrl: (kind, id, fileId) => `${API_BASE}${BASE}/${kind}/${id}/files/${fileId}`,
  async upload(kind, id, files) {
    const form = new FormData();
    for (const file of files) form.append('files', file);
    const res = await fetch(`${API_BASE}${BASE}/${kind}/${id}/files`, { method: 'POST', credentials: 'include', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.message ?? 'The upload failed. Try again.'), { status: res.status });
    return data;
  },
};
