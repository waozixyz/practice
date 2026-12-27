import { signal } from "ziran";
import { configured, screen } from "./state";
import { Switch } from "ziran/mui/switch";
import { languageCodes, languageNames } from "ziran/i18n/languages";
import type { CatalogPack } from "waozi/grants/grants";
import {
  catalog,
  downloadPack,
  packStatus,
  packAllowed,
  packBusy,
  packsChanged,
  packProgress
} from "./packs";
import { stopNarration } from "./narration";
import { flagSetting, setFlagSetting, setTextSetting, textSetting } from "./settings";
import { previewLanguages } from "./content/preview";
import {
  bundledPreview,
  previewBusy,
  previewPack,
  previewProgress,
  previewStatus,
  startPreviewDownload
} from "./content/preview-pack";
import { t } from "./locale";

const preferenceChanged = signal(0);

function languageName(code: string): string {
  for (let i = 0; i < languageCodes.length; i++) {
    if (languageCodes[i] === code) {
      return languageNames[i];
    }
  }
  return code;
}

function amount(bytes: number): string {
  return bytes < 1048576
    ? String(Math.ceil(bytes / 1024)) + " KB"
    : String(Math.round(bytes / 1048576)) + " MB";
}

// The 3D Sun Salutation uses the bundled rig. Its old PNG archive is no
// longer a prerequisite for starting a session, including via shortcuts.
function contentPack(practice: string): CatalogPack | undefined {
  if (practice === "sunsalutation") {
    return undefined;
  }
  for (const pack of catalog) {
    if (pack.practice === practice && pack.language === "") {
      return pack;
    }
  }
  return undefined;
}

function ready(pack: CatalogPack | undefined): boolean {
  return (
    pack === undefined || pack.practice === "taichi" || packStatus(pack) === "installed"
  );
}

/** Shortcuts use the same installed-content rule as the primary button. */
export function practiceReady(key: string): boolean {
  return ready(contentPack(key));
}

function offerLabel(
  pack: CatalogPack | undefined,
  locale: number,
  start: string
): string {
  if (pack === undefined || ready(pack)) {
    return start;
  }
  const status = packStatus(pack);
  if (status === "pending") {
    return start;
  }
  if (status === "missing" || status === "failed") {
    return (
      t(locale, status === "missing" ? "practice_install" : "retry_button") +
      " · " +
      amount(pack.size)
    );
  }
  const percent = packProgress(pack);
  return percent === undefined
    ? t(locale, "practice_pack_" + status)
    : t(locale, "practice_pack_" + status) + " " + String(percent) + "%";
}

// Scanning a voice or another card's archive leaves this button unchanged.
// Compare with the state that produced the mounted offer, including the
// shared transfer lock while the button still needs a download.
function watchOffer(pack: CatalogPack | undefined) {
  if (pack === undefined || pack.practice === "taichi") {
    return undefined;
  }
  const status = packStatus(pack);
  const progress = packProgress(pack);
  const busy = packBusy.value;
  let revision = packsChanged.value;
  return (time: number) => {
    if (status !== "installed" && busy !== packBusy.value) {
      return true;
    }
    if (revision === packsChanged.value) {
      return packBusy.value ? false : { nextFrame: time + 1000 };
    }
    revision = packsChanged.value;
    return status !== packStatus(pack) || progress !== packProgress(pack);
  };
}

/** The primary card action follows the installed content. The free Tai Chi
 * lessons ship with the app and stay playable before a course purchase. */
export function PracticeOffer(props: {
  id: string;
  practice: string;
  locale: () => number;
  label: () => string;
  start: () => void;
}) {
  const pack = contentPack(props.practice);
  const customize = t(props.locale(), "practice_customize_button");
  return (
    <div className="practice-offer-row" onFrame={watchOffer(pack)}>
      <button
        id={"practice-start-" + props.id}
        className="mui-filled practice-primary"
        disabled={
          pack !== undefined &&
          !ready(pack) &&
          (packBusy.value || !packAllowed(pack) || packStatus(pack) === "pending")
        }
        onClick={() => {
          if (pack !== undefined && !ready(pack)) {
            downloadPack(pack);
          } else {
            props.start();
          }
        }}
      >
        {(pack === undefined || ready(pack)) &&
        props.id !== "workout-custom" &&
        props.practice !== "astral_projection" ? (
          <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden={true}>
            <path
              d="M6 4Q6 2 8 3L21 11Q23 12 21 13L8 21Q6 22 6 20Z"
              fill="currentColor"
            />
          </svg>
        ) : undefined}
        <span>{offerLabel(pack, props.locale(), props.label())}</span>
      </button>
      <button
        className="mui-text practice-configure"
        id={"practice-customize-" + props.id}
        title={customize}
        aria-label={customize}
        onClick={() => {
          configured.value = props.practice;
          screen.value = "customize";
        }}
      >
        <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
          <path
            d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4v4h4V4zM13 10v4h4v-4zM7 16v4h4v-4z"
            fill="none"
            stroke="currentColor"
            stroke-width={1.8}
            stroke-linejoin="round"
            stroke-linecap="round"
          />
        </svg>
        <span>{customize}</span>
      </button>
    </div>
  );
}

function voicePack(
  practice: string,
  language: string,
  voice: string
): CatalogPack | undefined {
  if (practice === "sunsalutation" || practice === "workout") {
    return undefined;
  }
  for (let i = 0; i < catalog.length; i++) {
    const pack = catalog[i];
    if (
      pack.practice === practice &&
      language !== "" &&
      pack.language === language &&
      pack.voice === voice
    ) {
      return pack;
    }
  }
  return undefined;
}

function chooseVoice(practice: string, language: string, voice: string): void {
  stopNarration();
  setTextSetting("voice_" + practice, voice);
  preferenceChanged.value++;
  const bundled = practice === "sunsalutation" || practice === "taichi";
  const slice = bundled ? previewPack(practice, language, voice) : undefined;
  if (
    slice !== undefined &&
    !bundledPreview(slice) &&
    (previewStatus(slice) === "missing" || previewStatus(slice) === "failed")
  ) {
    startPreviewDownload(slice);
    return;
  }
  if (bundled) {
    return;
  }
  const pack = voicePack(practice, language, voice);
  if (
    pack !== undefined &&
    packAllowed(pack) &&
    (packStatus(pack) === "missing" || packStatus(pack) === "failed")
  ) {
    downloadPack(pack);
  }
}

export function PackSettings(props: { practice: string; locale: () => number }) {
  preferenceChanged.value;
  const practice = props.practice,
    locale = props.locale;
  const voice = textSetting("voice_" + practice, "");
  const language = languageCodes[locale()] ?? "";
  const languages: string[] = [];
  const bundled = practice === "sunsalutation" || practice === "taichi";
  let male = bundled;
  for (let i = 0; i < catalog.length; i++) {
    const pack = catalog[i];
    if (pack.practice === practice && pack.language !== "") {
      if (pack.voice === "male") {
        male = true;
      }
      if (pack.voice === voice && !bundled) {
        languages.push(pack.language);
      }
    }
  }
  if (bundled) {
    for (let i = 0; i < previewLanguages.length; i++) {
      languages.push(previewLanguages[i]);
    }
  }
  if (!languages.length) {
    return null;
  }
  const slice = bundled ? previewPack(practice, language, voice) : undefined;
  const sliceStatus = slice === undefined ? "installed" : previewStatus(slice);
  const selected = voicePack(practice, language, voice);
  return (
    <div className="practice-voice-settings">
      <div className="practice-pack-row">
        <span>{t(locale(), "practice_narration")}</span>
        <Switch
          id={"practice-narration-" + practice}
          label={() => t(locale(), "practice_narration")}
          checked={() => flagSetting("voice_narration_enabled", true)}
          onChange={(value) => {
            stopNarration();
            setFlagSetting("voice_narration_enabled", value);
            preferenceChanged.value++;
          }}
        />
      </div>
      <div
        className="practice-voice-settings"
        when={flagSetting("voice_narration_enabled", true)}
      >
        <div className="practice-voice-pair" when={male}>
          {["", "male"].map((choice) => (
            <button
              key={choice}
              className={choice === voice ? "mui-tonal" : "mui-text"}
              aria-pressed={choice === voice}
              disabled={packBusy.value && !bundled}
              onClick={() => chooseVoice(practice, language, choice)}
            >
              {t(
                locale(),
                choice === "male" ? "practice_voice_male" : "practice_voice_female"
              )}
            </button>
          ))}
        </div>
        <p className="practice-muted">
          {languageName(language) +
            " · " +
            t(locale(), "entity_profile") +
            " / " +
            t(locale(), "practice_language")}
        </p>
        {languages.includes(language) ? undefined : (
          <p className="practice-muted">{t(locale(), "practice_voice_missing")}</p>
        )}
        {slice !== undefined && !bundledPreview(slice) &&
        (sliceStatus === "missing" || sliceStatus === "failed" || sliceStatus === "downloading") ? (
          <button
            className="mui-tonal"
            disabled={previewBusy.value}
            onClick={() => chooseVoice(practice, language, voice)}
          >
            {sliceStatus === "missing"
              ? t(locale(), "practice_voice_select") + " · " + amount(slice.size)
              : sliceStatus === "downloading" && previewProgress(slice) !== undefined
                ? t(locale(), "practice_pack_downloading") +
                  " " +
                  String(previewProgress(slice)) +
                  "%"
                : t(locale(), "practice_pack_" + sliceStatus)}
          </button>
        ) : undefined}
        {!bundled && selected !== undefined &&
        packAllowed(selected) &&
        packStatus(selected) !== "installed" ? (
          <button
            className="mui-tonal"
            disabled={packBusy.value || packStatus(selected) === "pending"}
            onClick={() => chooseVoice(practice, language, voice)}
          >
            {packStatus(selected) === "missing"
              ? t(locale(), "practice_voice_select") + " · " + amount(selected.size)
              : offerLabel(selected, locale(), t(locale(), "practice_voice_select"))}
          </button>
        ) : undefined}
      </div>
    </div>
  );
}
