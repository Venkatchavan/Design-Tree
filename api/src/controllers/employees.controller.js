import bcrypt from 'bcryptjs';
import { ROLE_KEYS, USER_ADMIN_ROLES, isSuperRole } from '../config/roles.js';
import { Employee } from '../models/Employee.js';
import { User } from '../models/User.js';
import { directoryPage } from '../utils/directoryPage.js';
import { eligibleSpocs } from '../utils/spocOptions.js';
import { allocationOptions } from '../utils/allocationOptions.js';

export async function listAllocationOptions(_req, res, next) {
  try { return res.status(200).json(await allocationOptions()); }
  catch (error) { return next(error); }
}

export async function listSpocOptions(_req, res, next) {
  try { return res.status(200).json(await eligibleSpocs()); }
  catch (error) { return next(error); }
}
import { requireActiveBranch } from '../utils/branches.js';
import {
  employeeLoginSchema,
  employeeSchema,
  employeeUpdateSchema,
} from '../validation/employee.schema.js';

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listEmployees(req, res, next) {
  try {
    const { page, limit, skip } = directoryPage(req.query);
    const { branch, department, status, search } = req.query;
    const filter = {};
    if (branch) filter.branch = branch;
    if (department) filter.department = department;
    if (status) {
      const s = String(status).trim().toLowerCase();
      if (s === 'active') filter.status = 'Active';
      else if (s === 'on leave' || s === 'on-leave' || s === 'onleave') filter.status = 'On Leave';
      else if (s === 'exited') filter.status = 'Exited';
      else filter.status = status;
    }
    if (search) {
      const rx = new RegExp(escapeRegExp(search), 'i');
      filter.$or = [
        { firstName: rx },
        { lastName: rx },
        { empId: rx },
        { email: rx },
        { designation: rx },
      ];
    }
    const [items, total] = await Promise.all([
      Employee.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
      Employee.countDocuments(filter),
    ]);
    return res.status(200).json({ items, total, page, limit, hasMore: skip + items.length < total });
  } catch (err) {
    return next(err);
  }
}

export async function employeeFilters(_req, res, next) {
  try {
    const [branches, departments, designations] = await Promise.all([
      Employee.distinct('branch'),
      Employee.distinct('department'),
      Employee.distinct('designation'),
    ]);
    const { branchOptionsWithLegacy } = await import('../utils/branches.js');
    return res.status(200).json({
      branches: await branchOptionsWithLegacy(branches),
      departments: departments.filter(Boolean).sort(),
      designations: designations.filter(Boolean).sort(),
    });
  } catch (err) {
    return next(err);
  }
}

export async function getEmployee(req, res, next) {
  try {
    const employee = await Employee.findById(req.params.id).populate(
      'user',
      'email role isActive',
    );
    if (!employee)
      return res.status(404).json({ message: 'Employee not found.' });
    return res.status(200).json({ employee });
  } catch (err) {
    return next(err);
  }
}

export async function createEmployee(req, res, next) {
  try {
    const { login, ...body } = req.body ?? {};
    const parsed = employeeSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid employee data.', errors: parsed.error.issues });
    }
    if (parsed.data.branch) {
      try {
        parsed.data.branch = await requireActiveBranch(parsed.data.branch);
      } catch (err) {
        return res.status(err.status ?? 400).json({ message: err.message });
      }
    }
    // Mandatory-4 on create: firstName (schema) + login email/password/role,
    // but only for callers who may provision logins. Others may create
    // login-less records (route guard currently limits POST to those roles).
    const callerRole = req.user?.role;
    const canProvisionLogin = isSuperRole(callerRole) || USER_ADMIN_ROLES.includes(callerRole);
    if (canProvisionLogin && login == null) {
      return res.status(400).json({ message: 'Login email, password and role are required.' });
    }
    let loginData = null;
    if (login != null) {
      const loginParsed = employeeLoginSchema.safeParse(login);
      if (!loginParsed.success) {
        return res.status(400).json({ message: 'Invalid login data.', errors: loginParsed.error.issues });
      }
      if (!ROLE_KEYS.includes(loginParsed.data.role)) {
        return res.status(400).json({ message: 'Unknown role.' });
      }
      if (['client', 'architect'].includes(loginParsed.data.role)) {
        return res.status(400).json({
          message: 'External roles don\u2019t get employee records \u2014 create them under HR \u2192 External access.',
        });
      }
      const clash = await User.findOne({ email: loginParsed.data.email });
      if (clash) {
        return res
          .status(409)
          .json({ message: 'A login with this email already exists.' });
      }
      loginData = loginParsed.data;
    }

    let employee;
    try {
      employee = await Employee.create(parsed.data);
    } catch (err) {
      if (err?.code === 11000) {
        return res
          .status(409)
          .json({ message: 'An employee with this ID already exists.' });
      }
      throw err;
    }

    if (loginData) {
      try {
        const name = `${employee.firstName ?? ''} ${employee.lastName ?? ''}`.trim() || loginData.email;
        const user = await User.create({
          name,
          email: loginData.email,
          passwordHash: await bcrypt.hash(loginData.password, 10),
          role: loginData.role,
          employee: employee._id,
        });
        employee.user = user._id;
        await employee.save();
      } catch (err) {
        await Employee.findByIdAndDelete(employee._id);
        if (err?.code === 11000) {
          return res
            .status(409)
            .json({ message: 'A login with this email already exists.' });
        }
        throw err;
      }
    }

    const created = await Employee.findById(employee._id).populate(
      'user',
      'email role isActive',
    );
    return res.status(201).json({ employee: created });
  } catch (err) {
    return next(err);
  }
}

export async function updateEmployee(req, res, next) {
  try {
    const { login, ...body } = req.body ?? {};
    const parsed = employeeUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid employee data.', errors: parsed.error.issues });
    }
    if (parsed.data.branch) {
      try {
        parsed.data.branch = await requireActiveBranch(parsed.data.branch);
      } catch (err) {
        return res.status(err.status ?? 400).json({ message: err.message });
      }
    }

    // Optional: attach a login to an employee that was created without one.
    let loginData = null;
    if (login != null) {
      const existing = await Employee.findById(req.params.id).select('user');
      if (!existing) return res.status(404).json({ message: 'Employee not found.' });
      if (existing.user) {
        return res.status(409).json({ message: 'This employee already has a login linked.' });
      }
      const loginParsed = employeeLoginSchema.safeParse(login);
      if (!loginParsed.success) {
        return res.status(400).json({ message: 'Invalid login data.', errors: loginParsed.error.issues });
      }
      if (!ROLE_KEYS.includes(loginParsed.data.role)) {
        return res.status(400).json({ message: 'Unknown role.' });
      }
      if (['client', 'architect'].includes(loginParsed.data.role)) {
        return res.status(400).json({
          message: 'External roles don’t get employee records — create them under HR → External access.',
        });
      }
      if (await User.findOne({ email: loginParsed.data.email })) {
        return res.status(409).json({ message: 'A login with this email already exists.' });
      }
      loginData = loginParsed.data;
    }

    const employee = await Employee.findByIdAndUpdate(
      req.params.id,
      parsed.data,
      { new: true, returnDocument: 'after', runValidators: true },
    ).populate('user', 'email role isActive');
    if (!employee)
      return res.status(404).json({ message: 'Employee not found.' });

    if (loginData) {
      try {
        const name = `${employee.firstName ?? ''} ${employee.lastName ?? ''}`.trim() || loginData.email;
        const user = await User.create({
          name,
          email: loginData.email,
          passwordHash: await bcrypt.hash(loginData.password, 10),
          role: loginData.role,
          employee: employee._id,
        });
        employee.user = user._id;
        await employee.save();
      } catch (err) {
        if (err?.code === 11000) {
          return res.status(409).json({
            message: 'Employee details saved, but a login with this email already exists.',
          });
        }
        throw err;
      }
      const withLogin = await Employee.findById(employee._id).populate('user', 'email role isActive');
      return res.status(200).json({ employee: withLogin });
    }
    return res.status(200).json({ employee });
  } catch (err) {
    if (err?.code === 11000) {
      return res
        .status(409)
        .json({ message: 'An employee with this ID already exists.' });
    }
    return next(err);
  }
}

// 15 Dec 2026: superuser-only duplicate review and merge.
export async function listDuplicateEmployees(_req, res, next) {
  try {
    const { duplicateGroups } = await import('../utils/employeeMerge.js');
    return res.status(200).json({ groups: await duplicateGroups() });
  } catch (err) {
    return next(err);
  }
}

export async function mergeEmployee(req, res, next) {
  try {
    const { mergeEmployees, MergeError } = await import('../utils/employeeMerge.js');
    try {
      const result = await mergeEmployees({ duplicateId: req.params.id, keepId: req.body?.keepId });
      console.info(`[employee-merge] ${req.user?.id} merged ${result.removed.empId} (${result.removed.name}) into ${result.kept.empId}; login moved: ${result.loginMoved}; references: ${result.repointed.join(', ') || 'none'}`);
      return res.status(200).json(result);
    } catch (err) {
      if (err instanceof MergeError) return res.status(err.status).json({ message: err.message });
      throw err;
    }
  } catch (err) {
    return next(err);
  }
}
