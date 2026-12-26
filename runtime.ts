import type { AwardLedger } from "waozi/entity/profile";
import { documents } from "ziran/storage/documents";
import { now } from "ziran/time/time";
import { accountSync } from "waozi/entity/inbe-sync";
import type { AccountSync } from "waozi/entity/inbe-sync";
import { accountSigner } from "ziran/mesh/keys";
import { nodeOrigin } from "ziran/mesh/origin";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import { start, poll, cancel } from "ziran/http/text";
import {
  accountOwner,
  accountSession,
  accountStatus,
  refreshAccount
} from "waozi/entity/profile";
import { createLinkService } from "ziran/app/links";
import type { LinkProvider, LinkReceipt } from "ziran/app/links";
import { practiceGrants } from "waozi/grants/grants";
import { startUnlock } from "waozi/grants/node";
import { acceptsPractice, practiceAccount, type BackupReceipt } from "./account";
import type { RowPlan } from "./backup";
import type { RemoteWrite } from "ziran/sync/inbox";
import { practiceLinkProvider, openLinkedPractice } from "./links";
import { createPracticeClient, isSessionRunning } from "./installed";
import type { PracticeScope } from "./installed";
import { createPracticeService } from "./host-service";
import type { PracticeProvider } from "./host-service";
import type { PracticeHost } from "./host";
import { practiceContract } from "./host";
import { createLegacyService, localPracticeScope } from "./legacy-service";
import { routeLinked } from "./state";

/** The stored rows of one account for a backup. An account switch ends them. */
export interface PracticeRows {
  current: () => boolean;
  read: () => RemoteWrite[] | undefined;
  plan: (rows: RemoteWrite[]) => RowPlan | undefined;
  add: (rows: RemoteWrite[], restore: boolean) => BackupReceipt;
}

interface Binding {
  provider: PracticeProvider;
  rows: PracticeRows;
  links: LinkProvider;
  settle: () => boolean;
  frame: () => void;
  stop: () => void;
  sync: () => void;
}

export interface PracticeDataRuntime {
  host: PracticeHost;
  request: (envelope: string) => string;
  frame: (linksOnly?: boolean) => boolean;
  links: LinkProvider;
  rows: () => PracticeRows | undefined;
}

/** A provider in the owning process, using Practice's ordinary durable store. */
export function createPracticeDataRuntime(
  selected: () => PracticeScope | undefined,
  frameAccounts: () => boolean = () => false,
  ledger?: AwardLedger
): PracticeDataRuntime {
  const storage = documents("practice");
  let binding: Binding | undefined;

  function bind(scope: PracticeScope): Binding | undefined {
    const local =
      scope.owner === "" &&
      scope.node === "" &&
      scope.localUser !== undefined &&
      scope.localUser.length > 0;
    if (
      !scope.current() ||
      !storage.ready() ||
      storage.failed() ||
      accountStatus.value !== "ok"
    ) {
      return undefined;
    }
    const identity = accountSession();
    const saved = identity === undefined ? undefined : identity.store.read();
    if (
      local
        ? accountOwner.value !== ""
        : identity === undefined ||
          saved === undefined ||
          !saved.ok ||
          saved.keys === undefined ||
          saved.keys.accountId !== scope.owner ||
          accountOwner.value !== scope.owner
    ) {
      return undefined;
    }
    if (!local) {
      if (identity === undefined) {
        return undefined;
      }
      const profile = identity.store.profile(scope.owner).read();
      if (
        profile === undefined ||
        !profile.ok ||
        profile.value.nodes[profile.value.preferred] !== scope.node
      ) {
        return undefined;
      }
    }
    function current(): boolean {
      const value = selected();
      return (
        scope.current() &&
        value !== undefined &&
        value.current() &&
        value.owner === scope.owner &&
        value.node === scope.node &&
        value.localUser === scope.localUser &&
        value.syncPaused === scope.syncPaused &&
        accountStatus.value === "ok" &&
        (local
          ? accountOwner.value === ""
          : accountOwner.value === scope.owner &&
            identity !== undefined &&
            identity.current())
      );
    }
    const practice = practiceAccount(
      storage,
      local ? localPracticeScope(scope.localUser ?? "") : scope,
      local,
      ledger
    );
    let sync: AccountSync | undefined;
    function wake(): void {
      sync?.request();
    }
    function track(receipt: LinkReceipt): LinkReceipt {
      if (receipt.status === "ok") {
        wake();
      }
      const pending = receipt.poll;
      return pending === undefined
        ? receipt
        : {
            status: receipt.status,
            revision: receipt.revision,
            poll: () => {
              const result = pending();
              if (result !== undefined && result.status === "ok") {
                wake();
              }
              return result;
            }
          };
    }
    const links = practiceLinkProvider(
      practice.read,
      (change) => track(practice.edit(change)),
      (link) => openLinkedPractice(link, current, routeLinked)
    );
    const provider: PracticeProvider = {
      scope,
      current,
      read: links.read,
      achievements: practice.achievements,
      alertPreference: practice.alertsEnabled,
      setAlertPreference: (enabled) => track(practice.setAlerts(enabled)),
      edit: (change) => track(practice.edit(change)),
      create: (id, activity, startedAt, rounds, details, onAwards) =>
        track(practice.create(id, activity, startedAt, rounds, details, 0, onAwards)),
      mood: (id, value) => track(practice.mood(id, value)),
      discard: (id) => track(practice.discard(id)),
      unlock: (action, purchase) => {
        if (
          local ||
          !current() ||
          identity === undefined ||
          saved === undefined ||
          !saved.ok ||
          saved.keys === undefined
        ) {
          return undefined;
        }
        const bound = sync?.session();
        if (
          bound === undefined ||
          bound.accountId !== scope.owner ||
          bound.origin !== nodeOrigin(scope.node)
        ) {
          return undefined;
        }
        const operation = startUnlock(
          {
            origin: bound.origin,
            identity: {
              accountId: scope.owner,
              publicKey: saved.keys.publicKey,
              clientId: bound.clientId,
              restore: false
            },
            session: bound,
            sign: accountSigner(saved.keys, { generate, publicKey, sign, verify }),
            now
          },
          action,
          purchase?.product ?? "inbe.practice.taichi",
          practiceGrants,
          { start, poll, cancel },
          purchase?.confirmation
        );
        return operation === undefined
          ? undefined
          : {
              poll: () => (current() ? operation.poll() : operation.cancel()),
              cancel: operation.cancel
            };
      }
    };
    if (!local && !scope.syncPaused && saved !== undefined && saved.ok && saved.keys !== undefined) {
      const connected = accountSync(
        scope.node,
        saved.keys,
        documents("entity"),
        practice.store,
        current,
        () => {},
        { accepts: acceptsPractice }
      );
      sync = connected;
      connected.request();
    }
    let nextAwards = 0;
    return {
      provider,
      rows: {
        current,
        read: practice.backupRows,
        plan: practice.planBackup,
        add: (rows, restore) => {
          const result = practice.addBackup(rows, restore);
          return { receipt: track(result.receipt), plan: result.plan };
        }
      },
      links,
      sync: wake,
      settle: () => {
        const settled = practice.settle();
        if (settled !== undefined && settled !== "held" && settled.status === "ok") {
          wake();
        }
        return settled !== "held";
      },
      frame: () => {
        const at = now();
        if (at >= nextAwards && !isSessionRunning()) {
          nextAwards = at + 2;
          const awards = practice.reconcileAwards();
          if (awards !== undefined) {
            track(awards);
          }
        }
        sync?.frame();
      },
      stop: () => {
        ledger?.restore({});
        sync?.stop();
      }
    };
  }

  function select(): boolean {
    if (binding !== undefined && binding.provider.current()) {
      return false;
    }
    const previous = binding;
    previous?.stop();
    binding = undefined;
    const scope = selected();
    if (scope !== undefined) {
      binding = bind(scope);
    }
    return previous !== undefined || binding !== undefined;
  }
  function provider(): PracticeProvider | undefined {
    select();
    return binding?.provider;
  }
  const service = createPracticeService(() => provider());
  const linksService = createLinkService("practice", () => {
    const active = provider();
    const bound = binding;
    return active === undefined || bound === undefined
      ? undefined
      : { scope: active.scope, provider: bound.links };
  });
  const imports = createLegacyService(
    () => storage,
    (scope) => {
      const bound = binding;
      if (
        bound !== undefined &&
        bound.provider.current() &&
        bound.provider.scope.owner === scope.owner &&
        bound.provider.scope.node === scope.node
      ) {
        bound.sync();
      }
    }
  );
  function request(envelope: string): string {
    select();
    return imports(envelope) ?? service(envelope) ?? linksService(envelope);
  }
  const host = createPracticeClient(selected, (contract, version, envelope) => {
    if (
      version !== 1 ||
      (contract !== practiceContract.name && contract !== "xyz.waozi.habits.links")
    ) {
      return undefined;
    }
    const reply = request(envelope);
    return { poll: () => ({ state: "done", reply }) };
  }, () => binding === undefined ? undefined : storage.changes?.());
  const clientFrame = host.frame;
  function frame(linksOnly = false): boolean {
    const accountsChanged = frameAccounts();
    if (accountsChanged) {
      refreshAccount();
    }
    const changed = select();
    // Session writes and award reconciliation share one durable writer. Drain
    // the client first, after any prior write settles. An unsent request stays
    // in the client queue while the writer is busy, without replaying receipts.
    const ready = binding === undefined ? selected() === undefined : binding.settle();
    const updated = ready && clientFrame(now() * 1000, linksOnly);
    binding?.frame();
    return updated || accountsChanged || changed;
  }
  host.frame = (_time, linksOnly) => frame(linksOnly);
  const links = practiceLinkProvider(
    () => provider()?.read() ?? { status: "unavailable" },
    (change) => provider()?.edit(change) ?? { status: "unavailable", revision: "" },
    (link) => {
      select();
      const bound = binding;
      if (bound === undefined) {
        return "unavailable";
      }
      const open = bound.links.open;
      return open === undefined ? "unavailable" : open(link);
    }
  );
  function rows(): PracticeRows | undefined {
    select();
    return binding?.rows;
  }
  return { host, request, frame, links, rows };
}
