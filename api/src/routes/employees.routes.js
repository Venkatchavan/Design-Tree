import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import {
  requireInternal,
  requireUserAdmin,
  requireRole,
} from '../middlewares/requireRole.js';
import {
  createEmployee,
  employeeFilters,
  getEmployee,
  listAllocationOptions,
  listDuplicateEmployees,
  listEmployees,
  mergeEmployee,
  listSpocOptions,
  updateEmployee,
} from '../controllers/employees.controller.js';

const router = Router();

router.use(requireAuth);
router.get('/', requireInternal(), listEmployees);
router.get('/filters', requireInternal(), employeeFilters);
// Same roles that may save project team allocations (projects.routes.js team-leads),
// plus Admin, who picks the Team Lead when opening a single-service project.
router.get('/allocation-options', requireRole('coordinator', 'design_mgmt_head', 'technical_director', 'admin_billing'), listAllocationOptions);
router.get('/spoc-options', requireRole('admin_billing', 'technical_director', 'hr'), listSpocOptions);
// Superuser only: requireRole would also let the FD/WD/ED super roles through.
const superuserOnly = (req, res, next) => (req.user?.role === 'superuser' ? next() : res.status(403).json({ message: 'You do not have access to this area.' }));
router.get('/duplicates', superuserOnly, listDuplicateEmployees);
router.get('/:id', requireInternal(), getEmployee);
router.post('/', requireUserAdmin(), createEmployee);
router.put('/:id', requireUserAdmin(), updateEmployee);
router.post('/:id/merge', superuserOnly, mergeEmployee);

export default router;
