// 29 Dec 2026: the task line and small pieces shared by the PM / Sr. Manager pages (spec 5, figures 8 and 10).
import { fmtDay, plural } from '../../lib/gbsRules.js';
import { GbsStatus } from './ui.jsx';
import './Gbs.css';

// The due date as one pill: "11 days overdue", "Due 6 Jan 2027" or "No due date".
export function DuePill({ task }) {
  if (!task.dueDate) return <GbsStatus status="none">No due date</GbsStatus>;
  const left = task.daysLeft ?? 0;
  return <GbsStatus status={task.status}>{task.status === 'overdue' ? `${plural(-left, 'day')} overdue` : `Due ${fmtDay(task.dueDate)}`}</GbsStatus>;
}

export function ProgressBar({ value }) {
  if (value === null || value === undefined) return null;
  return (
    <div className="gbs-progress">
      <span className="gbs-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={`${value}% complete`}>
        <span style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </span>
      <span className="gbs-progress-text">{value}% complete</span>
    </div>
  );
}

// One task: its title, the project (opens the project details), the stage, the Technical Director's instructions and
// the progress. `side` holds the pills and buttons on the right.
export function TaskLine({ task, onOpen, side, who, progress = true }) {
  return (
    <div className="gbs-line gbs-task-line">
      <div className="gbs-line-main">
        <div className="gbs-strong gbs-task-title">{task.title}</div>
        <div className="gbs-muted">
          <button type="button" className="gbs-link gbs-inline-link" onClick={() => onOpen(task.projectId)}>{task.projectName}</button>
          {task.stage ? <><span className="gbs-comma">,</span> <span className="gbs-stage-text">stage {task.stage}: {task.stageName}</span></> : ''}{who ? <><span className="gbs-comma">,</span> <span className="gbs-stage-text">{who}</span></> : ''}
        </div>
        {task.instructions && <div className="gbs-instr"><b>TD’s instructions:</b> {task.instructions}</div>}
        {progress && <ProgressBar value={task.progress} />}
      </div>
      {side && <div className="gbs-line-side">{side}</div>}
    </div>
  );
}

export function EmptyLine({ children }) {
  return <p className="gbs-muted gbs-empty">{children}</p>;
}
