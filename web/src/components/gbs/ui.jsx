// 29 Dec 2026: small pieces of the Green Building screens that have no data of their own.
import { statusTone } from '../../lib/gbsRules.js';
import StatusPill from '../StatusPill.jsx';
import './Gbs.css';

// green / amber / red / grey, always with its words beside the colour.
const TONES = { green: 'forest', amber: 'amber', red: 'rust', grey: 'neutral' };
export function GbsStatus({ status, children }) {
  return <StatusPill tone={TONES[statusTone(status)]}>{children}</StatusPill>;
}

export function ErrorLine({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="gbs-error" role="alert">
      <span>{message}</span>
      {onRetry && <button type="button" className="approve-btn" onClick={onRetry}>Try again</button>}
    </div>
  );
}

// A project line: the name opens the project, the second line says where it is, the right side holds status or buttons.
export function ProjectLine({ project, sub, onOpen, children }) {
  return (
    <div className="gbs-line">
      <div className="gbs-line-main">
        <button type="button" className="gbs-link" onClick={() => onOpen(project.id)}>{project.name}</button>
        <div className="gbs-muted">{sub}</div>
      </div>
      {children && <div className="gbs-line-side">{children}</div>}
    </div>
  );
}
