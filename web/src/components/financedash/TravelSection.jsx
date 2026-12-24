// Section 7.5: travel comes from DT-MIS. There is no add button; entries can be adjusted with a reason.
import { useState } from 'react';
import { useFin } from './finContext.js';
import FinTable from './FinTable.jsx';
import EditDialog from './EditDialog.jsx';
import { Empty, SourceTag } from './FinBits.jsx';
import { groupRows, sumBy } from './finFormat.js';
import { settled, travelAmount } from './travelAmount.js';

const status = (t) => (t.excluded ? 'Excluded' : settled(t) ? 'Settled' : 'Not settled');

export default function TravelSection({ tab }) {
  const { view, data, names, canEdit, subtitle } = useFin();
  const [editing, setEditing] = useState(null);
  const rows = view.travel;

  const empty = !data.travel?.length && (
    <Empty title="No travel bookings for this year">
      Travel comes from the DT-MIS Travel Booking screen. Bookings dated in this financial year appear here after they are saved there.
    </Empty>
  );
  if (empty) return empty;

  const columns = [
    { key: 'date', label: 'Booking date', type: 'date', edit: (t) => t.edited?.date },
    { key: 'employee', label: 'Employee', value: (t) => names.person(t.employee) },
    { key: 'job', label: 'Project no.', value: (t) => names.jobNo(t.project) },
    { key: 'project', label: 'Project', wrap: true, value: (t) => names.project(t.project), edit: (t) => t.edited?.project },
    { key: 'service', label: 'Service', value: (t) => t.service },
    { key: 'from', label: 'From' },
    { key: 'to', label: 'To' },
    { key: 'purpose', label: 'Purpose', wrap: true, edit: (t) => t.edited?.purpose },
    { key: 'mode', label: 'Mode' },
    { key: 'booking', label: 'Booking amount', type: 'money' },
    { key: 'actual', label: 'Actual expense', type: 'money', edit: (t) => t.edited?.actual },
    { key: 'counted', label: 'Counted (T)', type: 'money', value: travelAmount },
    { key: 'status', label: 'Status', value: status, edit: (t) => t.edited?.excluded },
    { key: 'source', label: 'Source', value: (t) => (t.source === 'upload' ? 'Excel upload' : 'DT-MIS'), render: (t) => <SourceTag source={t.source ?? 'dtmis'} /> },
    ...(canEdit ? [{ key: 'act', label: 'Change', value: () => '', render: (t) => <button type="button" className="approve-btn" onClick={() => setEditing(t)}>Adjust</button> }] : []),
  ];

  const summary = (key, label, keyOf, nameOf) => {
    const grouped = [...groupRows(rows.filter((t) => !t.excluded), keyOf)].map(([k, list]) => ({
      key: k || 'none',
      name: nameOf(k),
      trips: list.length,
      booking: sumBy(list, 'booking'),
      actual: sumBy(list, (t) => (settled(t) ? t.actual : 0)),
      counted: sumBy(list, travelAmount),
      open: list.filter((t) => !settled(t)).length,
    })).sort((a, b) => b.counted - a.counted);
    return (
      <FinTable
        key={key}
        title={`Travel ${label.toLowerCase()}-wise`}
        subtitle={subtitle}
        rows={grouped}
        columns={[
          { key: 'name', label },
          { key: 'trips', label: 'Trips', type: 'num', total: true },
          { key: 'booking', label: 'Booking amount', type: 'money' },
          { key: 'actual', label: 'Actual settled', type: 'money' },
          { key: 'counted', label: 'Counted (T)', type: 'money' },
          { key: 'open', label: 'Not settled', type: 'num', total: true },
        ]}
      />
    );
  };

  return (
    <>
      <p className="fin-note">Counted amount = actual expense when settled, otherwise the booking amount. Excluded bookings count as zero.</p>
      {tab === 'bookings' && <FinTable title="Travel bookings (DT-MIS)" subtitle={subtitle} columns={columns} rows={rows} />}
      {tab === 'employee' && summary('employee', 'Employee', (t) => String(t.employee ?? ''), names.person)}
      {tab === 'project' && summary('project', 'Project', (t) => String(t.project ?? ''), (k) => (k ? `${names.jobNo(k)} ${names.project(k)}` : 'No project'))}
      {tab === 'service' && summary('service', 'Service', (t) => t.service ?? '', (k) => k || 'Not recorded')}
      {editing && (
        <EditDialog
          title={`Adjust travel — ${names.person(editing.employee)}`}
          intro="The DT-MIS booking is not changed. The adjustment is kept separately and can be reverted."
          recordType="travel"
          recordId={editing.id}
          edited={editing.edited}
          onClose={() => setEditing(null)}
          fields={[
            { key: 'actual', label: 'Actual expense (₹)', type: 'number', value: editing.actual },
            { key: 'project', label: 'Project', type: 'select', value: editing.project, required: true, options: (data.projects ?? []).filter((p) => p.id !== 'DT-INT').map((p) => ({ value: p.id, label: `${p.jobNo ?? ''} ${p.name}`.trim() })) },
            { key: 'purpose', label: 'Purpose', value: editing.purpose },
            { key: 'excluded', label: 'Exclude from travel cost', type: 'checkbox', value: editing.excluded },
          ]}
        />
      )}
    </>
  );
}
