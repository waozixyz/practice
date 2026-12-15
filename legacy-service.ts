import { parseJson } from "ziran";
import { isObject } from "ziran/json/json";
import type { DocumentStorage } from "ziran/storage/documents";
import type { AccountScope } from "ziran/storage/accounts";
import type { LinkReceipt } from "waozi/habits/links";
import type { RemoteWrite } from "ziran/sync/inbox";
import { practiceAccount, validRow } from "./account";
import {
  achievementAlertsKey,
  isPracticeAwardKey,
  practiceAwardsCollection
} from "./award-records";

/** Internal storage namespace only. Imported row identifiers stay untouched. */
export function localPracticeScope(user: string): AccountScope {
  return { owner: "breeze-device-user:" + user, node: "local:breeze" };
}

export function createLegacyService(
  storage: () => DocumentStorage,
  onSyncedImport?: (scope: AccountScope) => void
) {
  let id = "",
    content = "";
  let receipt: LinkReceipt | undefined;
  let retryable = false;
  let settle: (() => LinkReceipt | "held" | undefined) | undefined;
  let syncScope: AccountScope | undefined;
  function notifyCommitted(result: LinkReceipt): void {
    if (result.poll === undefined && syncScope !== undefined) {
      const completed = syncScope;
      syncScope = undefined;
      if (result.status === "ok" && onSyncedImport !== undefined) {
        onSyncedImport(completed);
      }
    }
  }
  return (request: string): string | undefined => {
    const parsed = parseJson(request);
    const envelope = parsed.ok ? parsed.value : undefined;
    if (
      !isObject(envelope) ||
      (envelope.endpoint !== "practice.v1.import" &&
        envelope.endpoint !== "practice.v1.import-result")
    ) {
      return undefined;
    }
    if (typeof envelope.request !== "string") {
      return '{"status":"invalid"}';
    }
    const decode =
      typeof envelope.request === "string" && envelope.request.length <= 1048576
        ? parseJson(envelope.request)
        : undefined;
    const value = decode !== undefined && decode.ok ? decode.value : undefined;
    if (
      !isObject(value) ||
      typeof value.id !== "string" ||
      value.id.length === 0 ||
      value.id.length > 128
    ) {
      return '{"status":"invalid"}';
    }
    if (receipt !== undefined && receipt.poll !== undefined) {
      const result = receipt.poll();
      if (result !== undefined) {
        receipt = result;
        if (settle !== undefined) {
          settle();
        }
        notifyCommitted(result);
      }
    }
    if (value.id !== id) {
      if (
        envelope.endpoint !== "practice.v1.import" ||
        (receipt !== undefined && receipt.poll !== undefined)
      ) {
        return '{"status":"unavailable"}';
      }
      if (
        typeof value.user !== "string" ||
        value.user.length === 0 ||
        value.user.length > 128 ||
        typeof value.owner !== "string" ||
        typeof value.node !== "string" ||
        typeof value.syncEnabled !== "boolean" ||
        typeof value.partial !== "boolean" ||
        !Array.isArray(value.rows) ||
        value.rows.length > 16 ||
        (value.owner === "") !== (value.node === "")
      ) {
        return '{"status":"invalid"}';
      }
      const store = storage();
      if (!store.ready() || store.failed()) {
        return JSON.stringify({ status: store.failed() ? "failed" : "unavailable" });
      }
      const local = value.owner === "";
      const scope = local
        ? localPracticeScope(value.user)
        : { owner: value.owner, node: value.node };
      const account = practiceAccount(store, scope, local || !value.syncEnabled);
      // importRows validates every wire field and the full session document.
      // The installed catalog owns its IDs. Newer releases may add awards in
      // a known Practice group that this provider cannot present yet.
      const rows: RemoteWrite[] = [];
      for (let i = 0; i < value.rows.length; i++) {
        const row: unknown = value.rows[i];
        if (
          isObject(row) &&
          row.collection === practiceAwardsCollection &&
          typeof row.id === "string" &&
          row.id !== achievementAlertsKey &&
          !isPracticeAwardKey(row.id)
        ) {
          continue;
        }
        if (!validRow(row)) {
          return '{"status":"invalid"}';
        }
        rows.push(row);
      }
      const imported = account.importRows(rows);
      receipt = imported;
      retryable = imported.retryable === true;
      settle = account.settle;
      syncScope = !local && value.syncEnabled ? scope : undefined;
      id = value.id;
      content = envelope.request;
      notifyCommitted(imported);
    } else if (
      envelope.endpoint === "practice.v1.import" &&
      content !== envelope.request
    ) {
      return '{"status":"invalid"}';
    }
    return receipt === undefined
      ? '{"status":"unavailable"}'
      : JSON.stringify({
          status:
            receipt.poll !== undefined
              ? "pending"
              : receipt.status === "conflict" && retryable
                ? "retry"
                : receipt.status
        });
  };
}
