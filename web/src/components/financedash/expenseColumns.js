// Columns of an operating expense / overhead entry table (screen and Excel).
import { createElement } from 'react';
import { SourceTag } from './FinBits.jsx';
import { num } from './finFormat.js';

export const counted = (x) => (x.excluded ? 0 : num(x.amount));

export function expenseColumns({ names, canEdit, onEdit }) {
  return [
    { key: 'month', label: 'Month', type: 'month', edit: (x) => x.edited?.month },
    { key: 'category', label: 'Category', edit: (x) => x.edited?.category },
    { key: 'description', label: 'Description', wrap: true },
    { key: 'allocation', label: 'Allocation', value: (x) => (x.allocation === 'common' ? 'Common' : x.allocation === 'department' ? 'Department' : 'Project'), edit: (x) => x.edited?.allocation },
    { key: 'for', label: 'Charged to', wrap: true, value: (x) => (x.allocation === 'department' ? names.department(x.department) : x.allocation === 'project' ? names.project(x.project) : 'All departments') },
    { key: 'region', label: 'Office region', value: (x) => x.region || 'Company-wide', edit: (x) => x.edited?.region },
    { key: 'amount', label: 'Amount', type: 'money', value: counted, edit: (x) => x.edited?.amount },
    { key: 'status', label: 'Counted', value: (x) => (x.excluded ? 'Excluded' : 'Yes'), edit: (x) => x.edited?.excluded },
    { key: 'source', label: 'Source', value: (x) => x.source ?? 'manual', render: (x) => createElement(SourceTag, { source: x.source }) },
    { key: 'files', label: 'Documents', type: 'num', value: (x) => x.files?.length ?? 0 },
    ...(canEdit ? [{ key: 'act', label: 'Change', value: () => '', render: (x) => createElement('button', { type: 'button', className: 'approve-btn', onClick: () => onEdit(x) }, 'Edit') }] : []),
  ];
}
