import { filled } from "ziran/text/format";
import { taiChiProgressLine } from "./runners/taichi";
import {
  salutationDurationSeconds,
  defaultEndSeconds,
  defaultRepetitions,
  defaultStartSeconds
} from "./runners/salutation_rules";
import { AccountSection } from "waozi/entity/profile";
import {
  activeAccount,
  snapshot,
  syncStatus,
  writeStatus,
  openHistory,
  practiceIsHosted
} from "./state";
import { practices } from "./registry";
import type { PracticeEntry } from "./registry";
import { t } from "./locale";
import { numberSetting } from "./settings";
import { PackSettings } from "./downloads";
import { Banner } from "./banner";

// The Practice home: one card per activity of the original catalog, with
// its kind, its description line, the session metadata and the start
// action for the practices this build already ports.

// The registry uses short keys while the catalogs follow the original
// activity names, so the card text maps a few keys onto their suffixes.
function catalogKey(key: string): string {
  if (key === "whm") {
    return "wim_hof";
  }
  if (key === "sunsalutation") {
    return "sun_salutation";
  }
  if (key === "taichi") {
    return "tai_chi";
  }
  return key;
}

function titleKey(entry: PracticeEntry): string {
  return "practice_home_title_" + catalogKey(entry.key);
}

function subtitleKey(entry: PracticeEntry): string {
  return "practice_home_subtitle_" + catalogKey(entry.key);
}

function kindKey(entry: PracticeEntry): string {
  if (entry.kind === 1) {
    return "practice_kind_meditation";
  }
  if (entry.kind === 2) {
    return "practice_kind_yoga";
  }
  if (entry.kind === 3) {
    return "practice_kind_martial_arts";
  }
  return "practice_kind_workout";
}

function metadata(locale: () => number, entry: PracticeEntry): string {
  if (entry.key === "whm") {
    return filled(
      t(locale(), "practice_home_wim_hof_metadata"),
      numberSetting("whm_rounds", 4, 1, 12),
      numberSetting("whm_breaths", 30, 1, 999)
    );
  }
  if (entry.key === "meditation") {
    return filled(
      t(locale(), "practice_home_minutes"),
      numberSetting("meditation_minutes", 15, 1, 240)
    );
  }
  if (entry.key === "patterns") {
    const minutes = numberSetting("patterns_minutes", 5, 0, 120);
    return minutes > 0 ? filled(t(locale(), "practice_home_minutes"), minutes) : "";
  }
  if (entry.key === "sunsalutation") {
    const total = salutationDurationSeconds({
      character: numberSetting("sun_character", 0, 0, 1),
      step: 0,
      repetition: 0,
      repetitions: numberSetting("sun_rounds", defaultRepetitions, 2, 12),
      startSeconds: numberSetting("sun_start", defaultStartSeconds, 3, 12),
      endSeconds: numberSetting("sun_end", defaultEndSeconds, 3, 12),
      stepTicks: 0,
      tickFraction: 0
    });
    return filled(
      t(locale(), "sun_salutation_duration_value"),
      Math.floor(total / 60),
      total % 60
    );
  }
  if (entry.key === "taichi") {
    return taiChiProgressLine(locale());
  }
  return "";
}

function accountLine(locale: number): string {
  const account = activeAccount.value;
  return account === undefined
    ? t(locale, "practice_links_unavailable")
    : account.node === ""
      ? t(locale, "practice_local_history")
      : account.node;
}

function statusText(locale: number): string {
  const status = writeStatus.value;
  if (status === "conflict") {
    return t(locale, "practice_write_conflict");
  }
  if (status === "unavailable") {
    return t(locale, "practice_write_pending");
  }
  if (status === "failed") {
    return t(locale, "results_write_failed");
  }
  if (syncStatus.value === "failed") {
    return t(locale, "practice_sync_retry");
  }
  return "";
}

export function Home(props: {
  locale: () => number;
  onStart: (key: string) => void;
  dark: () => boolean;
}) {
  const locale = props.locale;
  return (
    <div className="practice-home">
      <h1>{t(locale(), "tab_practice")}</h1>
      <div when={!practiceIsHosted()}>
        <AccountSection locale={locale} />
      </div>
      <p className="practice-account">{accountLine(locale())}</p>
      <p className="practice-alert" role="alert" when={statusText(locale()) !== ""}>
        {statusText(locale())}
      </p>
      <p className="practice-muted" when={snapshot.value.status === "failed"}>
        {t(locale(), "results_write_failed")}
      </p>
      <div className="practice-heading">
        <button
          id="practice-open-history"
          className="mui-outlined"
          onClick={openHistory}
        >
          {t(locale(), "practice_history_title")}
        </button>
      </div>
      <div className="practice-cards">
        {practices.map((entry) => (
          <section className="practice-card" key={entry.key}>
            <Banner practice={entry.key} dark={props.dark} />
            <p className="practice-kind">{t(locale(), kindKey(entry))}</p>
            <h2>{t(locale(), titleKey(entry))}</h2>
            <p className="practice-subtitle">{t(locale(), subtitleKey(entry))}</p>
            <p className="practice-meta" when={metadata(locale, entry) !== ""}>
              {metadata(locale, entry)}
            </p>
            <button
              id={"practice-start-" + entry.key}
              className="mui-filled"
              when={entry.available}
              onClick={() => props.onStart(entry.key)}
            >
              {t(locale(), "practice_start_button")}
            </button>
            <p className="practice-muted" when={!entry.available}>
              {t(locale(), "practice_not_in_build")}
            </p>
            <PackSettings practice={entry.key} locale={locale} />
          </section>
        ))}
      </div>
    </div>
  );
}
