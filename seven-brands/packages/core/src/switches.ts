/**
 * Kill switches: features an owner can turn off in seconds from the admin, with no release. Everything is on unless a
 * switch has been turned off. Each switch says what customers see while it's off, so a pause never looks like a crash.
 */

export interface FeatureSwitch {
  key: string;
  label: string;
  area: "Store" | "Developers" | "Production" | "Effects";
  description: string;
  /** Shown to customers while the switch is off. */
  offMessage: string;
}

export const FEATURE_SWITCHES = [
  { key: "checkout", label: "Checkout", area: "Store", description: "New purchases. Payments already made still complete and deliver.", offMessage: "Checkout is paused for a few minutes. Nothing has been charged. Please try again shortly." },
  { key: "free-claims", label: "Free pack claims", area: "Store", description: "Claiming free packs.", offMessage: "Free packs are paused for a few minutes. Please try again shortly." },
  { key: "downloads", label: "Downloads", area: "Store", description: "Downloading purchased files from the account page.", offMessage: "Downloads are paused for a few minutes while we check the files. Your purchases are safe." },
  { key: "signups", label: "New sign-ups", area: "Store", description: "Creating new customer accounts. Existing customers can still sign in.", offMessage: "New accounts are paused for a little while. If you already have an account, you can sign in." },
  { key: "developer-api", label: "CLI & AI-agent installs", area: "Developers", description: "Icon files for the command-line tool and MCP server. Searching keeps working.", offMessage: "Icon installs are paused for a few minutes. Please try again shortly." },
  { key: "ai-jobs", label: "AI production jobs", area: "Production", description: "Starting AI-assisted production and catalog-writing jobs. Queued jobs wait until it's back on.", offMessage: "AI jobs are paused. New jobs wait in the queue until they're switched back on." },
  { key: "hover-sound", label: "Hover to hear", area: "Effects", description: "The store's sound switch and hover sounds.", offMessage: "" },
  { key: "scroll-playback", label: "Scroll to play", area: "Effects", description: "The store's scroll-driven icon strip.", offMessage: "" },
] as const satisfies readonly FeatureSwitch[];

export type SwitchKey = (typeof FEATURE_SWITCHES)[number]["key"];

export function featureSwitch(key: SwitchKey): FeatureSwitch {
  return FEATURE_SWITCHES.find((s) => s.key === key)!;
}

export const isSwitchKey = (k: string): k is SwitchKey => FEATURE_SWITCHES.some((s) => s.key === k);
