// 29 Dec 2026: Green Building module, calls to /api/gbs and the shared helpers of its screens.
// The Technical Director pages and (later) the PM / Sr. Manager pages use the same project details.
import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { request } from './api.js';
import { projectsCsv } from './gbsRules.js';

const BASE = '/api/gbs';
const send = (method, path, body = {}) => request(`${BASE}${path}`, { method, body: JSON.stringify(body) });

export const gbsApi = {
  td: () => request(`${BASE}/td`),
  people: () => request(`${BASE}/people`),
  project: (id) => request(`${BASE}/projects/${id}`),
  allocate: (id, body) => send('PUT', `/projects/${id}/allocation`, body),
  target: (id, body) => send('PUT', `/projects/${id}/target`, body),
  details: (id, body) => send('PUT', `/projects/${id}/details`, body),
  complete: (id, body) => send('POST', `/projects/${id}/complete-stage`, body),
  back: (id, body) => send('POST', `/projects/${id}/back`, body),
  hold: (id, body) => send('POST', `/projects/${id}/hold`, body),
  done: (id, stage, key, body) => send('PUT', `/projects/${id}/tasks/${stage}/${encodeURIComponent(key)}/done`, body),
  report: (id, body) => send('POST', `/projects/${id}/reports`, body),
  update: (id, body) => send('POST', `/projects/${id}/updates`, body),
  // PM / Sr. Manager / site coordinator
  me: () => request(`${BASE}/me`),
  workList: () => request(`${BASE}/me/work`),
  workDay: (date) => request(`${BASE}/me/work/${date}`),
  saveDay: (date, entries) => send('PUT', `/me/work/${date}`, { entries }),
};

const ROOT = 'gbs';
export const useTd = () => useQuery({ queryKey: [ROOT, 'td'], queryFn: gbsApi.td, retry: false });
export const useProject = (id) => useQuery({ queryKey: [ROOT, 'project', id], queryFn: () => gbsApi.project(id), enabled: !!id, retry: false });
export const useMe = () => useQuery({ queryKey: [ROOT, 'me'], queryFn: gbsApi.me, retry: false });
export const useWorkList = () => useQuery({ queryKey: [ROOT, 'work-list'], queryFn: gbsApi.workList, retry: false });
export const useWorkDay = (date) => useQuery({ queryKey: [ROOT, 'work-day', date], queryFn: () => gbsApi.workDay(date), enabled: !!date, retry: false });
export const usePeople = (enabled = true) => useQuery({ queryKey: [ROOT, 'people'], queryFn: gbsApi.people, enabled, staleTime: 5 * 60 * 1000, retry: false });

// Runs one save at a time. A save that fails shows the server's words; a "changed by someone else" answer
// (409) also reloads the project so the next try starts from what is saved.
export function useGbsAction() {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: [ROOT] }), [client]);
  const run = useCallback(async (work) => {
    setBusy(true);
    setError('');
    try {
      const result = await work();
      await refresh();
      return { ok: true, result };
    } catch (err) {
      if (err?.status === 409 || err?.status === 404) await refresh();
      setError(err?.message ?? 'Something went wrong. Try again.');
      return { ok: false, error: err };
    } finally {
      setBusy(false);
    }
  }, [refresh]);
  return { busy, error, setError, run };
}

// The CSV of every project: the leading byte-order mark lets Excel read it as UTF-8.
export function downloadProjectsCsv(rows, today) {
  const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff), projectsCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `green-building-projects-${today}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ?project=<id> opens the project details on whatever page is showing, so refresh and the Back button work.
export function useOpenProject() {
  const [params, setParams] = useSearchParams();
  const open = useCallback((id) => setParams((p) => { const n = new URLSearchParams(p); n.set('project', id); return n; }), [setParams]);
  const close = useCallback(() => setParams((p) => { const n = new URLSearchParams(p); n.delete('project'); return n; }, { replace: true }), [setParams]);
  return { projectId: params.get('project') ?? '', open, close };
}
