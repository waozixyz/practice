import { figureCharacter, figureWardrobe } from "./appearance";
import { bannerArt, simpleBanner } from "./banner-choice";
import { SkinButtons } from "./skin-shop";
import { presetName, savedPatternMinutes, savedPatternPreset } from "./runners/patterns";
import { prepareSalutationOpening } from "./runners/salutation";
import { figureFileReady, figureRead } from "./runners/figure";
import { PlaybackPreference } from "./runners/controls";
import { closeStatistics, Statistics, statisticsOpen } from "./statistics";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import { parseJson, signal, viewport, type Element } from "ziran";
import { accountDocuments } from "ziran/storage/accounts";
import {
  documents,
  type DocumentStorage,
  type DocumentWrite
} from "ziran/storage/documents";
import { Carousel, carouselState } from "ziran/mui/carousel";
import { Tabs } from "ziran/mui/tabs";
import { filled } from "ziran/text/format";
import { savedWorkouts } from "./runners/workout_plans";
import { presetTimeline } from "./runners/workout_rules";
import { workoutText } from "./runners/workout_locale";
import {
  applyProfileStyle,
  createAchievements,
  ProfilePicture,
  profilePicture,
  ProfileScreen
} from "waozi/entity/profile";
import {
  screen,
  goHome,
  snapshot,
  savingSlowly,
  writeStatus,
  readAchievements,
  practiceIsHosted,
  achievementAlertPreference,
  setAchievementAlertPreference
} from "./state";
import { pictureAvailable, PicturePreference } from "./picture-in-picture";
import { BackgroundPlaybackPreference } from "./background-playback";
import { practiceAchievementApp } from "./profile-achievements";
import { toast } from "./toast";
import { AchievementAlertPreference } from "./achievement-alert";
import { kindMeditation, practices } from "./registry";
import type { PracticeEntry } from "./registry";
import { t } from "./locale";
import { numberSetting, textSetting, practiceSettingsScope } from "./settings";
import { PracticeOffer } from "./downloads";
import {
  Banner,
  bannerHeight,
  hoverBanner,
  leaveBanner
} from "./banner";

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

function statusText(locale: number): string {
  const status = writeStatus.value;
  if (status === "conflict") {
    return t(locale, "practice_write_conflict");
  }
  if (status === "unavailable") {
    return savingSlowly.value ? t(locale, "practice_write_pending") : "";
  }
  if (status === "failed" || homeSaveFailed) {
    return t(locale, "results_write_failed");
  }
  // An account retry says nothing about the local write. Background sync
  // keeps its own status and outbox while the exercise remains usable offline.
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

const categoryCards: HomeCard[][] = [[], [], [], []];
for (let i = 0; i < homeCards.length; i++) {
  const card = homeCards[i];
  categoryCards[card.entry.kind - 1].push(card);
}

const homeChange = signal(0);
const carousel = carouselState();
let homeScope: string | undefined;
let homeScopeReady = false;
let homeSelected: HomeCard | undefined;
let homeChoices = ["", "", "", ""];
const homeFile = "home-cards-v1.json";
let homeStore: DocumentStorage | undefined;
let homeWrite: DocumentWrite | undefined;
let homeOpening = false;
let homeSaveFailed = false;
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

// One atomic snapshot keeps the selected tab and its per-category cards
// together. The document service accepts it before the next paint and flushes
// pending writes on pause. Only the newest snapshot can change the save status.
function saveHome(): void {
  if (homeStore === undefined || homeSelected === undefined || homeOpening) {
    return;
  }
  homeWrite = homeStore.write(
    homeFile,
    JSON.stringify([homeSelected.id, ...homeChoices])
  );
  homeSaveFailed = homeWrite === undefined;
}

function restoreHome(): boolean {
  const store = homeStore;
  if (store === undefined) {
    return false;
  }
  if (!store.ready() && !store.failed()) {
    return false;
  }
  homeOpening = false;
  const record = store.read(homeFile);
  const saved = record.missing ? undefined : parseJson(record.text).value;
  if (
    !record.ok ||
    (!record.missing && (!Array.isArray(saved) || saved.length !== 5))
  ) {
    homeSaveFailed = true;
    return true;
  }
  // Older installations saved each card separately in the scalar store.
  // An in-flight user choice wins if the browser opened storage after a tap.
  const changed = homeSelected !== undefined;
  const selected = Array.isArray(saved) ? saved[0] : textSetting("home_card", "");
  for (let i = 0; i < homeChoices.length; i++) {
    if (homeChoices[i] !== "") {
      continue;
    }
    const id = Array.isArray(saved)
      ? saved[i + 1]
      : textSetting("home_kind_" + String(i + 1), "");
    if (typeof id === "string") {
      homeChoices[i] = id;
    }
  }
  if (changed) {
    saveHome();
  } else {
    for (let i = 0; i < homeCards.length; i++) {
      const card = homeCards[i];
      if (card.id === selected) {
        homeSelected = card;
        homeChoices[card.entry.kind - 1] = card.id;
        break;
      }
    }
  }
  return true;
}

// Read only the selected figure while the card settles. Leave the model copy
// and parse until the dwell expires or the runner requests it on Start.
let warmCharacter = -1;
let warmAfter = 0;
let warmYoga = false;
function warmSalutation(time: number, character: number, yoga = false, android = false): false | { nextFrame: number } {
  if (character !== warmCharacter || yoga !== warmYoga) {
    warmYoga = yoga;
    warmCharacter = character;
    if (character >= 0) figureFileReady(character);
    warmAfter = time + 250;
  }
  if (character < 0 || warmAfter === 0) return { nextFrame: time + 1000 };
  if (time < warmAfter) return { nextFrame: warmAfter };
  if (!figureRead(character)) return { nextFrame: time + 32 };
  if (yoga) prepareSalutationOpening(character, android);
  warmAfter = 0;
  return false;
}

function homeFrame(time: number, character: number, yoga = false, android = false): boolean | { nextFrame: number } {
  if (homeOpening) {
    if (homeScope !== practiceSettingsScope()) {
      return true;
    }
    return restoreHome();
  }
  // Saving the card and preparing its figure are independent. Keep polling
  // the receipt every frame even when the figure has a later deadline.
  const warm = warmSalutation(time, character, yoga, android);
  const pending = homeWrite;
  if (pending === undefined) return warm;
  if (pending.done()) {
    homeWrite = undefined;
    return warm;
  } else if (pending.failed()) {
    homeWrite = undefined;
    homeSaveFailed = true;
    return true;
  }
  return false;
}

function selectedCard(): HomeCard {
  homeChange.value;
  const scope = practiceSettingsScope();
  if (!homeScopeReady || homeScope !== scope) {
    closeStatistics();
    homeScopeReady = true;
    homeScope = scope;
    homeSelected = undefined;
    homeChoices = ["", "", "", ""];
    homeWrite = undefined;
    homeSaveFailed = false;
    homeOpening = scope !== undefined;
    // The exact settings scope includes the node and local user. Capture it
    // once so a queued save never follows a subsequent account switch.
    homeStore =
      scope === undefined
        ? undefined
        : accountDocuments(documents("practice"), { owner: scope, node: "home" });
  }
  // Widgets and backups can query Home while its frame callback is unmounted.
  if (homeOpening) restoreHome();
  // An embedded host can receive its legacy preferences after choosing the
  // account. Keep following them until there is a local selection.
  return homeSelected ?? legacyHomeCard(numberSetting("exercise_type", 0, 0, 6));
}

/** The chosen cards for a backup, empty as long as nobody chose one. */
export function homeBackup(): string[] {
  selectedCard();
  return homeSelected === undefined ? [] : [homeSelected.id, ...homeChoices];
}

/** Takes the cards of a backup over when none is chosen here. */
export function addHomeBackup(ids: string[]): boolean {
  selectedCard();
  const known = (id: string) => homeCards.find((card) => card.id === id);
  const card = known(ids[0] ?? "");
  if (homeSelected !== undefined || homeOpening || card === undefined) {
    return false;
  }
  homeSelected = card;
  homeChoices = homeChoices.map((_, kind) => {
    const choice = known(ids[kind + 1] ?? "");
    return choice !== undefined && choice.entry.kind === kind + 1 ? choice.id : "";
  });
  homeChoices[card.entry.kind - 1] = card.id;
  saveHome();
  homeChange.value++;
  return true;
}

export function practiceStartId(): string {
  const card = selectedCard();
  return homeScope === undefined || homeOpening ? "" : "practice-start-" + card.id;
}

function chooseCard(card: HomeCard): void {
  const previous = homeSelected;
  if (previous?.id === card.id && !homeSaveFailed) {
    return;
  }
  homeSelected = card;
  homeChoices[card.entry.kind - 1] = card.id;
  saveHome();
  homeChange.value++;
}

// Tab activation and speculative decoding must target the same saved card.
function landingCard(kind: number): HomeCard {
  const cards = categoryCards[kind - 1];
  if (cards.length === 1) {
    return cards[0];
  }
  let saved = homeChoices[kind - 1];
  if (saved === "") {
    const legacy = legacyHomeCard(
      kind === 4 ? 6 : numberSetting("exercise_type", 0, 0, 6)
    );
    if (legacy.entry.kind === kind) {
      saved = legacy.id;
    }
  }
  for (let index = 0; index < cards.length; index++) {
    if (cards[index].id === saved) {
      return cards[index];
    }
  }
  return cards[0];
}

function chooseKind(value: string): void {
  const kind = Number(value);
  const cards = categoryCards[kind - 1];
  if (cards !== undefined && cards.length > 0) {
    selectedCard();
    chooseCard(landingCard(kind));
  }
}

function selectedIndex(current: HomeCard, cards: HomeCard[]): number {
  for (let i = 0; i < cards.length; i++) {
    if (cards[i].id === current.id) {
      return i;
    }
  }
  return 0;
}

function cardTitle(locale: number, card: HomeCard): string {
  if (card.routine === 1) {
    return workoutText(locale, "exercise_workout_short");
  }
  if (card.routine === 2) {
    return workoutText(locale, "workout_custom_entry");
  }
  if (card.entry.key === "workout") {
    return t(locale, "exercise_workout");
  }
  return t(locale, titleKey(card.entry));
}

export function customizeCard(key: string, language: number) {
  const selected = selectedCard();
  const card = selected.entry.key === key ? selected : homeCards.find(item => item.id === key);
  return card ? { id: card.id, title: cardTitle(language, card) } : undefined;
}

const workoutPresets = [presetTimeline(false), presetTimeline(true)];

function detail(icon: string, label: string) {
  return (
    <span className="practice-fact">
      <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden={true}>
        <path
          d={icon}
          stroke="currentColor"
          fill="none"
          stroke-width={1.7}
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span>{label}</span>
    </span>
  );
}

function cardDetails(locale: number, card: HomeCard, preset: number, minutes: number) {
  if (card.entry.key === "patterns") {
    const duration = minutes === 0
      ? t(locale, "patterns_duration_open")
      : filled(t(locale, "practice_home_minutes"), minutes);
    return (
      <p className="practice-subtitle">{presetName(() => locale, preset) + " · " + duration}</p>
    );
  }
  if (card.entry.key !== "workout") {
    return <p className="practice-subtitle">{t(locale, subtitleKey(card.entry))}</p>;
  }
  if (card.routine === 2) {
    return (
      <p className="practice-subtitle">{workoutText(locale, "workout_custom_empty")}</p>
    );
  }
  const short = card.routine === 1;
  return (
    <div className="practice-facts">
      {detail(
        "M9 2h6M12 2v3M18 7l2-2M12 9v5M20 13a8 8 0 1 1-16 0a8 8 0 1 1 16 0Z",
        filled(t(locale, "practice_home_minutes"), workoutPresets[card.routine].duration / 60000)
      )}
      <span className="practice-divider" />
      {detail(
        "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
        filled(t(locale, "practice_home_exercises"), workoutPresets[card.routine].steps.length)
      )}
      <span className="practice-divider" />
      {detail(
        short
          ? "M5 12l5 5L20 6"
          : "M6 12V5Q6 3 8 3H16Q18 3 18 5V12M4 21V14Q4 12 6 12H18Q20 12 20 14V21M4 16H20",
        t(locale, short ? "practice_home_no_equipment" : "practice_home_chair_wall")
      )}
    </div>
  );
}

const achievements = createAchievements((locale) => t(locale, "achievements_title"));
achievements.register(
  practiceAchievementApp((locale) => readAchievements(locale).data)
);

/** The awards on this app's own profile. */
export function openPracticeAwards(): void {
  goHome();
  screen.value = "profile";
  achievements.select("practice");
}

export function PracticeProfile(props: { locale: () => number }) {
  const locale = props.locale;
  return (
    <ProfileScreen
      active={() => screen.value === "profile"}
      pictureApp="practice"
      unlocked={() => false}
      achievements={achievements}
      onBack={goHome}
      locale={locale}
    />
  );
}

// A pattern caption also depends on the current profile's saved session settings.
const captions: Record<string, {
  language: number; preset: number; minutes: number; node: Element;
}> = {};

function caption(card: HomeCard, language: number) {
  const prior = captions[card.id];
  const patterns = card.entry.key === "patterns";
  const preset = patterns ? savedPatternPreset() : -1;
  const minutes = patterns ? savedPatternMinutes() : -1;
  if (prior && prior.language === language && prior.preset === preset && prior.minutes === minutes)
    return prior.node;
  const cards = categoryCards[card.entry.kind - 1];
  const node = (
    <div className="practice-hero-caption">
      {cards.length > 1 ? (
        <div className="practice-dots" aria-hidden={true}>
          {cards.map((item) => (
            <div
              key={item.id}
              className={item.id === card.id ? "practice-dot-current" : "practice-dot"}
            />
          ))}
        </div>
      ) : undefined}
      <h2 id={"practice-title-" + card.id}>{cardTitle(language, card)}</h2>
      {cardDetails(language, card, preset, minutes)}
    </div>
  );
  (node as unknown as { nativeMemo: number[] }).nativeMemo = [];
  captions[card.id] = { language, preset, minutes, node };
  return node;
}

const slides: Record<string, { art: Element; text: Element; node: Element }> = {};

function slide(card: HomeCard, active: boolean, props: HomeProps, character: number) {
  // Banner must see every activation, even when its scene moves intact from
  // a neighboring slot. Reuse the section only after updating the live scene.
  const art = Banner({
    still: simpleBanner(card.id) ? bannerArt[card.id] : undefined,
    android: props.android(),
    active,
    practice: card.entry.key,
    yogaCharacter: character,
    dark: props.dark,
    short: () => card.routine === 1,
    id: card.id
  });
  const text = caption(card, props.locale());
  const prior = slides[card.id];
  if (prior && prior.art === art && prior.text === text) return prior.node;
  const node = (
    <section
      className="practice-hero"
      id={"practice-card-" + card.id}
      aria-labelledby={"practice-title-" + card.id}
    >
      {art}
      {text}
    </section>
  );
  slides[card.id] = { art, text, node };
  return node;
}

// Only the active card owns actions. A keyed change replaces its pack and
// event bindings together, including the three distinct workout routines.
function cardActions(
  card: HomeCard,
  locale: () => number,
  onStart: (key: string) => void
) {
  return (
    <div key={card.id} className="practice-offer">
      <PracticeOffer
        id={card.id}
        practice={card.entry.key}
        locale={locale}
        label={() =>
          card.routine === 2
            ? workoutText(
                locale(),
                savedWorkouts().length ? "workout_custom_library" : "workout_custom_new"
              )
            : t(
                locale(),
                card.entry.key === "astral_projection"
                  ? "astral_choose_lesson"
                  : "practice_start_button"
              )
        }
        start={() => onStart(card.id)}
      />
    </div>
  );
}

const preferencesOpen = signal(false);

/** The card in view: what Start opens, and the practice it belongs to. */
export function shownCard(): { id: string; practice: string } {
  const card = selectedCard();
  return { id: card.id, practice: card.entry.key };
}

/** What opens over the home page. A host can build it while nobody touches the app. */
export const homeDialogs = [statisticsOpen, preferencesOpen];

export function closePracticePreferences(): boolean {
  if (closeStatistics()) {
    return true;
  }
  if (!preferencesOpen.value) {
    return false;
  }
  preferencesOpen.value = false;
  return true;
}

let lastTabs: { kind: number; language: number; node: Element } | undefined;

function navigation(kind: number, locale: () => number) {
  const hosted = practiceIsHosted();
  const language = locale();
  if (hosted && lastTabs && lastTabs.kind === kind && lastTabs.language === language) {
    return lastTabs.node;
  }
  const node = (
    <div className="practice-navigation">
      <Tabs
        id="practice-kinds"
        label={() => t(language, "tab_practice")}
        items={() =>
          [1, 2, 3, 4].map((kind) => ({
            id: String(kind),
            label: t(language, homeKinds[kind - 1])
          }))
        }
        value={() => String(kind)}
        onChange={chooseKind}
      />
      {hosted ? undefined : (
        <button
          id="practice-profile"
          aria-label={t(language, "entity_profile")}
          title={t(language, "entity_profile")}
          onClick={() => {
            screen.value = "profile";
          }}
        >
          <ProfilePicture
            choice={() => profilePicture("practice")}
            size={40}
            label={() => t(language, "entity_profile")}
            avatar={true}
          />
        </button>
      )}
    </div>
  );
  // Standalone navigation also shows a live account picture.
  if (hosted) {
    (node as unknown as { nativeMemo: number[] }).nativeMemo = [];
    lastTabs = { kind, language, node };
  }
  return node;
}

interface HomeProps {
  android: () => boolean;
  locale: () => number;
  onStart: (key: string) => void;
  dark: () => boolean;
  reducedMotion: () => boolean;
}

// The stage and pager read their props on each scene build and input event.
// Keep those bindings across swipes, but isolate each account and category.
let lastCarousel: {
  scope: string | undefined;
  kind: number;
  live: { index: number; props: HomeProps; character: number };
  node: Element;
} | undefined;

function homeCarousel(current: HomeCard, props: HomeProps, character: number) {
  const scope = homeScope;
  const kind = current.entry.kind;
  const cards = categoryCards[kind - 1];
  const index = selectedIndex(current, cards);
  if (lastCarousel && lastCarousel.scope === scope && lastCarousel.kind === kind) {
    lastCarousel.live.index = index;
    lastCarousel.live.props = props;
    lastCarousel.live.character = character;
    return lastCarousel.node;
  }
  const live = { index, props, character };
  const node = Carousel({
    id: "practice-home-carousel",
    state: carousel,
    label: () => t(live.props.locale(), "tab_practice"),
    previousLabel: () => t(live.props.locale(), "practice_home_previous"),
    nextLabel: () => t(live.props.locale(), "practice_home_next"),
    index: () => live.index,
    count: () => cards.length,
    scope: () => (practiceSettingsScope() ?? "") + "/" + String(kind),
    reducedMotion: () => live.props.reducedMotion(),
    onChange: (next) => {
      if (scope !== undefined && scope === practiceSettingsScope() &&
          selectedCard().entry.kind === kind && cards[next] !== undefined) {
        chooseCard(cards[next]);
      }
    },
    render: (index, active) => slide(cards[index], active, live.props, live.character)
  });
  lastCarousel = { scope, kind, live, node };
  return node;
}

// The chest and palette have practice-specific click handlers. Keep them
// together with their translated labels, including across Workout routines.
const skinTools: Record<string, { language: number; node: Element }> = {};

function homeSkinTools(card: HomeCard, language: number) {
  const prior = skinTools[card.id];
  if (prior && prior.language === language) return prior.node;
  const node = SkinButtons({ practice: card.entry.key, card: card.id, locale: () => language });
  (node as unknown as { nativeMemo: number[] }).nativeMemo = [];
  skinTools[card.id] = { language, node };
  return node;
}

export function Home(props: HomeProps) {
  const locale = props.locale;
  const current = selectedCard();
  const dark = props.dark();
  const themeLabel = t(locale(), dark ? "practice_switch_day" : "practice_switch_night");
  const wardrobe = figureWardrobe(current.entry.key);
  const character = wardrobe === undefined ? -1 : figureCharacter(wardrobe);
  const kind = current.entry.kind;
  const android = props.android();
  return (
    <div className="practice-home" onFrame={(time) => homeFrame(time, character, wardrobe === "salutation", android)}>
      {navigation(kind, locale)}
      {statisticsOpen.value ? (
        <Statistics
          locale={locale}
          title={cardTitle(locale(), current)}
          activity={current.entry.activity}
          routine={current.routine}
          status={statusText(locale())}
        />
      ) : undefined}
      {preferencesOpen.value ? (
        <Dialog
          id="practice-preferences-dialog"
          open={() => preferencesOpen.value}
          label={() => t(locale(), "practice_configure_button")}
          closeLabel={() => t(locale(), "done_button")}
          scrollable={true}
          width={() => Math.min(520, viewport().width - 32)}
          onCancel={closePracticePreferences}
        >
          <h2>{t(locale(), "practice_configure_button")}</h2>
          <DialogBody>
            <div className="practice-voice-settings">
              <PlaybackPreference id="practice-playback-controls" locale={locale} />
              {pictureAvailable(props.android()) ? (
                <PicturePreference locale={locale} />
              ) : undefined}
              {props.android() ? (
                <BackgroundPlaybackPreference locale={locale} />
              ) : undefined}
              <AchievementAlertPreference
                locale={locale}
                enabled={achievementAlertPreference}
                busy={() => writeStatus.value === "unavailable"}
                change={setAchievementAlertPreference}
              />
            </div>
          </DialogBody>
        </Dialog>
      ) : undefined}
      <div
        className="practice-home-content"
        style={"--practice-arrow-top:" + Math.round(bannerHeight(current.entry.key === "sunsalutation") / 2 - 24) + "px;"}
        onPointerMove={hoverBanner}
        onPointerLeave={leaveBanner}
        onPointerUp={(event) => (event.pointerType === "mouse" ? false : leaveBanner())}
        onPointerCancel={leaveBanner}
        id={"practice-kinds-panel-" + String(kind)}
        role="tabpanel"
        aria-labelledby={"practice-kinds-tab-" + String(kind)}
      >
        {homeCarousel(current, props, character)}
        {homeSkinTools(current, locale())}
        <button
          id="practice-statistics"
          className="mui-text"
          aria-label={t(locale(), "stats_title") + " · " + cardTitle(locale(), current)}
          title={t(locale(), "stats_title")}
          aria-expanded={statisticsOpen.value}
          onClick={() => {
            statisticsOpen.value = true;
          }}
        >
          <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
            <path
              d="M4 3v17h17M8 15v-4m5 4V5m5 10V8"
              stroke="currentColor"
              fill="none"
              stroke-width={2}
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <button
          className="mui-text"
          id="practice-theme"
          aria-label={themeLabel}
          title={themeLabel}
          onClick={() => applyProfileStyle("mode", props.dark() ? 1 : 2)}
        >
          <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
            <path
              d={dark
                ? "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5"
                : "M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"}
              stroke="currentColor"
              fill="none"
              stroke-width={1.8}
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <button
          className="mui-text"
          id="practice-preferences"
          aria-label={t(locale(), "practice_configure_button")}
          title={t(locale(), "practice_configure_button")}
          aria-expanded={preferencesOpen.value}
          onClick={() => {
            preferencesOpen.value = true;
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
        {cardActions(current, locale, props.onStart)}
      </div>
      {toast(
        "practice-home-status",
        () =>
          statusText(locale()) ||
          (snapshot.value.status === "failed"
            ? t(locale(), "results_write_failed")
            : "")
      )}
    </div>
  );
}
