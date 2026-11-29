'use client';

import React, { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api';
import {
  AudioOutputMode,
  DEFAULT_DUBBING_CONFIG,
  DUBBING_VOICE_PRESETS,
  DubbingStudioConfig,
  SUPPORTED_TARGET_LANGUAGES,
} from '@/lib/formatters';
import {
  AudioWaveform,
  Check,
  FolderOpen,
  Mic2,
  Sparkles,
  Subtitles,
  Volume2,
} from 'lucide-react';

interface AudioOutputModeControlProps {
  syncMode: string;
  audioMode: AudioOutputMode;
  onChange: (mode: AudioOutputMode) => void;
  targetLang?: string;
  onTargetLangChange?: (lang: string) => void;
  dubbingConfig?: DubbingStudioConfig;
  onDubbingConfigChange?: (cfg: DubbingStudioConfig) => void;
  projectTitle?: string;
  disabled?: boolean;
}

export function AudioOutputModeControl({
  audioMode,
  onChange,
  targetLang = 'vi',
  onTargetLangChange,
  dubbingConfig = DEFAULT_DUBBING_CONFIG,
  onDubbingConfigChange,
  projectTitle = 'Dự án mới',
  disabled = false,
}: AudioOutputModeControlProps) {
  const voiceSubOn = audioMode !== 'SUB_ONLY_KEEP_ORIGINAL';

  const [aiEngineLabel, setAiEngineLabel] = useState(
    'Trực tuyến - Gemini Web • Multi-Engine Contextual AI'
  );

  useEffect(() => {
    let active = true;
    apiClient
      .get('/videos/ai-capabilities')
      .then((res) => {
        if (!active) return;
        const d = res.data?.data;
        if (d) {
          if (d.geminiConfigured) {
            setAiEngineLabel(`Trực tuyến - Gemini ${d.geminiModel || '3.5 Flash'} • AI Studio`);
          } else {
            setAiEngineLabel('Trực tuyến - Gemini Web • Multi-Engine Contextual AI (0 Token)');
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const updateConfig = (patch: Partial<DubbingStudioConfig>) => {
    if (!onDubbingConfigChange) return;
    onDubbingConfigChange({
      ...dubbingConfig,
      ...patch,
    });
  };

  const handleLanguageSelect = (nextLang: string) => {
    if (onTargetLangChange) {
      onTargetLangChange(nextLang);
    }
    const matchingVoices = DUBBING_VOICE_PRESETS.filter(
      (v) => v.lang === nextLang || (nextLang === 'vi' && v.lang === 'vi')
    );
    if (
      matchingVoices.length > 0 &&
      !matchingVoices.some((v) => v.id === dubbingConfig.voiceId)
    ) {
      updateConfig({ voiceId: matchingVoices[0].id });
    }
  };

  const selectedVoiceObj =
    DUBBING_VOICE_PRESETS.find((v) => v.id === dubbingConfig.voiceId) ||
    DUBBING_VOICE_PRESETS[1];

  const virtualOutputPath = `C:\\Users\\ADMIN\\Desktop\\TN\\storage\\processed-videos\\${
    (projectTitle || 'Du_an_moi').trim() || 'Du_an_moi'
  }`;

  return (
    <div className="rounded-2xl border border-white/[0.11] bg-[#0e121f]/95 shadow-2xl overflow-hidden text-zinc-100">
      {/* Header: Lồng tiếng | Giọng đọc CapCut TTS / Neural TTS - Trực tuyến */}
      <div className="px-4 py-3.5 bg-gradient-to-r from-[#151b2e] via-[#131829] to-[#101423] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 shadow-inner">
            <AudioWaveform className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-white tracking-wide">Lồng tiếng</h3>
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-semibold text-emerald-300">
                {voiceSubOn ? 'Đang bật Lồng tiếng AI' : 'Chỉ tạo Phụ đề (Giữ âm gốc)'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Giọng đọc CapCut &amp; Neural Studio TTS - Trực tuyến • Tốc độ hội thoại tự nhiên
            </p>
          </div>
        </div>

        {/* Công tắc nhanh Bật/Tắt Lồng tiếng */}
        <div className="flex items-center gap-1.5 bg-[#090b13] p-1 rounded-xl border border-white/[0.08]">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange('DUB_AND_SUB')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              voiceSubOn
                ? 'bg-indigo-600 text-white shadow'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Mic2 className="w-3.5 h-3.5" />
            <span>Tạo lồng tiếng</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange('SUB_ONLY_KEEP_ORIGINAL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              !voiceSubOn
                ? 'bg-amber-600/80 text-white shadow'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Subtitles className="w-3.5 h-3.5" />
            <span>Chỉ ghép Sub</span>
          </button>
        </div>
      </div>

      {/* Body 2 cột giống hệt giao diện mẫu: Cột trái (Nguồn lời thoại) & Cột phải (Giọng đọc) */}
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* CỘT TRÁI: Nguồn lời thoại */}
          <div className="rounded-xl bg-[#131826]/90 border border-white/[0.08] p-3.5 space-y-3">
            <h4 className="text-xs font-bold text-white tracking-wide">Nguồn lời thoại</h4>

            <div className="space-y-0.5">
              <span className="text-[11px] text-zinc-400 block">Nguồn AI dịch lời thoại</span>
              <span className="text-xs font-medium text-indigo-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="truncate">{aiEngineLabel}</span>
              </span>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-zinc-300 block font-medium">
                Layer phụ đề
              </label>
              <select
                disabled={disabled}
                value={dubbingConfig.dialogueSourceLayer}
                onChange={(e) =>
                  updateConfig({
                    dialogueSourceLayer: e.target.value as DubbingStudioConfig['dialogueSourceLayer'],
                  })
                }
                className="w-full rounded-lg bg-[#1a2032] border border-white/[0.12] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400 transition-colors"
              >
                <option value="AUDIO_SPEECH_ASR">
                  Nhận dạng từ âm thanh gốc (Khớp khẩu hình miệng nói + Đối chiếu Sub)
                </option>
                <option value="VIDEO_HARDSUB_OCR">
                  Quét trực tiếp phụ đề gốc trên video (Visual Hard-Sub OCR 2fps)
                </option>
                <option value="AUTO_DETECT">
                  Tự động kết hợp Âm thanh gốc &amp; Phụ đề gốc trên hình
                </option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-zinc-300 block font-medium">
                Âm thanh để tạo phụ đề
              </label>
              <select
                disabled={disabled}
                value={dubbingConfig.audioLayer}
                onChange={(e) => updateConfig({ audioLayer: e.target.value })}
                className="w-full rounded-lg bg-[#1a2032] border border-white/[0.12] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400 transition-colors"
              >
                <option value="Layer 1">Layer 1 (Âm thanh Video chính - Tách sạch giọng gốc)</option>
                <option value="Layer 2">Layer 2 (Kênh Vocal tách riêng UVR-MDX-NET)</option>
              </select>
              <p className="text-[11px] text-zinc-400 pt-0.5">
                ZOREN sẽ nhận dạng lời thoại trên máy &amp; loại bỏ sạch 100% tiếng nói gốc.
              </p>
            </div>

            <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Ngôn ngữ phụ đề:</span>
              <span className="text-zinc-200 font-medium">
                Tự nhận diện từ phụ đề / âm thanh gốc
              </span>
            </div>
          </div>

          {/* CỘT PHẢI: Giọng đọc */}
          <div className="rounded-xl bg-[#131826]/90 border border-white/[0.08] p-3.5 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-white tracking-wide">Giọng đọc</h4>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-300 block font-medium">
                  Ngôn ngữ giọng đọc
                </label>
                <select
                  disabled={disabled}
                  value={targetLang}
                  onChange={(e) => handleLanguageSelect(e.target.value)}
                  className="w-full rounded-lg bg-[#1a2032] border border-white/[0.12] px-3 py-2 text-xs text-white outline-none focus:border-indigo-400 transition-colors"
                >
                  {SUPPORTED_TARGET_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-300 block font-medium">
                  Giọng đọc
                </label>
                <select
                  disabled={disabled || !voiceSubOn}
                  value={dubbingConfig.voiceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    updateConfig({ voiceId: nextId });
                    const picked = DUBBING_VOICE_PRESETS.find((v) => v.id === nextId);
                    if (picked && onTargetLangChange && picked.lang !== targetLang) {
                      onTargetLangChange(picked.lang);
                    }
                  }}
                  className="w-full rounded-lg bg-[#1a2032] border border-indigo-400/45 px-3 py-2 text-xs text-white outline-none focus:border-indigo-400 transition-colors disabled:opacity-50"
                >
                  {DUBBING_VOICE_PRESETS.map((voice) => (
                    <option key={voice.id} value={voice.id}>
                      {voice.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-lg bg-[#0b0e17] border border-white/[0.07] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-indigo-300 font-semibold flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{selectedVoiceObj.label}</span>
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200 font-mono">
                  +{selectedVoiceObj.rateOffset}% nhịp thoại
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                {selectedVoiceObj.description}. Tự động ngắt nghỉ đúng âm tiết và khớp thời điểm miệng nhân vật nói.
              </p>
            </div>
          </div>
        </div>

        {/* KHUNG DƯỚI: Phụ đề và tệp đầu ra */}
        <div className="rounded-xl bg-[#131826]/90 border border-white/[0.08] p-3.5 space-y-3">
          <h4 className="text-xs font-bold text-white tracking-wide">
            Phụ đề và tệp đầu ra
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Checkbox 1: Thêm phụ đề gốc */}
            <label className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-zinc-200 hover:text-white">
              <input
                type="checkbox"
                disabled={disabled}
                checked={dubbingConfig.addOriginalSubtitle}
                onChange={(e) =>
                  updateConfig({ addOriginalSubtitle: e.target.checked })
                }
                className="sr-only"
              />
              <span
                className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                  dubbingConfig.addOriginalSubtitle
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-[#1a2032] border-white/25 text-transparent'
                }`}
              >
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
              <span>Thêm phụ đề gốc (.SRT)</span>
            </label>

            {/* Checkbox 2: Thêm phụ đề theo giọng lồng */}
            <label className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-zinc-200 hover:text-white">
              <input
                type="checkbox"
                disabled={disabled}
                checked={dubbingConfig.addDubbedSubtitle}
                onChange={(e) =>
                  updateConfig({ addDubbedSubtitle: e.target.checked })
                }
                className="sr-only"
              />
              <span
                className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                  dubbingConfig.addDubbedSubtitle
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-[#1a2032] border-white/25 text-transparent'
                }`}
              >
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
              <span className="font-medium text-indigo-200">
                Thêm phụ đề theo giọng lồng
              </span>
            </label>

            {/* Checkbox 3: Tự động che phụ đề gốc trong video */}
            <label className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-zinc-200 hover:text-white">
              <input
                type="checkbox"
                disabled={disabled}
                checked={dubbingConfig.autoCoverOriginalSub}
                onChange={(e) =>
                  updateConfig({ autoCoverOriginalSub: e.target.checked })
                }
                className="sr-only"
              />
              <span
                className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                  dubbingConfig.autoCoverOriginalSub
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-[#1a2032] border-white/25 text-transparent'
                }`}
              >
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
              <span className="font-medium text-emerald-300">
                Tự động che phụ đề gốc trong video
              </span>
            </label>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <span className="text-[11px] text-zinc-400 shrink-0">Thư mục lưu</span>
            <div className="flex-1 rounded-lg bg-[#0b0e17] border border-white/[0.09] px-3 py-1.5 text-[11px] font-mono text-zinc-300 truncate">
              {virtualOutputPath}
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1a2032] border border-white/[0.1] text-[11px] text-zinc-300 shrink-0">
              <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
              <span>Tự động lưu</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
