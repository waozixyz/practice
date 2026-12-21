import { print, viewport } from "ziran";
import { documents } from "ziran/storage/documents";
import { App, createPracticeRuntime } from "./embedded";
import { bannerHeight } from "./banner";
import { practiceIsHosted } from "./state";

if (documents("practice").read("isolated-hosted-launch").text !== "1") {
  throw "Run tests/hosted-launch.py";
}
if (practiceIsHosted()) throw "Expected an unconnected Practice view";
const runtime = createPracticeRuntime(() => undefined);
let checked = false;

function Hosted() {
  const view = App({ session: runtime.session, locale: () => 0 });
  // This assertion runs during construction, before any onFrame callback.
  if (!practiceIsHosted()) throw "First layout used standalone Practice geometry";
  if (!checked) {
    checked = true;
    print("PASS hosted before first layout");
  }
  return view;
}

let laidOut = false;
function verify(): boolean {
  const size = viewport();
  const expected = Math.max(242, size.height - (size.width >= 680 ? 210 : 218) - 80);
  if (!practiceIsHosted() || bannerHeight() !== expected) {
    throw "First hosted banner used the wrong height";
  }
  if (!laidOut) {
    laidOut = true;
    print("PASS hosted banner layout");
  }
  return false;
}

export default (
  <window title="Practice hosted launch" w={360} h={800}>
    <main onFrame={verify}>
      <Hosted />
    </main>
  </window>
);
