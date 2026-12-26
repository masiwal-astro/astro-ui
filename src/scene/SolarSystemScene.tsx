import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { motion } from '../lib/store';
import { useTheme, type ThemeName } from '../lib/theme';
import { MorphField } from './MorphField';

interface Props { quality: number; onReady: () => void; paused: boolean }

const glowVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const glowFragment = /* glsl */ `
  precision mediump float;
  varying vec2 vUv;
  uniform float uMorph;
  uniform float uTime;
  uniform float uAspect;
  uniform float uLight;
  uniform vec2 uPointer;

  float radialGlow(vec2 p, vec2 center, float radius, float power) {
    float d = length((p - center) / max(radius, 0.001));
    return pow(clamp(1.0 - d, 0.0, 1.0), power);
  }

  void main() {
    if (uLight < 0.5) discard;

    vec2 uv = (vUv - 0.5) * 2.0;
    uv.x *= uAspect;
    if (uAspect < 1.0) {
      uv /= max(0.58, pow(uAspect, 0.56));
    }
    vec2 ptr = uPointer * 0.08;
    float m = clamp(uMorph, 0.0, 6.0);
    float pulse = 0.94 + 0.06 * sin(uTime * 0.9);

    // 1. Hero Sun radiant solar corona (m near 0)
    float sunMix = 1.0 - smoothstep(0.0, 0.9, m);
    vec2 sunCenter = vec2(0.0, -0.09) + ptr;
    float sunCore = radialGlow(uv, sunCenter, 0.42 * pulse, 2.2);
    float sunCorona = radialGlow(uv, sunCenter, 0.98 * pulse, 2.5);
    float sunRays = 0.5 + 0.5 * sin(atan(uv.y - sunCenter.y, uv.x - sunCenter.x) * 12.0 + uTime * 0.18);
    float sunRayGlow = radialGlow(uv, sunCenter, 1.15, 3.0) * sunRays * 0.22;

    // 2. Navagraha planetary orbits luminous sheen (m near 1)
    float orbitMix = smoothstep(0.45, 1.0, m) * (1.0 - smoothstep(1.35, 2.0, m));
    vec2 orbCenter = ptr;
    float orbCore = radialGlow(uv, orbCenter, 0.36 * pulse, 2.4);
    vec2 orbEll = vec2(uv.x - orbCenter.x, (uv.y - orbCenter.y) / 0.44);
    float orbDist = length(orbEll);
    float orbHalo = exp(-pow((orbDist - 0.68) * 3.2, 2.0)) * 0.45
                  + exp(-pow((orbDist - 1.05) * 3.0, 2.0)) * 0.32;

    // 3. Sacred geometry / Mandala / Sun-Wheel ambient radiance (m >= 2)
    float geoMix = smoothstep(1.6, 2.4, m);
    float geoHalo = radialGlow(uv, ptr, 0.95 * pulse, 2.4) * 0.55;

    // Warm sunlit gold, molten honey-amber, and celestial sapphire radiance
    vec3 warmGold = vec3(0.99, 0.77, 0.24);
    vec3 moltenAmber = vec3(0.93, 0.56, 0.08);
    vec3 celestialSky = vec3(0.42, 0.58, 0.90);

    vec3 col = vec3(0.0);
    float alpha = 0.0;

    // Sun phase: luminous golden sphere corona + soft solar rays
    float sunRim = exp(-pow((length(uv - sunCenter) - 0.36) * 9.5, 2.0)) * 0.34;
    col += mix(warmGold, moltenAmber, clamp(sunCore * 0.55 + sunRim, 0.0, 1.0)) * (sunCorona * 0.48 + sunCore * 0.54 + sunRim + sunRayGlow * 1.25) * sunMix;
    alpha += (sunCorona * 0.40 + sunCore * 0.48 + sunRim * 0.85 + sunRayGlow * 0.95) * sunMix;

    // Orbit phase: glowing central sun + luminous orbital sheen + sparkling planetary nodes
    float pGlow = radialGlow(uv, orbCenter + vec2(0.58, 0.14), 0.22, 2.2) * 0.42
                + radialGlow(uv, orbCenter + vec2(-0.74, -0.18), 0.24, 2.2) * 0.40
                + radialGlow(uv, orbCenter + vec2(0.86, -0.22), 0.26, 2.2) * 0.38
                + radialGlow(uv, orbCenter + vec2(-0.46, 0.26), 0.20, 2.2) * 0.36;
    vec3 orbCol = mix(warmGold, celestialSky, smoothstep(0.55, 1.25, orbDist) * 0.42);
    col += (orbCol * (orbCore * 0.56 + orbHalo * 0.46) + moltenAmber * pGlow) * orbitMix;
    alpha += (orbCore * 0.46 + orbHalo * 0.38 + pGlow * 0.72) * orbitMix;

    // Geometry / Mandala / Wheel phase
    col += mix(warmGold, moltenAmber, 0.40) * geoHalo * geoMix * 0.62;
    alpha += geoHalo * geoMix * 0.36;

    // Subtle constant warm celestial atmosphere
    float ambient = radialGlow(uv, vec2(0.0, 0.12) + ptr * 0.5, 1.65, 2.0) * 0.14;
    col += warmGold * ambient;
    alpha += ambient;

    alpha = clamp(alpha, 0.0, 0.74);
    vec3 finalRgb = alpha > 0.001 ? clamp(col / max(alpha, 0.36), 0.0, 1.0) : warmGold;
    gl_FragColor = vec4(finalRgb, alpha);
  }
`;

function LightCelestialGlow({ light }: { light: boolean }) {
  const { size } = useThree();
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uMorph: { value: 0 },
      uTime: { value: 0 },
      uAspect: { value: window.innerWidth / Math.max(1, window.innerHeight) },
      uLight: { value: light ? 1 : 0 },
      uPointer: { value: new THREE.Vector2() },
    },
    vertexShader: glowVertex,
    fragmentShader: glowFragment,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    material.uniforms.uLight.value = light ? 1 : 0;
  }, [light, material]);

  useEffect(() => () => { material.dispose(); }, [material]);

  useFrame(({ clock }) => {
    if (!light) return;
    const reduced = motion.reduced;
    material.uniforms.uMorph.value = reduced ? 0 : motion.morph;
    material.uniforms.uTime.value = reduced ? 0 : clock.elapsedTime;
    material.uniforms.uAspect.value = size.width / Math.max(1, size.height);
    const pointer = material.uniforms.uPointer.value as THREE.Vector2;
    pointer.x += (motion.pointer.x - pointer.x) * 0.04;
    pointer.y += (motion.pointer.y - pointer.y) * 0.04;
  });

  if (!light) return null;

  return (
    <mesh renderOrder={-1} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}

function SceneThemeSync({ theme }: { theme: ThemeName }) {
  const { gl } = useThree();
  useEffect(() => {
    gl.setClearColor(0x000000, 0);
  }, [gl, theme]);
  return null;
}

function ResponsiveCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    camera.position.z = aspect < 1 ? 18 / Math.max(0.58, Math.pow(aspect, 0.56)) : 18;
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

/** Fixed full-screen particle field that adapts seamlessly between obsidian dark and luminous sunlit light themes. */
export default function SolarSystemScene({ onReady, paused }: Props) {
  const theme = useTheme();
  const isLight = theme === 'light';
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  return (
    <Canvas
      className="scene-canvas"
      dpr={[1, 1.75]}
      frameloop={paused ? 'never' : 'always'}
      camera={{ fov: 38, near: 0.1, far: 80, position: [0, 0, 18] }}
      gl={{ antialias: false, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
        requestAnimationFrame(() => requestAnimationFrame(() => readyRef.current()));
      }}
      style={{ pointerEvents: 'none' }}
      aria-hidden
    >
      <SceneThemeSync theme={theme} />
      <ResponsiveCamera />
      <LightCelestialGlow light={isLight} />
      <MorphField light={isLight} />
    </Canvas>
  );
}
