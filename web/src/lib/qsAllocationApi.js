import { request } from './api.js';

// 04 Dec 2026: Structural → QS allocation.
export const qsAllocationApi = {
  meta: () => request('/api/qs-allocations/meta'),
  projects: () => request('/api/qs-allocations/projects'),
  byProject: (projectId) => request(`/api/qs-allocations/project/${projectId}`),
  list: () => request('/api/qs-allocations'),
  create: (body) => request('/api/qs-allocations', { method: 'POST', body: JSON.stringify(body) }),
  setStatus: (id, body) => request(`/api/qs-allocations/${id}/status`, { method: 'POST', body: JSON.stringify(body) }),
  setTeam: (id, members) => request(`/api/qs-allocations/${id}/team`, { method: 'PUT', body: JSON.stringify({ members }) }),
  cancel: (id, note) => request(`/api/qs-allocations/${id}/cancel`, { method: 'POST', body: JSON.stringify({ note }) }),
  note: (id, note) => request(`/api/qs-allocations/${id}/note`, { method: 'POST', body: JSON.stringify({ note }) }),
};
