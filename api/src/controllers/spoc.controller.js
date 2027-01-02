import { addHours } from '../utils/workHours.js';
import { workDateFilter, dayStart, workDate } from '../utils/workDates.js';
import { canReadProject, narrowByProject, projectScopeIds } from '../utils/projectScope.js';
import { Employee } from '../models/Employee.js';
import { SiteVisit } from '../models/SiteVisit.js';
import { SpocEntry } from '../models/SpocEntry.js';
import { User } from '../models/User.js';
import { WorkEntry } from '../models/WorkEntry.js';
import { spocEntrySchema } from '../validation/phase2.schema.js';
import { MAN_HOUR_EXEMPT_ROLES } from '../config/roles.js';

// 15 Dec 2026: the QA/QC head logs no man-hours of their own; kept local so the shared
// exempt list (used by other screens) is unchanged.
// 24 Dec 2026: the Finance Head too, now that Update Work Progress is off that menu.
const GATE_EXEMPT_ROLES = [...MAN_HOUR_EXEMPT_ROLES, 'qaqc_head', 'finance'];

function todayRange() {
  const start = dayStart(workDate());
  return { start, now: new Date() };
}

async function resolveEmployee(req, explicitId) {
  if (explicitId) return Employee.findById(explicitId);
  const me = await User.findById(req.user.id);
  if (!me?.employee) return null;
  return Employee.findById(me.employee);
}

export async function createSpocEntry(req, res, next) {
  try {
    const parsed = spocEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid data.' });
    }
    const me = await User.findById(req.user.id).select('employee');
    if (parsed.data.employee && String(parsed.data.employee) !== String(me?.employee)) return res.status(403).json({ message: 'Log your own daily work.' });
    if (!await canReadProject(req.user, parsed.data.project)) return res.status(403).json({ message: 'Project is not assigned to you.' });
    const employee = await resolveEmployee(req, parsed.data.employee);
    if (!employee) {
      return res.status(400).json({
        message: 'No linked employee record. Pass an employee id.',
      });
    }
    const doc = await SpocEntry.create({
      ...parsed.data,
      date: parsed.data.date ?? new Date(),
      employee: employee._id,
      createdBy: req.user.id,
    });
    return res.status(201).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

export async function listSpocEntries(req, res, next) {
  try {
    const filter = {};
    if (req.query.project) filter.project = req.query.project;
    if (req.query.mine !== 'true') narrowByProject(filter, 'project', await projectScopeIds(req.user));
    if (req.query.employee) filter.employee = req.query.employee;
    if (req.query.mine === 'true') {
      const me = await User.findById(req.user.id);
      if (!me?.employee)
        return res.status(200).json({ items: [], total: 0 });
      filter.employee = me.employee;
    }
    try { const dateFilter=workDateFilter(req.query); if(dateFilter) filter.date=dateFilter; }
    catch(err) { return res.status(400).json({message:err.message}); }
    const limit=Math.min(200,Math.max(1,Number(req.query.limit)||100));
    const offset=Math.max(0,Number(req.query.offset)||0);
    const total=await SpocEntry.countDocuments(filter);
    const items = await SpocEntry.find(filter)
      .populate('employee', 'firstName lastName empId')
      .populate('project', 'name code jobNumber branch')
      .sort({ date: -1, _id: -1 })
      .skip(offset).limit(limit);
    return res.status(200).json({ items, total, offset, limit });
  } catch (err) {
    return next(err);
  }
}

// Sign-out gate data (§2.6): has this user recorded man-hours today?
// Directive roles (founding → assoc technical) + externals + superuser are exempt:
// no own entry required, view-only for others' hours.
export async function manHourStatus(req, res, next) {
  try {
    const role = req.user.role;
    if (GATE_EXEMPT_ROLES.includes(role)) {
      return res
        .status(200)
        .json({ required: false, logged: true, hours: 0 });
    }
    const me = await User.findById(req.user.id);
    if (!me?.employee) {
      return res
        .status(200)
        .json({ required: true, logged: false, hours: 0 });
    }
    const { start, now } = todayRange();
    const [entries, spoc, visits] = await Promise.all([
      WorkEntry.find({
        employee: me.employee,
        date: { $gte: start, $lte: now },
      }),
      SpocEntry.find({
        employee: me.employee,
        date: { $gte: start, $lte: now },
      }),
      // 2 Jan 2027: QA/QC logs its hours in Work tracking (site visits).
      role === 'qaqc' ? SiteVisit.find({ employee: me.employee, date: { $gte: start, $lte: now } }).select('hoursSpent').lean() : [],
    ]);
    const hours = addHours(
      entries.reduce((sum,e) => addHours(sum,e.hours,...(e.otherHours??[]).map(row=>row.hours)),0),
      spoc.reduce((sum,e) => addHours(sum,e.totalHours),0),
      visits.reduce((sum,v) => addHours(sum,v.hoursSpent??0),0),
    );
    return res
      .status(200)
      .json({ required: true, logged: hours > 0, hours });
  } catch (err) {
    return next(err);
  }
}

// The employee named by teamViewOf (empId, email or full name); null unless exactly one active match.
async function teamViewSpoc(self) {
  const norm = (v) => String(v ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const key = norm(self?.teamViewOf);
  if (!key) return null;
  const people = await Employee.find({ status: { $ne: 'Exited' } }).select('empId email firstName middleName lastName').lean();
  const hits = people.filter((e) => [e.empId, e.email, [e.firstName, e.lastName].filter(Boolean).join(' '), [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ')].some((v) => norm(v) === key));
  return hits.length === 1 && String(hits[0]._id) !== String(self._id) ? hits[0] : null;
}

export async function myAllocations(req, res, next) {
  try {
    const { SpocAllocation } = await import('../models/SpocAllocation.js');
    // 21 Dec 2026: Admin has the SPOC workspace too and covers every SPOC's allocations.
    if (req.user.role === 'admin_billing') {
      const all = await SpocAllocation.find({ status: 'Approved', active: { $ne: false } })
        .populate('project', 'name code jobNumber branch currentStage status')
        .populate('coordinator', 'firstName lastName empId designation')
        .sort({ createdAt: -1 });
      const items = all.filter((a) => a.project);
      return res.status(200).json({ items, total: items.length });
    }
    const me = await User.findById(req.user.id);
    if (!me?.employee) return res.status(200).json({ items: [], total: 0 });
    const items = await SpocAllocation.find({ coordinator: me.employee })
      .populate('project', 'name code jobNumber branch currentStage status');
    // 15 Dec 2026: a SPOC who also sees another SPOC's team (Employee.teamViewOf) reads that
    // SPOC's allocations too, flagged viaTeamOf. Logging and changes stay with the owner.
    const owner = await teamViewSpoc(await Employee.findById(me.employee).select('teamViewOf').lean());
    if (owner) {
      const viaTeamOf = [owner.firstName, owner.middleName, owner.lastName].filter(Boolean).join(' ');
      const own = new Set(items.map((a) => String(a._id)));
      const shared = await SpocAllocation.find({ coordinator: owner._id })
        .populate('project', 'name code jobNumber branch currentStage status');
      const all = [...items, ...shared.filter((a) => !own.has(String(a._id))).map((a) => ({ ...a.toObject(), viaTeamOf }))];
      return res.status(200).json({ items: all, total: all.length });
    }
    return res.status(200).json({ items, total: items.length });
  } catch (err) {
    return next(err);
  }
}

// Admin/DMH visibility into allocations (Project Team → Admin sharing).
export async function listAllocations(req, res, next) {
  try {
    const { SpocAllocation } = await import('../models/SpocAllocation.js');
    const filter = {};
    if (req.query.project) filter.project = req.query.project;
    if (req.query.status) filter.status = req.query.status;
    narrowByProject(filter, 'project', await projectScopeIds(req.user));
    const items = await SpocAllocation.find(filter)
      .populate('project', 'name code jobNumber branch currentStage status')
      .populate('coordinator', 'firstName lastName empId designation')
      .sort({ createdAt: -1 })
      .limit(200);
    return res.status(200).json({ items, total: items.length });
  } catch (err) {
    return next(err);
  }
}

export async function listAllAllocations(req, res, next) {
  try {
    const { SpocAllocation } = await import('../models/SpocAllocation.js');
    const filter = {};
    if (req.query.project) filter.project = req.query.project;
    if (req.query.status) filter.status = req.query.status;
    const items = await SpocAllocation.find(filter)
      .populate('project', 'name code jobNumber branch currentStage status')
      .populate('coordinator', 'firstName lastName empId designation')
      .sort({ createdAt: -1 })
      .limit(200);
    return res.status(200).json({ items, total: items.length });
  } catch (err) {
    return next(err);
  }
}

// Proposed → Approved gate for the Admin-assigns-SPOC flow. The SPOC
// self-record path (recordAllocation) stays force-Approved so the
// initiation walkthrough expectation is unchanged.
export async function setAllocationStatus(req, res, next) {
  try {
    const { SpocAllocation } = await import('../models/SpocAllocation.js');
    const { status } = req.body ?? {};
    if (!['Proposed', 'Approved'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status.' });
    }
    const doc = await SpocAllocation.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, returnDocument: 'after', runValidators: true },
    );
    if (!doc) return res.status(404).json({ message: 'Allocation not found.' });
    if (status === 'Approved') {
      try {
        const { userIdsForEmployees, notify, allocatedToYou } = await import('../models/Notification.js');
        const users = await userIdsForEmployees([doc.coordinator]);
        if (users.length) {
          const { Project } = await import('../models/Project.js');
          const project = await Project.findById(doc.project).select('name code jobNumber').lean();
          await notify({
            users,
            project: doc.project,
            link: { view: 'project-detail', id: String(doc.project) },
            title: allocatedToYou(project),
            detail: 'This project is now available in your SPOC dashboard.',
            type: 'spoc-allocation-approved',
          });
        }
      } catch (err) {
        // Keep assignment approval successful if its notification cannot be delivered.
        console.error('Failed to notify SPOC about project assignment:', err);
      }
    }
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

// Team-proposed allocation (lands as Proposed for DMH/Admin approval).
export async function proposeAllocation(req, res, next) {
  try {
    const { SpocAllocation } = await import('../models/SpocAllocation.js');
    const { project, coordinator, services } = req.body ?? {};
    if (!project || !coordinator) {
      return res
        .status(400)
        .json({ message: 'project and coordinator are required.' });
    }
    if (!await canReadProject(req.user,project)) return res.status(403).json({message:'Project is not assigned to you.'});
    const doc = await SpocAllocation.findOneAndUpdate(
      { project, coordinator },
      {
        project,
        coordinator,
        services: services ?? [],
        status: 'Proposed',
        createdBy: req.user.id,
      },
      { upsert: true, new: true, returnDocument: 'after', runValidators: true },
    );
    return res.status(200).json({ item: doc });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: 'Allocation already recorded.' });
    }
    return next(err);
  }
}

export async function recordAllocation(req, res, next) {
  try {
    const { SpocAllocation } = await import('../models/SpocAllocation.js');
    const { project, coordinator, services } = req.body ?? {};
    if (!project || !coordinator) {
      return res
        .status(400)
        .json({ message: 'project and coordinator are required.' });
    }
    if (!await canReadProject(req.user,project)) return res.status(403).json({message:'Project is not assigned to you.'});
    const doc = await SpocAllocation.findOneAndUpdate(
      { project, coordinator },
      {
        project,
        coordinator,
        services: services ?? [],
        status: 'Approved',
        createdBy: req.user.id,
      },
      { upsert: true, new: true, returnDocument: 'after', runValidators: true },
    );
    return res.status(200).json({ item: doc });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: 'Allocation already recorded.' });
    }
    return next(err);
  }
}

// ── 02 Dec 2026: SPOC dashboard — Add services / Revise service with date ──
const DAY = /^\d{4}-\d{2}-\d{2}$/;
function parseDay(value) {
  const text = String(value ?? '').trim();
  if (!DAY.test(text)) return null;
  const date = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}
const sameDay = (a, b) => (a ? new Date(a).toISOString().slice(0, 10) : '') === (b ? new Date(b).toISOString().slice(0, 10) : '');

// The allotted SPOC edits their own allocation; Design Management heads and
// TDs (and superusers) may edit any allocation on a project they can read.
async function editableAllocation(req, res) {
  const { SpocAllocation } = await import('../models/SpocAllocation.js');
  const { sameService } = await import('../utils/stageTimeline.js');
  const alloc = await SpocAllocation.findById(req.params.id);
  if (!alloc) { res.status(404).json({ message: 'Allocation not found.' }); return null; }
  const me = await User.findById(req.user.id).select('employee name email');
  if (req.user.role === 'coordinator') {
    if (!me?.employee || String(me.employee) !== String(alloc.coordinator)) {
      res.status(403).json({ message: 'Only the allotted SPOC can change this project\'s services.' });
      return null;
    }
  } else if (!await canReadProject(req.user, alloc.project)) {
    res.status(403).json({ message: 'Project is not assigned to you.' });
    return null;
  }
  if (alloc.active === false) { res.status(400).json({ message: 'This allocation is no longer active.' }); return null; }
  return { alloc, me, sameService };
}

async function allocationResponse(res, alloc, status = 200) {
  await alloc.populate('project', 'name code jobNumber branch currentStage status');
  return res.status(status).json({ item: alloc });
}

export async function addAllocationServices(req, res, next) {
  try {
    const ctx = await editableAllocation(req, res);
    if (!ctx) return;
    const { alloc, me, sameService } = ctx;
    const rows = Array.isArray(req.body?.services) ? req.body.services : [];
    if (!rows.length) return res.status(400).json({ message: 'Choose at least one service to add.' });
    const added = [];
    for (const row of rows) {
      const service = String(row?.service ?? '').trim();
      const date = parseDay(row?.date);
      if (!service) return res.status(400).json({ message: 'Every row needs a service.' });
      if (!date) return res.status(400).json({ message: `Enter a valid target date for ${service}.` });
      if ([...(alloc.services ?? []), ...added.map((a) => a.service)].some((s) => sameService(s, service))) {
        return res.status(409).json({ message: `${service} is already allocated on this project. Use Revise service to change it.` });
      }
      added.push({ service, date });
    }
    const byName = me?.name ?? me?.email ?? '';
    alloc.services = [...(alloc.services ?? []), ...added.map((a) => a.service)];
    alloc.serviceDates = [...(alloc.serviceDates ?? []), ...added];
    alloc.serviceRevisions = [
      ...(alloc.serviceRevisions ?? []),
      ...added.map((a) => ({ action: 'Added', toService: a.service, toDate: a.date, reason: String(req.body?.reason ?? '').trim() || undefined, by: req.user.id, byName })),
    ];
    await alloc.save();
    return allocationResponse(res, alloc);
  } catch (err) {
    return next(err);
  }
}

export async function reviseAllocationService(req, res, next) {
  try {
    const ctx = await editableAllocation(req, res);
    if (!ctx) return;
    const { alloc, me, sameService } = ctx;
    const current = String(req.body?.service ?? '').trim();
    const revised = String(req.body?.newService ?? '').trim() || current;
    const date = parseDay(req.body?.date);
    const reason = String(req.body?.reason ?? '').trim();
    const index = (alloc.services ?? []).findIndex((s) => s === current);
    if (index < 0) return res.status(404).json({ message: `${current || 'That service'} is not allocated on this project.` });
    if (!date) return res.status(400).json({ message: 'Enter a valid revised date.' });
    if (!reason) return res.status(400).json({ message: 'Give a reason for the revision.' });
    if (revised !== current && alloc.services.some((s, i) => i !== index && sameService(s, revised))) {
      return res.status(409).json({ message: `${revised} is already allocated on this project.` });
    }
    const dates = [...(alloc.serviceDates ?? [])].map((d) => ({ service: d.service, date: d.date }));
    const dateIndex = dates.findIndex((d) => d.service === current);
    const fromDate = dateIndex >= 0 ? dates[dateIndex].date : undefined;
    if (revised === current && sameDay(fromDate, date)) {
      return res.status(400).json({ message: 'Change the service or the date to record a revision.' });
    }
    if (dateIndex >= 0) dates[dateIndex] = { service: revised, date };
    else dates.push({ service: revised, date });
    alloc.services = alloc.services.map((s, i) => (i === index ? revised : s));
    alloc.serviceDates = dates;
    alloc.serviceRevisions = [
      ...(alloc.serviceRevisions ?? []),
      { action: 'Revised', fromService: current, toService: revised, fromDate, toDate: date, reason, by: req.user.id, byName: me?.name ?? me?.email ?? '' },
    ];
    await alloc.save();
    return allocationResponse(res, alloc);
  } catch (err) {
    return next(err);
  }
}
