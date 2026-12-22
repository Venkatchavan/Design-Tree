// 22 Dec 2026: wording and API call of each confirm-with-comment action.
import { areaApi } from '../../lib/areaApi.js';
import { fmtSft, periodLabel } from '../../lib/areaRules.js';
import { builtUp, findEntry } from './areaFormat.js';

export function describeAction(ctx, { action, key, id }) {
  if (key) {
    const [project, stage, service, period] = key.split('||');
    const target = { project, stage, service, period };
    const rows = ctx.rules.find(target);
    const about = `${ctx.projectLabel(project)} · ${service} · ${stage} · ${periodLabel(period)} · ${rows.length} entries · ${fmtSft(builtUp(rows))} SFT built-up`;
    return {
      approve: {
        title: 'Approve submission', about, button: 'Approve', done: 'Approved',
        info: 'Approved records are permanently locked. They change only through an authorised correction or archive request.',
        run: () => areaApi.approve(target),
      },
      return: {
        title: 'Return for correction', about, button: 'Return for correction', done: 'Returned for correction', danger: true,
        field: 'What needs correcting', required: true, placeholder: 'Sent to the department and kept in the audit log',
        run: (comment) => areaApi.returnSubmission({ ...target, comment }),
      },
      reopen: {
        title: 'Reopen submission', about, button: 'Reopen', done: 'Reopened for correction', danger: true,
        field: 'Reason for reopening', required: true, placeholder: 'Sent to the department and kept in the audit log',
        run: (comment) => areaApi.reopen({ ...target, comment }),
      },
    }[action];
  }

  if (action === 'authorise' || action === 'reject') {
    const request = ctx.state.requests.find((r) => r.requestId === id);
    const approve = action === 'authorise';
    return {
      title: `${approve ? 'Authorise' : 'Reject'} ${id}`,
      about: request && `${ctx.projectLabel(request.project)} · ${request.entryId} · ${request.reason}`,
      button: approve ? 'Authorise' : 'Reject', done: `Request ${id} ${approve ? 'authorised' : 'rejected'}`, danger: !approve,
      field: 'Decision note (optional)',
      info: !approve ? 'The approved record stays unchanged.'
        : request?.type === 'archive' ? 'The record is removed from totals and stays in the register and history.'
          : 'A new revision is created with the corrected values; the old record is marked superseded and kept.',
      run: (note) => areaApi.decideRequest(id, { approve, ...(note && { note }) }),
    };
  }

  const entry = findEntry(ctx.ownEntries, id);
  const about = entry && `${ctx.projectLabel(entry.project)} · ${entry.structure} · ${entry.level} · ${entry.subcategory}`;
  if (action === 'delete') {
    return {
      title: `Delete draft ${id}?`, about, button: 'Delete draft', cancel: 'Keep it', done: 'Draft deleted', danger: true,
      info: 'The entry leaves your submission and totals. It stays in the register as archived and in the revision history.',
      run: () => areaApi.deleteEntry(id),
    };
  }
  return {
    title: `Authorise exception · ${id}`, about, button: 'Authorise exception', done: `Exception authorised for ${id}`,
    field: 'Note (optional)', info: entry?.variationReason ? `Reason given: ${entry.variationReason}` : 'No reason has been given for this area.',
    run: (note) => areaApi.authoriseException(id, note ? { note } : {}),
  };
}
