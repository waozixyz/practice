import { signal } from "ziran";
import { Banner, homeBannerFrame, hoverBanner, leaveBanner } from "./banner";
import "./practice.css";

const custom = signal(false);
const dark = signal(false);
const reduced = signal(false);

export default (
  <window title="Practice banner frames" w={390} h={780}>
    <main
      onPointerMove={hoverBanner}
      onPointerLeave={leaveBanner}
      onFrame={(time) => homeBannerFrame(time, reduced.value, true, true)}
    >
      <button
        id="custom"
        onClick={() => {
          custom.value = !custom.value;
        }}
      >
        Card
      </button>
      <button
        id="dark"
        onClick={() => {
          dark.value = !dark.value;
        }}
      >
        Theme
      </button>
      <button
        id="reduced"
        onClick={() => {
          reduced.value = !reduced.value;
        }}
      >
        Motion
      </button>
      {Banner({
        active: true,
        practice: "workout",
        dark: () => dark.value,
        short: () => false,
        id: custom.value ? "workout-custom" : "workout"
      })}
    </main>
  </window>
);
