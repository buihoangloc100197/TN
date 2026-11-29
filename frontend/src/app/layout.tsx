import type { Metadata } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import { MantineProvider, createTheme } from '@mantine/core';
import '@mantine/core/styles.css';
import { MotionProvider } from '@/components/providers/MotionProvider';
import './globals.css';

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['vietnamese', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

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

export const metadata: Metadata = {
  title: 'ZOREN — Nền tảng Chuyển ngữ & Khớp khẩu hình Video bằng AI',
  description:
    'ZOREN — Giải pháp chuyển ngữ video tự động: nhận diện giọng nói, dịch thuật ngữ cảnh, nhân bản giọng nói và đồng bộ khẩu hình tự nhiên.',
  icons: {
    icon: '/images/logo.png',
    shortcut: '/images/logo.png',
    apple: '/images/logo.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`dark ${beVietnamPro.variable}`} suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-[#06070d] text-zinc-100 selection:bg-violet-500/80 selection:text-white"
      >
        <MantineProvider theme={mantineTheme} forceColorScheme="dark">
          <MotionProvider>{children}</MotionProvider>
        </MantineProvider>
      </body>
    </html>
  );
}
