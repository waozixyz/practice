import { signal } from "ziran";
import { Snackbar } from "ziran/mui/snackbar";
import { Switch } from "ziran/mui/switch";
import { practiceAwardMessage } from "./achievements";
import { practiceAwardsIdle } from "./state";
import { t } from "./locale";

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
      <p id="practice-achievement-alerts-help" className="mui-body2">
        {t(props.locale(), "achievement_alerts_help")}
      </p>
    </div>
  );
}

export function AchievementAlert(props: {
  locale: () => number;
  enabled: () => boolean | undefined;
  scope: () => string;
  take: () => string[] | undefined;
  inline?: boolean;
}) {
  const message = signal("");
  let scope = "";
  let lastPoll = -1;
  let shownAt = 0;
  function close(): void {
    message.value = "";
  }
  return (
    <div
      onFrame={(time) => {
        if (message.value === "" && !practiceAwardsIdle()) {
          return false;
        }
        if (
          message.value === "" &&
          lastPoll >= 0 &&
          time >= lastPoll &&
          time - lastPoll < 150
        ) {
          return false;
        }
        lastPoll = time;
        const selected = props.scope();
        const clear =
          selected !== scope ||
          props.enabled() !== true ||
          (props.inline && (time - shownAt >= 10000 || !practiceAwardsIdle()));
        scope = selected;
        let changed = false;
        if (clear && message.value !== "") {
          close();
          changed = true;
        }
        if (scope !== "" && message.value === "") {
          const ids = props.take();
          if (ids !== undefined && props.enabled() === true) {
            shownAt = time;
            message.value = practiceAwardMessage(ids, props.locale());
            changed = message.value !== "" || changed;
          }
        }
        return changed;
      }}
    >
      {props.inline ? (
        <div
          id="practice-achievement-alert"
          className="mui-snackbar"
          role="status"
          aria-live="polite"
          when={message.value !== ""}
        >
          <p className="mui-snackbar-message">{message.value}</p>
        </div>
      ) : (
        <Snackbar
          id="practice-achievement-alert"
          open={() => message.value !== ""}
          message={() => message.value}
          onClose={close}
          autoHideDuration={10000}
        />
      )}
    </div>
  );
}
