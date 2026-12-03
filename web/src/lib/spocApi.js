import { request, toQuery } from './api.js';

export const spocApi = {
  allocationsMine: () => request('/api/spoc/allocations/mine'),
  allocationsList: (params = {}) => request(`/api/spoc/allocations${toQuery(params)}`),
  recordAllocation: (body) =>
    request('/api/spoc/allocations', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  proposeAllocation: (body) =>
    request('/api/spoc/allocations/propose', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  addServices: (id, body) =>
    request(`/api/spoc/allocations/${id}/services`, { method: 'POST', body: JSON.stringify(body) }),
  reviseService: (id, body) =>
    request(`/api/spoc/allocations/${id}/services`, { method: 'PATCH', body: JSON.stringify(body) }),
  entriesList:(params = {}) => request(`/api/spoc/entries${toQuery(params)}`),
  entriesCreate: (body) =>
    request('/api/spoc/entries', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  daySave: body => request('/api/spoc/entries/day', { method: 'POST', body: JSON.stringify(body) }),
  entriesUpdate: (id, body) => request(`/api/spoc/entries/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  manHourStatus: () => request('/api/spoc/man-hours/status'),
  // 03 Dec 2026: SPOC due dates + follow-up log on a project.
  followUps: (project) => request(`/api/spoc/follow-ups${toQuery({ project })}`),
  followUpCreate: (body) => request('/api/spoc/follow-ups', { method: 'POST', body: JSON.stringify(body) }),
  followUpUpdate: (id, body) => request(`/api/spoc/follow-ups/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
};
