import { request } from './api.js';

// 09 Dec 2026: automatic Project Directory + the SPOC's working members.
export const projectDirectoryApi = {
  saveCurrentName: (projectId, body) => request(`/api/projects/${projectId}/current-name`, { method: 'PUT', body: JSON.stringify(body) }),
  get: (projectId) => request(`/api/projects/${projectId}/directory`),
  // members: [{ service, employee }] — replaces the saved working members.
  saveMembers: (projectId, members) =>
    request(`/api/projects/${projectId}/directory-members`, {
      method: 'PUT',
      body: JSON.stringify({ members }),
    }),
};
