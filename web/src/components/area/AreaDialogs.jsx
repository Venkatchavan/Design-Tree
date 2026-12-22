import AreaActionDialog from './AreaActionDialog.jsx';
import AreaEntryDetailDialog from './AreaEntryDetailDialog.jsx';
import AreaEntryDialog from './AreaEntryDialog.jsx';
import AreaRequestDialog from './AreaRequestDialog.jsx';
import AreaSubmitDialog from './AreaSubmitDialog.jsx';
import AreaVariationDialog from './AreaVariationDialog.jsx';
import AreaVariationHistoryDialog from './AreaVariationHistoryDialog.jsx';
import AreaViewSubmissionDialog from './AreaViewSubmissionDialog.jsx';

// 22 Dec 2026: the one open dialog. The key gives each record its own fresh form.
const DIALOGS = {
  entryForm: AreaEntryDialog,
  entryDetail: AreaEntryDetailDialog,
  submit: AreaSubmitDialog,
  viewSub: AreaViewSubmissionDialog,
  request: AreaRequestDialog,
  action: AreaActionDialog,
  variationForm: AreaVariationDialog,
  variationHistory: AreaVariationHistoryDialog,
};

export default function AreaDialogs({ ctx, dialog, onClose }) {
  const Dialog = DIALOGS[dialog.type];
  const key = [dialog.type, dialog.action, dialog.id, dialog.key, dialog.stage].filter(Boolean).join('|');
  return <Dialog key={key} ctx={ctx} dialog={dialog} onClose={onClose} />;
}
