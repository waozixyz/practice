import { matches } from "../picture-progress";
import { figureCharacter } from "../appearance";
import { signal } from "ziran";
import { viewport } from "ziran";
import { LinearProgress } from "ziran/mui/linear-progress";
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
import {
  finishSession,
  goHome,
  practiceIsHosted,
  practiceUnlockContext
} from "../state";
import { t } from "../locale";
import { inPicture, PicturePractice, pictureSize } from "../picture-in-picture";
import { say, pauseNarration, resumeNarration, stopNarration } from "../narration";
import { sessionMusic } from "../music";
import {
  buyTaiChi,
  refreshUnlocks,
  showTaiChiOffer,
  taiChiOwned,
  taiChiShownOwned,
  taiChiShownPrice,
  taiChiPrice,
  unlockBusy,
  unlockNotice
} from "../unlocks";
import { downloadPack, packBusy, packStatus, markPackUnreadable } from "../packs";
import type { PackReadOperation } from "../pack-cache";
import { FigureScene } from "./scene";
import { frameCamera, mirrorAbout, stageView } from "./framing";
import {
  courseString,
  itemCapacity,
  openTaiChiCourse,
  readTaiChiCourse,
  taiChiCourse,
  taiChiCoursePack,
  taiChiOutline,
  type Course,
  type CourseItem,
  type TaiChiCourse
} from "./taichi_course";
import {
  advance,
  itemToPlay,
  lessonProgress,
  movementTitle,
  progressText,
  readProgress,
  seek,
  subtitleAt,
  type Playback
} from "./taichi_rules";
import { toast } from "../toast";
import { PlaybackControls, bindingFrames } from "./controls";
import { LessonCard, LessonItem, Segments, type LessonMark } from "./lessons";
import { taiChiLessonArt } from "../content/lessons";
import { figureModel, type FigureFrame } from "./figure";
import "../practice.css";

// The Tai Chi runner: the original course of modules, lessons and their
// demo, breakdown and follow-along items, each played on the original
// timeline with its step words or movement names, and the Back, Pause and
// Skip controls of the original movement view. The 3D figure plays the
// item from the chosen camera view. An item played to its end
// counts as practised and is recorded for the Tai Chi habit; exiting keeps
// nothing, like the original exit prompt.

const activity = 4;

const viewKeys = [
  "tai_chi_view_front",
  "tai_chi_view_back",
  "tai_chi_view_side",
  "tai_chi_view_angled"
];

let course: Course | undefined;
let natives: TaiChiCourse | undefined;
let done: boolean[] = [];
let chosen = -1;
let playing = -1;
let playback: Playback = { time: 0, practised: 0, duration: 0 };
let startedAt = 0;
let lastTime = 0;
let paused = false;
let spoken = -1;

function narrate(): void {
  const currentCourse = course;
  const currentNative = natives;
  if (currentCourse === undefined || currentNative === undefined || playing < 0) {
    return;
  }
  const cue = currentNative.cue(playback.time);
  if (cue !== spoken) {
    spoken = cue;
    if (cue >= 0) {
      say(
        "taichi",
        courseString(currentCourse, cue),
        0,
        "",
        currentNative.free(playing)
      );
    } else {
      stopNarration();
    }
  }
}

let finished = false;
let language: () => number = () => 0;

const paint = signal(0);
const courseOpen = signal(false);
const selectedLesson = signal(-1);
const exitOpen = signal(false);
const view = signal(0);
const character = signal(0);
const unlockOpen = signal(false);
const playError = signal(false);
let lockedItem = -1;
let readingCourse: PackReadOperation | undefined;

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
  recovering = undefined;
  readingCourse?.cancel();
  readingCourse = undefined;
  refreshUnlocks();
  natives = taiChiCourse();
  course = taiChiOutline();
  done = readProgress(textSetting("taichi_progress", ""));
  chosen = numberSetting("taichi_item", -1, -1, itemCapacity - 1);
  view.value = numberSetting("taichi_view", 0, 0, viewKeys.length - 1);
  character.value = figureCharacter("taichi");
  playing = -1;
  paused = false;
  finished = false;
  exitOpen.value = false;
  unlockOpen.value = false;
  playError.value = false;
  lockedItem = -1;
  courseOpen.value = course !== undefined;
  selectedLesson.value =
    course === undefined ? -1 : lessonOf(itemToPlay(course, done, chosen));
  repaint();
}

/** "3 of 23 lessons practised" for the home card; empty without a course. */
export function taiChiProgressLine(locale: number): string {
  const loaded = taiChiOutline();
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
  if (
    course === undefined ||
    natives === undefined ||
    index < 0 ||
    index >= course.items.length
  ) {
    return;
  }
  if (!natives.free(index)) {
    lockedItem = index;
    courseOpen.value = false;
    unlockOpen.value = true;
    showTaiChiOffer();
    refreshUnlocks();
    return;
  }
  startItem(index, natives, false);
}

function startItem(index: number, source: TaiChiCourse, owned: boolean): void {
  const duration = source.play(index, owned);
  if (duration < 0) {
    playError.value = true;
    return;
  }
  natives = source;
  course = source.outline();
  playError.value = false;
  chosen = index;
  setNumberSetting("taichi_item", index, -1, itemCapacity - 1);
  playing = index;
  playback = { time: 0, practised: 0, duration: duration };
  startedAt = now();
  lastTime = 0;
  paused = false;
  finished = false;
  courseOpen.value = false;
  spoken = -1;
  const draft = recovering;
  recovering = undefined;
  if (draft && draft.playing === index && draft.playback.duration === duration) {
    playback = draft.playback;
    startedAt = draft.startedAt;
    paused = true;
  } else {
    narrate();
  }
  repaint();
}

function closeUnlock(): void {
  recovering = undefined;
  readingCourse?.cancel();
  readingCourse = undefined;
  lockedItem = -1;
  unlockOpen.value = false;
  courseOpen.value = true;
}

function preparePaidItem(): boolean {
  const pack = taiChiCoursePack();
  if (!taiChiOwned.value || pack === undefined || packStatus(pack) !== "installed") {
    readingCourse?.cancel();
    readingCourse = undefined;
    return false;
  }
  readingCourse = readingCourse ?? readTaiChiCourse();
  const result = readingCourse?.poll();
  if (result === undefined || result.state === "pending") {
    return false;
  }
  readingCourse = undefined;
  const full = result.state === "ready" ? openTaiChiCourse(result.archive) : undefined;
  if (full === undefined) {
    markPackUnreadable(pack);
    return true;
  }
  unlockOpen.value = false;
  const item = lockedItem;
  lockedItem = -1;
  startItem(item, full, true);
  return true;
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

export function taiChiCanPicture(): boolean {
  return (
    playing >= 0 &&
    !finished &&
    !paused &&
    !exitOpen.value &&
    !courseOpen.value &&
    !unlockOpen.value
  );
}

export function taiChiFrame(time: number): boolean {
  if (playing >= 0 && natives?.free(playing) === false && !taiChiOwned.value) {
    stopNarration();
    taiChiStart();
    return true;
  }
  const held = paused || exitOpen.value || courseOpen.value || unlockOpen.value;
  sessionMusic("taichi", playing >= 0 && !finished, held);
  if (held) {
    pauseNarration();
  } else {
    resumeNarration();
  }
  if (unlockOpen.value && lockedItem >= 0) {
    lastTime = 0;
    return preparePaidItem();
  }
  if (playing < 0 || finished || held) {
    lastTime = 0;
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
  const clock = Math.floor(playback.time);
  const cue = cueKey();
  const subtitle = subtitleKey();
  const previousDisabled = playback.time <= 0;
  if (advance(playback, seconds)) {
    taiChiFinish();
  } else {
    narrate();
  }
  repaint();
  return (
    finished ||
    (inPicture.value
      ? Math.floor(playback.time) !== clock
      : cueKey() !== cue ||
        subtitleKey() !== subtitle ||
        playback.time <= 0 !== previousDisabled)
  );
}

function seekStep(forward: boolean): void {
  if (natives === undefined || playing < 0 || (!forward && playback.time <= 0)) {
    return;
  }
  seek(playback, natives.nextStep(playback.time, forward));
  lastTime = 0;
  spoken = -1;
  stopNarration();
  if (!paused) {
    narrate();
  }
  repaint();
}

function chooseView(value: number): void {
  view.value = value;
  setNumberSetting("taichi_view", value, 0, viewKeys.length - 1);
  repaint();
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

function itemTitle(locale: () => number, item: CourseItem): string {
  return course === undefined ? "" : t(locale(), courseString(course, item.title));
}

// "Breakdown · 1:08", or the duration alone for an item without versions.
function itemDetail(locale: () => number, item: CourseItem): string {
  // A lesson that still needs the course has no timeline to measure.
  const seconds = Math.floor(item.duration + 0.5);
  const duration = seconds > 0 ? durationText(seconds) : "";
  if (course === undefined || item.version < 0) {
    return duration;
  }
  const version = t(locale(), courseString(course, item.version));
  return duration === "" ? version : version + " · " + duration;
}

// The lesson's subtitle and its first item's detail, when it has one.
function lessonMeta(locale: () => number, subtitle: number, first: CourseItem): string {
  const detail = itemDetail(locale, first);
  if (course === undefined || subtitle < 0) {
    return detail;
  }
  const text = t(locale(), courseString(course, subtitle));
  if (text === "") {
    return detail;
  }
  return detail === "" ? text : text + " · " + detail;
}

// The words on screen: the current step's in an item taught step by step,
// else the movement's name, since steps at the form's tempo pass too
// quickly to read.
function cueKey(): number {
  const item = playingItem();
  if (course === undefined || natives === undefined || item === undefined) return -1;
  return item.stepWords
    ? natives.cue(playback.time)
    : movementTitle(course, item, playback.time);
}

function cueText(locale: () => number): string {
  const cue = cueKey();
  return cue < 0 || course === undefined ? "" : t(locale(), courseString(course, cue));
}

function subtitleKey(): number {
  const item = playingItem();
  return course === undefined || item === undefined
    ? -1
    : subtitleAt(course, item, playback.time);
}

function subtitleText(locale: () => number): string {
  const subtitle = subtitleKey();
  return subtitle < 0 || course === undefined
    ? ""
    : t(locale(), courseString(course, subtitle));
}

function withAmount(template: string, units: number): string {
  for (let i = 0; i + 1 < template.length; i++) {
    if (template.charCodeAt(i) === 37 && template.charCodeAt(i + 1) === 115) {
      return template.slice(0, i) + String(units / 1000000) + template.slice(i + 2);
    }
  }
  return template;
}

// 100 Dew until the node answers; during an offer, the regular price beside it.
function unlockPriceText(locale: number): string {
  const shown = taiChiShownPrice();
  const text = withAmount(t(locale, "practice_unlock_button"), shown.units);
  return shown.regularUnits > shown.units
    ? text + " · " + withAmount(t(locale, "practice_unlock_regular"), shown.regularUnits)
    : text;
}

function coursePackStatus(): string {
  const pack = taiChiCoursePack();
  return pack === undefined ? "failed" : packStatus(pack);
}

// What happened to an unlock or its download, for the toast.
function unlockStatus(locale: number): string {
  if (!unlockOpen.value) {
    return "";
  }
  if (taiChiShownOwned.value) {
    const status = coursePackStatus();
    return status === "pending" || status === "installed"
      ? ""
      : t(locale, "practice_pack_" + status);
  }
  if (unlockBusy.value) {
    return t(locale, "practice_unlock_busy");
  }
  return unlockNotice.value === "" ? "" : t(locale, unlockNotice.value);
}

// What unlocking means here, or what it needs first.
function unlockMessage(locale: number): string {
  if (taiChiShownOwned.value) {
    return "";
  }
  return t(
    locale,
    practiceUnlockContext() === undefined
      ? "practice_unlock_account"
      : "tai_chi_unlock_message"
  );
}

function progressValue(): number {
  if (playback.duration <= 0) {
    return 0;
  }
  return (playback.time / playback.duration) * 100;
}

function clockText(): string {
  return (
    durationText(Math.floor(playback.time)) +
    " / " +
    durationText(Math.floor(playback.duration + 0.5))
  );
}

// The session keeps its title, views, guide line and controls on screen
// together, so the figure takes the height that remains below a host's
// navigation bar.
const sessionChrome = 372;
const hostNavigation = 72;

function figureHeight(): number {
  if (inPicture.value) {
    return pictureSize();
  }
  const screen = viewport();
  const widest = Math.floor(Math.min(360, screen.width - 32) * 1.2);
  const free =
    screen.height - sessionChrome - (practiceIsHosted() ? hostNavigation : 0);
  return Math.max(180, Math.min(widest, free));
}

function figureWidth(): number {
  return Math.floor(figureHeight() / 1.2);
}

let frameKey = "";
let frame: FigureFrame | undefined;

// The figure's pose and camera at the playing moment, solved once for the
// model and the camera that read it.
function figureFrame(): FigureFrame | undefined {
  const source = natives;
  if (paint.value < 0 || source === undefined || playing < 0) {
    return undefined;
  }
  const width = figureWidth();
  const height = figureHeight();
  const key =
    paint.value +
    ":" +
    playback.time +
    ":" +
    character.value +
    ":" +
    view.value +
    ":" +
    width +
    ":" +
    height;
  if (key !== frameKey) {
    frameKey = key;
    const record = source.vrmFrame(
      playback.time,
      character.value,
      view.value,
      width,
      height
    );
    if (record === undefined) {
      frame = undefined;
    } else {
      const camera = frameCamera(
        stageView(view.value, record.bounds, record.facing, width / height),
        height
      );
      const next: FigureFrame = {
        pose: record.pose,
        position: record.position,
        rotation: record.rotation,
        scale: record.scale,
        camera
      };
      if (view.value === 0) {
        // Seen from the front the figure is mirrored, so her left is on
        // your left, as in a mirror.
        mirrorAbout(next, (record.bounds[0] + record.bounds[1]) / 2);
      }
      frame = next;
    }
  }
  return frame;
}

// The figure at the playing moment, from the chosen view.
function Figure() {
  const current = figureFrame();
  if (current === undefined) {
    return null;
  }
  return (
    <FigureScene
      id="practice-taichi-figure"
      width={figureWidth()}
      height={figureHeight()}
      active={() => playing >= 0 && natives !== undefined}
      frame={() => figureFrame()!}
      model={figureModel(character.value, "taichi", figureFrame)}
    />
  );
}

function itemMark(index: number): LessonMark {
  if (done[index]) {
    return "done";
  }
  return !taiChiShownOwned.value && natives !== undefined && !natives.free(index)
    ? "locked"
    : "";
}

function markLabel(locale: () => number, mark: LessonMark): string {
  if (mark === "done") {
    return t(locale(), "done_button");
  }
  return mark === "locked" ? t(locale(), "tai_chi_unlock_title") : "";
}

// A lesson is practised once every item in it is, and locked while its
// first item still needs the course.
function lessonMark(first: number, count: number): LessonMark {
  let practised = count > 0;
  for (let index = first; index < first + count; index++) {
    if (!done[index]) {
      practised = false;
    }
  }
  return practised ? "done" : itemMark(first) === "locked" ? "locked" : "";
}

function ItemRow(props: { locale: () => number; index: number; next: number }) {
  const locale = props.locale;
  if (course === undefined) {
    return null;
  }
  const item = course.items[props.index];
  const mark = itemMark(props.index);
  const free =
    mark === "" && !taiChiShownOwned.value && natives !== undefined
      ? " · " + t(locale(), "tai_chi_free_item")
      : "";
  return (
    <LessonItem
      id={"practice-taichi-item-" + props.index}
      title={itemTitle(locale, item)}
      detail={itemDetail(locale, item) + free}
      mark={mark}
      markLabel={markLabel(locale, mark)}
      next={props.index === props.next}
      onPlay={() => play(props.index)}
    />
  );
}

function LessonRow(props: { locale: () => number; index: number; next: number }) {
  const locale = props.locale;
  if (course === undefined) {
    return null;
  }
  const loaded = course;
  const lesson = loaded.lessons[props.index];
  const first = loaded.items[lesson.itemFirst];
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
  const mark = lessonMark(lesson.itemFirst, lesson.itemCount);
  return (
    <LessonCard
      id={"practice-taichi-lesson-" + props.index}
      art={taiChiLessonArt(courseString(loaded, first.id))}
      title={t(locale(), courseString(loaded, lesson.title))}
      detail={lessonMeta(locale, lesson.subtitle, first)}
      mark={mark}
      markLabel={markLabel(locale, mark)}
      open={open}
      onSelect={() => {
        selectedLesson.value = open ? -1 : props.index;
      }}
      body={
        <div className="lesson-list">
          <p when={summary >= 0 && summary !== lesson.subtitle}>
            {t(locale(), courseString(loaded, summary))}
          </p>
          {items.map((index) => (
            <ItemRow locale={locale} index={index} next={props.next} />
          ))}
        </div>
      }
    />
  );
}

function courseProgress(locale: () => number): string {
  if (course === undefined) {
    return "";
  }
  const progress = lessonProgress(course, done);
  return filled(t(locale(), "tai_chi_progress"), progress[0], progress[1]);
}

function courseProgressValue(): number {
  if (course === undefined) {
    return 0;
  }
  const progress = lessonProgress(course, done);
  return progress[1] === 0 ? 0 : (progress[0] / progress[1]) * 100;
}

export function taiChiPlaying(): boolean {
  return playingItem() !== undefined;
}

export function changeTaiChiGuide(index: number): void {
  character.value = index;
}

function CourseList(props: { locale: () => number }) {
  const locale = props.locale;
  if (course === undefined) {
    return null;
  }
  const loaded = course;
  const next = itemToPlay(loaded, done, chosen);
  return (
    <div className="lesson-list">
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
          <section className="lesson-list" key={"module-" + moduleIndex}>
            <h3 className="lesson-section-title">
              {t(locale(), courseString(loaded, module.title))}
            </h3>
            {lessons.map((index) => (
              <LessonRow locale={locale} index={index} next={next} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function taichiBack(): void {
  if (playingItem() === undefined) {
    goHome();
  } else {
    exitOpen.value = !exitOpen.value;
  }
}

export function TaiChiRunner(props: { locale: () => number }) {
  const locale = props.locale;
  language = locale;
  paint.value; // The runner repaints when playback advances.
  const item = playingItem();
  if (inPicture.value && item !== undefined) {
    return (
      <PicturePractice
        title={t(locale(), "exercise_tai_chi")}
        status={clockText()}
        picture={<Figure />}
      />
    );
  }
  if (course === undefined) {
    return (
      <div className="practice-runner">
        <button className="mui-text" onClick={goHome}>
          {t(locale(), "back_button")}
        </button>
        {toast("practice-taichi-course", () =>
          t(locale(), "tai_chi_course_unavailable")
        )}
      </div>
    );
  }
  return (
    <div className="practice-runner">
      <p className="practice-round-label">{subtitleText(locale)}</p>
      {toast("practice-taichi-play", () =>
        playError.value ? t(locale(), "tai_chi_course_unavailable") : ""
      )}
      <h2 className="practice-pose">
        {item === undefined ? t(locale(), "exercise_tai_chi") : itemTitle(locale, item)}
      </h2>
      <div className="practice-circle" when={item !== undefined}>
        <Figure />
      </div>
      {item !== undefined ? (
        <Segments
          id="practice-taichi-view"
          label={t(locale(), "exercise_tai_chi")}
          options={viewKeys.map((key) => t(locale(), key))}
          selected={view.value}
          onSelect={chooseView}
        />
      ) : undefined}
      <p className="practice-hint">{cueText(locale)}</p>
      <div
        className="practice-progress"
        when={item !== undefined}
        onFrame={bindingFrames(() => paint.value)}
      >
        <LinearProgress
          id="practice-taichi-progress"
          label={() => t(locale(), "exercise_tai_chi")}
          value={progressValue}
        />
        <p className="practice-meta">{clockText}</p>
      </div>
      {item !== undefined ? (
        <PlaybackControls
          locale={locale()}
          previousId="practice-taichi-back"
          pauseId="practice-taichi-pause"
          nextId="practice-taichi-skip"
          paused={paused}
          previous={() => seekStep(false)}
          toggle={pauseToggle}
          next={() => seekStep(true)}
          disablePrevious={playback.time <= 0}
        />
      ) : undefined}
      {unlockOpen.value ? (
        <Dialog
          id="practice-taichi-unlock-dialog"
          open={() => unlockOpen.value}
          label={() => t(locale(), "tai_chi_unlock_title")}
          width={() => Math.min(420, viewport().width - 32)}
          onCancel={closeUnlock}
        >
          <h2>{t(locale(), "tai_chi_unlock_title")}</h2>
          <p className="practice-hint">{unlockMessage(locale())}</p>
          {toast("practice-taichi-unlock", () => unlockStatus(locale()))}
          <DialogActions>
            <button
              id="practice-taichi-unlock-back"
              className="mui-text"
              onClick={closeUnlock}
            >
              {t(locale(), "back_button")}
            </button>
            <button
              id="practice-taichi-unlock-retry"
              className="mui-text"
              when={!taiChiShownOwned.value && unlockNotice.value !== ""}
              disabled={unlockBusy.value}
              onClick={refreshUnlocks}
            >
              {t(locale(), "retry_button")}
            </button>
            <button
              id="practice-taichi-unlock-buy"
              className="mui-filled"
              when={!taiChiShownOwned.value}
              disabled={unlockBusy.value || taiChiPrice.value === undefined}
              onClick={buyTaiChi}
            >
              {unlockPriceText(locale())}
            </button>
            <button
              id="practice-taichi-course-download"
              className="mui-filled"
              when={taiChiOwned.value && taiChiCoursePack() !== undefined}
              disabled={
                packBusy.value ||
                coursePackStatus() === "pending" ||
                coursePackStatus() === "installed"
              }
              onClick={() => {
                const pack = taiChiCoursePack();
                if (pack !== undefined) {
                  downloadPack(pack);
                }
              }}
            >
              {t(locale(), "practice_pack_download")}
            </button>
          </DialogActions>
        </Dialog>
      ) : undefined}
      {courseOpen.value ? (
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
          <div className="lesson-progress">
            <LinearProgress
              id="practice-taichi-course-progress"
              label={() => t(locale(), "tai_chi_course_title")}
              value={courseProgressValue}
            />
            <p>{courseProgress(locale)}</p>
          </div>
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
      ) : undefined}
      {exitOpen.value ? (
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
          <DialogActions>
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
          </DialogActions>
        </Dialog>
      ) : undefined}
    </div>
  );
}

let recovering: { playing: number; playback: Playback; startedAt: number } | undefined;
export function taiChiProgress() {
  return playing >= 0 && !finished ? { playing, playback, startedAt } : undefined;
}

export function taiChiPause() {
  if (taiChiCanPicture()) pauseToggle();
}

export function taiChiResume() {
  if (paused && playing >= 0) pauseToggle();
}

export function taiChiRestore(data: unknown) {
  if (!matches(data, { playing, playback, startedAt }) || !course || !natives ||
      data.playing < 0 || data.playing >= course.items.length || !Number.isInteger(data.playing) ||
      data.playback.time < 0 || data.playback.time > data.playback.duration) return;
  recovering = data;
  play(data.playing);
}
