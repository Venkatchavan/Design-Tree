// `search` ({ value, onChange, placeholder, label }) adds a search box next to
// the panel title — used by every dashboard's project list (01 Dec 2026).
// `actions` puts any other control (e.g. a filter dropdown) in the same header slot.
export default function Panel({ title, sub, search, actions, children }) {
  return (
    <div className="panel">
      {title && (
        <div className={`panel-head${search || actions ? ' panel-head-search' : ''}`}>
          <div>
            <div className="panel-title">{title}</div>
            {sub && <div className="page-sub" style={{ marginTop: 2 }}>{sub}</div>}
          </div>
          {search && (
            <input
              type="search"
              className="form-input panel-search"
              aria-label={search.label ?? `Search ${typeof title === 'string' ? title.toLowerCase() : 'projects'}`}
              placeholder={search.placeholder ?? 'Search projects'}
              value={search.value}
              onChange={(e) => search.onChange(e.target.value)}
            />
          )}
          {actions}
        </div>
      )}
      <div className="panel-body">{children}</div>
    </div>
  );
}
