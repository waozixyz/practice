import { focus, randomId, signal, viewport } from "ziran";import { toast } from "./toast";

import { Dialog, DialogBody } from "ziran/ui/dialog";
import { ValueChart } from "ziran/charts/values";
import type { ChartPoint } from "ziran/charts/geometry";
import { filled } from "ziran/text/format";
import { clockText, dateText, localMinute } from "ziran/time/time";
import { durationText } from "ziran/time/duration";
import { canEditSession, roundSeconds, sessionChange } from "ziran/app/links";
import type { LinkDay, Links } from "ziran/app/links";
import { snapshot, editSession, writeStatus } from "./state";
import { t } from "./locale";

export const statisticsOpen = signal(false);
const selected = signal("");
const editing = signal<
  { session: string; base: string; index: number; remove: boolean } | undefined
>(undefined);
const draft = signal("");

export function closeStatistics(): boolean {
  if (!statisticsOpen.value) return false;
  editing.value = undefined;
  selected.value = "";
  statisticsOpen.value = false;
  return true;
}

function stamp(row: LinkDay): string {
  return dateText(row.local_date) + " · " + clockText(localMinute(row.started_at) - 1);
}

function measure(row: LinkDay): number {
  if (row.activity === 2) return row.details.repetitions || row.rounds[0] || 1;
  if (row.activity !== 0 && row.details.duration_seconds > 0)
    return row.details.duration_seconds;
  let value = 0;
  for (let i = 0; i < row.rounds.length; i++) {
    value = row.activity === 0 ? Math.max(value, row.rounds[i]) : value + row.rounds[i];
  }
  return value;
}

function formatValue(locale: number, activity: number, value: number): string {
  if (activity === 2) return filled(t(locale, "practice_home_repetitions"), value);
  return activity === 0
    ? filled(t(locale, "results_metric_seconds"), value)
    : durationText(value);
}

function submit(links: Links, row: LinkDay) {
  const edit = editing.value;
  if (
    !edit ||
    edit.session !== row.id ||
    edit.base !== links.revision ||
    snapshot.value.data !== links ||
    writeStatus.value === "unavailable"
  )
    return;
  const change = sessionChange(
    links,
    row,
    edit.index,
    edit.remove ? "delete-round" : "save-round",
    draft.value,
    "write-" + randomId()
  );
  if (!change) return;
  const result = editSession(change);
  if (result === "ok" || result === "unavailable") editing.value = undefined;
}

function RoundEditor(props: { links: Links; row: LinkDay; locale: number }) {
  const { links, row, locale } = props;
  const edit = editing.value;
  if (!edit) return null;
  const seconds = roundSeconds(draft.value);
  const cancel = () => {
    editing.value = undefined;
  };
  return (
    <div className="practice-stats-editor">
      <div className="practice-stats-editor">
        <strong>
          {filled(
            t(locale, "round_result_label"),
            edit.index + 1,
            row.rounds[edit.index]
          )}
        </strong>
        {edit.remove ? (
          <p>
            {t(
              locale,
              row.rounds.length === 1 ? "stats_remove_last" : "stats_remove_round"
            )}
          </p>
        ) : (
          <div className="practice-stats-line">
            <label htmlFor="practice-hold">{t(locale, "stats_hold_seconds")}</label>
            <input
              id="practice-hold"
              type="text"
              inputMode="numeric"
              maxLength={3}
              aria-label={t(locale, "stats_hold_seconds")}
              aria-invalid={seconds !== seconds}
              value={draft.value}
              onInput={(text) => {
                draft.value = text;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  submit(links, row);
                  return true;
                }
                if (e.key === "Escape") {
                  cancel();
                  return true;
                }
                return false;
              }}
            />
          </div>
        )}
      </div>
      <div className="practice-stats-line">
        <button className="mui-text" onClick={cancel}>
          {t(locale, "cancel_button")}
        </button>
        <button
            id="practice-confirm-round"
            className="mui-filled"
            disabled={
              writeStatus.value === "unavailable" ||
              (!edit.remove && seconds !== seconds)
            }
            onClick={() => submit(links, row)}
          >
            {t(locale, edit.remove ? "delete_button" : "save_button")}
        </button>
      </div>
    </div>
  );
}

function History(props: {
  links: Links;
  activity: number;
  routine: number;
  locale: number;
}) {
  const { links, activity, routine, locale } = props;
  // The provider orders sessions newest first. Keep the selected record by id
  // across synchronization and show the chart in chronological order.
  const rows: LinkDay[] = [];
  let index = 0;
  for (let i = 0; i < links.days.length; i++) {
    const row = links.days[i];
    if (row.activity !== activity) continue;
    const item = row.details.item;
    if (
      activity === 6 &&
      routine !== (item === "workout_custom" ? 2 : item === "workout_short" ? 1 : 0)
    )
      continue;
    if (row.id === selected.value) index = rows.length;
    rows.push(row);
  }
  const metric = t(
    locale,
    activity === 0
      ? "stats_best_hold"
      : activity === 2
        ? "sun_salutation_repetitions_label"
        : "stats_duration"
  );
  const format = (n: number) => formatValue(locale, activity, n);
  if (!rows.length) {
    // Label only the scale. Until the first session there are no dates,
    // marks, selected values or edit targets to announce.
    const limit = activity === 2 ? 10 : activity === 0 ? 60 : 300;
    return (
      <div className="practice-stats-editor">
        <strong>{metric}</strong>
        <div className="value-chart" id="practice-session-trend">
          <div
            className="value-chart-row"
            id="practice-session-trend-plot"
            role="img"
            aria-label={metric + " · " + t(locale, "stats_empty")}
          >
            <div className="value-chart-scale practice-empty-axis">
              <p>{format(limit)}</p>
              <p>{format(limit / 2)}</p>
              <p>{format(0)}</p>
            </div>
            <div className="practice-empty-grid" aria-hidden="true">
              <div />
              <div />
              <div />
            </div>
          </div>
        </div>
        <p>{t(locale, "stats_empty")}</p>
      </div>
    );
  }
  const start = Math.max(0, Math.min(index - 3, rows.length - 7));
  const end = Math.min(rows.length, start + 7) - 1;
  const points: ChartPoint[] = [];
  let peak = 1;
  for (let i = end; i >= start; i--) {
    const value = measure(rows[i]);
    peak = Math.max(peak, value);
    points.push({
      slot: end - i,
      value,
      good: 1,
      label: stamp(rows[i]) + " · " + format(value)
    });
  }
  const choose = (at: number) => {
    if (at >= 0 && at < rows.length) selected.value = rows[at].id;
  };
  const row = rows[index];
  const begin = (i: number, remove: boolean) => {
    selected.value = row.id;
    draft.value = String(row.rounds[i]);
    editing.value = { session: row.id, base: links.revision, index: i, remove };
    if (!remove) focus("practice-hold");
  };
  // An edit made against older records is dropped; the conflict toast says so.
  if (editing.value?.session === row.id && editing.value.base === links.revision)
    return <RoundEditor links={links} row={row} locale={locale} />;
  return (
    <div className="practice-stats-editor">
      <div className="practice-stats-line">
        <strong>{metric}</strong>
        <strong>{format(measure(row))}</strong>
      </div>
      <ValueChart
        id="practice-session-trend"
        label={() => metric}
        width={() => Math.min(540, viewport().width - 24) - 60}
        height={116}
        color={() => "currentColor"}
        points={() => points}
        bands={() => []}
        minimum={() => 0}
        maximum={() => peak}
        topLabel={() => format(peak)}
        bottomLabel={() => format(0)}
        firstLabel={() => (rows.length > 1 ? dateText(rows[end].local_date) : "")}
        lastLabel={() => (rows.length > 1 ? dateText(rows[start].local_date) : "")}
        mode="line"
        slots={points.length}
        selected={() => end - index}
        onSelect={(i) => {
          if (i >= 0 && i < points.length) choose(end - i);
        }}
      />
      <div className="practice-stats-line">
        <button
          id="practice-older"
          className="mui-text"
          aria-label={t(locale, "stats_older")}
          disabled={index + 1 >= rows.length}
          onClick={() => choose(index + 1)}
        >
          ‹
        </button>
        <div className="practice-stats-date">
          <p>{stamp(row)}</p>
          <small>
            {rows.length - index} / {rows.length}
          </small>
        </div>
        <button
          id="practice-newer"
          className="mui-text"
          aria-label={t(locale, "stats_newer")}
          disabled={index === 0}
          onClick={() => choose(index - 1)}
        >
          ›
        </button>
      </div>
      {activity === 0 && canEditSession(links, row, true)
        ? row.rounds.map((seconds, i) => (
            <div className="practice-stats-line practice-stats-round" key={i}>
              <p>{filled(t(locale, "round_result_label"), i + 1, seconds)}</p>
              <button
                className="mui-text practice-stats-edit"
                id={"practice-edit-" + i}
                aria-label={
                  t(locale, "practice_edit_button") +
                  " · " +
                  filled(t(locale, "session_round_label"), i + 1)
                }
                disabled={writeStatus.value === "unavailable"}
                onClick={() => begin(i, false)}
              >
                <svg width={20} height={20} viewBox="0 0 24 24" aria-hidden={true}>
                  <path
                    d="M4 16.5V20h3.5L20 7.5 16.5 4 4 16.5ZM14 6.5l3.5 3.5"
                    stroke="currentColor"
                    fill="none"
                    stroke-width={1.8}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </button>
              <button
                className="mui-text practice-stats-delete"
                id={"practice-remove-" + i}
                aria-label={
                  t(locale, "delete_button") +
                  " · " +
                  filled(t(locale, "session_round_label"), i + 1)
                }
                disabled={writeStatus.value === "unavailable"}
                onClick={() => begin(i, true)}
              >
                <svg width={20} height={20} viewBox="0 0 24 24" aria-hidden={true}>
                  <path
                    d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"
                    stroke="currentColor"
                    fill="none"
                    stroke-width={1.7}
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>
          ))
        : undefined}
    </div>
  );
}

export function Statistics(props: {
  locale: () => number;
  title: string;
  activity: number;
  routine: number;
  status: string;
}) {
  const read = snapshot.value;
  const locale = props.locale();
  return (
    <Dialog
      id="practice-statistics-dialog"
      open={() => statisticsOpen.value}
      label={() => t(locale, "stats_title")}
      closeLabel={() => t(locale, "done_button")}
      width={() => Math.min(540, viewport().width - 24)}
      scrollable={true}
      onCancel={closeStatistics}
    >
      <h2>{t(locale, "stats_title")}</h2>
      <DialogBody>
        <div className="practice-stats-editor">
          <h3>{props.title}</h3>
          {read.status === "ok" && read.data ? (
            <History
              links={read.data}
              activity={props.activity}
              routine={props.routine}
              locale={locale}
            />
          ) : undefined}
          {toast("practice-statistics-unavailable", () =>
            read.status === "ok" && read.data
              ? ""
              : t(locale, "practice_links_unavailable")
          )}
          {toast("practice-statistics-status", () => props.status)}
          {toast("practice-stats-conflict", () =>
            editing.value !== undefined &&
            snapshot.value.data !== undefined &&
            editing.value.base !== snapshot.value.data.revision
              ? t(locale, "practice_write_conflict")
              : ""
          )}
        </div>
      </DialogBody>
    </Dialog>
  );
}
