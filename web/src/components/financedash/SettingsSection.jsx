// Settings & Access: masters, roles, monthly snapshots, calculation logic, data sources.
import { useFin } from './finContext.js';
import MastersTab from './MastersTab.jsx';
import RolesTab from './RolesTab.jsx';
import SnapshotsTab from './SnapshotsTab.jsx';
import CalculationTab from './CalculationTab.jsx';
import Panel from '../Panel.jsx';
import { SourceTag } from './FinBits.jsx';
import { dateTimeText } from './finFormat.js';

function Sources() {
  const { data } = useFin();
  const rows = [
    ['salesforce', 'Billing and revenue: projects, work orders, order items, invoices, credit / debit notes', data.syncedAt?.salesforce ? `Last synced ${dateTimeText(data.syncedAt.salesforce)}` : 'Not connected: waiting for the Salesforce invoice and order object names. Invoices arrive by the Sales Distribution upload or a manual line.'],
    ['dtmis', 'People, hours, monthly cost and travel bookings', `Read ${data.syncedAt?.dtmis ? dateTimeText(data.syncedAt.dtmis) : 'on every load'}${data.lastSync ? ` · “Sync now” last pressed ${dateTimeText(data.lastSync)}` : ''}`],
    ['ledger', 'Opening values of operating expenses and overheads', 'Uploaded under Import & Export, Other uploads.'],
    ['manual', 'Operating expenses, overheads and corrections where no source system exists', 'Entered on this dashboard or uploaded from Excel.'],
  ];
  return (
    <Panel title="Data sources">
      <div className="fin-form">
        {rows.map(([source, what, state]) => (
          <div key={source}>
            <SourceTag source={source} /> <strong style={{ fontSize: 13 }}>{what}</strong>
            <p className="fin-note">{state}</p>
          </div>
        ))}
        <p className="fin-note">Source records are read-only here. Manual changes are stored as separate adjustments and can be reverted. Edited values are shown in orange.</p>
      </div>
    </Panel>
  );
}

export default function SettingsSection({ tab }) {
  if (tab === 'roles') return <RolesTab />;
  if (tab === 'snapshots') return <SnapshotsTab />;
  if (tab === 'calculation') return <CalculationTab />;
  if (tab === 'sources') return <Sources />;
  return <MastersTab />;
}
