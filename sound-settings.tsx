import { signal, viewport } from "ziran";
import { Dialog, DialogActions } from "ziran/ui/dialog";
import { t } from "./locale";
import { toast } from "./toast";
import { practiceSettingsScope } from "./settings";
import {
  cueNames,
  customCueFrame,
  removeSound,
  selectedSound,
  selectSound,
  soundAvailable,
  soundError,
  soundRevision,
  sounds,
  useCustomCue
} from "./personal-sounds";

const removing = signal(0);
const current = signal(0);
let scope: string | undefined;

export function closeSoundPicker() {
  sounds.cancelMusicImport();
  removing.value = 0;
  current.value = 0;
  useCustomCue("preview", 0);
}

export function soundFrame(practice: string, active: boolean) {
  customCueFrame();
  if (!active && !sounds.importingMusic.value && !current.value && !removing.value)
    return;
  const owner = practiceSettingsScope();
  if (scope !== owner || !active) {
    closeSoundPicker();
    scope = owner;
  }
  if (sounds.importingMusic.value) {
    const slot = sounds.musicImportFrame(practice);
    if (slot > 0) {
      current.value = slot;
      soundRevision.value++;
    }
  }
}

export function SoundPicker(props: { locale: () => number; practice: string }) {
  soundRevision.value;
  const l = props.locale();
  if (!soundAvailable() || practiceSettingsScope() === undefined) return undefined;
  const items = sounds.personalTracks();
  const picking = sounds.importingMusic.value;
  const selected = items.some((s) => s.slot === current.value)
    ? current.value
    : (items[0]?.slot ?? 0);
  const labels = ["patterns_phase_inhale", "patterns_phase_exhale", "practice_bell"];
  function options() {
    return items.map((item) => (
      <option key={String(item.slot)} value={String(item.slot)}>
        {item.label}
      </option>
    ));
  }
  return (
    <div className="custom-stack">
      <button
        className="mui-text"
        id="practice-add-sound"
        disabled={!picking && items.length >= 8}
        onClick={() => {
          if (picking) sounds.cancelMusicImport();
          else sounds.beginMusicImport(props.practice, l);
        }}
      >
        {picking
          ? t(l, "cancel_button")
          : "+ " + t(l, "practice_sound_add") + " · " + items.length + "/8"}
      </button>
      {selected ? (
        <div className="custom-stack">
          <select
            id="practice-own-sound"
            aria-label={t(l, "practice_sounds")}
            value={String(selected)}
            onChange={(value) => {
              current.value = Number(value);
            }}
          >
            {options()}
          </select>
          <div className="practice-pack-row">
            <button
              className="mui-tonal"
              id="practice-preview-sound"
              onClick={() => {
                useCustomCue("preview", selected);
              }}
            >
              {t(l, "practice_sound_preview")}
            </button>
            <button
              className="mui-text"
              id="practice-delete-sound"
              disabled={picking}
              onClick={() => {
                removing.value = selected;
              }}
            >
              {t(l, "delete_button")}
            </button>
          </div>
          {cueNames.map((cue, index) => (
            <div className="custom-stack" key={cue}>
              <span>{t(l, labels[index])}</span>
              <select
                id={"practice-cue-" + cue}
                aria-label={t(l, labels[index])}
                value={String(selectedSound(cue))}
                onChange={(value) => {
                  selectSound(cue, Number(value));
                }}
              >
                <option value="0">{t(l, "practice_sound_builtin")}</option>
                {options()}
              </select>
            </div>
          ))}
          {removing.value ? (
            <Dialog
              id="practice-remove-sound"
              open={() => removing.value > 0}
              width={() => Math.min(380, viewport().width - 32)}
              label={() => t(l, "delete_button")}
              onCancel={() => {
                removing.value = 0;
              }}
            >
              <h2>{t(l, "practice_sound_remove")}</h2>
              <DialogActions>
                <button
                  className="mui-text"
                  onClick={() => {
                    removing.value = 0;
                  }}
                >
                  {t(l, "cancel_button")}
                </button>
                <button
                  className="mui-tonal"
                  onClick={() => {
                    if (scope === practiceSettingsScope()) removeSound(removing.value);
                    removing.value = 0;
                  }}
                >
                  {t(l, "delete_button")}
                </button>
              </DialogActions>
            </Dialog>
          ) : undefined}
        </div>
      ) : undefined}
      {toast("practice-sound-error", () =>
        soundError.value ? t(props.locale(), "practice_music_import_error") : ""
      )}
    </div>
  );
}
