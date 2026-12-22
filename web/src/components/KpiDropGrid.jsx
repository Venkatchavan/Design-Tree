import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { bootstrapApi } from '../lib/api.js';
import KpiCard from './KpiCard.jsx';

const pidOf = (p) => String(p?._id ?? p?.id ?? '');

// Rows for a card from project objects ({ _id, name, code }).
export function projectDropRows(list) {
  return (list ?? []).filter((p) => pidOf(p)).map((p) => ({ key: `p-${pidOf(p)}`, pid: pidOf(p), project: p }));
}

// Rows for a card from items that carry a project (populated object or id), one row per project.
export function uniqueProjectRows(items, pick = (item) => item.project) {
  const seen = new Map();
  for (const item of items ?? []) {
    const p = pick(item);
    const pid = typeof p === 'object' && p !== null ? pidOf(p) : String(p ?? '');
    if (!pid || seen.has(pid)) continue;
    seen.set(pid, { key: `p-${pid}`, pid, project: { name: p?.name ?? item.projectName, code: p?.code ?? item.projectCode, jobNumber: p?.jobNumber } });
  }
  return [...seen.values()].sort((a, b) => String(a.project.name ?? '').localeCompare(String(b.project.name ?? '')));
}

// 01 Dec 2026: KPI cards that drop down their projects / items; a row opens /projects/:pid.
// cards: [{ key, label, accent, value, rows?: [{ key, pid, what?, project? }], empty? }]. A card
// without `rows` renders as a plain card. `projects` (optional Map pid → { name, code }) names rows
// that only carry a pid. `cols` overrides the grid width (defaults to the card count); `inline`
// renders just the cards, for mixing into an existing .kpi-grid.
export default function KpiDropGrid({ cards, projects, cols, inline = false }) {
  const navigate = useNavigate();
  const [openKpi, setOpenKpi] = useState('');
  // Logins that cannot open project pages (Finance, function heads…) get a plain list.
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: bootstrapApi, staleTime: 5 * 60 * 1000 });
  const canOpen = boot.data?.capabilities?.projectDetail !== false;
  const go = (event, pid) => { event.stopPropagation(); if (pid && canOpen) navigate(`/projects/${pid}`); };
  const items = cards.map((card) => (card.rows ? (
        <KpiCard key={card.key} label={card.label} value={card.value} accent={card.accent} open={openKpi === card.key}
          onClick={() => setOpenKpi((current) => (current === card.key ? '' : card.key))}>
          {card.rows.length ? card.rows.map((row) => {
            const project = projects?.get(row.pid) ?? row.project ?? {};
            return (
              <div key={row.key} className="kpi-drop-row" {...(canOpen && row.pid ? { role: 'button', tabIndex: 0 } : {})}
                style={canOpen && row.pid ? undefined : { cursor: 'default' }}
                onClick={(event) => go(event, row.pid)}
                onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') go(event, row.pid); }}>
                <span>
                  {row.what ?? project.name ?? 'Unnamed project'}
                  {row.what && project.name && <><br /><small style={{ color: 'var(--ink-muted)' }}>{project.name}</small></>}
                </span>
                <b>{project.jobNumber || project.code || ''}</b>
              </div>
            );
          }) : <div className="kpi-drop-row">{card.empty ?? 'No projects'}</div>}
        </KpiCard>
      ) : (
        <KpiCard key={card.key} label={card.label} value={card.value} accent={card.accent} />
      )));
  return inline ? <>{items}</> : <div className={`kpi-grid cols-${cols ?? cards.length}`}>{items}</div>;
}
