// Shared bits for the QS Head dashboard (structural quantity surveying / BOQ only).
export const STATUS_TONE = {
  Allocated: 'violet', Accepted: 'teal', 'Not Started': 'neutral', 'In Progress': 'forest', 'Submitted for Review': 'amber',
  'Under Review': 'amber', 'Revision Required': 'rust', Resubmitted: 'amber', Approved: 'forest', 'On Hold': 'neutral',
  Completed: 'blueprint', Cancelled: 'rust',
};
export const BOQ_TONE = {
  Draft: 'violet', 'With QS Team Lead': 'amber', 'With QS Head': 'amber', 'Returned by TL': 'rust', 'Returned by Head': 'rust', Approved: 'forest',
};
export const PRIORITY_TONE = { Low: 'neutral', Medium: 'teal', High: 'amber', Critical: 'rust' };
export const BUCKET_TONE = { Upcoming: 'teal', 'Due Today': 'amber', Overdue: 'rust', Completed: 'forest' };
export const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
export const fmtAt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
export const dayValue = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
export const statusLabel = (s) => (s === 'Allocated' ? 'Yet to be assigned' : s);
