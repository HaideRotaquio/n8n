import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "./client";
import { clearSwitchCache, isSwitchOn, listSwitches, setSwitch, SWITCH_CACHE_MS, switchState } from "./index";
import { auditLog } from "./schema";
import { createTestDb } from "./testing";

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
});
afterAll(async () => {
  await h?.close();
});

describe("kill switches", () => {
  it("everything is on until someone turns it off", async () => {
    clearSwitchCache();
    expect(Object.values(await switchState(h.db)).every(Boolean)).toBe(true);
    expect((await listSwitches(h.db)).find((s) => s.key === "checkout")).toMatchObject({ enabled: true, reason: null });
  });

  it("turning off needs a reason, is audited, and takes effect immediately in this process", async () => {
    await expect(setSwitch(h.db, { actorUserId: null }, { key: "checkout", enabled: false })).rejects.toThrow(/why/);
    await expect(setSwitch(h.db, { actorUserId: null }, { key: "nope", enabled: false, reason: "x" })).rejects.toThrow(/Unknown/);
    await setSwitch(h.db, { actorUserId: null }, { key: "checkout", enabled: false, reason: "Payment provider outage" });
    expect(await isSwitchOn(h.db, "checkout")).toBe(false);
    expect(await isSwitchOn(h.db, "downloads")).toBe(true);
    expect((await listSwitches(h.db)).find((s) => s.key === "checkout")).toMatchObject({ enabled: false, reason: "Payment provider outage" });
    const audit = await h.db.select().from(auditLog).where(eq(auditLog.entityId, "checkout"));
    expect(audit.map((a) => a.action)).toEqual(["switch.off"]);
    await setSwitch(h.db, { actorUserId: null }, { key: "checkout", enabled: true });
    expect(await isSwitchOn(h.db, "checkout")).toBe(true);
  });

  it("other processes pick a flip up within the cache window", async () => {
    clearSwitchCache();
    const t0 = Date.now();
    expect((await switchState(h.db, t0)).signups).toBe(true);
    // Another process flips it (simulated by writing the row directly, bypassing this process's cache clear).
    const { featureSwitch } = await import("./schema");
    await h.db.insert(featureSwitch).values({ key: "signups", enabled: false, reason: "spam" }).onConflictDoUpdate({ target: featureSwitch.key, set: { enabled: false } });
    expect((await switchState(h.db, t0 + 1000)).signups).toBe(true); // still cached
    expect((await switchState(h.db, t0 + SWITCH_CACHE_MS + 1)).signups).toBe(false);
  });
});
