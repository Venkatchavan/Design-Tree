import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { employeesApi, projectsApi } from '../lib/api.js';
import Panel from './Panel.jsx';
import EmptyState from './EmptyState.jsx';

// 03 Dec 2026: the SPOC allocates a project's service to a Team Lead only; the
// Team Lead then selects the team members who will work on it here. Saved
// through PUT /api/projects/:id/lead-team, which notifies each newly added
// member "The <project> Project has been allocated to you."
const idOf = (v) => String((v && typeof v === 'object' ? (v._id ?? v.id) : v) ?? '');
const nameOf = (e) => [e?.firstName, e?.lastName].filter(Boolean).join(' ') || e?.empId || '—';

export default function LeadTeamMembersPanel({ teams = [], myEmpId, people = [] }) {
  const queryClient = useQueryClient();
  // Project teams this login leads (one per project + service).
  const leadTeams = useMemo(
    () => teams.filter((t) => t.allocationProject && myEmpId && idOf(t.lead) === myEmpId),
    [teams, myEmpId],
  );
  // The lead's own people: saved reporting team + standing service team members.
  const ownPeople = useMemo(() => {
    const map = new Map();
    for (const p of people) map.set(idOf(p), p);
    for (const t of teams) {
      if (t.allocationProject || idOf(t.lead) !== myEmpId) continue;
      for (const m of t.members ?? []) if (m?.employee && typeof m.employee === 'object') map.set(idOf(m.employee), m.employee);
    }
    map.delete(myEmpId);
    return map;
  }, [people, teams, myEmpId]);

  const [teamId, setTeamId] = useState('');
  const team = leadTeams.find((t) => idOf(t) === teamId) ?? leadTeams[0] ?? null;
  const savedIds = useMemo(
    () => (team?.members ?? []).map((m) => idOf(m.employee)).filter((e) => e && e !== myEmpId),
    [team, myEmpId],
  );
  // Unsaved ticks belong to one team + saved-member set; when either changes the
  // draft falls back to what is saved. A 10 s refetch with the same members keeps it.
  const savedKey = `${team ? idOf(team) : ''}|${[...savedIds].sort().join(',')}`;
  const [draft, setDraft] = useState({ key: '', picks: [] });
  const picks = draft.key === savedKey ? draft.picks : savedIds;
  const setPicks = (fn) => setDraft((d) => ({ key: savedKey, picks: fn(d.key === savedKey ? d.picks : savedIds) }));
  const [added, setAdded] = useState(() => new Map());
  const known = useMemo(() => {
    const map = new Map((team?.members ?? []).filter((m) => m?.employee && typeof m.employee === 'object').map((m) => [idOf(m.employee), m.employee]));
    for (const [k, v] of added) map.set(k, v);
    return map;
  }, [team, added]);
  const setKnown = (fn) => setAdded((a) => fn(a));
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const searchQ = useQuery({
    queryKey: ['lead-team-search', search.trim()],
    queryFn: () => employeesApi.list({ search: search.trim() }),
    enabled: search.trim().length > 1,
  });

  const save = useMutation({
    mutationFn: () => projectsApi.saveLeadTeam(idOf(team.allocationProject), { service: team.allocationService || team.service, members: picks }),
    onSuccess: (data) => {
      for (const key of ['my-teams', 'teams', 'projects', 'project', 'project-team']) queryClient.invalidateQueries({ queryKey: [key] });
      setErr('');
      setMsg(`${data.members ?? picks.length} team member${(data.members ?? picks.length) === 1 ? '' : 's'} saved. Newly added members are notified.`);
    },
    onError: (e) => { setErr(e.message); setMsg(''); },
  });

  if (leadTeams.length === 0) {
    return (
      <Panel title="Select project team members" sub="Projects the SPOC allocates to you as Team Lead appear here — then choose who will work on them.">
        <EmptyState text="No project has been allocated to you as Team Lead yet." />
      </Panel>
    );
  }

  const toggle = (id, emp) => {
    if (emp) setKnown((k) => new Map(k).set(id, emp));
    setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };
  const listed = [...new Map([...ownPeople, ...known]).entries()]
    .filter(([id]) => id !== myEmpId)
    .sort(([a, x], [b, y]) => Number(picks.includes(b)) - Number(picks.includes(a)) || nameOf(x).localeCompare(nameOf(y)));
  const results = (searchQ.data?.items ?? []).filter((e) => idOf(e) !== myEmpId);
  const projectName = (t) => {
    const p = (t.projects ?? []).find((x) => idOf(x) === idOf(t.allocationProject)) ?? t.projects?.[0];
    return p?.name || p?.code || t.name || 'Project';
  };
  const dirty = picks.length !== savedIds.length || picks.some((p) => !savedIds.includes(p));
  // 04 Dec 2026: people added from outside the TL's own team are labelled and can
  // be removed (a wrong pick); the removal takes effect on Save.
  const outside = (id) => !ownPeople.has(id);
  const remove = (id) => {
    setPicks((p) => p.filter((x) => x !== id));
    setAdded((a) => { const n = new Map(a); n.delete(id); return n; });
    setMsg('');
  };

  return (
    <Panel title="Select project team members" sub="The SPOC allocated these projects to you as Team Lead. Tick the people who will work on each one and save.">
      <div className="field-grid">
        <div className="form-row">
          <label className="form-label" htmlFor="lead-team-project">Project · service</label>
          <select id="lead-team-project" className="filter-select" style={{ width: '100%' }} value={team ? idOf(team) : ''} onChange={(e) => setTeamId(e.target.value)}>
            {leadTeams.map((t) => <option key={idOf(t)} value={idOf(t)}>{projectName(t)} · {t.allocationService || t.service || '—'}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="lead-team-search">Add someone outside my team</label>
          <input id="lead-team-search" type="search" className="form-input" placeholder="Search name or employee ID" value={search} onChange={(e) => setSearch(e.target.value)} />
          {search.trim().length > 1 && (
            <div className="search-results">
              {searchQ.isLoading ? <div className="search-result-row">Searching…</div>
                : results.length === 0 ? <div className="search-result-row">No people match this search.</div>
                : results.slice(0, 12).map((e) => (
                  <div key={idOf(e)} className="search-result-row" role="button" tabIndex={0}
                    onClick={() => { if (!picks.includes(idOf(e))) toggle(idOf(e), e); else setKnown((k) => new Map(k).set(idOf(e), e)); setSearch(''); }}
                    onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.click(); }}>
                    {nameOf(e)}{e.designation ? ` · ${e.designation}` : ''}{picks.includes(idOf(e)) ? ' · selected' : ''}
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
      <div className="form-label" style={{ marginTop: 8 }}>Team members · {picks.length} selected</div>
      {listed.length === 0 ? (
        <EmptyState text="No saved team found for you. Search above to add the people working on this project." />
      ) : (
        <div style={{ display: 'flex', gap: '6px 16px', flexWrap: 'wrap', maxHeight: 260, overflowY: 'auto', padding: 4 }}>
          {listed.map(([id, e]) => (
            <span key={id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, minWidth: 220 }}>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="checkbox" checked={picks.includes(id)} onChange={() => toggle(id)} />
                {nameOf(e)}{e?.designation ? ` · ${e.designation}` : ''}
              </label>
              {outside(id) && <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>(outside my team)</span>}
              {outside(id) && picks.includes(id) && (
                <button type="button" className="approve-btn" style={{ padding: '2px 8px', fontSize: 12 }} aria-label={`Remove ${nameOf(e)}`} onClick={() => remove(id)}>Remove</button>
              )}
            </span>
          ))}
        </div>
      )}
      <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', margin: '6px 0 0' }}>Added someone by mistake? Click Remove next to them (or untick them), then Save team members.</p>
      {dirty && <p style={{ fontSize: 12.5, color: 'var(--amber-dark, #8c5900)', margin: '4px 0 0', fontWeight: 600 }}>Unsaved changes — click Save team members to apply them.</p>}
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      {msg && <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{msg}</p>}
      <button type="button" className="btn-primary" style={{ marginTop: 8 }} disabled={!team || save.isPending || !dirty} onClick={() => save.mutate()}>
        {save.isPending ? 'Saving…' : `Save team members (${picks.length})`}
      </button>
    </Panel>
  );
}
