import { signal } from "ziran";
import { Banner, homeBannerFrame, hoverBanner, leaveBanner } from "./banner";
import "./practice.css";

// Resize the native window to inspect the sky edges. Click to switch lighting.
const dark = signal(true);
export default (
  <window title="Practice sky viewport" w={1911} h={865}>
    <main
      onClick={() => {
        dark.value = !dark.value;
      }}
      onPointerMove={hoverBanner}
      onPointerLeave={leaveBanner}
      onFrame={(time) => homeBannerFrame(time, false, false, true)}
    >
      {Banner({
        active: true,
        practice: "sunsalutation",
        dark: () => dark.value,
        short: () => false,
        id: "sunsalutation"
      })}
    </main>
  </window>
);
