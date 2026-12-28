import { Canvas } from "ziran/three/fiber";
import { BannerEffects } from "./banner-effects";

let now = 0;
function Sample(props: { index: number; x: number; y: number; dark: boolean }) {
  return (
    <group position={[props.x, props.y, 0]}>
      <BannerEffects index={props.index} dark={props.dark} width={480} height={240}
        left={120} top={70} figureWidth={240} figureHeight={120} seconds={() => now} />
    </group>
  );
}

export default (
  <window title="Practice effects" w={960} h={480}>
    <Canvas orthographic flat style="width:960px;height:480px;"
      onFrame={(time) => { now = time / 1000; return { scene: true }; }}>
      <mesh position={[0, 0, -1]} renderOrder={-1}>
        <planeGeometry args={[960, 480]} />
        <meshBasicMaterial color="#344761" depthWrite={false} />
      </mesh>
      <Sample index={0} x={-240} y={120} dark={false} />
      <Sample index={5} x={240} y={120} dark={true} />
      <Sample index={3} x={-240} y={-120} dark={false} />
      <Sample index={3} x={240} y={-120} dark={true} />
    </Canvas>
  </window>
);
