import { signal, viewport } from "ziran";
import { languageDirections } from "ziran/i18n/languages";
import { Switch } from "ziran/mui/switch";
import "ziran/ui/popover";
import type { BadgeHost } from "./host";
import { AchievementIcon } from "./achievement-icon";
import { practiceAward, practiceAwardMessage, practiceAwardTitle } from "./achievements";
import { practiceAwardsIdle } from "./state";
import { t } from "./locale";
import "./achievement-alert.css";

export function AchievementAlertPreference(props: {
  locale: () => number;
  enabled: () => boolean | undefined;
  busy: () => boolean;
  change: (enabled: boolean) => void;
}) {
  return (
    <div
      className="practice-achievement-preference"
      when={props.enabled() !== undefined}
    >
      <div className="mui-form-label">
        <Switch
          id="practice-achievement-alerts"
          label={() => t(props.locale(), "achievement_alerts_label")}
          checked={() => props.enabled() === true}
          disabled={props.busy}
          onChange={props.change}
        />
        <label htmlFor="practice-achievement-alerts">
          {t(props.locale(), "achievement_alerts_label")}
        </label>
      </div>
    </div>
  );
}

const visible = 3000;
const fade = 260;
// A badge that misses its end by this much was not on screen.
const absent = 1000;
const boxWidth = 164;

// The newest badge last, so that it lies on top of at most two others.
function stack(ids: string[]): string[] {
  return ids.slice(Math.max(0, ids.length - 3));
}

// Many translations name a badge "Meditation · 5 results". The picture tells
// the count apart, and the badge's own page has the whole name.
function shortName(id: string, locale: number): string {
  return practiceAwardTitle(id, locale).split(" · ")[0];
}

export function AchievementAlert(props: {
  locale: () => number;
  enabled: () => boolean | undefined;
  scope: () => string;
  take: () => string[] | undefined;
  open: BadgeHost["open"];
  art?: BadgeHost["art"];
}) {
  const badges = signal<string[]>([]);
  const leaving = signal(false);
  let scope = "";
  let lastPoll = -1;
  let since = -1;
  const newest = () => badges.value[badges.value.length - 1] ?? "";
  const start = () => languageDirections[props.locale()] === "rtl";
  function close(): void {
    badges.value = [];
    leaving.value = false;
    since = -1;
  }
  function picture(id: string) {
    const art = props.art?.(id);
    return (
      <div key={id} className="practice-award-badge">
        {art === undefined ? (
          <AchievementIcon source={practiceAward(id)?.icon_source ?? ""} />
        ) : (
          <img src={art} alt="" width={44} height={44} />
        )}
      </div>
    );
  }
  function shownFrame(time: number) {
    if (since < 0 || time > since + visible + fade + absent) {
      since = time;
      leaving.value = false;
    }
    if (time >= since + visible + fade) {
      close();
      return true;
    }
    if (time >= since + visible && !leaving.value) {
      leaving.value = true;
      return true;
    }
    return { nextFrame: since + visible + (leaving.value ? fade : 0) };
  }
  return (
    <div
      onFrame={(time) => {
        if (badges.value.length > 0) {
          // A practice that starts, another account and the setting end it.
          if (
            practiceAwardsIdle() &&
            props.enabled() === true &&
            props.scope() === scope
          ) {
            return shownFrame(time);
          }
          close();
          return true;
        }
        if (!practiceAwardsIdle()) {
          return { nextFrame: time + 150 };
        }
        if (lastPoll >= 0 && time >= lastPoll && time - lastPoll < 1000) {
          return { nextFrame: lastPoll + 1000 };
        }
        lastPoll = time;
        scope = props.scope();
        const ids = scope === "" ? undefined : props.take();
        if (ids !== undefined && props.enabled() === true) {
          badges.value = ids.filter((id) => practiceAward(id) !== undefined);
        }
        return badges.value.length > 0 || { nextFrame: time + 1000 };
      }}
    >
      <div
        id="practice-achievement-alert"
        className={
          start() ? "ziran-popover practice-award is-start" : "ziran-popover practice-award"
        }
        role="status"
        aria-live="polite"
        popover="manual"
        popoverPersistent={true}
        popoverPlacement="bottom-end"
        popoverOpen={badges.value.length > 0}
        popoverX={start() ? 0 : viewport().width - boxWidth}
        popoverY={0}
        width={boxWidth}
        onDismiss={close}
      >
        <button
          id="practice-achievement-open"
          type="button"
          className={
            leaving.value ? "practice-award-open is-leaving" : "practice-award-open"
          }
          aria-label={practiceAwardMessage(badges.value, props.locale())}
          onClick={() => {
            const id = newest();
            close();
            if (id !== "") props.open(id);
          }}
        >
          <div className="practice-award-stack">{stack(badges.value).map(picture)}</div>
          <div id="practice-achievement-name" className="practice-award-name">
            {shortName(newest(), props.locale())}
          </div>
        </button>
      </div>
    </div>
  );
}
