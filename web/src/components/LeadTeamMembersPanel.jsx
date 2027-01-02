import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { employeesApi, projectsApi } from '../lib/api.js';
import Panel from './Panel.jsx';
import EmptyState from './EmptyState.jsx';
import Tabs from './Tabs.jsx';
import { serviceNames } from '../lib/services.js';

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
  // 21 Dec 2026: a second tab lists the other people of this project's service, from every branch.
  const [tab, setTab] = useState('mine');
  const [branch, setBranch] = useState('');
  const serviceName = team?.allocationService || team?.service || '';
  const companyQ = useQuery({ queryKey: ['lead-team-company'], queryFn: () => employeesApi.list({}), enabled: tab === 'other' && !!team, staleTime: 300000 });
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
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
      for (const key of ['my-teams', 'teams', 'projects', 'project', 'project-team', 'project-directory']) queryClient.invalidateQueries({ queryKey: [key] });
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
  // 09 Dec 2026: one search box. Own-team people filter instantly; company results
  // (2+ characters) are labelled "outside my team". Picked people show as chips.
  const needle = search.trim().toLowerCase();
  const ownMatches = [...ownPeople.entries()]
    .filter(([id, e]) => !picks.includes(id) && (!needle || [nameOf(e), e?.empId, e?.designation].filter(Boolean).join(' ').toLowerCase().includes(needle)))
    .sort(([, x], [, y]) => nameOf(x).localeCompare(nameOf(y)))
    .slice(0, 20);
  const outsideMatches = (searchQ.data?.items ?? []).filter((e) => idOf(e) !== myEmpId && !ownPeople.has(idOf(e)) && !picks.includes(idOf(e)));
  const wantedServices = serviceNames([serviceName]);
  const others = (companyQ.data?.items ?? [])
    .filter((e) => e.status !== 'Exited' && idOf(e) !== myEmpId && !ownPeople.has(idOf(e)) && serviceNames(/^phe & fire$/i.test(e.department ?? '') ? ['PHE', 'Fire'] : [e.department]).some((s) => wantedServices.includes(s)));
  const otherBranches = [...new Set(others.map((e) => e.branch || 'Not recorded'))].sort();
  const otherMatches = others
    .filter((e) => !picks.includes(idOf(e)) && (!branch || (e.branch || 'Not recorded') === branch) && (!needle || [nameOf(e), e.empId, e.designation].filter(Boolean).join(' ').toLowerCase().includes(needle)))
    .sort((x, y) => nameOf(x).localeCompare(nameOf(y)));
  const chips = picks.map((id) => [id, ownPeople.get(id) ?? known.get(id)]);
  const showResults = focused || needle.length > 0;
  const pick = (e) => { toggle(idOf(e), e); setSearch(''); };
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
    <Panel title="Select project team members" sub="The SPOC allocated these projects to you as Team Lead. Search and add the people who will work on each one, then save.">
      <Tabs tabs={[{ key: 'mine', label: 'My team' }, { key: 'other', label: 'Other team members (all branches)' }]} active={tab} onChange={(key) => { setTab(key); setSearch(''); setBranch(''); }} label="Choose team members from" />
      <div className="field-grid">
        <div className="form-row">
          <label className="form-label" htmlFor="lead-team-project">Project · service</label>
          <select id="lead-team-project" className="filter-select" style={{ width: '100%' }} value={team ? idOf(team) : ''} onChange={(e) => { setTeamId(e.target.value); setBranch(''); }}>
            {leadTeams.map((t) => <option key={idOf(t)} value={idOf(t)}>{projectName(t)} · {t.allocationService || t.service || '—'}</option>)}
          </select>
        </div>
        {tab === 'other' ? (
        <div className="form-row">
          <label className="form-label" htmlFor="lead-team-other-search">Other {serviceName} team members</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            <select className="filter-select" aria-label="Branch" style={{ flex: '1 1 130px', minWidth: 0 }} value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">All branches</option>
              {otherBranches.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <input id="lead-team-other-search" type="search" className="form-input" style={{ flex: '2 1 180px', minWidth: 0, width: 'auto' }} placeholder="Name, employee ID or designation" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {companyQ.isError && <div className="login-error" role="alert" style={{ display: 'block' }}>{companyQ.error.message}</div>}
          <div className="search-results" style={{ position: 'static' }}>
            {companyQ.isLoading ? <div className="search-result-row">Loading employees…</div> : otherMatches.map((e) => (
              <div key={idOf(e)} className="search-result-row" role="button" tabIndex={0} onClick={() => toggle(idOf(e), e)} onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.click(); }}>
                {nameOf(e)}{e.designation ? ` · ${e.designation}` : ''} <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>({e.branch || 'Branch not recorded'})</span>
              </div>
            ))}
            {companyQ.isSuccess && otherMatches.length === 0 && <div className="search-result-row">No other {serviceName} team members match.</div>}
          </div>
        </div>
        ) : (
        <div className="form-row">
          <label className="form-label" htmlFor="lead-team-search">Add team members</label>
          <input id="lead-team-search" type="search" className="form-input" placeholder="Search my team, or anyone in the company (name or employee ID)" autoComplete="off"
            value={search} onChange={(e) => setSearch(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
          {showResults && (
            <div className="search-results" onMouseDown={(ev) => ev.preventDefault()}>
              {ownMatches.map(([id, e]) => (
                <div key={id} className="search-result-row" role="button" tabIndex={0} onClick={() => pick(e)} onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.click(); }}>
                  {nameOf(e)}{e?.designation ? ` · ${e.designation}` : ''}
                </div>
              ))}
              {needle.length > 1 && (searchQ.isLoading ? <div className="search-result-row">Searching…</div>
                : outsideMatches.slice(0, 12).map((e) => (
                  <div key={idOf(e)} className="search-result-row" role="button" tabIndex={0} onClick={() => pick(e)} onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.click(); }}>
                    {nameOf(e)}{e.designation ? ` · ${e.designation}` : ''} <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>(outside my team)</span>
                  </div>
                )))}
              {ownMatches.length === 0 && (needle.length < 2 || (!searchQ.isLoading && outsideMatches.length === 0)) && <div className="search-result-row">No people match this search.</div>}
            </div>
          )}
        </div>
        )}
      </div>
      <div className="form-label" style={{ marginTop: 8 }}>Team members · {picks.length} selected</div>
      {chips.length === 0 ? (
        <EmptyState text="No team members selected. Search above to add the people working on this project." />
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', maxHeight: 260, overflowY: 'auto', padding: 4 }}>
          {chips.map(([id, e]) => (
            <span key={id} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13, padding: '3px 6px 3px 10px', border: '1px solid var(--border, #d0d5dd)', borderRadius: 999 }}>
              {nameOf(e)}{e?.designation ? ` · ${e.designation}` : ''}
              {outside(id) && <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>(outside my team)</span>}
              <button type="button" aria-label={`Remove ${nameOf(e)}`} onClick={() => remove(id)} style={{ background: 'none', border: 0, cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: '0 4px' }}>×</button>
            </span>
          ))}
        </div>
      )}
      <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', margin: '6px 0 0' }}>Added someone by mistake? Click × on their chip, then Save team members.</p>
      {dirty && <p style={{ fontSize: 12.5, color: 'var(--amber-dark, #8c5900)', margin: '4px 0 0', fontWeight: 600 }}>Unsaved changes — click Save team members to apply them.</p>}
      {err && <div className="login-error" role="alert" style={{ display: 'block' }}>{err}</div>}
      {msg && <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{msg}</p>}
      <button type="button" className="btn-primary" style={{ marginTop: 8 }} disabled={!team || save.isPending || !dirty} onClick={() => save.mutate()}>
        {save.isPending ? 'Saving…' : `Save team members (${picks.length})`}
      </button>
    </Panel>
  );
}
