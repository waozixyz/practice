import { PictureFinished } from "./picture-in-picture";
import { filled } from "ziran/text/format";
import { durationText } from "ziran/time/duration";
import { writeStatus } from "./state";
import { discardSession, goHome, result, saveMood, summaryWithMood } from "./state";
import { t } from "./locale";
import "./practice.css";

// The results screen: the metrics of the finished run in the original
// results layout, the mood question, and Done or Discard.

const moodKeys = [
  "results_mood_1",
  "results_mood_2",
  "results_mood_3",
  "results_mood_4",
  "results_mood_5"
];

// Three moods, then two, so each word keeps its width on a phone.
const moodRows = [
  [0, 1, 2],
  [3, 4]
];

function average(rounds: number[]): number {
  let total = 0;
  for (let i = 0; i < rounds.length; i++) {
    total += rounds[i];
  }
  return rounds.length > 0 ? Math.floor(total / rounds.length) : 0;
}

function best(rounds: number[]): number {
  let value = 0;
  for (let i = 0; i < rounds.length; i++) {
    if (rounds[i] > value) {
      value = rounds[i];
    }
  }
  return value;
}

function roundRows(rounds: number[]) {
  return rounds.map((seconds, index) => (
    <p className="practice-round" key={String(index)}>
      {filled(t(0, "round_result_label"), index + 1, seconds)}
    </p>
  ));
}

// "Duration 5:00": the catalog places the time at its %s.
export function durationLine(locale: () => number, seconds: number): string {
  const template = t(locale(), "results_duration");
  const at = template.indexOf("%s");
  const time = durationText(seconds);
  return at < 0
    ? template + " " + time
    : template.slice(0, at) + time + template.slice(at + 2);
}

function metrics(
  locale: () => number,
  activity: number,
  title: string,
  rounds: number[],
  durationSeconds: number,
  cycles: number
) {
  if (activity === 0) {
    return (
      <div className="practice-metrics">
        <p>{filled(t(locale(), "results_rounds"), rounds.length)}</p>
        {roundRows(rounds)}
        <p when={rounds.length > 0} className="practice-meta">
          {t(locale(), "results_metric_average") +
            " " +
            filled(t(locale(), "results_metric_seconds"), average(rounds))}
        </p>
        <p when={rounds.length > 0} className="practice-meta">
          {t(locale(), "results_metric_best") +
            " " +
            filled(t(locale(), "results_metric_seconds"), best(rounds))}
        </p>
      </div>
    );
  }
  if (activity === 3) {
    return (
      <div className="practice-metrics">
        <p>{durationLine(locale, durationSeconds)}</p>
        <p>{filled(t(locale(), "results_cycles"), cycles)}</p>
        <p when={title !== ""}>{t(locale(), "results_pattern") + " " + title}</p>
      </div>
    );
  }
  if (activity === 2) {
    const repetitions = rounds.length > 0 ? rounds[0] : 0;
    return (
      <div className="practice-metrics">
        <p>{filled(t(locale(), "results_repetitions"), repetitions)}</p>
        <p className="practice-meta">{durationText(durationSeconds)}</p>
      </div>
    );
  }
  if (activity === 4) {
    return (
      <div className="practice-metrics">
        <p when={title !== ""}>{title}</p>
        <p>{durationLine(locale, durationSeconds)}</p>
      </div>
    );
  }
  return (
    <div className="practice-metrics">
      <p>{durationLine(locale, durationSeconds)}</p>
    </div>
  );
}

export function PictureResults(props: {
  locale: () => number;
  activityName: (activity: number) => string;
}) {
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
    primary = filled(t(locale(), "results_repetitions"), summary.rounds[0] ?? 0);
  } else if (summary.activity === 3 && summary.details.cycles > 0) {
    secondary = filled(t(locale(), "results_cycles"), summary.details.cycles);
  }
  return (
    <PictureFinished
      locale={locale}
      title={props.activityName(summary.activity)}
      primary={primary}
      secondary={secondary}
    />
  );
}

export function Results(props: { locale: () => number }) {
  const locale = props.locale;
  const summary = result.value;
  if (summary === undefined) {
    return null;
  }
  const saved = summary.sessionId !== "";
  const pending = saved && writeStatus.value === "unavailable";
  const failed =
    summary.savable && (!saved || (!pending && writeStatus.value !== "ok"));
  return (
    <div className="practice-results">
      <h1>{t(locale(), "results_title")}</h1>
      <section className="practice-group">
        {metrics(
          locale,
          summary.activity,
          summary.title,
          summary.rounds,
          summary.details.duration_seconds,
          summary.details.cycles
        )}
      </section>
      <section className="practice-group">
        <h2>{t(locale(), "results_mood_title")}</h2>
        {moodRows.map((row) => (
          <div className="practice-moods">
            {row.map((index) => (
              <button
                id={"practice-mood-" + String(index + 1)}
                key={moodKeys[index]}
                disabled={pending}
                className={summary.mood === index + 1 ? "mui-filled" : "mui-tonal"}
                onClick={() => {
                  if (saved) {
                    saveMood(summary.sessionId, index + 1);
                  } else {
                    result.value = summaryWithMood(summary, index + 1);
                  }
                }}
              >
                {t(locale(), moodKeys[index])}
              </button>
            ))}
          </div>
        ))}
      </section>
      <p className="practice-alert" role="alert" when={failed}>
        {t(locale(), "results_write_failed")}
      </p>
      <p className="practice-muted" role="status" when={!failed}>
        {t(
          locale(),
          pending
            ? "practice_write_pending"
            : saved
              ? "results_saved_status"
              : "results_unsaved_status"
        )}
      </p>
      <div className="practice-actions">
        <button id="practice-results-done" className="mui-filled" onClick={goHome}>
          {t(locale(), "done_button")}
        </button>
        <button
          id="practice-results-discard"
          className="mui-tonal"
          when={saved}
          disabled={pending}
          onClick={() => {
            discardSession(summary.sessionId);
            goHome();
          }}
        >
          {t(locale(), "discard_button")}
        </button>
      </div>
    </div>
  );
}
