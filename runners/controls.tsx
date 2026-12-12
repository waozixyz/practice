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
}) {
  const size = () => Math.min(300, viewport().width - 64);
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
