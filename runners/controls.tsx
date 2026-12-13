import { viewport } from "ziran";
import { t } from "../locale";
import { CircularProgress } from "ziran/mui/circular-progress";
import "../practice.css";

// The labeled stepper shared by the runner setting dialogs.

export function stepper(
  id: string,
  label: string,
  value: number,
  min: number,
  max: number,
  stepSize: number,
  apply: (value: number) => void,
  repaint: () => void
) {
  return (
    <div className="practice-setting" key={id}>
      <p className="practice-setting-label">{label}</p>
      <div className="practice-stepper">
        <button
          id={id + "-minus"}
          className="mui-tonal"
          disabled={value <= min}
          onClick={() => {
            apply(Math.max(min, value - stepSize));
            repaint();
          }}
        >
          −
        </button>
        <p className="practice-setting-value">{String(value)}</p>
        <button
          id={id + "-plus"}
          className="mui-tonal"
          disabled={value >= max}
          onClick={() => {
            apply(Math.min(max, value + stepSize));
            repaint();
          }}
        >
          +
        </button>
      </div>
    </div>
  );
}

// CircularProgress exposes valueText to assistive technology. Render the same
// live value in the center for the person following the timer or breath cue.
export function PracticeRing(props: {
  id: string;
  label: () => string;
  value: () => number;
  valueText: () => string;
  cue?: boolean;
}) {
  const size = () =>
    Math.max(80, Math.min(300, viewport().width - 64, viewport().height - 290));
  return (
    <div
      className="practice-ring"
      style={"width:" + String(size()) + "px;height:" + String(size()) + "px;"}
    >
      <div className="practice-ring-track">
        <CircularProgress
          id={props.id}
          label={props.label}
          value={props.value}
          size={size}
          thickness={2.4}
          track
          valueText={props.valueText}
        />
      </div>
      <p
        className={
          props.cue ? "practice-ring-value practice-ring-cue" : "practice-ring-value"
        }
      >
        {props.valueText()}
      </p>
    </div>
  );
}

export function RunnerBar(props: {
  id: string;
  title: string;
  locale: () => number;
  back: () => void;
  settings: () => void;
  minimize?: () => void;
}) {
  const l = props.locale();
  return (
    <div className="practice-heading runner-toolbar">
      <button
        id={props.id + "-exit"}
        className="mui-text"
        aria-label={t(l, "back_button")}
        onClick={props.back}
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
      {props.minimize ? (
        <button
          className="mui-text"
          id={props.id + "-minimize"}
          aria-label={t(l, "session_minimize_button")}
          onClick={props.minimize}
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
      ) : undefined}
      <h1>{props.title}</h1>
      {props.minimize ? (
        <span className="runner-toolbar-balance" aria-hidden={true} />
      ) : undefined}
      <button
        id={props.id + "-config"}
        className="mui-text"
        aria-label={t(l, "practice_configure_button")}
        onClick={props.settings}
      >
        <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
          <path
            d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4v4h4V4zM13 10v4h4v-4zM7 16v4h4v-4z"
            fill="none"
            stroke="currentColor"
            stroke-width={1.8}
            stroke-linecap="round"
          />
        </svg>
      </button>
    </div>
  );
}

export function PlaybackIcon(props: { paused: boolean }) {
  return (
    <svg width={26} height={26} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d={props.paused ? "M7 4L20 12L7 20Z" : "M5 4H10V20H5ZM14 4H19V20H14Z"}
        fill="currentColor"
      />
    </svg>
  );
}

export function StepIcon(props: { forward: boolean }) {
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d={props.forward ? "M6 5L15 12L6 19ZM18 5V19" : "M18 5L9 12L18 19ZM6 5V19"}
        fill="currentColor"
        stroke="currentColor"
        stroke-width={2}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}
