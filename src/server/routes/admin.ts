import { Router } from 'express';
import { asc, desc, eq } from 'drizzle-orm';
import { runDemoSeed } from '../../db/demo-seed.ts';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  businessSettings,
  employees,
  rolesPermissions,
} from '../../db/schema.ts';
import {
  requireEmployee,
  requirePermission,
  type StaffRequest,
} from '../../middleware/auth.ts';
import { hashPassword } from '../crypto.ts';
import { recordAuditLog } from '../domain/audit.ts';
import { ROLE_LABELS, type StaffRole } from '../../shared/types.ts';

export const adminRouter = Router();
adminRouter.use(requireEmployee);

// Employees
adminRouter.get('/employees', requirePermission('employees.read'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: employees.id,
        email: employees.email,
        fullName: employees.fullName,
        phone: employees.phone,
        role: employees.role,
        isActive: employees.isActive,
        createdAt: employees.createdAt,
      })
      .from(employees)
      .orderBy(asc(employees.id));
    res.json({ employees: rows });
  } catch (err) {
    console.error('List employees failed:', err);
    res.status(500).json({ error: 'Unable to load staff accounts.' });
  }
});

adminRouter.post(
  '/employees',
  requirePermission('employees.write'),
  async (req: StaffRequest, res) => {
    try {
      const { fullName, email, phone, role, password } = req.body as {
        fullName?: string;
        email?: string;
        phone?: string;
        role?: string;
        password?: string;
      };

      const cleanEmail = (email ?? '').trim().toLowerCase();
      if (!fullName?.trim() || !cleanEmail.includes('@') || !(role && role in ROLE_LABELS)) {
        res.status(400).json({
          error: 'Valid full name, email, and staff role are required.',
        });
        return;
      }

      if (password && password.length < 8) {
        res.status(400).json({
          error: 'Password must be at least 8 characters if provided.',
        });
        return;
      }

      const passwordHash = password ? hashPassword(password) : null;
      const inserted = await db
        .insert(employees)
        .values({
          fullName: fullName.trim(),
          email: cleanEmail,
          phone: phone?.trim() || null,
          role: role as StaffRole,
          passwordHash,
          isActive: true,
        })
        .returning({
          id: employees.id,
          email: employees.email,
          fullName: employees.fullName,
          phone: employees.phone,
          role: employees.role,
          isActive: employees.isActive,
          createdAt: employees.createdAt,
        });

      await recordAuditLog({
        actorEmployeeId: req.employee!.id,
        actorEmail: req.employee!.email,
        action: 'employee.created',
        entityType: 'employee',
        entityId: inserted[0].id,
        details: { email: cleanEmail, role },
      });

      res.status(201).json({ employee: inserted[0] });
    } catch (err) {
      console.error('Create employee failed:', err);
      res.status(500).json({ error: 'Unable to create employee account (email may already exist).' });
    }
  }
);

adminRouter.patch(
  '/employees/:id',
  requirePermission('employees.write'),
  async (req: StaffRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { role, isActive, fullName, phone, password } = req.body as {
        role?: string;
        isActive?: boolean;
        fullName?: string;
        phone?: string;
        password?: string;
      };

      const existing = await db
        .select()
        .from(employees)
        .where(eq(employees.id, id))
        .limit(1);
      if (!existing[0]) {
        res.status(404).json({ error: 'Employee not found.' });
        return;
      }

      if (id === req.employee!.id && isActive === false) {
        res.status(400).json({ error: 'You cannot deactivate your own account.' });
        return;
      }

      const updated = await db
        .update(employees)
        .set({
          role: role && role in ROLE_LABELS ? role : existing[0].role,
          isActive: isActive !== undefined ? isActive : existing[0].isActive,
          fullName: fullName !== undefined ? fullName.trim() : existing[0].fullName,
          phone: phone !== undefined ? phone?.trim() || null : existing[0].phone,
          passwordHash:
            password && password.length >= 8
              ? hashPassword(password)
              : existing[0].passwordHash,
          updatedAt: new Date(),
        })
        .where(eq(employees.id, id))
        .returning({
          id: employees.id,
          email: employees.email,
          fullName: employees.fullName,
          phone: employees.phone,
          role: employees.role,
          isActive: employees.isActive,
          createdAt: employees.createdAt,
        });

      await recordAuditLog({
        actorEmployeeId: req.employee!.id,
        actorEmail: req.employee!.email,
        action: 'employee.updated',
        entityType: 'employee',
        entityId: id,
        details: { role: updated[0].role, isActive: updated[0].isActive },
      });

      res.json({ employee: updated[0] });
    } catch (err) {
      console.error('Update employee failed:', err);
      res.status(500).json({ error: 'Unable to update employee.' });
    }
  }
);

// Role permissions
adminRouter.get('/roles', requirePermission('settings.read', 'employees.read'), async (_req, res) => {
  try {
    const rows = await db.select().from(rolesPermissions);
    res.json({ roles: rows });
  } catch (err) {
    console.error('Fetch roles failed:', err);
    res.status(500).json({ error: 'Unable to load role permissions.' });
  }
});

adminRouter.patch(
  '/roles/:role',
  requirePermission('settings.write'),
  async (req: StaffRequest, res) => {
    try {
      const role = String(req.params['role']);
      const { permissions } = req.body as { permissions?: string[] };
      if (!Array.isArray(permissions)) {
        res.status(400).json({ error: 'Permissions array is required.' });
        return;
      }
      if (role === 'owner_admin') {
        res.status(400).json({ error: 'Owner/Administrator retains full permissions.' });
        return;
      }

      const updated = await db
        .update(rolesPermissions)
        .set({ permissions, updatedAt: new Date() })
        .where(eq(rolesPermissions.role, role))
        .returning();

      await recordAuditLog({
        actorEmployeeId: req.employee!.id,
        actorEmail: req.employee!.email,
        action: 'role_permissions.updated',
        entityType: 'role',
        entityId: role,
        details: { permissions },
      });

      res.json({ role: updated[0] });
    } catch (err) {
      console.error('Update role permissions failed:', err);
      res.status(500).json({ error: 'Unable to update role permissions.' });
    }
  }
);

// Business settings (including explicitly unconfigured policy items)
adminRouter.get('/settings', requirePermission('settings.read'), async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(businessSettings)
      .orderBy(asc(businessSettings.category), asc(businessSettings.id));
    res.json({ settings: rows });
  } catch (err) {
    console.error('Fetch settings failed:', err);
    res.status(500).json({ error: 'Unable to load business settings.' });
  }
});

adminRouter.patch(
  '/settings/:key',
  requirePermission('settings.write'),
  async (req: StaffRequest, res) => {
    try {
      const key = String(req.params['key']);
      const { valueJson, isConfigured, reason } = req.body as {
        valueJson?: unknown;
        isConfigured?: boolean;
        reason?: string;
      };

      const existing = await db
        .select()
        .from(businessSettings)
        .where(eq(businessSettings.key, key))
        .limit(1);
      if (!existing[0]) {
        res.status(404).json({ error: 'Setting key not found.' });
        return;
      }

      const updated = await db
        .update(businessSettings)
        .set({
          valueJson: valueJson !== undefined ? valueJson : existing[0].valueJson,
          isConfigured:
            isConfigured !== undefined ? isConfigured : valueJson !== null,
          updatedByEmployeeId: req.employee!.id,
          updatedAt: new Date(),
        })
        .where(eq(businessSettings.key, key))
        .returning();

      await recordAuditLog({
        actorEmployeeId: req.employee!.id,
        actorEmail: req.employee!.email,
        action: 'business_setting.updated',
        entityType: 'business_setting',
        entityId: key,
        details: { previous: existing[0].valueJson, next: updated[0].valueJson },
        reason: reason?.trim() || null,
      });

      res.json({ setting: updated[0] });
    } catch (err) {
      console.error('Update setting failed:', err);
      res.status(500).json({ error: 'Unable to update business setting.' });
    }
  }
);

// Audit logs
adminRouter.get('/audit-logs', requirePermission('audit.read'), async (_req, res) => {
  try {
    const logs = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(200);
    res.json({ logs });
  } catch (err) {
    console.error('Fetch audit logs failed:', err);
    res.status(500).json({ error: 'Unable to load audit logs.' });
  }
});

// Explicit Demonstration Data Seeding (strictly separated from production migrations)
adminRouter.post(
  '/seed-demo',
  requirePermission('settings.write'),
  async (req: StaffRequest, res) => {
    try {
      const result = await runDemoSeed();
      await recordAuditLog({
        actorEmployeeId: req.employee!.id,
        actorEmail: req.employee!.email,
        action: 'demo_data.seeded',
        entityType: 'system',
        details: result,
      });
      res.json(result);
    } catch (err) {
      console.error('Demo seed failed:', err);
      res.status(500).json({ error: 'Unable to run demonstration catalog seed.' });
    }
  }
);
