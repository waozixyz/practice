import { focus, signal, type KeyEvent, type PointerEvent } from "ziran";
import { Tabs } from "ziran/mui/tabs";
import { workoutText } from "./runners/workout_locale";
import { filled } from "ziran/text/format";
import { taiChiProgressLine } from "./runners/taichi";
import {
  salutationDurationSeconds,
  defaultEndSeconds,
  defaultRepetitions,
  defaultStartSeconds
} from "./runners/salutation_rules";
import { ProfilePicture, profilePicture, ProfileScreen } from "waozi/entity/profile";
import {
  screen,
  goHome,
  snapshot,
  syncStatus,
  writeStatus,
  openHistory,
  openAchievements,
  practiceIsHosted,
  achievementAlertPreference,
  setAchievementAlertPreference
} from "./state";
import { pictureAvailable, PicturePreference } from "./picture-in-picture";
import { BackgroundPlaybackPreference } from "./background-playback";
import { AchievementAlertPreference } from "./achievement-alert";
import { practices } from "./registry";
import type { PracticeEntry } from "./registry";
import { t } from "./locale";
import {
  numberSetting,
  textSetting,
  setTextSetting,
  practiceSettingsScope
} from "./settings";
import { PracticeOffer, Customize } from "./downloads";
import { Banner } from "./banner";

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

interface HomeCard {
  id: string;
  entry: PracticeEntry;
  routine: number;
}

const homeCards: HomeCard[] = [];
// Categories follow the released tab order. The two additional Workout cards
// still represent activity 6 in persisted sessions.
const homeOrder = [0, 1, 3, 5, 2, 4, 6];
for (let order = 0; order < homeOrder.length; order++) {
  const index = homeOrder[order];
  const entry = practices[index];
  homeCards.push({ id: entry.key, entry, routine: 0 });
  if (entry.key === "workout") {
    homeCards.push({ id: "workout-short", entry, routine: 1 });
    homeCards.push({ id: "workout-custom", entry, routine: 2 });
  }
}

const homeChange = signal(0);
let down: { x: number; y: number; scope: string | undefined } | undefined;
let homeScope: string | undefined;
let homeScopeReady = false;
let homeChosen = false;
let homeSelected = "whm";
let homeChoices = ["", "", "", ""];
const homeKinds = [
  "practice_kind_meditation",
  "practice_kind_yoga",
  "practice_kind_martial_arts",
  "practice_kind_workout"
];

function legacyHomeCard(activity: number): HomeCard {
  const routine = activity === 6 ? numberSetting("workout_routine", 0, 0, 2) : 0;
  for (let index = 0; index < homeCards.length; index++) {
    const card = homeCards[index];
    if (card.entry.activity === activity && card.routine === routine) {
      return card;
    }
  }
  return homeCards[0];
}

function selectedCard(): HomeCard {
  homeChange.value;
  const scope = practiceSettingsScope();
  if (!homeScopeReady || homeScope !== scope) {
    homeScopeReady = true;
    homeScope = scope;
    homeChosen = false;
    down = undefined;
  }
  // Legacy preferences may arrive after the host selects its account. Keep
  // reading them until this view makes an explicit choice in that scope.
  if (!homeChosen) {
    const legacy = legacyHomeCard(numberSetting("exercise_type", 0, 0, 6));
    const workout = legacyHomeCard(6);
    homeSelected = textSetting("home_card", legacy.id);
    homeChoices = ["", "", "", ""];
    for (let kind = 1; kind <= 4; kind++) {
      homeChoices[kind - 1] = textSetting(
        "home_kind_" + String(kind),
        kind === 4 ? workout.id : legacy.entry.kind === kind ? legacy.id : ""
      );
    }
  }
  for (let index = 0; index < homeCards.length; index++) {
    const card = homeCards[index];
    if (card.id === homeSelected) {
      return card;
    }
  }
  return homeCards[0];
}

function chooseCard(card: HomeCard): void {
  selectedCard();
  down = undefined;
  homeChosen = true;
  homeSelected = card.id;
  homeChoices[card.entry.kind - 1] = card.id;
  setTextSetting("home_card", card.id);
  setTextSetting("home_kind_" + String(card.entry.kind), card.id);
  homeChange.value++;
}

function chooseKind(value: string): void {
  selectedCard();
  const kind = Number(value);
  const saved = homeChoices[kind - 1];
  let first: HomeCard | undefined;
  for (let index = 0; index < homeCards.length; index++) {
    const card = homeCards[index];
    if (card.entry.kind !== kind) {
      continue;
    }
    if (first === undefined) {
      first = card;
    }
    if (card.id === saved) {
      chooseCard(card);
      return;
    }
  }
  if (first !== undefined) {
    chooseCard(first);
  }
}

function nextCard(direction: number): void {
  const current = selectedCard();
  for (let index = 0; index < homeCards.length; index++) {
    if (homeCards[index].id === current.id) {
      for (let offset = 1; offset <= homeCards.length; offset++) {
        const card =
          homeCards[(index + direction * offset + homeCards.length) % homeCards.length];
        if (card.entry.kind === current.entry.kind) {
          chooseCard(card);
          return;
        }
      }
      return;
    }
  }
}

function cardTitle(locale: number, card: HomeCard): string {
  if (card.routine === 1) {
    return workoutText(locale, "exercise_workout_short");
  }
  if (card.routine === 2) {
    return workoutText(locale, "workout_custom_entry");
  }
  return t(locale, titleKey(card.entry));
}

function cardSubtitle(locale: number, card: HomeCard): string {
  return card.routine === 2
    ? ""
    : card.routine === 1
      ? t(locale, "practice_home_subtitle_workout_short")
      : t(locale, subtitleKey(card.entry));
}

function Awards(props: { locale: () => number }) {
  const locale = props.locale;
  return (
    <button
      id="practice-open-achievements"
      className="mui-outlined"
      onClick={openAchievements}
    >
      {t(locale(), "achievements_title")}
    </button>
  );
}

export function PracticeProfile(props: {
  locale: () => number;
  android: () => boolean;
}) {
  const locale = props.locale;
  return (
    <ProfileScreen
      active={() => screen.value === "profile"}
      unlocked={() => false}
      onBack={goHome}
      locale={locale}
      actions={
        <div>
          <Awards locale={locale} />
          <AchievementAlertPreference
            locale={locale}
            enabled={achievementAlertPreference}
            busy={() => writeStatus.value === "unavailable"}
            change={setAchievementAlertPreference}
          />
          {pictureAvailable(props.android()) ? (
            <PicturePreference locale={locale} />
          ) : undefined}
          {props.android() ? (
            <BackgroundPlaybackPreference locale={locale} />
          ) : undefined}
        </div>
      }
    />
  );
}

export function Home(props: {
  locale: () => number;
  onStart: (key: string) => void;
  dark: () => boolean;
  android: () => boolean;
}) {
  const locale = props.locale;
  const swipe = (event: PointerEvent): boolean => {
    if (down === undefined || down.scope !== practiceSettingsScope()) {
      return false;
    }
    const dx = event.clientX - down.x;
    const dy = event.clientY - down.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      down = undefined;
      nextCard(dx < 0 ? 1 : -1);
      return true;
    }
    return false;
  };
  const keys = (event: KeyEvent): boolean => {
    if (event.ctrlKey || event.altKey || event.shiftKey) {
      return false;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      nextCard(event.key === "ArrowRight" ? 1 : -1);
      focus("practice-home-carousel");
      return true;
    }
    return false;
  };
  return (
    <div className="practice-home">
      <div className="practice-navigation">
        <Tabs
          id="practice-kinds"
          label={() => t(locale(), "tab_practice")}
          items={() =>
            [1, 2, 3, 4].map((kind) => ({
              id: String(kind),
              label: t(locale(), homeKinds[kind - 1])
            }))
          }
          value={() => String(selectedCard().entry.kind)}
          onChange={chooseKind}
        />
        {practiceIsHosted() ? undefined : (
          <button
            id="practice-profile"
            aria-label={t(locale(), "entity_profile")}
            title={t(locale(), "entity_profile")}
            onClick={() => {
              screen.value = "profile";
            }}
          >
            <ProfilePicture
              choice={() => profilePicture("entity")}
              size={40}
              label={() => t(locale(), "entity_profile")}
              avatar={true}
            />
          </button>
        )}
      </div>
      <div
        id="practice-home-carousel"
        className="practice-home-carousel"
        onKeyDown={keys}
        tabIndex={0}
      >
        <div
          id={"practice-kinds-panel-" + String(selectedCard().entry.kind)}
          role="tabpanel"
          aria-labelledby={"practice-kinds-tab-" + String(selectedCard().entry.kind)}
        >
          {homeCards.map((card) => (
            <section
              id={"practice-card-" + card.id}
              className="practice-card practice-hero"
              key={card.id}
              when={selectedCard().id === card.id}
              aria-labelledby={"practice-title-" + card.id}
            >
              <div
                className="practice-home-art"
                onPointerDown={(event) => {
                  down =
                    event.button === 0
                      ? {
                          x: event.clientX,
                          y: event.clientY,
                          scope: practiceSettingsScope()
                        }
                      : undefined;
                }}
                onPointerMove={swipe}
                onPointerUp={(event) => {
                  swipe(event);
                  down = undefined;
                }}
                onPointerCancel={() => {
                  down = undefined;
                }}
              >
                <Banner
                  practice={card.entry.key}
                  dark={props.dark}
                  short={() => card.routine === 1}
                  id={card.id}
                />
              </div>
              <div className="practice-hero-caption">
                <h2 id={"practice-title-" + card.id}>{cardTitle(locale(), card)}</h2>
                <p className="practice-subtitle">{cardSubtitle(locale(), card)}</p>
                <p className="practice-meta" when={metadata(locale, card.entry) !== ""}>
                  {metadata(locale, card.entry)}
                </p>
                <div className="practice-offer">
                  <PracticeOffer
                    id={card.id}
                    practice={card.entry.key}
                    locale={locale}
                    label={() =>
                      card.routine === 2
                        ? workoutText(locale(), "workout_custom_manage")
                        : t(locale(), "practice_start_button")
                    }
                    start={() => props.onStart(card.id)}
                  />
                </div>
              </div>
            </section>
          ))}
        </div>
        <div className="practice-carousel-controls">
          <button
            id="practice-previous"
            className="mui-text"
            aria-label={t(locale(), "practice_home_previous")}
            onClick={() => nextCard(-1)}
          >
            ‹
          </button>
          <div className="practice-carousel-dots">
            {homeCards.map((card) => (
              <button
                id={"practice-select-" + card.id}
                className={selectedCard().id === card.id ? "mui-tonal" : "mui-text"}
                when={selectedCard().entry.kind === card.entry.kind}
                aria-label={cardTitle(locale(), card)}
                aria-pressed={selectedCard().id === card.id}
                onClick={() => chooseCard(card)}
              >
                ●
              </button>
            ))}
          </div>
          <button
            id="practice-next"
            className="mui-text"
            aria-label={t(locale(), "practice_home_next")}
            onClick={() => nextCard(1)}
          >
            ›
          </button>
        </div>
      </div>
      <Customize locale={locale} />
      <p className="practice-alert" role="alert" when={statusText(locale()) !== ""}>
        {statusText(locale())}
      </p>
      <p className="practice-muted" when={snapshot.value.status === "failed"}>
        {t(locale(), "results_write_failed")}
      </p>
      <div className="practice-heading">
        <div when={practiceIsHosted()}>
          <Awards locale={locale} />
        </div>
        <button
          id="practice-open-history"
          className="mui-outlined"
          onClick={openHistory}
        >
          {t(locale(), "practice_history_title")}
        </button>
      </div>
    </div>
  );
}
