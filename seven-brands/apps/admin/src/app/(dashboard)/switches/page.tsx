import { can } from "@sb/core";
import { getDb, listSwitches, SWITCH_CACHE_MS } from "@sb/db";
import { Badge, Card, Notice, PageHeader } from "@sb/ui";
import { ActionForm } from "@/components/action-form";
import { requirePageStaff } from "@/lib/server";
import { setSwitchAction } from "./actions";

export const metadata = { title: "Switches" };
export const dynamic = "force-dynamic";

const AREAS = ["Store", "Developers", "Production", "Effects"] as const;

export default async function SwitchesPage() {
  const staff = await requirePageStaff("infrastructure.read", "global");
  const canFlip = can(staff.grants, "switches.write");
  const all = await listSwitches(getDb());
  const off = all.filter((s) => !s.enabled);
  return (
    <>
      <PageHeader
        title="Switches"
        description={`Turn a feature off in seconds when something goes wrong, without a release. The store and worker pick up a change within ${SWITCH_CACHE_MS / 1000} seconds. Customers see a friendly "paused" message, never an error. Every flip is in the audit log.`}
      />
      {off.length > 0 && (
        <div className="mb-6">
          <Notice tone="danger">
            {off.length} switch{off.length === 1 ? " is" : "es are"} off: {off.map((s) => s.label).join(", ")}.
          </Notice>
        </div>
      )}
      {!canFlip && (
        <div className="mb-6">
          <Notice>You can see the switches; only owners can flip them.</Notice>
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        {AREAS.map((area) => (
          <Card key={area} title={area}>
            <ul className="divide-y divide-[var(--color-border)]">
              {all
                .filter((s) => s.area === area)
                .map((s) => (
                  <li key={s.key} className="py-3" data-switch={s.key}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 max-w-[48ch]">
                        <p className="font-semibold">
                          {s.label} <Badge tone={s.enabled ? "success" : "danger"}>{s.enabled ? "On" : "Off"}</Badge>
                        </p>
                        <p className="text-sm text-[var(--color-muted-text)]">{s.description}</p>
                        {s.updatedAt && (
                          <p className="mt-1 text-xs text-[var(--color-muted-text)]">
                            {s.enabled ? "Turned on" : "Turned off"} {s.updatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC
                            {s.updatedByName ? ` by ${s.updatedByName}` : ""}
                            {!s.enabled && s.reason ? `: “${s.reason}”` : ""}
                          </p>
                        )}
                        {!s.enabled && s.offMessage && <p className="mt-1 text-xs">Customers see: “{s.offMessage}”</p>}
                      </div>
                      {canFlip &&
                        (s.enabled ? (
                          <ActionForm action={setSwitchAction.bind(null, s.key, false)} submit="Turn off" variant="danger" className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
                            <label className="min-w-0 flex-1 text-xs sm:w-56 sm:flex-none">
                              <span className="sr-only">Reason for turning off {s.label}</span>
                              <input name="reason" required maxLength={300} placeholder="Why? (e.g. payment provider outage)" aria-label={`Reason for turning off ${s.label}`} className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-sm" />
                            </label>
                          </ActionForm>
                        ) : (
                          <ActionForm action={setSwitchAction.bind(null, s.key, true)} submit="Turn back on" className="flex items-end gap-2" />
                        ))}
                    </div>
                  </li>
                ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
