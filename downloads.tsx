import { signal } from "ziran";
import { languageCodes, languageNames } from "ziran/i18n/languages";
import type { CatalogPack } from "waozi/grants/grants";
import {
  catalog,
  downloadPack,
  removePack,
  cancelPackDownload,
  packStatus,
  packAllowed,
  packBusy
} from "./packs";
import { narrationPack, stopNarration } from "./narration";
import { flagSetting, setFlagSetting, setTextSetting, textSetting } from "./settings";
import { previewLanguages } from "./content/preview";
import { t } from "./locale";

const opened = signal("");
const preferenceChanged = signal(0);

function languageName(code: string): string {
  for (let i = 0; i < languageCodes.length; i++) {
    if (languageCodes[i] === code) {
      return languageNames[i];
    }
  }
  return code;
}

function label(locale: number, pack: CatalogPack): string {
  return pack.language === ""
    ? t(locale, "practice_pack_content")
    : languageName(pack.language) +
        " · " +
        t(
          locale,
          pack.voice === "male" ? "practice_voice_male" : "practice_voice_default"
        );
}

function chooseVoice(practice: string, language: string, voice: string): void {
  stopNarration();
  setTextSetting("voice_language_" + practice, language);
  setTextSetting("voice_" + practice, voice);
  preferenceChanged.value++;
}

export function PackSettings(props: { practice: string; locale: () => number }) {
  preferenceChanged.value;
  const locale = props.locale;
  const packs: CatalogPack[] = [];
  for (let i = 0; i < catalog.length; i++) {
    if (catalog[i].practice === props.practice) {
      packs.push(catalog[i]);
    }
  }
  if (packs.length === 0) {
    return null;
  }
  return (
    <section className="practice-downloads">
      <button
        id={"practice-downloads-" + props.practice}
        className="mui-text"
        aria-expanded={opened.value === props.practice}
        onClick={() => {
          opened.value = opened.value === props.practice ? "" : props.practice;
        }}
      >
        {t(locale(), "practice_downloads")}
      </button>
      <div when={opened.value === props.practice}>
        <button
          className="mui-tonal"
          aria-pressed={flagSetting("voice_narration_enabled", true)}
          onClick={() => {
            setFlagSetting(
              "voice_narration_enabled",
              !flagSetting("voice_narration_enabled", true)
            );
            stopNarration();
            preferenceChanged.value++;
          }}
        >
          {t(locale(), "practice_narration") +
            ": " +
            t(
              locale(),
              flagSetting("voice_narration_enabled", true)
                ? "practice_voice_on"
                : "practice_voice_off"
            )}
        </button>
        <section when={props.practice === "taichi"}>
          <p>{t(locale(), "practice_voice_preview")}</p>
          {previewLanguages.map((language) => (
            <div className="practice-actions" key={language}>
              {["", "male"].map((voice) => (
                <button
                  id={
                    "practice-preview-voice-" +
                    language +
                    "-" +
                    (voice === "" ? "default" : voice)
                  }
                  className="mui-tonal"
                  key={voice}
                  aria-pressed={
                    textSetting(
                      "voice_language_taichi",
                      languageCodes[locale()] ?? ""
                    ) === language && textSetting("voice_taichi", "") === voice
                  }
                  onClick={() => chooseVoice("taichi", language, voice)}
                >
                  {languageName(language) +
                    " · " +
                    t(
                      locale(),
                      voice === "male"
                        ? "practice_voice_male"
                        : "practice_voice_default"
                    )}
                </button>
              ))}
            </div>
          ))}
        </section>
        {packs.map((pack) => (
          <div className="practice-pack" key={pack.sha256}>
            <p>
              {label(locale(), pack) +
                " · " +
                String(Math.ceil(pack.size / 1024)) +
                " KiB"}
            </p>
            <p role="status">{t(locale(), "practice_pack_" + packStatus(pack))}</p>
            <div className="practice-actions">
              <button
                id={"practice-voice-" + pack.sha256}
                className="mui-tonal"
                when={pack.language !== ""}
                aria-pressed={narrationPack(props.practice)?.sha256 === pack.sha256}
                onClick={() => chooseVoice(pack.practice, pack.language, pack.voice)}
              >
                {t(locale(), "practice_voice_select")}
              </button>
              <button
                id={"practice-pack-download-" + pack.sha256}
                className="mui-outlined"
                disabled={
                  packBusy.value || !packAllowed(pack) || packStatus(pack) === "pending"
                }
                when={packStatus(pack) !== "installed"}
                onClick={() => downloadPack(pack)}
              >
                {t(locale(), "practice_pack_download")}
              </button>
              <button
                id={"practice-pack-remove-" + pack.sha256}
                className="mui-text"
                disabled={packBusy.value}
                when={packStatus(pack) === "installed"}
                onClick={() => {
                  stopNarration();
                  removePack(pack);
                }}
              >
                {t(locale(), "practice_pack_remove")}
              </button>
              <button
                className="mui-text"
                when={packStatus(pack) === "downloading"}
                onClick={cancelPackDownload}
              >
                {t(locale(), "cancel_button")}
              </button>
            </div>
            <p className="practice-muted" when={!packAllowed(pack)}>
              {t(locale(), "tai_chi_unlock_message")}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
