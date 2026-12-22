import { request, toQuery } from './api.js';

// 22 Dec 2026: Project Area & SFT client. Projects are always id strings.
export const areaApi = {
  state: () => request('/api/area/state'),
  saveConfig: (project, body) => request(`/api/area/config/${project}`, { method: 'PUT', body: JSON.stringify(body) }),
  createEntry: (body) => request('/api/area/entries', { method: 'POST', body: JSON.stringify(body) }),
  updateEntry: (id, body) => request(`/api/area/entries/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteEntry: (id) => request(`/api/area/entries/${id}`, { method: 'DELETE' }),
  authoriseException: (id, body = {}) => request(`/api/area/entries/${id}/exception`, { method: 'POST', body: JSON.stringify(body) }),
  submit: (body) => request('/api/area/submissions/submit', { method: 'POST', body: JSON.stringify(body) }),
  approve: (body) => request('/api/area/submissions/approve', { method: 'POST', body: JSON.stringify(body) }),
  returnSubmission: (body) => request('/api/area/submissions/return', { method: 'POST', body: JSON.stringify(body) }),
  reopen: (body) => request('/api/area/submissions/reopen', { method: 'POST', body: JSON.stringify(body) }),
  createRequest: (body) => request('/api/area/requests', { method: 'POST', body: JSON.stringify(body) }),
  decideRequest: (id, body) => request(`/api/area/requests/${id}/decide`, { method: 'POST', body: JSON.stringify(body) }),
  previousArea: (params) => request(`/api/area/previous-area${toQuery(params)}`),
  createVariation: (body) => request('/api/area/variations', { method: 'POST', body: JSON.stringify(body) }),
  updateVariation: (id, body) => request(`/api/area/variations/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
};
