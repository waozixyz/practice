import { AppState } from "react-native";
import { FigureAppearance, PaletteIcon, figureBackground, resetFigureAppearance } from "./appearance";
import { FigureBackground } from "./runners/figure-background";
import { breathTheme } from "./runners/breath-background";
import { closeSkins, previewMoving, shopOpen, skinFrame, SkinShop } from "./skin-shop";
import { soundError } from "./personal-sounds";
import type { Element } from "ziran";
import "ziran/mui/palette.css";
import "ziran/mui/foundation.css";
import "ziran/mui/typography.css";
import "ziran/mui/controls.css";
import "ziran/mui/selection.css";
import "ziran/mui/surfaces.css";
import "ziran/mui/navigation.css";
import "ziran/mui/layout.css";
import "ziran/mui/progress.css";
import "ziran/mui/accordion.css";
import { signal, viewport } from "ziran";
import { Dialog } from "ziran/ui/dialog";
import { Snackbar } from "ziran/mui/snackbar";
import { cancelAccount } from "waozi/entity/profile";
import { profileTheme, standaloneAccountsDue } from "waozi/entity/profile";
import { isObject } from "ziran/json/json";
import { beginProgress, trackProgress } from "./picture-progress";
import { activeAccount, goHome, openPractice, savingFrame } from "./state";
import {
  connectPracticeLinks,
  result,
  savingSlowly,
  writeStatus,
  screen,
  configured,
  achievementAlertPreference,
  takePracticeAwardAlert
} from "./state";
import { AchievementAlert } from "./achievement-alert";
import { linkedRunner } from "./links";
import {
  closePracticePreferences,
  Home,
  openPracticeAwards,
  PracticeProfile,
  shownCard
} from "./home";
import { homeBannerFrame, homeBannerMoving } from "./banner";
import { documents } from "ziran/storage/documents";
import { clearWorkoutResults, PictureResults, Results } from "./results";
import {
  onPictureTransition,
  enterPicture,
  inPicture,
  miniHidden,
  miniPlayer,
  expandMiniPlayer,
  miniExitOpen,
  systemPicture,
  pictureAvailable,
  picturePreference,
  syncPicture
} from "./picture-in-picture";
import {
  backgroundRunnerTime,
  hideBackgroundPlayback,
  syncBackgroundPlayback
} from "./background-playback";
import { practiceFor } from "./registry";
import { t } from "./locale";
import {
  WhmRunner,
  whmBack,
  whmFrame,
  whmPause,
  whmRestore,
  whmResume,
  whmProgress,
  whmStart,
  whmCanPicture,
  whmWaitingForBreath,
  endHold,
  whmDismissPicture
} from "./runners/whm";
import {
  MeditationRunner,
  meditationBack,
  meditationFrame,
  meditationFrameDelay,
  meditationPrepare,
  meditationPause,
  meditationRestore,
  meditationResume,
  meditationProgress,
  meditationStart,
  meditationCanPicture,
  meditationDismissPicture
} from "./runners/meditation";
import {
  PatternsRunner,
  patternsBack,
  patternsFrame,
  patternsPrepare,
  patternsPause,
  patternsRestore,
  patternsResume,
  patternsProgress,
  patternsStart,
  patternsCanPicture,
  patternsDismissPicture
} from "./runners/patterns";
import {
  SalutationRunner,
  salutationRunnerBack,
  salutationFrame,
  salutationLeave,
  salutationPause,
  salutationRestore,
  salutationGoesOn,
  salutationResume,
  salutationProgress,
  salutationStart,
  salutationCanPicture,
  salutationPackControlsVisible
} from "./runners/salutation";
import {
  TaiChiRunner,
  taiChiPlaying,
  changeTaiChiGuide,
  taichiBack,
  taiChiFrame,
  taiChiPause,
  taiChiRestore,
  taiChiResume,
  taiChiProgress,
  taiChiStart,
  taiChiCanPicture
} from "./runners/taichi";
import {
  AstralRunner,
  astralBack,
  astralFrame,
  astralPause,
  astralRestore,
  astralResume,
  astralProgress,
  astralStart,
  astralCanPicture,
  astralDismissPicture
} from "./runners/astral";
import {
  WorkoutRunner,
  workoutPlaying,
  changeWorkoutGuide,
  workoutBack,
  workoutFrame,
  workoutPause,
  workoutHandOver,
  workoutResume,
  workoutTakeOver,
  workoutStart,
  endWorkoutPreview,
  workoutCanPicture,
  workoutDismissPicture,
  workoutTitle
} from "./runners/workout";
import { startTaiChiGrant, unlockFrame, taiChiOwned } from "./unlocks";
import { practiceReady } from "./downloads";
import { packsFrame, connectPackHost, packBusy } from "./packs";
import { previewPacksFrame, previewBusy } from "./content/preview-pack";
import { practiceUnlockContext } from "./state";
import {
  narrationFrame,
  narrationFramePending,
  narrationNotice,
  prepareNarration
} from "./narration";
import {
  Customize,
  closeCustomize,
  customizeFrame,
  Sound,
  VolumeControls,
  closeSound
} from "./customize";
import { closeMusicSettings, MusicSettings } from "./music-settings";
import { musicLibraryFrame, musicLibraryStatus } from "./music-library";
import { musicNotice, musicFramePending } from "./music";
import { cueNotice } from "./runners/cues";
import { closeToastLabel, resetToasts, setToastLocale } from "./toast";
import { refreshRunnerSettings } from "./settings";
import { setSessionRunning } from "./installed";
import "./practice.css";

export const appearance = profileTheme();
const records = documents("practice");
let quietSince = -1;

// Storage, input and finished work wake the window. Results also rests once
// the save is confirmed. Keep its account and habit checks within 100 ms.
function pageSleep(time: number): number | undefined {
  const system = appearance.result.value;
  if (quietSince < 0 || time < quietSince) {
    quietSince = time;
  }
  // Signing in computes a step per frame, so its accounts are due at once.
  const settledResults = screen.value === "results" && writeStatus.value === "ok" &&
    !musicFramePending();
  const wait = Math.min(settledResults ? 100 : 1000, standaloneAccountsDue() - Date.now());
  return (screen.value === "home" || settledResults) &&
    time - quietSince >= 2000 &&
    !previewMoving() &&
    // GTK scenery has its own deadline. Input and media can still wake it early.
    (!homeBannerMoving() || (system.state === "ready" && system.theme.source === "gtk")) &&
    wait > 0 &&
    !packBusy.value &&
    !previewBusy.value &&
    !narrationFramePending() &&
    musicLibraryStatus.value !== "pending" &&
    musicLibraryStatus.value !== "downloading" &&
    musicLibraryStatus.value !== "removing" &&
    musicLibraryStatus.value !== "saving" &&
    records.changes?.() !== undefined
    ? time + wait
    : undefined;
}

let lastDataPoll = -1;
let polledScreen = "";
let polledPicture = false;
let polledCanMinimize = false;
let polledWaitingForBreath = false;
connectPackHost({
  owned: () => taiChiOwned.value,
  context: practiceUnlockContext,
  grant: startTaiChiGrant
});

const activityNames = [
  "exercise_wim_hof",
  "exercise_meditation",
  "exercise_sun_salutation",
  "exercise_patterns",
  "exercise_tai_chi",
  "exercise_astral_projection",
  "exercise_workout"
];

function activityName(locale: number, activity: number): string {
  return activity >= 0 && activity < activityNames.length
    ? t(locale, activityNames[activity])
    : String(activity);
}

export function practiceName(key: string, locale: number): string {
  const entry = practiceFor(key);
  return entry === undefined ? key : activityName(locale, entry.activity);
}

/** The localized name of the practice in progress, for host status surfaces. */
export function runningPractice(locale: number): string | undefined {
  return screen.value === "runner" && configured.value !== ""
    ? practiceName(configured.value, locale)
    : undefined;
}

export function startExercise(key: string): boolean {
  if (screen.value === "runner" || screen.value === "results") {
    return false;
  }
  return practiceReady(key) && openRunner(key);
}

let appLocale = () => 0;

const guideOpen = signal(false);

function openRunner(key: string, ahead = false, taken?: unknown): boolean {
  guideOpen.value = false;
  const saved = ahead ? undefined : beginProgress(key, activeAccount.value);
  const draft = taken ?? saved;
  if (key === "whm") {
    whmStart();
    if (draft) whmRestore(draft);
  } else if (key === "meditation") {
    meditationStart(draft);
  } else if (key === "patterns") {
    patternsStart(draft);
  } else if (key === "sunsalutation") {
    salutationStart();
    if (draft) salutationRestore(draft);
  } else if (key === "taichi") {
    taiChiStart();
    if (draft) taiChiRestore(draft);
  } else if (key === "astral_projection") {
    astralStart();
    if (draft) astralRestore(draft);
  } else if (key === "workout" || key === "workout-short" || key === "workout-custom") {
    workoutStart(key === "workout-short" ? 1 : key === "workout-custom" ? 2 : 0, appLocale(), ahead);
    key = "workout";
  } else {
    return false;
  }
  openPractice(key);
  return true;
}

/**
 * The page behind Start on the card in view. `show` puts it on the screen, without a
 * sound or a session, and returns what brings the home page back. A host can build the
 * page this way while nobody touches the app.
 */
export function startAhead(): { id: string; show: () => () => void } | undefined {
  if (screen.value !== "home") {
    return undefined;
  }
  const card = shownCard();
  if (!practiceReady(card.practice)) {
    return undefined;
  }
  return {
    id: card.id,
    show: () => {
      if (card.id === "meditation") {
        meditationPrepare();
        openPractice(card.id);
      } else if (card.id === "patterns") {
        patternsPrepare();
        openPractice(card.id);
      } else {
        openRunner(card.id, true);
      }
      return () => {
        if (configured.value === "workout") endWorkoutPreview();
        configured.value = "";
        screen.value = "home";
      };
    }
  };
}

// A linked habit starts its linked Practice exercise: the installed link
// service OPEN receipt routes the exact exercise id to its runner here.
function openLinkedExercise(id: string): boolean {
  const runner = linkedRunner(id);
  return runner !== "" && startExercise(runner);
}

connectPracticeLinks(openLinkedExercise);

// The runner screens tick through the shared frame so the machine keeps
// the original 60 Hz pacing while the screen is up.
function runnerFrame(time: number): boolean {
  if (screen.value !== "runner") {
    return false;
  }
  if (configured.value === "whm") {
    return whmFrame(time, onAndroid());
  }
  if (configured.value === "meditation") {
    return meditationFrame(time);
  }
  if (configured.value === "patterns") {
    return patternsFrame(time);
  }
  if (configured.value === "sunsalutation") {
    return salutationFrame(time);
  }
  if (configured.value === "taichi") {
    return taiChiFrame(time);
  }
  if (configured.value === "astral_projection") {
    return astralFrame(time);
  }
  if (configured.value === "workout") {
    return workoutFrame(time, appLocale);
  }
  return false;
}

function onAndroid(): boolean {
  const system = appearance.result.value;
  return system.state === "ready" && system.theme.source === "android";
}

// Tab navigation can minimize a paused session too. Ending it must not depend
// on whether the operating system currently permits picture-in-picture.
function sessionClose(key: string): () => void {
  if (key === "whm") {
    return whmDismissPicture;
  }
  if (key === "meditation") {
    return meditationDismissPicture;
  }
  if (key === "patterns") {
    return patternsDismissPicture;
  }
  if (key === "astral_projection") {
    return astralDismissPicture;
  }
  if (key === "workout") {
    return workoutDismissPicture;
  }
  if (key === "sunsalutation") {
    return salutationLeave;
  }
  return goHome;
}

function runningSessionClose(): (() => void) | undefined {
  if (screen.value !== "runner") {
    return undefined;
  }
  const key = configured.value;
  const eligible =
    (key === "whm" && whmCanPicture()) ||
    (key === "meditation" && meditationCanPicture()) ||
    (key === "patterns" && patternsCanPicture()) ||
    (key === "sunsalutation" && salutationCanPicture()) ||
    (key === "taichi" && taiChiCanPicture()) ||
    (key === "astral_projection" && astralCanPicture()) ||
    (key === "workout" && workoutCanPicture());
  return eligible ? sessionClose(key) : undefined;
}

export function miniExitLabel(locale: number): string {
  return t(locale, "end_session_button");
}

function cancelMiniExit(): boolean {
  miniExitOpen.value = false;
  return true;
}

function endMiniSession(): boolean {
  if (
    !miniExitOpen.value ||
    !miniPlayer.value ||
    systemPicture.value ||
    screen.value !== "runner"
  ) {
    // Consume stale confirmation input without terminating another session.
    return true;
  }
  const close = sessionClose(configured.value);
  expandMiniPlayer();
  syncPicture(false);
  hideBackgroundPlayback();
  close();
  return true;
}

function MiniExitDialog(props: { locale: () => number }) {
  const title = () => t(props.locale(), "end_session_question");
  return (
    <section
      id="practice-mini-exit-dialog"
      className="practice-mini-exit"
      role="alertdialog"
      aria-label={title()}
    >
      <h2>{title()}</h2>
      <p>{runningPractice(props.locale())}</p>
      <div className="practice-dialog-actions">
        <button
          id="practice-mini-exit-cancel"
          className="mui-text"
          onClick={cancelMiniExit}
        >
          {t(props.locale(), "cancel_button")}
        </button>
        <button
          id="practice-mini-exit-confirm"
          className="mui-filled"
          onClick={endMiniSession}
        >
          {miniExitLabel(props.locale())}
        </button>
      </div>
    </section>
  );
}

export function pictureAction(locale: number) {
  if (
    screen.value === "runner" &&
    configured.value === "whm" &&
    whmWaitingForBreath()
  ) {
    return { label: t(locale, "breath_button"), run: endHold };
  }
  return undefined;
}

function pictureCloseAction(): (() => void) | undefined {
  const close = runningSessionClose();
  return close !== undefined && pictureAvailable(onAndroid()) && picturePreference()
    ? close
    : undefined;
}

// Every session page offers the small window, whatever the session is doing and
// whether or not it may float by itself when the app is left.
function minimizeOffered(): boolean {
  return screen.value === "runner" && pictureAvailable(onAndroid());
}

function progress() {
  const key = configured.value;
  if (key === "meditation") return meditationProgress();
  if (key === "patterns") return patternsProgress();
  if (key === "whm") return whmProgress();
  if (key === "sunsalutation") return salutationProgress();
  if (key === "taichi") return taiChiProgress();
  if (key === "astral_projection") return astralProgress();
  // Workout maintains a separate checkpoint including its exercise plan.
  return undefined;
}

/** The session on the screen, for a newer build that takes over the window. */
export function practiceHandOver() {
  const key = configured.value;
  if (screen.value !== "runner") return undefined;
  const data = key === "workout" ? workoutHandOver() || undefined : progress();
  return data === undefined
    ? undefined
    : {
        key,
        data,
        running:
          key === "sunsalutation" ? salutationGoesOn() : runningSessionClose() !== undefined
      };
}

/** Go on with a session of practiceHandOver, at the same moment and paused only if it was. */
export function practiceTakeOver(saved: unknown): boolean {
  if (screen.value === "runner" || screen.value === "results" || !isObject(saved)) return false;
  const key = saved.key;
  if (typeof key !== "string" || saved.data === undefined) return false;
  if (key === "workout") {
    if (!workoutTakeOver()) return false;
    guideOpen.value = false;
    openPractice(key);
  } else if (!openRunner(key, false, saved.data)) {
    return false;
  }
  if (saved.running === true) {
    if (key === "meditation") meditationResume();
    if (key === "patterns") patternsResume();
    if (key === "whm") whmResume();
    if (key === "sunsalutation") salutationResume();
    if (key === "taichi") taiChiResume();
    if (key === "astral_projection") astralResume();
    if (key === "workout") workoutResume();
  }
  return true;
}

onPictureTransition(() => {
  if (screen.value === "runner") trackProgress(0, true, progress, true);
});

function pausePicture() {
  const key = configured.value;
  if (key === "meditation") meditationPause();
  if (key === "patterns") patternsPause();
  if (key === "whm") whmPause();
  if (key === "sunsalutation") salutationPause();
  if (key === "taichi") taiChiPause();
  if (key === "astral_projection") astralPause();
  if (key === "workout") workoutPause();
  trackProgress(0, true, progress, true);
  hideBackgroundPlayback();
}

function pictureClose(): (() => void) | undefined {
  const close = pictureCloseAction();
  return close === undefined ? undefined : runnerClose(pausePicture);
}

function runnerClose(close: () => void): () => void {
  const initiatingRunner = configured.value;
  return () => {
    if (screen.value === "runner" && configured.value === initiatingRunner) {
      close();
    }
  };
}

function minimizePractice(): void {
  if (minimizeOffered()) {
    enterPicture(runnerClose(pausePicture));
  }
}

function Runner(props: { locale: () => number }) {
  const minimize = minimizeOffered() ? minimizePractice : undefined;
  const sound = () => <Sound practice={configured.value} locale={props.locale} live />;
  if (configured.value === "whm") {
    return (
      <WhmRunner
        android={onAndroid()}
        minimize={minimize}
        volume={() => <VolumeControls practice="whm" locale={props.locale} />}
        sound={() => <Sound practice="whm" locale={props.locale} live separateVolume />}
        closeSound={closeSound}
        locale={props.locale}
        dark={workoutDark}
      />
    );
  }
  if (configured.value === "meditation") {
    return (
      <MeditationRunner
        dark={workoutDark}
        minimize={minimize}
        sound={sound}
        closeSound={closeSound}
        locale={props.locale}
      />
    );
  }
  if (configured.value === "patterns") {
    return (
      <PatternsRunner
        minimize={minimize}
        dark={workoutDark}
        sound={sound}
        closeSound={closeSound}
        locale={props.locale}
      />
    );
  }
  if (configured.value === "sunsalutation") {
    return (
      <SalutationRunner
        android={onAndroid()}
        minimize={minimize}
        sound={sound}
        closeSound={closeSound}
        locale={props.locale}
      />
    );
  }
  if (configured.value === "taichi") {
    return <TaiChiRunner locale={props.locale} />;
  }
  if (configured.value === "astral_projection") {
    return <AstralRunner locale={props.locale} />;
  }
  if (configured.value === "workout") {
    return <WorkoutRunner locale={props.locale} dark={workoutDark} />;
  }
  return null;
}

// Voice, cue and music problems appear once as a toast. A dismissed message
// stays hidden until the session screen is left.
const dismissedNotice = signal("");

function sessionNotice(): string {
  if (soundError.value) return "practice_music_import_error";
  if (narrationNotice.value !== "") {
    return narrationNotice.value;
  }
  if (cueNotice.value !== "") {
    return cueNotice.value;
  }
  return musicNotice.value === "practice_music_missing" ? "" : musicNotice.value;
}

// Keep the auto-hide clock across animated runner renders.
let noticeLocale: () => number;
let notice: Element | undefined;
let toastScreen = "";

function practiceNotice(locale: () => number): Element {
  noticeLocale = locale;
  setToastLocale(locale);
  if (notice === undefined) {
    notice = (
      <Snackbar
        id="practice-notice"
        open={() => sessionNotice() !== "" && sessionNotice() !== dismissedNotice.value}
        message={() => t(noticeLocale(), sessionNotice())}
        closeLabel={closeToastLabel}
        autoHideDuration={6000}
        onClose={() => {
          dismissedNotice.value = sessionNotice();
        }}
      />
    );
  }
  return notice;
}

// Building it anew with the view would lose the badge that it shows.
let awardAlert: Element | undefined;

function practiceAwardAlert(): Element {
  if (awardAlert === undefined) {
    awardAlert = (
      <AchievementAlert
        locale={() => appLocale()}
        enabled={achievementAlertPreference}
        scope={() => {
          const context = practiceUnlockContext();
          return context !== undefined && context.current() ? context.key : "";
        }}
        take={takePracticeAwardAlert}
        open={openPracticeAwards}
      />
    );
  }
  return awardAlert;
}

function sessionTitle(locale: number): string {
  if (configured.value === "workout") {
    return workoutTitle(locale);
  }
  const entry = practiceFor(configured.value);
  return entry === undefined ? "" : activityName(locale, entry.activity);
}

function workoutDark(): boolean {
  const system = appearance.result.value;
  return system.state === "ready" && system.theme.mode === "dark";
}

export function practiceBack(): boolean {
  if (closeSkins()) return true;
  if (guideOpen.value && screen.value === "runner") {
    guideOpen.value = false;
    return true;
  }
  if (screen.value === "home") {
    return closePracticePreferences();
  }
  if (inPicture.value) {
    return false;
  }
  if (screen.value === "customize") {
    closeCustomize();
  } else if (screen.value === "runner") {
    if (closeMusicSettings()) {
      return true;
    }
    if (configured.value === "whm") {
      whmBack();
    } else if (configured.value === "meditation") {
      meditationBack();
    } else if (configured.value === "patterns") {
      patternsBack();
    } else if (configured.value === "sunsalutation") {
      salutationRunnerBack();
    } else if (configured.value === "taichi") {
      taichiBack();
    } else if (configured.value === "astral_projection") {
      astralBack();
    } else if (configured.value === "workout") {
      workoutBack();
    } else {
      return false;
    }
  } else {
    if (screen.value === "profile") {
      cancelAccount();
    }
    goHome();
  }
  return true;
}

function activeGuide(): "taichi" | "workout" | undefined {
  if (configured.value === "taichi" && taiChiPlaying()) return "taichi";
  if (configured.value === "workout" && workoutPlaying()) return "workout";
  return undefined;
}

function PictureRunner(props: { locale: () => number }) {
  const guide = activeGuide();
  const background = guide === undefined ? 0 : figureBackground(guide);
  if (background === 0) return <Runner locale={props.locale} />;
  return (
    <div className={breathTheme(background)} style="position:relative;">
      <FigureBackground background={background} preview={miniPlayer.value && !systemPicture.value} />
      <Runner locale={props.locale} />
    </div>
  );
}

function SessionRunner(props: { locale: () => number }) {
  const guide = activeGuide();
  const background = guide === undefined ? 0 : figureBackground(guide);
  return (
    <div>
      <div className={"practice-full" + breathTheme(background)}>
        <FigureBackground background={background} />
        {configured.value === "workout" ||
        configured.value === "taichi" ||
        configured.value === "astral_projection" ? (
          <div className="practice-heading runner-toolbar">
            <button
              id="practice-session-back"
              className="mui-text"
              aria-label={t(props.locale(), "back_button")}
              onClick={practiceBack}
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
            <button
              id="practice-minimize"
              className="mui-text"
              when={minimizeOffered()}
              aria-label={t(props.locale(), "session_minimize_button")}
              onClick={minimizePractice}
            >
              <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden={true}>
                <path
                  d="M3 5H21V19H3ZM12 11H18V16H12Z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width={1.8}
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <h1>{sessionTitle(props.locale())}</h1>
            {guide !== undefined ? (
              <button id={"practice-" + guide + "-skins"} className="mui-text"
                aria-label={t(props.locale(), "skin_looks")} title={t(props.locale(), "skin_looks")}
                onClick={() => { resetFigureAppearance(); guideOpen.value = true; }}>
                <PaletteIcon />
              </button>
            ) : (
              <span
                className="runner-toolbar-balance"
                when={minimizeOffered()}
                aria-hidden={true}
              />
            )}
            <MusicSettings
              practice={() => configured.value}
              locale={props.locale}
            />
          </div>
        ) : undefined}
        <Runner locale={props.locale} />
      </div>
      {guide !== undefined && guideOpen.value ? (
        <FigureAppearance wardrobe={guide} locale={props.locale}
          close={() => { guideOpen.value = false; }}
          changeGuide={guide === "taichi" ? changeTaiChiGuide : changeWorkoutGuide} />
      ) : undefined}
    </div>
  );
}

export function App(props: {
  frame: () => boolean;
  locale: () => number;
  externalAchievementAlerts?: boolean;
}) {
  appLocale = props.locale;
  // A disabled picture preference still allows playback on another tab.
  const hidden = miniHidden.value && !systemPicture.value;
  return (
    <main
      className={
        appearance.className() +
        (inPicture.value
          ? " practice practice-in-picture"
          : screen.value === "home"
            ? " practice practice-home-screen"
            : screen.value === "results"
              ? " practice practice-results-screen"
              : " practice")
      }
      aria-hidden={hidden}
      data-background-frames={screen.value === "runner" ? "true" : "false"}
      style={
        hidden
          ? "position:absolute;width:0;height:0;min-height:0;overflow:hidden"
          : appearance.style()
      }
      onKeyDown={(event) => event.key === "Escape" && practiceBack()}
      onFrame={(time) => {
        const compact = inPicture.value && screen.value === "runner";
        const guided = screen.value === "runner" &&
          (configured.value === "sunsalutation" || configured.value === "workout" ||
            configured.value === "taichi");
        const breathing = screen.value === "runner" && configured.value === "whm";
        // Keep checking for account switches during breathing without running
        // the storage pump at animation cadence. Pending writes need faster polls.
        const slowPoll = compact || (breathing && writeStatus.value !== "unavailable");
        const poll =
          lastDataPoll < 0 ||
          time < lastDataPoll ||
          compact !== polledPicture ||
          screen.value !== polledScreen ||
          time - lastDataPoll >= (slowPoll ? 1000 : 100) ||
          (screen.value !== "home" && screen.value !== "runner");
        setSessionRunning(screen.value === "runner");
        const themeChanged =
          ((!compact && !breathing) || poll) && appearance.frame(time);
        const pendingResult = screen.value === "results" && !compact && !inPicture.value && !hidden &&
          writeStatus.value === "unavailable" && !savingSlowly.value ? result.value : undefined;
        const owner = activeAccount.value;
        const savedChanged = poll && props.frame();
        const dataChanged = savingFrame(time) || savedChanged;
        const ownershipChanged = poll && unlockFrame();
        const shopChanged = skinFrame(time, !hidden && (screen.value === "home" || screen.value === "customize"));
        if (poll) {
          lastDataPoll = dataChanged || ownershipChanged ? -1 : time;
          polledScreen = screen.value;
          polledPicture = compact;
          refreshRunnerSettings(polledScreen === "runner");
        }
        const fullChanged = packsFrame();
        const downloadsChanged = previewPacksFrame() || fullChanged;
        const voiceStarted = prepareNarration(props.locale(), time);
        // Scan every language even during playback. On Yoga only the open
        // settings dialog displays these results. Home watches its own offer.
        const packControlsChanged =
          (downloadsChanged || voiceStarted) &&
          // Results has no pack controls. A marker read must not rebuild
          // the summary or interrupt a pending save's control update.
          !breathing && screen.value !== "home" && screen.value !== "results" &&
          (screen.value !== "runner" || configured.value !== "sunsalutation" ||
            salutationPackControlsVisible());
        const musicChanged = musicLibraryFrame();
        const previousNotice = narrationNotice.value;
        const voiceChanged = narrationFrame(props.locale());
        if (screen.value !== toastScreen) {
          if (screen.value !== "results" && screen.value !== "runner") clearWorkoutResults();
          toastScreen = screen.value;
          resetToasts();
        }
        if (screen.value !== "runner") {
          closeMusicSettings();
          dismissedNotice.value = "";
        }
        customizeFrame(
          time,
          appearance.result.value.state === "ready" &&
            appearance.result.value.theme.reducedMotion
        );
        const runnerTime = backgroundRunnerTime(time);
        const sessionChanged = runnerTime !== undefined && runnerFrame(runnerTime);
        if (screen.value === "runner") trackProgress(time, compact, progress);
        // The first cue can also report a missing voice synchronously.
        const narrationChanged = voiceChanged || previousNotice !== narrationNotice.value;
        // Quiet whole-second meditation may sleep between service polls.
        // Keep unknown animations, transfers and audio pumps at their existing
        // cadence. Input and ready native tasks wake the host independently.
        const nextFrame =
          compact &&
          configured.value === "meditation" &&
          !musicFramePending() &&
          !narrationFramePending() &&
          !packBusy.value &&
          !previewBusy.value &&
          musicLibraryStatus.value !== "pending" &&
          musicLibraryStatus.value !== "downloading" &&
          musicLibraryStatus.value !== "removing" &&
          musicLibraryStatus.value !== "saving"
            ? time + Math.min(100, meditationFrameDelay())
            : pageSleep(time);
        // Media, download and runner callbacks above stay live on every tick.
        // An open settings or exit dialog can change eligibility between cues.
        const canMinimize = runningSessionClose() !== undefined;
        const waiting = breathing && whmWaitingForBreath();
        // Eligibility updates the host below. The visible minimize button is
        // independent of it, including when the first Yoga pose becomes ready.
        const waitingChanged = waiting !== polledWaitingForBreath;
        if (
          // Guided movement keeps its 100 ms data poll. Between polls, avoid repeating
          // picture and background service setup while eligibility is stable.
          (compact || breathing || (guided && !shopChanged)) &&
          !poll &&
          !sessionChanged &&
          !themeChanged &&
          !waitingChanged &&
          canMinimize === polledCanMinimize &&
          screen.value === "runner"
        ) {
          return (
            packControlsChanged ||
            musicChanged ||
            narrationChanged ||
            (nextFrame === undefined ? false : { nextFrame })
          );
        }
        polledCanMinimize = canMinimize;
        polledWaitingForBreath = waiting;
        const close = pictureClose();
        syncPicture(close !== undefined, close, pictureAction(props.locale()));
        if (onAndroid()) {
          const active = canMinimize ? practiceFor(configured.value) : undefined;
          syncBackgroundPlayback(
            active?.key,
            active === undefined ? "" : activityName(props.locale(), active.activity),
            time
          );
        }
        const system = appearance.result.value;
        const bannerChanged = homeBannerFrame(
          time,
          system.state === "ready" && system.theme.reducedMotion,
          system.state === "ready" && system.theme.source === "android",
          !hidden && !shopOpen() && screen.value === "home",
          screen.value === "home" && AppState.currentState === "background",
          system.state === "ready" && system.theme.source === "gtk"
        );
        // A quick successful receipt only changes the mounted Results controls.
        // Slow writes, failures, account changes and navigation still reconcile.
        const confirmed = pendingResult !== undefined && pendingResult.mood === 0 &&
          pendingResult.sessionId !== "" && pendingResult === result.value &&
          owner === activeAccount.value && screen.value === "results" &&
          writeStatus.value === "ok" && !inPicture.value;
        const changed =
          waitingChanged ||
          themeChanged ||
          (dataChanged && !confirmed) ||
          shopChanged ||
          ownershipChanged ||
          packControlsChanged ||
          musicChanged ||
          narrationChanged ||
          // Stop hidden animation without rebuilding the newly opened runner.
          (bannerChanged && screen.value === "home");
        if (changed || sessionChanged) {
          quietSince = -1;
        }
        // Meditation replaces its circle image once per second and may enter
        // overtime or finish. Reconcile it with the clock, as in the full view.
        if (
          !changed &&
          sessionChanged &&
          compact &&
          screen.value === "runner" &&
          configured.value !== "meditation"
        ) {
          return nextFrame === undefined
            ? { bindings: true }
            : { bindings: true, nextFrame };
        }
        return (
          changed || sessionChanged || (nextFrame === undefined ? false : { nextFrame })
        );
      }}
    >
      {hidden ? undefined : inPicture.value ? (
        screen.value === "runner" ? (
          miniExitOpen.value && miniPlayer.value && !systemPicture.value ? (
            <MiniExitDialog locale={props.locale} />
          ) : (
            <PictureRunner locale={props.locale} />
          )
        ) : (
          <PictureResults
            locale={props.locale}
            activityName={(activity) => activityName(props.locale(), activity)}
          />
        )
      ) : (
        <div className="practice-full">
          {props.externalAchievementAlerts === true ? undefined : practiceAwardAlert()}
          {practiceNotice(props.locale)}
          {shopOpen() && (screen.value === "home" || screen.value === "customize") ? (
            <SkinShop locale={props.locale} dark={workoutDark}
              reduced={appearance.result.value.state === "ready" && appearance.result.value.theme.reducedMotion} />
          ) : undefined}
          {screen.value === "home" ? (
            <Home
              android={onAndroid}
              locale={props.locale}
              onStart={openRunner}
              dark={workoutDark}
              reducedMotion={() => {
                const system = appearance.result.value;
                return system.state === "ready" && system.theme.reducedMotion;
              }}
            />
          ) : screen.value === "customize" ? (
            <Customize locale={props.locale} dark={workoutDark} />
          ) : screen.value === "profile" ? (
            <PracticeProfile locale={props.locale} />
          ) : screen.value === "runner" ? (
            <SessionRunner locale={props.locale} />
          ) : (
            <Results
              locale={props.locale}
              activityName={(activity) => activityName(props.locale(), activity)}
            />
          )}
        </div>
      )}
    </main>
  );
}
