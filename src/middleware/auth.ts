import type { NextFunction, Request, Response } from 'express';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { employees, rolesPermissions } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { ensureStructuralDefaults } from '../server/bootstrap.ts';
import { verifyStaffToken } from '../server/crypto.ts';
import type { AuthenticatedEmployee, StaffRole } from '../shared/types.ts';

export interface StaffRequest extends Request {
  employee?: AuthenticatedEmployee;
}

const DEFAULT_OWNER_EMAIL = (
  process.env['INITIAL_ADMIN_EMAIL'] || 'toobaabbasi35@gmail.com'
).toLowerCase();

async function resolveEmployeeFromToken(
  token: string
): Promise<AuthenticatedEmployee | null> {
  await ensureStructuralDefaults();

  // 1. Check signed server-side staff token (for email/password staff accounts)
  if (token.startsWith('mpstaff.')) {
    const payload = verifyStaffToken(token);
    if (!payload) return null;

    const rows = await db
      .select()
      .from(employees)
      .where(eq(employees.id, payload.employeeId))
      .limit(1);
    const emp = rows[0];
    if (!emp || !emp.isActive) return null;

    const roleRows = await db
      .select()
      .from(rolesPermissions)
      .where(eq(rolesPermissions.role, emp.role))
      .limit(1);

    return {
      id: emp.id,
      email: emp.email,
      fullName: emp.fullName,
      role: emp.role as StaffRole,
      permissions: roleRows[0]?.permissions ?? [],
      isActive: emp.isActive,
    };
  }

  // 2. Verify Firebase Auth ID token
  const decoded = await adminAuth.verifyIdToken(token);
  const email = (decoded.email ?? '').toLowerCase();
  const uid = decoded.uid;
  const displayName = decoded.name || email.split('@')[0] || 'Staff Member';

  let empRows = await db
    .select()
    .from(employees)
    .where(eq(employees.uid, uid))
    .limit(1);

  if (empRows.length === 0 && email) {
    empRows = await db
      .select()
      .from(employees)
      .where(eq(employees.email, email))
      .limit(1);

    if (empRows.length > 0 && !empRows[0].uid) {
      await db
        .update(employees)
        .set({ uid, updatedAt: new Date() })
        .where(eq(employees.id, empRows[0].id));
    }
  }

  // Bootstrap initial owner if no owner_admin exists and email matches initial admin
  if (empRows.length === 0 && email) {
    const ownerCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(employees)
      .where(eq(employees.role, 'owner_admin'));

    const hasOwner = (ownerCountRes[0]?.count ?? 0) > 0;
    if (!hasOwner || email === DEFAULT_OWNER_EMAIL) {
      const inserted = await db
        .insert(employees)
        .values({
          uid,
          email,
          fullName: displayName,
          role: 'owner_admin',
          isActive: true,
        })
        .onConflictDoUpdate({
          target: employees.email,
          set: { uid, updatedAt: new Date() },
        })
        .returning();
      empRows = inserted;
    }
  }

  const emp = empRows[0];
  if (!emp || !emp.isActive) return null;

  const roleRows = await db
    .select()
    .from(rolesPermissions)
    .where(eq(rolesPermissions.role, emp.role))
    .limit(1);

  return {
    id: emp.id,
    email: emp.email,
    fullName: emp.fullName,
    role: emp.role as StaffRole,
    permissions: roleRows[0]?.permissions ?? [],
    isActive: emp.isActive,
  };
}

export const requireEmployee = async (
  req: StaffRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing.' });
    return;
  }

  try {
    const employee = await resolveEmployeeFromToken(token);
    if (!employee) {
      res.status(403).json({
        error: 'Access denied. Your account is not an active staff member.',
      });
      return;
    }
    req.employee = employee;
    next();
  } catch (err) {
    console.error('Authentication check failed:', err);
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
};

export function requirePermission(...required: string[]) {
  return (req: StaffRequest, res: Response, next: NextFunction): void => {
    const emp = req.employee;
    if (!emp) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (emp.role === 'owner_admin') {
      next();
      return;
    }
    const hasAny = required.some((perm) => emp.permissions.includes(perm));
    if (!hasAny) {
      res.status(403).json({
        error: `Forbidden: requires permission (${required.join(' or ')}).`,
      });
      return;
    }
    next();
  };
}
