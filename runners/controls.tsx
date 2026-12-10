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
