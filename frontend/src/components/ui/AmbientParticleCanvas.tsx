'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Particles, { ParticlesProvider, useParticlesProvider } from '@tsparticles/react';
import type { Engine, ISourceOptions } from '@tsparticles/engine';
import { loadSlim } from '@tsparticles/slim';

function ParticleLayer() {
  const { loaded } = useParticlesProvider();

  const options: ISourceOptions = useMemo(
    () => ({
      fullScreen: { enable: false },
      fpsLimit: 60,
      background: { color: { value: 'transparent' } },
      detectRetina: true,
      interactivity: {
        detectsOn: 'window',
        events: {
          onHover: {
            enable: true,
            mode: 'grab',
          },
        },
        modes: {
          grab: {
            distance: 150,
            links: {
              opacity: 0.34,
              color: '#38bdf8',
            },
          },
        },
      },
      particles: {
        number: {
          value: 36,
          density: {
            enable: true,
            width: 1440,
            height: 900,
          },
        },
        color: {
          value: ['#38bdf8', '#a78bfa', '#22d3ee', '#c084fc'],
        },
        shape: {
          type: 'circle',
        },
        opacity: {
          value: { min: 0.18, max: 0.52 },
          animation: {
            enable: true,
            speed: 0.8,
            sync: false,
          },
        },
        size: {
          value: { min: 1.2, max: 3.1 },
          animation: {
            enable: true,
            speed: 1.4,
            sync: false,
          },
        },
        links: {
          enable: true,
          distance: 145,
          color: '#818cf8',
          opacity: 0.14,
          width: 1,
        },
        move: {
          enable: true,
          speed: 0.55,
          direction: 'none',
          random: true,
          straight: false,
          outModes: {
            default: 'out',
          },
        },
      },
    }),
    []
  );

  if (!loaded) return null;

  return (
    <Particles
      id="zoren-ambient-particles"
      options={options}
      className="w-full h-full"
    />
  );
}

export function AmbientParticleCanvas({
  className = 'fixed inset-0 z-[2] pointer-events-none overflow-hidden opacity-85',
}: {
  className?: string;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const initParticles = async (engine: Engine) => {
    await loadSlim(engine);
  };

  return (
    <div className={className} aria-hidden="true">
      <ParticlesProvider init={initParticles}>
        <ParticleLayer />
      </ParticlesProvider>
    </div>
  );
}
