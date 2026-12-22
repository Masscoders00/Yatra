import type { Request } from 'express';
import type { Db, Tx } from '../../db/client.js';
import { schema } from '../../db/client.js';

export interface AuditEntry {
  actorUserId?: string | null;
  action: string;
  resourceType?: string;
  resourceId?: string;
  outcome?: 'success' | 'failure';
}

/** Records who did what. Never pass passwords, tokens or message contents. */
export async function audit(db: Db | Tx, req: Request | undefined, entry: AuditEntry): Promise<void> {
  await db.insert(schema.auditLogs).values({
    actorUserId: entry.actorUserId ?? req?.user?.id ?? null,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId,
    outcome: entry.outcome ?? 'success',
    ip: req?.ip,
  });
}
