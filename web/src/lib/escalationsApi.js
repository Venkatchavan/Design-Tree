import { request, toQuery } from './api.js';

// 04 Dec 2026: Escalation Management Module.
export const escalationsApi = {
  meta: () => request('/api/escalations/meta'),
  projects: () => request('/api/escalations/projects'),
  authorities: (params) => request(`/api/escalations/authorities${toQuery(params)}`),
  list: () => request('/api/escalations'),
  get: (id) => request(`/api/escalations/${id}`),
  create: (body) => request('/api/escalations', { method: 'POST', body: JSON.stringify(body) }),
  act: (id, action, body = {}) => request(`/api/escalations/${id}/${action}`, { method: 'POST', body: JSON.stringify(body) }),
};
