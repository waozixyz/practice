import { signal } from "ziran";
import { viewport } from "ziran";
import { CircularProgress } from "ziran/mui/circular-progress";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { now } from "ziran/time/time";
import { durationText } from "ziran/time/duration";
import { filled } from "ziran/text/format";
import {
  numberSetting,
  setNumberSetting,
  setTextSetting,
  textSetting
} from "../settings";
import { finishSession, goHome } from "../state";
import { t } from "../locale";
import {
  courseString,
  itemCapacity,
  taiChiCourse,
  type Course,
  type CourseItem
} from "./taichi_course";
import {
  advance,
  cueAt,
  itemToPlay,
  lessonProgress,
  nextStepTime,
  progressText,
  readProgress,
  seek,
  subtitleAt,
  timelineFor,
  type Playback,
  type Timeline
} from "./taichi_rules";
import "../practice.css";

// The Tai Chi runner: the original course of modules, lessons and their
// demo, breakdown and follow-along items, each played on the original
// timeline with its step words or movement names, and the Back, Pause and
// Skip controls of the original movement view. An item played to its end
// counts as practised and is recorded for the Tai Chi habit; exiting keeps
// nothing, like the original exit prompt.

const activity = 4;

let course: Course | undefined;
let done: boolean[] = [];
let chosen = -1;
let playing = -1;
let timeline: Timeline | undefined;
let playback: Playback = { time: 0, practised: 0 };
let startedAt = 0;
let lastTime = 0;
let paused = false;
let finished = false;
let language: () => number = () => 0;

const paint = signal(0);
const courseOpen = signal(false);
const selectedLesson = signal(-1);
const exitOpen = signal(false);

function lessonOf(item: number): number {
  if (course === undefined) {
    return -1;
  }
  for (let index = 0; index < course.lessons.length; index++) {
    const lesson = course.lessons[index];
    if (item >= lesson.itemFirst && item < lesson.itemFirst + lesson.itemCount) {
      return index;
    }
  }
  return -1;
}

function repaint(): void {
  paint.value = paint.value + 1;
}

export function taiChiStart(): void {
  course = taiChiCourse();
  done = readProgress(textSetting("taichi_progress", ""));
  chosen = numberSetting("taichi_item", -1, -1, itemCapacity - 1);
  playing = -1;
  timeline = undefined;
  paused = false;
  finished = false;
  exitOpen.value = false;
  courseOpen.value = course !== undefined;
  selectedLesson.value =
    course === undefined ? -1 : lessonOf(itemToPlay(course, done, chosen));
  repaint();
}

/** "3 of 23 lessons practised" for the home card; empty without a course. */
export function taiChiProgressLine(locale: number): string {
  const loaded = taiChiCourse();
  if (loaded === undefined) {
    return "";
  }
  const progress = lessonProgress(
    loaded,
    readProgress(textSetting("taichi_progress", ""))
  );
  return filled(t(locale, "tai_chi_progress"), progress[0], progress[1]);
}

function play(index: number): void {
  if (course === undefined || index < 0 || index >= course.items.length) {
    return;
  }
  const built = timelineFor(course, course.items[index]);
  if (built === undefined) {
    return;
  }
  chosen = index;
  setNumberSetting("taichi_item", index, -1, itemCapacity - 1);
  playing = index;
  timeline = built;
  playback = { time: 0, practised: 0 };
  startedAt = now();
  lastTime = 0;
  paused = false;
  finished = false;
  courseOpen.value = false;
  repaint();
}

function playingItem(): CourseItem | undefined {
  return course === undefined || playing < 0 ? undefined : course.items[playing];
}

function taiChiFinish(): void {
  const item = playingItem();
  if (course === undefined || item === undefined) {
    return;
  }
  finished = true;
  const seconds = Math.max(1, Math.floor(playback.practised + 0.5));
  done[playing] = true;
  setTextSetting("taichi_progress", progressText(done));
  // The course suggests the next item not yet done.
  chosen = -1;
  setNumberSetting("taichi_item", -1, -1, itemCapacity - 1);
  const key = courseString(course, item.title);
  const details = {
    version: 1,
    duration_seconds: seconds,
    repetitions: 0,
    start_seconds: 0,
    end_seconds: 0,
    cycles: 0,
    item: key,
    title: t(language(), key)
  };
  finishSession(activity, startedAt, [seconds], details, true);
}

export function taiChiFrame(time: number): boolean {
  if (timeline === undefined || finished || paused || exitOpen.value) {
    return false;
  }
  if (lastTime === 0) {
    lastTime = time;
    return true;
  }
  const seconds = (time - lastTime) / 1000;
  lastTime = time;
  if (seconds <= 0) {
    return false;
  }
  if (advance(playback, timeline, seconds)) {
    taiChiFinish();
  }
  repaint();
  return true;
}

function stepBack(): void {
  if (timeline !== undefined && playback.time > 0) {
    seek(playback, timeline, nextStepTime(timeline, playback.time, false));
    repaint();
  }
}

function stepForward(): void {
  if (timeline !== undefined) {
    seek(playback, timeline, nextStepTime(timeline, playback.time, true));
    repaint();
  }
}

function pauseToggle(): void {
  paused = !paused;
  lastTime = 0;
  repaint();
}

function itemTitle(locale: () => number, item: CourseItem): string {
  return course === undefined ? "" : t(locale(), courseString(course, item.title));
}

// "Breakdown · 1:08", or the duration alone for an item without versions.
function itemDetail(locale: () => number, item: CourseItem): string {
  const duration = durationText(Math.floor(item.duration + 0.5));
  if (course === undefined || item.version < 0) {
    return duration;
  }
  return t(locale(), courseString(course, item.version)) + " · " + duration;
}

// The lesson's subtitle and its first item's detail, when it has one.
function lessonMeta(locale: () => number, subtitle: number, first: CourseItem): string {
  const detail = itemDetail(locale, first);
  if (course === undefined || subtitle < 0) {
    return detail;
  }
  const text = t(locale(), courseString(course, subtitle));
  return text === "" ? detail : text + " · " + detail;
}

function cueText(locale: () => number): string {
  const item = playingItem();
  if (course === undefined || item === undefined || timeline === undefined) {
    return "";
  }
  const cue = cueAt(course, item, timeline, playback.time);
  return cue < 0 ? "" : t(locale(), courseString(course, cue));
}

function subtitleText(locale: () => number): string {
  const item = playingItem();
  if (course === undefined || item === undefined) {
    return "";
  }
  const subtitle = subtitleAt(course, item, playback.time);
  return subtitle < 0 ? "" : t(locale(), courseString(course, subtitle));
}

function progressValue(): number {
  if (timeline === undefined || timeline.duration <= 0) {
    return 0;
  }
  return (playback.time / timeline.duration) * 100;
}

function clockText(): string {
  if (timeline === undefined) {
    return "";
  }
  return (
    durationText(Math.floor(playback.time)) +
    " / " +
    durationText(Math.floor(timeline.duration + 0.5))
  );
}

function ItemRow(props: { locale: () => number; index: number; next: number }) {
  const locale = props.locale;
  if (course === undefined) {
    return null;
  }
  const item = course.items[props.index];
  const mark = done[props.index] ? "✓ " : "";
  return (
    <button
      id={"practice-taichi-item-" + props.index}
      className={
        props.index === props.next
          ? "mui-tonal practice-item"
          : "mui-text practice-item"
      }
      onClick={() => play(props.index)}
    >
      {mark + itemTitle(locale, item) + " · " + itemDetail(locale, item)}
    </button>
  );
}

function LessonRow(props: { locale: () => number; index: number; next: number }) {
  const locale = props.locale;
  if (course === undefined) {
    return null;
  }
  const lesson = course.lessons[props.index];
  const first = course.items[lesson.itemFirst];
  const open = selectedLesson.value === props.index;
  const items: number[] = [];
  for (
    let index = lesson.itemFirst;
    index < lesson.itemFirst + lesson.itemCount;
    index++
  ) {
    items.push(index);
  }
  const summary = lesson.summary < 0 ? lesson.subtitle : lesson.summary;
  return (
    <section className="practice-lesson" key={"lesson-" + props.index}>
      <button
        id={"practice-taichi-lesson-" + props.index}
        className="mui-text practice-lesson-title"
        aria-expanded={open}
        onClick={() => {
          selectedLesson.value = open ? -1 : props.index;
        }}
      >
        {(done[lesson.itemFirst] ? "✓ " : "") +
          t(locale(), courseString(course, lesson.title))}
      </button>
      <p className="practice-meta">{lessonMeta(locale, lesson.subtitle, first)}</p>
      <p className="practice-muted" when={open && summary >= 0}>
        {t(locale(), courseString(course, summary))}
      </p>
      {open
        ? items.map((index) => (
            <ItemRow locale={locale} index={index} next={props.next} />
          ))
        : null}
    </section>
  );
}

function courseProgress(locale: () => number): string {
  if (course === undefined) {
    return "";
  }
  const progress = lessonProgress(course, done);
  return filled(t(locale(), "tai_chi_progress"), progress[0], progress[1]);
}

function CourseList(props: { locale: () => number }) {
  const locale = props.locale;
  if (course === undefined) {
    return null;
  }
  const loaded = course;
  const next = itemToPlay(loaded, done, chosen);
  return (
    <div className="practice-course">
      {loaded.modules.map((module, moduleIndex) => {
        const lessons: number[] = [];
        for (
          let index = module.lessonFirst;
          index < module.lessonFirst + module.lessonCount;
          index++
        ) {
          lessons.push(index);
        }
        return (
          <section className="practice-group" key={"module-" + moduleIndex}>
            <h2>{t(locale(), courseString(loaded, module.title))}</h2>
            {lessons.map((index) => (
              <LessonRow locale={locale} index={index} next={next} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function TaiChiRunner(props: { locale: () => number }) {
  const locale = props.locale;
  language = locale;
  paint.value; // The runner repaints when playback advances.
  const item = playingItem();
  if (course === undefined) {
    return (
      <div className="practice-runner">
        <div className="practice-heading">
          <button id="practice-taichi-home" className="mui-text" onClick={goHome}>
            {t(locale(), "back_button")}
          </button>
        </div>
        <p className="practice-alert">{t(locale(), "tai_chi_course_unavailable")}</p>
      </div>
    );
  }
  return (
    <div className="practice-runner">
      <div className="practice-heading">
        <button
          id="practice-taichi-exit"
          className="mui-text"
          onClick={() => {
            if (item === undefined) {
              goHome();
            } else {
              exitOpen.value = true;
            }
          }}
        >
          {t(locale(), "back_button")}
        </button>
      </div>
      <p className="practice-round-label">{subtitleText(locale)}</p>
      <h2 className="practice-pose">
        {item === undefined ? t(locale(), "exercise_tai_chi") : itemTitle(locale, item)}
      </h2>
      <div className="practice-circle" when={item !== undefined}>
        <CircularProgress
          id="practice-taichi-circle"
          label={() => t(locale(), "exercise_tai_chi")}
          value={progressValue}
          size={() => Math.min(300, viewport().width - 64)}
          thickness={10}
          track
          valueText={clockText}
        />
      </div>
      <p className="practice-hint">{cueText(locale)}</p>
      <div className="practice-actions" when={item !== undefined}>
        <button
          id="practice-taichi-back"
          className="mui-tonal"
          disabled={playback.time <= 0}
          onClick={stepBack}
        >
          {t(locale(), "back_button")}
        </button>
        <button id="practice-taichi-pause" className="mui-tonal" onClick={pauseToggle}>
          {paused
            ? t(locale(), "patterns_resume_button")
            : t(locale(), "patterns_pause_button")}
        </button>
        <button id="practice-taichi-skip" className="mui-tonal" onClick={stepForward}>
          {t(locale(), "skip_button")}
        </button>
      </div>
      <Dialog
        id="practice-taichi-course-dialog"
        open={() => courseOpen.value}
        label={() => t(locale(), "tai_chi_course_title")}
        width={() => Math.min(520, viewport().width - 32)}
        scrollable
        onCancel={() => {
          courseOpen.value = false;
          goHome();
        }}
      >
        <h2>{t(locale(), "tai_chi_course_title")}</h2>
        <p className="practice-meta">{courseProgress(locale)}</p>
        <DialogBody>
          <CourseList locale={locale} />
        </DialogBody>
        <DialogActions>
          <button
            id="practice-taichi-course-close"
            className="mui-text"
            onClick={() => {
              courseOpen.value = false;
              goHome();
            }}
          >
            {t(locale(), "close_button")}
          </button>
        </DialogActions>
      </Dialog>
      <Dialog
        id="practice-taichi-exit-dialog"
        open={() => exitOpen.value}
        label={() => t(locale(), "exit_session_title")}
        width={() => Math.min(360, viewport().width - 32)}
        onCancel={() => {
          exitOpen.value = false;
        }}
      >
        <h2>{t(locale(), "exit_session_title")}</h2>
        <p>{t(locale(), "all_progress_lost_message")}</p>
        <div className="practice-dialog-actions">
          <button
            id="practice-taichi-exit-exit"
            className="mui-filled mui-error"
            onClick={() => {
              exitOpen.value = false;
              goHome();
            }}
          >
            {t(locale(), "exit_button")}
          </button>
          <button
            id="practice-taichi-exit-cancel"
            className="mui-text"
            onClick={() => {
              exitOpen.value = false;
            }}
          >
            {t(locale(), "cancel_button")}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
