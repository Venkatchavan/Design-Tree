// Small pieces: edited tag, source tag, empty state, field label.
import { Link, useLocation } from 'react-router-dom';
import { editedTitle, SOURCE_TAGS } from './finFormat.js';

export function EditedValue({ info, children }) {
  return (
    <span className="fin-edited" title={editedTitle(info)}>
      {children}
      <span className="fin-edited-tag" tabIndex={0} aria-label={`Edited. ${editedTitle(info)}`}>Edited</span>
    </span>
  );
}

export function SourceTag({ source }) {
  const [label, tone] = SOURCE_TAGS[String(source ?? '').toLowerCase()] ?? [source || 'Manual', 'manual'];
  return <span className={`fin-source ${tone}`}>{label}</span>;
}

export function Field({ label, children }) {
  return <label className="fin-field"><span>{label}</span>{children}</label>;
}

// A link to another section or tab of this page; the filters stay as they are.
export function GoTo({ section, tab, children, className = 'approve-btn' }) {
  const { search } = useLocation();
  const next = new URLSearchParams(search);
  next.set('section', section);
  if (tab) next.set('tab', tab);
  else next.delete('tab');
  return <Link className={className} to={{ search: next.toString() }}>{children}</Link>;
}

export function Empty({ title, children, actions }) {
  return (
    <div className="fin-empty">
      <strong>{title}</strong>
      {children}
      {actions && <div className="fin-row">{actions}</div>}
    </div>
  );
}

export function ErrorText({ error }) {
  return error ? <p className="fin-error" role="alert">{error.message ?? String(error)}</p> : null;
}
