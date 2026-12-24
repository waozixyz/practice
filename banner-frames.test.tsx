import type { PracticeKey } from "./registry";
import { signal } from "ziran";
import { Banner, homeBannerFrame, hoverBanner, leaveBanner } from "./banner";
import "./practice.css";

const cards: PracticeKey[] = [
  "workout",
  "workout",
  "taichi",
  "sunsalutation",
  "meditation",
  "astral_projection",
  "whm",
  "patterns"
];
const card = signal(0);
const custom = signal(false);
const dark = signal(false);
const reduced = signal(false);

export default (
  <window title="Practice banner frames" w={390} h={780}>
    <main
      onPointerMove={hoverBanner}
      onPointerLeave={leaveBanner}
      onFrame={(time) => homeBannerFrame(time, reduced.value, false, true)}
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
      <button
        id="art"
        onClick={() => {
          card.value = (card.value + 1) % cards.length;
        }}
      >
        Art
      </button>
      {Banner({
        active: true,
        practice: cards[card.value],
        dark: () => dark.value,
        short: () => card.value === 1,
        id:
          card.value === 1
            ? "workout-short"
            : custom.value
              ? "workout-custom"
              : cards[card.value]
      })}
    </main>
  </window>
);
