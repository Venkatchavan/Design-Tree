// Audit Trail: who, when, action, record, before / after, reason.
import { useFin } from './finContext.js';
import FinTable from './FinTable.jsx';
import { Empty, ErrorText } from './FinBits.jsx';
import { AUDIT_COLUMNS, auditRows, useAudit } from './auditData.js';

export default function AuditSection() {
  const audit = useAudit();
  const { fy } = useFin();
  if (audit.isLoading) return <p role="status" className="fin-note">Loading the audit trail…</p>;
  if (audit.error) return <ErrorText error={audit.error} />;
  return (
    <FinTable
      title="Audit trail"
      subtitle={`All changes (downloaded from ${fy} view)`}
      columns={AUDIT_COLUMNS}
      rows={auditRows(audit.data)}
      totals={false}
      empty={<Empty title="No changes yet">Every import, edit, deletion, masters change and snapshot is listed here with the user, time and reason.</Empty>}
    />
  );
}
