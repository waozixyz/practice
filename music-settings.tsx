import { signal } from "ziran";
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
    <section className="practice-customize practice-live-music">
      <button
        id="practice-music-settings"
        className="mui-text"
        aria-expanded={opened.value}
        onClick={() => {
          if (!closeMusicSettings()) {
            opened.value = true;
          }
        }}
      >
        {t(props.locale(), "practice_music")}
      </button>
      {opened.value ? (
        <Sound practice={props.practice()} locale={props.locale} live />
      ) : undefined}
    </section>
  );
}
