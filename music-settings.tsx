import { signal, viewport } from "ziran";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import { t } from "./locale";
import { Sound, closeSound } from "./customize";

const opened = signal(false);

export function closeMusicSettings(): boolean {
  if (!opened.value) {
    return false;
  }
  closeSound();
  opened.value = false;
  return true;
}

export function MusicSettings(props: { practice: () => string; locale: () => number }) {
  return (
    <section className="practice-live-music">
      <button
        id="practice-music-settings"
        className="mui-text"
        aria-expanded={opened.value}
        aria-label={t(props.locale(), "practice_configure_button")}
        onClick={() => {
          if (!closeMusicSettings()) {
            opened.value = true;
          }
        }}
      >
        <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
          <path
            d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4v4h4V4zM13 10v4h4v-4zM7 16v4h4v-4z"
            stroke="currentColor"
            fill="none"
            stroke-width={1.8}
            stroke-linecap="round"
          />
        </svg>
      </button>
      {opened.value ? (
        <Dialog
          id="practice-live-sound"
          open={() => opened.value}
          label={() => t(props.locale(), "practice_configure_button")}
          closeLabel={() => t(props.locale(), "done_button")}
          scrollable={true}
          width={() => Math.min(420, viewport().width - 32)}
          onCancel={closeMusicSettings}
        >
          <h2>{t(props.locale(), "practice_configure_button")}</h2>
          <DialogBody>
            <div className="practice-customize">
              <Sound practice={props.practice()} locale={props.locale} live />
            </div>
          </DialogBody>
        </Dialog>
      ) : undefined}
    </section>
  );
}
