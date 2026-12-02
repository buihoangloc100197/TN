import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Be_Vietnam_Pro } from 'next/font/google';
import '@mantine/core/styles.css';
import { AppProviders } from '@/components/providers/AppProviders';
import './globals.css';

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['vietnamese', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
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
  const nonce = headers().get('x-nonce') || undefined;

  return (
    <html lang="vi" className={`dark ${beVietnamPro.variable}`} suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-[#06070d] text-zinc-100 selection:bg-violet-500/80 selection:text-white"
      >
        <AppProviders nonce={nonce}>{children}</AppProviders>
      </body>
    </html>
  );
}
