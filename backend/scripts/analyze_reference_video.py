#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ZOREN Reference Dubbed Video Style Analyzer (Học Mẫu Ngữ Điệu, Nhấn Nhá, Ngắt Nghỉ & Văn Phong)
===============================================================================================
Phân tích 1 video mẫu đã lồng tiếng hoàn chỉnh (do người dùng cung cấp) để trích xuất:
  1. Tốc độ nhả chữ chuẩn (Syllables/sec - SPS & Words/sec - WPS) và hệ số tốc độ TTS (rate_base_pct).
  2. Biên độ nhấn nhá cao độ (F0 Pitch Range, Semitone Span, Pitch Inflection Hz).
  3. Nhịp ngắt nghỉ lấy hơi giữa câu (Internal Pause Duration ms & Pause Threshold).
  4. Độ động âm lượng nhấn giọng (Dynamic Emphasis Envelope Ratio) & Tỷ lệ BGM Ducking (dB).
  5. Văn phong câu dịch mẫu (bóc tách bằng Faster-Whisper để học cách xưng hô, đặt câu, độ dài câu).
Lưu hồ sơ ra `storage/reference_style_profile.json` để `ai_media_processor.py` tự động áp dụng 1:1.
"""

import os
import sys
import json
import glob
import time
import subprocess
import numpy as np
import soundfile as sf
from scipy import ndimage, signal

try:
    import parselmouth
    from parselmouth.praat import call as praat_call
except Exception:
    parselmouth = None
    praat_call = None

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PROFILE_OUT_PATH = os.path.join(PROJECT_ROOT, "storage", "reference_style_profile.json")
SAMPLE_DIR = os.path.join(PROJECT_ROOT, "video_mau")


def find_ffmpeg() -> str:
    static_ff = os.path.join(PROJECT_ROOT, "backend", "node_modules", "ffmpeg-static", "ffmpeg.exe")
    if os.path.exists(static_ff):
        return static_ff
    for cand in ["ffmpeg", r"C:\ffmpeg\bin\ffmpeg.exe"]:
        try:
            subprocess.run([cand, "-version"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
            return cand
        except Exception:
            pass
    return "ffmpeg"


def analyze_sample_video(video_path: str, transcribe_sample: bool = True) -> dict:
    if not os.path.exists(video_path):
        raise FileNotFoundError(f"Không tìm thấy video mẫu tại: {video_path}")

    ffmpeg_bin = find_ffmpeg()
    os.makedirs(os.path.dirname(PROFILE_OUT_PATH), exist_ok=True)
    tmp_wav = os.path.join(PROJECT_ROOT, "storage", "temp_ref_analysis_24k.wav")

    cmd = [
        ffmpeg_bin, "-y", "-i", video_path,
        "-vn", "-ac", "1", "-ar", "24000", "-f", "wav", tmp_wav
    ]
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)

    pcm, sr = sf.read(tmp_wav, dtype="float32")
    if pcm.ndim > 1:
        pcm = np.mean(pcm, axis=1)
    duration_sec = len(pcm) / float(sr)

    # 1. Phân tích đường bao năng lượng (RMS Envelope), nhịp ngắt nghỉ (Pause Cadence) & BGM Ducking
    hop = int(0.020 * sr)  # 20ms frame
    n_frames = max(1, len(pcm) // hop)
    rms = np.sqrt(np.mean(pcm[: n_frames * hop].reshape(n_frames, hop) ** 2, axis=1) + 1e-10)
    peak_rms = float(np.max(rms))
    p90_rms = float(np.percentile(rms, 90))
    p15_rms = float(np.percentile(rms, 15))

    speech_thr = max(0.008, p90_rms * 0.22)
    is_speech = rms >= speech_thr

    # Đo độ dài các nhịp ngắt nghỉ (pauses between 120ms and 1200ms) và độ dài cụm hơi (phrase bursts)
    pause_durations_ms = []
    phrase_durations_sec = []
    cur_run = 0
    cur_state = bool(is_speech[0])
    for val in is_speech:
        if bool(val) == cur_state:
            cur_run += 1
        else:
            dur_s = cur_run * 0.020
            if cur_state:
                if 0.25 <= dur_s <= 12.0:
                    phrase_durations_sec.append(dur_s)
            else:
                if 0.11 <= dur_s <= 1.25:
                    pause_durations_ms.append(dur_s * 1000.0)
            cur_state = bool(val)
            cur_run = 1

    median_pause_ms = float(np.median(pause_durations_ms)) if pause_durations_ms else 220.0
    median_phrase_sec = float(np.median(phrase_durations_sec)) if phrase_durations_sec else 1.85

    # Tỷ lệ chênh lệch giữa giọng lồng tiếng (P90) và nền âm thanh khi nghỉ (P15)
    voice_to_bgm_db = float(20.0 * np.log10(max(p90_rms, 1e-5) / max(p15_rms, 1e-5)))
    speech_rms_vals = rms[is_speech] if np.any(is_speech) else rms
    dynamic_emphasis_ratio = float(
        np.percentile(speech_rms_vals, 92) / max(np.median(speech_rms_vals), 1e-4)
    )

    # 2. Phân tích Cao độ F0 & Độ Nhấn Nhá (Pitch Inflection & Expressiveness)
    f0_median_hz = 165.0
    f0_std_st = 3.8
    f0_span_p90_p10_st = 7.2
    recommended_pitch_mod_hz = 6.0
    detected_gender = "male"

    if parselmouth is not None:
        try:
            max_analyze_samples = min(len(pcm), sr * 300)  # Phân tích tối đa 5 phút đầu
            snd = parselmouth.Sound(pcm[:max_analyze_samples].astype(np.float64), sampling_frequency=float(sr))
            pitch = praat_call(snd, "To Pitch (ac)", 0.02, 75.0, 15, "no", 0.04, 0.45, 0.035, 0.35, 0.14, 480.0)
            f0 = pitch.selected_array["frequency"]
            voiced = f0[f0 > 0]
            if len(voiced) >= 20:
                f0_median_hz = float(np.median(voiced))
                detected_gender = "male" if f0_median_hz < 178.0 else "female"
                st_vals = 12.0 * np.log2(voiced / 440.0) + 69.0
                f0_std_st = float(np.std(st_vals))
                f0_span_p90_p10_st = float(np.percentile(st_vals, 90) - np.percentile(st_vals, 10))
                recommended_pitch_mod_hz = float(np.clip(f0_std_st * 1.65, 3.0, 11.0))
        except Exception as e:
            print(f"[WARN] Praat F0 analysis fallback: {e}", file=sys.stderr)

    # 3. Phân tích Tốc độ nhả chữ (Syllables/sec) & Văn phong câu mẫu bằng Faster-Whisper (trên 120s đầu)
    measured_sps = 4.35
    sample_sentences = []
    if transcribe_sample:
        try:
            from faster_whisper import WhisperModel
            model_dir = r"D:\ZOREN_AI_MODELS\faster-whisper-large-v3-turbo-ct2"
            if not os.path.isdir(model_dir):
                model_dir = r"D:\ZOREN_AI_MODELS\pho-whisper-small-ct2"
            if os.path.isdir(model_dir):
                clip_120_wav = os.path.join(PROJECT_ROOT, "storage", "temp_ref_clip120.wav")
                subprocess.run(
                    [ffmpeg_bin, "-y", "-i", tmp_wav, "-t", "120", "-ar", "16000", "-ac", "1", clip_120_wav],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False
                )
                wm = WhisperModel(model_dir, device="cpu", compute_type="int8")
                clip_pcm, _ = sf.read(clip_120_wav, dtype="float32")
                if clip_pcm.ndim > 1:
                    clip_pcm = np.mean(clip_pcm, axis=1)
                segs_gen, _ = wm.transcribe(clip_pcm, language="vi", vad_filter=True)
                sps_list = []
                for s in segs_gen:
                    txt = (s.text or "").strip()
                    dur = max(0.35, float(s.end) - float(s.start))
                    words = [w for w in txt.split() if w]
                    if len(words) >= 3 and dur >= 0.6:
                        sps_list.append(len(words) / dur)
                        if len(sample_sentences) < 15:
                            sample_sentences.append({
                                "start": round(float(s.start), 2),
                                "end": round(float(s.end), 2),
                                "duration": round(dur, 2),
                                "wordCount": len(words),
                                "sps": round(len(words) / dur, 2),
                                "text": txt,
                            })
                if sps_list:
                    measured_sps = float(np.clip(np.median(sps_list), 3.2, 5.8))
                if os.path.exists(clip_120_wav):
                    os.remove(clip_120_wav)
        except Exception as e:
            print(f"[WARN] Sample transcription skipped: {e}", file=sys.stderr)

    try:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)
    except Exception:
        pass

    # Quy đổi measured_sps sang rate_base_pct chuẩn cho Edge-TTS / Neural TTS
    # (Mặc định +0% của Edge-TTS vi-VN đọc khoảng 3.45 âm tiết/giây)
    recommended_rate_pct = int(np.clip(round((measured_sps / 3.45 - 1.0) * 85.0), 10, 32))

    profile = {
        "sourceVideoPath": os.path.abspath(video_path),
        "analyzedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "durationSec": round(duration_sec, 2),
        "prosodyProfile": {
            "detectedPrimaryGender": detected_gender,
            "medianF0Hz": round(f0_median_hz, 1),
            "pitchStdSemitones": round(f0_std_st, 2),
            "pitchSpanP90P10Semitones": round(f0_span_p90_p10_st, 2),
            "recommendedPitchInflectionHz": round(recommended_pitch_mod_hz, 1),
            "measuredSyllablesPerSec": round(measured_sps, 2),
            "recommendedTtsRateBasePct": recommended_rate_pct,
            "medianBreathPauseMs": round(median_pause_ms, 0),
            "medianPhraseBurstSec": round(median_phrase_sec, 2),
            "dynamicEmphasisRatio": round(dynamic_emphasis_ratio, 2),
            "voiceToBgmDuckingDb": round(voice_to_bgm_db, 1),
            "macroIntonationTransferWeight": 0.20,
            "dynamicEnvelopeTransferWeight": 0.30,
        },
        "sampleSentences": sample_sentences,
    }

    with open(PROFILE_OUT_PATH, "w", encoding="utf-8") as f_out:
        json.dump(profile, f_out, ensure_ascii=False, indent=2)

    return profile


if __name__ == "__main__":
    target_path = sys.argv[1] if len(sys.argv) > 1 else None
    if not target_path:
        cands = []
        for ext in ("*.mp4", "*.mkv", "*.mov", "*.webm"):
            cands.extend(glob.glob(os.path.join(SAMPLE_DIR, ext)))
        if cands:
            cands.sort(key=os.path.getmtime, reverse=True)
            target_path = cands[0]
    if not target_path:
        print(json.dumps({
            "status": "WAITING_FOR_SAMPLE_VIDEO",
            "message": f"Hãy bỏ video mẫu đã dịch vào thư mục: {SAMPLE_DIR} rồi chạy lại script này.",
            "sampleDir": SAMPLE_DIR,
        }, ensure_ascii=False, indent=2))
        sys.exit(0)

    res = analyze_sample_video(target_path)
    print(json.dumps(res, ensure_ascii=False, indent=2))
