'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion } from 'framer-motion';
import Tilt from 'react-parallax-tilt';
import {
  ArrowRight,
  AudioWaveform,
  CheckCircle2,
  CircleDot,
  Cpu,
  FileCode2,
  Film,
  Languages,
  Layers,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Subtitles,
} from 'lucide-react';
import { DetailedStepDemoPanel } from '@/components/ui/DetailedStepDemoPanel';

const PipelineThreeStage = dynamic(
  () =>
    import('@/components/ui/PipelineThreeStage').then(
      (mod) => mod.PipelineThreeStage
    ),
  { ssr: false, loading: () => null }
);

export type SequencePhase = 'orb' | 'form';
type RightPreviewTab = 'demo' | 'three' | 'video';

export interface ProjectPipelineStep {
  step: string;
  stepNumber: number;
  stageKey: string;
  progressRange: string;
  shortTitle: string;
  title: string;
  orbSummary: string;
  tag: string;
  hexColor: string;
  desc: string;
  details: string[];
  engines: string[];
  payloadSpec: string;
  io: string;
  videoSrc: string;
  icon: typeof Subtitles;
}

/**
 * 100% Authentic 5-Step Pipeline Content sourced directly from:
 * - backend/scripts/ai_media_processor.py
 * - backend/src/infrastructure/queue/ai-pipeline.worker.ts
 * - frontend/src/app/pipeline/progress/page.tsx
 * - .agents/skills/zoren-video-localization-studio/SKILL.md
 */
export const ZOREN_PROJECT_STEPS: ProjectPipelineStep[] = [
  {
    step: '01',
    stepNumber: 1,
    stageKey: 'KIEM_TRA_NGON_NGU_VA_SUB',
    progressRange: '01% – 20%',
    shortTitle: 'Nhận diện tiếng & Sub',
    title: 'Kiểm tra Ngôn ngữ Gốc, Nhận diện Sub & Phân loại Nội dung',
    orbSummary:
      'Kiểm tra xem video đang nói/hát tiếng gì, phát hiện phụ đề mềm (Soft-sub) hay phụ đề cứng trên hình (RapidOCR PP-OCRv6), đo nhịp BPM và phân loại Khẩu hình vs Bài hát.',
    tag: 'RapidOCR PP-OCRv6 • Silero VAD • Gemini Vision',
    hexColor: '#22d3ee',
    desc: 'Phân tích đồng thời hình ảnh khung hình (probe_media + _extract_visual_hardsub_timeline) và mẫu âm thanh 14s để lập hồ sơ cấu trúc video trước khi bóc tách.',
    details: [
      'Quét khung hình bằng RapidOCR (PP-OCRv6 ONNX) & Gemini Vision phát hiện PHU_DE_MEM, PHU_DE_CUNG hoặc KHONG_CO, tự động loại trừ watermark góc màn hình (LIVE TV, H2O).',
      'Tách thử mẫu giọng qua MDX & chạy Silero VAD (detect_spoken_language) để nhận diện chính xác ngôn ngữ gốc (vi, en, ja, ko, zh) và loại bỏ vùng nhạc dạo tổng hợp.',
      'Phân loại 5 chế độ (Phim Điện Ảnh, Vlog Đời Sống, Kể Chuyện, Bài Hát Âm Nhạc, Thuần Nhạc) & thiết lập luồng DUB_AND_SUB (mặc định BẬT lồng tiếng) hoặc SUB_ONLY.',
    ],
    engines: ['RapidOCR PP-OCRv6', 'Silero VAD', 'Gemini Vision', 'FFprobe 14s'],
    payloadSpec:
      'ANALYSIS { detectedSourceLang, hasOriginalSub, originalSubType, syncMode, audioMode, bpm }',
    io: 'Đầu vào: Video MP4 / MOV → Đầu ra: Hồ sơ Ngôn ngữ + Bản đồ OCR ROI',
    videoSrc: '/videos/sample-studio-lipsync-demo.mp4',
    icon: Subtitles,
  },
  {
    step: '02',
    stepNumber: 2,
    stageKey: 'BOC_TACH_AM_THANH_VA_SUB',
    progressRange: '21% – 40%',
    shortTitle: 'Bóc tách Âm & Sub gốc',
    title: 'Bóc tách Stem Giọng Gốc, Nhạc Nền Stereo & Lời Thoại Tinh Khiết',
    orbSummary:
      'Tách sạch 100% Giọng gốc (pure_vocals.mp3) và Nhạc nền Stereo không lời (clean_bgm.mp3) bằng UVR-MDX-NET-Voc_FT + Meta Demucs htdemucs, rồi trích xuất Sub gốc chuẩn từng từ.',
    tag: 'UVR-MDX-NET-Voc_FT • Demucs htdemucs • Viet74K ASR',
    hexColor: '#a78bfa',
    desc: 'Kết hợp Hybrid Ensemble (UVR-MDX-Voc_FT + Demucs 4-stem) tách độc lập giọng nhân vật và nhạc nền stereo, đồng thời nhận diện từng từ thoại không ảo giác.',
    details: [
      'Tách riêng pure_vocals_44k.wav & clean_bgm_44k.wav (drums + bass + other stereo nguyên bản) bằng UVR-MDX-NET-Voc_FT DirectML GPU kết hợp Meta Demucs htdemucs.',
      'Chạy bộ lọc Vocal-Gated 50ms (_build_asr_clarity_audio) triệt tiêu beat-drop EDM và ảo giác Silero VAD trên các đoạn thuần nhạc.',
      'Đồng thuận đa mô hình ASR: Tiếng Việt (PhoWhisper-ct2 + sherpa-onnx Zipformer2 + Google Speech + từ điển Viet74K) hoặc Đa ngôn ngữ (Faster-Whisper Large-v3-Turbo) xuất _orig.srt.',
    ],
    engines: ['UVR-MDX-Voc_FT', 'Demucs htdemucs', 'PhoWhisper + Zipformer2', 'Viet74K Dict'],
    payloadSpec:
      'STAGE_DATA { pure_vocals_key: "_vocals.mp3", clean_bgm_key: "_bgm.mp3", orig_srt: "_orig.srt" }',
    io: 'Đầu vào: Audio Mix 44.1kHz → Đầu ra: _vocals.mp3 + _bgm.mp3 + _orig.srt',
    videoSrc: '/videos/sample-creator-original-vi.mp4',
    icon: AudioWaveform,
  },
  {
    step: '03',
    stepNumber: 3,
    stageKey: 'PHIEN_DICH_AM_THANH_VA_SUB',
    progressRange: '41% – 60%',
    shortTitle: 'Phiên dịch AI Gemini',
    title: 'Thẩm định Đa phương thức Gemini Audio & Phiên dịch Ngữ cảnh Sâu',
    orbSummary:
      'AI Gemini nghe trực tiếp luồng giọng sạch đối chiếu Visual OCR để sửa sạch lỗi chính tả/tên riêng, hiệu đính nguyên câu không sót dòng rồi dịch chuẩn sang Anh (UK), Nhật, Hàn, Trung.',
    tag: 'Gemini 3.5 Audio • Multimodal Arbiter • Gemma 4 Context',
    hexColor: '#38bdf8',
    desc: 'Phối hợp gemini-3.5-transcribe nghe luồng pure_vocals cùng Multimodal Arbiter đối chiếu Visual OCR để chuẩn hóa ngữ nghĩa và dịch trọn vẹn không sót một câu nào.',
    details: [
      'Audio Listener Agent (gemini-3.5-transcribe) + Multimodal Arbiter kiểm âm đối chiếu Visual OCR khôi phục chính xác 100% dấu thanh, từ lóng và tên riêng nhân vật.',
      'Whole-Line Semantic Proofreader (_proofread_vietnamese_lines_with_ai) hiệu đính liền mạch nguyên câu, bảo đảm độ dài âm tiết khớp với cửa sổ thoại gốc.',
      'Dịch thuật ngữ cảnh chuyên biệt qua Gemini / Gemma 4 (gemma-4-26b-a4b-it) & Batch ZSEGxxx sang Anh (UK en-GB), Nhật (ja), Hàn (ko), Trung (zh) hoặc Việt, xuất .srt & .vtt.',
    ],
    engines: ['Gemini 3.5 Transcribe', 'Multimodal Arbiter', 'Gemma 4 26B', 'ZSEG Batch Sync'],
    payloadSpec:
      'STAGE_DATA { segments_count, sourceLang -> targetLang, trans_srt: "_trans.srt", trans_vtt: ".vtt" }',
    io: 'Đầu vào: Text thô + Visual OCR + pure_vocals → Đầu ra: Kịch bản Song ngữ .SRT/.VTT',
    videoSrc: '/videos/hero-ai-dubbing-showcase.mp4',
    icon: Languages,
  },
  {
    step: '04',
    stepNumber: 4,
    stageKey: 'GHEP_AM_THANH_VA_SUB',
    progressRange: '61% – 80%',
    shortTitle: 'Voice Studio & F0 PSOLA',
    title: 'Tổng hợp Giọng Voice Studio & Bảo toàn Đường cong Cao độ F0',
    orbSummary:
      'Nhận diện giới tính qua Formant F3 + F0, tổng hợp giọng đọc/hát bản xứ (Gemini TTS + Edge Neural), truyền đạt cao độ F0(t) bằng Praat TD-PSOLA và hòa âm êm với nhạc nền gốc.',
    tag: 'Gemini Voice TTS • Edge-TTS Neural • Praat TD-PSOLA',
    hexColor: '#f472b6',
    desc: 'Điều chỉnh đúng quãng giọng Nam/Nữ (Formant F3 + median F0), tổng hợp giọng bản xứ đa sắc thái và dùng Praat TD-PSOLA giữ nguyên cảm xúc nhân vật gốc.',
    details: [
      'Phân tích Formant F3 & trung vị F0 (detect_singer_or_speaker_gender_from_wav) chọn đúng giọng Nam/Nữ chuẩn bản xứ cho en-GB, ja, ko, zh hoặc vi.',
      'Tổng hợp giọng qua Hybrid Gemini TTS (gemini-3.8-flash-tts) + Edge-TTS Neural kèm WordBoundary timing; tự động chuyển giữ âm gốc 100% nếu bật SUB_ONLY_KEEP_ORIGINAL.',
      'Áp dụng Praat TD-PSOLA (imprint_melody_and_prosody_psola) chuyển giao nguyên vẹn đường cong cao độ F0(t), ngân rung vibrato và BGM Ducking (-15%) hòa âm phòng thu.',
    ],
    engines: ['Formant F3 + F0', 'Gemini 3.8 TTS', 'Edge-TTS Neural', 'Praat TD-PSOLA'],
    payloadSpec:
      'STAGE_DATA { audioMode: "DUB_AND_SUB | SUB_ONLY", medianF0, dubbed_voice_key: "_dub.mp3" }',
    io: 'Đầu vào: Kịch bản dịch + pure_vocals + clean_bgm → Đầu ra: _dub.mp3 + Audio Mix',
    videoSrc: '/videos/sample-studio-lipsync-demo.mp4',
    icon: Mic,
  },
  {
    step: '05',
    stepNumber: 5,
    stageKey: 'CANH_CHINH_KHOP_GIONG_CHU_NHIP',
    progressRange: '81% – 100%',
    shortTitle: 'Khớp Voice & Sub Động',
    title: 'Khớp Nhịp Typewriter-Pop Từng Từ & Xuất Song Song 2 Biến thể MP4',
    orbSummary:
      'Khóa từng chữ khớp biên độ giọng nói ±12ms (distribute_words_by_audio_envelope), render phụ đề 1 câu sát lề dưới bật sáng trái→phải và xuất song song bản Lồng tiếng + bản Âm gốc.',
    tag: 'Envelope Lip-Sync • ASS Typewriter-Pop • Dual FFmpeg Mux',
    hexColor: '#34d399',
    desc: 'Canh chuẩn thời điểm bật sáng từng từ theo đường bao năng lượng âm thanh, xóa/inpaint chữ gốc (nếu có) và xuất song song cả bản Lồng tiếng lẫn bản Giữ âm gốc.',
    details: [
      'Voice Envelope Lip-Sync (distribute_words_by_audio_envelope) neo mốc bật từng chữ theo biên độ giọng thực tế (±12ms) & bù đoạn ngân dài melisma.',
      'Render phụ đề Typewriter-Pop (write_styled_ass): nghiêm ngặt 1 câu mỗi cửa sổ sát lề dưới (Alignment=2), từng từ ẩn (\alpha&HFF&) và bật sáng tuần tự trái → phải.',
      'Xuất song song 2 tệp MP4: bản Lồng tiếng đầy đủ (<videoId>_<lang>.mp4) và bản Giữ âm gốc (-c:v copy _orig_audio.mp4) để bật/tắt Voice Sub tức thì + tệp .SRT + đối soát PayOS.',
    ],
    engines: ['Envelope Sync ±12ms', 'ASS Typewriter-Pop', 'FFmpeg Dual-Mux', 'PayOS Cloud'],
    payloadSpec:
      'COMPLETED { outputUrl: "<lang>.mp4", originalAudioUrl: "_orig_audio.mp4", transSrt: ".srt" }',
    io: 'Đầu vào: Master Tracks + ASS Sub → Đầu ra: Dubbed.mp4 + _orig_audio.mp4 + .SRT',
    videoSrc: '/videos/hero-ai-dubbing-showcase.mp4',
    icon: Sliders,
  },
];

const ORB_DURATION_MS = 3400;
const FORM_DURATION_MS = 5400;

/**
 * Interactive Sequential 3D Step Choreography Showcase:
 * Automatically progresses 01 → 02 → 03 → 04 → 05 in strict alternating sequence:
 *   Step N [3D Circular Orb with full project details]
 *     ──(3D Morph Transition)──▶
 *   Step N [3D Expanded Content Form with real project specs + Interactive Demo + Three.js + Video]
 *     ──(3D Orbital Advance)──▶
 *   Step N+1 [3D Circular Orb] ...
 */
export function SequentialPipeline3DShowcase() {
  const [activeStepIndex, setActiveStepIndex] = useState<number>(0);
  const [phase, setPhase] = useState<SequencePhase>('orb');
  const [autoPlay, setAutoPlay] = useState<boolean>(true);
  const [isPausedByHover, setIsPausedByHover] = useState<boolean>(false);
  const [rightTab, setRightTab] = useState<RightPreviewTab>('demo');

  const currentStep = ZOREN_PROJECT_STEPS[activeStepIndex] || ZOREN_PROJECT_STEPS[0];
  const StepIcon = currentStep.icon;

  // Automatic sequential timer: Step 1 Orb -> Step 1 Form -> Step 2 Orb -> Step 2 Form ... -> Step 5 Form -> Step 1 Orb
  useEffect(() => {
    if (!autoPlay || isPausedByHover) return;

    const delay = phase === 'orb' ? ORB_DURATION_MS : FORM_DURATION_MS;
    const timer = window.setTimeout(() => {
      if (phase === 'orb') {
        setPhase('form');
      } else {
        setPhase('orb');
        setActiveStepIndex((prev) => (prev + 1) % ZOREN_PROJECT_STEPS.length);
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [activeStepIndex, phase, autoPlay, isPausedByHover]);

  const jumpTo = (stepIdx: number, targetPhase: SequencePhase, keepAuto = false) => {
    setActiveStepIndex(stepIdx);
    setPhase(targetPhase);
    if (!keepAuto) {
      setAutoPlay(false);
    }
  };

  const advanceNext = () => {
    if (phase === 'orb') {
      setPhase('form');
    } else {
      setPhase('orb');
      setActiveStepIndex((prev) => (prev + 1) % ZOREN_PROJECT_STEPS.length);
    }
  };

  const restartSequenceFromStep1 = () => {
    setActiveStepIndex(0);
    setPhase('orb');
    setAutoPlay(true);
  };

  const radius = 212;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="space-y-6">
      {/* TOP SEQUENTIAL STEPPER & CHOREOGRAPHY CONTROLS */}
      <div className="rounded-3xl bg-[#070D20]/90 border border-white/10 p-3 sm:p-4 backdrop-blur-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2.5 text-xs font-mono">
            <span
              className="w-2.5 h-2.5 rounded-full animate-pulse"
              style={{ backgroundColor: currentStep.hexColor }}
            />
            <span className="text-slate-200 font-semibold">
              Trình tự 3D:{' '}
              <strong style={{ color: currentStep.hexColor }}>
                Bước {currentStep.step} / 05
              </strong>{' '}
              •{' '}
              <span className="text-white">
                {phase === 'orb'
                  ? 'Nút tròn Tổng quan 3D'
                  : 'Form Nội dung Chi tiết 3D'}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Phase switcher pills */}
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-slate-950/90 border border-white/10 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setPhase('orb')}
                className={`px-3 py-1 rounded-full transition-all ${
                  phase === 'orb'
                    ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                ● Nút tròn
              </button>
              <button
                type="button"
                onClick={() => setPhase('form')}
                className={`px-3 py-1 rounded-full transition-all ${
                  phase === 'form'
                    ? 'bg-violet-500/25 text-violet-200 border border-violet-400/50'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                ■ Form nội dung
              </button>
            </div>

            <button
              type="button"
              onClick={restartSequenceFromStep1}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/15 text-[11px] font-semibold text-slate-200 transition-colors"
              title="Chạy lại từ Nút tròn Bước 01"
            >
              <RotateCcw className="w-3 h-3 text-cyan-300" />
              <span>Từ Bước 1</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoPlay((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-semibold border transition-all ${
                autoPlay
                  ? 'bg-cyan-500/15 border-cyan-400/45 text-cyan-200 shadow-[0_0_20px_-6px_rgba(34,211,238,0.55)]'
                  : 'bg-white/[0.05] border-white/15 text-slate-300 hover:text-white'
              }`}
            >
              {autoPlay ? (
                <>
                  <Pause className="w-3 h-3 text-cyan-300" />
                  <span>{isPausedByHover ? 'Tạm dừng khi rê chuột' : 'Tự động 1→5: Bật'}</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 text-indigo-300 fill-current" />
                  <span>Tự động: Tắt</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 5-Step Sequence Progress Track (Nút tròn • Form per step) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {ZOREN_PROJECT_STEPS.map((st, idx) => {
            const Icon = st.icon;
            const isCurrent = idx === activeStepIndex;
            const isPast = idx < activeStepIndex;
            return (
              <button
                key={st.step}
                type="button"
                onClick={() => jumpTo(idx, 'orb', false)}
                className={`relative rounded-2xl p-2.5 text-left border transition-all overflow-hidden ${
                  isCurrent
                    ? 'bg-[#0E1736] text-white'
                    : isPast
                      ? 'bg-white/[0.04] border-emerald-400/25 text-slate-200 hover:border-white/25'
                      : 'bg-white/[0.02] border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/20'
                }`}
                style={
                  isCurrent
                    ? {
                        borderColor: `${st.hexColor}88`,
                        boxShadow: `0 0 24px -8px ${st.hexColor}66`,
                      }
                    : undefined
                }
              >
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center border text-[10px] font-mono font-bold"
                      style={{
                        borderColor: `${st.hexColor}66`,
                        backgroundColor: `${st.hexColor}18`,
                        color: st.hexColor,
                      }}
                    >
                      <Icon className="w-3 h-3" />
                    </span>
                    <span className="text-[11px] font-mono font-bold" style={{ color: st.hexColor }}>
                      B{st.step}
                    </span>
                  </span>

                  {/* Mini phase indicators inside stepper item */}
                  <span className="inline-flex items-center gap-1 text-[9px] font-mono">
                    <span
                      className={`w-2 h-2 rounded-full transition-all ${
                        isCurrent && phase === 'orb'
                          ? 'scale-125'
                          : isPast || (isCurrent && phase === 'form')
                            ? 'opacity-80'
                            : 'opacity-25'
                      }`}
                      style={{ backgroundColor: st.hexColor }}
                      title="Nút tròn"
                    />
                    <span className="text-slate-500">→</span>
                    <span
                      className={`w-2.5 h-2 rounded-sm transition-all ${
                        isCurrent && phase === 'form'
                          ? 'scale-110'
                          : isPast
                            ? 'opacity-80'
                            : 'opacity-25'
                      }`}
                      style={{ backgroundColor: st.hexColor }}
                      title="Form nội dung"
                    />
                  </span>
                </div>

                <p className="text-xs font-semibold truncate text-white">{st.shortTitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MAIN 3D PERSPECTIVE MORPH STAGE:                                      */}
      {/*   Phase 'orb'  -> 3D Circular Orb with full Step N info               */}
      {/*   Phase 'form' -> 3D Expanded Form with Step N full content & demo    */}
      {/* ===================================================================== */}
      <div
        onMouseEnter={() => setIsPausedByHover(true)}
        onMouseLeave={() => setIsPausedByHover(false)}
        className="relative min-h-[485px] sm:min-h-[505px] rounded-[32px] bg-gradient-to-b from-[#060B1A] via-[#09122B] to-[#050916] border border-white/10 p-4 sm:p-5 overflow-hidden flex items-center justify-center shadow-[0_32px_90px_-28px_rgba(34,211,238,0.22)]"
        style={{ perspective: '1600px' }}
      >
        {/* Synchronized Background Ambient 3D Halo matching Active Step */}
        <div
          className="pointer-events-none absolute inset-0 transition-all duration-700"
          style={{
            background: `radial-gradient(circle at 50% 48%, ${currentStep.hexColor}22 0%, rgba(15,23,42,0) 68%)`,
          }}
          aria-hidden="true"
        />

        {/* Subtle 3D Grid Floor */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-44 opacity-30 zoren-perspective-floor"
          aria-hidden="true"
        />

        <AnimatePresence mode="wait">
          {/* --------------------------------------------------------------- */}
          {/* STATE A: NÚT TRÒN 3D HIỂN THỊ ĐẦY ĐỦ THÔNG TIN BƯỚC N          */}
          {/* --------------------------------------------------------------- */}
          {phase === 'orb' && (
            <motion.div
              key={`orb-${currentStep.step}`}
              initial={{ opacity: 0, scale: 0.82, rotateY: -20, rotateX: 8 }}
              animate={{ opacity: 1, scale: 1, rotateY: 0, rotateX: 0 }}
              exit={{ opacity: 0, scale: 1.08, rotateY: 16 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26 }}
              className="relative z-10 w-full flex flex-col items-center justify-center gap-3.5 py-1"
              style={{ transformStyle: 'preserve-3d' }}
            >
              <Tilt
                tiltMaxAngleX={8}
                tiltMaxAngleY={8}
                perspective={1200}
                scale={1.02}
                transitionSpeed={900}
                glareEnable
                glareMaxOpacity={0.14}
                glareColor={currentStep.hexColor}
                glareBorderRadius="9999px"
              >
                {/* 3D Circular Orb Node ("Nút tròn ghi thông tin đầy đủ Bước N") */}
                <div
                  onClick={() => setPhase('form')}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setPhase('form');
                    }
                  }}
                  className="group relative w-[355px] h-[355px] sm:w-[445px] sm:h-[445px] rounded-full p-[3px] cursor-pointer flex items-center justify-center select-none"
                  style={{
                    boxShadow: `0 0 80px -15px ${currentStep.hexColor}66, inset 0 0 40px ${currentStep.hexColor}22`,
                  }}
                >
                  {/* Animated Rotating Conic Prism Border around Circle */}
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 8, repeat: Infinity, ease: 'linear' }}
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{
                      background: `conic-gradient(from 0deg, ${currentStep.hexColor}, #ffffff, #a78bfa, ${currentStep.hexColor})`,
                    }}
                    aria-hidden="true"
                  />

                  {/* SVG Countdown Progress Ring when Auto-Play is active */}
                  <svg
                    viewBox="0 0 450 450"
                    className="pointer-events-none absolute -inset-2.5 w-[calc(100%+20px)] h-[calc(100%+20px)] -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="225"
                      cy="225"
                      r={radius}
                      fill="none"
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="3"
                    />
                    <motion.circle
                      key={`orb-ring-${currentStep.step}-${autoPlay}-${isPausedByHover}`}
                      cx="225"
                      cy="225"
                      r={radius}
                      fill="none"
                      stroke={currentStep.hexColor}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      initial={{ strokeDashoffset: circumference }}
                      animate={{
                        strokeDashoffset: autoPlay && !isPausedByHover ? 0 : circumference * 0.25,
                      }}
                      transition={{
                        duration: autoPlay && !isPausedByHover ? ORB_DURATION_MS / 1000 : 0.4,
                        ease: 'linear',
                      }}
                    />
                  </svg>

                  {/* Deep 3D Sphere Interior with Full Step Project Information */}
                  <div
                    className="relative z-10 w-full h-full rounded-full px-8 sm:px-11 py-5 flex flex-col items-center justify-center text-center gap-2 overflow-hidden"
                    style={{
                      background: `radial-gradient(circle at 32% 24%, #16234d 0%, #091026 55%, #040713 100%)`,
                    }}
                  >
                    {/* Specular Sphere Highlight */}
                    <div
                      className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-36 rounded-full opacity-35 blur-2xl"
                      style={{ backgroundColor: currentStep.hexColor }}
                      aria-hidden="true"
                    />

                    {/* Step Number Badge + Icon */}
                    <div className="flex items-center gap-2">
                      <span
                        className="w-8 h-8 rounded-full flex items-center justify-center border"
                        style={{
                          backgroundColor: `${currentStep.hexColor}1f`,
                          borderColor: `${currentStep.hexColor}77`,
                          color: currentStep.hexColor,
                        }}
                      >
                        <StepIcon className="w-4 h-4" />
                      </span>
                      <span
                        className="px-3 py-1 rounded-full text-[11px] font-mono font-bold border"
                        style={{
                          backgroundColor: `${currentStep.hexColor}18`,
                          borderColor: `${currentStep.hexColor}55`,
                          color: currentStep.hexColor,
                        }}
                      >
                        BƯỚC {currentStep.step} / 05 • {currentStep.progressRange}
                      </span>
                    </div>

                    {/* Exact Backend Stage Key */}
                    <span className="text-[10px] font-mono tracking-wider text-slate-400">
                      {currentStep.stageKey}
                    </span>

                    {/* Step Full Title */}
                    <h3 className="text-base sm:text-lg font-extrabold text-white leading-snug max-w-[330px]">
                      {currentStep.title}
                    </h3>

                    {/* Full Step Description from Project */}
                    <p className="text-[11px] sm:text-xs text-slate-200 leading-relaxed max-w-[340px]">
                      {currentStep.orbSummary}
                    </p>

                    {/* Engine Pills */}
                    <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-[330px]">
                      {currentStep.engines.map((eng) => (
                        <span
                          key={eng}
                          className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/12 text-[10px] font-mono text-slate-200"
                        >
                          {eng}
                        </span>
                      ))}
                    </div>

                    {/* Input -> Output Full Wrapped Line */}
                    <p className="text-[10px] font-mono text-emerald-300/95 max-w-[300px] leading-snug">
                      {currentStep.io}
                    </p>

                    {/* Interactive Action Prompt inside Orb */}
                    <span
                      className="mt-0.5 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[11px] font-bold text-slate-950 transition-transform group-hover:scale-105"
                      style={{ backgroundColor: currentStep.hexColor }}
                    >
                      <span>Mở Form Nội dung Bước {currentStep.step}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </Tilt>

              <p className="text-xs font-mono text-slate-400">
                {autoPlay && !isPausedByHover
                  ? `Đang trình chiếu Nút tròn Bước ${currentStep.step} → tự động chuyển sang Form nội dung...`
                  : `Nhấn vào Nút tròn hoặc nút bên dưới để mở Form Nội dung Bước ${currentStep.step}`}
              </p>
            </motion.div>
          )}

          {/* --------------------------------------------------------------- */}
          {/* STATE B: FORM NỘI DUNG CHI TIẾT 3D BƯỚC N (LẤY ĐÚNG TỪ DỰ ÁN)    */}
          {/* --------------------------------------------------------------- */}
          {phase === 'form' && (
            <motion.div
              key={`form-${currentStep.step}`}
              initial={{ opacity: 0, scale: 0.86, rotateX: 8, y: 16 }}
              animate={{ opacity: 1, scale: 1, rotateX: 0, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, rotateY: -12, y: -10 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26 }}
              className="relative z-10 w-full"
              style={{ transformStyle: 'preserve-3d' }}
            >
              <Tilt
                tiltMaxAngleX={1.6}
                tiltMaxAngleY={1.6}
                perspective={1600}
                transitionSpeed={1000}
                glareEnable
                glareMaxOpacity={0.07}
                glareColor={currentStep.hexColor}
                glareBorderRadius="24px"
              >
                <div
                  className="rounded-3xl bg-[#080F24]/95 border p-5 sm:p-7 space-y-5 shadow-2xl relative overflow-hidden"
                  style={{
                    borderColor: `${currentStep.hexColor}66`,
                    boxShadow: `0 28px 80px -24px ${currentStep.hexColor}38`,
                  }}
                >
                  {/* Animated progress strip along top edge of Form when autoPlay is running */}
                  {autoPlay && !isPausedByHover && (
                    <motion.div
                      key={`form-bar-${currentStep.step}-${autoPlay}-${isPausedByHover}`}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: FORM_DURATION_MS / 1000, ease: 'linear' }}
                      className="origin-left absolute top-0 inset-x-0 h-[3px]"
                      style={{ backgroundColor: currentStep.hexColor }}
                    />
                  )}

                  {/* Form Header */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/10">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <span
                        className="w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: `${currentStep.hexColor}18`,
                          borderColor: `${currentStep.hexColor}66`,
                          color: currentStep.hexColor,
                        }}
                      >
                        <StepIcon className="w-5 h-5" />
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                          <span
                            className="font-bold px-2.5 py-0.5 rounded-full border"
                            style={{
                              color: currentStep.hexColor,
                              borderColor: `${currentStep.hexColor}55`,
                              backgroundColor: `${currentStep.hexColor}15`,
                            }}
                          >
                            FORM BƯỚC {currentStep.step} / 05 • {currentStep.progressRange}
                          </span>
                          <span className="text-slate-400">{currentStep.stageKey}</span>
                        </div>
                        <h3 className="text-lg sm:text-xl font-bold text-white leading-snug">
                          {currentStep.title}
                        </h3>
                      </div>
                    </div>

                    {/* Preview Mode Switcher inside Form (Demo Mẫu / 3D Three.js / Video Thực tế) */}
                    <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-950/90 border border-white/10 self-start shrink-0 text-xs">
                      {[
                        { id: 'demo', label: 'Demo Mẫu', icon: Sparkles },
                        { id: 'three', label: '3D Three.js', icon: Cpu },
                        { id: 'video', label: 'Video Minh Họa', icon: Film },
                      ].map((t) => {
                        const TIcon = t.icon;
                        const active = rightTab === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setRightTab(t.id as RightPreviewTab)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-all ${
                              active
                                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <TIcon className="w-3.5 h-3.5" />
                            <span>{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Form Body: Left = Exact Project Content | Right = Interactive Stage */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                    {/* LEFT (5 Cols): Authentic Project Specs & Implementation Details */}
                    <div className="lg:col-span-5 flex flex-col justify-between gap-4">
                      <div className="space-y-3.5">
                        <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                          {currentStep.desc}
                        </p>

                        <ul className="space-y-2.5">
                          {currentStep.details.map((bullet) => (
                            <li
                              key={bullet}
                              className="flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed rounded-xl bg-white/[0.03] border border-white/[0.07] p-3"
                            >
                              <CheckCircle2
                                className="w-4 h-4 shrink-0 mt-0.5"
                                style={{ color: currentStep.hexColor }}
                              />
                              <span>{bullet}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {currentStep.engines.map((eng) => (
                            <span
                              key={eng}
                              className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10 text-[11px] font-mono text-slate-200"
                            >
                              {eng}
                            </span>
                          ))}
                        </div>

                        <div className="rounded-xl bg-slate-950/90 border border-white/10 px-3.5 py-2.5 space-y-1 font-mono text-[11px]">
                          <div className="flex items-center gap-1.5 text-cyan-300 truncate">
                            <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{currentStep.payloadSpec}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-emerald-300">
                            <Layers className="w-3.5 h-3.5 shrink-0" />
                            <span>{currentStep.io}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* RIGHT (7 Cols): Real Step Demo UI / Three.js 3D Engine / Real Video Preview */}
                    <div className="lg:col-span-7 flex flex-col justify-between">
                      {rightTab === 'demo' && (
                        <DetailedStepDemoPanel activeStepIndex={activeStepIndex} />
                      )}

                      {rightTab === 'three' && (
                        <div className="h-full min-h-[340px]">
                          <PipelineThreeStage
                            activeStepIndex={activeStepIndex}
                            stepTitle={currentStep.title}
                            className="h-full"
                          />
                        </div>
                      )}

                      {rightTab === 'video' && (
                        <div className="rounded-3xl bg-[#050914] border border-cyan-400/25 p-4 space-y-3 h-full flex flex-col justify-between">
                          <div className="flex items-center justify-between text-xs font-mono">
                            <span className="text-cyan-300">
                              VIDEO MINH HỌA THỰC TẾ — BƯỚC {currentStep.step}
                            </span>
                            <span style={{ color: currentStep.hexColor }}>
                              {currentStep.progressRange}
                            </span>
                          </div>
                          <div className="relative rounded-2xl overflow-hidden bg-black border border-white/10 aspect-video my-auto">
                            <video
                              key={currentStep.videoSrc}
                              src={currentStep.videoSrc}
                              autoPlay
                              muted
                              loop
                              controls
                              playsInline
                              className="w-full h-full object-contain"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Form Footer Navigation */}
                  <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setPhase('orb')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-xs font-semibold text-slate-200 transition-colors"
                    >
                      <CircleDot className="w-3.5 h-3.5 text-cyan-300" />
                      <span>Quay lại Nút tròn Bước {currentStep.step}</span>
                    </button>

                    <button
                      type="button"
                      onClick={advanceNext}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-bold text-slate-950 transition-all hover:scale-[1.02]"
                      style={{ backgroundColor: currentStep.hexColor }}
                    >
                      <span>
                        {activeStepIndex < ZOREN_PROJECT_STEPS.length - 1
                          ? `Chuyển sang Nút tròn Bước 0${activeStepIndex + 2}`
                          : 'Quay lại Nút tròn Bước 01'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </Tilt>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
