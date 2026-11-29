"use server";

import { AppError, can } from "@sb/core";
import { getDb, setSwitch } from "@sb/db";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { getStaff, requestAuditContext } from "@/lib/server";

/** Flips one kill switch. Owners only; turning a switch off needs a reason (kept with the switch and in the audit log). */
export async function setSwitchAction(key: string, enabled: boolean, _prev: ActionState, form: FormData): Promise<ActionState> {
  const staff = await getStaff();
  if (!staff || !can(staff.grants, "switches.write")) return { ok: false, message: "Only owners can flip switches." };
  try {
    await setSwitch(getDb(), await requestAuditContext(staff.user.id), { key, enabled, reason: String(form.get("reason") ?? "") });
  } catch (err) {
    if (err instanceof AppError) return { ok: false, message: err.message };
    throw err;
  }
  revalidatePath("/switches");
  return { ok: true, message: enabled ? "Back on. The store picks it up within a few seconds." : "Turned off. The store picks it up within a few seconds." };
}
