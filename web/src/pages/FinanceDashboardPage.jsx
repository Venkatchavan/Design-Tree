// 24 Dec 2026: Finance & Management Dashboard. The server sends one financial year of source data;
// every figure on screen is calculated here by the shared engine (lib/financeCalc.js).
import { useCallback, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { financeDashApi } from '../lib/financeDashApi.js';
import { applyFilters, buildLines, normName } from '../lib/financeCalc.js';
import Tabs from '../components/Tabs.jsx';
import FilterBar from '../components/financedash/FilterBar.jsx';
import DrillDialog from '../components/financedash/DrillDialog.jsx';
import SectionView from '../components/financedash/SectionView.jsx';
import { ErrorText, Field } from '../components/financedash/FinBits.jsx';
import { FinContext, useFinMutation } from '../components/financedash/finContext.js';
import { sectionsFor } from '../components/financedash/sections.js';
import { FILTER_KEYS, filterOptions, filterSources, filterText, lineFacts, makeNames, readFilters } from '../components/financedash/finFilters.js';
import { dateTimeText, fyOf } from '../components/financedash/finFormat.js';
import '../components/financedash/FinanceDash.css';

const SUB = {
  admin: 'Revenue, manpower cost, expenses and profitability. You can edit, import and change settings.',
  finance: 'Revenue, manpower cost, expenses and profitability. You can edit entries and import.',
  management: 'Read-only view of revenue, manpower cost, expenses and profitability.',
  dept: 'Read-only view of your department.',
};

function SyncButton({ synced, canEdit }) {
  const sync = useFinMutation(() => financeDashApi.sync(), { done: (result) => result?.message ?? 'Data refreshed' });
  return (
    <div className="fin-head-side">
      <span className="fin-sync">
        DT-MIS synced {synced?.dtmis ? dateTimeText(synced.dtmis) : 'not yet'} · Salesforce billing {synced?.salesforce ? dateTimeText(synced.salesforce) : 'not connected'}
      </span>
      {canEdit && <button type="button" className="approve-btn" disabled={sync.isPending} onClick={() => sync.mutate()}>{sync.isPending ? 'Syncing…' : 'Sync now'}</button>}
      <ErrorText error={sync.error} />
    </div>
  );
}

function Dashboard({ data, params, setParams, bootstrap }) {
  const access = useMemo(() => data.access ?? { level: 'management' }, [data]);
  const level = access.level;
  const names = useMemo(() => makeNames(data), [data]);
  const lines = useMemo(() => buildLines(data), [data]);
  const filters = useMemo(() => readFilters(params, access), [params, access]);
  const filtered = useMemo(() => applyFilters(lines, filters), [lines, filters]);
  const view = useMemo(() => ({ ...filtered, ...filterSources(data, filtered, filters, names) }), [data, filtered, filters, names]);
  const facts = useMemo(() => lineFacts(data, lines), [data, lines]);
  const options = useMemo(() => filterOptions(facts, filters, names), [facts, filters, names]);
  const [drill, setDrill] = useState(null);

  const sections = sectionsFor(level);
  const section = sections.find((s) => s.key === params.get('section')) ?? sections[0];
  const tab = section.tabs?.some((t) => t[0] === params.get('tab')) ? params.get('tab') : section.tabs?.[0]?.[0] ?? '';

  const update = useCallback((changes, replace = true) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    return next;
  }, { replace }), [setParams]);
  // A section with unsaved boxes puts its question here; "Cancel" keeps the user on it.
  const guardRef = useRef(null);
  const mayLeave = useCallback(() => !guardRef.current || guardRef.current(), []);
  const go = useCallback((key, nextTab) => { if (mayLeave()) update({ section: key, tab: nextTab ?? '' }, false); }, [update, mayLeave]);

  // A new choice drops the other choices that can no longer match it.
  const setFilter = useCallback((key, value) => {
    const changes = { [key]: value };
    if (value && key !== 'month') {
      const open = facts.filter((r) => String(r[key]) === value || (r[key] === '' && ['project', 'stage', 'service'].includes(key)));
      for (const other of FILTER_KEYS) {
        if (other === key || other === 'month' || !filters[other]) continue;
        if (!open.some((r) => String(r[other]) === filters[other])) changes[other] = '';
      }
    }
    update(changes);
  }, [facts, filters, update]);
  const clear = () => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])));

  const canEdit = level === 'admin' || level === 'finance';
  const context = {
    data, fy: data.fy, access, level, canEdit, isAdmin: level === 'admin', names, lines, view, filters,
    calc: data.params ?? {},
    subtitle: filterText(filters, data.fy, names),
    setFilter, go, update, guardRef,
    // scope: { title, column, department?, hod?, team?, match? }
    openDrill: (spec) => setDrill(spec),
    search: params,
    bootstrap,
    normName,
  };

  return (
    <FinContext.Provider value={context}>
      <div className="fin-head">
        <div>
          <div className="page-title">Finance &amp; Management Dashboard</div>
          <div className="page-sub">{SUB[level]}</div>
        </div>
        <SyncButton synced={data.syncedAt} canEdit={canEdit} />
      </div>
      <FilterBar fy={data.fy} filters={filters} options={options} names={names} locked={level === 'dept'}
        onFy={(fy) => { if (mayLeave()) update({ fy }); }} onChange={setFilter} onClear={clear} />
      <div className="fin-shell">
        <nav className="fin-nav" aria-label="Finance sections">
          {sections.map((s) => (
            <button key={s.key} type="button" aria-current={s.key === section.key ? 'page' : undefined} onClick={() => go(s.key)}>{s.label}</button>
          ))}
        </nav>
        <div className="fin-main">
          <div className="fin-nav-phone">
            <Field label="Section">
              <select className="filter-select" value={section.key} onChange={(e) => go(e.target.value)}>
                {sections.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </Field>
          </div>
          {section.tabs && (
            <div className="fin-tabs">
              <Tabs label={section.label} active={tab} onChange={(key) => update({ section: section.key, tab: key }, false)} tabs={section.tabs.map(([key, label]) => ({ key, label }))} />
            </div>
          )}
          <SectionView key={`${data.fy}:${section.key}:${tab}`} section={section.key} tab={tab} />
        </div>
      </div>
      {drill && <DrillDialog spec={drill} onClose={() => setDrill(null)} />}
    </FinContext.Provider>
  );
}

export default function FinanceDashboardPage({ bootstrap }) {
  const [params, setParams] = useSearchParams();
  const fy = params.get('fy') || fyOf(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7));
  const query = useQuery({ queryKey: ['finance-dash', 'data', fy], queryFn: () => financeDashApi.data(fy), placeholderData: keepPreviousData });
  return (
    <div className="fin-page">
      <ErrorText error={query.error} />
      {query.error && <button type="button" className="approve-btn" onClick={() => query.refetch()}>Try again</button>}
      {query.isLoading && <p role="status">Loading the finance figures…</p>}
      {query.isPlaceholderData && <p role="status" className="fin-note">Loading {fy}…</p>}
      {query.data && <Dashboard data={query.data} params={params} setParams={setParams} bootstrap={bootstrap} />}
    </div>
  );
}
