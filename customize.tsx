import { openSkins, usesBreathingCircle } from "./skin-shop";
import { equippedLook, skinRevision } from "./skins";
import { SoundPicker, closeSoundPicker, soundFrame } from "./sound-settings";
import { PlaybackPreference } from "./runners/controls";
import { CharacterCards } from "./runners/character-cards";
import { signal, viewport } from "ziran";
import { BreathCircle } from "./runners/breath-circle";
import { Dialog, DialogActions } from "ziran/ui/dialog";
import { Slider } from "ziran/mui/slider";
import { Switch } from "ziran/mui/switch";
import { filled } from "ziran/text/format";
import { configured, screen, goHome } from "./state";
import {
  flagSetting,
  numberSetting,
  setFlagSetting,
  setNumberSetting,
  practiceSettingsScope
} from "./settings";
import { t } from "./locale";
import { PackSettings } from "./downloads";
import {
  chooseMusic,
  selectedMusic,
  sessionMusic,
  stopMusic,
  musicNotice,
  deletePersonalMusic
} from "./music";
import {
  beginMusicImport,
  cancelMusicImport,
  firstPersonal,
  lastPersonal,
  importingMusic,
  importError,
  musicImportFrame,
  personalTracks
} from "./personal-music";
import { playBell, playBreathIn, playBreathOut, playHold } from "./runners/cues";
import {
  musicLibraryProgress,
  musicLibraryStatus,
  musicTracks,
  downloadMusic,
  cancelMusicDownload,
  removeMusic
} from "./music-library";
import {
  defaultSpeedLevel,
  defaultMaxRounds,
  defaultMaxBreaths,
  defaultPauseSeconds,
  defaultProgressiveStartSpeed,
  breathSessionInit,
  phaseBreathe,
  drawRadius,
  halfTicksForSpeed
} from "./runners/breath";
import { bellPresets, durationPresets } from "./runners/meditation";
import { toast } from "./toast";
import {
  patternPartMinimum,
  patternSeconds
} from "./runners/pattern-phases";
import {
  patternShowsTimer,
  presetName,
  setPatternShowsTimer
} from "./runners/patterns";
import { salutationSettings } from "./runners/salutation";
import {
  secondsMin,
  secondsMax,
  salutationDurationSeconds
} from "./runners/salutation_rules";
import { workoutText } from "./runners/workout_locale";
import { stepper } from "./runners/controls";

// Reuse the runner settings and timing rules. The preview has its own clock
// and never starts a workout, schedules cues or creates a session record.
const changed = signal(0);
const testing = signal(false);
const removing = signal(-1);
let previewRevision = -1;
let previewStart = false;
const startEditor = signal(false);
let radius = 0.5;
let previewCount = 1;
let previewSeconds = 1;
let previewProgress = 0;
let previewLinear = false;
let lastSkinRevision = -1;
const preview = breathSessionInit();
let previewTime = 0;
let previewScope: string | undefined;

function refresh() {
  changed.value++;
}

function put(key: string, value: number, min: number, max: number) {
  setNumberSetting(key, value, min, max);
  refresh();
}

function stopTest() {
  testing.value = false;
  stopMusic();
}

export function closeSound() {
  closeSoundPicker();
  cancelMusicImport();
  removing.value = -1;
}

export function closeCustomize() {
  if (startEditor.value) {
    startEditor.value = false;
    return;
  }
  stopTest();
  closeSound();
  goHome();
}

export function customizeFrame(time: number, reduced: boolean) {
  soundFrame(
    configured.value,
    screen.value === "runner" || screen.value === "customize"
  );
  if (screen.value === "runner" || screen.value === "customize") {
    if (importingMusic.value) {
      const added = musicImportFrame(configured.value);
      if (added >= firstPersonal) {
        chooseMusic(configured.value, added);
        refresh();
      }
    }
  } else if (importingMusic.value || removing.value >= 0) {
    closeSound();
  }
  if (screen.value !== "customize") {
    if (testing.value) {
      stopTest();
    }
    if (startEditor.value) {
      startEditor.value = false;
    }
    previewTime = 0;
    previewRevision = -1;
    return;
  }
  const scope = practiceSettingsScope();
  if (previewScope !== scope) {
    previewScope = scope;
    removing.value = -1;
    if (testing.value) {
      stopTest();
    }
    refresh();
  }
  if (testing.value) {
    if (
      selectedMusic(configured.value) >= firstPersonal ||
      musicLibraryStatus.value === "installed"
    ) {
      sessionMusic(configured.value, true, false);
      if (musicNotice.value === "practice_music_failed") {
        testing.value = false;
      }
    } else if (musicLibraryStatus.value === "failed") {
      stopTest();
    }
  }
  if (configured.value !== "whm" || time === previewTime) {
    return;
  }
  previewTime = time;
  if (previewRevision !== changed.value || previewStart !== startEditor.value || lastSkinRevision !== skinRevision.value) {
    lastSkinRevision = skinRevision.value;
    previewLinear = equippedLook().curve === 1;
    preview.maxBreaths = numberSetting("whm_breaths", defaultMaxBreaths, 15, 80);
    previewRevision = changed.value;
    previewStart = startEditor.value;
    const speed = numberSetting("whm_speed", defaultSpeedLevel, 1, 8);
    preview.speedLevel = startEditor.value
      ? Math.min(
          speed,
          numberSetting("whm_start_speed", defaultProgressiveStartSpeed, 1, 8)
        )
      : speed;
    preview.progressiveSpeed = 0;
    preview.breathAnimation = flagSetting("whm_in_out", false) ? 1 : 0;
    preview.phase = phaseBreathe;
    preview.rmin = 30;
    preview.rmax = 65;
  }
  const half = halfTicksForSpeed(preview.speedLevel);
  const frame = (time * 0.06) % (2 * half);
  preview.dir = frame >= half ? 1 : 0;
  preview.breathFrame = frame % half;
  previewCount = 1 + Math.floor(time * 0.06 / (2 * half)) % preview.maxBreaths;
  previewSeconds = Math.ceil((half - preview.breathFrame) / 60);
  previewProgress = (previewCount - 1 + frame / (2 * half)) / preview.maxBreaths;
  radius = reduced ? 0.5 : (drawRadius(preview, 0, previewLinear) - preview.rmin) / (preview.rmax - preview.rmin);
}

function toggle(key: string, label: string, initial: boolean) {
  return (
    <div className="practice-setting" key={key}>
      <span className="practice-setting-label">{label}</span>
      <Switch
        id={"custom-" + key}
        label={() => label}
        checked={() => flagSetting(key, initial)}
        onChange={(v) => {
          setFlagSetting(key, v);
          refresh();
        }}
      />
    </div>
  );
}

function range(
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  unit = ""
) {
  return (
    <div className="custom-range" key={key}>
      <div className="practice-pack-row">
        <span>{label}</span>
        <strong>{String(value) + unit}</strong>
      </div>
      <Slider
        id={"custom-" + key}
        label={() => label}
        value={() => value}
        min={min}
        max={max}
        step={1}
        disabled={() => max <= min}
        onChange={(v) => {
          const n = Number(v);
          if (key === "whm_speed" && numberSetting("whm_start_speed", 3, 1, 8) > n) {
            setNumberSetting("whm_start_speed", n, 1, 8);
          }
          if (
            key === "sun_start" &&
            numberSetting("sun_end", 6, secondsMin, secondsMax) > n
          ) {
            setNumberSetting("sun_end", n, secondsMin, secondsMax);
          }
          put(key, n, min, max);
        }}
      />
    </div>
  );
}

function options(
  key: string,
  label: string,
  labels: string[],
  values: number[],
  value: number,
  select: (v: number) => void,
  descriptions?: string[]
) {
  return (
    <div className={"custom-options custom-options-" + key} key={key}>
      <strong>{label}</strong>
      <div className="custom-choices">
        {labels.map((text, index) => (
          <button
            key={String(index)}
            id={"custom-" + key + "-" + String(index)}
            className={values[index] === value ? "mui-filled" : "mui-tonal"}
            aria-label={descriptions ? descriptions[index] : text}
            aria-pressed={values[index] === value}
            onClick={() => select(values[index])}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function resetBreathing() {
  setNumberSetting("whm_speed", defaultSpeedLevel, 1, 8);
  setNumberSetting("whm_start_speed", defaultProgressiveStartSpeed, 1, 8);
  setNumberSetting("whm_rounds", defaultMaxRounds, 1, 12);
  setNumberSetting("whm_breaths", defaultMaxBreaths, 1, 999);
  setNumberSetting("whm_pause", defaultPauseSeconds, 0, 60);
  setFlagSetting("whm_in_out", false);
  setFlagSetting("whm_double_tap", false);
  setFlagSetting("whm_progressive", true);
  setNumberSetting("whm_reminder", 0, 0, 60);
  refresh();
}

function Breathing(props: { locale: () => number; dark: () => boolean }) {
  changed.value;
  const l = props.locale();
  const speed = numberSetting("whm_speed", defaultSpeedLevel, 1, 8);
  return (
    <div className="custom-stack">
      <section className="custom-card">
        {startEditor.value
          ? undefined
          : options(
              "animation",
              t(l, "breath_animation_label"),
              [t(l, "breath_animation_linear"), t(l, "breath_animation_in_out")],
              [0, 1],
              flagSetting("whm_in_out", false) ? 1 : 0,
              (v) => {
                setFlagSetting("whm_in_out", v === 1);
                refresh();
              }
            )}
        <div className="custom-preview">
          <BreathCircle
            size={144}
            radius={() => radius}
            ticks={() => preview.maxBreaths}
            value={() => previewCount}
            seconds={() => previewSeconds}
            textSize={44}
            progress={() => previewProgress}
            dark={props.dark}
          />
        </div>
        {startEditor.value
          ? range(
              "whm_start_speed",
              t(l, "progressive_start_speed_label"),
              Math.min(
                speed,
                numberSetting("whm_start_speed", defaultProgressiveStartSpeed, 1, 8)
              ),
              1,
              speed
            )
          : range("whm_speed", t(l, "speed_label"), speed, 1, 8)}
        <div when={!startEditor.value}>
          {toggle("whm_progressive", t(l, "progressive_speed_label"), true)}
          <button
            className="mui-tonal"
            when={flagSetting("whm_progressive", true)}
            onClick={() => {
              startEditor.value = true;
            }}
          >
            {t(l, "modify_start_speed_button")}
          </button>
        </div>
      </section>
      <section className="custom-card" when={!startEditor.value}>
        {range(
          "whm_rounds",
          t(l, "max_rounds_label"),
          numberSetting("whm_rounds", defaultMaxRounds, 1, 12),
          1,
          12
        )}
        {range(
          "whm_breaths",
          t(l, "max_breaths_label"),
          numberSetting("whm_breaths", defaultMaxBreaths, 15, 80),
          15,
          80
        )}
        {range(
          "whm_pause",
          t(l, "pause_after_round_label"),
          numberSetting("whm_pause", defaultPauseSeconds, 0, 30),
          0,
          30,
          " s"
        )}
      </section>
      <section className="custom-card" when={!startEditor.value}>
        {toggle("whm_double_tap", t(l, "double_tap_to_breathe_label"), false)}
        {options(
          "reminder",
          t(l, "whm_hold_reminder_label"),
          [
            t(l, "whm_hold_reminder_off"),
            t(l, "whm_hold_reminder_30s"),
            t(l, "whm_hold_reminder_60s")
          ],
          [0, 30, 60],
          numberSetting("whm_reminder", 0, 0, 60),
          (v) => put("whm_reminder", v, 0, 60)
        )}
      </section>
    </div>
  );
}

function Meditation(props: { locale: () => number }) {
  changed.value;
  const l = props.locale();
  const minutes = numberSetting("meditation_minutes", 15, 1, 240);
  const custom = numberSetting("meditation_custom_minutes", minutes, 1, 240);
  const minuteUnit = t(l, "practice_home_minutes").replace("%d", "").trim();
  const bellOff = t(l, "meditation_interval_bell_off");
  const customMode =
    flagSetting("meditation_custom_mode", false) || !durationPresets.includes(minutes);
  return (
    <section className="custom-card">
      {options(
        "duration",
        t(l, "meditation_duration_setting"),
        [
          "duration_5m",
          "duration_15m",
          "duration_30m",
          "duration_1h",
          "duration_2h",
          "meditation_duration_custom"
        ].map((k) => t(l, k)),
        [5, 15, 30, 60, 120, 0],
        customMode ? 0 : minutes,
        (v) => {
          setFlagSetting("meditation_custom_mode", v === 0);
          setNumberSetting("meditation_custom_minutes", custom, 1, 240);
          put("meditation_minutes", v === 0 ? custom : v, 1, 240);
        }
      )}
      <div className="practice-pack-row">
        <span>{t(l, "meditation_custom_minutes")}</span>
        <strong>{filled(t(l, "practice_home_minutes"), custom)}</strong>
      </div>
      <div className="custom-choices">
        {[-5, -1, 1, 5].map((delta) => (
          <button
            className="mui-tonal"
            key={String(delta)}
            disabled={delta < 0 ? custom <= 1 : custom >= 240}
            onClick={() => {
              const next = Math.min(240, Math.max(1, custom + delta));
              setFlagSetting("meditation_custom_mode", true);
              setNumberSetting("meditation_custom_minutes", next, 1, 240);
              put("meditation_minutes", next, 1, 240);
            }}
          >
            {(delta > 0 ? "+" : "") + String(delta)}
          </button>
        ))}
      </div>
      {toggle("meditation_extend", t(l, "meditation_extend_controls_label"), true)}
      {toggle("meditation_overtime", t(l, "meditation_overtime_label"), true)}
      {options(
        "bell",
        t(l, "meditation_interval_bell_label") + " (" + minuteUnit + ")",
        bellPresets.map((v) => (v === 0 ? bellOff : String(v))),
        bellPresets,
        numberSetting("meditation_bell", 0, 0, 30),
        (v) => put("meditation_bell", v, 0, 30),
        bellPresets.map((v) =>
          v === 0 ? bellOff : filled(t(l, "practice_home_minutes"), v)
        )
      )}
    </section>
  );
}

function Patterns(props: { locale: () => number }) {
  changed.value;
  const l = props.locale();
  const preset = numberSetting("patterns_preset", 0, 0, 4);
  // Imported legacy values can still carry a zero inhale or exhale; the
  // runner clamps the same way, so show the pattern it will actually run.
  const parts = [0, 1, 2, 3].map((i) =>
    Math.max(
      patternPartMinimum(i),
      numberSetting("patterns_custom_" + String(i), 4, 0, 60)
    )
  );
  const lengths = [0, 3, 5, 10, 20];
  return (
    <section className="custom-card">
      <div className="custom-options custom-patterns">
        <strong>{t(l, "patterns_preset_label")}</strong>
        {[0, 1, 2, 3, 4].map((p) => {
          const name = presetName(props.locale, p);
          const times = [0, 1, 2, 3]
            .map((i) => String(patternSeconds(p, parts, i)))
            .join("–");
          return (
            <button
              key={String(p)}
              id={"custom-pattern-" + String(p)}
              className={preset === p ? "mui-filled" : "mui-tonal"}
              aria-pressed={preset === p}
              aria-label={name + " · " + times}
              onClick={() => put("patterns_preset", p, 0, 4)}
            >
              <span className="practice-setting-label">{name}</span>
              <span className="practice-setting-value">{times}</span>
            </button>
          );
        })}
      </div>
      <div when={preset === 4}>
        <strong>{t(l, "patterns_custom_label")}</strong>
        {["inhale", "hold_in", "exhale", "hold_out"].map((key, i) =>
          stepper(
            "custom-" + key,
            t(l, "patterns_phase_" + key),
            parts[i],
            patternPartMinimum(i),
            60,
            1,
            (v) => setNumberSetting("patterns_custom_" + String(i), v, 0, 60),
            refresh
          )
        )}
        <p className="practice-hint">{t(l, "patterns_saved_hint")}</p>
      </div>
      <div className="practice-setting">
        <span className="practice-setting-label">
          {t(l, "patterns_show_timer_label")}
        </span>
        <Switch
          id="custom-patterns_timer"
          label={() => t(l, "patterns_show_timer_label")}
          checked={() => {
            changed.value;
            return patternShowsTimer(numberSetting("patterns_preset", 0, 0, 4));
          }}
          onChange={(value) => {
            setPatternShowsTimer(numberSetting("patterns_preset", 0, 0, 4), value);
            refresh();
          }}
        />
      </div>
      {options(
        "length",
        t(l, "patterns_duration_label"),
        lengths.map((v) => (v === 0 ? t(l, "patterns_duration_open") : String(v))),
        lengths,
        numberSetting("patterns_minutes", 5, 0, 120),
        (v) => put("patterns_minutes", v, 0, 120)
      )}
    </section>
  );
}

function Movement(props: {
  locale: () => number;
  practice: string;
  onStart: (id: string) => boolean;
}) {
  changed.value;
  const l = props.locale();
  const sun = props.practice === "sunsalutation";
  const workout = props.practice === "workout";
  const key = workout
    ? "workout_character"
    : sun
      ? "sun_character"
      : "taichi_character";
  const labels = workout
    ? [
        workoutText(l, "workout_character_woman"),
        workoutText(l, "workout_character_man")
      ]
    : sun
      ? [t(l, "sun_salutation_character_woman"), t(l, "sun_salutation_character_man")]
      : [t(l, "tai_chi_text_eb9b2fda"), t(l, "tai_chi_text_467b4722")];
  const state = salutationSettings();
  const total = salutationDurationSeconds(state);
  return (
    <section className="custom-card">
      {sun ? (
        <div className="custom-stack">
          <div className="practice-pack-row">
            <span>{t(l, "sun_salutation_duration_label")}</span>
            <strong>
              {filled(
                t(l, "sun_salutation_duration_value"),
                Math.floor(total / 60),
                total % 60
              )}
            </strong>
          </div>
          <strong>{t(l, "sun_salutation_timing_label")}</strong>
          {range(
            "sun_rounds",
            t(l, "sun_salutation_repetitions_label"),
            state.repetitions,
            2,
            12
          )}
          {range(
            "sun_start",
            t(l, "sun_salutation_start_speed_label"),
            state.startSeconds,
            secondsMin,
            secondsMax,
            " s"
          )}
          {range(
            "sun_end",
            t(l, "sun_salutation_end_speed_label"),
            state.endSeconds,
            secondsMin,
            state.startSeconds,
            " s"
          )}
          <p className="practice-muted">{t(l, "sun_salutation_tempo_preview_hint")}</p>
        </div>
      ) : undefined}
      <strong>
        {t(l, sun ? "sun_salutation_character_label" : "tai_chi_character_label")}
      </strong>
      <CharacterCards
        id={"custom-" + key}
        wardrobe={sun ? "salutation" : workout ? "workout" : "taichi"}
        label={t(l, sun ? "sun_salutation_character_label" : "tai_chi_character_label")}
        options={labels}
        selected={numberSetting(key, 0, 0, 1)}
        onSelect={(v) => put(key, v, 0, 1)}
      />
      {workout ? (
        <button
          className="mui-tonal"
          onClick={() => {
            stopTest();
            props.onStart("workout-custom");
          }}
        >
          {workoutText(l, "workout_custom_manage")}
        </button>
      ) : undefined}
    </section>
  );
}

function cueLevel(l: number) {
  return range(
    "sound_volume",
    t(l, "practice_sound_volume"),
    numberSetting("sound_volume", 100, 0, 100),
    0,
    100,
    "%"
  );
}

function musicLevel(l: number) {
  return range(
    "music_volume",
    t(l, "practice_music_volume"),
    numberSetting("music_volume", 50, 0, 100),
    0,
    100,
    "%"
  );
}

export function VolumeControls(props: { locale: () => number; practice: string }) {
  changed.value;
  const l = props.locale();
  return (
    <div className="practice-audio-section">
      {cueLevel(l)}
      {selectedMusic(props.practice) >= 0 ? musicLevel(l) : undefined}
    </div>
  );
}

export function Sound(props: {
  separateVolume?: boolean;
  practice: string;
  locale: () => number;
  live?: boolean;
}) {
  changed.value;
  const l = props.locale();
  const practice = props.practice;
  const selected = selectedMusic(practice);
  const personal = selected >= firstPersonal;
  const status = personal ? "installed" : musicLibraryStatus.value;
  const live = props.live === true;
  const tracks = personalTracks();
  const picking = importingMusic.value;
  return (
    <section className="practice-sound-settings">
      <div className="practice-audio-section">
        {props.separateVolume ? undefined : (
          <strong className="practice-audio-title">{t(l, "practice_sounds")}</strong>
        )}
        {props.separateVolume ? undefined : cueLevel(l)}
        <div className="custom-choices sound-previews">
          <button className="mui-tonal" onClick={playBell}>
            {t(l, "practice_bell")}
          </button>
          {practice === "whm" || practice === "patterns" ? (
            <button className="mui-tonal" onClick={playBreathIn}>
              {t(l, "patterns_phase_inhale")}
            </button>
          ) : undefined}
          {practice === "whm" || practice === "patterns" ? (
            <button className="mui-tonal" onClick={playBreathOut}>
              {t(l, "patterns_phase_exhale")}
            </button>
          ) : undefined}
          {practice === "patterns" ? (
            <button className="mui-tonal" id="practice-hold-preview" onClick={playHold}>
              {t(l, "patterns_hold_cue_preview")}
            </button>
          ) : undefined}
        </div>
        <SoundPicker practice={practice} locale={props.locale} />
        {practice === "patterns"
          ? toggle("patterns_hold_cue", t(l, "patterns_hold_cue_label"), false)
          : undefined}
      </div>
      <div className="practice-audio-section">
        <div className="practice-pack-row">
          <strong className="practice-audio-title">{t(l, "practice_music")}</strong>
          <button
            className="mui-text"
            id="practice-add-music"
            disabled={
              !picking &&
              (practiceSettingsScope() === undefined ||
                tracks.length >= lastPersonal - firstPersonal + 1)
            }
            onClick={() => {
              if (testing.value) {
                stopTest();
              }
              if (picking) {
                cancelMusicImport();
              } else {
                beginMusicImport(practice, l);
              }
            }}
          >
            {picking ? t(l, "cancel_button") : "+ " + t(l, "practice_music_add")}
          </button>
        </div>
        <select
          id="practice-music-track"
          aria-label={t(l, "practice_music")}
          value={String(selected)}
          disabled={picking}
          onChange={(value) => {
            testing.value = false;
            chooseMusic(practice, Number(value));
            refresh();
          }}
        >
          <option value="-1">{t(l, "practice_music_none")}</option>
          {tracks.map((track) => (
            <option key={String(track.slot)} value={String(track.slot)}>
              {track.label}
            </option>
          ))}
          {musicTracks.map((track, index) => (
            <option key={String(index)} value={String(index)}>
              {track.title}
            </option>
          ))}
        </select>
        {toast("practice-music-import", () =>
          importError.value ? t(props.locale(), "practice_music_import_error") : ""
        )}
        {selected < 0 ? undefined : (
          <div className="custom-stack">
            {status === "installed" ? (
              live ? undefined : (
                <button
                  id="practice-test-music"
                  className="mui-tonal"
                  onClick={() => {
                    if (testing.value) {
                      stopTest();
                    } else {
                      testing.value = true;
                    }
                  }}
                >
                  {t(
                    l,
                    testing.value
                      ? "meditation_music_stop_test_button"
                      : "meditation_music_test_button"
                  )}
                </button>
              )
            ) : status === "downloading" ? (
              <button
                className="mui-text"
                onClick={() => {
                  stopTest();
                  cancelMusicDownload();
                }}
              >
                {t(l, "cancel_button") +
                  " · " +
                  String(musicLibraryProgress.value) +
                  "%"}
              </button>
            ) : (
              <button
                className="mui-tonal"
                disabled={status !== "missing" && status !== "failed"}
                onClick={() => {
                  downloadMusic();
                  testing.value = !live && musicLibraryStatus.value === "downloading";
                }}
              >
                {t(l, status === "failed" ? "retry_button" : "practice_pack_download") +
                  " · 18.7 MB"}
              </button>
            )}
            {personal ? (
              <button
                className="mui-text"
                disabled={picking}
                onClick={() => {
                  stopTest();
                  removing.value = selected;
                }}
              >
                {t(l, "delete_button")}
              </button>
            ) : (
              <div className="custom-stack">
                <p className="practice-muted">{t(l, "practice_music_attribution")}</p>
                {live ? (
                  <p className="practice-muted">
                    https://freemusicarchive.org/ ·
                    https://creativecommons.org/licenses/by/4.0/
                  </p>
                ) : undefined}
                {live && (status === "installed" || status === "failed") ? (
                  <button
                    className="mui-text"
                    id="practice-music-remove"
                    onClick={() => {
                      stopMusic();
                      removeMusic();
                    }}
                  >
                    {t(l, "practice_pack_remove")}
                  </button>
                ) : undefined}
              </div>
            )}
            {removing.value >= firstPersonal ? (
              <Dialog
                id="practice-remove-song"
                open={() => removing.value >= firstPersonal}
                width={() => Math.min(380, viewport().width - 32)}
                label={() => t(l, "delete_button")}
                onCancel={() => {
                  removing.value = -1;
                }}
              >
                <h2>{t(l, "practice_music_remove")}</h2>
                <DialogActions>
                  <button
                    className="mui-text"
                    onClick={() => {
                      removing.value = -1;
                    }}
                  >
                    {t(l, "cancel_button")}
                  </button>
                  <button
                    className="mui-tonal"
                    onClick={() => {
                      deletePersonalMusic(removing.value);
                      removing.value = -1;
                      refresh();
                    }}
                  >
                    {t(l, "delete_button")}
                  </button>
                </DialogActions>
              </Dialog>
            ) : undefined}
            {props.separateVolume ? undefined : musicLevel(l)}
          </div>
        )}
      </div>
    </section>
  );
}

export function Customize(props: {
  dark: () => boolean;
  locale: () => number;
  onStart: (id: string) => boolean;
}) {
  const locale = props.locale;
  const practice = configured.value;
  return (
    <div className="practice-customize" id="practice-customize">
      <div className="custom-heading">
        <button
          className="mui-text"
          id="custom-back"
          aria-label={t(locale(), "back_button")}
          onClick={closeCustomize}
        >
          <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
            <path
              d="M20 12H4M11 5l-7 7 7 7"
              fill="none"
              stroke="currentColor"
              stroke-width={2}
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <h1>
          {t(
            locale(),
            startEditor.value
              ? "progressive_start_speed_label"
              : "practice_customize_button"
          )}
        </h1>
        <span className="custom-heading-balance" aria-hidden={true} />
      </div>
      {!startEditor.value && usesBreathingCircle(practice) ? (
        <button id="custom-skins" className="mui-tonal" onClick={() => openSkins(practice)}>{t(locale(),"skin_shop")}</button>
      ) : undefined}
      {startEditor.value ? undefined : <Sound practice={practice} locale={locale} />}
      {practice === "whm" ? (
        <Breathing locale={locale} dark={props.dark} />
      ) : practice === "meditation" ? (
        <Meditation locale={locale} />
      ) : practice === "patterns" ? (
        <Patterns locale={locale} />
      ) : practice === "astral_projection" ? undefined : (
        <Movement practice={practice} locale={locale} onStart={props.onStart} />
      )}
      {startEditor.value ? undefined : (
        <PlaybackPreference id="custom-playback-controls" locale={locale} />
      )}
      {startEditor.value ? undefined : (
        <PackSettings practice={practice} locale={locale} />
      )}
      <button
        className="mui-text"
        when={practice === "whm" && !startEditor.value}
        onClick={resetBreathing}
      >
        {t(locale(), "reset_to_defaults_label")}
      </button>
      <button className="mui-filled" id="custom-done" onClick={closeCustomize}>
        {t(locale(), "done_button")}
      </button>
    </div>
  );
}
