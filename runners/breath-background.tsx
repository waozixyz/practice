import { native, type ImageHandle } from "ziran";
import "../content/breath-background.css";

const createSky: () => (background: number) => ImageHandle = native("practice.breathSky");
const sky = createSky();

export function breathTheme(background: number) {
  return background === 0 ? "" : background === 3 ? " breath-sunrise" : " breath-night";
}

// Use the same immutable fragment in previews and sessions. The GPU receives
// the actual draw extent, so resizing needs no new texture or frame callback.
export function BreathBackground(props: { background: number; preview?: boolean }) {
  if (props.background === 0) return null;
  return (
    <img
      className={props.preview ? "breath-sky-preview" : "breath-sky"}
      src={sky(props.background)}
      aria-hidden={true}
      alt=""
    />
  );
}
