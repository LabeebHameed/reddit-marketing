import { db, tables } from "@/db";

export async function audit(
  event: string,
  opts: { entityType?: string; entityId?: string; detail?: Record<string, unknown> } = {},
): Promise<void> {
  try {
    await db.insert(tables.auditLog).values({
      event,
      entityType: opts.entityType,
      entityId: opts.entityId,
      detail: opts.detail,
    });
  } catch (err) {
    // Audit logging must never break the main flow.
    console.error("audit_log insert failed", event, err);
  }
}
