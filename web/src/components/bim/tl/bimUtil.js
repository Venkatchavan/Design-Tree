import { useQueryClient } from '@tanstack/react-query';

// Helpers for the BIM Team Lead dashboard (plain JS so the component files only export components).
export const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtAt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const dayValue = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
export const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n ? `${Math.max(1, Math.round(n / 1024))} KB` : '');

export const STATUS_TONE = {
  'Not Started': 'neutral', 'Yet to be Assigned': 'violet', 'In Progress': 'forest', 'Submitted for Review': 'teal', 'Under Review': 'teal',
  'Coordination Pending': 'amber', 'Revision Required': 'rust', Resubmitted: 'teal', Approved: 'blueprint', Completed: 'blueprint', 'On Hold': 'amber', Cancelled: 'rust',
  Open: 'rust', Reported: 'amber', 'Under Coordination': 'amber', 'Awaiting Clarification': 'violet', 'Resolution in Progress': 'teal', Resolved: 'forest', Closed: 'blueprint',
};
export const PRIORITY_TONE = { Low: 'neutral', Medium: 'blueprint', High: 'amber', Critical: 'rust' };
export const BUCKET_TONE = { Upcoming: 'blueprint', 'Due Today': 'amber', Overdue: 'rust', Completed: 'forest' };
export const CHART_COLORS = { blue: '#2f6fb5', orange: '#e8892b', green: '#3b8f5a', red: '#c0463a', grey: '#8a98a3' };

export const BLANK_FILTERS = { branch: '', project: '', employee: '', stage: '', status: '', from: '', to: '' };
export const cleanFilters = (f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v));

// After any change, every BIM query reloads.
export function useBimRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['bim'] });
}

export const asText = (v) => (v == null ? '' : String(v));
