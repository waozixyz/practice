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
import "ziran/mui/platform.css";
import { focus, signal } from "ziran";
import { cancelAccount } from "waozi/entity/profile";
import { systemTheme } from "ziran/mui/system";
import { clockText, dateText, localMinute } from "ziran/time/time";
import { durationText } from "ziran/time/duration";
import { filled } from "ziran/text/format";
import { integer } from "ziran/text/ascii";
import type { LinkDay, LinkTarget, LinkView } from "waozi/habits/links";
import { activeAccount, editSession, goHome, openPractice, snapshot } from "./state";
import {
  connectPracticeLinks,
  screen,
  configured,
  achievementSnapshot,
  frameAchievements,
  achievementAlertPreference,
  takePracticeAwardAlert
} from "./state";
import { AchievementAlert } from "./achievement-alert";
import { AchievementIcon } from "./achievement-icon";
import type { AchievementProgress } from "./achievements";
import { linkedRunner } from "./habits";
import { Home, PracticeProfile } from "./home";
import { homeBannerFrame } from "./banner";
import { PictureResults, Results } from "./results";
import {
  enterPicture,
  inPicture,
  pictureAvailable,
  picturePreference,
  syncPicture
} from "./picture-in-picture";
import { backgroundRunnerTime, syncBackgroundPlayback } from "./background-playback";
import { practiceFor } from "./registry";
import { t } from "./locale";
import {
  WhmRunner,
  whmBack,
  whmFrame,
  whmStart,
  whmCanPicture,
  whmDismissPicture
} from "./runners/whm";
import {
  MeditationRunner,
  meditationBack,
  meditationFrame,
  meditationStart,
  meditationCanPicture,
  meditationDismissPicture
} from "./runners/meditation";
import {
  PatternsRunner,
  patternsBack,
  patternsFrame,
  patternsStart,
  patternsCanPicture,
  patternsDismissPicture
} from "./runners/patterns";
import {
  SalutationRunner,
  salutationRunnerBack,
  salutationFrame,
  salutationStart,
  salutationCanPicture
} from "./runners/salutation";
import {
  TaiChiRunner,
  taichiBack,
  taiChiFrame,
  taiChiStart,
  taiChiCanPicture
} from "./runners/taichi";
import {
  AstralRunner,
  astralBack,
  astralFrame,
  astralStart,
  astralCanPicture,
  astralDismissPicture
} from "./runners/astral";
import {
  WorkoutRunner,
  workoutBack,
  workoutFrame,
  workoutStart,
  workoutCanPicture,
  workoutDismissPicture
} from "./runners/workout";
import { startTaiChiGrant, unlockFrame, taiChiOwned } from "./unlocks";
import { practiceReady } from "./downloads";
import { packsFrame, connectPackHost } from "./packs";
import { practiceUnlockContext } from "./state";
import { narrationFrame, narrationNotice } from "./narration";
import { Customize, closeCustomize, customizeFrame } from "./customize";
import { closeMusicSettings, MusicSettings } from "./music-settings";
import { musicLibraryFrame } from "./music-library";
import { musicNotice } from "./music";
import "./practice.css";

export const appearance = systemTheme();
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

interface RoundDraft {
  session: string;
  round: number;
  text: string;
}

const draft = signal<RoundDraft | undefined>(undefined);

function activityName(locale: number, activity: number): string {
  return activity >= 0 && activity < activityNames.length
    ? t(locale, activityNames[activity])
    : String(activity);
}

function roundSeconds(text: string): number {
  const value = integer(text);
  return text.length <= 3 && value > 0 ? value : NaN;
}

function targetFor(day: LinkDay): LinkTarget | undefined {
  const data = snapshot.value.data;
  if (data === undefined) {
    return undefined;
  }
  for (let i = 0; i < data.targets.length; i++) {
    if (data.targets[i].activity === day.activity) {
      return data.targets[i];
    }
  }
  return undefined;
}

function viewOf(target: LinkTarget): LinkView {
  return target.view === undefined ? "rounds" : target.view;
}

function summary(locale: number, day: LinkDay): string {
  const target = targetFor(day);
  if (target === undefined) {
    return "";
  }
  const view = viewOf(target);
  if (view === "repetitions") {
    const repetitions =
      day.details.repetitions > 0
        ? day.details.repetitions
        : day.rounds.length > 0
          ? day.rounds[0]
          : 1;
    return filled(t(locale, "results_repetitions"), repetitions);
  }
  if (view === "duration") {
    let seconds = day.details.duration_seconds;
    if (seconds <= 0) {
      for (let i = 0; i < day.rounds.length; i++) {
        seconds += day.rounds[i];
      }
    }
    return durationText(seconds);
  }
  return filled(t(locale, "results_rounds"), day.rounds.length);
}

function details(day: LinkDay): string {
  return day.details.version === 1 && day.details.title !== "" ? day.details.title : "";
}

function groups(): { target: LinkTarget; days: LinkDay[] }[] {
  const data = snapshot.value.data;
  if (data === undefined) {
    return [];
  }
  const result: { target: LinkTarget; days: LinkDay[] }[] = [];
  for (let i = 0; i < data.targets.length; i++) {
    const target = data.targets[i],
      days: LinkDay[] = [];
    for (let j = 0; j < data.days.length; j++) {
      if (data.days[j].activity === target.activity) {
        days.push(data.days[j]);
      }
    }
    if (days.length > 0) {
      result.push({ target, days });
    }
  }
  return result;
}

function beginRound(day: LinkDay, round: number): void {
  draft.value = {
    session: day.id,
    round,
    text: String(day.rounds[round])
  };
  focus("practice-round-" + day.id + "-" + String(round));
}

function setDraftText(value: string): boolean {
  const editing = draft.value;
  if (editing === undefined || value.length > 3) {
    return true;
  }
  for (let i = 0; i < value.length; i++) {
    const digit = value.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) {
      return true;
    }
  }
  draft.value = { session: editing.session, round: editing.round, text: value };
  return true;
}

function apply(day: LinkDay, rounds: number[], deleted: boolean): void {
  const data = snapshot.value.data,
    target = targetFor(day);
  if (data === undefined || target === undefined) {
    return;
  }
  editSession({
    base: data.revision,
    id: target.id,
    session_id: day.id,
    rounds,
    deleted
  });
}

function saveRound(day: LinkDay): void {
  const editing = draft.value;
  if (editing === undefined || editing.session !== day.id) {
    return;
  }
  const seconds = roundSeconds(editing.text);
  if (seconds !== seconds) {
    return;
  }
  const rounds: number[] = [];
  for (let i = 0; i < day.rounds.length; i++) {
    rounds.push(i === editing.round ? seconds : day.rounds[i]);
  }
  apply(day, rounds, false);
  draft.value = undefined;
}

function deleteRound(day: LinkDay, round: number): void {
  const rounds: number[] = [];
  for (let i = 0; i < day.rounds.length; i++) {
    if (i !== round) {
      rounds.push(day.rounds[i]);
    }
  }
  apply(day, rounds, rounds.length === 0);
  draft.value = undefined;
}

function deleteSession(day: LinkDay): void {
  apply(day, [], true);
  draft.value = undefined;
}

function editing(day: LinkDay, round: number): boolean {
  const editing = draft.value;
  return editing !== undefined && editing.session === day.id && editing.round === round;
}

function editingAny(): boolean {
  return draft.value !== undefined;
}

/** A launcher or voice shortcut may never replace an active session or its result. */
export function startExercise(key: string): boolean {
  if (screen.value === "runner" || screen.value === "results") {
    return false;
  }
  return practiceReady(key) && openRunner(key);
}

function openRunner(key: string): boolean {
  if (key === "whm") {
    whmStart();
  } else if (key === "meditation") {
    meditationStart();
  } else if (key === "patterns") {
    patternsStart();
  } else if (key === "sunsalutation") {
    salutationStart();
  } else if (key === "taichi") {
    taiChiStart();
  } else if (key === "astral_projection") {
    astralStart();
  } else if (key === "workout" || key === "workout-short" || key === "workout-custom") {
    workoutStart(key === "workout-short" ? 1 : key === "workout-custom" ? 2 : 0);
    key = "workout";
  } else {
    return false;
  }
  openPractice(key);
  return true;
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
    return whmFrame(time);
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
    return workoutFrame(time);
  }
  return false;
}

function History(props: { locale: () => number }) {
  const locale = props.locale;
  return (
    <div className="practice-history">
      <div className="practice-heading">
        <button id="practice-history-back" className="mui-text" onClick={goHome}>
          {t(locale(), "practice_back_home")}
        </button>
        <h1>{t(locale(), "practice_history_title")}</h1>
      </div>
      <p
        className="practice-muted"
        when={
          snapshot.value.status !== "ok" ||
          snapshot.value.data === undefined ||
          snapshot.value.data.days.length === 0
        }
      >
        {snapshot.value.status === "failed"
          ? t(locale(), "practice_links_unavailable")
          : t(locale(), "practice_links_empty")}
      </p>
      {groups().map((group) => (
        <section className="practice-group" key={group.target.id}>
          <h2>{activityName(locale(), group.target.activity)}</h2>
          {group.days.map((day) => (
            <section
              className="practice-session"
              id={"practice-session-" + day.id}
              key={day.id}
            >
              <div className="practice-heading">
                <p>
                  {dateText(day.local_date) +
                    " " +
                    clockText(localMinute(day.started_at) - 1)}
                </p>
                <p className="practice-summary">{summary(locale(), day)}</p>
                <button
                  id={"practice-delete-session-" + day.id}
                  className="mui-text"
                  when={!editingAny()}
                  onClick={() => deleteSession(day)}
                >
                  {t(locale(), "delete_button")}
                </button>
              </div>
              <p className="practice-details" when={details(day) !== ""}>
                {details(day)}
              </p>
              <div when={viewOf(group.target) === "rounds" && day.rounds.length > 0}>
                {day.rounds.map((seconds, index) => (
                  <div
                    className="practice-round"
                    id={"practice-round-" + day.id + "-" + String(index)}
                    key={String(index)}
                  >
                    <p>{filled(t(locale(), "session_round_label"), index + 1)}</p>
                    <p className="practice-summary" when={!editing(day, index)}>
                      {filled(t(locale(), "results_metric_seconds"), seconds)}
                    </p>
                    <div className="practice-actions" when={!editing(day, index)}>
                      <button
                        id={"practice-edit-round-" + day.id + "-" + String(index)}
                        className="mui-text"
                        when={!editingAny()}
                        onClick={() => beginRound(day, index)}
                      >
                        {t(locale(), "practice_edit_button")}
                      </button>
                      <button
                        id={"practice-delete-round-" + day.id + "-" + String(index)}
                        className="mui-text"
                        when={!editingAny()}
                        onClick={() => deleteRound(day, index)}
                      >
                        {t(locale(), "delete_button")}
                      </button>
                    </div>
                    <div className="practice-editor" when={editing(day, index)}>
                      <input
                        className="field"
                        type="text"
                        inputMode="numeric"
                        maxLength={3}
                        aria-label={filled(
                          t(locale(), "session_round_label"),
                          index + 1
                        )}
                        value={draft.value === undefined ? "" : draft.value.text}
                        onInput={setDraftText}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            draft.value = undefined;
                            return true;
                          }
                          if (event.key === "Enter") {
                            saveRound(day);
                            return true;
                          }
                          return false;
                        }}
                      />
                      <button
                        id={"practice-save-round-" + day.id + "-" + String(index)}
                        className="mui-filled"
                        disabled={
                          draft.value === undefined ||
                          roundSeconds(draft.value.text) !==
                            roundSeconds(draft.value.text)
                        }
                        onClick={() => saveRound(day)}
                      >
                        {t(locale(), "save_button")}
                      </button>
                      <button
                        className="mui-text"
                        onClick={() => {
                          draft.value = undefined;
                        }}
                      >
                        {t(locale(), "cancel_button")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </section>
      ))}
    </div>
  );
}

function onAndroid(): boolean {
  const system = appearance.result.value;
  return system.state === "ready" && system.theme.source === "android";
}

function runningSessionClose(): (() => void) | undefined {
  if (screen.value !== "runner") {
    return undefined;
  }
  const key = configured.value;
  if (key === "whm" && whmCanPicture()) {
    return whmDismissPicture;
  }
  if (key === "meditation" && meditationCanPicture()) {
    return meditationDismissPicture;
  }
  if (key === "patterns" && patternsCanPicture()) {
    return patternsDismissPicture;
  }
  if (
    (key === "sunsalutation" && salutationCanPicture()) ||
    (key === "taichi" && taiChiCanPicture())
  ) {
    return goHome;
  }
  if (key === "astral_projection" && astralCanPicture()) {
    return astralDismissPicture;
  }
  if (key === "workout" && workoutCanPicture()) {
    return workoutDismissPicture;
  }
  return undefined;
}

function pictureCloseAction(): (() => void) | undefined {
  return pictureAvailable(onAndroid()) && picturePreference()
    ? runningSessionClose()
    : undefined;
}

function pictureClose(): (() => void) | undefined {
  const close = pictureCloseAction();
  if (close === undefined) {
    return undefined;
  }
  const initiatingRunner = configured.value;
  return () => {
    if (screen.value === "runner" && configured.value === initiatingRunner) {
      close();
    }
  };
}

function minimizePractice(): void {
  const close = pictureClose();
  if (close !== undefined) {
    enterPicture(close);
  }
}

function Runner(props: { locale: () => number }) {
  if (configured.value === "whm") {
    return <WhmRunner locale={props.locale} />;
  }
  if (configured.value === "meditation") {
    return <MeditationRunner locale={props.locale} />;
  }
  if (configured.value === "patterns") {
    return <PatternsRunner locale={props.locale} />;
  }
  if (configured.value === "sunsalutation") {
    return <SalutationRunner locale={props.locale} />;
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

function workoutDark(): boolean {
  const system = appearance.result.value;
  return system.state === "ready" && system.theme.mode === "dark";
}

function earnedText(locale: number, achievement: AchievementProgress): string {
  if (!achievement.awarded) {
    return `${achievement.progress} / ${achievement.target}`;
  }
  return achievement.earned_day === 0
    ? t(locale, "achievement_earlier")
    : t(locale, "achievement_earned") + " · " + dateText(achievement.earned_day);
}

function Achievements(props: { locale: () => number }) {
  const locale = props.locale;
  return (
    <div className="practice-history">
      <div className="practice-heading">
        <button id="practice-achievements-back" className="mui-text" onClick={goHome}>
          {t(locale(), "achievement_back")}
        </button>
        <h1>{t(locale(), "achievements_title")}</h1>
      </div>
      <p
        className="practice-muted"
        role="status"
        when={achievementSnapshot.value.status === "unavailable"}
      >
        {t(locale(), "practice_links_unavailable")}
      </p>
      <p role="alert" when={achievementSnapshot.value.status === "failed"}>
        {t(locale(), "achievement_save_error")}
      </p>
      {(achievementSnapshot.value.data?.achievements ?? []).map((achievement) => (
        <article key={achievement.id} className="practice-achievement">
          <span>{AchievementIcon({ source: achievement.icon_source })}</span>
          <div>
            <h2 className="mui-h6">{achievement.title}</h2>
            <p>{achievement.description}</p>
            <p className="practice-muted">{earnedText(locale(), achievement)}</p>
          </div>
        </article>
      ))}
    </div>
  );
}

// Android Back and Escape use the same action as the visible control. The
// runtime has already dismissed an open select, popover or dialog first.
export function practiceBack(): boolean {
  if (screen.value === "home" || inPicture.value) {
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
  } else if (screen.value === "history" && editingAny()) {
    draft.value = undefined;
  } else {
    if (screen.value === "profile") {
      cancelAccount();
    }
    goHome();
  }
  return true;
}

export function App(props: {
  frame: () => boolean;
  locale: () => number;
  externalAchievementAlerts?: boolean;
}) {
  return (
    <main
      className={
        appearance.className() +
        (inPicture.value
          ? " practice practice-in-picture"
          : screen.value === "home"
            ? " practice practice-home-screen"
            : " practice")
      }
      style={appearance.style()}
      onKeyDown={(event) => event.key === "Escape" && practiceBack()}
      onFrame={(time) => {
        const themeChanged = appearance.frame(time);
        const dataChanged = props.frame();
        const achievementsChanged = frameAchievements(props.locale());
        const ownershipChanged = unlockFrame();
        const downloadsChanged = packsFrame();
        const musicChanged = musicLibraryFrame();
        const narrationChanged = narrationFrame(props.locale());
        if (screen.value !== "runner") {
          closeMusicSettings();
        }
        customizeFrame(
          time,
          appearance.result.value.state === "ready" &&
            appearance.result.value.theme.reducedMotion
        );
        const runnerTime = backgroundRunnerTime(time);
        const sessionChanged = runnerTime !== undefined && runnerFrame(runnerTime);
        const close = pictureClose();
        syncPicture(close !== undefined, close);
        if (onAndroid()) {
          const active =
            runningSessionClose() !== undefined
              ? practiceFor(configured.value)
              : undefined;
          syncBackgroundPlayback(
            active?.key,
            active === undefined ? "" : activityName(props.locale(), active.activity)
          );
        }
        const system = appearance.result.value;
        const bannerChanged = homeBannerFrame(
          time,
          system.state === "ready" && system.theme.reducedMotion,
          system.state === "ready" && system.theme.source === "android",
          screen.value === "home"
        );
        return (
          themeChanged ||
          dataChanged ||
          achievementsChanged ||
          ownershipChanged ||
          downloadsChanged ||
          musicChanged ||
          narrationChanged ||
          sessionChanged ||
          bannerChanged
        );
      }}
    >
      {inPicture.value ? (
        screen.value === "runner" ? (
          <Runner locale={props.locale} />
        ) : (
          <PictureResults
            locale={props.locale}
            activityName={(activity) => activityName(props.locale(), activity)}
          />
        )
      ) : (
        <div className="practice-full">
          {props.externalAchievementAlerts === true ? undefined : (
            <AchievementAlert
              locale={props.locale}
              enabled={achievementAlertPreference}
              scope={() => {
                const context = practiceUnlockContext();
                return context !== undefined && context.current() ? context.key : "";
              }}
              take={takePracticeAwardAlert}
            />
          )}
          <p
            className="practice-alert"
            role="status"
            when={narrationNotice.value !== ""}
          >
            {t(props.locale(), narrationNotice.value)}
          </p>
          <p
            className="practice-alert"
            role="status"
            when={
              musicNotice.value !== "" && musicNotice.value !== "practice_music_missing"
            }
          >
            {t(props.locale(), musicNotice.value)}
          </p>
          {screen.value === "home" ? (
            <Home
              locale={props.locale}
              onStart={openRunner}
              dark={workoutDark}
              reducedMotion={() => {
                const system = appearance.result.value;
                return system.state === "ready" && system.theme.reducedMotion;
              }}
            />
          ) : screen.value === "customize" ? (
            <Customize locale={props.locale} onStart={openRunner} />
          ) : screen.value === "profile" ? (
            <PracticeProfile locale={props.locale} android={onAndroid} />
          ) : screen.value === "history" ? (
            <History locale={props.locale} />
          ) : screen.value === "achievements" ? (
            <Achievements locale={props.locale} />
          ) : screen.value === "runner" ? (
            <div className="practice-full">
              <div
                className="practice-actions"
                when={pictureCloseAction() !== undefined}
              >
                <button
                  id="practice-minimize"
                  className="mui-text"
                  onClick={minimizePractice}
                >
                  {t(props.locale(), "session_minimize_button")}
                </button>
              </div>
              <Runner locale={props.locale} />
            </div>
          ) : (
            <Results locale={props.locale} />
          )}
          {screen.value === "runner" ? (
            <div>
              <MusicSettings practice={() => configured.value} locale={props.locale} />
            </div>
          ) : undefined}
        </div>
      )}
    </main>
  );
}
