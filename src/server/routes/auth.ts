import { Router } from 'express';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { employees, rolesPermissions } from '../../db/schema.ts';
import { requireEmployee, type StaffRequest } from '../../middleware/auth.ts';
import { ensureStructuralDefaults } from '../bootstrap.ts';
import { hashPassword, signStaffToken, verifyPassword } from '../crypto.ts';
import { recordAuditLog } from '../domain/audit.ts';
import type { StaffRole } from '../../shared/types.ts';

export const authRouter = Router();

authRouter.get('/status', async (_req, res) => {
  try {
    await ensureStructuralDefaults();
    const ownerRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(employees)
      .where(eq(employees.role, 'owner_admin'));

    res.json({
      hasOwner: (ownerRes[0]?.count ?? 0) > 0,
    });
  } catch (err) {
    console.error('Auth status check failed:', err);
    res.status(500).json({ error: 'Unable to check portal authentication status.' });
  }
});

// One-time first-run Owner setup when zero owner_admin accounts exist
authRouter.post('/claim-owner', async (req, res) => {
  try {
    await ensureStructuralDefaults();
    const { fullName, email, password } = req.body as {
      fullName?: string;
      email?: string;
      password?: string;
    };

    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanName = (fullName ?? '').trim();
    if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Valid full name and email are required.' });
      return;
    }
    if (!password || password.length < 8) {
      res
        .status(400)
        .json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const ownerRes = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(employees)
        .where(eq(employees.role, 'owner_admin'));

      if ((ownerRes[0]?.count ?? 0) > 0) {
        return { conflict: true as const };
      }

      const passwordHash = hashPassword(password);
      const inserted = await tx
        .insert(employees)
        .values({
          email: cleanEmail,
          fullName: cleanName,
          role: 'owner_admin',
          passwordHash,
          isActive: true,
        })
        .returning();

      const owner = inserted[0];
      const roleRows = await tx
        .select()
        .from(rolesPermissions)
        .where(eq(rolesPermissions.role, 'owner_admin'))
        .limit(1);

      return {
        conflict: false as const,
        owner,
        permissions: roleRows[0]?.permissions ?? [],
      };
    });

    if (result.conflict) {
      res.status(409).json({
        error: 'An Owner/Administrator account already exists. Please sign in.',
      });
      return;
    }

    await recordAuditLog({
      actorEmployeeId: result.owner.id,
      actorEmail: result.owner.email,
      action: 'owner.claimed',
      entityType: 'employee',
      entityId: result.owner.id,
      details: { role: 'owner_admin' },
    });

    const token = signStaffToken(result.owner.id, result.owner.email);
    res.status(201).json({
      token,
      employee: {
        id: result.owner.id,
        email: result.owner.email,
        fullName: result.owner.fullName,
        role: result.owner.role as StaffRole,
        permissions: result.permissions,
        isActive: result.owner.isActive,
      },
    });
  } catch (err) {
    console.error('Owner claim failed:', err);
    res.status(500).json({ error: 'Unable to complete first-run Owner setup.' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    await ensureStructuralDefaults();
    const { email, password } = req.body as {
      email?: string;
      password?: string;
    };
    const cleanEmail = (email ?? '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const rows = await db
      .select()
      .from(employees)
      .where(eq(employees.email, cleanEmail))
      .limit(1);
    const emp = rows[0];

    if (!emp || !emp.passwordHash || !verifyPassword(password, emp.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!emp.isActive) {
      res.status(403).json({
        error: 'Your staff account has been deactivated. Contact an Administrator.',
      });
      return;
    }

    const roleRows = await db
      .select()
      .from(rolesPermissions)
      .where(eq(rolesPermissions.role, emp.role))
      .limit(1);

    const token = signStaffToken(emp.id, emp.email);
    res.json({
      token,
      employee: {
        id: emp.id,
        email: emp.email,
        fullName: emp.fullName,
        role: emp.role as StaffRole,
        permissions: roleRows[0]?.permissions ?? [],
        isActive: emp.isActive,
      },
    });
  } catch (err) {
    console.error('Staff login failed:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

authRouter.get('/me', requireEmployee, async (req: StaffRequest, res) => {
  res.json({ employee: req.employee });
});
