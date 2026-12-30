import type { Element, Resource } from "ziran";
import "../practice.css";

// The illustrated cards shared by the Tai Chi, Astral and Workout choosers.
// A card shows its artwork beside the title. The open card reveals its
// details and the rows that start a session.

export type LessonMark = "" | "done" | "locked";

function MarkIcon(props: { mark: LessonMark; label: string }) {
  if (props.mark === "") {
    return null;
  }
  return (
    <span
      className={"lesson-mark lesson-mark-" + props.mark}
      role="img"
      aria-label={props.label}
    >
      <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden={true}>
        <path
          d={
            props.mark === "done"
              ? "M5 12.5L10 17.5L19 7"
              : "M7 11V8A5 5 0 0 1 17 8V11M6 11H18V20H6Z"
          }
          fill="none"
          stroke="currentColor"
          stroke-width={2.2}
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  );
}

function Artwork(props: { art: Resource | undefined; large?: boolean }) {
  const name = props.large ? "lesson-art lesson-art-large" : "lesson-art";
  if (props.art === undefined) {
    return <span className={name + " lesson-art-empty"} aria-hidden={true} />;
  }
  return <img className={name} src={props.art} alt="" />;
}

export function LessonCard(props: {
  id: string;
  art: Resource | undefined;
  title: string;
  detail: string;
  mark: LessonMark;
  markLabel: string;
  open: boolean;
  onSelect: () => void;
  body: Element | null;
}) {
  return (
    <section className={props.open ? "lesson-card lesson-card-open" : "lesson-card"}>
      <button
        id={props.id}
        className="lesson-card-head"
        aria-expanded={props.open}
        onClick={props.onSelect}
      >
        <Artwork art={props.art} />
        <span className="lesson-card-text">
          <span className="lesson-card-title">{props.title}</span>
          <span className="lesson-card-detail">{props.detail}</span>
        </span>
        <MarkIcon mark={props.mark} label={props.markLabel} />
      </button>
      {props.open ? <div className="lesson-card-body">{props.body}</div> : null}
    </section>
  );
}

// One playable row inside an open card.
export function LessonItem(props: {
  id: string;
  title: string;
  detail: string;
  mark: LessonMark;
  markLabel: string;
  next: boolean;
  onPlay: () => void;
}) {
  return (
    <button
      id={props.id}
      className={props.next ? "lesson-item lesson-item-next" : "lesson-item"}
      onClick={props.onPlay}
    >
      <span className="lesson-item-play" aria-hidden={true}>
        <svg width={16} height={16} viewBox="0 0 24 24">
          <path d="M8 5L19 12L8 19Z" fill="currentColor" />
        </svg>
      </span>
      <span className="lesson-card-text">
        <span className="lesson-item-title">{props.title}</span>
        <span className="lesson-card-detail">{props.detail}</span>
      </span>
      <MarkIcon mark={props.mark} label={props.markLabel} />
    </button>
  );
}

// A tile for horizontal strips such as the exercises of a workout.
export function LessonTile(props: {
  art: Resource | undefined;
  title: string;
  detail: string;
}) {
  return (
    <div
      className={
        props.art === undefined ? "lesson-tile lesson-tile-plain" : "lesson-tile"
      }
    >
      {props.art === undefined ? null : <Artwork art={props.art} large />}
      <span className="lesson-tile-title">{props.title}</span>
      <span className="lesson-tile-detail" when={props.detail !== ""}>
        {props.detail}
      </span>
    </div>
  );
}

// Two or three exclusive choices drawn as one segmented control.
export function Segments(props: {
  id: string;
  label: string;
  options: string[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  return (
    <div className="lesson-segments" role="group" aria-label={props.label}>
      {props.options.map((option, index) => (
        <button
          id={props.id + "-" + String(index)}
          className={
            props.selected === index
              ? "lesson-segment lesson-segment-selected"
              : "lesson-segment"
          }
          aria-pressed={props.selected === index}
          onClick={() => props.onSelect(index)}
        >
          {option}
        </button>
      ))}
    </div>
  );
}
