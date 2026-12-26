import { PatternFace } from "./runners/pattern-face";
import { PaceDisc } from "./runners/pace-disc";
import "./practice.css";

function Sample(props: { size: number; dark: boolean }) {
  return (
    <PatternFace
      size={props.size}
      compact={false}
      dark={props.dark}
      title="Box"
      ringValue={90}
      valueText="Hold out 12"
      phaseLabel="Hold out"
      countText="12"
      disc={<PaceDisc size={props.size} radius={() => 0} dark={() => props.dark} />}
    />
  );
}

export default (
  <window title="Pattern minimum breath" w={192} h={144}>
    <main style="display:flex;flex-direction:row;align-items:center;background:#888888;justify-content:center;height:144px">
      <Sample size={96} dark={false} />
    </main>
  </window>
);
