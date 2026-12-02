'use client';

import React from 'react';
import Link from 'next/link';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DESKTOP_RELEASE } from '@/lib/desktopRelease';
import { Download, Monitor, PlayCircle, Sparkles } from 'lucide-react';

export default function UploadRedirectToDesktopPage() {
  return (
    <StudioLayout>
      <div className="max-w-2xl mx-auto py-12">
        <div className="rounded-3xl border border-cyan-400/25 bg-[#0c1222]/90 p-8 sm:p-10 text-center space-y-6 shadow-2xl">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-cyan-400/20 to-indigo-500/25 border border-cyan-400/35 flex items-center justify-center">
            <Monitor className="w-8 h-8 text-cyan-300" />
          </div>

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-xs font-semibold text-cyan-200">
              <Sparkles className="w-3.5 h-3.5" />
              ZOREN Studio Desktop
            </span>
            <h1 className="text-2xl font-bold text-white">
              Xử lý &amp; Lồng tiếng Video trực tiếp trên ứng dụng Desktop
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Để đảm bảo tốc độ xuất video nhanh, không giới hạn dung lượng và lưu thành phẩm trực tiếp về máy tính, toàn bộ tính năng xử lý video &amp; lồng tiếng AI được thực hiện trên ứng dụng <strong className="text-white">ZOREN Studio Desktop</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <a
              href={DESKTOP_RELEASE.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-cyan-400 to-indigo-500 hover:from-cyan-300 hover:to-indigo-400 text-slate-950 font-bold text-sm transition-all shadow-lg"
            >
              <Download className="w-4 h-4" />
              <span>Tải ZOREN Studio Desktop</span>
            </a>
            <Link
              href="/result"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white text-sm font-medium transition-colors"
            >
              <PlayCircle className="w-4 h-4 text-emerald-400" />
              <span>Xem Kho thành phẩm</span>
            </Link>
          </div>
        </div>
      </div>
    </StudioLayout>
  );
}
