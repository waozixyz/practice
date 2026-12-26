// The native window host supplies the same durable SQLite data as Breeze.
import { main } from "./skin-dew.test";

let tested = false;
function frame(): boolean {
  if (!tested) {
    tested = true;
    main();
  }
  return false;
}

export default (
  <window title="Skin ownership test" w={160} h={120}>
    <main onFrame={frame} />
  </window>
);
