import { eq, sql } from "drizzle-orm";
import type { Database } from "../client";
import { loginLockout } from "../schema";

/**
 * Account lockout: after LOCKOUT_FAILURES failed sign-ins in a row the account is locked for LOCKOUT_MINUTES, whatever
 * IP the attempts come from (the per-IP rate limit in the auth library covers single sources). A successful sign-in
 * clears the count. Locks are short on purpose, so nobody can keep a real customer locked out for long.
 */
export const LOCKOUT_FAILURES = 10;
export const LOCKOUT_MINUTES = 15;

export const lockoutKey = (app: string, email: string) => `${app}:${email.trim().toLowerCase()}`.slice(0, 320);

/** When the account is locked, the time it unlocks; otherwise null. */
export async function lockedUntil(db: Database, key: string, now = new Date()): Promise<Date | null> {
  const [row] = await db.select({ lockedUntil: loginLockout.lockedUntil }).from(loginLockout).where(eq(loginLockout.key, key));
  return row?.lockedUntil && row.lockedUntil > now ? row.lockedUntil : null;
}

export async function recordSignIn(db: Database, key: string, ok: boolean, now = new Date()): Promise<void> {
  if (ok) {
    await db.delete(loginLockout).where(eq(loginLockout.key, key));
    return;
  }
  const lockAt = new Date(now.getTime() + LOCKOUT_MINUTES * 60_000);
  await db
    .insert(loginLockout)
    .values({ key, failures: 1, updatedAt: now })
    .onConflictDoUpdate({
      target: loginLockout.key,
      set: {
        // Start counting again once a previous lock has expired.
        failures: sql`case when ${loginLockout.lockedUntil} is not null and ${loginLockout.lockedUntil} <= ${now} then 1 else ${loginLockout.failures} + 1 end`,
        lockedUntil: sql`case when (case when ${loginLockout.lockedUntil} is not null and ${loginLockout.lockedUntil} <= ${now} then 1 else ${loginLockout.failures} + 1 end) >= ${LOCKOUT_FAILURES} then ${lockAt} else (case when ${loginLockout.lockedUntil} <= ${now} then null else ${loginLockout.lockedUntil} end) end`,
        updatedAt: now,
      },
    });
}
