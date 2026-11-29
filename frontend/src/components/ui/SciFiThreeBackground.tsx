'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';

const MESH_VERTEX_SHADER = `
  varying vec2 vUv;
  varying float vWave;
  void main() {
    vUv = uv;
    vWave = position.z;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MESH_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform vec2 uMouse;
  varying vec2 vUv;
  varying float vWave;

  void main() {
    vec2 uv = vUv;

    // Bảng màu thương mại cao cấp kiểu Stripe / ElevenLabs:
    // Navy sapphire (#0B1120), Royal Indigo (#4F46E5), Sky Azure (#0EA5E9), Coral Rose (#EC4899) & Amber nhẹ
    vec3 navy = vec3(0.043, 0.067, 0.135);
    vec3 indigo = vec3(0.310, 0.275, 0.898);
    vec3 sky = vec3(0.055, 0.647, 0.914);
    vec3 rose = vec3(0.840, 0.255, 0.560);
    vec3 gold = vec3(0.960, 0.620, 0.180);

    float flowA = sin(uv.x * 3.1 + uTime * 0.22 + vWave * 0.8 + uMouse.x * 0.5) * 0.5 + 0.5;
    float flowB = cos(uv.y * 2.6 - uTime * 0.18 + vWave * 0.9 - uMouse.y * 0.4) * 0.5 + 0.5;
    float waveCrest = smoothstep(-0.35, 1.15, vWave);

    vec3 baseMix = mix(navy, indigo, smoothstep(0.12, 0.85, flowA * 0.72 + uv.y * 0.35));
    baseMix = mix(baseMix, sky, smoothstep(0.35, 0.95, flowB) * 0.62);
    baseMix = mix(baseMix, rose, smoothstep(0.45, 0.95, waveCrest * flowA) * 0.48);
    baseMix += gold * pow(max(0.0, waveCrest * flowB), 3.0) * 0.18;

    // Giữ độ tối tinh tế ở phần đỉnh & hai bên để chữ trắng Hero sắc nét tuyệt đối
    float topShadow = smoothstep(1.0, 0.48, uv.y) * 0.22 + 0.78;
    vec3 finalCol = mix(navy, baseMix, topShadow);

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

/**
 * Stripe-inspired Three.js + Simplex Noise Commercial Hero Mesh Gradient.
 * Renders an organic multi-tone flowing 3D cloth/wave gradient behind the Hero.
 */
export default function SciFiThreeBackground() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: false,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 100);
    camera.position.set(0, 0, 10);

    const updateSize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || 720;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);
    updateSize();

    const noise2D = createNoise2D();
    const meshGeo = new THREE.PlaneGeometry(36, 18, 60, 36);
    const posAttr = meshGeo.getAttribute('position') as THREE.BufferAttribute;
    const baseXY = new Float32Array(posAttr.count * 2);
    for (let i = 0; i < posAttr.count; i++) {
      baseXY[i * 2] = posAttr.getX(i);
      baseXY[i * 2 + 1] = posAttr.getY(i);
    }

    const meshMat = new THREE.ShaderMaterial({
      vertexShader: MESH_VERTEX_SHADER,
      fragmentShader: MESH_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uMouse: { value: new THREE.Vector2(0, 0) },
      },
    });

    const gradientMesh = new THREE.Mesh(meshGeo, meshMat);
    gradientMesh.rotation.x = -0.18;
    scene.add(gradientMesh);

    let targetMX = 0;
    let targetMY = 0;
    let smoothMX = 0;
    let smoothMY = 0;

    const onPointerMove = (e: PointerEvent) => {
      targetMX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      targetMY = -(e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('resize', updateSize);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateSize);
      resizeObserver.observe(container);
    }

    const startMs = performance.now();
    let rafId = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const t = (performance.now() - startMs) * 0.001;

      smoothMX += (targetMX - smoothMX) * 0.05;
      smoothMY += (targetMY - smoothMY) * 0.05;

      meshMat.uniforms.uTime.value = prefersReduced ? 0 : t;
      meshMat.uniforms.uMouse.value.set(smoothMX, smoothMY);

      if (!prefersReduced) {
        for (let i = 0; i < posAttr.count; i++) {
          const bx = baseXY[i * 2];
          const by = baseXY[i * 2 + 1];
          const z =
            noise2D(bx * 0.14 + t * 0.14, by * 0.16 - t * 0.1) * 1.15 +
            noise2D(bx * 0.28 - t * 0.08, by * 0.25 + smoothMX * 0.35) * 0.42;
          posAttr.setZ(i, z);
        }
        posAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', updateSize);
      if (resizeObserver) resizeObserver.disconnect();
      meshGeo.dispose();
      meshMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 z-0 pointer-events-none select-none overflow-hidden"
      aria-hidden="true"
    />
  );
}
