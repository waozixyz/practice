import { signal } from "ziran";
import { t } from "./locale";
import { numberSetting, setNumberSetting } from "./settings";
import { stepper } from "./runners/controls";
import {
  chooseMusic,
  selectedMusic,
  stopMusic,
  musicNotice,
  musicPreferenceChanged
} from "./music";
import {
  musicTracks,
  musicLibraryStatus,
  musicLibraryProgress,
  downloadMusic,
  cancelMusicDownload,
  removeMusic
} from "./music-library";

const opened = signal(false);

export function MusicSettings(props: { practice: () => string; locale: () => number }) {
  musicPreferenceChanged.value;
  const locale = props.locale;
  const status = () => musicLibraryStatus.value;
  const busy = () =>
    status() === "downloading" || status() === "saving" || status() === "removing";
  return (
    <section className="practice-downloads">
      <button
        id="practice-music-settings"
        className="mui-text"
        aria-expanded={opened.value}
        onClick={() => {
          opened.value = !opened.value;
        }}
      >
        {t(locale(), "practice_music")}
      </button>
      <div when={opened.value}>
        <p
          className="practice-muted"
          when={musicNotice.value === "practice_music_missing"}
        >
          {t(locale(), "practice_music_missing")}
        </p>
        <p>{t(locale(), "practice_music_attribution")}</p>
        <p>
          https://freemusicarchive.org/ · https://creativecommons.org/licenses/by/4.0/
        </p>
        <div className="practice-actions">
          <button
            id="practice-music-none"
            className="mui-tonal"
            aria-pressed={selectedMusic(props.practice()) < 0}
            onClick={() => chooseMusic(props.practice(), -1)}
          >
            {t(locale(), "practice_music_none")}
          </button>
          {musicTracks.map((track, index) => (
            <button
              id={"practice-music-track-" + String(index)}
              className="mui-tonal"
              key={track.file}
              aria-pressed={selectedMusic(props.practice()) === index}
              onClick={() => chooseMusic(props.practice(), index)}
            >
              {track.title}
            </button>
          ))}
        </div>
        <p role="status">
          {t(locale(), "practice_pack_" + status()) +
            (status() === "downloading"
              ? " " + String(musicLibraryProgress.value) + "%"
              : "")}
        </p>
        <div className="practice-actions">
          <button
            id="practice-music-download"
            className="mui-tonal"
            when={status() === "missing" || status() === "failed"}
            disabled={busy()}
            onClick={downloadMusic}
          >
            {t(locale(), "practice_pack_download") + " · 18.7 MB"}
          </button>
          <button
            id="practice-music-cancel"
            className="mui-text"
            when={status() === "downloading"}
            onClick={cancelMusicDownload}
          >
            {t(locale(), "cancel_button")}
          </button>
          <button
            id="practice-music-remove"
            className="mui-text"
            when={status() === "installed" || status() === "failed"}
            disabled={busy()}
            onClick={() => {
              stopMusic();
              removeMusic();
            }}
          >
            {t(locale(), "practice_pack_remove")}
          </button>
        </div>
        {stepper(
          "practice-music-volume",
          t(locale(), "practice_music_volume"),
          numberSetting("music_volume", 50, 0, 100),
          0,
          100,
          5,
          (value) => setNumberSetting("music_volume", value, 0, 100),
          () => {
            musicPreferenceChanged.value++;
          }
        )}
        {stepper(
          "practice-sound-volume",
          t(locale(), "practice_sound_volume"),
          numberSetting("sound_volume", 100, 0, 100),
          0,
          100,
          5,
          (value) => setNumberSetting("sound_volume", value, 0, 100),
          () => {
            musicPreferenceChanged.value++;
          }
        )}
      </div>
    </section>
  );
}
