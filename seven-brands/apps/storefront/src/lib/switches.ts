import "server-only";
import { featureSwitch, type SwitchKey } from "@sb/core";
import { getDb, isSwitchOn, switchState } from "@sb/db";

/** Kill switches as the store sees them (cached for a few seconds per server process). */
export const isOn = (key: SwitchKey) => isSwitchOn(getDb(), key);
export const switches = () => switchState(getDb());
export const pausedMessage = (key: SwitchKey) => featureSwitch(key).offMessage;
