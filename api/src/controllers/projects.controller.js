import { directoryPage } from '../utils/directoryPage.js';
import { directorTeams } from '../utils/directorTeams.js';
import { eligibleSpocs } from '../utils/spocOptions.js';
import { Team } from '../models/Team.js';
import { Employee } from '../models/Employee.js';
import { User } from '../models/User.js';
import { expandServices, isPeerReviewService } from '../config/services.js';
import {
  OPEN_STATUSES,
  PROJECT_STATUSES,
  RUNNING_STATUSES,
  Project,
  SERVICES,
  STAGES,
} from '../models/Project.js';
import {
  activateProjectSchema,
  finalApprovalSchema,
  projectSchema,
  projectUpdateSchema,
  projectHoldSchema,
  spocContactsSchema,
  directoryMembersSchema,
  currentNameSchema,
  teamConfirmationSchema,
  teamLeadsSchema,
} from '../validation/project.schema.js';
import { requireActiveBranch } from '../utils/branches.js';
import { projectScopeIds } from '../utils/projectScope.js';
import { allocationOptions } from '../utils/allocationOptions.js';
import { isSuperRole } from '../config/roles.js';
import { buildDirectory } from '../utils/projectDirectory.js';
import { SpocAllocation } from '../models/SpocAllocation.js';
import { syncLeadSpocs } from '../utils/leadSpoc.js';
import { STAGE_FINAL_APPROVER_EMAILS } from '../config/stageApproval.js';

async function projectVisible(user, id) {
  const ids = await projectScopeIds(user);
  return !ids || ids.includes(String(id));
}

// Only Admin/Billing may create/import projects (FD/WD superusers bypass via requireRole §3.4).
const CREATOR_ROLES = ['admin_billing'];

export { CREATOR_ROLES };

// Import metadata is server-managed: createProject accepts it from the
// import flow, updateProject strips it so edits cannot relink a project.
const SALESFORCE_FIELDS = [
  'salesforceRecordId',
  'salesforceObject',
  'salesforceProjectCode',
  'salesforceLastModifiedAt',
  'salesforceSyncedAt',
  'salesforceInstanceUrl',
];

const SALESFORCE_ID = /^(?:[A-Za-z0-9]{15}|[A-Za-z0-9]{18})$/;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 03 Dec 2026: role-based allocation notices. Everyone newly placed on the
// project's team (SPOC → PTL/TL, PTL/TL → Engineer) gets "The <name> Project has
// been allocated to you." — nobody else is told. Best-effort, never throws.
export async function notifyNewlyAllocated(project, previousRows = [], actorUserId) {
  try {
    const { notify, userIdsForEmployees, allocatedToYou } = await import('../models/Notification.js');
    const live = (rows) => rows.filter((r) => r?.employee && r.approvalStatus !== 'Proposed');
    const before = new Set(live(previousRows).map((r) => String(r.employee)));
    const added = [...new Set(live(project.principalTeamLeads ?? []).map((r) => String(r.employee)))].filter((e) => !before.has(e));
    for (const employee of added) {
      const rows = live(project.principalTeamLeads).filter((r) => String(r.employee) === employee);
      const users = (await userIdsForEmployees([employee])).filter((u) => String(u) !== String(actorUserId ?? ''));
      if (!users.length) continue;
      const lead = rows.some((r) => /team lead/i.test(String(r.role ?? '')));
      const services = [...new Set(rows.map((r) => r.service).filter(Boolean))].join(', ');
      await notify({
        users,
        project: project._id,
        link: { view: lead ? 'my-team' : 'my-work', id: String(project._id) },
        title: allocatedToYou(project),
        detail: [lead ? 'You are the Team Lead' : 'You are on the project team', services && `for ${services}`].filter(Boolean).join(' ') + '.',
        type: 'project-allocated',
      });
    }
  } catch {
    /* allocation is saved; the notice is best-effort */
  }
}

// 21 Dec 2026: `services` limits the sync to those services; every other team is left as it is.
export async function syncProjectLeadTeams(project, actorUserId, { services } = {}) {
  const only = services ? new Set(services.map((s) => expandServices([s]).join(' + ') || s)) : null;
  const groups = new Map();
  const unresolvedServices = new Set((project.principalTeamLeads ?? [])
    .filter(row => !row.employee && row.approvalStatus !== 'Proposed' && (row.name || row.names?.length))
    .map(row => expandServices([row.service]).join(' + ') || row.service));
  // 07 Dec 2026: a Peer Review assignment is not a regular project team under the
  // chosen lead (it showed in Sandeep's / Arpitha's own project lists). It goes to
  // DT Peer Review for the Peer Review team; any Peer Review team made before is
  // retired below with the other services no longer allocated.
  const peerReview = (project.principalTeamLeads ?? []).some(row => row.approvalStatus !== 'Proposed' && isPeerReviewService(row.service))
    || ((project.activation?.teamLead || project.activation?.teamLeads?.length) && isPeerReviewService(project.activation?.service));
  if (peerReview && (!only || [...only].some(isPeerReviewService))) {
    const { ensurePeerReviewPackage } = await import('./dtPeerReview.controller.js');
    await ensurePeerReviewPackage(project._id, actorUserId);
  }
  for (const row of project.principalTeamLeads ?? []) {
    if (!row.employee || row.approvalStatus === 'Proposed') continue;
    const service = expandServices([row.service]).join(' + ') || row.service;
    if (!service || unresolvedServices.has(service)) continue;
    if (only && !only.has(service)) continue;
    if (isPeerReviewService(service)) continue;
    if (!groups.has(service)) groups.set(service, []);
    groups.get(service).push(row);
  }
  for (const [service, rows] of groups) {
    const ids = [...new Set(rows.map((row) => String(row.employee)))];
    const leads = await User.find({ employee: { $in: ids }, role: 'team_lead' }).select('employee').lean();
    const leadIds = new Set(leads.map((u) => String(u.employee)));
    // Deterministic lead: the row the SPOC marked as team lead, else the first
    // team_lead login in saved row order (not database order).
    const ordered = [...rows.filter((row) => /^team lead$/i.test(String(row.role ?? '').trim())), ...rows];
    let lead = ordered.map((row) => String(row.employee)).find((id) => leadIds.has(id));
    // 28 Dec 2026: a TD / ATD recorded as the Team lead (client PDF p5) leads the team when no
    // team_lead login is on it; with a team_lead login on the service, that person still leads.
    if (!lead) {
      const directors = await User.find({ employee: { $in: ids }, role: { $in: ['technical_director', 'assoc_technical_director'] } }).select('employee').lean();
      const directorIds = new Set(directors.map((u) => String(u.employee)));
      lead = rows.filter((row) => /^team lead$/i.test(String(row.role ?? '').trim())).map((row) => String(row.employee)).find((id) => directorIds.has(id));
    }
    await Team.findOneAndUpdate(
      { allocationProject: project._id, allocationService: service },
      {
        $set: {
          name: `${project.jobNumber || project.code || project.name} - ${service}`,
          service,
          branch: project.branch,
          lead: lead || null,
          projects: [project._id],
          members: ids
            .filter((id) => String(lead) !== id)
            .map((employee) => ({ employee, allocation: 'Approved project allocation' })),
          active: true,
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true },
    );
  }
  const current = [...groups.keys(), ...unresolvedServices];
  await Team.updateMany(
    { allocationProject: project._id, allocationService: only ? { $in: [...only].filter((s) => !current.includes(s)) } : { $nin: current } },
    { $set: { active: false, projects: [] } },
  );
}

// Older nominations stored names only. Resolve an exact, unique employee name;
// ambiguous names remain visible for the SPOC to correct instead of guessing.
async function resolveAllocationNames(rows) {
  const normalized = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const employees = await Employee.find({ status: { $ne: 'Exited' } }).select('firstName middleName lastName empId').lean();
  const warnings = [];
  const expanded = rows.flatMap(original => {
    const row = original.toObject ? original.toObject() : { ...original };
    return row.names?.length ? row.names.map(name => ({ ...row, name, names: [], employee: row.names.length === 1 ? row.employee : undefined })) : [row];
  });
  const resolved = expanded.map(original => {
    const row = original.toObject ? original.toObject() : { ...original };
    if (row.employee || row.approvalStatus === 'Proposed' || !row.name) return row;
    const name = normalized(row.name);
    const matches = employees.filter(e => [e.empId, [e.firstName, e.lastName].filter(Boolean).join(' '),
      [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ')].some(value => normalized(value) === name));
    if (matches.length === 1) row.employee = matches[0]._id;
    else warnings.push(`${row.name}: ${matches.length ? 'multiple employees match; choose an employee' : 'no employee match; choose an employee'}.`);
    return row;
  });
  return { rows: resolved, warnings };
}

export async function reconcileProjectTeam(req, res, next) {
  try {
    if (!await projectVisible(req.user, req.params.id)) return res.status(404).json({ message: 'Project not found.' });
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    const resolved = await resolveAllocationNames(project.principalTeamLeads ?? []);
    project.principalTeamLeads = resolved.rows;
    await project.save();
    await syncProjectLeadTeams(project, req.user?.id);
    return res.json({ project, allocationWarnings: resolved.warnings });
  } catch (err) { return next(err); }
}

// Admin-only sequential identifiers for the New Project form, initialized
// above the highest existing value for the year so collisions are avoided.
async function nextSequence(name, usedCodes) {
  let max = 0;
  for (const code of usedCodes) {
    const m = /-(\d+)$/.exec(String(code ?? ''));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  const { Counter } = await import('../models/Counter.js');
  await Counter.findOneAndUpdate(
    { name },
    { $max: { seq: max } },
    { upsert: true },
  );
  const doc = await Counter.findOneAndUpdate(
    { name },
    { $inc: { seq: 1 } },
    { new: true, returnDocument: 'after' },
  );
  return doc.seq;
}

export async function nextProjectCode(_req, res, next) {
  try {
    const code = await generateProjectCode();
    return res.status(200).json({ code });
  } catch (err) {
    return next(err);
  }
}

export async function nextJobNumber(_req, res, next) {
  try {
    const jobNumber = await generateJobNumber();
    return res.status(200).json({ jobNumber });
  } catch (err) {
    return next(err);
  }
}

export async function generateProjectCode() {
  const year = new Date().getFullYear();
  const existing = await Project.find({ code: new RegExp(`^PRJ-${year}-\\d+$`) }).select('code').lean();
  const seq = await nextSequence(`project-code-${year}`, existing.map((p) => p.code));
  return `PRJ-${year}-${String(seq).padStart(3, '0')}`;
}

async function generateJobNumber() {
  const year = new Date().getFullYear();
  const existing = await Project.find({ jobNumber: new RegExp(`^WO/${year}/\\d+$`) }).select('jobNumber').lean();
  const seq = await nextSequence(`job-number-${year}`, existing.map((p) => p.jobNumber));
  return `WO/${year}/${String(seq).padStart(4, '0')}`;
}

export async function listProjects(req, res, next) {
  try {
    const { branch, service, stage, status, search } = req.query;
    const {page,limit,skip} = directoryPage(req.query);
    const filter = {};
    const scopeIds = await projectScopeIds(req.user);
    if (scopeIds) filter._id = { $in: scopeIds };
    if (branch) filter.branch = branch;
    if (stage) filter.currentStage = stage;
    // "Active" pickers (meetings, work logs, travel…) keep GFC-issued projects.
    if (status) filter.status = status === 'Active' ? { $in: RUNNING_STATUSES } : status;
    if (service) filter.$or = [{ 'scope.service': service }, { services: service }];
    if (search) {
      const rx = new RegExp(escapeRegExp(search), 'i');
      filter.$or = [...(filter.$or ?? []), { name: rx }, { code: rx }, { jobNumber: rx }, { clientName: rx }];
      // When both service + search are present $or mixes conditions; nest service part.
      if (service && search) {
        filter.$and = [
          { $or: [{ 'scope.service': service }, { services: service }] },
          { $or: [{ name: rx }, { code: rx }, { jobNumber: rx }, { clientName: rx }] },
        ];
        delete filter.$or;
      }
    }
    const [items, total] = await Promise.all([
      Project.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit),
      Project.countDocuments(filter),
    ]);
    return res.status(200).json({ items, total, page, limit, hasMore: skip + items.length < total });
  } catch (err) {
    return next(err);
  }
}

export async function projectSummary(req, res, next) {
  try {
    const ids = await projectScopeIds(req.user);
    const filter = ids ? { _id: { $in: ids } } : {};
    if (req.query.branch) filter.branch = req.query.branch;
    if (req.query.service) filter.$or = [{ services: req.query.service }, { 'scope.service': req.query.service }];
    if (req.query.search) {
      const rx = new RegExp(escapeRegExp(req.query.search), 'i');
      filter.$and = [{ $or: [{ name: rx }, { code: rx }, { jobNumber: rx }, { clientName: rx }] }];
    }
    const items = await Project.find(filter).select('name code jobNumber status currentStage').sort({ name: 1 }).lean();
    return res.json({ items, total: items.length });
  } catch (err) { return next(err); }
}

export async function projectStats(req, res, next) {
  try {
    const scopeIds = await projectScopeIds(req.user);
    const projects = await Project.find(
      scopeIds ? { _id: { $in: scopeIds } } : {},
      { status: 1, completion: 1, branch: 1, currentStage: 1, scope: 1, services: 1 },
    );
    const counts = { active: 0, completed: 0, onHold: 0, gfcIssued: 0 };
    const byBranch = new Map();
    const byStage = new Map();
    const byBranchStage = new Map();
    const byService = new Map();
    for (const p of projects) {
      if (RUNNING_STATUSES.includes(p.status)) counts.active += 1;
      if (p.status === 'GFC Issued') counts.gfcIssued += 1;
      if (p.status === 'Completed') counts.completed += 1;
      else if (p.status === 'On Hold') counts.onHold += 1;
      const b = byBranch.get(p.branch) ?? { projects: 0, completionSum: 0 };
      b.projects += 1;
      b.completionSum += p.completion ?? 0;
      byBranch.set(p.branch, b);
      byStage.set(p.currentStage, (byStage.get(p.currentStage) ?? 0) + 1);
      if (p.branch) {
        const branchStages = byBranchStage.get(p.branch) ?? new Map();
        branchStages.set(p.currentStage, (branchStages.get(p.currentStage) ?? 0) + 1);
        byBranchStage.set(p.branch, branchStages);
      }
      for (const s of p.scope ?? []) {
        if (s.service) byService.set(s.service, (byService.get(s.service) ?? 0) + 1);
      }
      for (const s of p.services ?? []) {
        if (s) byService.set(s, (byService.get(s) ?? 0) + 1);
      }
    }
    return res.status(200).json({
      counts,
      branches: [...byBranch.entries()].map(([branch, v]) => ({
        branch,
        projects: v.projects,
        avgCompletion:
          v.projects === 0 ? 0 : Math.round(v.completionSum / v.projects),
      })),
      byStage: [...byStage.entries()].map(([stage, count]) => ({
        stage,
        count,
      })),
      byBranchStage: Object.fromEntries(
        [...byBranchStage.entries()].map(([branch, stages]) => [
          branch,
          [...stages.entries()].map(([stage, count]) => ({ stage, count })),
        ]),
      ),
      services: [...byService.entries()].map(([service, projects]) => ({
        service,
        projects,
      })),
      totals: { projects: projects.length, branches: byBranch.size },
    });
  } catch (err) {
    return next(err);
  }
}

export async function projectFilters(_req, res, next) {
  try {
    const scopeIds = await projectScopeIds(_req.user);
    const scope = scopeIds ? { _id: { $in: scopeIds } } : {};
    const [branches, statuses] = await Promise.all([
      Project.distinct('branch', scope),
      Project.distinct('status', scope),
    ]);
    const { branchOptionsWithLegacy } = await import('../utils/branches.js');
    return res.status(200).json({
      branches: await branchOptionsWithLegacy(branches),
      services: SERVICES,
      stages: STAGES,
      statuses: statuses.length > 0 ? statuses.sort() : PROJECT_STATUSES,
    });
  } catch (err) {
    return next(err);
  }
}

export async function getProject(req, res, next) {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    if (!(await projectVisible(req.user, project._id))) return res.status(404).json({ message: 'Project not found.' });
    return res.status(200).json({ project });
  } catch (err) {
    return next(err);
  }
}

// SPOC Meetings §7 / decision 2A: team members come from Teams linked to
// the project. Empty list yields an empty-state on the client.
export async function getProjectTeam(req, res, next) {
  try {
    const { projectTeamBundle } = await import('../utils/meetingTeam.js');
    const project = await Project.findById(req.params.id).lean();
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    if (!(await projectVisible(req.user, project._id))) return res.status(404).json({ message: 'Project not found.' });
    const scoped = await directorTeams(req.user);
    if (scoped) {
      const teams = scoped.filter(t=>t.projects.some(p=>String(p._id)===String(project._id)));
      if (!teams.length) return res.status(404).json({message:'Project team not found.'});
      return res.json({ project:{_id:project._id,name:project.name,jobNumber:project.jobNumber},
        committedServices:[...new Set(teams.map(t=>t.service))], responsible:[], allocations:[],
        members:teams.flatMap(t=>[...(t.lead?[{employee:t.lead,service:t.service,team:t.name}]:[]),...t.members.map(m=>({employee:m.employee,service:t.service,team:t.name}))]) });
    }
    const bundle = await projectTeamBundle(project);
    return res.status(200).json({
      project: {
        _id: project._id,
        name: project.name,
        code: project.code,
        clientName: project.clientName ?? project.contacts?.client?.company ?? '',
        scope: project.scope ?? [],
      },
      committedServices: bundle.committed,
      responsible: bundle.responsible,
      members: bundle.members.map((m) => ({
        employee: m.employee,
        service: m.service,
        team: m.team,
      })),
      allocations: (bundle.allocations ?? []).map((a) => ({
        project: project._id,
        coordinator: a.coordinator,
        services: a.services ?? [],
        status: a.status,
      })),
    });
  } catch (err) {
    return next(err);
  }
}

function validationIssues(error) {
  return (error?.issues ?? []).map((i) => ({
    path: Array.isArray(i.path) ? i.path.join('.') : String(i.path ?? ''),
    message: i.message,
    code: i.code,
  }));
}

export async function createProject(req, res, next) {
  try {
    const parsed = projectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: 'Invalid project data.', issues: validationIssues(parsed.error) });
    }
    const salesforceRecordId = parsed.data.salesforceRecordId?.trim() ?? '';
    if (salesforceRecordId && !SALESFORCE_ID.test(salesforceRecordId)) {
      return res.status(400).json({ message: 'Invalid Salesforce record id.' });
    }
    if (salesforceRecordId) {
      const existing = await Project.findOne(
        { salesforceRecordId },
        { _id: 1, name: 1, code: 1, jobNumber: 1 },
      ).lean();
      if (existing) {
        return res.status(409).json({
          message: `This Salesforce project is already imported as ${existing.code} — ${existing.name}.`,
          projectId: existing._id,
          project: existing,
        });
      }
    }
    // Never trust client-sent import metadata beyond the id itself; the
    // remaining values describe the Salesforce record and are stamped here.
    const salesforceMeta = salesforceRecordId
      ? {
          salesforceObject: parsed.data.salesforceObject?.trim() || 'Project__c',
          salesforceProjectCode: parsed.data.salesforceProjectCode?.trim() || '',
          salesforceLastModifiedAt: parsed.data.salesforceLastModifiedAt ?? undefined,
          salesforceInstanceUrl: (parsed.data.salesforceInstanceUrl?.trim() || '').replace(/\/+$/, ''),
        }
      : null;
    for (const key of SALESFORCE_FIELDS) delete parsed.data[key];
    if (salesforceMeta) {
      Object.assign(parsed.data, salesforceMeta, {
        salesforceRecordId,
        salesforceSyncedAt: new Date(),
      });
    }
    if (parsed.data.branch) {
      try {
        parsed.data.branch = await requireActiveBranch(parsed.data.branch);
      } catch (err) {
        return res.status(err.status ?? 400).json({ message: err.message });
      }
    }
    for (const row of parsed.data.principalTeamLeads ?? []) {
      if (!row.employee) continue;
      const employee = await Employee.findById(row.employee);
      if (!employee) return res.status(400).json({ message: 'Choose a valid team lead.' });
      row.name = [employee.firstName, employee.lastName].filter(Boolean).join(' ') || employee.empId;
    }
    if(parsed.data.contacts?.pmc || parsed.data.contacts?.peerReview) return res.status(400).json({message:'PMC and Peer Review contacts are maintained by the assigned SPOC.'});
    const selectedSpoc = parsed.data.activation?.spoc;
    if (selectedSpoc && !(await Employee.exists({ _id: selectedSpoc }))) {
      return res.status(400).json({ message: 'Choose a valid SPOC.' });
    }
    const code = (parsed.data.code?.trim() || await generateProjectCode()).toUpperCase();
    // Salesforce owns the job number of imported projects: keep what it sent
    // (possibly blank) instead of generating a WO number.
    const jobNumber = parsed.data.jobNumber?.trim()
      || (salesforceRecordId ? '' : await generateJobNumber());
    const activationStatus = parsed.data.activation?.status ?? 'Pending';
    const project = await Project.create({
      ...parsed.data,
      origin: 'admin_billing', createdBy: req.user.id,
      code,
      jobNumber,
      services: parsed.data.services ?? [],
      activation: {
        ...(parsed.data.activation ?? {}),
        status: activationStatus,
        ...(activationStatus === 'Activated'
          ? { activatedBy: req.user.id, activatedAt: new Date() }
          : {}),
      },
    });
    if (project.principalTeamLeads?.some((row) => row.employee && row.approvalStatus !== 'Proposed')) {
      await syncProjectLeadTeams(project, req.user?.id);
    }
    if (selectedSpoc) {
      const { SpocAllocation } = await import('../models/SpocAllocation.js');
      await SpocAllocation.findOneAndUpdate(
        { project: project._id, coordinator: selectedSpoc },
        {
          project: project._id,
          coordinator: selectedSpoc,
          services: parsed.data.services ?? [],
          status: 'Proposed',
          createdBy: req.user.id,
        },
        { upsert: true, new: true, returnDocument: 'after', runValidators: true },
      );
    }
    // Best-effort post-creation wiring: seed the 16-step design workflow
    // so the Design Management Head has something to open, and notify the
    // DMH + Technical Directors that a new project needs review.
    try {
      const { DesignWorkflow } = await import('../models/DesignWorkflow.js');
      await DesignWorkflow.findOneAndUpdate(
        { project: project._id },
        { $setOnInsert: { project: project._id, steps: [], matrix: [] } },
        { upsert: true },
      );
      const { notify } = await import('../models/Notification.js');
      // 03 Dec 2026: a new project is announced only to Founding / Executive
      // Directors, TDs and ATDs — not to every employee or other roles.
      const { PROJECT_CREATED_ROLES } = await import('../models/Notification.js');
      await notify({
        roles: PROJECT_CREATED_ROLES,
        project: project._id,
        link: { view: 'project-detail', id: project._id.toString() },
        title: `New project: ${project.name} (${project.jobNumber || project.code})`,
        detail: 'New project created by Admin. Allocate team leads and open it for a coordinator.',
        type: 'project-created',
      });
    } catch {
      /* creation itself succeeded — wiring is best-effort */
    }
    return res.status(201).json({ project });
  } catch (err) {
    if (err?.code === 11000) {
      if (err?.keyPattern?.salesforceRecordId || err?.keyValue?.salesforceRecordId) {
        const duplicateId = err.keyValue?.salesforceRecordId;
        const existing = duplicateId
          ? await Project.findOne({ salesforceRecordId: duplicateId }, { _id: 1, name: 1, code: 1, jobNumber: 1 }).lean()
          : null;
        return res.status(409).json({
          message: existing
            ? `This Salesforce project is already imported as ${existing.code} — ${existing.name}.`
            : 'This Salesforce project is already imported.',
          ...(existing ? { projectId: existing._id, project: existing } : {}),
        });
      }
      return res
        .status(409)
        .json({ message: 'A project with this code already exists.' });
    }
    return next(err);
  }
}

export async function updateProject(req, res, next) {
  try {
    const parsed = projectUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: 'Invalid project data.', issues: validationIssues(parsed.error) });
    }
    for (const key of SALESFORCE_FIELDS) delete parsed.data[key];
    if (parsed.data.branch !== undefined) {
      try {
        parsed.data.branch = await requireActiveBranch(parsed.data.branch);
      } catch (err) {
        return res.status(err.status ?? 400).json({ message: err.message });
      }
    }
    if (parsed.data.code) parsed.data.code = parsed.data.code.toUpperCase();
    const update={...parsed.data};
    if(update.contacts){
      if(Object.hasOwn(update.contacts,'pmc')||Object.hasOwn(update.contacts,'peerReview'))return res.status(403).json({message:'Use the SPOC contact workflow.'});
      for(const [key,value]of Object.entries(update.contacts))update['contacts.'+key]=value;
      delete update.contacts;
    }
    const project = await Project.findByIdAndUpdate(req.params.id, {$set:update}, {
      new: true,
      returnDocument: 'after',
      runValidators: true,
    });
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    return res.status(200).json({ project });
  } catch (err) {
    if (err?.code === 11000) {
      return res
        .status(409)
        .json({ message: 'A project with this code already exists.' });
    }
    return next(err);
  }
}

export async function updateProjectHold(req, res, next) {
  try {
    const parsed = projectHoldSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Choose a status and enter a reason.' });
    // 03 Nov 2026: the current project SPOC (activation.spoc) may hold the
    // project even without an approved SpocAllocation row; otherwise an
    // active approved allocation is required. A merely proposed SPOC may not.
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ message: 'Project not found.' });
    const me = await User.findById(req.user.id).select('employee').lean();
    const target = me?.employee && await Project.findById(req.params.id).select('activation.spoc').lean();
    const currentSpoc = target?.activation?.spoc ? String(target.activation.spoc) : '';
    const { SpocAllocation } = await import('../models/SpocAllocation.js');
    const assigned = target && (currentSpoc
      ? currentSpoc === String(me.employee)
      : await SpocAllocation.exists({ project: req.params.id, coordinator: me.employee, status: 'Approved', active: { $ne: false } }));
    if (!assigned) return res.status(404).json({ message: 'Project not found.' });
    const previous = await Project.findById(req.params.id).lean();
    if (!previous) return res.status(404).json({ message: 'Project not found.' });
    if (!OPEN_STATUSES.includes(previous.status)) {
      return res.status(409).json({ message: 'Only active, GFC issued or held projects can use this action. Completed projects stay completed.' });
    }
    const at = new Date(), { status, reason } = parsed.data;
    const project = await Project.findOneAndUpdate(
      { _id: previous._id, status: previous.status, updatedAt: previous.updatedAt },
      { $set: { status, 'hold.reason': reason, 'hold.updatedBy': req.user.id, 'hold.updatedAt': at },
        $push: { 'hold.history': { from: previous.status, to: status, reason, by: req.user.id, at } } },
      { returnDocument: 'after', runValidators: true },
    );
    if (!project) return res.status(409).json({ message: 'Project changed. Refresh before saving its status.' });
    try {
      const { notify, userIdsForEmployees } = await import('../models/Notification.js');
      const teams = await Team.find({ projects: project._id, active: { $ne: false } }).select('lead members').lean();
      const users = await userIdsForEmployees(teams.flatMap(t => [t.lead, ...(t.members ?? []).map(m => m.employee)]));
      await notify({ project: project._id, users, roles: ['design_mgmt_head'],
        title: `${project.name}: ${status}`, detail: reason, type: 'project-status',
        link: { view: 'project-detail', id: String(project._id) } });
    } catch { /* Saved status remains available through normal query refresh. */ }
    return res.json({ project });
  } catch (err) { return next(err); }
}

// PUT /api/projects/:id/spoc-contacts — SPOC-owned PMC / Peer Review
// contacts (admin does not know these; no link with directory sections).
export async function saveSpocContacts(req, res, next) {
  try {
    if (!(await projectVisible(req.user, req.params.id))) return res.status(404).json({ message: 'Project not found.' });
    const parsed = spocContactsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: 'Invalid contacts data.', issues: validationIssues(parsed.error) });
    }
    if (parsed.data.pmc === undefined && parsed.data.peerReview === undefined) {
      return res.status(400).json({ message: 'Provide pmc and/or peerReview.' });
    }
    const set = {};
    if (parsed.data.pmc !== undefined) set['contacts.pmc'] = parsed.data.pmc;
    if (parsed.data.peerReview !== undefined) set['contacts.peerReview'] = parsed.data.peerReview;
    const project = await Project.findByIdAndUpdate(req.params.id, { $set: set }, {
      new: true,
      returnDocument: 'after',
      runValidators: true,
    });
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    try {
      const { notify } = await import('../models/Notification.js');
      const saved = [
        parsed.data.pmc !== undefined ? 'PMC' : '',
        parsed.data.peerReview !== undefined ? 'Peer Review' : '',
      ].filter(Boolean).join(' + ');
      await notify({
        roles: ['admin_billing', 'design_mgmt_head'],
        project: project._id,
        link: { view: 'dashboard', id: project._id.toString() },
        title: `Contacts updated: ${project.name} (${project.jobNumber || project.code})`,
        detail: `SPOC saved ${saved} contact details.`,
        type: 'spoc-contacts',
      });
    } catch {
      /* best-effort */
    }
    return res.status(200).json({ project });
  } catch (err) {
    return next(err);
  }
}

// The Design Management Head: a design_mgmt_head login, or a technical_director whose
// login email is Santosh Kumar V R (STAGE_FINAL_APPROVER_EMAILS). Superusers do NOT
// count here; this alone gates Team Lead mapping.
async function isTlMappingHead(user) {
  if (user?.role === 'design_mgmt_head') return true;
  if (user?.role !== 'technical_director') return false;
  const email = String(user.email ?? (await User.findById(user.id).select('email').lean())?.email ?? '').trim().toLowerCase();
  return STAGE_FINAL_APPROVER_EMAILS.includes(email);
}

// Directory-members writes also allow the superusers (FD/WD/ED), who pass requireRole.
async function isDesignMgmtHead(user) {
  return isSuperRole(user?.role) || isTlMappingHead(user);
}

// GET /api/projects/:id/directory — the automatic Project Directory.
export async function getProjectDirectory(req, res, next) {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) return res.status(404).json({ message: 'Project not found.' });
    if (!(await projectVisible(req.user, req.params.id))) return res.status(404).json({ message: 'Project not found.' });
    const directory = await buildDirectory(req.params.id);
    if (!directory) return res.status(404).json({ message: 'Project not found.' });
    return res.status(200).json(directory);
  } catch (err) {
    return next(err);
  }
}

// PUT /api/projects/:id/current-name — the name the project goes by now and its shared
// mailbox, kept by the project's SPOC. The Salesforce name is never changed.
export async function saveCurrentName(req, res, next) {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id) || !(await projectVisible(req.user, req.params.id))) return res.status(404).json({ message: 'Project not found.' });
    const parsed = currentNameSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Check the project name and email.' });
    const project = await Project.findById(req.params.id).select('activation currentName commonEmail');
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    if (req.user.role === 'coordinator') {
      const mine = String((await User.findById(req.user.id).select('employee').lean())?.employee ?? '');
      const spoc = mine && (String(project.activation?.spoc ?? '') === mine
        || !!(await SpocAllocation.exists({ project: project._id, coordinator: mine, status: 'Approved', active: { $ne: false } })));
      if (!spoc) return res.status(403).json({ message: 'Only the SPOC of this project can change its current name.' });
    } else if (!(await isDesignMgmtHead(req.user))) {
      return res.status(403).json({ message: 'You do not have access to this area.' });
    }
    project.currentName = parsed.data.currentName;
    project.commonEmail = parsed.data.commonEmail;
    await project.save();
    return res.json({ currentName: project.currentName, commonEmail: project.commonEmail });
  } catch (err) { return next(err); }
}

// PUT /api/projects/:id/directory-members — the SPOC's working members for the
// directory. Replaces the saved list. 21 Dec 2026: a newly added member is also
// allocated to the project for that service (team, project list, notification);
// removing a member undoes an allocation made here, never one made elsewhere.
export async function saveDirectoryMembers(req, res, next) {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) return res.status(404).json({ message: 'Project not found.' });
    if (!(await projectVisible(req.user, req.params.id))) return res.status(404).json({ message: 'Project not found.' });
    const parsed = directoryMembersSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: 'Invalid directory members.', issues: validationIssues(parsed.error) });
    const project = await Project.findById(req.params.id).select('name code jobNumber branch activation directoryMembers principalTeamLeads');
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    if (req.user.role === 'coordinator') {
      const me = await User.findById(req.user.id).select('employee').lean();
      const mine = String(me?.employee ?? '');
      const spoc = mine && (String(project.activation?.spoc ?? '') === mine
        || !!(await SpocAllocation.exists({ project: project._id, coordinator: mine, status: 'Approved', active: { $ne: false } })));
      if (!spoc) return res.status(403).json({ message: 'Only the SPOC of this project can add working members.' });
    } else if (!(await isDesignMgmtHead(req.user))) {
      return res.status(403).json({ message: 'You do not have access to this area.' });
    }
    const ids = [...new Set(parsed.data.members.map(m => m.employee))];
    const employees = await Employee.find({ _id: { $in: ids } }).select('firstName lastName empId designation').lean();
    const byId = new Map(employees.map(e => [String(e._id), e]));
    const previous = new Map((project.directoryMembers ?? []).map(m => [`${m.service}|${m.employee}`, m]));
    const seen = new Set();
    const members = [];
    for (const m of parsed.data.members) {
      const employee = byId.get(m.employee);
      if (!employee) return res.status(400).json({ message: 'Choose a valid employee.' });
      const key = `${m.service}|${m.employee}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const before = previous.get(key);
      members.push({
        service: m.service,
        employee: m.employee,
        name: [employee.firstName, employee.lastName].filter(Boolean).join(' ') || employee.empId,
        designation: employee.designation ?? '',
        addedBy: before?.addedBy ?? req.user.id,
        addedAt: before?.addedAt ?? new Date(),
        ...(before?.allocated ? { allocated: true } : {}),
      });
    }
    const svcKey = (s) => expandServices([s]).join(' + ') || String(s ?? '');
    const previousRows = (project.principalTeamLeads ?? []).map((r) => (r.toObject ? r.toObject() : { ...r }));
    let rows = [...previousRows];
    const touched = new Set();
    const holds = (list, m) => list.some((x) => String(x.employee ?? '') === String(m.employee) && svcKey(x.service) === svcKey(m.service));
    for (const [key, m] of previous) {
      if (seen.has(key) || !m.allocated || holds(members, m)) continue;
      const kept = rows.filter((r) => !(String(r.employee ?? '') === String(m.employee) && svcKey(r.service) === svcKey(m.service) && !/lead/i.test(String(r.role ?? ''))));
      if (kept.length !== rows.length) { rows = kept; touched.add(svcKey(m.service)); }
    }
    for (const m of members) {
      if (previous.has(`${m.service}|${m.employee}`)) continue;
      const service = svcKey(m.service);
      // A service team saved without allocation rows keeps its lead and members.
      if (!rows.some((r) => svcKey(r.service) === service)) {
        const team = await Team.findOne({ allocationProject: project._id, allocationService: service, active: { $ne: false } }).lean();
        const ids = [team?.lead, ...(team?.members ?? []).map((t) => t.employee)].filter(Boolean);
        const people = ids.length ? await Employee.find({ _id: { $in: ids } }).select('firstName lastName empId').lean() : [];
        for (const e of people) {
          rows.push({
            service: m.service, employee: e._id, name: [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId,
            ...(String(e._id) === String(team.lead) ? { role: 'Team lead' } : {}), approvalStatus: 'Approved',
          });
        }
      }
      if (rows.some((r) => String(r.employee ?? '') === m.employee && svcKey(r.service) === service && r.approvalStatus !== 'Proposed')) continue;
      rows.push({ service: m.service, employee: m.employee, name: m.name, approvalStatus: 'Approved' });
      m.allocated = true;
      touched.add(service);
    }
    project.directoryMembers = members;
    if (touched.size) project.principalTeamLeads = rows;
    await project.save();
    if (touched.size) {
      await syncProjectLeadTeams(project, req.user?.id, { services: [...touched] });
      await notifyNewlyAllocated(project, previousRows, req.user.id);
    }
    return res.status(200).json({ members: project.directoryMembers });
  } catch (err) {
    return next(err);
  }
}

// PUT /api/projects/:id/team-leads — SPOC-owned principal team leads
// (+ optional related director/head). Admin side is display-only.
// Multiple people per service supported via repeated rows or names[].
export async function saveTeamLeads(req, res, next) {
  try {
    // 09 Dec 2026: only the Design Management Head (a design_mgmt_head login, or the
    // technical_director Santosh Kumar V R by email) maps Team Leads. Not the SPOC, not
    // any other TD, and not the superusers (FD/WD/ED).
    if (!(await isTlMappingHead(req.user))) return res.status(403).json({ message: 'Only the Design Management Head maps Team Leads.' });
    if (!(await projectVisible(req.user, req.params.id))) return res.status(404).json({ message: 'Project not found.' });
    const parsed = teamLeadsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: 'Invalid team leads data.', issues: validationIssues(parsed.error) });
    }
    const set = {};
    if (parsed.data.principalTeamLeads !== undefined) {
      const rows = [];
      for (const t of parsed.data.principalTeamLeads) {
        const service = (t.service ?? '').trim();
        const single = (t.name ?? '').trim();
        const multi = (t.names ?? []).map((n) => String(n ?? '').trim()).filter(Boolean);
        const extra = {
          ...(t.employee ? {employee:t.employee} : {}),
          ...(t.role?.trim() ? { role: t.role.trim() } : {}),
          ...(t.nominatedBy?.trim() ? { nominatedBy: t.nominatedBy.trim() } : {}),
          ...(t.approvalStatus ? { approvalStatus: t.approvalStatus } : {}),
        };
        if (single) rows.push({ service, name: single, ...extra });
        for (const n of multi) rows.push({ service, name: n, ...extra });
        if (!single && multi.length === 0 && service) rows.push({ service, name: '', ...extra });
      }
      set.principalTeamLeads = rows.filter((t) => (t.service ?? '').trim() || (t.name ?? '').trim());
    }
    for (const k of [
      'projectDirector',
      'projectDirectorDesignation',
      'projectHead',
      'projectHeadDesignation',
    ]) {
      const v = parsed.data.related?.[k];
      if (v !== undefined) set[`related.${k}`] = v;
    }
    if (Object.keys(set).length === 0) {
      return res.status(400).json({ message: 'Provide principalTeamLeads and/or related.' });
    }
    for (const row of set.principalTeamLeads ?? []) {
      if (row.employee) {
        const employee = await Employee.findById(row.employee);
        if (!employee) return res.status(400).json({message:'Choose a valid employee.'});
        row.name = [employee.firstName,employee.lastName].filter(Boolean).join(' ') || employee.empId;
      }
    }
    const allocation = set.principalTeamLeads ? await resolveAllocationNames(set.principalTeamLeads) : null;
    if (allocation) set.principalTeamLeads = allocation.rows;
    const previousRows = (await Project.findById(req.params.id).select('principalTeamLeads').lean())?.principalTeamLeads ?? [];
    const project = await Project.findByIdAndUpdate(req.params.id, { $set: set }, {
      new: true,
      returnDocument: 'after',
      runValidators: true,
    });
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    if (set.principalTeamLeads) await syncProjectLeadTeams(project, req.user?.id);
    // 03 Dec 2026: only the people newly allocated (SPOC → PTL/TL) hear about it.
    await notifyNewlyAllocated(project, previousRows, req.user.id);
    return res.status(200).json({ project, allocationWarnings: allocation?.warnings ?? [] });
  } catch (err) {
    return next(err);
  }
}

// 29 Dec 2026: of the Technical Directors only the Design Management Head (Santosh) assigns the SPOC.
export async function requireSpocAssigner(req, res, next) {
  try {
    if (req.user?.role !== 'technical_director' || (await isTlMappingHead(req.user))) return next();
    return res.status(403).json({ message: 'Only the Design Management Head can assign the SPOC.' });
  } catch (err) {
    return next(err);
  }
}

// POST /api/projects/:id/activate — Admin or the Design Management Head activates the
// project and assigns the confirmed SPOC. Idempotent: re-activation re-confirms/assigns.
export async function activateProject(req, res, next) {
  try {
    const parsed = activateProjectSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid activation data.' });
    }
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: 'Project not found.' });

    let allocation = null;
    // 28 Dec 2026: a service may have several Team Leads; the older single `teamLead` is a list of one.
    const teamLeadIds = [...new Set((parsed.data.teamLeads?.length ? parsed.data.teamLeads : parsed.data.teamLead ? [parsed.data.teamLead] : []).map((v) => String(v).toLowerCase()))];
    const noSpoc = parsed.data.noSpoc === true || teamLeadIds.length > 0;
    const wasActivated = project.activation?.status === 'Activated';
    const previousSpocId = project.activation?.spoc?.toString();
    // "No SPOC" is for projects that do not need a coordinator; it needs no coordinator at all.
    const coordinatorId = noSpoc ? undefined : (parsed.data.coordinator ?? previousSpocId);
    if (!noSpoc) {
      const options = await eligibleSpocs();
      if (!coordinatorId || !options.items.some(employee => employee._id === String(coordinatorId))) {
        return res.status(400).json({ message: 'Select an active SPOC whose login is linked to an eligible employee. Ask HR to review a missing name or employee link.' });
      }
    }
    if (teamLeadIds.length) {
      const options = await allocationOptions();
      // 21 Dec 2026: the Design Management Head may pick any active employee of the service.
      const eligible = (await isDesignMgmtHead(req.user)) ? options.employees : options.teamLeads;
      const eligibleIds = new Set(eligible.map((lead) => String(lead._id).toLowerCase()));
      if (!teamLeadIds.every((leadId) => eligibleIds.has(leadId))) {
        return res.status(400).json({ message: 'Select an active Team Lead for this service.' });
      }
    }
    // Changing the SPOC (or choosing No SPOC) releases the previously assigned one.
    if (wasActivated && previousSpocId && previousSpocId !== coordinatorId) {
      const { SpocAllocation } = await import('../models/SpocAllocation.js');
      await SpocAllocation.deleteMany({ project: project._id, coordinator: previousSpocId });
    }
    if (coordinatorId) {
      const coordinator = await Employee.findById(coordinatorId);
      if (!coordinator) {
        return res.status(400).json({ message: 'Coordinator not found.' });
      }
      const { SpocAllocation } = await import('../models/SpocAllocation.js');
      allocation = await SpocAllocation.findOneAndUpdate(
        { project: project._id, coordinator: coordinator._id },
        {
          project: project._id,
          coordinator: coordinator._id,
          services: parsed.data.services ?? project.services ?? [],
          status: 'Approved',
          createdBy: req.user.id,
          $unset: { fromTeamLead: 1 },
        },
        { upsert: true, new: true, returnDocument: 'after', runValidators: true },
      );
    }

    const priorActivation = project.activation?.toObject?.() ?? project.activation ?? {};
    // Single-service project: the selected Team Lead becomes the project's Team
    // Lead for that service (replacing the one this panel set before), which
    // creates the service team and shows the project on the Team Lead's side.
    const priorLeadIds = [...new Set((priorActivation.teamLeads?.length ? priorActivation.teamLeads : priorActivation.teamLead ? [priorActivation.teamLead] : []).map((v) => String(v).toLowerCase()))];
    const sameService = (a, b) => expandServices([a]).join('+') === expandServices([b]).join('+');
    if (teamLeadIds.length || priorLeadIds.length) {
      const leads = teamLeadIds.length ? await Employee.find({ _id: { $in: teamLeadIds } }) : [];
      const leadById = new Map(leads.map((lead) => [String(lead._id), lead]));
      if (teamLeadIds.some((leadId) => !leadById.has(leadId))) return res.status(400).json({ message: 'Team Lead not found.' });
      const existing = (project.principalTeamLeads ?? []).map((row) => (row.toObject ? row.toObject() : row));
      const isPanelRow = (row) => priorLeadIds.includes(String(row.employee ?? '')) && sameService(row.service, priorActivation.service);
      const isChosenRow = (row) => teamLeadIds.includes(String(row.employee ?? '')) && sameService(row.service, parsed.data.service);
      // Only the rows this panel made before (and rows of the chosen people for this service) are replaced;
      // every other row stays. A person who stays keeps what their row already carries (e.g. nominatedBy).
      const rows = existing.filter((row) => !isPanelRow(row) && !isChosenRow(row));
      for (const leadId of teamLeadIds) {
        const lead = leadById.get(leadId);
        const stays = existing.find((row) => String(row.employee ?? '') === leadId && isPanelRow(row) && sameService(row.service, parsed.data.service));
        rows.push({
          ...(stays ?? {}),
          service: parsed.data.service,
          employee: lead._id,
          name: [lead.firstName, lead.lastName].filter(Boolean).join(' ') || lead.empId,
          role: 'Team Lead',
          approvalStatus: 'Approved',
        });
      }
      project.principalTeamLeads = rows;
    }
    if (!wasActivated) project.status = 'Active';
    project.activation = {
      ...priorActivation,
      status: 'Activated',
      activatedBy: wasActivated ? priorActivation.activatedBy : req.user.id,
      activatedAt: wasActivated ? priorActivation.activatedAt : new Date(),
      spoc: coordinatorId ?? undefined,
      noSpoc,
      service: teamLeadIds.length ? parsed.data.service : undefined,
      // teamLead (the first person) stays for readers that know only one.
      teamLead: teamLeadIds[0],
      teamLeads: teamLeadIds,
    };
    await project.save();
    if (teamLeadIds.length || priorLeadIds.length) await syncProjectLeadTeams(project, req.user?.id);
    // 29 Dec 2026: a TD / ATD / TL given a single MEPF service also has the project on the SPOC dashboard.
    await syncLeadSpocs(project, req.user.id);

    try {
      // 03 Dec 2026: TD → SPOC allocation notifies only the allocated SPOC (no
      // broadcast to every coordinator); single-service → only the Team Lead.
      const { notify, userIdsForEmployees, allocatedToYou } = await import('../models/Notification.js');
      // A Peer Review assignment is announced to the Peer Review team by
      // ensurePeerReviewPackage (DT Peer Review), not as a regular team allocation.
      if (teamLeadIds.length && isPeerReviewService(parsed.data.service)) {
        /* notified via DT Peer Review */
      } else if (teamLeadIds.length) {
        // Only the people newly added hear about it.
        const serviceLabel = expandServices([parsed.data.service]).join(' + ') || parsed.data.service;
        for (const leadId of teamLeadIds.filter((leadId) => !wasActivated || !priorLeadIds.includes(leadId))) {
          await notify({
            users: await userIdsForEmployees([leadId]),
            project: project._id,
            link: { view: 'my-team', id: project._id.toString() },
            title: allocatedToYou(project),
            detail: `You are the Team Lead for ${serviceLabel} (${project.jobNumber || project.code}).`,
            type: 'project-allocated',
          });
        }
      } else if (coordinatorId && (!wasActivated || coordinatorId !== previousSpocId)) {
        await notify({
          users: await userIdsForEmployees([coordinatorId]),
          project: project._id,
          link: { view: 'my-coordination', id: project._id.toString() },
          title: allocatedToYou(project),
          detail: `You are the SPOC for ${project.name} (${project.jobNumber || project.code}).`,
          type: 'project-allocated',
        });
      }
    } catch {
      /* best-effort */
    }
    return res.status(200).json({ project, allocation });
  } catch (err) {
    return next(err);
  }
}

// PUT /api/projects/:id/team-confirmation — DMH confirms discipline teams
// and optionally shares the details back to Admin.
export async function saveTeamConfirmation(req, res, next) {
  try {
    const parsed = teamConfirmationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid team data.' });
    }
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: 'Project not found.' });

    const current = project.teamConfirmation?.toObject?.() ?? {};
    const status = parsed.data.status ?? current.status ?? 'Pending';
    const disciplines = parsed.data.disciplines ?? current.disciplines ?? [];
    if (parsed.data.sharedToAdmin && (status !== 'Confirmed' || disciplines.length === 0)) {
      return res.status(400).json({ message: 'Confirm the team with at least one discipline before sharing to Admin.' });
    }
    project.teamConfirmation = {
      ...current,
      status,
      disciplines,
    };
    if (status === 'Confirmed' && !current.confirmedAt) {
      project.teamConfirmation.confirmedBy = req.user.id;
      project.teamConfirmation.confirmedAt = new Date();
    }
    if (parsed.data.sharedToAdmin) {
      project.teamConfirmation.sharedToAdminAt = new Date();
    }
    await project.save();

    if (parsed.data.sharedToAdmin) {
      try {
        const { notify, userIdsForEmployees } = await import('../models/Notification.js');
        // 03 Dec 2026: only this project's SPOC, not every coordinator.
        await notify({
          roles: ['admin_billing', 'executive_director', 'associate_director', 'technical_director', 'assoc_technical_director'],
          users: project.activation?.spoc ? await userIdsForEmployees([project.activation.spoc]) : [],
          project: project._id,
          link: { view: 'dashboard', id: project._id.toString() },
          title: `Team confirmed: ${project.name} (${project.jobNumber || project.code})`,
          detail: 'Design Management Head shared the confirmed project team to Admin, SPOC and Management.',
          type: 'team-confirmed',
        });
      } catch {
        /* best-effort */
      }
    }
    return res.status(200).json({ project });
  } catch (err) {
    return next(err);
  }
}

// POST /api/projects/:id/final-approval — director sign-off before GFC.
export async function recordFinalApproval(req, res, next) {
  try {
    const parsed = finalApprovalSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid approval data.' });
    }
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    project.finalApproval = {
      ...(project.finalApproval?.toObject?.() ?? {}),
      status: 'Approved',
      approvedBy: req.user.id,
      approvedAt: new Date(),
      remarks: parsed.data.remarks,
    };
    await project.save();
    try {
      const { notify } = await import('../models/Notification.js');
      await notify({
        roles: ['admin_billing', 'design_mgmt_head'],
        project: project._id,
        link: { view: 'dashboard', id: project._id.toString() },
        title: `Final approval: ${project.name} (${project.jobNumber || project.code})`,
        detail: 'Approved for GFC submission.',
        type: 'final-approval',
      });
    } catch {
      /* best-effort */
    }
    return res.status(200).json({ project });
  } catch (err) {
    return next(err);
  }
}

// GET /api/projects/:id/gfc-readiness — checklist across deliverables,
// revisions, peer reviews, RFIs, QS/BOQ before final approval + GFC issue.
export async function gfcReadiness(req, res, next) {
  try {
    if (!(await projectVisible(req.user, req.params.id))) return res.status(404).json({ message: 'Project not found.' });
    const project = await Project.findById(req.params.id).lean();
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    const pid = project._id;
    const [
      { Deliverable },
      { Revision },
      { PeerReview },
      { Rfi },
      { AreaSettlement },
      { BoqItem },
      { Drawing },
      { Transmittal },
    ] = await Promise.all([
      import('../models/Deliverable.js'),
      import('../models/Revision.js'),
      import('../models/PeerReview.js'),
      import('../models/Rfi.js'),
      import('../models/AreaSettlement.js'),
      import('../models/BoqItem.js'),
      import('../models/Drawing.js'),
      import('../models/Transmittal.js'),
    ]);
    const gfcDrawingIds = await Drawing.find({ project: pid, stage: 'GFC' }).distinct('_id');
    const [
      deliverablesOpen,
      revisionsOpen,
      peerOpen,
      peerCommentsOpen,
      rfisOpen,
      areaPending,
      boqPending,
      gfcTransmittals,
    ] = await Promise.all([
      Deliverable.countDocuments({ project: pid, status: { $ne: 'Approved' } }),
      Revision.countDocuments({ project: pid, status: { $ne: 'Cleared' } }),
      PeerReview.countDocuments({ project: pid, status: { $ne: 'Approved for Issue' } }),
      PeerReview.aggregate([
        { $match: { project: pid } },
        { $unwind: '$comments' },
        { $match: { 'comments.closureStatus': 'Open' } },
        { $count: 'n' },
      ]).then((r) => r[0]?.n ?? 0),
      Rfi.countDocuments({ project: pid, status: 'Open' }),
      AreaSettlement.countDocuments({ project: pid, status: 'Pending' }),
      BoqItem.countDocuments({ project: pid, status: { $ne: 'Approved' } }),
      // Transmittals reference drawings (no project field): count
      // Sent/Acknowledged transmittals over this project's GFC drawings.
      Transmittal.countDocuments({
        drawing: { $in: gfcDrawingIds },
        status: { $in: ['Sent', 'Acknowledged'] },
      }),
    ]);
    const checks = [
      { key: 'deliverables', label: 'Deliverables approved', open: deliverablesOpen, blocking: true },
      { key: 'revisions', label: 'Revisions cleared', open: revisionsOpen, blocking: true },
      { key: 'peer-review', label: 'Peer reviews approved for issue', open: peerOpen, blocking: true },
      { key: 'peer-comments', label: 'Peer review comments closed', open: peerCommentsOpen, blocking: true },
      { key: 'rfis', label: 'RFIs closed', open: rfisOpen, blocking: true },
      { key: 'area-settlement', label: 'Area settlements reviewed', open: areaPending, blocking: true },
      { key: 'boq', label: 'BOQ items approved', open: boqPending, blocking: true },
      { key: 'gfc-transmittal', label: 'GFC transmittals sent', open: 0, count: gfcTransmittals, blocking: false },
    ];
    const ready = checks.filter((c) => c.blocking).every((c) => c.open === 0);
    return res.status(200).json({
      project: { _id: project._id, name: project.name, code: project.code },
      finalApproval: project.finalApproval ?? { status: 'Pending' },
      checks,
      ready,
    });
  } catch (err) {
    return next(err);
  }
}

// PUT /api/projects/:id/lead-team — 03 Dec 2026: the SPOC records only the Team
// Lead for a service; that Team Lead then picks the team members who will work
// on the project. Body: { service, members: [employeeId] }. Only a Team Lead of
// that service on this project may call it; other leads' rows are never touched.
export async function saveLeadTeamMembers(req, res, next) {
  try {
    const service = String(req.body?.service ?? '').trim();
    const ids = [...new Set((Array.isArray(req.body?.members) ? req.body.members : []).map(String))];
    if (!service) return res.status(400).json({ message: 'Service is required.' });
    if (ids.some((m) => !/^[0-9a-fA-F]{24}$/.test(m))) return res.status(400).json({ message: 'Choose valid team members.' });
    const me = await User.findById(req.user.id).select('employee').lean();
    const myEmp = me?.employee ? String(me.employee) : '';
    if (!myEmp) return res.status(403).json({ message: 'Your login is not linked to an employee.' });
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    const svcKey = (s) => expandServices([s]).join(' + ') || String(s ?? '');
    const key = svcKey(service);
    const isLeadRow = (r) => /team lead/i.test(String(r.role ?? ''));
    const rows = (project.principalTeamLeads ?? []).map((r) => (r.toObject ? r.toObject() : { ...r }));
    const myRow = rows.find((r) => String(r.employee ?? '') === myEmp && svcKey(r.service) === key && isLeadRow(r));
    const leadsTeam = myRow ? null : await Team.findOne({ allocationProject: project._id, allocationService: key, lead: myEmp, active: { $ne: false } }).select('_id').lean();
    if (!myRow && !leadsTeam) return res.status(403).json({ message: 'Only the Team Lead of this service can choose its team members.' });
    const people = await Employee.find({ _id: { $in: ids }, status: { $ne: 'Exited' } }).select('firstName lastName empId').lean();
    if (people.length !== ids.length) return res.status(400).json({ message: 'One or more team members could not be found.' });
    const previousRows = rows.map((r) => ({ ...r }));
    // Keep every other service and every Team Lead row; replace this service's members.
    const kept = rows.filter((r) => svcKey(r.service) !== key || isLeadRow(r) || String(r.employee ?? '') === myEmp);
    const leadIds = new Set(kept.filter((r) => svcKey(r.service) === key).map((r) => String(r.employee ?? '')));
    const nominatedBy = myRow?.nominatedBy;
    for (const e of people) {
      if (leadIds.has(String(e._id))) continue;
      kept.push({
        service: myRow?.service ?? service,
        employee: e._id,
        name: [e.firstName, e.lastName].filter(Boolean).join(' ') || e.empId,
        ...(nominatedBy ? { nominatedBy } : {}),
        approvalStatus: 'Approved',
      });
    }
    if (!myRow && !kept.some((r) => String(r.employee ?? '') === myEmp && svcKey(r.service) === key)) {
      const lead = await Employee.findById(myEmp).select('firstName lastName empId').lean();
      kept.push({ service, employee: myEmp, name: [lead?.firstName, lead?.lastName].filter(Boolean).join(' ') || lead?.empId, role: 'Team lead', approvalStatus: 'Approved' });
    }
    project.principalTeamLeads = kept;
    await project.save();
    await syncProjectLeadTeams(project, req.user?.id);
    await notifyNewlyAllocated(project, previousRows, req.user.id);
    const members = kept.filter((r) => svcKey(r.service) === key && !isLeadRow(r) && String(r.employee ?? '') !== myEmp).length;
    return res.status(200).json({ project, members });
  } catch (err) {
    return next(err);
  }
}

// GET /api/projects/ptl-hierarchy — 03 Dec 2026: "Projects under my PTL" for an
// Engineer / Drafter: open projects allotted up their Team Lead's reporting
// hierarchy (TL → ATD / TD / AD / ED), plus who that chain is.
export async function ptlHierarchyList(req, res, next) {
  try {
    const me = await User.findById(req.user.id).select('employee').lean();
    if (!me?.employee) return res.json({ items: [], chain: [] });
    const { ptlHierarchyProjects } = await import('../utils/derivedProjects.js');
    const { projectIds, chain } = await ptlHierarchyProjects(me.employee);
    const items = projectIds.length
      ? await Project.find({ _id: { $in: projectIds } }).select('name code jobNumber status branch clientName currentStage services').sort({ name: 1 }).lean()
      : [];
    return res.json({ items, chain });
  } catch (err) {
    return next(err);
  }
}
