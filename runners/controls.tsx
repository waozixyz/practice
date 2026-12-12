import { viewport } from "ziran";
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
  // The progress track stays fixed while the breath expands inside it.
  breath?: () => number;
}) {
  const size = () =>
    Math.max(80, Math.min(300, viewport().width - 64, viewport().height - 290));
  const radius = props.breath ? 26 + 24 * Math.min(1, Math.max(0, props.breath())) : 0;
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
      {props.breath ? (
        <div className="practice-pulse">
          <svg viewBox="0 0 112 112" width={size()} height={size()} aria-hidden={true}>
            <circle
              cx={56}
              cy={56}
              r={radius}
              fill="currentColor"
              fill-opacity={0.13}
            />
            <circle
              cx={56}
              cy={56}
              r={radius}
              fill="none"
              stroke="currentColor"
              stroke-width={1.1}
            />
            <circle
              cx={56}
              cy={56}
              r={Math.max(1, radius - 4)}
              fill="currentColor"
              fill-opacity={0.07}
            />
          </svg>
        </div>
      ) : undefined}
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
