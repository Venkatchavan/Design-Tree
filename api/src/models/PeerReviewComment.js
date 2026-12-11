import mongoose from 'mongoose';

// 09 Dec 2026: Peer Review Comments & Follow-up. An internal tracker the SPOC
// keeps for comments received from the (external) peer reviewer on drawings,
// the DBR and the soil report, and for the project team's response to each.
// The peer reviewer has no DT-MIS access, so the SPOC enters their comments.
export const PRC_ITEM_TYPES = ['Drawing', 'DBR', 'Soil Report'];
export const PRC_TABS = ['drawings', 'dbr-soil'];
export const PRC_ROLES = ['PTL', 'TL', 'Sr TL', 'ATD'];
export const PRC_STATUSES = [
  'New',
  'Pending with Team',
  'In Progress',
  'Addressed by Team',
  'Resubmitted to Peer Reviewer',
  'Further Revision Required',
  'Closed',
];
// Statuses a project team member (assignee / lead) may set.
export const PRC_TEAM_STATUSES = ['Pending with Team', 'In Progress', 'Addressed by Team'];
export const tabOfItemType = (itemType) => (itemType === 'Drawing' ? 'drawings' : 'dbr-soil');

const responseSchema = new mongoose.Schema(
  {
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    status: { type: String, enum: PRC_STATUSES },
    note: { type: String, trim: true, maxlength: 2000 },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const peerReviewCommentSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    // Service label as shown in the UI (Structural, Mechanical, ...).
    service: { type: String, trim: true, required: true, maxlength: 60 },
    tab: { type: String, enum: PRC_TABS, required: true },
    itemType: { type: String, enum: PRC_ITEM_TYPES, required: true },
    // Drawing number / document reference.
    ref: { type: String, trim: true, required: true, maxlength: 200 },
    title: { type: String, trim: true, maxlength: 300 },
    rev: { type: String, trim: true, maxlength: 40 },
    reviewerName: { type: String, trim: true, maxlength: 200 },
    commentDate: { type: Date },
    comment: { type: String, trim: true, required: true, maxlength: 5000 },
    assignedRole: { type: String, enum: PRC_ROLES },
    assignedTo: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
    target: { type: Date, required: true },
    status: { type: String, enum: PRC_STATUSES, default: 'New' },
    responses: [responseSchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

peerReviewCommentSchema.index({ project: 1, service: 1, tab: 1 });
peerReviewCommentSchema.index({ assignedTo: 1 });

export const PeerReviewComment =
  mongoose.models.PeerReviewComment ?? mongoose.model('PeerReviewComment', peerReviewCommentSchema);
