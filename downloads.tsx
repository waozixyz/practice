import { signal, viewport } from "ziran";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { Switch } from "ziran/mui/switch";
import { contentPack } from "./images";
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
import { stopNarration } from "./narration";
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

function amount(bytes: number): string {
  return bytes < 1048576
    ? String(Math.ceil(bytes / 1024)) + " KB"
    : String(Math.round(bytes / 1048576)) + " MB";
}

function ready(pack: CatalogPack | undefined): boolean {
  return (
    pack === undefined || pack.practice === "taichi" || packStatus(pack) === "installed"
  );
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
  if (status === "missing" || status === "failed") {
    return (
      t(locale, status === "missing" ? "practice_install" : "retry_button") +
      " · " +
      amount(pack.size)
    );
  }
  return t(locale, "practice_pack_" + status);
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
  return (
    <div className="practice-offer-row">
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
        {offerLabel(pack, props.locale(), props.label())}
      </button>
      <button
        className="mui-text practice-tool"
        id={"practice-customize-" + props.id}
        title={t(props.locale(), "practice_configure_button")}
        aria-label={t(props.locale(), "practice_configure_button")}
        onClick={() => {
          opened.value = props.practice;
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
      </button>
    </div>
  );
}

function voicePack(
  practice: string,
  language: string,
  voice: string
): CatalogPack | undefined {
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
  setTextSetting("voice_language_" + practice, language);
  setTextSetting("voice_" + practice, voice);
  preferenceChanged.value++;
  const pack = voicePack(practice, language, voice);
  if (
    pack !== undefined &&
    packAllowed(pack) &&
    (packStatus(pack) === "missing" || packStatus(pack) === "failed")
  ) {
    downloadPack(pack);
  }
}

function packAction(pack: CatalogPack): string {
  const status = packStatus(pack);
  return status === "installed"
    ? "practice_pack_remove"
    : status === "downloading"
      ? "cancel_button"
      : "practice_pack_download";
}

function PackAction(props: { pack: CatalogPack; locale: () => number }) {
  const pack = props.pack;
  return (
    <div className="practice-pack-row">
      <span role="status">
        {t(props.locale(), "practice_pack_" + packStatus(pack)) +
          " · " +
          amount(pack.size)}
      </span>
      <button
        className="mui-text practice-tool"
        aria-label={t(props.locale(), packAction(pack))}
        title={t(props.locale(), packAction(pack))}
        disabled={
          packStatus(pack) === "pending" ||
          (packBusy.value && packStatus(pack) !== "downloading") ||
          (!packAllowed(pack) && packStatus(pack) !== "installed")
        }
        onClick={() => {
          if (packStatus(pack) === "downloading") {
            cancelPackDownload();
          } else if (packStatus(pack) === "installed") {
            stopNarration();
            removePack(pack);
          } else {
            downloadPack(pack);
          }
        }}
      >
        <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden={true}>
          <path
            d={
              packStatus(pack) === "installed"
                ? "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"
                : packStatus(pack) === "downloading"
                  ? "M5 5l14 14M19 5L5 19"
                  : "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"
            }
            fill="none"
            stroke="currentColor"
            stroke-width={1.8}
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>
  );
}

function VoiceChoice(props: { practice: string; locale: () => number }) {
  preferenceChanged.value;
  const practice = props.practice,
    locale = props.locale;
  const voice = textSetting("voice_" + practice, "");
  const language = textSetting(
    "voice_language_" + practice,
    languageCodes[locale()] ?? ""
  );
  const languages: string[] = [];
  let male = false;
  for (let i = 0; i < catalog.length; i++) {
    const pack = catalog[i];
    if (pack.practice === practice && pack.language !== "") {
      if (pack.voice === "male") {
        male = true;
      }
      if (pack.voice === voice && practice !== "taichi") {
        languages.push(pack.language);
      }
    }
  }
  if (practice === "taichi") {
    for (let i = 0; i < previewLanguages.length; i++) {
      languages.push(previewLanguages[i]);
    }
  }
  if (!languages.length) {
    return null;
  }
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
              disabled={packBusy.value}
              onClick={() => chooseVoice(practice, language, choice)}
            >
              {t(
                locale(),
                choice === "male" ? "practice_voice_male" : "practice_voice_female"
              )}
            </button>
          ))}
        </div>
        <select
          id={"practice-language-" + practice}
          aria-label={t(locale(), "practice_language")}
          value={languages.includes(language) ? language : ""}
          disabled={packBusy.value}
          onChange={(code) => {
            if (code !== "") {
              chooseVoice(practice, code, voice);
            }
          }}
        >
          <option value="" disabled={true}>
            {t(locale(), "practice_language")}
          </option>
          {languages.map((code) => (
            <option key={code} value={code}>
              {languageName(code)}
            </option>
          ))}
        </select>
        {selected !== undefined && packAllowed(selected) ? (
          <PackAction pack={selected} locale={locale} />
        ) : undefined}
        <p className="practice-muted" when={practice === "taichi"}>
          {t(locale(), "practice_voice_preview")}
        </p>
      </div>
    </div>
  );
}

export function PackSettings(props: { practice: string; locale: () => number }) {
  const pack = contentPack(props.practice);
  return (
    <div className="practice-voice-settings">
      <VoiceChoice practice={props.practice} locale={props.locale} />
      {pack !== undefined && packAllowed(pack) ? (
        <section>
          <strong>{t(props.locale(), "practice_pack_content")}</strong>
          <PackAction pack={pack} locale={props.locale} />
        </section>
      ) : undefined}
    </div>
  );
}

function close() {
  opened.value = "";
}

export function Customize(props: { locale: () => number }) {
  return (
    <Dialog
      id="practice-customize"
      open={() => opened.value !== ""}
      label={() => t(props.locale(), "practice_configure_button")}
      width={() => Math.min(420, viewport().width - 32)}
      onCancel={close}
      scrollable={true}
    >
      <h2>{t(props.locale(), "practice_configure_button")}</h2>
      <DialogBody>
        {opened.value !== "" ? (
          <PackSettings practice={opened.value} locale={props.locale} />
        ) : undefined}
      </DialogBody>
      <DialogActions>
        <button className="mui-filled" onClick={close}>
          {t(props.locale(), "done_button")}
        </button>
      </DialogActions>
    </Dialog>
  );
}
