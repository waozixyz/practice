// Inspect the two ends of a breath at a fixed camera angle. The viewport
// selects the guide and phase so the private display can capture exact frames.
import { viewport } from "ziran";
import { Canvas } from "ziran/three/fiber";
import { BannerPerson } from "./banner-people";
import { AstralScene } from "./runners/astral_scene";

function guide() {
  const scene = viewport().height % 10;
  if (scene === 4) {
    return <AstralScene width={600} height={480} lesson="bruce_rope_exit" cue={7} milliseconds={() => 0} />;
  }
  const card = scene < 2 ? 1 : 3;
  const time = scene % 2 === 0 ? 0 : card === 1 ? Math.PI / 1.18 : 4;
  return <Canvas id="breath" flat orthographic style={{width: 600, height: 660}}
    camera={{position: [4, 1.4, 4], lookAt: [0, .43, 0], zoom: 660}}>
    <ambientLight intensity={1.15} />
    <directionalLight position={[-3,4,4]} intensity={2.05} />
    <BannerPerson index={card} custom={false} seconds={() => time} />
  </Canvas>;
}

export default <window title="Guide breathing" w={600} h={660}><main>{guide()}</main></window>;
