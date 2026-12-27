import type { PracticeKey } from "./registry";
import { Carousel, carouselState } from "ziran/mui/carousel";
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
const selection = signal(-1);
const carousel = carouselState();
const order: PracticeKey[] = [
  "whm",
  "meditation",
  "patterns",
  "astral_projection",
  "taichi",
  "sunsalutation",
  "workout",
  "workout",
  "workout"
];
const card = signal(0);
const custom = signal(false);
const dark = signal(false);
const reduced = signal(false);
const rebuild = signal(false);

export default (
  <window title="Practice banner frames" w={390} h={780}>
    <main
      onPointerMove={hoverBanner}
      onPointerLeave={leaveBanner}
      onFrame={(time) => homeBannerFrame(time, reduced.value, false, true) || rebuild.value}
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
      <button
        id="cycle"
        onClick={() => {
          selection.value = 2;
        }}
      >
        Carousel
      </button>
      <button
        id="rebuild"
        onClick={() => {
          rebuild.value = !rebuild.value;
        }}
      >
        Rebuild
      </button>
      {selection.value >= 0 ? (
        <Carousel
          id="cycle-art"
          state={carousel}
          index={() => selection.value}
          count={() => order.length}
          label={() => "Practice"}
          previousLabel={() => "Previous"}
          nextLabel={() => "Next"}
          onChange={(next) => {
            selection.value = next;
          }}
          render={(index, active) =>
            Banner({
              active,
              practice: order[index],
              dark: () => dark.value,
              short: () => index === 7,
              id:
                index === 7
                  ? "workout-short"
                  : index === 8
                    ? "workout-custom"
                    : order[index]
            })
          }
        />
      ) : (
        Banner({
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
        })
      )}
    </main>
  </window>
);
