'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

const STEP_PALETTES = [
  { hex: 0x22d3ee, css: '#22d3ee', label: 'OCR Vision + Silero VAD', code: 'STAGE_01 :: DETECT' },
  { hex: 0xa78bfa, css: '#a78bfa', label: 'UVR-MDX + Demucs htdemucs', code: 'STAGE_02 :: STEMS' },
  { hex: 0x38bdf8, css: '#38bdf8', label: 'Gemini Arbiter + Context LLM', code: 'STAGE_03 :: TRANSLATE' },
  { hex: 0xf472b6, css: '#f472b6', label: 'Hybrid TTS + Praat F0 PSOLA', code: 'STAGE_04 :: VOICE_MIX' },
  { hex: 0x34d399, css: '#34d399', label: 'Typewriter Pop + Dual Mux', code: 'STAGE_05 :: SYNC_EXPORT' },
] as const;

function createGlowSprite(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.75)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export interface PipelineThreeStageProps {
  activeStepIndex: number;
  stepTitle: string;
  className?: string;
}

/**
 * Living Three.js + React 3D Pipeline Visualizer.
 * Morphs cleanly across all 5 localized video processing stages via damped weights,
 * pointer parallax, and synchronized React telemetry overlays.
 */
export function PipelineThreeStage({
  activeStepIndex,
  stepTitle,
  className = '',
}: PipelineThreeStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeStepRef = useRef<number>(activeStepIndex);

  useEffect(() => {
    activeStepRef.current = activeStepIndex;
  }, [activeStepIndex]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    let width = Math.max(container.clientWidth, 320);
    let height = Math.max(container.clientHeight, 260);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.45, 6.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xcbd5e1, 0.85);
    scene.add(ambient);

    const mainLight = new THREE.PointLight(0x38bdf8, 32, 20, 1.4);
    mainLight.position.set(2.5, 3.0, 4.0);
    scene.add(mainLight);

    const rimLight = new THREE.PointLight(0xa78bfa, 22, 20, 1.4);
    rimLight.position.set(-3.2, -2.0, 3.2);
    scene.add(rimLight);

    const stagePivot = new THREE.Group();
    scene.add(stagePivot);

    // Track disposable geometries & materials
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    // =========================================================================
    // STAGE 0: Bước 01 — Quét khung hình Video OCR + Nhận diện Ngôn ngữ
    // =========================================================================
    const g0 = new THREE.Group();
    stagePivot.add(g0);

    const framePlaneGeo = track(new THREE.PlaneGeometry(3.4, 1.95, 16, 10));
    const frameWireMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        wireframe: true,
        transparent: true,
        opacity: 0.34,
      })
    );
    const frameWire = new THREE.Mesh(framePlaneGeo, frameWireMat);
    g0.add(frameWire);

    const borderPts = [
      new THREE.Vector3(-1.72, -1.0, 0.02),
      new THREE.Vector3(1.72, -1.0, 0.02),
      new THREE.Vector3(1.72, 1.0, 0.02),
      new THREE.Vector3(-1.72, 1.0, 0.02),
      new THREE.Vector3(-1.72, -1.0, 0.02),
    ];
    const borderGeo = track(new THREE.BufferGeometry().setFromPoints(borderPts));
    const borderMat = track(
      new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 })
    );
    g0.add(new THREE.Line(borderGeo, borderMat));

    const laserGeo = track(new THREE.BoxGeometry(0.05, 2.08, 0.08));
    const laserMat = track(
      new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.95 })
    );
    const laserBar = new THREE.Mesh(laserGeo, laserMat);
    laserBar.position.z = 0.1;
    g0.add(laserBar);

    const ocrBlocks: THREE.Mesh[] = [];
    const ocrBoxGeo = track(new THREE.BoxGeometry(0.42, 0.14, 0.08));
    for (let i = 0; i < 6; i++) {
      const m = track(
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.4 })
      );
      const box = new THREE.Mesh(ocrBoxGeo, m);
      box.position.set(-1.1 + i * 0.44, -0.58 + (i % 2) * 0.16, 0.12);
      g0.add(box);
      ocrBlocks.push(box);
    }

    // =========================================================================
    // STAGE 1: Bước 02 — Tách Stem Pure Vocals & Clean BGM Stereo
    // =========================================================================
    const g1 = new THREE.Group();
    stagePivot.add(g1);

    const stemRingTopGeo = track(new THREE.TorusGeometry(1.45, 0.045, 16, 96));
    const stemRingTopMat = track(
      new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.9 })
    );
    const stemTop = new THREE.Mesh(stemRingTopGeo, stemRingTopMat);
    stemTop.rotation.x = Math.PI / 2;
    g1.add(stemTop);

    const stemRingBotGeo = track(new THREE.TorusGeometry(1.85, 0.036, 16, 96));
    const stemRingBotMat = track(
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.8 })
    );
    const stemBot = new THREE.Mesh(stemRingBotGeo, stemRingBotMat);
    stemBot.rotation.x = Math.PI / 2;
    g1.add(stemBot);

    const eqPillarGeo = track(new THREE.BoxGeometry(0.08, 0.42, 0.08));
    const eqPillars: THREE.Mesh[] = [];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const mat = track(
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xa78bfa : 0x22d3ee,
          transparent: true,
          opacity: 0.85,
        })
      );
      const bar = new THREE.Mesh(eqPillarGeo, mat);
      bar.position.set(Math.cos(a) * 1.12, 0, Math.sin(a) * 1.12);
      g1.add(bar);
      eqPillars.push(bar);
    }

    // =========================================================================
    // STAGE 2: Bước 03 — Mạng Nơ-ron Thẩm định Gemini & Phiên dịch Ngữ cảnh
    // =========================================================================
    const g2 = new THREE.Group();
    stagePivot.add(g2);

    const neuralCoreGeo = track(new THREE.IcosahedronGeometry(1.02, 1));
    const neuralCoreMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
      })
    );
    const neuralCore = new THREE.Mesh(neuralCoreGeo, neuralCoreMat);
    g2.add(neuralCore);

    const neuralInnerGeo = track(new THREE.OctahedronGeometry(0.55, 0));
    const neuralInnerMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.9,
        roughness: 0.25,
        metalness: 0.75,
      })
    );
    const neuralInner = new THREE.Mesh(neuralInnerGeo, neuralInnerMat);
    g2.add(neuralInner);

    const langNodes: THREE.Mesh[] = [];
    const langColors = [0x22d3ee, 0x38bdf8, 0xa78bfa, 0x34d399, 0xfbbf24];
    const langOrbGeo = track(new THREE.SphereGeometry(0.14, 16, 16));
    for (let i = 0; i < 5; i++) {
      const lm = track(new THREE.MeshBasicMaterial({ color: langColors[i] }));
      const orb = new THREE.Mesh(langOrbGeo, lm);
      g2.add(orb);
      langNodes.push(orb);
    }

    // =========================================================================
    // STAGE 3: Bước 04 — Sóng Hài F0 Praat PSOLA & Hòa âm Voice Studio
    // =========================================================================
    const g3 = new THREE.Group();
    stagePivot.add(g3);

    const voiceBeadGeo = track(new THREE.SphereGeometry(0.072, 12, 12));
    const strandA: THREE.Mesh[] = [];
    const strandB: THREE.Mesh[] = [];
    for (let i = 0; i < 24; i++) {
      const mA = track(new THREE.MeshBasicMaterial({ color: 0xf472b6 }));
      const bA = new THREE.Mesh(voiceBeadGeo, mA);
      g3.add(bA);
      strandA.push(bA);

      const mB = track(new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      const bB = new THREE.Mesh(voiceBeadGeo, mB);
      g3.add(bB);
      strandB.push(bB);
    }

    const haloTorusGeo = track(new THREE.TorusGeometry(1.72, 0.032, 14, 96));
    const haloTorusMat = track(
      new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.45 })
    );
    const haloTorus = new THREE.Mesh(haloTorusGeo, haloTorusMat);
    haloTorus.rotation.x = 1.1;
    g3.add(haloTorus);

    // =========================================================================
    // STAGE 4: Bước 05 — Đồng bộ Lip-Sync & Subtitle Typewriter-Pop Xuất bản
    // =========================================================================
    const g4 = new THREE.Group();
    stagePivot.add(g4);

    const exportCubeGeo = track(new THREE.BoxGeometry(1.2, 1.2, 1.2));
    const exportCubeMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x064e3b,
        emissive: 0x059669,
        emissiveIntensity: 0.55,
        metalness: 0.72,
        roughness: 0.22,
      })
    );
    const exportCube = new THREE.Mesh(exportCubeGeo, exportCubeMat);
    exportCube.position.y = 0.28;
    g4.add(exportCube);

    const exportWireGeo = track(new THREE.BoxGeometry(1.52, 1.52, 1.52));
    const exportWireMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        wireframe: true,
        transparent: true,
        opacity: 0.65,
      })
    );
    const exportWire = new THREE.Mesh(exportWireGeo, exportWireMat);
    exportWire.position.y = 0.28;
    g4.add(exportWire);

    const wordTokenGeo = track(new THREE.BoxGeometry(0.32, 0.14, 0.14));
    const wordTokens: THREE.Mesh[] = [];
    const wordTokenMats: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 7; i++) {
      const wm = track(
        new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.25 })
      );
      const token = new THREE.Mesh(wordTokenGeo, wm);
      token.position.set(-1.35 + i * 0.45, -1.02, 0.35);
      g4.add(token);
      wordTokens.push(token);
      wordTokenMats.push(wm);
    }

    // =========================================================================
    // Trường hạt xung quanh đổi màu êm ái theo Bước đang chọn
    // =========================================================================
    const sprite = track(createGlowSprite());
    const sparkCount = 90;
    const sparkPos = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      const r = 2.1 + Math.random() * 2.5;
      const a = Math.random() * Math.PI * 2;
      sparkPos[i * 3] = Math.cos(a) * r;
      sparkPos[i * 3 + 1] = (Math.random() - 0.5) * 2.8;
      sparkPos[i * 3 + 2] = Math.sin(a) * r - 0.6;
    }
    const sparkGeo = track(new THREE.BufferGeometry());
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    const sparkMat = track(
      new THREE.PointsMaterial({
        size: 0.15,
        map: sprite,
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const sparks = new THREE.Points(sparkGeo, sparkMat);
    scene.add(sparks);

    const groups = [g0, g1, g2, g3, g4];
    const weights = [1, 0, 0, 0, 0];
    const targetColor = new THREE.Color(STEP_PALETTES[0].hex);

    let ptrX = 0;
    let ptrY = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;

    const onPointerMove = (e: PointerEvent) => {
      const r = container.getBoundingClientRect();
      if (!r.width || !r.height) return;
      ptrX = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ptrY = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };
    container.addEventListener('pointermove', onPointerMove, { passive: true });

    let visible = true;
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    io.observe(container);

    const onResize = () => {
      if (!container) return;
      width = Math.max(container.clientWidth, 320);
      height = Math.max(container.clientHeight, 260);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    let rafId = 0;

    const renderLoop = () => {
      rafId = window.requestAnimationFrame(renderLoop);
      if (!visible) return;

      const t = prefersReducedMotion ? 0.6 : performance.now() * 0.001;
      const activeIdx = Math.min(4, Math.max(0, activeStepRef.current));

      smoothPtrX += (ptrX - smoothPtrX) * 0.06;
      smoothPtrY += (ptrY - smoothPtrY) * 0.06;

      stagePivot.rotation.y = smoothPtrX * 0.35 + Math.sin(t * 0.35) * 0.14;
      stagePivot.rotation.x = -smoothPtrY * 0.22;

      targetColor.setHex(STEP_PALETTES[activeIdx].hex);
      mainLight.color.lerp(targetColor, 0.08);
      sparkMat.color.lerp(targetColor, 0.08);

      for (let i = 0; i < groups.length; i++) {
        const tgt = i === activeIdx ? 1 : 0;
        weights[i] += (tgt - weights[i]) * 0.1;
        const w = weights[i];
        groups[i].visible = w > 0.02;
        const sc = 0.68 + w * 0.32;
        groups[i].scale.setScalar(sc);
        groups[i].position.y = (1 - w) * -0.4;
      }

      // Chuyển động Bước 01: Tia OCR quét & bật khối chữ
      if (g0.visible) {
        const lx = Math.sin(t * 1.45) * 1.55;
        laserBar.position.x = lx;
        ocrBlocks.forEach((b, idx) => {
          const dist = Math.abs(b.position.x - lx);
          const lit = Math.max(0, 1 - dist / 0.55);
          b.scale.y = 1 + lit * 0.9;
          (b.material as THREE.MeshBasicMaterial).opacity = 0.3 + lit * 0.7;
          b.position.z = 0.1 + Math.sin(t * 2.5 + idx) * 0.04;
        });
      }

      // Chuyển động Bước 02: Tách Stem Vocals & BGM dao động
      if (g1.visible) {
        const sep = 0.58 + Math.sin(t * 1.2) * 0.12;
        stemTop.position.y = sep;
        stemBot.position.y = -sep;
        stemTop.rotation.z = t * 0.45;
        stemBot.rotation.z = -t * 0.32;
        eqPillars.forEach((p, idx) => {
          const h = 0.4 + Math.abs(Math.sin(t * 3.6 + idx * 0.48)) * 1.9;
          p.scale.y = h;
          p.position.y = ((idx % 2 === 0 ? 1 : -1) * sep) * 0.35;
        });
      }

      // Chuyển động Bước 03: Mạng ngữ cảnh đa ngôn ngữ
      if (g2.visible) {
        neuralCore.rotation.y = t * 0.35;
        neuralCore.rotation.x = t * 0.2;
        neuralInner.rotation.y = -t * 0.6;
        langNodes.forEach((node, idx) => {
          const ang = t * 0.8 + (idx / 5) * Math.PI * 2;
          const r = 1.85;
          node.position.set(
            Math.cos(ang) * r,
            Math.sin(ang * 2 + idx) * 0.55,
            Math.sin(ang) * r
          );
          const pulse = 0.88 + Math.sin(t * 4 + idx) * 0.22;
          node.scale.setScalar(pulse);
        });
      }

      // Chuyển động Bước 04: Đường cong F0 PSOLA hài hòa
      if (g3.visible) {
        haloTorus.rotation.z = t * 0.35;
        for (let i = 0; i < 24; i++) {
          const x = -2.0 + (i / 23) * 4.0;
          const phase = i * 0.42 - t * 3.2;
          strandA[i].position.set(x, Math.sin(phase) * 0.72, Math.cos(phase) * 0.45);
          strandB[i].position.set(
            x,
            Math.sin(phase + Math.PI) * 0.52,
            Math.cos(phase + Math.PI) * 0.45
          );
        }
      }

      // Chuyển động Bước 05: Khối Export & Thanh chữ sáng từ trái sang phải
      if (g4.visible) {
        exportCube.rotation.y = t * 0.55;
        exportCube.rotation.x = Math.sin(t * 0.7) * 0.22;
        exportWire.rotation.y = -t * 0.38;
        const sweepIdx = ((t * 2.2) % wordTokens.length);
        wordTokens.forEach((tok, idx) => {
          const isLit = idx <= sweepIdx;
          const pop = isLit && Math.abs(idx - sweepIdx) < 0.9 ? 1.55 : isLit ? 1.15 : 0.8;
          tok.scale.set(1, pop, pop);
          wordTokenMats[idx].opacity = isLit ? 0.96 : 0.22;
        });
      }

      sparks.rotation.y = t * 0.08;
      renderer.render(scene, camera);
    };

    renderLoop();

    return () => {
      window.cancelAnimationFrame(rafId);
      container.removeEventListener('pointermove', onPointerMove);
      io.disconnect();
      ro.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const pal = STEP_PALETTES[activeStepIndex] || STEP_PALETTES[0];

  return (
    <div
      className={`relative rounded-3xl overflow-hidden border border-slate-700/70 bg-gradient-to-br from-[#081024] via-[#0B142C] to-[#070B1A] shadow-[0_28px_80px_-24px_rgba(34,211,238,0.22)] ${className}`}
    >
      {/* Lưới kỹ thuật mảnh React làm nền chiều sâu cho WebGL Three.js */}
      <div className="pointer-events-none absolute inset-0 bg-grid-pattern opacity-60" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-80 h-44 rounded-full blur-3xl opacity-30 transition-colors duration-500"
        style={{ backgroundColor: pal.css }}
        aria-hidden="true"
      />

      {/* Sân khấu WebGL Three.js */}
      <div ref={containerRef} className="relative z-10 w-full h-[300px] sm:h-[360px]" />

      {/* React HUD Overlay gọn gàng đồng bộ với Three.js */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 z-20 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 text-[11px] font-medium text-slate-100">
          <span
            className="w-2 h-2 rounded-full animate-pulse"
            style={{ backgroundColor: pal.css }}
          />
          <span>Mô phỏng 3D Thời gian thực</span>
        </div>

        <span
          className="px-3 py-1 rounded-full bg-slate-950/75 backdrop-blur-md border text-[11px] font-mono font-semibold"
          style={{ borderColor: `${pal.css}55`, color: pal.css }}
        >
          Bước 0{activeStepIndex + 1} / 05
        </span>
      </div>

      <div className="pointer-events-none absolute bottom-3.5 left-3.5 right-3.5 z-20 flex flex-wrap items-center justify-between gap-2">
        <div className="px-3.5 py-2 rounded-xl bg-slate-950/80 backdrop-blur-md border border-white/10">
          <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Đang mô phỏng không gian 3D
          </p>
          <p className="text-xs sm:text-sm font-semibold text-white">{stepTitle}</p>
        </div>

        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950/80 backdrop-blur-md border border-white/10 text-[11px] font-mono text-slate-200">
          <span>{pal.label}</span>
        </div>
      </div>
    </div>
  );
}
