// The published embedded Practice panel: a presentation-only thin client
// over the installed Practice app's xyz.waozi.habits.links v1 session. The
// host keeps only the target labels and the session list; the installed app
// owns every session, the account replica and the signed sync. Nothing here
// persists, so a host sandbox never creates a practice replica.

import { signal } from "ziran";
import { invokeInstalledContract, listInstalledApps } from "ziran/app/installed";
import type { InstalledApi, InstalledInvocation } from "ziran/app/installed";
import type { AccountScope } from "ziran/storage/accounts";
import { filled } from "ziran/text/format";
import { durationText } from "ziran/time/duration";
import { clockText, dateText, localMinute } from "ziran/time/time";
import {
  decodeLinkRead,
  installedLinksContract,
  installedLinksEndpoints
} from "waozi-apps/habits/links";
import type { LinkDay, LinkTarget } from "waozi-apps/habits/links";
import { t } from "./locale";

const practice = "practice";
const refreshInterval = 2000;

export interface PracticeTabSession {
  frame: (time: number) => boolean;
  busy: () => boolean;
  // The practice targets of the installed app, undefined while the selected
  // account has no readable link data.
  targets: () => LinkTarget[] | undefined;
  // The saved sessions, newest first, with the same undefined rule.
  days: () => LinkDay[] | undefined;
}

/** Keep only the target labels and the session list in the host; the
    installed app owns every session. The host supplies its current Entity
    owner and node, or undefined for a guest. */
export function createPracticeTab(
  selectedScope: () => AccountScope | undefined
): PracticeTabSession {
  const targets = signal<LinkTarget[] | undefined>(undefined),
    days = signal<LinkDay[] | undefined>(undefined);
  const busy = signal(false);
  let scope: AccountScope | undefined;
  let app: InstalledApi | undefined, reading: InstalledInvocation | undefined;
  let nextRead = 0;

  function matchesScope(selected: AccountScope | undefined): boolean {
    const current = scope;
    return (
      selected !== undefined &&
      current !== undefined &&
      selected.owner === current.owner &&
      selected.node === current.node
    );
  }

  function select(): AccountScope | undefined {
    const selected = selectedScope();
    if (matchesScope(selected)) {
      return scope;
    }
    app = undefined;
    reading = undefined;
    targets.value = undefined;
    days.value = undefined;
    busy.value = false;
    nextRead = 0;
    scope =
      selected === undefined || !selected.owner || !selected.node
        ? undefined
        : { owner: selected.owner, node: selected.node };
    return scope;
  }

  function call(
    provider: InstalledApi,
    account: AccountScope,
    endpoint: string,
    request: string
  ) {
    return invokeInstalledContract(
      provider,
      installedLinksContract.name,
      installedLinksContract.version,
      JSON.stringify({ endpoint, request, scope: account }),
      false
    );
  }

  function applyRead(text: string | undefined) {
    const data = decodeLinkRead(text);
    if (data.status !== "ok" || data.data === undefined) {
      targets.value = undefined;
      days.value = undefined;
      return;
    }
    targets.value = data.data.targets;
    days.value = data.data.days;
  }

  function provider(): InstalledApi | undefined {
    const installations = listInstalledApps(
      installedLinksContract.name,
      installedLinksContract.version
    );
    if (installations !== undefined) {
      for (let i = 0; i < installations.length; i++) {
        if (installations[i].id === practice) {
          return installations[i];
        }
      }
    }
    return undefined;
  }

  function frame(time: number): boolean {
    const hadTargets = targets.value,
      hadDays = days.value,
      wasBusy = busy.value;
    const account = select();
    if (account !== undefined) {
      if (reading === undefined && time >= nextRead) {
        nextRead = time + refreshInterval;
        app = provider();
        if (app === undefined) {
          applyRead(undefined);
        } else {
          busy.value = true;
          reading = call(app, account, installedLinksEndpoints.links, "{}");
        }
      }
      if (reading !== undefined) {
        const result = reading.poll();
        if (result.state !== "pending") {
          reading = undefined;
          busy.value = false;
          applyRead(result.reply);
        }
      }
    }
    return (
      hadTargets !== targets.value || hadDays !== days.value || wasBusy !== busy.value
    );
  }

  return {
    frame,
    busy: () => busy.value,
    targets: () => (matchesScope(selectedScope()) ? targets.value : undefined),
    days: () => (matchesScope(selectedScope()) ? days.value : undefined)
  };
}

function rowTarget(
  targets: LinkTarget[] | undefined,
  day: LinkDay
): LinkTarget | undefined {
  if (targets === undefined) {
    return undefined;
  }
  for (let i = 0; i < targets.length; i++) {
    if (targets[i].activity === day.activity) {
      return targets[i];
    }
  }
  return undefined;
}

function rowHeading(
  locale: number,
  targets: LinkTarget[] | undefined,
  day: LinkDay
): string {
  const target = rowTarget(targets, day),
    name = target === undefined ? "" : " " + t(locale, target.name_key);
  return (
    dateText(day.local_date) + " " + clockText(localMinute(day.started_at) - 1) + name
  );
}

function rowName(
  locale: number,
  targets: LinkTarget[] | undefined,
  day: LinkDay
): string {
  const target = rowTarget(targets, day);
  return target === undefined ? "" : t(locale, target.name_key);
}

function rowSummary(
  locale: number,
  targets: LinkTarget[] | undefined,
  day: LinkDay
): string {
  const target = rowTarget(targets, day);
  if (target === undefined) {
    return "";
  }
  const view = target.view === undefined ? "rounds" : target.view;
  if (view === "repetitions") {
    const repetitions =
      day.details.repetitions > 0
        ? day.details.repetitions
        : day.rounds.length > 0
          ? day.rounds[0]
          : 1;
    return filled(t(locale, "results_repetitions"), repetitions);
  }
  if (view === "duration") {
    let seconds = day.details.duration_seconds;
    if (seconds <= 0) {
      for (let i = 0; i < day.rounds.length; i++) {
        seconds += day.rounds[i];
      }
    }
    return durationText(seconds);
  }
  return filled(t(locale, "results_rounds"), day.rounds.length);
}

function details(day: LinkDay): string {
  return day.details.version === 1 && day.details.title !== "" ? day.details.title : "";
}

/** The embedded sessions panel: the practice targets and saved sessions of
    the installed app, rendered with the host's theme. */
export function App(props: { session: PracticeTabSession; locale: () => number }) {
  const session = props.session;
  const rows = () => session.days() ?? [];
  return (
    <section onFrame={session.frame}>
      <p when={session.days() === undefined} role="status">
        {t(props.locale(), "practice_links_unavailable")}
      </p>
      <div when={session.days() !== undefined} aria-busy={session.busy()}>
        <p role="status" when={rows().length === 0}>
          {t(props.locale(), "practice_links_empty")}
        </p>
        <ul>
          {rows().map((day) => (
            <li key={day.id}>
              <p>{rowHeading(props.locale(), session.targets(), day)}</p>
              <p when={rowName(props.locale(), session.targets(), day) !== ""}>
                {rowName(props.locale(), session.targets(), day)}
              </p>
              <p>{rowSummary(props.locale(), session.targets(), day)}</p>
              <p when={details(day) !== ""}>{details(day)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
