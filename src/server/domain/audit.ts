import { db } from '../../db/index.ts';
import { auditLogs } from '../../db/schema.ts';

export async function recordAuditLog(entry: {
  actorEmployeeId?: number | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details?: Record<string, unknown>;
  reason?: string | null;
}) {
  await db.insert(auditLogs).values({
    actorEmployeeId: entry.actorEmployeeId ?? null,
    actorEmail: entry.actorEmail ?? null,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId != null ? String(entry.entityId) : null,
    detailsJson: entry.details ?? {},
    reason: entry.reason ?? null,
  });
}
