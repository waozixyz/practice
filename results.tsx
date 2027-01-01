import { signal, viewport, type Element } from "ziran";
import { filled } from "ziran/text/format";
import { displayWidth } from "ziran/text/utf8";
import { durationText } from "ziran/time/duration";
import { t } from "./locale";
import { presetItemName } from "./runners/patterns";
import { toast } from "./toast";
import { PictureFinished } from "./picture-in-picture";
import type { HabitReceipt } from "./host";
import type { ResultSummary } from "./state";
import {
  discardSession,
  resultHabit,
  goHome,
  result,
  saveMood,
  savingSlowly,
  summaryWithMood,
  writeStatus
} from "./state";
import "./practice.css";
import "./results.css";

interface ResultsProps {
  locale: () => number;
  activityName: (activity: number) => string;
}

// The original Inner Breeze faces, in order of the stored mood values 1–5.
const moods = [
  {
    color: "#d66864",
    muted: "#b19290",
    mouth: "M7.4 8.2L12 10.3M24.6 8.2L20 10.3M11.4 24.9Q16 19 20.6 24.9"
  },
  { color: "#e2985c", muted: "#bf9a7c", mouth: "M11.8 23.6Q16 19.4 20.2 23.6" },
  { color: "#e6c862", muted: "#cbbd89", mouth: "M11.5 22.3H20.5" },
  {
    color: "#80c478",
    muted: "#8aad86",
    mouth: "M10.6 19.4C12.7 24.1 19.3 24.1 21.4 19.4"
  },
  {
    color: "#58b8b6",
    muted: "#79a9a8",
    mouth: "M8.5 17.8H23.5C23.5 27.8 8.5 27.8 8.5 17.8Z"
  }
];

// Only geometry and fixed colors live here. Never keep a session or an
// event handler in the icon cache. Each face has three possible appearances.
const faces: Element[] = [];
function moodFace(index: number, picked: number): Element {
  const slot = index * 3 + (picked === 0 ? 0 : picked === index + 1 ? 1 : 2);
  const cached = faces[slot];
  if (cached !== undefined) return cached;
  const face = drawMoodFace(index, picked);
  faces[slot] = face;
  return face;
}

function drawMoodFace(index: number, picked: number) {
  const face = moods[index];
  const selected = picked === index + 1;
  const faded = picked > 0 && !selected;
  const size = selected ? 38 : 32;
  const grin = index === 4;
  const ink = "#342c36";
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden={true}>
      <circle cx={16} cy={16} r={15} fill={faded ? face.muted : face.color} />
      <circle
        cx={16}
        cy={16}
        r={14.3}
        fill="none"
        stroke={ink}
        stroke-opacity={0.18}
        stroke-width={1.4}
      />
      <circle cx={10.6} cy={13} r={1.65} fill={ink} />
      <circle cx={21.4} cy={13} r={1.65} fill={ink} />
      <path
        d={face.mouth}
        stroke={grin ? "none" : ink}
        stroke-width={2}
        stroke-linecap="round"
        fill={grin ? ink : "none"}
      />
      {grin ? (
        <path d="M12.3 24.4Q16 20.1 19.7 24.4Q16 26.3 12.3 24.4Z" fill="#ec6c80" />
      ) : undefined}
    </svg>
  );
}

function fitLabel(text: string, width: number, min: number, max: number): string {
  const cells = Math.max(1, displayWidth(text, false));
  return (
    "font-size:" +
    Math.max(min, Math.min(max, Math.floor((width * 1.72) / cells))) +
    "px"
  );
}

// Bound the cache to one locale and viewport. No control or callback is
// reused across sessions. The final duration is known at the exit animation.
let labels: { locale: number; width: number; names: string[]; styles: string[] } | undefined;
function moodLabels(locale: number, width: number) {
  if (labels !== undefined && labels.locale === locale && labels.width === width) return labels;
  const names = moods.map((_, i) => t(locale, "results_mood_" + String(i + 1)));
  const styles = names.map((name) => fitLabel(name, (width - 56) / 5, 8, 12));
  labels = { locale, width, names, styles };
  return labels;
}

let prepared: { locale: number; width: number; title: string; style: string;
  seconds?: number; line?: string } | undefined;

export function prepareWorkoutResults(language: () => number, title: string, seconds?: number): void {
  const locale = language();
  const width = Math.min(600, viewport().width - 32);
  if (!prepared || prepared.locale !== locale || prepared.width !== width || prepared.title !== title) {
    prepared = { locale, width, title, style: fitLabel(title, width, 20, 34) };
    moodLabels(locale, width);
    for (let i = 0; i < moods.length; i++) moodFace(i, 0);
  }
  prepared.seconds = seconds;
  prepared.line = seconds === undefined ? undefined : durationLine(language, seconds);
}

export function clearWorkoutResults(): void {
  prepared = undefined;
}

function MoodPicker(props: {
  locale: number;
  summary: ResultSummary;
  pending: boolean;
  opening: boolean;
  width: number;
}) {
  const summary = props.summary;
  const layout = moodLabels(props.locale, props.width);
  return (
    <section className={() => props.opening && writeStatus.value !== "ok"
      ? "result-card result-mood result-hidden" : "result-card result-mood"}>
      <h2>{t(props.locale, "results_mood_title")}</h2>
      <div className="result-faces">
        {moods.map((face, index) => {
          const mood = index + 1;
          const selected = summary.mood === mood;
          const label = layout.names[index];
          return (
            <div
              className={selected ? "result-choice result-picked" : "result-choice"}
              key={face.color}
            >
              <button
                id={"practice-mood-" + String(mood)}
                aria-label={label}
                aria-pressed={selected}
                disabled={props.pending}
                onClick={() => {
                  if (result.value !== summary ||
                      (summary.sessionId !== "" && writeStatus.value === "unavailable")) return;
                  if (summary.sessionId !== "") {
                    saveMood(summary.sessionId, mood);
                  } else {
                    result.value = summaryWithMood(summary, mood);
                  }
                }}
              >
                <span
                  className={
                    summary.mood > 0 && !selected
                      ? "result-face result-muted-face"
                      : "result-face"
                  }
                >
                  {moodFace(index, summary.mood)}
                </span>
              </button>
              <span
                className="result-name"
                style={layout.styles[index]}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function best(rounds: number[]): number {
  let value = 0;
  for (const seconds of rounds) {
    value = Math.max(value, seconds);
  }
  return value;
}

function average(rounds: number[]): number {
  let total = 0;
  for (const seconds of rounds) {
    total += seconds;
  }
  return rounds.length > 0 ? Math.floor(total / rounds.length) : 0;
}

function textLine(template: string, value: string): string {
  const at = template.indexOf("%s");
  return at < 0
    ? template + " " + value
    : template.slice(0, at) + value + template.slice(at + 2);
}

export function durationLine(locale: () => number, seconds: number): string {
  return textLine(t(locale(), "results_duration"), durationText(seconds));
}

function summaryLines(locale: () => number, summary: ResultSummary): string[] {
  if (summary.activity === 2) {
    return [
      filled(t(locale(), "results_rounds"), summary.rounds[0] ?? 0),
      durationLine(locale, summary.details.duration_seconds)
    ];
  }
  const lines = [durationLine(locale, summary.details.duration_seconds)];
  if (summary.activity === 3) {
    // Name the preset that ran, with its ratio, before falling back to the
    // stored numbers alone from older sessions.
    const name = presetItemName(locale, summary.details.item);
    let pattern = summary.title;
    if (name !== "" && name !== pattern) {
      pattern = pattern === "" ? name : name + " · " + pattern;
    }
    if (pattern !== "") {
      lines.push(textLine(t(locale(), "results_pattern"), pattern));
    }
    if (summary.details.cycles > 0) {
      lines.push(filled(t(locale(), "results_cycles"), summary.details.cycles));
    }
  }
  return lines;
}

function secondsLabel(locale: number, value: number): string {
  return filled(t(locale, "results_metric_seconds"), value);
}

function roundLabel(locale: number, index: number, value: number): string {
  return filled(t(locale, "round_result_label"), index + 1, value);
}

interface RoundProps {
  locale: number;
  rounds: number[];
  width: number;
}

function RoundPlot(props: RoundProps) {
  const rounds = props.rounds;
  const width = props.width - 2;
  const ceiling = Math.max(20, Math.ceil(best(rounds) / 20) * 20);
  const points = rounds.map((seconds, i) => ({
    x: 33 + Math.round(((width - 66) * i) / (rounds.length - 1)),
    y: 143 - Math.round((112 * seconds) / ceiling)
  }));
  const end = width - 33;
  const guide = "M33 31H" + end + "M33 87H" + end + "M33 143H" + end;
  let line = "";
  let stems = "";
  for (let i = 0; i < points.length; i++) {
    const position = points[i].x + " " + points[i].y;
    line += (i === 0 ? "M" : "L") + position;
    stems += "M" + position + "V143";
  }
  // Label evenly spaced rounds, always including both ends without a crowded last pair.
  const intervals = Math.min(
    rounds.length - 1,
    Math.max(1, Math.min(5, Math.floor((width - 66) / 48)))
  );
  const labels: number[] = [];
  for (let i = 0; i <= intervals; i++) {
    labels.push(Math.round((i * (rounds.length - 1)) / intervals));
  }
  // Keep times clear of both slopes at a trough, even on a twelve-round phone plot.
  function labelTop(i: number): number {
    const y = points[i].y;
    const aboveLeft = i === 0 || points[i - 1].y < y;
    const aboveRight = i + 1 === points.length || points[i + 1].y < y;
    return rounds.length > 6 && aboveLeft && aboveRight && y <= 117 ? y + 7 : y - 28;
  }
  return (
    <div className="result-plot" aria-hidden={true}>
      <svg width={width} height={176} viewBox={"0 0 " + width + " 176"}>
        <path
          d={guide}
          fill="none"
          stroke="currentColor"
          stroke-width={1}
          stroke-opacity={0.22}
        />
        <path
          d={stems}
          fill="none"
          stroke="currentColor"
          stroke-width={1}
          stroke-opacity={0.25}
        />
        <path
          d={line}
          fill="none"
          stroke="currentColor"
          stroke-width={3}
          stroke-linejoin="round"
        />
        {points.map((point, index) => (
          <circle
            key={String(index)}
            cx={point.x}
            cy={point.y}
            r={5}
            fill="currentColor"
          />
        ))}
      </svg>
      {labels.map((i) => (
        <div
          key={"value-" + String(i)}
          className="result-annotation"
          style={"left:" + (points[i].x - 30) + "px;top:" + labelTop(i) + "px"}
        >
          {secondsLabel(props.locale, rounds[i])}
        </div>
      ))}
      {labels.map((i) => (
        <div
          key={"axis-" + String(i)}
          className="result-annotation result-axis"
          style={"left:" + (points[i].x - 30) + "px"}
        >
          {String(i + 1)}
        </div>
      ))}
    </div>
  );
}

function RoundSummary(props: RoundProps) {
  const rounds = props.rounds;
  const locale = props.locale;
  const peak = best(rounds);
  const metrics = [
    { label: t(locale, "results_metric_rounds"), value: String(rounds.length) },
    { label: t(locale, "results_metric_best"), value: secondsLabel(locale, peak) }
  ];
  if (rounds.length > 1) {
    metrics.push({
      label: t(locale, "results_metric_average"),
      value: secondsLabel(locale, average(rounds))
    });
  }
  return (
    <div className="result-rounds">
      <div className="result-stats">
        {metrics.map((metric, index) => (
          <section key={metric.label} className="result-card result-stat">
            <div className={index === 1 ? "result-line result-best" : "result-line"} />
            <span
              style={fitLabel(
                metric.label,
                (props.width + 8) / metrics.length - 20,
                11,
                17
              )}
            >
              {metric.label}
            </span>
            <strong>{metric.value}</strong>
          </section>
        ))}
      </div>
      <section className="result-card result-chart">
        <h2>{t(locale, "round_times_title")}</h2>
        {rounds.length > 1 ? (
          <RoundPlot rounds={rounds} locale={locale} width={props.width} />
        ) : (
          <div className="result-single">
            <strong>{secondsLabel(locale, peak)}</strong>
            <span>
              {rounds.length === 1
                ? roundLabel(locale, 0, peak)
                : filled(t(locale, "results_rounds"), 0)}
            </span>
          </div>
        )}
      </section>
    </div>
  );
}

function RoundList(props: RoundProps) {
  return (
    <section className="result-card result-list">
      <h2>{t(props.locale, "round_times_title")}</h2>
      <div className="result-items">
        {props.rounds.map((value, i) => {
          const label = roundLabel(props.locale, i, value);
          return (
            <span
              key={String(i)}
              style={fitLabel(label, (props.width - 38) / 2 - 14, 10, 14)}
            >
              {label}
            </span>
          );
        })}
      </div>
    </section>
  );
}

// All workout routines share an activity ID. A resumed run can even finish
// from a different card, so use the name captured when the workout started.
export function resultTitle(summary: ResultSummary, activityName: (activity: number) => string): string {
  return summary.activity === 6 && summary.title !== ""
    ? summary.title
    : activityName(summary.activity);
}

export function PictureResults(props: ResultsProps) {
  const summary = result.value;
  if (summary === undefined) {
    return null;
  }
  const locale = props.locale;
  let primary = durationLine(locale, summary.details.duration_seconds);
  let secondary: string | undefined;
  if (summary.activity === 0) {
    primary = filled(t(locale(), "results_rounds"), summary.rounds.length);
    if (summary.rounds.length > 0) {
      secondary = filled(t(locale(), "results_best"), best(summary.rounds));
    }
  } else if (summary.activity === 2) {
    secondary = primary;
    primary = filled(t(locale(), "results_rounds"), summary.rounds[0] ?? 0);
  } else if (summary.activity === 3 && summary.details.cycles > 0) {
    secondary = filled(t(locale(), "results_cycles"), summary.details.cycles);
  }
  return (
    <PictureFinished
      locale={locale}
      title={resultTitle(summary, props.activityName)}
      primary={primary}
      secondary={secondary}
    />
  );
}

const habitChoice = signal<{ id: string; receipt?: HabitReceipt }>({ id: "" });

function HabitOffer(props: {
  locale: number;
  summary: ResultSummary;
  name: string;
  width: number;
}) {
  const id = props.summary.sessionId;
  const choice = habitChoice.value;
  const locale = props.locale;
  if (choice.id === id && !choice.receipt) {
    return null;
  }
  const status = choice.id === id ? choice.receipt?.() : undefined;
  if (status === "added") {
    return toast("practice-habit-added", () => t(locale, "results_habit_added"));
  }
  // Mount the card once. Eligibility must be read from the confirmed history,
  // never inferred from the pre-save snapshot or from a previous workout.
  const waiting = writeStatus.value === "unavailable";
  let add = waiting ? undefined : resultHabit(props.summary, props.name);
  // Keep the flex row even while hidden. Otherwise its buttons can switch
  // between inline text and flex items during a retained binding update.
  function offerClass(): string {
    if (waiting && writeStatus.value === "ok" && result.value === props.summary) {
      add = resultHabit(props.summary, props.name);
    }
    return add || status ? "result-card result-habit" : "result-card result-habit result-hidden";
  }
  if (!waiting && !add && !status) {
    return null;
  }
  const title = textLine(t(locale, "results_habit_offer"), props.name);
  return (
    <section className={offerClass}>
      <h2 style={fitLabel(title, props.width - 32, 14, 18)}>{title}</h2>
      <p>{t(locale, "results_habit_offer_hint")}</p>
      {toast("practice-habit-failed", () =>
        status === "failed" ? t(locale, "results_write_failed") : ""
      )}
      <div>
        <button
          id="practice-habit-skip"
          disabled={status === "pending"}
          onClick={() => {
            if (result.value === props.summary && writeStatus.value === "ok") habitChoice.value = { id };
          }}
        >
          {t(locale, "results_habit_not_now")}
        </button>
        <button
          id="practice-habit-add"
          className="mui-filled"
          disabled={(!waiting && !add) || status === "pending"}
          onClick={() => {
            if (add && writeStatus.value === "ok" && result.value === props.summary) {
              habitChoice.value = { id, receipt: add() };
            }
          }}
        >
          {t(locale, "results_habit_add")}
        </button>
      </div>
    </section>
  );
}

export function Results(props: ResultsProps) {
  const locale = props.locale();
  const summary = result.value;
  if (summary === undefined) {
    return null;
  }
  const width = Math.min(600, viewport().width - 32);
  const title = resultTitle(summary, props.activityName);
  const layout = summary.activity === 6 && prepared !== undefined && prepared.locale === locale &&
    prepared.title === title && prepared.width === width && prepared.seconds === summary.details.duration_seconds
    ? prepared : undefined;
  const saved = summary.sessionId !== "";
  const pending = saved && writeStatus.value === "unavailable";
  const slow = pending && savingSlowly.value;
  const opening = pending && !slow && summary.mood === 0;
  let awaiting = opening;
  function controlsFrame(time: number) {
    // Once the receipt arrives, let the page choose its own sleep interval.
    // Returning false forever would keep requesting display-rate callbacks.
    if (!awaiting) return { nextFrame: time + 1000 };
    if (writeStatus.value !== "ok" || result.value !== summary) return false;
    awaiting = false;
    return { bindings: true as const, nextFrame: time + 1000 };
  }
  const failed =
    summary.savable && (!saved || (!pending && writeStatus.value !== "ok"));
  const status = failed
    ? "results_write_failed"
    : slow
      ? "practice_write_pending"
      : "results_unsaved_status";
  // Keep the child elements and their handlers for this mount. Calling a
  // component producer again on receipt can remove the ineligible habit
  // card and change the size of the subtree being refreshed.
  const offer = saved && (!pending || opening) && !failed
    ? HabitOffer({ locale, summary, name: title, width }) : undefined;
  const picker = opening || !pending || summary.mood > 0
    ? MoodPicker({ summary, locale, pending: pending && !opening, opening, width }) : undefined;
  return (
    <div className="practice-results">
      <div className="result-top-glow" />
      <div className="result-scroll">
        <div className="result-body">
          <div className="result-header">
            <p>{t(locale, "results_title")}</p>
            <h1 style={layout?.style ?? fitLabel(title, width, 20, 34)}>{title}</h1>
          </div>
          {summary.activity === 0 ? (
            <RoundSummary rounds={summary.rounds} locale={locale} width={width} />
          ) : (
            <section className="result-card result-summary">
              {(layout?.line !== undefined ? [layout.line] : summaryLines(props.locale, summary)).map((line, index) => (
                <p key={String(index)}>{line}</p>
              ))}
            </section>
          )}
          <div className="result-controls" onFrame={opening ? controlsFrame : undefined}>
            {offer}
            {picker}
          </div>
          {toast("practice-result-status", () =>
            saved && !failed && !slow ? "" : t(locale, status)
          )}
          {summary.activity === 0 && summary.rounds.length > 1 ? (
            <RoundList rounds={summary.rounds} locale={locale} width={width} />
          ) : undefined}
        </div>
      </div>
      <div className="result-actions">
        <button
          id="practice-results-discard"
          when={saved}
          disabled={slow}
          onClick={() => {
            if (result.value === summary && writeStatus.value !== "unavailable") {
              discardSession(summary.sessionId);
            }
          }}
        >
          {t(locale, "discard_button")}
        </button>
        <button id="practice-results-done" className="mui-filled" onClick={goHome}>
          {t(locale, "done_button")}
        </button>
      </div>
    </div>
  );
}
