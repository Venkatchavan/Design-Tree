import mongoose from 'mongoose';

// 04 Dec 2026: DT-MIS Escalation Management Module. SPOCs are the only
// initiators; TL/PTL → ATD/TD → Associate Director → Executive / Founding
// Directors acknowledge, act, forward, assign and resolve. `history` keeps
// every comment, action, status change and timestamp (append-only: the
// controller only ever $pushes to it).
export const ESCALATION_CATEGORIES = [
  'Technical Issues',
  'Project Delays',
  'Resource Requirements',
  'Team / Interdepartmental Coordination',
  'Pending Approvals',
  'Client / Architect Dependencies',
  'Administrative Issues',
  'Software / DT-MIS Issues',
  'Management Decisions',
];
export const ESCALATION_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
export const ESCALATION_STATUSES = [
  'Submitted',
  'Pending Acknowledgement',
  'Acknowledged',
  'In Progress',
  'Forwarded',
  'Awaiting Information',
  'Resolved',
  'Closed',
];
// Escalation levels in workflow order. Level 0 is the SPOC (initiator only).
export const ESCALATION_LEVELS = [
  { level: 1, label: 'TL / PTL', roles: ['team_lead'] },
  { level: 2, label: 'ATD / TD', roles: ['assoc_technical_director', 'technical_director'] },
  { level: 3, label: 'Associate Director', roles: ['associate_director'] },
  { level: 4, label: 'Executive / Founding Directors', roles: ['executive_director', 'founding_director'] },
];
export const ESCALATION_MANAGEMENT_ROLES = ESCALATION_LEVELS.flatMap((l) => l.roles);
// 30 Dec 2026 (client PDF p2): the GBS login raises and tracks escalations as a SPOC does.
export const ESCALATION_RAISER_ROLES = ['coordinator', 'gbs'];
export const ESCALATION_ROLES = [...ESCALATION_RAISER_ROLES, ...ESCALATION_MANAGEMENT_ROLES];
export const levelOfRole = (role) => ESCALATION_LEVELS.find((l) => l.roles.includes(role))?.level ?? 0;

const historySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    action: { type: String, trim: true, required: true },
    note: { type: String, trim: true, maxlength: 2000 },
    fromStatus: String,
    toStatus: String,
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    toName: { type: String, trim: true },
  },
  { _id: true },
);

const escalationSchema = new mongoose.Schema(
  {
    number: { type: String, trim: true, unique: true, index: true },
    scope: { type: String, enum: ['Project', 'Service'], required: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    service: { type: String, trim: true, maxlength: 60 },
    branch: { type: String, trim: true, index: true },
    category: { type: String, enum: ESCALATION_CATEGORIES, required: true },
    priority: { type: String, enum: ESCALATION_PRIORITIES, required: true, index: true },
    subject: { type: String, trim: true, required: true, maxlength: 200 },
    description: { type: String, trim: true, required: true, maxlength: 4000 },
    requiredBy: { type: Date, required: true },
    confidential: { type: Boolean, default: false, index: true },
    status: { type: String, enum: ESCALATION_STATUSES, default: 'Submitted', index: true },
    raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    raisedByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    // The responsible authority right now, its level and department.
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    level: { type: Number, min: 1, max: 4, required: true },
    department: { type: String, trim: true, index: true },
    // Everyone who has held the escalation (for visibility of confidential items).
    involved: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true }],
    acknowledgedAt: Date,
    resolvedAt: Date,
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolution: { type: String, trim: true, maxlength: 2000 },
    closedAt: Date,
    pendingReminderAt: Date,
    history: [historySchema],
  },
  { timestamps: true },
);

export const Escalation =
  mongoose.models.Escalation ?? mongoose.model('Escalation', escalationSchema);
