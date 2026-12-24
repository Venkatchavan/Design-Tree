import { API_BASE, request, toQuery } from './api.js';

// 24 Dec 2026: Finance & Management Dashboard API (/api/finance-dash).
const BASE = '/api/finance-dash';
const send = (method) => (path, body = {}) => request(`${BASE}${path}`, { method, body: JSON.stringify(body) });
const post = send('POST');
const put = send('PUT');
const del = send('DELETE');

// The server takes one file per request.
async function upload(path, files) {
  let data = null;
  for (const file of files) {
    const body = new FormData();
    body.append('file', file);
    const res = await fetch(`${API_BASE}${BASE}${path}`, { method: 'POST', credentials: 'include', body });
    data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message ?? `${file.name} could not be uploaded. Try again with a smaller file.`);
  }
  return data;
}

export const financeDashApi = {
  data: (fy) => request(`${BASE}/data${toQuery({ fy })}`),
  audit: (params = {}) => request(`${BASE}/audit${toQuery(params)}`),
  sync: () => post('/sync'),

  adjust: (body) => post('/adjust', body),
  // `id` is one adjustment, or a record id to switch off all of that record's changes.
  revert: (id, body) => post(`/adjust/${encodeURIComponent(id)}/revert`, body),

  addExpense: (body) => post('/expenses', body),
  updateExpense: (id, body) => put(`/expenses/${id}`, body),
  deleteExpense: (id, body) => del(`/expenses/${id}`, body),
  saveGrid: (body) => put('/expenses/grid', body),
  expenseFiles: (id) => request(`${BASE}/expenses/${id}/files`),
  addExpenseFiles: (id, files) => upload(`/expenses/${id}/files`, files),
  deleteExpenseFile: (id, fileId) => del(`/expenses/${id}/files/${fileId}`),
  fileUrl: (id, fileId) => `${API_BASE}${BASE}/expenses/${id}/files/${fileId}`,

  saveMasters: (body) => put('/masters', body),
  saveParams: (body) => put('/params', body),
  resetParams: (body) => post('/params/reset', body),
  saveRoles: (body) => put('/roles', body),
  saveSnapshot: (body) => post('/snapshots', body),

  importPreview: (body) => post('/import/preview', body),
  importConfirm: (body) => post('/import/confirm', body),
};
