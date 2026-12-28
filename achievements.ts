import { parseJson } from "ziran";
import type { Status } from "ziran/rpc/reply";
import type { Session } from "./sessions";
import { t } from "./locale";
import catalogText from "./content/achievements.txt";

interface Definition {
  id: string;
  group: string;
  metric: string;
  rule: "count" | "days" | "minutes";
  target: number;
  variant: string;
  pack: string;
  title_key: string;
  description_key: string;
  icon_source: string;
}

export interface AchievementProgress {
  id: string;
  group: string;
  pack: string;
  icon_source: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  awarded: boolean;
  earned_at: number;
  earned_day: number;
}

export interface AchievementRead {
  status: Status;
  data?: { revision: string; achievements: AchievementProgress[] };
}

interface Fact {
  metric: string;
  day: number;
  amount: number;
  variant: string;
}

interface Totals {
  count: number;
  days: Record<string, boolean>;
  dayCount: number;
  seconds: number;
  variants: Record<string, number>;
}

const catalog = parseJson(catalogText);
const definitions = catalog.ok
  ? (catalog.value as { achievements: Definition[] }).achievements
  : undefined;

export function practiceAward(id: string): Definition | undefined {
  if (definitions !== undefined) {
    for (let i = 0; i < definitions.length; i++) {
      if (definitions[i].id === id) {
        return definitions[i];
      }
    }
  }
  return undefined;
}

export function practiceAwardId(id: string): boolean {
  return practiceAward(id) !== undefined;
}

export function practiceAwardTitle(id: string, locale: number): string {
  const award = practiceAward(id);
  return award === undefined ? "" : t(locale, award.title_key);
}

/** What a screen reader says about new awards, with every full name. */
export function practiceAwardMessage(ids: string[], locale: number): string {
  const names = ids.map((id) => practiceAwardTitle(id, locale)).filter((name) => name !== "");
  return names.length === 0
    ? ""
    : t(locale, "achievement_unlocked") + " — " + names.join(", ");
}

function fact(session: Session): Fact | undefined {
  const activity = session.activity;
  const details = session.details;
  const nativeSave =
    session.source === undefined &&
    session.id.startsWith("practice-") &&
    details.version === 1;
  let rounds = 0;
  for (let i = 0; i < session.rounds.length; i++) {
    rounds += session.rounds[i];
  }
  const duration = details.duration_seconds > 0 ? details.duration_seconds : rounds;
  const day = session.local_date;

  if (activity === 0 && rounds > 0) {
    return { metric: "practice.whm", day, amount: 1, variant: "" };
  }
  if (activity === 1 && duration >= 60) {
    return { metric: "practice.meditation", day, amount: duration, variant: "" };
  }
  if (activity === 3 && duration >= 60 && (nativeSave || session.source === "app")) {
    const variant =
      nativeSave && (details.item === "box" || details.item === "coherent")
        ? details.item
        : "";
    return { metric: "practice.patterns", day, amount: 1, variant };
  }

  // Old app saves used one positive round for completed movement. New saves
  // also identify a complete sequence or a particular course item in details.
  const legacyMovement = session.source === "app" && rounds > 0;
  if (activity === 2 && (legacyMovement || (nativeSave && details.repetitions > 0))) {
    return { metric: "practice.sunsalutation", day, amount: 1, variant: "" };
  }
  if (
    activity === 4 &&
    (legacyMovement ||
      (nativeSave && details.item !== "" && details.duration_seconds > 0))
  ) {
    return { metric: "practice.taichi", day, amount: 1, variant: "" };
  }
  return undefined;
}

function emptyTotals(): Totals {
  return { count: 0, days: {}, dayCount: 0, seconds: 0, variants: {} };
}

function add(total: Totals, value: Fact): void {
  total.count++;
  const day = "$" + String(value.day);
  if (total.days[day] === undefined) {
    total.days[day] = true;
    total.dayCount++;
  }
  total.seconds += value.amount;
  if (value.variant !== "") {
    total.variants[value.variant] = (total.variants[value.variant] ?? 0) + 1;
  }
}

function achievementTotals(sessions: Session[]) {
  const general = emptyTotals();
  const byPractice: Record<string, Totals> = {};
  for (let i = 0; i < sessions.length; i++) {
    const value = fact(sessions[i]);
    if (value === undefined) {
      continue;
    }
    const total = byPractice[value.metric] ?? emptyTotals();
    byPractice[value.metric] = total;
    add(total, value);
    add(general, value);
  }

  return { general, byPractice };
}

function measure(definition: Definition, total: Totals): number {
  if (definition.variant !== "") {
    return total.variants[definition.variant] ?? 0;
  }
  if (definition.rule === "days") {
    return total.dayCount;
  }
  return definition.rule === "minutes" ? Math.floor(total.seconds / 60) : total.count;
}

function measures(sessions: Session[]) {
  const { general, byPractice } = achievementTotals(sessions);
  const zero = emptyTotals();
  return (definition: Definition): number =>
    measure(
      definition,
      definition.metric === "practice"
        ? general
        : (byPractice[definition.metric] ?? zero)
    );
}

export function qualifiedPracticeAwards(sessions: Session[]): string[] | undefined {
  if (definitions === undefined) {
    return undefined;
  }
  const progress = measures(sessions);
  const ids: string[] = [];
  for (let i = 0; i < definitions.length; i++) {
    const definition = definitions[i];
    if (progress(definition) >= definition.target) {
      ids.push(definition.id);
    }
  }
  return ids;
}

/** Evaluate current progress from durable, live sessions in one account. */
export function practiceAchievementProgress(
  sessions: Session[],
  locale: number,
  award: (id: string) => { earned: number; day: number } | undefined
): AchievementProgress[] | undefined {
  if (definitions === undefined) {
    return undefined;
  }
  const progress = measures(sessions);
  const result: AchievementProgress[] = [];
  for (let i = 0; i < definitions.length; i++) {
    const definition = definitions[i];
    const earned = award(definition.id);
    result.push({
      id: definition.id,
      group: definition.group,
      pack: definition.pack,
      icon_source: definition.icon_source,
      title: t(locale, definition.title_key),
      description: t(locale, definition.description_key),
      progress: Math.min(progress(definition), definition.target),
      target: definition.target,
      awarded: earned !== undefined,
      earned_at: earned === undefined ? 0 : earned.earned,
      earned_day: earned === undefined ? 0 : earned.day
    });
  }
  return result;
}
