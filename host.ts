import type { Resource } from "ziran";
import type { SkinPurchase } from "./skin-products";
import type { AwardLedger } from "waozi/entity/profile";
import type { AccountScope } from "ziran/storage/accounts";
import type { Status } from "ziran/rpc/reply";
import type { LinkEdit, LinkRead, LinkTarget } from "ziran/app/links";
import type { UnlockAction, UnlockOperation } from "waozi/grants/node";
import type { AchievementRead } from "./achievements";
import type { Details } from "./sessions";

export type HabitReceipt = () => "pending" | "added" | "failed";

/** What a host adds to earned badges: their pictures and a page for each. */
export interface BadgeHost {
  art: (id: string) => Resource | undefined;
  open: (id: string) => void;
}

/** A presentation host never opens or syncs a second Practice replica. */
export interface PracticeHost {
  preferences?: {
    legacySetting: (key: string) => string | undefined;
    externalAchievementAlerts?: boolean;
    badges?: BadgeHost;
    offerHabit?: (target: LinkTarget, name: string) => (() => HabitReceipt) | undefined;
    ledger?: AwardLedger;
    /** Opens the host's page that sells Dew. */
    openDew?: () => void;
  };
  frame: (time: number, linksOnly?: boolean) => boolean;
  scope: () => PracticeDataScope | undefined;
  read: () => LinkRead;
  achievements: (locale: number, time: number) => AchievementRead;
  alertPreference: () => boolean | undefined;
  setAlertPreference: (enabled: boolean) => Status;
  takeAwardAlert: () => string[] | undefined;
  writeStatus: () => Status;
  syncStatus: () => Status;
  edit: (change: LinkEdit) => Status;
  create: (
    id: string,
    activity: number,
    startedAt: number,
    rounds: number[],
    details: Details
  ) => Status;
  mood: (id: string, value: number) => Status;
  discard: (id: string) => Status;
  unlockContext: () => { key: string; current: () => boolean } | undefined;
  purchaseSkin?: (purchase: SkinPurchase) => UnlockOperation | undefined;
  unlock: (action: UnlockAction) => UnlockOperation | undefined;
  /** The account that pays while the records belong to a device-local user. */
  unlockScope?: () => AccountScope | undefined;
}

/** localUser identifies an existing device-local Breeze user, never an Entity account. */
export interface PracticeDataScope extends AccountScope {
  localUser?: string;
}

export const practiceContract = { name: "xyz.waozi.practice.sessions", version: 1 };
export const practiceEndpoints = {
  read: "practice.v1.read",
  achievements: "practice.v1.achievement-progress",
  alertPreference: "practice.v1.achievement-alerts",
  write: "practice.v1.write",
  result: "practice.v1.write-result",
  unlock: "practice.v1.unlock",
  unlockResult: "practice.v1.unlock-result",
  cancelUnlock: "practice.v1.unlock-cancel"
};
