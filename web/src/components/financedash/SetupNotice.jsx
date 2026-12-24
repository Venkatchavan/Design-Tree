// The system starts with no invoices and no employee costs: say what is missing and where to add it.
import { useFin } from './finContext.js';
import { Empty, GoTo } from './FinBits.jsx';

export default function SetupNotice({ needs = ['invoices', 'costs'] }) {
  const { data, canEdit, level } = useFin();
  const lines = data.lines;
  const missingInvoices = needs.includes('invoices') && !(data.invoices ?? []).length && !lines?.feeLines?.length;
  const missingCosts = needs.includes('costs') && !(data.employees ?? []).some((e) => e.costs?.length) && !lines?.costLines?.some((l) => l.direct > 0);
  if (!missingInvoices && !missingCosts) return null;
  const ask = level === 'dept' ? 'Finance adds these.' : 'Ask a Finance login to add these.';
  return (
    <>
      {missingInvoices && (
        <Empty
          title="No invoices for this financial year yet"
          actions={canEdit && <GoTo section="import" tab="sales" className="btn-primary">Upload the Sales Distribution sheet</GoTo>}
        >
          Fee Billed (A) stays at zero until invoices are uploaded or added. {canEdit ? 'Salesforce billing is not connected yet, so the upload or a manual line is how invoices arrive.' : ask}
        </Empty>
      )}
      {missingCosts && (
        <Empty
          title="No monthly employee costs yet"
          actions={canEdit && <GoTo section="import" tab="other" className="btn-primary">Upload employee costs</GoTo>}
        >
          Manpower cost (B and E) stays at zero until each employee has a monthly cost. {canEdit ? 'Upload a sheet with employee ID, monthly cost and the month it applies from, or add one on Manpower Cost, Employees.' : ask}
        </Empty>
      )}
    </>
  );
}
