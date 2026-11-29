'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BaseEdge,
  Background,
  BackgroundVariant,
  Edge,
  EdgeLabelRenderer,
  EdgeProps,
  Handle,
  Node,
  NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import * as THREE from 'three';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motion } from 'framer-motion';
import {
  AudioLines,
  CheckCircle2,
  FileAudio,
  Film,
  GitBranch,
  Languages,
  Mic,
  ScanText,
  Sparkles,
  Subtitles,
  Upload,
  Waves,
} from 'lucide-react';
import { GlidingSectionHeader } from '@/components/ui/GlidingTitle';

export type SubScenario = 'all' | 'has_sub' | 'no_sub';
export type TargetLang = 'JA' | 'EN' | 'KO' | 'ZH';

export interface PipelineStageInfo {
  id: string;
  stepNum: string;
  shortTitle: string;
  subLabel: string;
  headline: string;
  coreSummary: string;
  livePreview: {
    leftLabel: string;
    leftValue: string;
    rightLabel: string;
    rightValue: string;
  };
  metrics: { value: string; label: string }[];
  accentHex: string;
  branch?: 'both' | 'has_sub' | 'no_sub';
  icon: typeof Upload;
}

const TARGET_LANG_META: Record<
  TargetLang,
  { name: string; sampleSub: string; voiceName: string }
> = {
  JA: {
    name: 'Tiếng Nhật (JA)',
    sampleSub: '「世界の果てまで行っても、この旋律は色褪せない。」',
    voiceName: 'Aoede Neural • Anime Pitch 99.4%',
  },
  EN: {
    name: 'Tiếng Anh (EN-UK)',
    sampleSub: '“Even to the ends of the earth, this melody remains.”',
    voiceName: 'Arthur HD • Cinema UK 98.9%',
  },
  KO: {
    name: 'Tiếng Hàn (KO)',
    sampleSub: '“세상의 끝까지 간다 해도, 이 선율은 그대로 남아요.”',
    voiceName: 'Min-Seo AI • Seoul Studio 99.1%',
  },
  ZH: {
    name: 'Tiếng Trung (ZH)',
    sampleSub: '“就算走到世界的尽头，这段旋律依然完好如初。”',
    voiceName: 'Xiaoxiao Pro • Mandarin 99.2%',
  },
};

function buildPipelineStages(lang: TargetLang): Record<string, PipelineStageInfo> {
  const tMeta = TARGET_LANG_META[lang];
  return {
    ingest: {
      id: 'ingest',
      stepNum: '01',
      shortTitle: 'Tải Video Gốc',
      subLabel: 'MP4 / MKV • Tách Hình & Âm',
      headline: 'Nạp Video Đầu Vào & Giải Mã Luồng Media',
      coreSummary:
        'Hệ thống tiếp nhận video gốc, tách riêng luồng khung hình (Video Stream) và luồng âm thanh gốc (Raw Audio) để đưa vào bộ phân tích AI.',
      livePreview: {
        leftLabel: 'Luồng Hình',
        leftValue: '1080p • 60 FPS (H.264)',
        rightLabel: 'Luồng Âm',
        rightValue: 'PCM 48kHz Stereo',
      },
      metrics: [
        { value: '4K / 1080p', label: 'Độ phân giải' },
        { value: '48kHz', label: 'Chuẩn lấy mẫu' },
        { value: '100%', label: 'Giữ khung hình' },
      ],
      accentHex: '#38bdf8',
      branch: 'both',
      icon: Upload,
    },
    stem_lang: {
      id: 'stem_lang',
      stepNum: '02',
      shortTitle: 'Tách Âm & Xem Tiếng Nào',
      subLabel: 'Giữ 100% BGM • Kiểm Tra Sub',
      headline: 'Bóc Tách Vocal / Nhạc Nền & Nhận Diện Ngôn Ngữ Gốc',
      coreSummary:
        'Tách sạch giọng nói (Vocal Stem) khỏi 100% nhạc nền Stereo (Demucs v4), tự động xác định âm thanh thuộc ngôn ngữ nào và kiểm tra video đã có Sub hay chưa.',
      livePreview: {
        leftLabel: 'Ngôn ngữ âm thanh',
        leftValue: 'Tiếng Việt (VI • 99.6%)',
        rightLabel: 'Nhạc nền & SFX',
        rightValue: 'Đã tách riêng 100% Stereo',
      },
      metrics: [
        { value: 'Tiếng Việt', label: 'Nhận diện tiếng' },
        { value: '100% BGM', label: 'Giữ nhạc nền' },
        { value: 'Tự động', label: 'Phân nhánh Sub' },
      ],
      accentHex: '#22d3ee',
      branch: 'both',
      icon: Waves,
    },
    has_sub: {
      id: 'has_sub',
      stepNum: '03A',
      shortTitle: 'Đã Có Sub Sẵn',
      subLabel: 'Quét OCR / Trích Sub Gốc',
      headline: 'Trường Hợp Đã Có Sub: Quét & Trích Xuất Sub Gốc',
      coreSummary:
        'Khi phát hiện video đã có phụ đề trên hình (Hardsub) hoặc track phụ đề sẵn, RapidOCR v6 trích xuất ngay lời Sub gốc kèm mốc thời gian chuẩn.',
      livePreview: {
        leftLabel: 'Trạng thái',
        leftValue: 'Phát hiện Hardsub / Softsub',
        rightLabel: 'Sub Text trích xuất',
        rightValue: '“Dù đi đến tận cùng thế giới...”',
      },
      metrics: [
        { value: '99.8%', label: 'Chuẩn chữ OCR' },
        { value: '±5ms', label: 'Khớp mốc hình' },
        { value: '180 FPS', label: 'Tốc độ quét' },
      ],
      accentHex: '#34d399',
      branch: 'has_sub',
      icon: ScanText,
    },
    no_sub: {
      id: 'no_sub',
      stepNum: '03B',
      shortTitle: 'Chưa Có Sub (Tạo Từ Voice)',
      subLabel: 'ASR Chuyển Giọng → Sub Lời',
      headline: 'Trường Hợp Chưa Có Sub: Chuyển Giọng Nói Thành Sub Lời',
      coreSummary:
        'Khi video chưa có phụ đề, mô hình ASR (WhisperX / Viet74K) nghe kênh Vocal vừa bóc tách để tự động tạo bộ Sub Text lời gốc khớp từng từ với giọng nói.',
      livePreview: {
        leftLabel: 'Trạng thái',
        leftValue: 'Video thô chưa có Sub',
        rightLabel: 'Tự tạo Sub từ Voice',
        rightValue: '“Dù đi đến tận cùng thế giới...”',
      },
      metrics: [
        { value: 'Viet74K', label: 'Nhận diện thoại' },
        { value: 'Word-Level', label: 'Mốc từng từ' },
        { value: '99.2%', label: 'Độ chuẩn lời' },
      ],
      accentHex: '#fbbf24',
      branch: 'no_sub',
      icon: Mic,
    },
    aligned_hub: {
      id: 'aligned_hub',
      stepNum: '04',
      shortTitle: 'Sub Voice & Sub Text Lời',
      subLabel: 'Đồng Bộ Lời & Giọng Gốc ±5ms',
      headline: 'Hợp Nhất Sub Voice & Sub Text Lời Gốc Chuẩn Timecode',
      coreSummary:
        'Điểm hội tụ cốt lõi: sau khi đã có đủ Sub Voice (đường cong cảm xúc & nhịp thở giọng gốc) và Sub Text lời, hệ thống khóa đồng bộ để sẵn sàng dịch kép.',
      livePreview: {
        leftLabel: 'Sub Text Lời Gốc',
        leftValue: 'Đã khóa Timecode từng câu',
        rightLabel: 'Sub Voice Gốc',
        rightValue: 'Đã trích xuất F0 Pitch & Nhịp thở',
      },
      metrics: [
        { value: 'Sub Text', label: 'Lời thoại chuẩn' },
        { value: 'Sub Voice', label: 'Giọng & Cảm xúc' },
        { value: '±5ms', label: 'Đồng bộ kép' },
      ],
      accentHex: '#a78bfa',
      branch: 'both',
      icon: GitBranch,
    },
    translate_sub: {
      id: 'translate_sub',
      stepNum: '05A',
      shortTitle: 'Dịch Sub Text',
      subLabel: `Dịch Lời → ${tMeta.name}`,
      headline: `Dịch Thuật Sub Text Lời Sang ${tMeta.name}`,
      coreSummary:
        'AI Đa phương thức dịch bộ Sub Text lời gốc sang ngôn ngữ đích, tự động tinh chỉnh số âm tiết và văn phong sát ngữ cảnh nhân vật.',
      livePreview: {
        leftLabel: 'Sub Gốc (VI)',
        leftValue: '“Dù đi đến tận cùng thế giới...”',
        rightLabel: `Sub Đã Dịch (${lang})`,
        rightValue: tMeta.sampleSub,
      },
      metrics: [
        { value: lang, label: 'Ngôn ngữ đích' },
        { value: '99.1%', label: 'Khớp độ dài câu' },
        { value: 'Gemini AI', label: 'Ngữ cảnh sâu' },
      ],
      accentHex: '#f472b6',
      branch: 'both',
      icon: Languages,
    },
    translate_voice: {
      id: 'translate_voice',
      stepNum: '05B',
      shortTitle: 'Dịch Voice Lồng Tiếng',
      subLabel: `Tái Tạo Giọng ${lang} Khớp F0`,
      headline: `Dịch Voice & Lồng Tiếng AI Sang ${tMeta.name}`,
      coreSummary:
        'Từ Sub Voice gốc và lời dịch, thuật toán Neural TTS + Praat TD-PSOLA tái tạo giọng lồng tiếng bản xứ giữ trọn cao độ cảm xúc và khớp khẩu hình.',
      livePreview: {
        leftLabel: 'Giọng Đích AI',
        leftValue: tMeta.voiceName,
        rightLabel: 'Đồng bộ khẩu hình',
        rightValue: 'Khớp nhịp thở gốc ±12ms',
      },
      metrics: [
        { value: '99.4%', label: 'Khớp cảm xúc F0' },
        { value: '±12ms', label: 'Khớp khẩu hình' },
        { value: 'Neural HD', label: 'Giọng bản xứ' },
      ],
      accentHex: '#c084fc',
      branch: 'both',
      icon: AudioLines,
    },
    final_insert: {
      id: 'final_insert',
      stepNum: '06',
      shortTitle: 'Chèn Sub & Voice Vào Video',
      subLabel: 'Ghép Nhạc Nền Gốc • Xuất MP4',
      headline: 'Chèn Sub Đã Dịch + Ghép Voice Lồng Tiếng & Nhạc Nền Vào Video',
      coreSummary:
        'Hòa trộn Voice đã dịch với 100% nhạc nền Stereo gốc, chèn hiệu ứng phụ đề bật sáng từng từ vào khung hình và xuất bản video hoàn chỉnh.',
      livePreview: {
        leftLabel: 'Kênh Âm Thanh Mới',
        leftValue: `Voice ${lang} + 100% Nhạc Nền Gốc`,
        rightLabel: 'Kênh Hình & Sub',
        rightValue: `Video HD + Sub ${lang} Typewriter-Pop`,
      },
      metrics: [
        { value: '2 Bản MP4', label: 'Lồng tiếng & Gốc' },
        { value: '100% BGM', label: 'Nhạc nền Stereo' },
        { value: '.SRT', label: 'Tệp Sub rời' },
      ],
      accentHex: '#22d3ee',
      branch: 'both',
      icon: Film,
    },
  };
}

interface CustomNodeData extends Record<string, unknown> {
  stage: PipelineStageInfo;
  isHovered: boolean;
  isDimmed: boolean;
  onEnter: (stage: PipelineStageInfo) => void;
  onLeave: () => void;
}

/**
 * Custom React Flow Node Component (@xyflow/react)
 */
function ZorenFlowNode({ data }: NodeProps<Node<CustomNodeData>>) {
  const { stage, isHovered, isDimmed, onEnter, onLeave } = data;
  const Icon = stage.icon;

  return (
    <div
      onMouseEnter={() => onEnter(stage)}
      onMouseLeave={onLeave}
      className={`relative rounded-2xl p-[1.6px] transition-all duration-200 cursor-pointer select-none ${
        isDimmed ? 'opacity-35 scale-[0.97]' : 'opacity-100'
      } ${
        isHovered
          ? 'scale-105 shadow-[0_0_32px_rgba(34,211,238,0.85),0_0_55px_rgba(167,139,250,0.6)] z-30'
          : 'shadow-[0_10px_28px_-8px_rgba(0,0,0,0.85)] hover:scale-[1.03]'
      }`}
      style={{
        background: isHovered
          ? 'linear-gradient(135deg, #22d3ee 0%, #f472b6 50%, #a78bfa 100%)'
          : `linear-gradient(135deg, ${stage.accentHex}aa, rgba(255,255,255,0.22))`,
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-cyan-300 !border-0"
      />
      <div className="rounded-[14px] bg-[#080E23]/95 backdrop-blur-md px-3.5 py-2.5 flex items-center gap-2.5">
        <span
          className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border bg-white/[0.05]"
          style={{
            borderColor: `${stage.accentHex}88`,
            color: stage.accentHex,
          }}
        >
          <Icon className="w-4 h-4" />
        </span>
        <div className="pr-1">
          <span
            className="text-[9.5px] font-mono font-extrabold block leading-none"
            style={{ color: stage.accentHex }}
          >
            BƯỚC {stage.stepNum}
          </span>
          <span className="text-xs font-bold text-white whitespace-nowrap block mt-0.5">
            {stage.shortTitle}
          </span>
          <span className="text-[10px] text-slate-300 whitespace-nowrap block">
            {stage.subLabel}
          </span>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!w-2 !h-2 !bg-violet-300 !border-0"
      />
    </div>
  );
}

/**
 * Custom React Flow Animated Signal Edge (@xyflow/react)
 */
function ZorenSignalEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const color = (data?.color as string) || '#22d3ee';
  const label = data?.label as string | undefined;
  const dimmed = Boolean(data?.dimmed);

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: color,
          strokeWidth: dimmed ? 1.2 : 2.2,
          opacity: dimmed ? 0.2 : 0.45,
          strokeDasharray: '5 5',
        }}
      />
      {!dimmed && (
        <path
          d={edgePath}
          fill="none"
          stroke={color}
          strokeWidth={2.6}
          strokeDasharray="10 18"
          className="animate-[dash_1.6s_linear_infinite]"
        />
      )}
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'none',
            }}
            className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold border backdrop-blur-sm transition-opacity ${
              dimmed ? 'opacity-25' : 'opacity-100'
            }`}
          >
            <span
              className="px-1.5 py-0.5 rounded-full bg-[#060B1D]/95 border border-white/15"
              style={{ color }}
            >
              {label}
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES = { zorenNode: ZorenFlowNode };
const EDGE_TYPES = { zorenEdge: ZorenSignalEdge };

/**
 * Subtle Three.js 3D Ambient Depth Particles behind the React Flow Pipeline
 */
function ThreePipelineBackdrop() {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 1200;
    const height = container.clientHeight || 470;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 0, 7);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const count = 65;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 12;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 2.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x38bdf8,
      size: 0.045,
      transparent: true,
      opacity: 0.45,
    });
    const points = new THREE.Points(geo, mat);
    scene.add(points);

    let rafId = 0;
    const startMs = performance.now();
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const t = (performance.now() - startMs) * 0.001;
      points.rotation.y = t * 0.035;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="pointer-events-none absolute inset-0 z-0"
      aria-hidden="true"
    />
  );
}

/**
 * Cảnh 02 — Sơ Đồ Luồng Chuyển Ngữ & Lồng Tiếng Video AI (Powered by @xyflow/react - GitHub xyflow/xyflow & VideoLingo Architecture)
 * Thể hiện rõ toàn bộ quy trình:
 * 01. Tải Video -> 02. Bóc tách âm thanh & Nhận diện tiếng nào + Kiểm tra có Sub chưa
 * -> (03A. Đã có Sub / 03B. Chưa có Sub tự tạo từ Voice)
 * -> 04. Đồng bộ Sub Voice & Sub Text lời
 * -> (05A. Dịch Sub Text + 05B. Dịch Voice Lồng tiếng)
 * -> 06. Chèn Sub & Ghép Voice + Nhạc nền gốc vào Video.
 */
export function ZorenIntroScene() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const [scenario, setScenario] = useState<SubScenario>('all');
  const [targetLang, setTargetLang] = useState<TargetLang>('JA');
  const [hoveredStage, setHoveredStage] = useState<PipelineStageInfo | null>(null);

  const stages = useMemo(() => buildPipelineStages(targetLang), [targetLang]);

  const nodes: Node<CustomNodeData>[] = useMemo(() => {
    const coords: Record<string, { x: number; y: number }> = {
      ingest: { x: 0, y: 145 },
      stem_lang: { x: 240, y: 145 },
      has_sub: { x: 505, y: 20 },
      no_sub: { x: 505, y: 270 },
      aligned_hub: { x: 775, y: 145 },
      translate_sub: { x: 1045, y: 20 },
      translate_voice: { x: 1045, y: 270 },
      final_insert: { x: 1310, y: 145 },
    };

    return Object.values(stages).map((st) => {
      const isDimmed =
        (scenario === 'has_sub' && st.branch === 'no_sub') ||
        (scenario === 'no_sub' && st.branch === 'has_sub');

      return {
        id: st.id,
        type: 'zorenNode',
        position: coords[st.id],
        data: {
          stage: st,
          isHovered: hoveredStage?.id === st.id,
          isDimmed,
          onEnter: (s) => setHoveredStage(s),
          onLeave: () => setHoveredStage(null),
        },
      };
    });
  }, [stages, scenario, hoveredStage]);

  const edges: Edge[] = useMemo(() => {
    const dimHasSub = scenario === 'no_sub';
    const dimNoSub = scenario === 'has_sub';

    return [
      {
        id: 'e-ingest-stem',
        source: 'ingest',
        target: 'stem_lang',
        type: 'zorenEdge',
        data: { color: '#38bdf8', label: 'Audio + Hình', dimmed: false },
      },
      {
        id: 'e-stem-hassub',
        source: 'stem_lang',
        target: 'has_sub',
        type: 'zorenEdge',
        data: { color: '#34d399', label: 'Nếu ĐÃ CÓ Sub', dimmed: dimHasSub },
      },
      {
        id: 'e-stem-nosub',
        source: 'stem_lang',
        target: 'no_sub',
        type: 'zorenEdge',
        data: { color: '#fbbf24', label: 'Nếu CHƯA CÓ Sub', dimmed: dimNoSub },
      },
      {
        id: 'e-hassub-aligned',
        source: 'has_sub',
        target: 'aligned_hub',
        type: 'zorenEdge',
        data: { color: '#34d399', label: 'Sub Gốc', dimmed: dimHasSub },
      },
      {
        id: 'e-nosub-aligned',
        source: 'no_sub',
        target: 'aligned_hub',
        type: 'zorenEdge',
        data: { color: '#fbbf24', label: 'Sub Từ Voice', dimmed: dimNoSub },
      },
      {
        id: 'e-aligned-transsub',
        source: 'aligned_hub',
        target: 'translate_sub',
        type: 'zorenEdge',
        data: { color: '#f472b6', label: 'Sub Text Lời', dimmed: false },
      },
      {
        id: 'e-aligned-transvoice',
        source: 'aligned_hub',
        target: 'translate_voice',
        type: 'zorenEdge',
        data: { color: '#c084fc', label: 'Sub Voice Gốc', dimmed: false },
      },
      {
        id: 'e-transsub-final',
        source: 'translate_sub',
        target: 'final_insert',
        type: 'zorenEdge',
        data: { color: '#f472b6', label: 'Chèn Sub Dịch', dimmed: false },
      },
      {
        id: 'e-transvoice-final',
        source: 'translate_voice',
        target: 'final_insert',
        type: 'zorenEdge',
        data: { color: '#c084fc', label: 'Chèn Voice Dịch', dimmed: false },
      },
    ];
  }, [scenario]);

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    gsap.registerPlugin(ScrollTrigger);
    const ctx = gsap.context(() => {
      gsap.fromTo(
        stage,
        { y: 32, opacity: 0.82, scale: 0.98 },
        {
          y: 0,
          opacity: 1,
          scale: 1,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: section,
            start: 'top 90%',
            end: 'top 25%',
            scrub: 0.75,
          },
        }
      );
    }, section);

    return () => ctx.revert();
  }, []);

  return (
    <section
      id="gioi-thieu"
      ref={sectionRef}
      className="relative scroll-mt-28 py-14 lg:py-20 bg-gradient-to-b from-[#040814] via-[#070E22] to-[#050A17] overflow-hidden"
    >
      <div
        className="pointer-events-none absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent"
        aria-hidden="true"
      />

      <div ref={stageRef} className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2.5">
            <GlidingSectionHeader
              indexLabel="02"
              eyebrow="GIỚI THIỆU LUỒNG XỬ LÝ ZOREN STUDIO AI"
              title="ZOREN — Khi Mọi Ngôn Ngữ Đều Mang Trọn Cảm Xúc Gốc"
              accentGradient="from-cyan-400 via-pink-400 to-violet-400"
            />
            <p className="max-w-3xl text-xs sm:text-sm text-slate-300 leading-relaxed">
              Từ lúc <strong className="text-white">Tải video</strong> → <strong className="text-cyan-300">Bóc tách âm thanh & Nhận diện tiếng gốc</strong> → Kiểm tra <strong className="text-emerald-300">Đã có Sub</strong> hay <strong className="text-amber-300">Chưa có Sub</strong> để chuẩn hóa <strong className="text-violet-300">Sub Voice & Sub Text lời</strong> → <strong className="text-pink-300">Dịch Sub + Dịch Voice</strong> rồi chèn hoàn chỉnh vào video.
            </p>
          </div>

          {/* Bộ lọc kịch bản phân nhánh & Ngôn ngữ đích */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#080F24] border border-white/10 text-xs">
              {(
                [
                  { key: 'all', label: 'Tất cả nhánh' },
                  { key: 'has_sub', label: 'Video Đã Có Sub' },
                  { key: 'no_sub', label: 'Video Chưa Có Sub' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setScenario(item.key)}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                    scenario === item.key
                      ? 'bg-cyan-500/25 border border-cyan-400/50 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#080F24] border border-white/10 text-xs font-mono">
              {(['JA', 'EN', 'KO', 'ZH'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setTargetLang(code)}
                  className={`px-2 py-1 rounded-lg font-bold transition-colors ${
                    targetLang === code
                      ? 'bg-violet-500/30 border border-violet-400/50 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  → {code}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* SÂN KHẤU REACT FLOW (@xyflow/react) + THREE.JS 3D */}
        <div
          onMouseLeave={() => setHoveredStage(null)}
          className="relative w-full h-[460px] sm:h-[490px] rounded-[30px] bg-gradient-to-b from-[#070D22]/95 via-[#050918]/98 to-[#070E24]/95 border border-cyan-400/25 shadow-[0_28px_90px_-24px_rgba(34,211,238,0.22)] overflow-hidden"
        >
          <ThreePipelineBackdrop />

          <ReactFlowProvider>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              onNodeMouseEnter={(_e, node) => setHoveredStage(node.data.stage)}
              onNodeMouseLeave={() => setHoveredStage(null)}
              fitView
              fitViewOptions={{ padding: 0.04 }}
              panOnDrag={false}
              panOnScroll={false}
              zoomOnScroll={false}
              zoomOnPinch={false}
              zoomOnDoubleClick={false}
              preventScrolling={false}
              nodesDraggable={false}
              nodesConnectable={false}
              className="!bg-transparent relative z-10"
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={24}
                size={1.2}
                color="rgba(56, 189, 248, 0.18)"
              />
            </ReactFlow>
          </ReactFlowProvider>

          {/* KHUNG CHI TIẾT CỐT LÕI Ở GIỮA MÀN HÌNH KHI HOVER (Unmounts tức thì khi đưa chuột ra) */}
          {hoveredStage && (
            <div
              className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center p-4 bg-[#030714]/60 backdrop-blur-[4px]"
              aria-live="polite"
            >
              <div className="relative w-[92vw] max-w-[520px] rounded-3xl p-[2px] overflow-hidden shadow-[0_0_65px_-10px_rgba(34,211,238,0.7),0_0_100px_-15px_rgba(167,139,250,0.6)]">
                {/* Viền sáng xoay Tông chủ đạo Cyan × Violet × Pink × Bạc */}
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ duration: 5, repeat: Infinity, ease: 'linear' }}
                  className="pointer-events-none absolute -inset-[120%]"
                  style={{
                    background:
                      'conic-gradient(from 0deg, #22d3ee 0deg, #ffffff 60deg, #a78bfa 120deg, #f472b6 180deg, #ffffff 240deg, #38bdf8 300deg, #22d3ee 360deg)',
                  }}
                  aria-hidden="true"
                />

                <div className="relative z-10 rounded-[22px] bg-[#080E22] bg-gradient-to-br from-[#0D1634] via-[#080E22] to-[#060A18] p-6 space-y-4">
                  <div className="flex items-center gap-3.5">
                    <div
                      className="w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 bg-white/[0.05]"
                      style={{
                        borderColor: hoveredStage.accentHex,
                        color: hoveredStage.accentHex,
                        boxShadow: `0 0 24px -4px ${hoveredStage.accentHex}80`,
                      }}
                    >
                      <hoveredStage.icon className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <span
                        className="text-xs font-mono font-bold uppercase tracking-wider"
                        style={{ color: hoveredStage.accentHex }}
                      >
                        BƯỚC {hoveredStage.stepNum} // {hoveredStage.shortTitle}
                      </span>
                      <h3 className="text-base sm:text-lg font-extrabold text-white leading-snug mt-0.5">
                        {hoveredStage.headline}
                      </h3>
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                    {hoveredStage.coreSummary}
                  </p>

                  {/* Hộp Đối Chiếu Trực Quan Của Bước Đang Hover */}
                  <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#050A18] border border-white/10 p-3">
                    <div>
                      <span className="text-[10px] font-mono text-slate-400 uppercase block">
                        {hoveredStage.livePreview.leftLabel}
                      </span>
                      <span className="text-xs font-bold text-cyan-200 mt-0.5 block">
                        {hoveredStage.livePreview.leftValue}
                      </span>
                    </div>
                    <div className="border-l border-white/10 pl-3">
                      <span className="text-[10px] font-mono text-slate-400 uppercase block">
                        {hoveredStage.livePreview.rightLabel}
                      </span>
                      <span className="text-xs font-bold text-pink-200 mt-0.5 block">
                        {hoveredStage.livePreview.rightValue}
                      </span>
                    </div>
                  </div>

                  {/* 3 Chỉ số cốt lõi */}
                  <div className="grid grid-cols-3 gap-2.5">
                    {hoveredStage.metrics.map((m) => (
                      <div
                        key={m.label}
                        className="rounded-xl bg-[#0D1632] border border-cyan-400/30 p-2.5 text-center"
                      >
                        <p className="text-sm sm:text-base font-black font-mono bg-gradient-to-r from-cyan-300 via-white to-violet-300 bg-clip-text text-transparent">
                          {m.value}
                        </p>
                        <p className="text-[11px] text-slate-300 mt-0.5">{m.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
