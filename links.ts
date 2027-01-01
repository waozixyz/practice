import type {
  LinkEdit,
  LinkOpen,
  LinkProvider,
  LinkRead,
  LinkReceipt,
  LinkTarget,
  LinkView
} from "ziran/app/links";
import type { Status } from "ziran/rpc/reply";
import { practiceSource } from "./account";

function presentation(target: LinkTarget): LinkTarget {
  const view: LinkView =
    target.activity === 0
      ? "rounds"
      : target.activity === 2
        ? "repetitions"
        : "duration";
  return {
    source: target.source,
    id: target.id,
    activity: target.activity,
    mask: target.mask,
    name: target.name,
    name_key: target.name_key,
    icon: target.icon,
    view,
    editable: true
  };
}

/** The runner key behind one exact Practice exercise id; "" when the id is
    not one of Practice's own exercises. */
export function linkedRunner(id: string): string {
  if (id === "exercise_wim_hof") {
    return "whm";
  }
  if (id === "exercise_meditation") {
    return "meditation";
  }
  if (id === "exercise_patterns") {
    return "patterns";
  }
  if (id === "exercise_sun_salutation") {
    return "sunsalutation";
  }
  if (id === "exercise_tai_chi") {
    return "taichi";
  }
  if (id === "exercise_astral_projection") {
    return "astral_projection";
  }
  if (id === "exercise_workout") {
    return "workout";
  }
  return "";
}

/** The real OPEN handler of the installed link service. It accepts only the
    exact Practice exercise ids of this provider, answers only while the
    owning owner/node account stays selected and routes the Practice UI to
    the linked exercise. The ok status is the real receipt; the installed
    service transport then brings the routed app to front. */
export function openLinkedPractice(
  link: LinkOpen,
  active: () => boolean,
  route: (id: string) => boolean
): Status {
  if (
    link.source !== practiceSource ||
    (link.app !== undefined && link.app !== "practice") ||
    linkedRunner(link.id) === ""
  ) {
    return "invalid";
  }
  // The installed link service already matched the requested owner and node
  // against the selected account; a lost selection never routes.
  if (!active()) {
    return "unavailable";
  }
  return route(link.id) ? "ok" : "unavailable";
}

/** The Practice provider answers link reads and round edits for one
    account-scoped replica. The owning app exposes it through its installed
    link service; the raw replica stays app-private. */
export function practiceLinkProvider(
  read: () => LinkRead,
  edit: (change: LinkEdit) => LinkReceipt,
  open: (link: LinkOpen) => Status
): LinkProvider {
  return {
    id: "practice",
    source: practiceSource,
    read: () => {
      const result = read();
      const data = result.data;
      if (result.status !== "ok" || data === undefined) {
        return result;
      }
      const targets: LinkTarget[] = [];
      for (let i = 0; i < data.targets.length; i++) {
        targets.push(presentation(data.targets[i]));
      }
      return {
        status: "ok",
        data: { revision: data.revision, targets, days: data.days, completedWorkout: data.completedWorkout }
      };
    },
    edit,
    open
  };
}
