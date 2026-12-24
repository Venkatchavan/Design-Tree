// Rows of the audit trail, shared by the Audit Trail, Fee Edit Log and Reconciliation.
import { useQuery } from '@tanstack/react-query';
import { financeDashApi } from '../../lib/financeDashApi.js';
import { dateTimeText } from './finFormat.js';

export function auditText(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Array.isArray(v)) return v.map(auditText).join(', ');
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${auditText(x)}`).join('; ');
  return String(v);
}

export function auditRows(result) {
  const items = Array.isArray(result) ? result : result?.items ?? result?.entries ?? result?.audit ?? [];
  return items.map((a, i) => ({
    key: a._id ?? a.id ?? i,
    at: a.at ?? a.createdAt,
    by: a.by?.name ?? a.byName ?? a.userName ?? a.user?.name ?? auditText(a.by),
    action: a.action ?? a.type ?? '',
    recordType: a.recordType ?? a.entity ?? '',
    record: a.label ?? a.record ?? a.recordLabel ?? auditText(a.recordId),
    field: a.field ?? '',
    before: auditText(a.before),
    after: auditText(a.after),
    reason: a.reason ?? '',
  }));
}

export const useAudit = () => useQuery({ queryKey: ['finance-dash', 'audit'], queryFn: () => financeDashApi.audit() });

export const AUDIT_COLUMNS = [
  { key: 'at', label: 'Date and time', value: (a) => (a.at ? dateTimeText(a.at) : '') },
  { key: 'by', label: 'User' },
  { key: 'action', label: 'Action' },
  { key: 'recordType', label: 'Record type' },
  { key: 'record', label: 'Record', wrap: true },
  { key: 'field', label: 'Field' },
  { key: 'before', label: 'Previous value', wrap: true },
  { key: 'after', label: 'New value', wrap: true },
  { key: 'reason', label: 'Reason', wrap: true },
];
