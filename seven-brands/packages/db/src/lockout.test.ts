import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "./client";
import { lockedUntil, lockoutKey, LOCKOUT_FAILURES, LOCKOUT_MINUTES, recordSignIn } from "./index";
import { createTestDb } from "./testing";

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
});
afterAll(async () => {
  await h?.close();
});

describe("account lockout", () => {
  it("locks after 10 failures in a row, for 15 minutes, then starts counting again", async () => {
    const key = lockoutKey("store", "  Ada@Example.test ");
    expect(key).toBe("store:ada@example.test");
    const t0 = new Date("2026-12-02T10:00:00Z");
    for (let i = 0; i < LOCKOUT_FAILURES - 1; i++) await recordSignIn(h.db, key, false, t0);
    expect(await lockedUntil(h.db, key, t0)).toBeNull();
    await recordSignIn(h.db, key, false, t0);
    expect(await lockedUntil(h.db, key, t0)).toEqual(new Date(t0.getTime() + LOCKOUT_MINUTES * 60_000));
    const later = new Date(t0.getTime() + (LOCKOUT_MINUTES + 1) * 60_000);
    expect(await lockedUntil(h.db, key, later)).toBeNull();
    await recordSignIn(h.db, key, false, later); // counting restarts at 1
    expect(await lockedUntil(h.db, key, later)).toBeNull();
  });

  it("a successful sign-in clears the count", async () => {
    const key = lockoutKey("admin", "owner@example.test");
    for (let i = 0; i < LOCKOUT_FAILURES - 1; i++) await recordSignIn(h.db, key, false);
    await recordSignIn(h.db, key, true);
    await recordSignIn(h.db, key, false);
    expect(await lockedUntil(h.db, key)).toBeNull();
  });
});
