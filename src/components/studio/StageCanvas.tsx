import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Grid, RoundedBox } from "@react-three/drei";
import type { Group, Mesh, MeshStandardMaterial } from "three";
import { levels } from "@/audio/engine";
import { stageClock } from "@/studio/stage-clock";

const COPPER = "#e09a4e";
const BONE = "#d9d3c8";
const INK = "#0c0d10";

function Rig() {
  const bars = useRef<Array<Mesh | null>>([]);
  const playhead = useRef<Mesh>(null);
  const halo = useRef<Mesh>(null);
  const group = useRef<Group>(null);
  const still = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  useFrame((state, delta) => {
    const step = Math.min(delta, 0.05);
    const time = state.clock.elapsedTime;
    if (group.current && !still) {
      group.current.rotation.y = Math.sin(time * 0.18) * 0.18;
      group.current.position.y = Math.sin(time * 0.6) * 0.03;
    }
    const beat = (stageClock.step % 16) / 16;
    if (playhead.current) {
      playhead.current.rotation.y = -beat * Math.PI * 2;
    }
    if (halo.current) {
      const counting = stageClock.counting > 0;
      const material = halo.current.material as MeshStandardMaterial;
      material.opacity = counting ? 0.35 + (stageClock.counting % 2) * 0.4 : 0.45 + (levels[7] ?? 0) * 1.4;
      halo.current.scale.setScalar(counting ? 1.04 : 1);
    }
    for (let i = 0; i < 8; i++) {
      const mesh = bars.current[i];
      if (!mesh) continue;
      const hit = stageClock.hits[i] ?? 0;
      const idle = 0.18 + Math.sin(time * 1.3 + i) * 0.02;
      const target = Math.max(idle, 0.16 + (levels[i] ?? 0) * 4.4 + hit * 0.85);
      mesh.scale.y += (target - mesh.scale.y) * Math.min(1, step * 10);
      mesh.position.y = mesh.scale.y / 2;
      const material = mesh.material as MeshStandardMaterial;
      material.emissiveIntensity = 0.18 + (levels[i] ?? 0) * 2.8 + hit * 1.6;
    }
  });

  return (
    <group ref={group}>
      {Array.from({ length: 8 }, (_, i) => {
        const angle = (i - 3.5) * 0.22;
        const x = Math.sin(angle) * 2.15;
        const z = Math.cos(angle) * 1.15 - 1.15;
        return (
          <RoundedBox
            key={i}
            ref={(node) => {
              bars.current[i] = node;
            }}
            args={[0.34, 1, 0.34]}
            radius={0.08}
            smoothness={4}
            position={[x, 0.5, z]}
            rotation={[0, -angle, 0]}
          >
            <meshStandardMaterial
              color={i % 2 === 0 ? BONE : COPPER}
              roughness={0.38}
              metalness={0.22}
              emissive={COPPER}
              emissiveIntensity={0.2}
            />
          </RoundedBox>
        );
      })}
      <mesh ref={playhead} position={[0, 0.04, 0]}>
        <boxGeometry args={[0.06, 0.05, 2.2]} />
        <meshStandardMaterial color={COPPER} emissive={COPPER} emissiveIntensity={0.8} />
      </mesh>
      <mesh ref={halo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[2.15, 2.24, 72]} />
        <meshStandardMaterial color={COPPER} transparent opacity={0.55} emissive={COPPER} emissiveIntensity={0.4} />
      </mesh>
      <Grid
        args={[8, 8]}
        position={[0, 0, 0]}
        cellSize={0.45}
        cellThickness={0.6}
        cellColor="#2a241c"
        sectionSize={2.2}
        sectionThickness={1}
        sectionColor="#6a4a28"
        fadeDistance={9}
        fadeStrength={1.4}
        infiniteGrid
      />
    </group>
  );
}

export function StageCanvas() {
  return (
    <Canvas camera={{ position: [0, 2.5, 6.2], fov: 36 }} dpr={[1, 1.5]} gl={{ antialias: true, alpha: false }}>
      <color attach="background" args={[INK]} />
      <fog attach="fog" args={[INK, 7, 14]} />
      <ambientLight intensity={0.38} />
      <spotLight position={[2.4, 6.5, 3.2]} intensity={26} angle={0.55} penumbra={0.65} color={COPPER} />
      <directionalLight position={[-4, 3.2, -2]} intensity={0.55} color={BONE} />
      <Rig />
    </Canvas>
  );
}
