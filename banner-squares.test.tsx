import { viewport } from "ziran";
import { Banner, homeBannerFrame } from "./banner";
import "./practice.css";

// Drive the real banner clock to the middle of exhale once, then freeze it
// across theme changes so both Android frames show the same three marks.
let ready = false;
function squares() {
  const art = Banner({android: true, active: true, practice: "patterns", id: "patterns",
    dark: () => viewport().height % 2 === 1, short: () => false});
  if (!ready) {
    for (let t = 0; t <= 10000; t += 250) homeBannerFrame(t, false, false, true);
    ready = true;
  }
  return art;
}
export default <window title="Soft Square" w={390} h={844}><main>{squares()}</main></window>;
