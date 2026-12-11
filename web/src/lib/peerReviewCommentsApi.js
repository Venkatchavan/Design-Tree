import { request, toQuery } from './api.js';

// 09 Dec 2026: Peer Review Comments & Follow-up (mounted under /api/spoc).
const base = '/api/spoc/peer-review-comments';

export const peerReviewCommentsApi = {
  // params: { project, service, tab, status }
  list: (params = {}) => request(`${base}${toQuery(params)}`),
  // The project's PTL / TL / Sr TL / ATD for a service.
  assignees: (params = {}) => request(`${base}/assignees${toQuery(params)}`),
  create: (body) => request(base, { method: 'POST', body: JSON.stringify(body) }),
  update: (id, body) => request(`${base}/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  respond: (id, body) => request(`${base}/${id}/respond`, { method: 'POST', body: JSON.stringify(body) }),
};
