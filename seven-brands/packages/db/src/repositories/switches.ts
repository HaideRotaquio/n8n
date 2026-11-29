import { FEATURE_SWITCHES, isSwitchKey, type FeatureSwitch, type SwitchKey } from "@sb/core";
import { ValidationError } from "@sb/core";
import type { Database } from "../client";
import { featureSwitch, user } from "../schema";
import { eq } from "drizzle-orm";
import { recordAudit, type AuditContext } from "./audit";

/** How long a process trusts its last read. Flipping a switch takes effect everywhere within this time. */
export const SWITCH_CACHE_MS = 5_000;

let cache: { at: number; state: Record<SwitchKey, boolean> } | null = null;

/** Forget the cached state (tests, and the admin right after a flip). */
export function clearSwitchCache(): void {
  cache = null;
}

/** Every switch's current state (true = on). Reads once per SWITCH_CACHE_MS per process. */
export async function switchState(db: Database, now = Date.now()): Promise<Record<SwitchKey, boolean>> {
  if (cache && now - cache.at < SWITCH_CACHE_MS) return cache.state;
  const rows = await db.select({ key: featureSwitch.key, enabled: featureSwitch.enabled }).from(featureSwitch);
  const state = Object.fromEntries(FEATURE_SWITCHES.map((s) => [s.key, true])) as Record<SwitchKey, boolean>;
  for (const r of rows) if (isSwitchKey(r.key)) state[r.key] = r.enabled;
  cache = { at: now, state };
  return state;
}

export async function isSwitchOn(db: Database, key: SwitchKey): Promise<boolean> {
  return (await switchState(db))[key];
}

export interface SwitchView extends FeatureSwitch {
  enabled: boolean;
  reason: string | null;
  updatedAt: Date | null;
  updatedByName: string | null;
}

/** All switches for the admin page, with who changed each one last. */
export async function listSwitches(db: Database): Promise<SwitchView[]> {
  const rows = await db
    .select({ row: featureSwitch, name: user.name })
    .from(featureSwitch)
    .leftJoin(user, eq(user.id, featureSwitch.updatedBy));
  const byKey = new Map(rows.map((r) => [r.row.key, r]));
  return FEATURE_SWITCHES.map((s) => {
    const r = byKey.get(s.key);
    return { ...s, enabled: r?.row.enabled ?? true, reason: r?.row.reason ?? null, updatedAt: r?.row.updatedAt ?? null, updatedByName: r?.name ?? null };
  });
}

/** Turns a switch on or off (audited). Turning one off needs a reason, so the next person knows why. */
export async function setSwitch(db: Database, ctx: AuditContext, input: { key: string; enabled: boolean; reason?: string }): Promise<void> {
  if (!isSwitchKey(input.key)) throw new ValidationError(`Unknown switch "${input.key}"`);
  const reason = input.reason?.trim().slice(0, 300) || null;
  if (!input.enabled && !reason) throw new ValidationError("Say why you're turning this off (a few words is enough).");
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(featureSwitch).where(eq(featureSwitch.key, input.key));
    const values = { key: input.key, enabled: input.enabled, reason, updatedBy: ctx.actorUserId, updatedAt: new Date() };
    await tx.insert(featureSwitch).values(values).onConflictDoUpdate({ target: featureSwitch.key, set: values });
    await recordAudit(tx, ctx, {
      action: input.enabled ? "switch.on" : "switch.off",
      entityType: "feature_switch",
      entityId: input.key,
      before: before ? { enabled: before.enabled, reason: before.reason } : { enabled: true },
      after: { enabled: input.enabled, reason },
    });
  });
  clearSwitchCache();
}
