import { viewport } from "ziran";
import { Banner, homeBannerFrame } from "./banner";
import "./practice.css";

// One extra row selects moonlight without placing controls over the painting.
export default (
  <window title="Practice sky regression" w={390} h={780}>
    <main onFrame={(time) => homeBannerFrame(time, false, false, true)}>
      {Banner({
        active: true,
        practice: "sunsalutation",
        dark: () => viewport().height % 2 === 1,
        short: () => false,
        id: "sunsalutation"
      })}
    </main>
  </window>
);
