import { viewport } from "ziran";
import { Canvas } from "ziran/three/fiber";
import { BannerPerson } from "./banner-people";

function portrait() {
  const variant = viewport().height % 10;
  return <Canvas id="portrait" flat style={{width: 400, height: 600}}
    camera={{position: [0, 1.8, 6], lookAt: [0, .8, 0], fov: 26, near: .1, far: 20}}>
    <ambientLight intensity={1.38} color="#e2efff" />
    <directionalLight position={[-3,4,4]} intensity={2.05} color="#fff1df" />
    <mesh position={[0,-.01,0]}><boxGeometry args={[3,.02,3]} /><meshBasicMaterial color="#a1b8bc" /></mesh>
    {variant === 0 ? <group>
      <mesh position={[0,.31,0]}><cylinderGeometry args={[.79,.79,.62,64]} /><meshBasicMaterial color="#519ac7" /></mesh>
      <mesh position={[0,.67,0]} rotation={[-Math.PI/2,0,0]}><ringGeometry args={[.77,.81,64]} /><meshBasicMaterial color="#365579" /></mesh>
    </group> : null}
    <BannerPerson index={variant === 8 ? 6 : variant} custom={variant === 8} seconds={() => 0} />
  </Canvas>;
}
export default <window title="Banner people" w={400} h={600}><main>{portrait()}</main></window>;
