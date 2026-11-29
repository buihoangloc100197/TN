'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

function createRadialGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, innerHex);
    g.addColorStop(0.35, midHex);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createButterflyWingGeo(sign: 1 | -1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(sign * 0.14, 0.24, sign * 0.34, 0.22, sign * 0.28, 0.04);
  shape.bezierCurveTo(sign * 0.24, -0.02, sign * 0.12, -0.02, sign * 0.18, -0.1);
  shape.bezierCurveTo(sign * 0.24, -0.2, sign * 0.08, -0.24, 0, -0.06);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape, 18);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a classic notched lotus lily pad leaf shape lying flat on the XZ plane.
 */
function createLilyPadGeometry(radius: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const notchAngle = 0.28;
  shape.moveTo(0, 0);
  const segs = 48;
  for (let i = 0; i <= segs; i++) {
    const a = notchAngle + (i / segs) * (Math.PI * 2 - notchAngle * 2);
    const wave = 1 + Math.sin(a * 7) * 0.022;
    shape.lineTo(Math.cos(a) * radius * wave, Math.sin(a) * radius * wave);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape, 24);
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom GLSL Lily Pad Shader with radial botanical leaf veins, lush emerald gradient,
 * and subtle moonlit rim dew.
 */
function createLilyPadShaderMaterial(tintHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTint: { value: new THREE.Color(tintHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying vec3 vLocalPos;

      void main() {
        float r = length(vLocalPos.xz);
        float ang = atan(vLocalPos.z, vLocalPos.x);

        // Radial botanical leaf veins radiating from stem center
        float veins = pow(abs(sin(ang * 9.0)), 14.0) * 0.22;
        vec3 innerCol = vec3(0.16, 0.56, 0.34);
        vec3 outerCol = vec3(0.05, 0.32, 0.22);
        vec3 col = mix(innerCol, outerCol, clamp(r * 1.15, 0.0, 1.0)) * uTint;
        col += vec3(0.32, 0.82, 0.52) * veins;

        // Soft dew rim highlight
        float rim = smoothstep(0.62, 0.95, r) * 0.18;
        col += vec3(0.45, 0.95, 0.78) * rim;

        gl_FragColor = vec4(col, 0.96);
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Custom GLSL Moonlit Pond Water Shader with animated concentric ripples,
 * shimmering moonlight reflections, and soft feathered shoreline blending into #050914.
 */
function createPondWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - vec2(0.5)) * 2.0;
        float r = length(p);

        // Soft organic shoreline edge mask
        float edgeNoise = sin(atan(p.y, p.x) * 4.0) * 0.04 + cos(atan(p.y, p.x) * 7.0) * 0.025;
        float pondMask = smoothstep(1.0, 0.62, r + edgeNoise);
        if (pondMask < 0.01) discard;

        // Animated concentric water ripples from lily pads & lotus
        float d1 = length(p - vec2(-0.18, 0.05));
        float d2 = length(p - vec2(0.32, -0.12));
        float ripple1 = sin(d1 * 24.0 - uTime * 2.4) * exp(-d1 * 2.4);
        float ripple2 = sin(d2 * 22.0 - uTime * 2.0 + 1.5) * exp(-d2 * 2.6);
        float ripples = (ripple1 + ripple2) * 0.5;

        // Deep moonlit sapphire-teal pond base
        vec3 deepCol = vec3(0.03, 0.14, 0.26);
        vec3 shallowCol = vec3(0.06, 0.28, 0.42);
        vec3 col = mix(shallowCol, deepCol, clamp(r * 0.9, 0.0, 1.0));

        // Shimmering cyan-silver water highlights on ripple crests
        float caustic = smoothstep(0.18, 0.68, ripples) * 0.38;
        col += vec3(0.38, 0.86, 1.0) * caustic;

        // Subtle pink-violet reflection of the lotus flowers above
        float lotusRefl = exp(-length(p - vec2(0.05, 0.08)) * 2.4) * 0.22;
        col += vec3(0.95, 0.45, 0.72) * lotusRefl;

        gl_FragColor = vec4(col, pondMask * 0.86);
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Creates a tapered single grass blade geometry for GPU InstancedMesh meadow.
 */
function createGrassBladeGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(0.055, 0.68, 1, 5);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) + 0.34; // Shift pivot to ground base y = 0
    const t = Math.max(0, Math.min(1, y / 0.68));
    // Taper to fine blade tip + natural outward bend
    pos.setXYZ(i, x * (1.0 - t * 0.92), y, Math.pow(t, 2.0) * 0.14);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * C-infinity smooth mathematical 3D dome & breeze shader for 1536px HD rotating lotus flowers.
 */
function createCrispLotusMaterial(
  texture: THREE.Texture,
  tintHex: number,
  phase: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: texture },
      uTime: { value: 0 },
      uPhase: { value: phase },
      uTint: { value: new THREE.Color(tintHex) },
      uMouse: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPhase;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 pos = position;

        vec2 centered = uv - vec2(0.5);
        float dist = length(centered);
        float angle = atan(centered.y, centered.x);

        float smoothDome = cos(min(dist * 2.0, 1.5707)) * 0.22;
        float petalWave = sin(uTime * 1.3 + uPhase + angle * 2.0 - dist * 3.2)
          * smoothstep(0.14, 0.5, dist) * 0.04;

        pos.z += smoothDome + petalWave;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uPhase;
      uniform vec3 uTint;
      uniform vec2 uMouse;
      varying vec2 vUv;

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.02) discard;

        vec3 col = tex.rgb * uTint;
        float shimmerWave = sin((vUv.x * 4.5 + vUv.y * 2.5) - uTime * 1.15 + uPhase + uMouse.x * 1.2);
        float shimmer = smoothstep(0.58, 1.0, shimmerWave) * 0.09;
        float dist = length(vUv - vec2(0.5));
        float heartGlow = (1.0 - smoothstep(0.0, 0.34, dist)) * 0.14;

        col += col * (shimmer + heartGlow);
        gl_FragColor = vec4(col, tex.a);
        #include <colorspace_fragment>
      }
    `,
  });
}

interface FrogRig {
  group: THREE.Group;
  throat: THREE.Mesh;
  baseY: number;
  phase: number;
  hopTimer: number;
}

/**
 * Builds an articulated glossy 3D green tree frog sitting on a lily pad
 * with realistic rounded body, folded legs, prominent golden eyes, and breathing throat sac.
 */
function build3DFrog(
  skinHex: number,
  bellyHex: number,
  track: <T extends { dispose: () => void }>(r: T) => T
): FrogRig {
  const group = new THREE.Group();

  const skinMat = track(
    new THREE.MeshPhysicalMaterial({
      color: skinHex,
      emissive: 0x064e3b,
      emissiveIntensity: 0.25,
      roughness: 0.22,
      metalness: 0.05,
      clearcoat: 0.72,
      clearcoatRoughness: 0.15,
    })
  );
  const bellyMat = track(
    new THREE.MeshStandardMaterial({
      color: bellyHex,
      roughness: 0.45,
    })
  );
  const eyeGoldMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xca8a04,
      emissiveIntensity: 0.35,
      roughness: 0.15,
    })
  );
  const pupilMat = track(
    new THREE.MeshBasicMaterial({ color: 0x050509 })
  );

  // Thân ếch tròn mượt nghiêng tự nhiên
  const bodyGeo = track(new THREE.SphereGeometry(0.16, 20, 16));
  const body = new THREE.Mesh(bodyGeo, skinMat);
  body.scale.set(1.05, 0.78, 1.25);
  body.position.set(0, 0.12, 0);
  body.rotation.x = -0.25;
  group.add(body);

  // Bụng kem mềm
  const bellyGeo = track(new THREE.SphereGeometry(0.13, 16, 12));
  const belly = new THREE.Mesh(bellyGeo, bellyMat);
  belly.scale.set(0.95, 0.65, 1.05);
  belly.position.set(0, 0.08, 0.03);
  group.add(belly);

  // Đầu & cổ họng phồng thở
  const headGeo = track(new THREE.SphereGeometry(0.125, 20, 16));
  const head = new THREE.Mesh(headGeo, skinMat);
  head.scale.set(1.12, 0.72, 1.05);
  head.position.set(0, 0.21, 0.14);
  group.add(head);

  const throatGeo = track(new THREE.SphereGeometry(0.085, 16, 12));
  const throat = new THREE.Mesh(throatGeo, bellyMat);
  throat.position.set(0, 0.15, 0.17);
  group.add(throat);

  // Đôi mắt lồi vàng rực với đồng tử đen bóng
  const eyeGeo = track(new THREE.SphereGeometry(0.044, 16, 12));
  const pupilGeo = track(new THREE.SphereGeometry(0.024, 12, 10));
  [-1, 1].forEach((side) => {
    const eye = new THREE.Mesh(eyeGeo, eyeGoldMat);
    eye.position.set(side * 0.075, 0.28, 0.17);
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(side * 0.086, 0.285, 0.205);
    group.add(eye, pupil);
  });

  // Đôi chân sau gập tự nhiên + chân trước chống lên lá sen
  const thighGeo = track(new THREE.SphereGeometry(0.082, 14, 12));
  const footGeo = track(new THREE.SphereGeometry(0.045, 12, 10));
  [-1, 1].forEach((side) => {
    const thigh = new THREE.Mesh(thighGeo, skinMat);
    thigh.scale.set(0.75, 0.85, 1.45);
    thigh.position.set(side * 0.135, 0.085, -0.04);
    thigh.rotation.y = side * 0.35;

    const frontLeg = new THREE.Mesh(footGeo, skinMat);
    frontLeg.scale.set(0.65, 1.5, 0.65);
    frontLeg.position.set(side * 0.095, 0.06, 0.15);
    frontLeg.rotation.z = -side * 0.22;

    const backFoot = new THREE.Mesh(footGeo, skinMat);
    backFoot.scale.set(1.2, 0.32, 1.4);
    backFoot.position.set(side * 0.16, 0.02, 0.04);

    group.add(thigh, frontLeg, backFoot);
  });

  return {
    group,
    throat,
    baseY: 0.02,
    phase: Math.random() * Math.PI * 2,
    hopTimer: 2 + Math.random() * 4,
  };
}

interface FreeFlightAgent {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  target: THREE.Vector3;
  speed: number;
  turnRate: number;
  bankAngle: number;
  scaleFactor: number;
  phase: number;
}

/**
 * Picks open-sky flight targets cleanly ABOVE and AROUND the right-side Lotus Pond
 * so birds soar naturally without blocking or clashing with the left ZOREN headline.
 */
function pickGracefulSkyTarget(preferGarden: boolean): THREE.Vector3 {
  if (preferGarden && Math.random() < 0.6) {
    return new THREE.Vector3(
      0.8 + Math.random() * 5.2,
      0.8 + Math.random() * 2.4,
      -1.6 + Math.random() * 2.6
    );
  }
  return new THREE.Vector3(
    -3.2 + Math.random() * 9.8,
    1.65 + Math.random() * 1.75,
    -2.6 + Math.random() * 3.4
  );
}

function createLeftSpawnAgent(index: number, speedRange: [number, number]): FreeFlightAgent {
  const startX = -10.5 - index * 1.1;
  const startY = 1.9 + Math.random() * 1.4;
  const startZ = -2.2 + Math.random() * 2.8;
  const speed = speedRange[0] + Math.random() * (speedRange[1] - speedRange[0]);

  return {
    pos: new THREE.Vector3(startX, startY, startZ),
    vel: new THREE.Vector3(speed, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.3),
    target: pickGracefulSkyTarget(index % 2 === 0),
    speed,
    turnRate: 1.35 + Math.random() * 0.85,
    bankAngle: 0,
    scaleFactor: 0.85 + Math.random() * 0.25,
    phase: Math.random() * Math.PI * 2,
  };
}

function stepFreeFlight(
  agent: FreeFlightAgent,
  dt: number,
  tmpDesired: THREE.Vector3,
  tmpOldDir: THREE.Vector3,
  preferGarden: boolean
) {
  tmpOldDir.copy(agent.vel).normalize();
  tmpDesired.subVectors(agent.target, agent.pos);
  if (tmpDesired.length() < 1.2) {
    agent.target.copy(pickGracefulSkyTarget(preferGarden));
    tmpDesired.subVectors(agent.target, agent.pos);
  }
  tmpDesired.normalize().multiplyScalar(agent.speed);
  agent.vel.lerp(tmpDesired, Math.min(1, dt * agent.turnRate));
  if (agent.vel.lengthSq() > 0.0001) {
    agent.vel.setLength(agent.speed);
  }
  agent.pos.addScaledVector(agent.vel, dt);

  if (agent.pos.y < 1.0) agent.vel.y += 1.5 * dt;
  if (agent.pos.y > 3.5) agent.vel.y -= 1.5 * dt;

  const turnCrossY =
    tmpOldDir.x * (agent.vel.z / agent.speed) -
    tmpOldDir.z * (agent.vel.x / agent.speed);
  const targetBank = Math.max(-0.52, Math.min(0.52, turnCrossY * 6.0));
  agent.bankAngle += (targetBank - agent.bankAngle) * Math.min(1, dt * 4.5);
}

interface FlowerRig {
  mesh: THREE.Mesh;
  halo: THREE.Sprite;
  mat: THREE.ShaderMaterial;
  basePos: THREE.Vector3;
  spinSpeed: number;
  phase: number;
}

interface LilyPadRig {
  group: THREE.Group;
  baseY: number;
  phase: number;
  frog?: FrogRig;
}

interface GlbBirdRig {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  action: THREE.AnimationAction | null;
  agent: FreeFlightAgent;
  preferGarden: boolean;
}

interface ButterflyRig {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  flapSpeed: number;
  agent: FreeFlightAgent;
}

export interface HeroThreeBrandStageProps {
  className?: string;
}

/**
 * Living Three.js Botanical Pond & Avian Ecosystem for the ZOREN Hero:
 * - Slowly rotating 1536px HD macro lotus blossoms with glowing pollen
 * - Shimmering moonlit pond with animated water ripples, 5 floating lily pads,
 *   3 glossy 3D green frogs breathing & hopping on the leaves, and 320 swaying grass blades
 * - Real 3D rigged GLB birds (Parrot/Stork/Flamingo) & 3D butterflies spawning from the left
 *   and soaring gracefully in the open upper/right sky without overlapping the Hero typography.
 */
export function HeroThreeBrandStage({ className = '' }: HeroThreeBrandStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    let width = Math.max(container.clientWidth, 320);
    let height = Math.max(container.clientHeight, 360);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
    camera.position.set(0, 0.45, 10.4);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.5));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0b2027, 1.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 8, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.8);
    rimLight.position.set(-5, 3, -4);
    scene.add(rimLight);

    const cursorLight = new THREE.PointLight(0x7dd3fc, 16, 14, 1.5);
    cursorLight.position.set(3, 1.5, 4);
    scene.add(cursorLight);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    const texLoader = new THREE.TextureLoader();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const loadTex = (url: string) => {
      const tex = texLoader.load(url);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = Math.min(16, maxAniso);
      return track(tex);
    };

    const texFlowerPink = loadTex('/images/three/flower-pink.png');
    const texFlowerViolet = loadTex('/images/three/flower-violet.png');
    const texPetalPink = loadTex('/images/three/petal-pink.png');
    const texPetalBlue = loadTex('/images/three/petal-blue.png');

    const glowPinkTex = track(
      createRadialGlowTexture('rgba(244, 114, 182, 0.4)', 'rgba(139, 92, 246, 0.14)')
    );
    const glowBlueTex = track(
      createRadialGlowTexture('rgba(56, 189, 248, 0.34)', 'rgba(99, 102, 241, 0.12)')
    );
    const bokehTex = track(
      createRadialGlowTexture('rgba(255, 255, 255, 1)', 'rgba(254, 240, 138, 0.55)')
    );

    // =========================================================================
    // 1. KHU VƯỜN HOA SEN XOAY + AO NHỎ + LÁ SEN + 3 CHÚ ẾCH + LỚP CỎ XANH
    // =========================================================================
    const gardenGroup = new THREE.Group();
    scene.add(gardenGroup);

    // --- 1A. Mặt ao nhỏ gợn sóng ánh trăng phía dưới cụm hoa ---
    const pondGeo = track(new THREE.PlaneGeometry(7.6, 4.4, 1, 1));
    pondGeo.rotateX(-Math.PI / 2);
    const pondMat = track(createPondWaterMaterial());
    const pondMesh = new THREE.Mesh(pondGeo, pondMat);
    pondMesh.position.set(0.15, -1.68, 0.1);
    gardenGroup.add(pondMesh);

    // --- 1B. 5 Chiếc lá sen nổi trên mặt ao + 3 chú ếch xanh 3D ngồi trên lá ---
    const padMatBright = track(createLilyPadShaderMaterial(0xffffff));
    const padMatDeep = track(createLilyPadShaderMaterial(0xbbf7d0));
    const padSpecs = [
      { x: -1.45, z: 0.72, r: 0.74, rotY: 0.6, hasFrog: true, frogSkin: 0x22c55e, frogBelly: 0xecfccb, frogRot: 0.45 },
      { x: 0.32, z: 0.96, r: 0.84, rotY: -0.9, hasFrog: true, frogSkin: 0x4ade80, frogBelly: 0xfef9c3, frogRot: -0.35 },
      { x: 1.82, z: 0.42, r: 0.68, rotY: 2.1, hasFrog: true, frogSkin: 0x16a34a, frogBelly: 0xd9f99d, frogRot: -0.85 },
      { x: -0.62, z: -0.35, r: 0.64, rotY: 1.4, hasFrog: false, frogSkin: 0, frogBelly: 0, frogRot: 0 },
      { x: 1.15, z: -0.58, r: 0.58, rotY: -2.2, hasFrog: false, frogSkin: 0, frogBelly: 0, frogRot: 0 },
    ];

    const lilyPads: LilyPadRig[] = padSpecs.map((ps, idx) => {
      const padGroup = new THREE.Group();
      padGroup.position.set(ps.x, -1.64, ps.z);

      const padGeo = track(createLilyPadGeometry(ps.r));
      const padMesh = new THREE.Mesh(padGeo, idx % 2 === 0 ? padMatBright : padMatDeep);
      padMesh.rotation.y = ps.rotY;
      padGroup.add(padMesh);

      let frog: FrogRig | undefined;
      if (ps.hasFrog) {
        frog = build3DFrog(ps.frogSkin, ps.frogBelly, track);
        frog.group.scale.setScalar(0.95 + (idx === 1 ? 0.18 : 0));
        frog.group.position.set(0, 0.02, 0);
        frog.group.rotation.y = ps.frogRot;
        padGroup.add(frog.group);
      }

      gardenGroup.add(padGroup);
      return {
        group: padGroup,
        baseY: -1.64,
        phase: idx * 1.35,
        frog,
      };
    });

    // --- 1C. Lớp cỏ xanh 3D đung đưa quanh bờ ao (320 lá cỏ InstancedMesh) ---
    const grassCount = 320;
    const grassBladeGeo = track(createGrassBladeGeometry());
    const grassMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x15803d,
        emissive: 0x052e16,
        emissiveIntensity: 0.45,
        roughness: 0.55,
        side: THREE.DoubleSide,
      })
    );
    const grassInstanced = new THREE.InstancedMesh(grassBladeGeo, grassMat, grassCount);
    const grassBaseData: Array<{
      x: number;
      y: number;
      z: number;
      rotY: number;
      scaleY: number;
      phase: number;
    }> = [];
    const dummy = new THREE.Object3D();
    const grassPalette = [
      new THREE.Color(0x16a34a),
      new THREE.Color(0x22c55e),
      new THREE.Color(0x0d9488),
      new THREE.Color(0x4ade80),
    ];

    for (let i = 0; i < grassCount; i++) {
      // Bố trí cỏ ôm lấy bờ ao hình elip phía dưới & hai bên
      const angle = (i / grassCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
      const ringRadius = 1.0 + Math.random() * 0.52;
      const gx = 0.15 + Math.cos(angle) * 3.15 * ringRadius;
      const gz = 0.1 + Math.sin(angle) * 1.65 * ringRadius;
      const gy = -1.74 + (Math.random() - 0.5) * 0.05;
      const rotY = Math.random() * Math.PI * 2;
      const scaleY = 0.65 + Math.random() * 0.95;

      grassBaseData.push({ x: gx, y: gy, z: gz, rotY, scaleY, phase: Math.random() * Math.PI * 2 });

      dummy.position.set(gx, gy, gz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, scaleY, 1);
      dummy.updateMatrix();
      grassInstanced.setMatrixAt(i, dummy.matrix);
      grassInstanced.setColorAt(i, grassPalette[i % grassPalette.length]);
    }
    grassInstanced.instanceMatrix.needsUpdate = true;
    if (grassInstanced.instanceColor) grassInstanced.instanceColor.needsUpdate = true;
    gardenGroup.add(grassInstanced);

    // --- 1D. 3 Đóa hoa sen Ultra-HD 1536px xoay uyển chuyển phía trên mặt ao ---
    const flowerGeo = track(new THREE.PlaneGeometry(1, 1, 28, 28));
    const flowerSpecs = [
      {
        tex: texFlowerPink,
        haloTex: glowPinkTex,
        scale: 3.45,
        pos: new THREE.Vector3(0.05, 0.18, 0.35),
        spinSpeed: 0.14,
        tint: 0xffffff,
        phase: 0.0,
      },
      {
        tex: texFlowerViolet,
        haloTex: glowBlueTex,
        scale: 2.75,
        pos: new THREE.Vector3(1.92, 1.15, -0.45),
        spinSpeed: -0.18,
        tint: 0xf5f9ff,
        phase: 1.9,
      },
      {
        tex: texFlowerViolet,
        haloTex: glowBlueTex,
        scale: 2.1,
        pos: new THREE.Vector3(-1.55, -0.28, -0.2),
        spinSpeed: 0.16,
        tint: 0xe0f2fe,
        phase: 3.6,
      },
    ];

    const flowerRigs: FlowerRig[] = flowerSpecs.map((spec) => {
      const haloMat = track(
        new THREE.SpriteMaterial({
          map: spec.haloTex,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(spec.pos.x, spec.pos.y, spec.pos.z - 0.18);
      halo.scale.setScalar(spec.scale * 1.12);
      gardenGroup.add(halo);

      const mat = track(createCrispLotusMaterial(spec.tex, spec.tint, spec.phase));
      const mesh = new THREE.Mesh(flowerGeo, mat);
      mesh.scale.setScalar(spec.scale);
      mesh.position.copy(spec.pos);
      gardenGroup.add(mesh);

      return {
        mesh,
        halo,
        mat,
        basePos: spec.pos.clone(),
        spinSpeed: spec.spinSpeed,
        phase: spec.phase,
      };
    });

    // =========================================================================
    // 2. 5 CHIM 3D GLB VỖ CÁNH THẬT (KHÔNG CÒN CHIM 2D BỊ MÉO ĐÈ CHỮ ZOREN)
    // =========================================================================
    const glbBirds: GlbBirdRig[] = [];
    let isDisposed = false;
    const gltfLoader = new GLTFLoader();

    const glbSpecs = [
      { url: '/models/Parrot.glb', scale: 0.016, emissive: 0x0ea5e9, preferGarden: true },
      { url: '/models/Stork.glb', scale: 0.015, emissive: 0x818cf8, preferGarden: false },
      { url: '/models/Flamingo.glb', scale: 0.013, emissive: 0xf472b6, preferGarden: true },
      { url: '/models/Parrot.glb', scale: 0.013, emissive: 0x22d3ee, preferGarden: true },
      { url: '/models/Stork.glb', scale: 0.012, emissive: 0xfbbf24, preferGarden: false },
    ];

    glbSpecs.forEach((spec, idx) => {
      gltfLoader.load(
        spec.url,
        (gltf) => {
          if (isDisposed) return;
          const model = gltf.scene;
          model.scale.setScalar(spec.scale);
          model.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const m = child as THREE.Mesh;
              if (m.geometry) m.geometry.computeVertexNormals();
              if (m.material) {
                const mats = Array.isArray(m.material) ? m.material : [m.material];
                mats.forEach((mat) => {
                  if ('flatShading' in mat) (mat as THREE.MeshStandardMaterial).flatShading = false;
                  if ('emissive' in mat) {
                    (mat as THREE.MeshStandardMaterial).emissive = new THREE.Color(spec.emissive);
                    (mat as THREE.MeshStandardMaterial).emissiveIntensity = 0.28;
                  }
                  mat.needsUpdate = true;
                });
              }
            }
          });

          const pivot = new THREE.Group();
          pivot.add(model);
          scene.add(pivot);

          const mixer = new THREE.AnimationMixer(model);
          let action: THREE.AnimationAction | null = null;
          if (gltf.animations[0]) {
            action = mixer.clipAction(gltf.animations[0]);
            action.timeScale = 1.25 + (idx % 3) * 0.14;
            action.time = idx * 0.35;
            action.play();
          }

          const agent = createLeftSpawnAgent(idx, [1.8, 2.55]);
          if (idx < 2) {
            agent.pos.set(0.5 + idx * 2.8, 2.35 + idx * 0.3, -1.2);
          }

          glbBirds.push({
            root: pivot,
            mixer,
            action,
            agent,
            preferGarden: spec.preferGarden,
          });
        },
        undefined,
        () => {}
      );
    });

    // =========================================================================
    // 3. 5 BƯỚM 3D PHÁT SÁNG VỖ CÁNH QUANH HOA & AO SEN
    // =========================================================================
    const bWingLGeo = track(createButterflyWingGeo(-1));
    const bWingRGeo = track(createButterflyWingGeo(1));
    const bColors = [0xf9a8d4, 0x7dd3fc, 0xfef08a, 0xc4b5fd, 0x6ee7b7];
    const butterflies: ButterflyRig[] = bColors.map((hex, idx) => {
      const bRoot = new THREE.Group();
      const bMat = track(
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
        })
      );
      const leftWing = new THREE.Mesh(bWingLGeo, bMat);
      const rightWing = new THREE.Mesh(bWingRGeo, bMat);
      bRoot.add(leftWing, rightWing);
      scene.add(bRoot);

      const agent = createLeftSpawnAgent(idx, [1.05, 1.55]);
      agent.turnRate = 2.2 + Math.random() * 1.0;
      if (idx < 3) {
        agent.pos.set(1.2 + idx * 1.6, 0.2 + idx * 0.6, 0.5);
      }

      return {
        root: bRoot,
        leftWing,
        rightWing,
        flapSpeed: 12.5 + idx * 1.3,
        agent,
      };
    });

    // =========================================================================
    // 4. PHẤN HOA VÀNG BAY LÊN + CÁNH HOA RƠI NHẸ
    // =========================================================================
    const pollenCount = 95;
    const polPos = new Float32Array(pollenCount * 3);
    const polSpeed = new Float32Array(pollenCount);
    const polPhase = new Float32Array(pollenCount);
    const polCol = new Float32Array(pollenCount * 3);
    const cGold = new THREE.Color(0xfef08a);
    const cPink = new THREE.Color(0xf9a8d4);
    const cCyan = new THREE.Color(0x7dd3fc);

    for (let i = 0; i < pollenCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * 2.8;
      polPos[i * 3] = Math.cos(ang) * rad;
      polPos[i * 3 + 1] = -1.4 + Math.random() * 4.0;
      polPos[i * 3 + 2] = (Math.random() - 0.5) * 2.2;
      polSpeed[i] = 0.26 + Math.random() * 0.42;
      polPhase[i] = Math.random() * Math.PI * 2;
      const c = i % 3 === 0 ? cGold : i % 3 === 1 ? cPink : cCyan;
      polCol[i * 3] = c.r;
      polCol[i * 3 + 1] = c.g;
      polCol[i * 3 + 2] = c.b;
    }
    const polGeo = track(new THREE.BufferGeometry());
    polGeo.setAttribute('position', new THREE.BufferAttribute(polPos, 3));
    polGeo.setAttribute('color', new THREE.BufferAttribute(polCol, 3));
    const polMat = track(
      new THREE.PointsMaterial({
        size: 0.15,
        map: bokehTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    gardenGroup.add(new THREE.Points(polGeo, polMat));

    const petalGeo = track(new THREE.PlaneGeometry(0.3, 0.3, 6, 6));
    const pPosAttr = petalGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pPosAttr.count; i++) {
      const px = pPosAttr.getX(i);
      const py = pPosAttr.getY(i);
      pPosAttr.setZ(i, (px * px + py * py) * 1.15);
    }
    petalGeo.computeVertexNormals();

    const petalMatPink = track(
      new THREE.MeshBasicMaterial({
        map: texPetalPink,
        transparent: true,
        opacity: 0.86,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const petalMatBlue = track(
      new THREE.MeshBasicMaterial({
        map: texPetalBlue,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );

    const driftingPetals: Array<{
      mesh: THREE.Mesh;
      speedY: number;
      windX: number;
      swayFreq: number;
      phase: number;
      spin: THREE.Vector3;
    }> = [];

    for (let i = 0; i < 20; i++) {
      const pm = new THREE.Mesh(petalGeo, i % 3 === 0 ? petalMatBlue : petalMatPink);
      pm.position.set(
        -8.5 + Math.random() * 17.5,
        -3.2 + Math.random() * 7.2,
        (Math.random() - 0.4) * 4.4
      );
      pm.scale.setScalar(0.6 + Math.random() * 0.65);
      scene.add(pm);
      driftingPetals.push({
        mesh: pm,
        speedY: 0.2 + Math.random() * 0.22,
        windX: 0.38 + Math.random() * 0.42,
        swayFreq: 0.85 + Math.random() * 0.85,
        phase: Math.random() * Math.PI * 2,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 0.9,
          (Math.random() - 0.5) * 1.15,
          (Math.random() - 0.5) * 0.8
        ),
      });
    }

    const updateLayout = () => {
      const isDesktop = width >= 980;
      gardenGroup.position.set(isDesktop ? 3.25 : 0.2, isDesktop ? -0.35 : -0.45, 0);
      gardenGroup.scale.setScalar(isDesktop ? 0.96 : 0.72);
    };
    updateLayout();

    let ptrX = 0;
    let ptrY = 0;
    let smoothX = 0;
    let smoothY = 0;

    const onPointerMove = (e: PointerEvent) => {
      const r = container.getBoundingClientRect();
      if (!r.width || !r.height) return;
      ptrX = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ptrY = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let isVisible = true;
    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.04 }
    );
    io.observe(container);

    const onResize = () => {
      if (!container) return;
      width = Math.max(container.clientWidth, 320);
      height = Math.max(container.clientHeight, 360);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      updateLayout();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    let rafId = 0;
    let prevT = performance.now() * 0.001;
    const tmpDesired = new THREE.Vector3();
    const tmpOldDir = new THREE.Vector3();
    const tmpLookTarget = new THREE.Vector3();

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      if (!isVisible) {
        prevT = performance.now() * 0.001;
        return;
      }

      const nowT = performance.now() * 0.001;
      const dt = Math.min(0.05, Math.max(0.001, nowT - prevT));
      prevT = nowT;
      const t = prefersReducedMotion ? 1.0 : nowT;

      smoothX += (ptrX - smoothX) * 0.045;
      smoothY += (ptrY - smoothY) * 0.045;

      camera.position.x = smoothX * 0.48;
      camera.position.y = 0.45 - smoothY * 0.24;
      camera.lookAt(0, -0.05, 0);

      cursorLight.position.set(smoothX * 4.5 + 1.8, -smoothY * 2.2 + 1.2, 4.2);
      pondMat.uniforms.uTime.value = t;

      // 1. Cụm hoa sen xoay êm ái & thở nhẹ
      flowerRigs.forEach((f) => {
        f.mat.uniforms.uTime.value = t;
        f.mat.uniforms.uMouse.value.set(smoothX, smoothY);
        const bobY = Math.sin(t * 0.8 + f.phase) * 0.065;
        f.mesh.position.y = f.basePos.y + bobY;
        f.halo.position.y = f.basePos.y + bobY;
        f.halo.material.opacity = 0.56 + Math.sin(t * 1.4 + f.phase) * 0.16;

        // Hiệu ứng xoay tròn mềm mại liên tục cho từng đóa hoa sen
        if (!prefersReducedMotion) {
          f.mesh.rotation.z += f.spinSpeed * dt;
        }
        f.mesh.rotation.y = smoothX * 0.2;
        f.mesh.rotation.x = -smoothY * 0.12;
      });

      // 2. Lá sen bập bềnh trên gợn nước & 3 chú ếch thở cổ họng / bật nhảy nhẹ
      lilyPads.forEach((lp) => {
        const waveY = Math.sin(t * 1.65 + lp.phase) * 0.028;
        lp.group.position.y = lp.baseY + waveY;
        lp.group.rotation.z = Math.cos(t * 1.3 + lp.phase) * 0.035;
        lp.group.rotation.x = Math.sin(t * 1.1 + lp.phase) * 0.025;

        if (lp.frog && !prefersReducedMotion) {
          const fg = lp.frog;
          // Phồng cổ họng thở tự nhiên
          const breath = 1.0 + Math.sin(t * 3.4 + fg.phase) * 0.18;
          fg.throat.scale.set(breath, breath * 0.95, breath);

          // Thỉnh thoảng nhảy nhẹ vui mắt trên lá sen
          fg.hopTimer -= dt;
          if (fg.hopTimer < 0) {
            const hopElapsed = -fg.hopTimer;
            const hopDur = 0.42;
            if (hopElapsed < hopDur) {
              const p = hopElapsed / hopDur;
              fg.group.position.y = fg.baseY + Math.sin(p * Math.PI) * 0.22;
              fg.group.rotation.x = Math.sin(p * Math.PI) * -0.18;
            } else {
              fg.group.position.y = fg.baseY;
              fg.group.rotation.x = 0;
              fg.hopTimer = 3.2 + Math.random() * 4.5;
            }
          }
        }
      });

      // 3. Lớp cỏ xanh đung đưa theo làn gió
      if (!prefersReducedMotion) {
        for (let i = 0; i < grassCount; i++) {
          const g = grassBaseData[i];
          const sway = Math.sin(t * 1.9 + g.phase + g.x * 0.6) * 0.16;
          dummy.position.set(g.x, g.y, g.z);
          dummy.rotation.set(sway * 0.5, g.rotY, sway);
          dummy.scale.set(1, g.scaleY, 1);
          dummy.updateMatrix();
          grassInstanced.setMatrixAt(i, dummy.matrix);
        }
        grassInstanced.instanceMatrix.needsUpdate = true;
      }

      // 4. Phấn hoa vàng bay lên
      const polAttr = polGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pollenCount; i++) {
        if (!prefersReducedMotion) {
          let py = polAttr.getY(i) + polSpeed[i] * dt;
          let px = polAttr.getX(i) + (0.1 + Math.sin(t * 1.2 + polPhase[i]) * 0.13) * dt;
          if (py > 2.9 || px > 3.2) {
            py = -1.3;
            px = (Math.random() - 0.55) * 4.2;
          }
          polAttr.setXY(i, px, py);
        }
      }
      polAttr.needsUpdate = true;

      // 5. 5 Chim 3D GLB bay lượn tự do trên bầu trời thoáng (không đè chữ)
      glbBirds.forEach((gb) => {
        if (!prefersReducedMotion) {
          stepFreeFlight(gb.agent, dt, tmpDesired, tmpOldDir, gb.preferGarden);
          if (gb.action) {
            gb.action.timeScale =
              gb.agent.vel.y > 0.15 ? 1.45 : gb.agent.vel.y < -0.25 ? 0.82 : 1.2;
          }
          gb.mixer.update(dt);
        }
        gb.root.position.copy(gb.agent.pos);
        tmpLookTarget.copy(gb.agent.pos).add(gb.agent.vel);
        gb.root.lookAt(tmpLookTarget);
        gb.root.rotateZ(gb.agent.bankAngle);
        gb.root.scale.setScalar(gb.agent.scaleFactor);
      });

      // 6. Đàn bướm 3D bay dập dìu quanh hoa sen & ao
      butterflies.forEach((bf) => {
        if (!prefersReducedMotion) {
          stepFreeFlight(bf.agent, dt, tmpDesired, tmpOldDir, true);
        }
        bf.root.position.copy(bf.agent.pos);
        tmpLookTarget.copy(bf.agent.pos).add(bf.agent.vel);
        bf.root.lookAt(tmpLookTarget);
        bf.root.rotateX(0.45);
        bf.root.scale.setScalar(0.85 * bf.agent.scaleFactor);

        const wingAng = Math.sin(t * bf.flapSpeed + bf.agent.phase) * 1.05;
        bf.leftWing.rotation.y = wingAng;
        bf.rightWing.rotation.y = -wingAng;
      });

      // 7. Cánh hoa rơi theo gió
      driftingPetals.forEach((dp) => {
        if (!prefersReducedMotion) {
          dp.mesh.position.y -= dp.speedY * dt;
          dp.mesh.position.x +=
            (dp.windX + Math.sin(t * dp.swayFreq + dp.phase) * 0.28) * dt;
          dp.mesh.rotation.x += dp.spin.x * dt;
          dp.mesh.rotation.y += dp.spin.y * dt;
          dp.mesh.rotation.z += dp.spin.z * dt;
          if (dp.mesh.position.y < -4.2 || dp.mesh.position.x > 10.5) {
            dp.mesh.position.y = 3.5 + Math.random() * 1.4;
            dp.mesh.position.x = -10.0 + Math.random() * 14.0;
          }
        }
      });

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      isDisposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      io.disconnect();
      ro.disconnect();
      glbBirds.forEach((gb) => gb.mixer.stopAllAction());
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full select-none ${className}`}
      aria-label="Cảnh quan 3D Three.js với hoa sen xoay, ao nhỏ gợn sóng, lá sen có ếch ngồi, lớp cỏ xanh và đàn chim 3D bay lượn"
    />
  );
}
