import { request, toQuery } from './api.js';

// 22 Dec 2026: QS works v1.0 (QS Head Dashboard + My QS Works).
const post = (path, body = {}) => request(path, { method: 'POST', body: JSON.stringify(body) });
const put = (path, body) => request(path, { method: 'PUT', body: JSON.stringify(body) });
const del = (path, body = {}) => request(path, { method: 'DELETE', body: JSON.stringify(body) });

export const qsWorksApi = {
  meta: () => request('/api/qs-works/meta'),
  allocatableProjects: () => request('/api/qs-works/allocatable-projects'),
  createRequest: (body) => post('/api/qs-works/requests', body),
  overview: (params = {}) => request(`/api/qs-works/overview${toQuery(params)}`),
  requestDetail: (id) => request(`/api/qs-works/requests/${id}`),
  settings: (id, body) => put(`/api/qs-works/requests/${id}/settings`, body),
  hold: (id, reason) => post(`/api/qs-works/requests/${id}/hold`, { reason }),
  resume: (id) => post(`/api/qs-works/requests/${id}/resume`),
  returnToTl: (id, note) => post(`/api/qs-works/requests/${id}/return`, { note }),
  acknowledge: (id) => post(`/api/qs-works/requests/${id}/acknowledge`),
  escalate: (id, body) => post(`/api/qs-works/requests/${id}/escalate`, body),
  deleteRequest: (id, reason) => del(`/api/qs-works/requests/${id}`, { reason }),
  allot: (body) => put('/api/qs-works/items/allot', body),
  approve: (itemId) => post(`/api/qs-works/items/${itemId}/approve`),
  revise: (itemId, remarks) => post(`/api/qs-works/items/${itemId}/revise`, { remarks }),
  reopen: (itemId, remarks) => post(`/api/qs-works/items/${itemId}/reopen`, { remarks }),
  itemMessage: (itemId, text) => post(`/api/qs-works/items/${itemId}/message`, { text }),
  checks: (params = {}) => request(`/api/qs-works/checks${toQuery(params)}`),
  pending: (params = {}) => request(`/api/qs-works/pending${toQuery(params)}`),
  addFollowUp: (id, body) => post(`/api/qs-works/requests/${id}/follow-ups`, body),
  updateFollowUp: (id, fid, body) => put(`/api/qs-works/requests/${id}/follow-ups/${fid}`, body),
  addQuery: (id, body) => post(`/api/qs-works/requests/${id}/queries`, body),
  respondQuery: (id, qid, response) => post(`/api/qs-works/requests/${id}/queries/${qid}/respond`, { response }),
  closeQuery: (id, qid) => post(`/api/qs-works/requests/${id}/queries/${qid}/close`),
  addDocument: (id, body) => post(`/api/qs-works/requests/${id}/documents`, body),
  deleteDocument: (id, did) => del(`/api/qs-works/requests/${id}/documents/${did}`),
  addComment: (id, text) => post(`/api/qs-works/requests/${id}/comments`, { text }),
  coordination: (params = {}) => request(`/api/qs-works/coordination${toQuery(params)}`),
  performance: (params = {}) => request(`/api/qs-works/performance${toQuery(params)}`),
  activity: (params = {}) => request(`/api/qs-works/activity${toQuery(params)}`),

  myWorks: (params = {}) => request(`/api/qs-works/my/works${toQuery(params)}`),
  myWork: (itemId) => request(`/api/qs-works/my/works/${itemId}`),
  startWork: (itemId) => post(`/api/qs-works/my/works/${itemId}/start`),
  logWork: (itemId, body) => post(`/api/qs-works/my/works/${itemId}/log`, body),
  submitWork: (itemId, body) => post(`/api/qs-works/my/works/${itemId}/submit`, body),
  resubmitWork: (itemId, body) => post(`/api/qs-works/my/works/${itemId}/resubmit`, body),
  reportDelay: (itemId, body) => post(`/api/qs-works/my/works/${itemId}/delay`, body),
  messageHead: (itemId, text) => post(`/api/qs-works/my/works/${itemId}/message`, { text }),
  myProjects: (params = {}) => request(`/api/qs-works/my/projects${toQuery(params)}`),
  myTimesheet: (params = {}) => request(`/api/qs-works/my/timesheet${toQuery(params)}`),
  updateTimesheet: (id, body) => put(`/api/qs-works/my/timesheet/${id}`, body),
  myNotifications: (params = {}) => request(`/api/qs-works/my/notifications${toQuery(params)}`),
  myPerformance: (params = {}) => request(`/api/qs-works/my/performance${toQuery(params)}`),
};
