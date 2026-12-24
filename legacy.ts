import { parseJson, randomId } from "ziran";
import { isObject } from "ziran/json/json";
import { invokeInstalledContract, listInstalledApps } from "ziran/app/installed";
import type { InstalledInvocation } from "ziran/app/installed";
import type { RemoteWrite } from "ziran/sync/inbox";
import { practiceContract } from "./host";

export interface LegacyPracticeBatch {
  user: string;
  owner: string;
  node: string;
  syncEnabled: boolean;
  rows: RemoteWrite[];
  partial: boolean;
}

export interface LegacyPracticeOperation {
  poll: () => {
    status:
      "pending" | "ok" | "invalid" | "conflict" | "retry" | "unavailable" | "failed";
  };
  cancel: () => void;
}

/** Import one page into Practice, and wait for its durable receipt before the next. */
export function importPracticeHistory(
  batch: LegacyPracticeBatch
): LegacyPracticeOperation {
  const id = "legacy-" + randomId();
  let invocation: InstalledInvocation | undefined;
  let sent = false,
    cancelled = false;
  let final:
    "ok" | "invalid" | "conflict" | "retry" | "unavailable" | "failed" | undefined;
  function call(endpoint: string, request: string): InstalledInvocation | undefined {
    const apps = listInstalledApps(practiceContract.name, practiceContract.version);
    if (apps !== undefined) {
      for (let i = 0; i < apps.length; i++) {
        if (apps[i].id === "practice") {
          return invokeInstalledContract(
            apps[i],
            practiceContract.name,
            practiceContract.version,
            JSON.stringify({ endpoint, request }),
            false
          );
        }
      }
    }
    return undefined;
  }
  return {
    poll: () => {
      if (cancelled) {
        return { status: "unavailable" };
      }
      if (final !== undefined) {
        return { status: final };
      }
      if (invocation === undefined) {
        invocation = call(
          sent ? "practice.v1.import-result" : "practice.v1.import",
          sent
            ? JSON.stringify({ id })
            : JSON.stringify({
                id,
                user: batch.user,
                owner: batch.owner,
                node: batch.node,
                syncEnabled: batch.syncEnabled,
                partial: batch.partial,
                rows: batch.rows
              })
        );
        sent = true;
      }
      if (invocation === undefined) {
        final = "unavailable";
        return { status: final };
      }
      const result = invocation.poll();
      if (result.state === "pending") {
        return { status: "pending" };
      }
      invocation = undefined;
      const parsed = result.reply === undefined ? undefined : parseJson(result.reply);
      const value = parsed !== undefined && parsed.ok ? parsed.value : undefined;
      if (isObject(value) && value.status === "pending") {
        return { status: "pending" };
      }
      const state = isObject(value) ? value.status : undefined;
      if (state === "retry") {
        final = "retry";
        return { status: "retry" };
      }
      if (state === "ok") {
        final = "ok";
        return { status: "ok" };
      } else if (state === "invalid") {
        final = "invalid";
        return { status: "invalid" };
      } else if (state === "conflict") {
        final = "conflict";
        return { status: "conflict" };
      } else if (state === "unavailable") {
        final = "unavailable";
        return { status: "unavailable" };
      } else {
        final = "failed";
        return { status: "failed" };
      }
    },
    cancel: () => {
      cancelled = true;
    }
  };
}

// The host maps old recording numbers to slots in the current account.
export { chooseMusic, selectedMusic, restoreLegacyMusic } from "./music";
export { practiceSettingsScope } from "./settings";
