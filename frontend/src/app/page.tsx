'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Tilt from 'react-parallax-tilt';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Cloud,
  Cpu,
  Download,
  Globe,
  Languages,
  Layers,
  Mic,
  Monitor,
  ShieldCheck,
  Sparkles,
  Subtitles,
  Upload,
  UserCheck,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { DESKTOP_RELEASE } from '@/lib/desktopRelease';
import { PublicNavbar } from '@/components/layout/PublicNavbar';
import { useAppStore } from '@/store/useAppStore';
import { AudioWaveform } from '@/components/ui/motion-primitives';
import {
  FloatingSectionTitleBar,
  GlidingSectionHeader,
} from '@/components/ui/GlidingTitle';
import { NeonVideoTimeline } from '@/components/ui/NeonVideoTimeline';
import { ZorenIntroScene } from '@/components/ui/ZorenIntroScene';
import { SequentialPipeline3DShowcase } from '@/components/ui/SequentialPipeline3DShowcase';

const AmbientParticleCanvas = dynamic(
  () =>
    import('@/components/ui/AmbientParticleCanvas').then(
      (mod) => mod.AmbientParticleCanvas
    ),
  { ssr: false, loading: () => null }
);

const VIDEO_SAMPLES = [
  {
    id: 'showcase',
    label: 'Tổng hợp Studio',
    langBadge: 'MULTI-LANG',
    subtitleBadge: 'Đa ngữ VI • JA • EN',
    subtitleLabel: 'Multi-language',
    vttLang: 'vi',
    vttSrc: '/subtitles/sample-showcase.vtt',
    tag: 'Khớp khẩu hình & Lồng tiếng',
    title: 'Chuyển ngữ hoàn chỉnh trên ZOREN Studio',
    description:
      'Quy trình tự động tách lời thoại, tạo phụ đề đa ngôn ngữ (Việt/Nhật/Anh) và hòa âm giữ nguyên sắc thái gốc.',
    src: '/videos/hero-ai-dubbing-showcase.mp4',
  },
  {
    id: 'lipsync',
    label: 'Khớp khẩu hình',
    langBadge: 'AI LIP-SYNC',
    subtitleBadge: 'Phụ đề Việt',
    subtitleLabel: 'Tiếng Việt (Lip-Sync)',
    vttLang: 'vi',
    vttSrc: '/subtitles/sample-lipsync.vtt',
    tag: 'Đồng bộ hình ảnh',
    title: 'Đồng bộ khẩu hình & phụ đề chuẩn nhịp',
    description:
      'Canh chỉnh trường độ phát âm và hiển thị phụ đề khớp chuyển động miệng nhân vật trong từng phân đoạn.',
    src: '/videos/sample-studio-lipsync-demo.mp4',
  },
  {
    id: 'vi',
    label: 'Bản gốc Việt',
    langBadge: 'ORIGIN VI',
    subtitleBadge: 'Phụ đề gốc VI',
    subtitleLabel: 'Tiếng Việt (Gốc)',
    vttLang: 'vi',
    vttSrc: '/subtitles/sample-vi.vtt',
    tag: 'Audio & Sub gốc đối chiếu',
    title: 'Video nguồn Tiếng Việt trước khi xử lý',
    description:
      'So sánh trực tiếp chất lượng giọng nói, phụ đề gốc và nhịp thoại trước và sau khi chuyển ngữ.',
    src: '/videos/sample-creator-original-vi.mp4',
  },
] as const;

const STUDIO_METRICS = [
  {
    metric: '05 Ngôn ngữ',
    label: 'Việt • Anh (UK) • Nhật • Hàn • Trung',
    icon: Globe,
    accent: 'text-cyan-300',
    pillBg: 'bg-cyan-500/15 border-cyan-400/30',
  },
  {
    metric: '5 Bước Cloud',
    label: 'Theo dõi thời gian thực từng công đoạn',
    icon: Cloud,
    accent: 'text-sky-300',
    pillBg: 'bg-sky-500/15 border-sky-400/30',
  },
  {
    metric: 'Tách Stem AI',
    label: 'Giữ nguyên nhạc nền & SFX stereo gốc',
    icon: Layers,
    accent: 'text-violet-300',
    pillBg: 'bg-violet-500/15 border-violet-400/30',
  },
  {
    metric: 'PayOS VietQR',
    label: 'Đối soát tự động theo từng phút xử lý',
    icon: Zap,
    accent: 'text-emerald-300',
    pillBg: 'bg-emerald-500/15 border-emerald-400/30',
  },
];

const SCENARIO_PROFILES = [
  {
    id: 'anime',
    label: 'Phim & Anime',
    badge: 'Giữ cảm xúc nhân vật',
    summary:
      'Tách riêng giọng nhân vật và nhạc nền hành động bằng MDX-NET + Demucs, giữ nguyên hiệu ứng âm thanh không gian khi lồng tiếng sang ngôn ngữ mới.',
    specs: [
      { key: 'Chế độ đồng bộ', value: 'Khớp khẩu hình & nhịp thoại' },
      { key: 'Bảo toàn âm thanh', value: 'Nhạc nền + SFX nguyên bản' },
      { key: 'Định dạng xuất', value: 'MP4 Lồng tiếng + Bản Âm gốc + .SRT' },
    ],
  },
  {
    id: 'creator',
    label: 'Vlog & Creator',
    badge: 'Phủ sóng đa quốc gia',
    summary:
      'Biến video YouTube, TikTok hoặc Shorts Tiếng Việt thành bản lồng tiếng Anh, Nhật, Hàn, Trung với sắc thái gần gũi như người bản xứ.',
    specs: [
      { key: 'Chế độ đồng bộ', value: 'Vlog tự nhiên & nhấn nhá' },
      { key: 'Xử lý phụ đề', value: 'RapidOCR + Sub Typewriter-Pop' },
      { key: 'Theo dõi Cloud', value: 'Tiến độ WebSocket thời gian thực' },
    ],
  },
  {
    id: 'saas',
    label: 'SaaS & Đào tạo',
    badge: 'Chuẩn thuật ngữ sản phẩm',
    summary:
      'Bản địa hóa video giới thiệu sản phẩm SaaS, khóa học trực tuyến và hướng dẫn kỹ thuật nhanh chóng mà không cần thuê phòng thu từng thứ tiếng.',
    specs: [
      { key: 'Chế độ đồng bộ', value: 'Thuyết minh rõ ràng, chuẩn xác' },
      { key: 'Quản lý tài nguyên', value: 'Lưu trữ kết quả & tải lại 1 chạm' },
      { key: 'Thanh toán linh hoạt', value: 'Đối soát tự động PayOS API' },
    ],
  },
  {
    id: 'music',
    label: 'Kể chuyện & Nhạc',
    badge: 'Giữ nhịp giai điệu F0',
    summary:
      'Truyền đạt đường cong cao độ F0(t) qua Praat TD-PSOLA theo nhịp cảm xúc hoặc giai điệu, giữ trọn hồn nhạc nền gốc.',
    specs: [
      { key: 'Chế độ đồng bộ', value: 'Bám ngân rung melisma & nhịp' },
      { key: 'Hòa âm thông minh', value: 'Không đè tiếng nhạc cụ nền' },
      { key: 'Kiểm tra kết quả', value: 'Chuyển tức thì DUB / Âm gốc' },
    ],
  },
] as const;

const TARGET_AUDIENCES = [
  {
    title: 'Creator & Kênh Anime',
    desc: 'Lồng tiếng thuyết minh giữ trọn không gian SFX gốc và mở rộng lượt xem toàn cầu.',
    icon: Video,
  },
  {
    title: 'Doanh nghiệp SaaS & EdTech',
    desc: 'Bản địa hóa video sản phẩm, hướng dẫn và khóa học sang 5 thị trường trên 1 nền tảng.',
    icon: Cpu,
  },
  {
    title: 'Đội ngũ Studio & Dựng phim',
    desc: 'Tự động bóc tách Stem, xuất phụ đề .SRT chuẩn timeline và hai biến thể âm thanh.',
    icon: Users,
  },
  {
    title: 'Vận hành & Thanh toán Minh bạch',
    desc: 'Theo dõi log từng bước, xác thực OTP bảo mật và tính phút linh hoạt qua VietQR.',
    icon: ShieldCheck,
  },
];

const SYNC_MODE_PILLS = [
  'Hội thoại khớp khẩu hình',
  'Vlog đời sống tự nhiên',
  'Phim điện ảnh kịch tính',
  'Kể chuyện truyền cảm',
  'Bài hát giữ nhịp F0',
];

const TRADITIONAL_LIST = [
  'Phải thuê biên dịch, thu âm và dựng phim qua nhiều công cụ rời rạc',
  'Mất nhiều ngày chỉnh tay mốc thời gian phụ đề và khớp miệng từng chữ',
  'Nhạc nền gốc và hiệu ứng SFX dễ bị đè méo tiếng hoặc mất chiều sâu',
  'Chi phí phát sinh cao khi cần xuất bản song song nhiều ngôn ngữ',
];

const ZOREN_LIST = [
  'Khép kín 5 bước xử lý tự động trực quan trên một không gian duy nhất',
  'Bóc tách Demucs/MDX sạch 100%, thẩm định ngữ cảnh bằng Gemini Multimodal',
  'Giữ nguyên cao độ cảm xúc qua Praat F0 và phụ đề bật chữ từng từ mượt mà',
  'Xuất song song bản Lồng tiếng, bản Âm gốc & file .SRT — tính phút qua PayOS',
];

export default function HomePage() {
  const { user: storeUser, hydrateAuth } = useAppStore();
  const [isClientMounted, setIsClientMounted] = useState(false);
  const [activeScenarioId, setActiveScenarioId] = useState<string>(SCENARIO_PROFILES[0].id);
  const [activeSampleId, setActiveSampleId] = useState<string>(VIDEO_SAMPLES[0].id);
  const [sampleAudioMuted, setSampleAudioMuted] = useState<boolean>(true);
  const [sampleCurrentTime, setSampleCurrentTime] = useState<number>(0);
  const [sampleDuration, setSampleDuration] = useState<number>(15);

  const sampleVideoRef = useRef<HTMLVideoElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setIsClientMounted(true);
    hydrateAuth();
  }, [hydrateAuth]);

  useEffect(() => {
    if (!isClientMounted) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    gsap.registerPlugin(ScrollTrigger);

    const lenis = new Lenis({
      lerp: 0.085,
      smoothWheel: true,
      anchors: true,
    });
    lenis.on('scroll', ScrollTrigger.update);

    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    const ctx = gsap.context(() => {
      // Hiệu ứng chuyển cảnh lướt chiều sâu mượt mà giữa các phân khu chính khi lăn chuột
      const sceneTransitions = gsap.utils.toArray<HTMLElement>('.zoren-scene-transition');
      sceneTransitions.forEach((sceneEl) => {
        gsap.fromTo(
          sceneEl,
          { scale: 0.95, y: 36, opacity: 0.78 },
          {
            scale: 1,
            y: 0,
            opacity: 1,
            ease: 'power2.out',
            scrollTrigger: {
              trigger: sceneEl,
              start: 'top 94%',
              end: 'top 32%',
              scrub: 0.85,
            },
          }
        );
      });

      const revealGroups = gsap.utils.toArray<HTMLElement>('.zoren-scroll-card');
      revealGroups.forEach((group, idx) => {
        gsap.fromTo(
          group,
          { y: 22, opacity: 0.15 },
          {
            y: 0,
            opacity: 1,
            duration: 0.55,
            delay: Math.min((idx % 3) * 0.06, 0.18),
            ease: 'power2.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: group,
              start: 'top 92%',
              once: true,
            },
          }
        );
      });
    }, mainRef);

    return () => {
      ctx.revert();
      gsap.ticker.remove(tick);
      lenis.destroy();
    };
  }, [isClientMounted]);

  useEffect(() => {
    if (sampleVideoRef.current) {
      sampleVideoRef.current.muted = sampleAudioMuted;
    }
  }, [sampleAudioMuted, activeSampleId]);

  const currentScenario =
    SCENARIO_PROFILES.find((item) => item.id === activeScenarioId) || SCENARIO_PROFILES[0];
  const currentSample =
    VIDEO_SAMPLES.find((item) => item.id === activeSampleId) || VIDEO_SAMPLES[0];

  const user = isClientMounted ? storeUser : null;
  const accountDisplayName = user?.ho_ten?.trim() || user?.ten_dang_nhap || '';

  return (
    <div className="relative min-h-screen bg-[#050914] text-slate-100 flex flex-col overflow-x-clip">
      <PublicNavbar transparent />

      <main ref={mainRef} className="relative flex-1">
        {/* ===================================================================== */}
        {/* TẦNG 1: HERO — THƯƠNG HIỆU ZOREN (REACT + CSS AMBIENT)                */}
        {/* ===================================================================== */}
        <section
          id="hero-brand"
          className="relative scroll-mt-28 overflow-hidden pt-12 pb-24 sm:pt-16 sm:pb-32 border-b border-white/[0.06]"
        >
          {/* Ánh sáng bầu trời ban đêm dịu mắt tự nhiên */}
          <div
            className="pointer-events-none absolute -top-28 left-1/4 w-[540px] h-[420px] rounded-full bg-indigo-600/20 blur-[140px]"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute top-10 right-[12%] w-[480px] h-[440px] rounded-full bg-pink-500/15 blur-[140px]"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute bottom-0 inset-x-0 h-32 bg-gradient-to-t from-[#050914] to-transparent z-[4]"
            aria-hidden="true"
          />

          {/* Màn gradient bảo vệ độ tương phản chữ bên trái */}
          <div
            className="pointer-events-none absolute inset-0 z-[3] bg-gradient-to-r from-[#050914]/80 via-[#050914]/35 to-transparent"
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center pointer-events-none">
            {/* Cột Trái (7 cột): Tên Thương Hiệu ZOREN Nổi bật + CTA Tinh gọn */}
            <div className="lg:col-span-7 space-y-6 text-center lg:text-left pointer-events-auto">
              {user && (
                <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/[0.06] backdrop-blur-xl border border-cyan-400/30 text-xs font-medium text-white shadow-sm">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <UserCheck className="w-3.5 h-3.5 text-emerald-300" />
                  <span>
                    Xin chào, <strong>{accountDisplayName}</strong>
                  </span>
                  <span className="text-white/35">•</span>
                  <span className="text-emerald-300 font-semibold">
                    Còn {user.so_phut_con_lai ?? 0} phút
                  </span>
                </div>
              )}

              {/* Biểu tượng Thương Hiệu ZOREN lớn với hiệu ứng CSS Kim loại Lỏng + Prism */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-4"
              >
                <div className="inline-flex flex-wrap items-center justify-center lg:justify-start gap-4">
                  <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl glass-floating prism-ring p-2.5 flex items-center justify-center shrink-0">
                    <img
                      src="/images/logo.png"
                      alt="Biểu tượng thương hiệu ZOREN"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex flex-col items-start">
                    <span className="text-[11px] font-mono uppercase tracking-[0.26em] text-cyan-300/90">
                      AI Video Localization Platform
                    </span>
                    <div className="flex items-baseline gap-3">
                      <span className="text-6xl sm:text-7xl xl:text-[88px] font-black tracking-tighter leading-none zoren-brand-display select-none">
                        ZOREN
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-indigo-500/30 to-cyan-500/30 border border-cyan-400/40 text-[11px] sm:text-xs font-mono font-bold text-cyan-200 tracking-widest">
                        STUDIO AI
                      </span>
                    </div>
                  </div>
                </div>

                <h1 className="text-[clamp(1.2rem,1.95vw,1.95rem)] font-bold tracking-tight leading-[1.2] text-white pt-1 lg:whitespace-nowrap">
                  {['Chuyển', 'ngữ', 'video', 'đa', 'ngôn', 'ngữ,'].map((w, i) => (
                    <motion.span
                      key={`${w}-${i}`}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.45, delay: 0.08 + i * 0.04, ease: [0.22, 1, 0.36, 1] }}
                      className="inline-block mr-[0.26em]"
                    >
                      {w}
                    </motion.span>
                  ))}
                  {['giữ', 'trọn', 'cảm', 'xúc', 'gốc'].map((w, i) => (
                    <motion.span
                      key={`${w}-accent-${i}`}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.45, delay: 0.34 + i * 0.04, ease: [0.22, 1, 0.36, 1] }}
                      className="inline-block mr-[0.26em] last:mr-0 bg-gradient-to-r from-cyan-300 via-pink-200 to-violet-300 bg-clip-text text-transparent"
                    >
                      {w}
                    </motion.span>
                  ))}
                </h1>
              </motion.div>

              <p className="text-sm sm:text-base lg:text-lg text-slate-300 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                Tách giọng hát, dịch thuật ngữ cảnh, lồng tiếng bản xứ và khớp phụ đề từng từ sang Tiếng Việt, Anh (UK), Nhật, Hàn và Trung Quốc.
              </p>

              <div className="pt-2 space-y-3">
                <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3.5">
                  <a
                    href={DESKTOP_RELEASE.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-cyan-400 via-sky-400 to-indigo-500 hover:from-cyan-300 hover:to-indigo-400 text-slate-950 font-extrabold text-sm sm:text-base transition-all shadow-[0_14px_38px_-6px_rgba(34,211,238,0.55)]"
                  >
                    <Download className="w-5 h-5" />
                    <span>Tải ZOREN Desktop (.exe)</span>
                  </a>
                  <a
                    href="#tai-ung-dung"
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-cyan-400/30 text-cyan-100 text-sm font-medium transition-all"
                  >
                    <span>Hướng dẫn cài đặt</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                </div>

                <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-4 gap-y-1.5 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5 text-cyan-300 font-medium">
                    <Monitor className="w-3.5 h-3.5" />
                    Phiên bản v{DESKTOP_RELEASE.version} cho {DESKTOP_RELEASE.platform}
                  </span>
                  <span className="text-slate-600">•</span>
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    Miễn phí tải xuống
                  </span>
                  <span className="text-slate-600">•</span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-violet-400" />
                    Cài đặt nhanh chóng
                  </span>
                </div>
              </div>
            </div>

            {/* Cột Phải (5 cột): Thẻ Mô Phỏng Giao Diện ZOREN Studio Desktop App */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-5 pointer-events-auto"
            >
              <div className="relative rounded-3xl bg-[#0B1224]/90 backdrop-blur-2xl border border-cyan-400/30 shadow-[0_28px_80px_-20px_rgba(34,211,238,0.28)] overflow-hidden">
                {/* Thanh tiêu đề cửa sổ Desktop App */}
                <div className="flex items-center justify-between px-4 py-3 bg-[#070C19] border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
                    <span className="ml-2 text-[11px] font-mono text-slate-300">
                      ZOREN Studio — v{DESKTOP_RELEASE.version}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300">
                    SẴN SÀNG
                  </span>
                </div>

                {/* Nội dung mô phỏng Workspace Desktop */}
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.04] border border-white/10 p-3.5">
                    <div className="space-y-0.5">
                      <p className="text-[11px] font-mono text-cyan-300 uppercase">
                        Studio Chuyển Ngữ Video
                      </p>
                      <p className="text-sm font-semibold text-white">
                        Dịch thuật, Lồng tiếng & Phụ đề Tự động
                      </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400/20 to-violet-500/20 border border-cyan-400/30 flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 text-cyan-300" />
                    </div>
                  </div>

                  {/* Thanh sóng âm lồng tiếng */}
                  <div className="rounded-2xl bg-[#070B17] border border-white/10 p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium flex items-center gap-1.5">
                        <Mic className="w-3.5 h-3.5 text-cyan-400" />
                        Lồng tiếng AI & Phụ đề đồng bộ
                      </span>
                      <span className="font-mono text-[11px] text-emerald-400">
                        VI → EN • JA • KO • ZH
                      </span>
                    </div>
                    <AudioWaveform active />
                    <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                      <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] py-2 px-2">
                        <p className="text-[10px] text-slate-400">Ngôn ngữ</p>
                        <p className="text-xs font-semibold text-white mt-0.5">Đa quốc gia</p>
                      </div>
                      <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] py-2 px-2">
                        <p className="text-[10px] text-slate-400">Âm thanh</p>
                        <p className="text-xs font-semibold text-cyan-300 mt-0.5">Giữ nhạc gốc</p>
                      </div>
                      <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] py-2 px-2">
                        <p className="text-[10px] text-slate-400">Xuất bản</p>
                        <p className="text-xs font-semibold text-emerald-300 mt-0.5">MP4 + SRT</p>
                      </div>
                    </div>
                  </div>

                  {/* Nút tải nhanh ngay dưới card */}
                  <a
                    href={DESKTOP_RELEASE.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-semibold text-sm transition-all shadow-lg"
                  >
                    <Download className="w-4 h-4" />
                    <span>Tải ứng dụng ngay</span>
                  </a>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Thanh lướt mượt giữa các Tiêu đề lớn cố định ngay dưới Navbar khi cuộn */}
        <FloatingSectionTitleBar />

        {/* ===================================================================== */}
        {/* CẢNH 2: CHUYỂN CẢNH GIỚI THIỆU VỀ NỀN TẢNG WEB ZOREN                 */}
        {/* ===================================================================== */}
        <ZorenIntroScene />

        {/* ===================================================================== */}
        {/* CẢNH 3: CHUYỂN CẢNH 3D TUẦN TỰ 5 BƯỚC (NÚT TRÒN -> FORM NỘI DUNG)     */}
        {/* ===================================================================== */}
        <section
          id="quy-trinh"
          className="relative scroll-mt-28 py-16 lg:py-24 border-t border-white/[0.06] bg-gradient-to-b from-[#060B18] via-[#091025] to-[#070C1B]"
        >
          <div className="zoren-scene-transition max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
            <GlidingSectionHeader
              indexLabel="03"
              eyebrow="QUY TRÌNH XỬ LÝ VIDEO 5 BƯỚC — TRÌNH CHIẾU 3D TUẦN TỰ"
              title="Kiến trúc Chuyển ngữ Chi tiết từ Video Gốc đến Thành phẩm"
              subtitle="Mỗi công đoạn lần lượt xuất hiện theo thứ tự 1 → 5: Nút tròn 3D mang đầy đủ thông tin bước, sau đó biến chuyển thành Form Nội dung chi tiết thực tế trích xuất trực tiếp từ hệ thống ZOREN."
            />

            <SequentialPipeline3DShowcase />
          </div>
        </section>

        {/* ===================================================================== */}
        {/* CẢNH 4: VIDEO THÀNH PHẨM STUDIO DEMO + NEON TIMELINE (#studio-demo)   */}
        {/* ===================================================================== */}
        <section id="studio-demo" className="relative scroll-mt-28 py-16 lg:py-24 border-t border-white/[0.06] bg-[#070C1B]">
          <div className="zoren-scene-transition max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            <GlidingSectionHeader
              indexLabel="04"
              eyebrow="ZOREN STUDIO LIVE DEMO"
              title="Trải nghiệm Thực tế Đầu ra Đa Ngôn ngữ & Khớp Khẩu Hình"
              subtitle="Đối chiếu trực tiếp 5 phiên bản chuyển ngữ, giọng nói AI bảo toàn cảm xúc nền và phụ đề đồng bộ thời gian thực."
            />

            <Tilt
              tiltMaxAngleX={1.8}
              tiltMaxAngleY={1.8}
              perspective={1500}
              scale={1.003}
              transitionSpeed={1000}
              glareEnable
              glareMaxOpacity={0.07}
              glareColor="#38bdf8"
              glarePosition="all"
              glareBorderRadius="1.5rem"
            >
              <div className="rounded-3xl glass-floating prism-ring overflow-hidden text-white">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-[#0A1124]/90">
                  <div className="flex items-center gap-3 min-w-0">
                    <AudioWaveform active className="h-3.5 scale-90 shrink-0" />
                    <span className="text-xs sm:text-sm font-semibold text-white truncate">
                      {currentSample.title}
                    </span>
                    <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/30 text-[11px] font-mono text-indigo-200">
                      {currentSample.langBadge}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[11px] font-medium text-cyan-200">
                      <Subtitles className="w-3 h-3 text-cyan-300" />
                      {currentSample.subtitleBadge}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextMuted = !sampleAudioMuted;
                        setSampleAudioMuted(nextMuted);
                        if (sampleVideoRef.current) {
                          sampleVideoRef.current.muted = nextMuted;
                          if (!nextMuted) {
                            sampleVideoRef.current.play().catch(() => {});
                          }
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                        sampleAudioMuted
                          ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                          : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25'
                      }`}
                    >
                      {sampleAudioMuted ? (
                        <>
                          <VolumeX className="w-3 h-3" />
                          <span>Bật âm thanh</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3 h-3" />
                          <span>Đang bật âm thanh</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="relative bg-black aspect-video">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={currentSample.src}
                      initial={{ opacity: 0.45 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0.45 }}
                      transition={{ duration: 0.22 }}
                      className="w-full h-full"
                    >
                      <video
                        ref={sampleVideoRef}
                        src={currentSample.src}
                        autoPlay
                        muted={sampleAudioMuted}
                        loop
                        controls
                        playsInline
                        preload="auto"
                        onVolumeChange={(e) => setSampleAudioMuted(e.currentTarget.muted)}
                        onTimeUpdate={(e) => setSampleCurrentTime(e.currentTarget.currentTime)}
                        onLoadedMetadata={(e) => {
                          setSampleDuration(e.currentTarget.duration || 15);
                          setSampleCurrentTime(0);
                        }}
                        className="w-full h-full object-contain"
                      >
                        <track
                          kind="subtitles"
                          src={currentSample.vttSrc}
                          srcLang={currentSample.vttLang}
                          label={currentSample.subtitleLabel}
                        />
                      </video>
                    </motion.div>
                  </AnimatePresence>
                </div>

                <NeonVideoTimeline
                  currentTime={sampleCurrentTime}
                  duration={sampleDuration}
                  langBadge={currentSample.langBadge}
                  onSeek={(sec) => {
                    if (sampleVideoRef.current) {
                      sampleVideoRef.current.currentTime = sec;
                      setSampleCurrentTime(sec);
                    }
                  }}
                />

                <div className="border-t border-white/10 bg-[#0A1124]/95 px-4 sm:px-6 py-3.5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {VIDEO_SAMPLES.map((sample) => {
                        const isActive = sample.id === activeSampleId;
                        return (
                          <button
                            key={sample.id}
                            type="button"
                            onClick={() => setActiveSampleId(sample.id)}
                            className={`relative px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                              isActive ? 'text-white' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {isActive && (
                              <motion.span
                                layoutId="studioChannelTab"
                                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                                className="absolute inset-0 rounded-lg bg-gradient-to-r from-indigo-600/80 to-cyan-500/70 border border-cyan-300/50"
                              />
                            )}
                            <span className="relative z-10">{sample.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <span className="hidden lg:inline-block text-[11px] font-mono text-cyan-300/80">
                      {currentSample.tag}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {currentSample.description}
                  </p>
                </div>
              </div>
            </Tilt>

            <div className="zoren-scroll-card grid grid-cols-2 lg:grid-cols-4 gap-4">
              {STUDIO_METRICS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.metric}
                    className="rounded-2xl bg-[#0B1225]/90 border border-slate-700/60 px-5 py-4 space-y-2 shadow-sm hover:border-cyan-400/40 transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-8 h-8 rounded-xl border flex items-center justify-center ${item.pillBg}`}
                      >
                        <Icon className={`w-4 h-4 ${item.accent}`} />
                      </span>
                      <span className="text-sm font-bold text-white">{item.metric}</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{item.label}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* TẦNG 3: CHI TIẾT QUÁ TRÌNH XỬ LÝ VIDEO — THREE.JS + REACT GRID        */}
        {/* ===================================================================== */}
        <section
          id="tinh-nang"
          className="relative scroll-mt-28 py-20 lg:py-24 border-t border-white/[0.06] bg-[#050914]"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
            <GlidingSectionHeader
              indexLabel="05"
              eyebrow="KIẾN TRÚC THƯƠNG MẠI & HIỆU NĂNG"
              title="Giải pháp Toàn diện cho Mọi Nhu cầu Bản địa hóa Video"
              accentGradient="from-violet-400 via-cyan-400 to-emerald-400"
            />

            {/* Cặp 2 cột Kịch bản & Kiểm soát Âm thanh */}
            <div className="zoren-scroll-card grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-7 rounded-3xl bg-[#0B1225]/90 border border-slate-700/60 p-6 flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base sm:text-lg font-bold text-white">
                      Tối ưu sắc thái theo từng định dạng nội dung
                    </h3>
                    <span className="text-[11px] font-semibold text-cyan-200 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30">
                      {currentScenario.badge}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-950/75 border border-white/10 p-1.5">
                    {SCENARIO_PROFILES.map((sc) => {
                      const active = sc.id === activeScenarioId;
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setActiveScenarioId(sc.id)}
                          className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                            active ? 'text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="scenarioTabPill"
                              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                              className="absolute inset-0 rounded-lg bg-gradient-to-r from-indigo-600 to-cyan-600 shadow-sm"
                            />
                          )}
                          <span className="relative z-10">{sc.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={currentScenario.id}
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -12 }}
                      transition={{ duration: 0.2 }}
                      className="space-y-3"
                    >
                      <p className="text-sm text-slate-300 leading-relaxed">
                        {currentScenario.summary}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                        {currentScenario.specs.map((sp) => (
                          <div
                            key={sp.key}
                            className="rounded-xl bg-slate-950/75 border border-white/10 px-3 py-2.5"
                          >
                            <p className="text-[11px] text-slate-400">{sp.key}</p>
                            <p className="text-xs font-semibold text-white mt-0.5">{sp.value}</p>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>

              <div className="lg:col-span-5 rounded-3xl bg-[#0B1225]/90 border border-slate-700/60 p-6 flex flex-col justify-between gap-5">
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
                    <Layers className="w-5 h-5" />
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    Kiểm soát từng luồng âm thanh & phụ đề
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Nghe lại âm thanh bóc tách độc lập, chuyển đổi tức thì giữa bản lồng tiếng và bản giữ nguyên giọng gốc cùng tệp .SRT chuẩn.
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-950/90 border border-cyan-400/25 px-4 py-3 flex items-center justify-between">
                    <span className="text-xs font-medium text-cyan-100">
                      Luồng giọng nói & nhạc nền
                    </span>
                    <AudioWaveform active className="h-4" />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SYNC_MODE_PILLS.map((pill) => (
                      <span
                        key={pill}
                        className="px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/10 text-[11px] font-medium text-slate-200"
                      >
                        {pill}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* 4 Thẻ Đối tượng sử dụng với hiệu ứng Tilt 3D */}
            <div className="zoren-scroll-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {TARGET_AUDIENCES.map((aud) => {
                const Icon = aud.icon;
                return (
                  <Tilt
                    key={aud.title}
                    tiltMaxAngleX={5}
                    tiltMaxAngleY={5}
                    perspective={1000}
                    scale={1.02}
                    transitionSpeed={800}
                    glareEnable
                    glareMaxOpacity={0.1}
                    glareColor="#22d3ee"
                    glarePosition="all"
                    glareBorderRadius="1.5rem"
                    className="h-full"
                  >
                    <div className="h-full rounded-3xl bg-[#0B1225]/90 border border-slate-700/60 hover:border-cyan-400/50 transition-all p-5 space-y-3">
                      <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-cyan-300">
                        <Icon className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm font-bold text-white">{aud.title}</h3>
                      <p className="text-xs text-slate-300 leading-relaxed">{aud.desc}</p>
                    </div>
                  </Tilt>
                );
              })}
            </div>

            {/* So sánh trực quan */}
            <div className="zoren-scroll-card grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
              <div className="rounded-3xl bg-[#090F1E] border border-slate-800 p-6 space-y-4">
                <div>
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    Cách làm thủ công
                  </p>
                  <h3 className="text-lg font-bold text-slate-200 mt-1">
                    Quy trình rời rạc truyền thống
                  </h3>
                </div>
                <ul className="space-y-3">
                  {TRADITIONAL_LIST.map((line) => (
                    <li key={line} className="flex items-start gap-2.5 text-sm text-slate-400">
                      <X className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-3xl bg-[#0C142B] border border-cyan-400/45 shadow-[0_18px_50px_-18px_rgba(34,211,238,0.22)] p-6 space-y-4">
                <div>
                  <p className="text-xs font-semibold text-cyan-300 uppercase tracking-wider">
                    Nền tảng hợp nhất
                  </p>
                  <h3 className="text-lg font-bold text-white mt-1">ZOREN Studio AI</h3>
                </div>
                <ul className="space-y-3">
                  {ZOREN_LIST.map((line) => (
                    <li key={line} className="flex items-start gap-2.5 text-sm text-slate-100 font-medium">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Khu vực Tải Ứng Dụng ZOREN Studio Desktop */}
            <div
              id="tai-ung-dung"
              className="zoren-scroll-card scroll-mt-28 relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B132B] via-[#10193B] to-[#091529] border border-cyan-400/40 px-6 py-10 sm:px-10 text-white shadow-[0_24px_70px_-20px_rgba(34,211,238,0.22)] space-y-8"
            >
              {isClientMounted && (
                <AmbientParticleCanvas className="absolute inset-0 z-0 pointer-events-none opacity-35" />
              )}

              <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
                <div className="space-y-2.5 max-w-2xl">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-400/15 border border-cyan-400/35 text-xs font-mono text-cyan-200">
                    <Sparkles className="w-3.5 h-3.5" />
                    ZOREN STUDIO DESKTOP • v{DESKTOP_RELEASE.version}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white">
                    Tải ứng dụng ZOREN Studio về máy tính
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Trải nghiệm không gian làm việc mượt mà, tốc độ xử lý nhanh và xuất bản video chuyển ngữ đa ngôn ngữ chuyên nghiệp ngay trên máy tính của bạn.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <a
                    href={DESKTOP_RELEASE.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-cyan-400 to-indigo-500 hover:from-cyan-300 hover:to-indigo-400 text-slate-950 font-extrabold text-sm transition-all shadow-[0_12px_34px_-6px_rgba(34,211,238,0.55)]"
                  >
                    <Download className="w-5 h-5" />
                    <span>Tải ứng dụng ngay</span>
                  </a>
                  <a
                    href={DESKTOP_RELEASE.releasesPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-3.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white text-sm font-medium transition-colors"
                  >
                    <span>Xem các phiên bản</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
              </div>

              {/* 3 bước bắt đầu nhanh trên Desktop App */}
              <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  {
                    step: '01',
                    title: 'Tải & Cài đặt ứng dụng',
                    desc: 'Tải bộ cài ZOREN Studio về máy và hoàn tất cài đặt chỉ trong chưa đầy một phút.',
                  },
                  {
                    step: '02',
                    title: 'Đăng nhập tài khoản',
                    desc: 'Mở ứng dụng để đăng nhập hoặc tạo tài khoản mới nhanh chóng bằng Email hoặc Google.',
                  },
                  {
                    step: '03',
                    title: 'Tạo video đa ngôn ngữ',
                    desc: 'Chọn video, chọn ngôn ngữ mong muốn và nhận ngay bản lồng tiếng kèm phụ đề hoàn chỉnh.',
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="rounded-2xl bg-[#070C1B]/80 border border-white/10 p-5 space-y-2"
                  >
                    <span className="inline-block text-xs font-mono font-bold text-cyan-300">
                      BƯỚC {item.step}
                    </span>
                    <h3 className="text-sm font-bold text-white">{item.title}</h3>
                    <p className="text-xs text-slate-300 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>

              <div className="relative z-10 flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-white/10 text-xs text-slate-300">
                {DESKTOP_RELEASE.highlights.map((item) => (
                  <span key={item} className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{item}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/10 bg-[#040711] py-8 text-slate-400">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5">
            <img
              src="/images/logo.png"
              alt="Logo ZOREN"
              className="w-6 h-6 rounded-lg object-contain bg-[#101320] border border-white/15 p-0.5"
            />
            <span className="font-semibold text-white">ZOREN</span>
            <span>• Nền tảng chuyển ngữ & khớp khẩu hình video AI</span>
          </div>

          <div className="flex items-center gap-5">
            <Link href="/pricing" className="hover:text-white transition-colors">
              Bảng giá
            </Link>
            <Link href="/support" className="hover:text-white transition-colors">
              Hỗ trợ
            </Link>
            <Link
              href={user ? '/dashboard' : '/sign-in'}
              className="hover:text-white transition-colors"
            >
              {user ? `Tài khoản: ${accountDisplayName}` : 'Đăng nhập'}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
