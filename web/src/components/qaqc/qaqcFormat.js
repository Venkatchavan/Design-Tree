export const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtAt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const todayISO = () => new Date().toISOString().slice(0, 10);
export const dayValue = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
