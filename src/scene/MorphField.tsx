import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { motion } from '../lib/store';
import { buildTargets, particleCount } from './targets';

const vertex = /* glsl */ `
  attribute vec3 t0;
  attribute vec3 t1;
  attribute vec3 t2;
  attribute vec3 t3;
  attribute vec3 t4;
  attribute vec3 t5;
  attribute vec3 t6;
  attribute float aSeed;
  attribute float aBand;
  uniform float uMorph;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uReduced;
  uniform float uLight;
  uniform vec2 uPointer;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;
  varying float vLight;
  varying float vCore;
  void main() {
    float m = clamp(uMorph, 0.0, 6.0);
    float sunMix = 1.0 - smoothstep(0.0, 0.5, m);
    vec3 base = t0;
    if (uReduced < 0.5 && sunMix > 0.001) {
      float n1 = sin(base.y * 1.8 + uTime * 0.55 + aSeed * 18.0);
      float n2 = cos(base.x * 1.6 - uTime * 0.42 + aSeed * 9.0);
      vec3 axis = normalize(base + vec3(0.001, 0.002, 0.0015));
      vec3 tangent = normalize(cross(axis, vec3(0.0, 1.0, 0.15)));
      base += tangent * (n1 * 0.62 + n2 * 0.38) * 0.32 * sunMix;
      if (aBand > 1.5) {
        base += axis * (0.18 + 0.62 * sin(uTime * 0.22 + aSeed * 8.0)) * sunMix;
      }
    }
    vec3 pos = base;
    pos = mix(pos, t1, smoothstep(0.0, 1.0, clamp(m, 0.0, 1.0)));
    pos = mix(pos, t2, smoothstep(1.0, 2.0, clamp(m, 1.0, 2.0)));
    pos = mix(pos, t3, smoothstep(2.0, 3.0, clamp(m, 2.0, 3.0)));
    pos = mix(pos, t4, smoothstep(3.0, 4.0, clamp(m, 3.0, 4.0)));
    pos = mix(pos, t5, smoothstep(4.0, 5.0, clamp(m, 4.0, 5.0)));
    pos = mix(pos, t6, smoothstep(5.0, 6.0, clamp(m, 5.0, 6.0)));
    float spin = 0.0;
    if (uReduced < 0.5) {
      float mandala = smoothstep(4.15, 4.85, m) * (1.0 - smoothstep(5.15, 5.75, m));
      float wheel = smoothstep(5.15, 5.8, m);
      spin = uTime * (0.07 * mandala + 0.045 * wheel);
    }
    float cs = cos(spin);
    float sn = sin(spin);
    pos.xy = mat2(cs, -sn, sn, cs) * pos.xy;
    pos.xy += uPointer * 0.18;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;

    // Animated celestial twinkle / scintillation for shining planets & stars
    float twinkleWave = 0.5 + 0.5 * sin(uTime * (1.6 + aSeed * 3.4) + aSeed * 62.8318);
    float sparkle = pow(twinkleWave, 3.2) * (1.0 - uReduced * 0.6);
    float isCore = 1.0 - step(0.5, aBand);
    float isCorona = step(1.5, aBand);

    float px = 1.15 + aSeed * 0.7;
    float core = isCore * sunMix * 2.15;
    float orbitGlow = isCore * smoothstep(0.55, 1.0, m) * (1.0 - smoothstep(1.15, 1.75, m)) * 0.65;
    float lightBoost = uLight * (0.48 + isCore * 0.95 + sparkle * 1.45);
    gl_PointSize = (px + core + orbitGlow + lightBoost) * uPixelRatio;

    // Dark theme palette (preserved: radiant ivory-white & warm gold)
    vec3 white = vec3(1.0, 0.985, 0.94);
    vec3 gold = vec3(0.95, 0.8, 0.5);
    float warm = sunMix * (0.22 + isCore * 0.7);
    float shani = isCore * smoothstep(0.45, 0.95, m) * (1.0 - smoothstep(1.2, 1.8, m));
    float blendWarm = clamp(warm + shani * 0.85, 0.0, 1.0);
    vec3 darkCol = mix(white, gold, blendWarm);

    // Light theme luminous celestial palette:
    // Rich saturated solar-amber, burnished gold, and celestial jewel planets with crisp pinpoint shine
    vec3 deepGold = vec3(0.62, 0.35, 0.04);
    vec3 moltenGold = vec3(0.88, 0.52, 0.06);
    vec3 brightSun = vec3(0.98, 0.74, 0.18);
    vec3 celestialIndigo = vec3(0.18, 0.30, 0.58);
    vec3 roseCopper = vec3(0.76, 0.32, 0.12);

    // Distinct jewel tones for orbiting planets while keeping Sun & Shani fiercely golden
    float jewelPick = fract(aSeed * 7.31);
    vec3 bodyTone = mix(deepGold, moltenGold, smoothstep(0.12, 0.88, aSeed));
    bodyTone = mix(bodyTone, celestialIndigo, step(0.74, jewelPick) * (1.0 - sunMix * 0.78) * 0.80);
    bodyTone = mix(bodyTone, roseCopper, step(0.56, jewelPick) * (1.0 - step(0.74, jewelPick)) * 0.55);

    vec3 lightCol = mix(bodyTone, moltenGold, blendWarm);
    lightCol = mix(lightCol, brightSun, isCore * (0.36 + sparkle * 0.42));
    lightCol = mix(lightCol, vec3(0.84, 0.56, 0.10), isCorona * 0.65);
    // Warm sunlit metallic glint on twinkling peaks
    lightCol = mix(lightCol, vec3(1.0, 0.88, 0.42), sparkle * 0.46);

    vColor = mix(darkCol, lightCol, uLight);
    vSparkle = sparkle;
    vLight = uLight;
    vCore = isCore;

    float alpha = 0.78 + isCore * 0.22;
    float onStars = smoothstep(3.2, 3.85, m) * (1.0 - smoothstep(4.15, 4.8, m));
    float keep = step(0.955, fract(sin(aSeed * 91.13) * 43758.5));
    float darkAlpha = mix(alpha, keep * 0.9, onStars);
    float lightAlpha = clamp(darkAlpha * (0.90 + isCore * 0.14 + sparkle * 0.20), 0.0, 1.0);
    vAlpha = mix(darkAlpha, lightAlpha, uLight);
  }
`;

const fragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;
  varying float vLight;
  varying float vCore;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.49) discard;

    if (vLight > 0.5) {
      // Luminous sunlit star/planet kernel: crisp metallic gold rim + pinpoint sunlit glint + 4-point sparkle flare
      float disc = smoothstep(0.48, 0.10, d);
      float hotCenter = exp(-d * d * 40.0);
      float crossFlare = exp(-abs(c.x) * 16.0) * exp(-abs(c.y) * 4.2)
                       + exp(-abs(c.y) * 16.0) * exp(-abs(c.x) * 4.2);
      float flareAmt = clamp(crossFlare * vSparkle * (0.55 + vCore * 0.45), 0.0, 0.9);
      vec3 gleam = mix(vColor, vec3(1.0, 0.96, 0.78), clamp(hotCenter * (0.35 + vSparkle * 0.52 + vCore * 0.22), 0.0, 0.88));
      float outAlpha = clamp((disc * 0.92 + flareAmt * 0.60) * vAlpha, 0.0, 1.0);
      gl_FragColor = vec4(gleam, outAlpha);
    } else {
      if (d > 0.46) discard;
      float edge = smoothstep(0.46, 0.18, d);
      gl_FragColor = vec4(vColor, edge * vAlpha);
    }
  }
`;

/** One GPU particle buffer. Positions lerp in the vertex shader; scroll sets uMorph. */
export function MorphField({ light = false }: { light?: boolean }) {
  const points = useRef<THREE.Points>(null!);
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uMorph: { value: 0 },
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      uReduced: { value: motion.reduced ? 1 : 0 },
      uLight: { value: light ? 1 : 0 },
      uPointer: { value: new THREE.Vector2() },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: light ? THREE.NormalBlending : THREE.AdditiveBlending,
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    material.uniforms.uLight.value = light ? 1 : 0;
    material.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    material.needsUpdate = true;
  }, [light, material]);

  const geometry = useMemo(() => {
    const targets = buildTargets(particleCount());
    const geo = new THREE.BufferGeometry();
    targets.positions.forEach((positions, index) => {
      geo.setAttribute(`t${index}`, new THREE.BufferAttribute(positions, 3));
    });
    geo.setAttribute('position', new THREE.BufferAttribute(targets.positions[0].slice(), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(targets.seed, 1));
    geo.setAttribute('aBand', new THREE.BufferAttribute(targets.band, 1));
    return geo;
  }, []);

  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  useFrame(({ clock, gl }) => {
    const reduced = motion.reduced;
    material.uniforms.uMorph.value = reduced ? 0 : motion.morph;
    material.uniforms.uTime.value = reduced ? 0 : clock.elapsedTime;
    material.uniforms.uReduced.value = reduced ? 1 : 0;
    material.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
    const pointer = material.uniforms.uPointer.value as THREE.Vector2;
    pointer.x += (motion.pointer.x - pointer.x) * 0.04;
    pointer.y += (motion.pointer.y - pointer.y) * 0.04;
  });

  return <points ref={points} geometry={geometry} material={material} frustumCulled={false} />;
}
