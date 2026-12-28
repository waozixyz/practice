import { viewport } from "ziran";
import { practices } from "./registry";
import { Banner, homeBannerFrame, hoverBanner, leaveBanner } from "./banner";
import "./practice.css";

// Encode the card and theme in the last two digits of the window height so
// there are no controls covering the contact points in the captured frames.
function gallery() {
  const variant = viewport().height % 100;
  const secondGuide = variant === 18 || variant === 19;
  const index = secondGuide ? 2 : Math.floor(variant / 2) % 9;
  const key = practices[Math.min(6, index)].key;
  return Banner({
    active: true,
    yogaCharacter: secondGuide ? 1 : 0,
    practice: key,
    dark: () => variant % 2 !== 0,
    short: () => index === 7,
    id: index === 8 ? "workout-custom" : index === 7 ? "workout-short" : key
  });
}

export default (
  <window title="Practice gallery" w={960} h={700}>
    <main onPointerMove={hoverBanner} onPointerLeave={leaveBanner}
      onFrame={(time) => homeBannerFrame(time, false, false, true)}>
      {gallery()}
    </main>
  </window>
);
