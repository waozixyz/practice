import { matches } from "../picture-progress";
import { toast } from "../toast";
import { focus, signal, viewport } from "ziran";
import { Slider } from "ziran/mui/slider";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import { now } from "ziran/time/time";
import { filled } from "ziran/text/format";
import { setTextSetting, textSetting } from "../settings";
import { finishSession, goHome, practiceIsHosted, saveSession } from "../state";
import { t } from "../locale";
import { inPicture, PicturePractice, PictureRing } from "../picture-in-picture";
import { say, pauseNarration, resumeNarration, stopNarration } from "../narration";
import { sessionMusic } from "../music";
import {
  advancePlayback,
  astralCatalogue,
  astralCourse,
  clockText,
  cueAt,
  seekPlayback,
  type AstralCourse,
  type AstralPlayback,
  type AstralPractice
} from "./astral_rules";
import { AstralScene } from "./astral_scene";
import { PlaybackControls } from "./controls";
import { LessonCard } from "./lessons";
import { astralLessonArt } from "../content/lessons";
import "../practice.css";

// The astral projection runner: the card opens the choice of six guided
// lessons, each with its level and three short points; a second action
// starts the chosen one. The lesson shows a short instruction at its time
// while the recorded voice explains it in full, can be paused and moved
// along its timeline, and ends after its final quiet period. Only time
// actually played counts, and a session under a minute is not kept.
// Narration and background music come with the practice's downloadable
// packs.

const activity = 5;
// Short points per lesson, stored as numbered catalog keys.
const guidePoints = 3;

let practices: AstralPractice[] = [];
let practice: AstralPractice | undefined;
let course: AstralCourse | undefined;
let playback: AstralPlayback = { position: 0, practised: 0 };
let startedAt = 0;
let lastTime = 0;
let paused = false;
let finished = false;
let spoken = -1;

function narrate(): void {
  if (course === undefined) {
    return;
  }
  const cue = cueAt(course, elapsed());
  if (cue !== spoken) {
    spoken = cue;
    say("astral_projection", course.cues[cue].key);
  }
}

const paint = signal(0);
const choosing = signal(false);
const chosen = signal(0);
const contentError = signal(false);
const exitOpen = signal(false);

function repaint(): void {
  paint.value = paint.value + 1;
}

function chosenIndex(id: string): number {
  for (let index = 0; index < practices.length; index++) {
    if (practices[index].id === id) {
      return index;
    }
  }
  return 0;
}

/** The card always opens the choice; starting needs a second action. */
export function astralStart(): void {
  const catalogue = astralCatalogue();
  practices = catalogue === undefined ? [] : catalogue;
  contentError.value = catalogue === undefined;
  chosen.value = chosenIndex(textSetting("astral_practice", ""));
  practice = undefined;
  course = undefined;
  exitOpen.value = false;
  choosing.value = true;
  if (chosen.value > 0) focus("practice-astral-choice-start");
  repaint();
}

function begin(index: number): void {
  const selected = practices[index];
  const loaded = selected === undefined ? undefined : astralCourse(selected);
  if (selected === undefined || loaded === undefined) {
    contentError.value = true;
    return;
  }
  contentError.value = false;
  setTextSetting("astral_practice", selected.id);
  practice = selected;
  course = loaded;
  playback = { position: 0, practised: 0 };
  startedAt = now();
  lastTime = 0;
  paused = false;
  finished = false;
  choosing.value = false;
  spoken = -1;
  narrate();
  repaint();
}

function practisedSeconds(): number {
  return Math.floor(playback.practised / 1000);
}

function details(locale: () => number, seconds: number) {
  return {
    version: 1,
    duration_seconds: seconds,
    repetitions: 0,
    start_seconds: 0,
    end_seconds: 0,
    cycles: 0,
    item: practice === undefined ? "" : practice.id,
    title: practice === undefined ? "" : t(locale(), practice.titleKey)
  };
}

let language: () => number = () => 0;

// The lesson played to its end after a minute or more of practice is
// kept and the results show its time; a shorter one rests at its end until
// it is exited.
function astralFinish(): void {
  const seconds = practisedSeconds();
  finished = true;
  finishSession(activity, startedAt, [seconds], details(language, seconds), true);
}

export function astralCanPicture(): boolean {
  return (
    course !== undefined && !finished && !paused && !exitOpen.value && !choosing.value
  );
}

export function astralDismissPicture(): void {
  const seconds = practisedSeconds();
  if (seconds >= 60) {
    saveSession(activity, startedAt, [seconds], details(language, seconds));
  }
  goHome();
}

export function astralFrame(time: number): boolean {
  const held = paused || exitOpen.value || choosing.value;
  sessionMusic("astral_projection", course !== undefined && !finished, held);
  if (held) {
    pauseNarration();
  } else {
    resumeNarration();
  }
  if (course === undefined || finished || held) {
    lastTime = 0;
    return false;
  }
  if (lastTime === 0) {
    lastTime = time;
    return true;
  }
  const milliseconds = time - lastTime;
  lastTime = time;
  if (milliseconds <= 0) {
    return false;
  }
  const before = Math.floor(playback.position / 1000);
  const end = course.duration * 1000;
  const reached = playback.position < end;
  advancePlayback(playback, milliseconds, course.duration);
  narrate();
  if (reached && playback.position >= end && practisedSeconds() >= 60) {
    astralFinish();
    return true;
  }
  if (Math.floor(playback.position / 1000) !== before) {
    repaint();
    return true;
  }
  return false;
}

function seek(second: number): void {
  if (course !== undefined) {
    stopNarration();
    seekPlayback(playback, second, course.duration);
    spoken = -1;
    lastTime = 0;
    if (!paused) {
      narrate();
    }
    repaint();
  }
}

function seekCue(direction: number): void {
  if (course === undefined) {
    return;
  }
  const index = Math.max(0, cueAt(course, elapsed()) + direction);
  if (index < course.cues.length) {
    seek(course.cues[index].second);
  }
}

function pauseToggle(): void {
  paused = !paused;
  if (paused) {
    pauseNarration();
  } else {
    resumeNarration();
    narrate();
  }
  lastTime = 0;
  repaint();
}

function elapsed(): number {
  return Math.floor(playback.position / 1000);
}

function cueText(locale: () => number): string {
  if (course === undefined) {
    return "";
  }
  return t(locale(), course.cues[cueAt(course, elapsed())].key);
}

function timeText(): string {
  return course === undefined
    ? ""
    : clockText(elapsed()) + " / " + clockText(course.duration);
}

function minutesText(locale: () => number, seconds: number): string {
  return filled(t(locale(), "practice_home_minutes"), Math.round(seconds / 60));
}

function Guide(props: { locale: () => number; practice: AstralPractice }) {
  const points: string[] = [];
  for (let index = 1; index <= guidePoints; index++) {
    points.push(t(props.locale(), props.practice.guideKey + "_" + index));
  }
  return (
    <ul className="practice-guide">
      {points.map((text) => (
        <li>{text}</li>
      ))}
    </ul>
  );
}

function Choice(props: { locale: () => number; index: number }) {
  const locale = props.locale;
  const entry = practices[props.index];
  const open = chosen.value === props.index;
  return (
    <LessonCard
      id={"practice-astral-lesson-" + props.index}
      art={astralLessonArt(entry.id)}
      title={t(locale(), entry.titleKey)}
      detail={
        minutesText(locale, entry.duration) + " · " + t(locale(), entry.descriptionKey)
      }
      mark=""
      markLabel=""
      open={open}
      onSelect={() => {
        chosen.value = props.index;
        focus("practice-astral-choice-start");
      }}
      body={open ? (
        <div style="display:flex;flex-direction:column;gap:10px;width:100%;">
          <button
            id="practice-astral-choice-start"
            className="mui-filled"
            style="width:100%;"
            onClick={() => begin(props.index)}
          >
            {t(locale(), "practice_start_button")}
          </button>
          <Guide locale={locale} practice={entry} />
        </div>
      ) : null}
    />
  );
}

export function astralBack(): void {
  if (course === undefined) {
    goHome();
  } else {
    exitOpen.value = !exitOpen.value;
  }
}

export function AstralRunner(props: { locale: () => number }) {
  const locale = props.locale;
  language = locale;
  paint.value; // The runner repaints each second the lesson moves on.
  if (inPicture.value) {
    const title = t(locale(), "exercise_astral_projection");
    const total = course?.duration ?? 1;
    return (
      <PicturePractice
        title={title}
        picture={
          <PictureRing
            label={title}
            value={() => (100 * elapsed()) / total}
            text={timeText}
          />
        }
      />
    );
  }
  // Reserve the toolbar, two lines of guidance, timeline and controls. The
  // hosted view also has Breeze navigation below the runner.
  const size = viewport();
  const free = Math.max(120, size.height - 332 - (practiceIsHosted() ? 72 : 0));
  const width = Math.max(1, Math.min(820, size.width - 32, Math.floor(free * 1.8)));
  const height = Math.min(free, Math.round(width * 0.65));
  const indices: number[] = [];
  for (let index = 0; index < practices.length; index++) {
    indices.push(index);
  }
  return (
    <div
      className="practice-runner"
      style={course ? "padding-top:" + Math.floor((free - height) / 2) + "px;" : ""}
    >
      <h2 className="practice-pose">
        {practice === undefined
          ? t(locale(), "exercise_astral_projection")
          : t(locale(), practice.titleKey)}
      </h2>
      {practice !== undefined && course !== undefined ? (
        <AstralScene
          width={width}
          height={height}
          lesson={practice.id}
          cue={cueAt(course, elapsed())}
          milliseconds={() => playback.position}
        />
      ) : undefined}
      <p className="practice-hint" when={course !== undefined}>
        {cueText(locale)}
      </p>
      <div
        className="practice-progress"
        style={"align-self:center;text-align:center;width:" + width + "px;"}
        when={course !== undefined}
      >
        <Slider
          id="practice-astral-timeline"
          label={() => t(locale(), "exercise_astral_projection")}
          min={0}
          max={course === undefined ? 1 : course.duration}
          step={1}
          value={() => elapsed()}
          valueText={timeText}
          onChange={(value) => seek(Number(value))}
        />
        <p className="practice-meta">{timeText()}</p>
      </div>
      {course !== undefined ? (
        <PlaybackControls
          locale={locale()}
          previousId="practice-astral-back"
          pauseId="practice-astral-pause"
          nextId="practice-astral-skip"
          paused={paused}
          previous={() => seekCue(-1)}
          toggle={pauseToggle}
          next={() => seekCue(1)}
          disablePrevious={elapsed() === 0}
          disableNext={cueAt(course, elapsed()) + 1 >= course.cues.length}
        />
      ) : undefined}
      {choosing.value ? (
        <Dialog
          id="practice-astral-choice-dialog"
          open={() => choosing.value}
          label={() => t(locale(), "astral_choose_lesson")}
          width={() => Math.min(520, viewport().width - 32)}
          closeLabel={() => t(locale(), "close_button")}
          scrollable
          onCancel={() => {
            choosing.value = false;
            goHome();
          }}
        >
          <h2>{t(locale(), "astral_choose_lesson")}</h2>
          {toast("practice-astral-content", () =>
            contentError.value ? t(locale(), "astral_content_unavailable") : ""
          )}
          <DialogBody>
            <div className="lesson-list">
              {indices.map((index) => (
                <Choice locale={locale} index={index} />
              ))}
            </div>
          </DialogBody>
        </Dialog>
      ) : undefined}
      {exitOpen.value ? (
        <Dialog
          id="practice-astral-exit-dialog"
          open={() => exitOpen.value}
          label={() => t(locale(), "exit_session_title")}
          width={() => Math.min(360, viewport().width - 32)}
          onCancel={() => {
            exitOpen.value = false;
          }}
        >
          <h2>{t(locale(), "exit_session_title")}</h2>
          <p>
            {practisedSeconds() >= 60
              ? t(locale(), "meditation_save_elapsed_message")
              : t(locale(), "meditation_under_minute_exit_message")}
          </p>
          <div className="practice-dialog-actions">
            <button
              id="practice-astral-exit-save"
              className="mui-filled"
              when={practisedSeconds() >= 60}
              onClick={() => {
                exitOpen.value = false;
                const seconds = practisedSeconds();
                saveSession(activity, startedAt, [seconds], details(locale, seconds));
                goHome();
              }}
            >
              {t(locale(), "save_button")}
            </button>
            <button
              id="practice-astral-exit-discard"
              className="mui-tonal"
              onClick={() => {
                exitOpen.value = false;
                goHome();
              }}
            >
              {t(locale(), practisedSeconds() >= 60 ? "discard_button" : "exit_button")}
            </button>
            <button
              id="practice-astral-exit-cancel"
              className="mui-text"
              onClick={() => {
                exitOpen.value = false;
              }}
            >
              {t(locale(), "cancel_button")}
            </button>
          </div>
        </Dialog>
      ) : undefined}
    </div>
  );
}

export function astralProgress() {
  return course && practice && !choosing.value ? { id: practice.id, playback, startedAt } : undefined;
}

export function astralPause() {
  if (astralCanPicture()) pauseToggle();
}

export function astralResume() {
  if (paused && course !== undefined && !choosing.value) pauseToggle();
}

export function astralRestore(data: unknown) {
  if (!matches(data, { id: "", playback, startedAt })) return;
  const selected = practices.find((item) => item.id === data.id);
  if (!selected || data.playback.position < 0 || data.playback.position > selected.duration * 1000) return;
  const loaded = astralCourse(selected);
  if (!loaded) return;
  practice = selected;
  course = loaded;
  playback = data.playback;
  startedAt = data.startedAt;
  lastTime = 0;
  finished = false;
  paused = true;
  spoken = -1;
  choosing.value = false;
  repaint();
}
