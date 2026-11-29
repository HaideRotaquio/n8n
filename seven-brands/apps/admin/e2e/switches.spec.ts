import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";
import { OWNER } from "./users";

test("an owner turns a feature off with a reason, sees it recorded, and turns it back on", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto("/switches");
  await expect(page.getByRole("heading", { name: "Switches" })).toBeVisible();
  const row = page.locator('[data-switch="free-claims"]');
  await expect(row.getByText("On", { exact: true })).toBeVisible();

  // A reason is required.
  await row.getByRole("button", { name: "Turn off" }).click();
  await expect(row.getByText("Off", { exact: true })).toHaveCount(0);

  await row.getByLabel("Reason for turning off Free pack claims").fill("Abuse from one account");
  await row.getByRole("button", { name: "Turn off" }).click();
  await expect(row.getByText("Off", { exact: true })).toBeVisible();
  await expect(row.getByText(/Abuse from one account/)).toBeVisible();
  await expect(row.getByText(/Customers see: “Free packs are paused/)).toBeVisible();
  await expect(page.getByText(/1 switch is off: Free pack claims/)).toBeVisible();

  await page.goto("/audit");
  await expect(page.getByText("switch.off").first()).toBeVisible();

  await page.goto("/switches");
  await page.locator('[data-switch="free-claims"]').getByRole("button", { name: "Turn back on" }).click();
  await expect(page.locator('[data-switch="free-claims"]').getByText("On", { exact: true })).toBeVisible();
  await expect(page.getByText(/switch(es)? (is|are) off/)).toHaveCount(0);
});
