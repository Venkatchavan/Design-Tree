import { sendTransmittalPdf } from '../utils/transmittalPdf.js';
import { build as buildDrawingList, branchLabel, monthBounds } from '../utils/drawingListReport.js';
import { sendDrawingListPdf, sendDrawingListXlsx } from '../utils/drawingListExport.js';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { SpocAllocation } from '../models/SpocAllocation.js';
import { Team } from '../models/Team.js';
import { TransmittalRecord } from '../models/TransmittalRecord.js';
import { User } from '../models/User.js';
import { makeCrud } from '../utils/crud.js';
import { directorTeams } from '../utils/directorTeams.js';
import {
  transmittalRecordSchema,
  transmittalRecordStatusSchema,
  transmittalRecordUpdateSchema,
} from '../validation/phase3.schema.js';

const FULL_REGISTER_ROLES = [
  'founding_director',
  'working_director',
  'executive_director',
  'admin_billing',
  'associate_director',
  'technical_director',
  'assoc_technical_director',
  'design_mgmt_head',
];

export async function scopedProjectIds(userId) {
  const me = await User.findById(userId);
  if (!me?.employee) return [];
  const [teams, allocs] = await Promise.all([
    Team.find({
      $or: [{ lead: me.employee }, { 'members.employee': me.employee }],
    }).select('projects'),
    SpocAllocation.find({ coordinator: me.employee, status: 'Approved' }).select('project'),
  ]);
  const ids = new Set();
  for (const t of teams) {
    for (const p of t.projects ?? []) ids.add(p.toString());
  }
  for (const a of allocs) {
    if (a.project) ids.add(a.project.toString());
  }
  return [...ids];
}

export async function listRecords(req, res, next) {
  try {
    const filter = {};
    if (req.query.service) filter.service = req.query.service;
    if (req.query.search) {
      const rx = new RegExp(
        req.query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i',
      );
      filter.$or = [{ trNo: rx }, { projectName: rx }, { team: rx }];
    }
    if (!FULL_REGISTER_ROLES.includes(req.user.role)) {
      const ids = await scopedProjectIds(req.user.id);
      filter.project = { $in: ids };
    }
    if (req.query.project) {
      if (filter.project?.$in && !filter.project.$in.includes(req.query.project)) return res.status(200).json({ items: [], total: 0, summary: {} });
      filter.project = req.query.project;
    }
    if (req.query.projects) {
      const selected = String(req.query.projects).split(',').filter(id => /^[a-f0-9]{24}$/i.test(id));
      const allowed = filter.project?.$in;
      filter.project = { $in: allowed ? selected.filter(id => allowed.includes(id)) : selected };
    }
    for (const key of ['docType', 'print', 'dept']) if (req.query[key]) filter[key] = req.query[key];
    // "Others" also covers custom print types typed in by the user.
    if (req.query.print === 'Others') filter.print = { $exists: true, $nin: ['', null, 'Blue Prints', 'White Prints', 'Original Tracings', 'Document'] };
    if (req.query.from || req.query.to) filter.date = { ...(req.query.from ? { $gte: new Date(req.query.from) } : {}), ...(req.query.to ? { $lte: new Date(req.query.to + 'T23:59:59.999Z') } : {}) };
    if (req.query.format === 'pdf') {
      const rows = await TransmittalRecord.find(filter).populate('project', 'name code jobNumber').sort({ date: -1 });
      return sendTransmittalPdf(res, rows, req.query);
    }
    const [items, total] = await Promise.all([
      TransmittalRecord.find(filter)
        .populate('project', 'name code jobNumber branch')
        .sort({ date: -1 })
        .limit(500),
      TransmittalRecord.countDocuments(filter),
    ]);
    const agg = await TransmittalRecord.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          transmittals: { $sum: 1 },
          sheets: { $sum: '$total' },
          projects: { $addToSet: '$project' },
        },
      },
    ]);
    const summary = agg[0] ?? { transmittals: 0, sheets: 0, projects: [] };
    return res.status(200).json({
      items,
      total,
      summary: {
        transmittals: summary.transmittals,
        sheets: summary.sheets ?? 0,
        projects: summary.projects?.length ?? 0,
      },
    });
  } catch (err) {
    return next(err);
  }
}

const crud = makeCrud(TransmittalRecord, {
  scopedByProject: true,
  create: transmittalRecordSchema,
  update: transmittalRecordUpdateSchema,
  populate: [{ path: 'project', select: 'name code jobNumber branch' }],
});

async function employeeBranchOf(userId) {
  const me = await User.findById(userId).select('employee').lean();
  const emp = me?.employee ? await Employee.findById(me.employee).select('branch').lean() : null;
  return String(emp?.branch ?? '').trim();
}

async function loggingBranch(userId, projectId) {
  const own = await employeeBranchOf(userId);
  if (own || !projectId) return own;
  const proj = await Project.findById(projectId).select('branch').lean();
  return String(proj?.branch ?? '').trim();
}

export async function createRecord(req, res, next) {
  const parsed = transmittalRecordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Invalid data.' });
  }
  try {
    if (req.user.role === 'team_lead' || req.user.role === 'assoc_technical_director') {
      const assignedProjects = await scopedProjectIds(req.user.id);
      if (req.user.role === 'assoc_technical_director') {
        for (const t of (await directorTeams(req.user)) ?? []) {
          for (const p of t.projects ?? []) assignedProjects.push(String(p?._id ?? p));
        }
      }
      if (!assignedProjects.includes(String(parsed.data.project))) {
        return res.status(403).json({ message: 'You can only log transmittals for your assigned team projects.' });
      }
    }
    // Branch is never typed: it comes from the logging user's employee
    // record, else the project's branch (Drawing List report, 15 Dec 2026).
    const branch = await loggingBranch(req.user.id, parsed.data.project);
    // Create directly: re-parsing would reject the injected createdBy key.
    const doc = await TransmittalRecord.create({
      ...parsed.data,
      status: parsed.data.status ?? 'Issued',
      ...(branch ? { branch } : {}),
      createdBy: req.user.id,
    });
    return res.status(201).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

export async function updateRecord(req, res, next) {
  const parsed = transmittalRecordUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Invalid data.' });
  }
  req.body = parsed.data;
  return crud.update(req, res, next);
}

export const getRecord = crud.get;

// PATCH /:id/status - the row's creator or Admin/Billing issues a Draft or
// cancels a row; Draft and Cancelled rows are left out of the Drawing List.
export async function setRecordStatus(req, res, next) {
  const parsed = transmittalRecordStatusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid data.' });
  try {
    const doc = await TransmittalRecord.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    const own = doc.createdBy && String(doc.createdBy) === String(req.user.id);
    if (!own && req.user.role !== 'admin_billing') {
      return res.status(403).json({ message: 'Only the person who logged this transmittal, or Admin, can change its status.' });
    }
    doc.status = parsed.data.status;
    doc.statusReason = parsed.data.reason || undefined;
    await doc.save();
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

const DRAWING_LIST_ROLES = [
  'team_lead',
  'assoc_technical_director',
  'technical_director',
  'associate_director',
  'executive_director',
  'founding_director',
  'working_director',
  'design_mgmt_head',
];

// GET /reports/drawing-list?month=YYYY-MM&branch=ALL|<label>&format=json|pdf|xlsx
export async function drawingListReport(req, res, next) {
  try {
    if (!DRAWING_LIST_ROLES.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have access to the Drawing List report.' });
    }
    const now = new Date();
    const month = String(req.query.month ?? `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`);
    const bounds = monthBounds(month);
    if (!bounds) return res.status(400).json({ message: 'Month must be YYYY-MM.' });
    const format = String(req.query.format ?? 'json');
    if (!['json', 'pdf', 'xlsx'].includes(format)) return res.status(400).json({ message: 'Format must be json, pdf or xlsx.' });
    let branch = String(req.query.branch ?? 'ALL').trim() || 'ALL';
    const teamLead = req.user.role === 'team_lead';
    if (teamLead) {
      // A TL only ever sees their own branch, whatever was asked for.
      const own = branchLabel(await employeeBranchOf(req.user.id));
      if (!own) return res.status(403).json({ message: 'Your branch is not set on your employee record; ask HR to set it.' });
      branch = own;
    }
    const [rows, employees] = await Promise.all([
      TransmittalRecord.find({
        date: { $gte: bounds.windowStart, $lt: bounds.end },
        status: { $nin: ['Draft', 'Cancelled'] },
      })
        .select('date branch dept service team docType rev qty sets total trNo projectName status createdBy')
        .lean(),
      Employee.find({}).select('firstName lastName status').lean(),
    ]);
    const roster = employees.map((e) => ({
      name: `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim(),
      status: e.status,
    }));
    // A TL must not see other people's rows that lack a branch.
    const visible = teamLead
      ? rows.filter((r) => String(r.branch ?? '').trim() || String(r.createdBy) === String(req.user.id))
      : rows;
    const model = buildDrawingList({ month, branch, rows: visible, roster, today: now });
    if (format === 'pdf') return sendDrawingListPdf(res, model);
    if (format === 'xlsx') return sendDrawingListXlsx(res, model);
    return res.status(200).json({ report: model });
  } catch (err) {
    return next(err);
  }
}
