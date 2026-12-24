// 22 Dec 2026: My QS Works (QS Engineer Dashboard v1.0). ?engineer= is the QS Head's read-only view.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Tabs from '../components/Tabs.jsx';
import KpiDropGrid from '../components/KpiDropGrid.jsx';
import MyWorksTab from '../components/myqsworks/MyWorksTab.jsx';
import MyProjectsTab from '../components/myqsworks/MyProjectsTab.jsx';
import TimesheetTab from '../components/myqsworks/TimesheetTab.jsx';
import DueDatesTab from '../components/myqsworks/DueDatesTab.jsx';
import NotificationsTab from '../components/myqsworks/NotificationsTab.jsx';
import MyPerformanceTab from '../components/myqsworks/MyPerformanceTab.jsx';
import LogWorkDialog from '../components/myqsworks/LogWorkDialog.jsx';
import SubmitDialog from '../components/myqsworks/SubmitDialog.jsx';
import ExplainDelayDialog from '../components/myqsworks/ExplainDelayDialog.jsx';
import WorkDetailDialog from '../components/myqsworks/WorkDetailDialog.jsx';
import { canLog, workLabel } from '../components/myqsworks/workView.js';
import { HowItWorks, Loading } from '../components/qsworks/QsWorksCommon.jsx';
import { CHECK_STATUSES, addDays, dayValue, todayKey, useQsList } from '../components/qsworks/qsWorksUtil.js';
import '../components/qsworks/QsWorks.css';
import '../components/myqsworks/MyQsWorks.css';

const CARDS = [
  ['open', 'My open works', 'blueprint'],
  ['due7', 'Due in next 7 days', 'amber'],
  ['overdue', 'Overdue', 'rust'],
  ['unexplained', 'Overdue – delay not explained', 'rust'],
  ['revise', 'Sent back to revise', 'rust'],
  ['waiting', 'Waiting for QS Head check', 'blueprint'],
  ['approved', 'Approved', 'forest'],
];
// The works each card counts, by the same conditions as the server's figures.
const isOpenWork = (i) => i.status !== 'Approved';
const CARD_WORKS = {
  open: isOpenWork,
  due7: (i) => isOpenWork(i) && !!i.targetDate && dayValue(i.targetDate) >= todayKey() && dayValue(i.targetDate) <= addDays(todayKey(), 7),
  overdue: (i) => isOpenWork(i) && i.overdue,
  unexplained: (i) => isOpenWork(i) && i.delayUnexplained,
  revise: (i) => i.status === 'Revise',
  waiting: (i) => CHECK_STATUSES.includes(i.status),
  approved: (i) => !isOpenWork(i),
};
const TABS = [
  { key: 'works', label: 'My Works' },
  { key: 'projects', label: 'My Projects' },
  { key: 'timesheet', label: 'Timesheet' },
  { key: 'due', label: 'Due Dates' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'performance', label: 'My Performance' },
];
const HOW = {
  works: 'Example: click Start on "5.2 Roads BOQ", log 3 hours with 40% progress, then Submit for check with the self-check tick. If the QS Head sends it back it appears on top in red: correct it and Resubmit, writing what you corrected.',
  projects: 'Example: a card shows "My works 5/14 approved" for your own works, and the progress of the whole project against the BOQ required-by date.',
  timesheet: 'Example: "+ Log today’s work", pick the work, enter the hours and what was done. A wrong entry can be corrected for 2 days.',
  due: 'Example: a work whose target date was yesterday moves to Overdue; explain the delay from My Works with a new expected date.',
  notifications: 'Example: new allotments, works sent back, works due within 2 days, approvals and QS Head messages appear here.',
  performance: 'Example: 30 approved of 61 allotted works is an approval rate of 49%.',
};

export default function MyQsWorksPage({ bootstrap }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const engineer = searchParams.get('engineer') ?? '';
  const itemId = searchParams.get('item') ?? '';
  const params = engineer ? { engineer } : {};
  const [tab, setTab] = useState('works');
  const [dialog, setDialog] = useState(null);
  const q = useQsList('myWorks', params);
  // Never show the previous engineer's works while another one loads.
  const d = q.isPlaceholderData ? undefined : q.data;
  const readOnly = !!engineer || !!d?.readOnly;
  const items = d?.items ?? [];

  const setItem = (id) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    if (id) next.set('item', id);
    else next.delete('item');
    return next;
  }, { replace: true });
  // An action dialog opens over the work detail, which comes back when it closes.
  const onAction = (kind, id) => (kind === 'detail' ? setItem(id) : setDialog({ kind, id }));
  const close = () => setDialog(null);
  const target = dialog?.id ? items.find((i) => i._id === dialog.id) : null;

  return (
    <div className="mqw-page">
      <div className="qsw-head">
        <div>
          <div className="page-title">{readOnly ? `My QS Works – ${d?.engineer?.name ?? '…'} (view only)` : 'My QS Works'}</div>
          <div className="page-sub">{readOnly ? 'Read-only view of this engineer’s works.' : 'Your allotted QS works: start, log progress, submit for check, explain delays.'}</div>
        </div>
        {bootstrap?.nav?.some((n) => n.view === 'qs-head-dashboard') && <Link className="approve-btn mqw-back" to="/qs/head">← QS Head Dashboard</Link>}
      </div>
      <Loading query={q} />
      {d && (
        <>
          <div className="mqw-cards">
            <KpiDropGrid inline cards={CARDS.map(([key, label, accent]) => {
              const value = d.cards?.[key] ?? 0;
              const works = items.filter(CARD_WORKS[key]);
              return {
                key, label, accent, value, empty: 'No works',
                rows: works.length === value ? works.map((i) => ({ key: i._id, pid: i.project?._id ?? '', project: i.project, what: workLabel(i) })) : undefined,
              };
            })} />
          </div>
          <div className="qsw-tabs"><Tabs tabs={TABS} active={tab} onChange={setTab} label="My QS Works" /></div>
          <HowItWorks key={tab} text={HOW[tab]} />
          {tab === 'works' && <MyWorksTab items={items} readOnly={readOnly} onAction={onAction} />}
          {tab === 'projects' && <MyProjectsTab params={params} />}
          {tab === 'timesheet' && (
            <TimesheetTab params={params} readOnly={readOnly} onLog={() => setDialog({ kind: 'pick' })} onEdit={(entry) => setDialog({ kind: 'edit', entry })} />
          )}
          {tab === 'due' && <DueDatesTab items={items} onAction={onAction} />}
          {tab === 'notifications' && <NotificationsTab params={params} onAction={onAction} />}
          {tab === 'performance' && <MyPerformanceTab params={params} items={items} />}
        </>
      )}
      {itemId && !dialog && <WorkDetailDialog itemId={itemId} engineer={engineer} readOnly={readOnly} onClose={() => setItem('')} onAction={onAction} />}
      {!readOnly && (
        <>
          {dialog?.kind === 'log' && target && <LogWorkDialog item={target} onClose={close} />}
          {dialog?.kind === 'pick' && <LogWorkDialog works={items.filter(canLog)} onClose={close} />}
          {dialog?.kind === 'edit' && <LogWorkDialog entry={dialog.entry} onClose={close} />}
          {dialog?.kind === 'submit' && target && <SubmitDialog item={target} onClose={close} />}
          {dialog?.kind === 'delay' && target && <ExplainDelayDialog item={target} onClose={close} />}
        </>
      )}
    </div>
  );
}
