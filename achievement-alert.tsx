import { signal } from "ziran";
import { Snackbar } from "ziran/mui/snackbar";
import { Switch } from "ziran/mui/switch";
import { practiceAwardMessage } from "./achievements";
import { practiceAwardsIdle } from "./state";
import { t } from "./locale";
import { closeToastLabel } from "./toast";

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

export function AchievementAlert(props: {
  locale: () => number;
  enabled: () => boolean | undefined;
  scope: () => string;
  take: () => string[] | undefined;
}) {
  const message = signal("");
  let scope = "";
  let lastPoll = -1;
  function close(): void {
    message.value = "";
  }
  return (
    <div
      onFrame={(time) => {
        if (message.value === "" && !practiceAwardsIdle()) {
          return { nextFrame: time + 150 };
        }
        if (
          message.value === "" &&
          lastPoll >= 0 &&
          time >= lastPoll &&
          time - lastPoll < 1000
        ) {
          return { nextFrame: lastPoll + 1000 };
        }
        lastPoll = time;
        const selected = props.scope();
        const clear = selected !== scope || props.enabled() !== true;
        scope = selected;
        let changed = false;
        if (clear && message.value !== "") {
          close();
          changed = true;
        }
        if (scope !== "" && message.value === "") {
          const ids = props.take();
          if (ids !== undefined && props.enabled() === true) {
            message.value = practiceAwardMessage(ids, props.locale());
            changed = message.value !== "" || changed;
          }
        }
        return changed || { nextFrame: time + 1000 };
      }}
    >
      <Snackbar
        id="practice-achievement-alert"
        open={() => message.value !== ""}
        message={() => message.value}
        onClose={close}
        autoHideDuration={10000}
        closeLabel={closeToastLabel}
      />
    </div>
  );
}
