'use client';

import React from 'react';
import { MantineProvider, createTheme } from '@mantine/core';
import { MotionProvider } from '@/components/providers/MotionProvider';

const mantineTheme = createTheme({
  primaryColor: 'violet',
  fontFamily: 'var(--font-sans), Be Vietnam Pro, system-ui, sans-serif',
  defaultRadius: 'lg',
  colors: {
    dark: [
      '#f4f4f8',
      '#a1a1aa',
      '#71717a',
      '#52525b',
      '#27272a',
      '#18181b',
      '#111320',
      '#0b0d17',
      '#06070d',
      '#040509',
    ],
  },
});

export function AppProviders({
  children,
  nonce,
}: {
  children: React.ReactNode;
  nonce?: string;
}) {
  return (
    <MantineProvider
      theme={mantineTheme}
      forceColorScheme="dark"
      getStyleNonce={nonce ? () => nonce : undefined}
    >
      <MotionProvider>{children}</MotionProvider>
    </MantineProvider>
  );
}
