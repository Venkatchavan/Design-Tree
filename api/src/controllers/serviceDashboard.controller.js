import { ServiceDashboard } from '../models/ServiceDashboard.js';
import { serviceDashboardSchema } from '../validation/serviceDashboard.schema.js';
import { expandServiceCodes } from '../config/services.js';
import { User } from '../models/User.js';

const TL_SCOPED = ['team_lead', 'assoc_technical_director'];
const SCOPED_SERVICES = ['QS', 'QAQC', 'GBS', 'BIM'];

export async function listServiceDashboards(req, res, next) {
  try {
    const filter = {};
    if (req.query.project) filter.project = req.query.project;
    if (req.query.service) filter.service = req.query.service;
    const items = await ServiceDashboard.find(filter);
    return res.status(200).json({ items, total: items.length });
  } catch (err) {
    return next(err);
  }
}

// One record per project and service; saving creates it or updates it.
export async function saveServiceDashboard(req, res, next) {
  const parsed = serviceDashboardSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Invalid data.' });
  }
  const { project, service, ...fields } = parsed.data;
  try {
    // 19 Dec 2026: a team lead can only edit details of their own department's service.
    if (TL_SCOPED.includes(req.user.role) && SCOPED_SERVICES.includes(service)) {
      const loginUser = await User.findById(req.user.id).select('employee').populate('employee', 'department headOfDepartments').lean();
      const emp = loginUser?.employee;
      const own = emp
        ? expandServiceCodes([emp.department, ...(emp.headOfDepartments ?? [])]).map((c) => (c === 'QA/QC' ? 'QAQC' : c))
        : [];
      if (!own.includes(service)) {
        return res.status(403).json({ message: `Team Leads cannot edit ${service} details.` });
      }
    }
    const doc = await ServiceDashboard.findOneAndUpdate(
      { project, service },
      { $set: { project, service, ...fields } },
      { upsert: true, new: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
    );
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}
