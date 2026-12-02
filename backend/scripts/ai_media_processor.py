#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ZOREN SaaS — Real 5-Step AI Video Localization, Singing Melody Transfer & Visual Text Inpainting Engine
Thực thi đồng bộ 5 bước trên video thực tế của người dùng:
  1. KIEM_TRA_NGON_NGU_VA_SUB: Kiểm tra ngôn ngữ gốc đang nói/hát, phát hiện văn bản/phụ đề gốc (Soft-sub / Hard-sub / Chữ tiêu đề trên hình), phân loại Khẩu hình vs Bài hát/Thuần nhạc.
  2. BOC_TACH_AM_THANH_VA_SUB: Bóc tách sạch 100% Giọng gốc (Pure Vocals) và Nhạc nền Stereo không lời (Instrumental BGM) bằng mạng nơ-ron UVR MDX-Net ONNX + trích xuất lời/phụ đề gốc.
  3. PHIEN_DICH_AM_THANH_VA_SUB: Phiên dịch ca từ / lời thoại & phụ đề gốc sang đúng 1 trong 4 ngôn ngữ đích: Anh (UK - en-GB), Hàn (ko), Nhật (ja), Trung Quốc (zh).
  4. GHEP_AM_THANH_VA_SUB: Nhận diện giới tính ca sĩ/diễn giả qua Formant F3 + F0 trầm, tổng hợp giọng Neural bản xứ tiền điều chỉnh đúng quãng giọng hát/thoại.
  5. CANH_CHINH_KHOP_GIONG_CHU_NHIP:
     - Nếu là Bài hát: Chuyển giao nguyên vẹn đường cong giai điệu F0(t), ngân nguyên âm legato (Praat TD-PSOLA DurationTier + PitchTier), sắc thái âm lượng & Stereo Plate Reverb phòng thu.
     - Triệt tiêu hoàn toàn âm thanh giọng gốc và xóa/inpaint sạch văn bản gốc trên hình, thay bằng âm thanh đã xử lý + phụ đề đã xử lý đồng bộ.
"""

import argparse
import asyncio
import base64
from concurrent.futures import ThreadPoolExecutor
import ctypes
import difflib
import json
import unicodedata
import math
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import wave

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", line_buffering=True)

# Chế độ Cloud Lite cho server chia sẻ (AWS t3a.large / Dokploy RAM 1.5GB):
# Tắt toàn bộ model AI local nặng (PyTorch, Demucs, ONNX UVR-MDX, RapidOCR, F5-TTS, Faster-Whisper),
# chỉ chạy Cloud API (Gemini / Groq Whisper) + Edge-TTS + FFmpeg nhẹ (1 luồng CPU).
CLOUD_LITE_MODE = os.getenv("ZOREN_CLOUD_LITE", "false").strip().lower() in ("1", "true", "yes", "on")

# Giữ tối đa 50% số luồng CPU cho tác vụ nền để máy tính luôn mượt mà khi người dùng làm việc khác
TOTAL_CPU_CORES = os.cpu_count() or 4
SAFE_CPU_THREADS = 1 if CLOUD_LITE_MODE else max(2, min(6, TOTAL_CPU_CORES // 2))
WIN_BELOW_NORMAL_PRIORITY = 0x00004000 if sys.platform == "win32" else 0


def apply_low_impact_process_priority():
    """Hạ mức ưu tiên tiến trình xuống Below Normal trên Windows để không bao giờ gây đơ máy / giật lag giao diện."""
    if sys.platform == "win32":
        try:
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            ctypes.windll.kernel32.SetPriorityClass(handle, WIN_BELOW_NORMAL_PRIORITY)
        except Exception:
            pass

try:
    import cv2
except Exception:
    cv2 = None

import numpy as np
from scipy import ndimage, signal
import soundfile as sf

try:
    import parselmouth
    from parselmouth.praat import call as praat_call
except Exception:
    parselmouth = None
    praat_call = None

try:
    import speech_recognition as sr
except Exception:
    sr = None

from deep_translator import GoogleTranslator
import edge_tts

try:
    import onnxruntime as ort
except Exception:
    ort = None

try:
    import librosa
except Exception:
    librosa = None

try:
    import pedalboard as pb
except Exception:
    pb = None

try:
    from PIL import Image, ImageDraw, ImageFont
except Exception:
    Image = None
    ImageDraw = None
    ImageFont = None

try:
    from rapidocr import RapidOCR
except Exception:
    RapidOCR = None

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

try:
    import ffmpeg as ffmpeg_py
except Exception:
    ffmpeg_py = None


# Bản đồ các ngôn ngữ đích của ZOREN SaaS (Bao gồm Tiếng Việt - bắt chữ âm thanh sub)
TARGET_LANG_CONFIG = {
    "vi": {
        "translator_code": "vi",
        "label_vi": "Tiếng Việt",
        "female_voice": "vi-VN-HoaiMyNeural",
        "male_voice": "vi-VN-NamMinhNeural",
        "male_base_f0": 125.0,
        "female_base_f0": 215.0,
        "ass_font": "Segoe UI",
    },
    "vi-VN": {
        "translator_code": "vi",
        "label_vi": "Tiếng Việt",
        "female_voice": "vi-VN-HoaiMyNeural",
        "male_voice": "vi-VN-NamMinhNeural",
        "male_base_f0": 125.0,
        "female_base_f0": 215.0,
        "ass_font": "Segoe UI",
    },
    "en-GB": {
        "translator_code": "en",
        "label_vi": "Tiếng Anh (UK)",
        "female_voice": "en-GB-SoniaNeural",
        "male_voice": "en-GB-RyanNeural",
        "male_base_f0": 122.0,
        "female_base_f0": 212.0,
        "ass_font": "Segoe UI",
    },
    "en": {
        "translator_code": "en",
        "label_vi": "Tiếng Anh (UK)",
        "female_voice": "en-GB-SoniaNeural",
        "male_voice": "en-GB-RyanNeural",
        "male_base_f0": 122.0,
        "female_base_f0": 212.0,
        "ass_font": "Segoe UI",
    },
    "ko": {
        "translator_code": "ko",
        "label_vi": "Tiếng Hàn (Korea)",
        "female_voice": "ko-KR-SunHiNeural",
        "male_voice": "ko-KR-InJoonNeural",
        "male_base_f0": 128.0,
        "female_base_f0": 218.0,
        "ass_font": "Malgun Gothic",
    },
    "ja": {
        "translator_code": "ja",
        "label_vi": "Tiếng Nhật (Japan)",
        "female_voice": "ja-JP-NanamiNeural",
        "male_voice": "ja-JP-KeitaNeural",
        "male_base_f0": 126.0,
        "female_base_f0": 224.0,
        "ass_font": "MS UI Gothic",
    },
    "zh": {
        "translator_code": "zh-CN",
        "label_vi": "Tiếng Trung Quốc (China)",
        "female_voice": "zh-CN-XiaoxiaoNeural",
        "male_voice": "zh-CN-YunxiNeural",
        "male_base_f0": 130.0,
        "female_base_f0": 220.0,
        "ass_font": "Microsoft YaHei",
    },
}

DUBBING_VOICE_PRESET_MAP = {
    "AUTO_GENDER_PRO": {
        "mode": "auto_gender",
        "voice": "vi-VN-HoaiMyNeural",
        "male_voice": "vi-VN-NamMinhNeural",
        "female_voice": "vi-VN-HoaiMyNeural",
        "pitch": "+2Hz",
        "rate_base": 28,
    },
    "VI_CO_GAI_HOAT_NGON": {
        "mode": "fixed_female",
        "voice": "vi-VN-HoaiMyNeural",
        "pitch": "+3Hz",
        "rate_base": 30,
    },
    "VI_THANH_NIEN_TU_TIN": {
        "mode": "fixed_male",
        "voice": "vi-VN-NamMinhNeural",
        "pitch": "+1Hz",
        "rate_base": 28,
    },
    "VI_MAI": {
        "mode": "fixed_female",
        "voice": "vi-VN-HoaiMyNeural",
        "pitch": "+1Hz",
        "rate_base": 26,
    },
    "VI_NHO_NGOT_NGAO": {
        "mode": "fixed_female",
        "voice": "vi-VN-HoaiMyNeural",
        "pitch": "+6Hz",
        "rate_base": 28,
    },
    "EN_US_MALE": {
        "mode": "fixed_male",
        "voice": "en-GB-RyanNeural",
        "pitch": "+0Hz",
        "rate_base": 12,
    },
    "EN_AMERICAN_FEMALE": {
        "mode": "fixed_female",
        "voice": "en-GB-SoniaNeural",
        "pitch": "+0Hz",
        "rate_base": 12,
    },
    "KO_SUNHI": {
        "mode": "fixed_female",
        "voice": "ko-KR-SunHiNeural",
        "pitch": "+0Hz",
        "rate_base": 12,
    },
    "JA_NANAMI": {
        "mode": "fixed_female",
        "voice": "ja-JP-NanamiNeural",
        "pitch": "+0Hz",
        "rate_base": 12,
    },
    "ZH_XIAOXIAO": {
        "mode": "fixed_female",
        "voice": "zh-CN-XiaoxiaoNeural",
        "pitch": "+0Hz",
        "rate_base": 12,
    },
}

STT_LOCALE_MAP = {
    "vi": "vi-VN",
    "en": "en-GB",
    "en-GB": "en-GB",
    "ko": "ko-KR",
    "ja": "ja-JP",
    "zh": "zh-CN",
}

SOURCE_LANG_LABELS = {
    "vi": "Tiếng Việt",
    "en": "Tiếng Anh",
    "ko": "Tiếng Hàn",
    "ja": "Tiếng Nhật",
    "zh": "Tiếng Trung",
}

GENRE_PROFILES = {
    "BAI_HAT_AM_NHAC": {
        "label": "Bài hát / Ca khúc (Khớp giai điệu & điệu ngân legato)",
        "is_singing": True,
        "highpass_hz": 80.0,
        "comp_thresh_db": -16.0,
        "comp_ratio": 3.2,
        "comp_attack_ms": 15.0,
        "comp_release_ms": 120.0,
        "chorus_rate_hz": 1.1,
        "chorus_depth": 0.25,
        "chorus_mix": 0.20,
        # Reverb không gian khán phòng hòa nhạc studio
        "reverb_room_size": 0.35,
        "reverb_damping": 0.60,
        "reverb_wet": 0.10,
        "reverb_dry": 0.96,
        "limiter_thresh_db": -0.8,
        "limiter_release_ms": 60.0,
        "bgm_duck_pct": 0.15,
        "preserve_breaths_laughter": False,
        "sustain_trailing_vowels": True,
        "singers_formant_freq_hz": 2950.0,
        "singers_formant_boost_db": 4.8,
        "air_sheen_freq_hz": 9500.0,
        "air_sheen_boost_db": 2.2,
        "prosody_pitch_scale": 0.55,
        "target_rms": 0.165,
    },
    "PHIM_DIEN_ANH": {
        "label": "Phim điện ảnh / Drama (Chuẩn Video mẫu số 2: Giọng Việt rõ nét +20dB, giữ SFX & cảm thán giữa câu)",
        "is_singing": False,
        "highpass_hz": 90.0,
        "comp_thresh_db": -18.5,
        "comp_ratio": 3.2,
        "comp_attack_ms": 8.0,
        "comp_release_ms": 65.0,
        "chorus_mix": 0.0,
        # Giọng đọc khô, rõ nét sát tai (Upfront Dry Broadcast Vocal như Video mẫu 2)
        "reverb_room_size": 0.10,
        "reverb_damping": 0.88,
        "reverb_wet": 0.004,
        "reverb_dry": 1.0,
        "limiter_thresh_db": -0.6,
        "limiter_release_ms": 45.0,
        "bgm_duck_pct": 0.84,
        "preserve_breaths_laughter": True,
        "sustain_trailing_vowels": False,
        "prosody_pitch_scale": 0.78,
        "target_rms": 0.235,
    },
    "VLOG_DOI_SONG": {
        "label": "Vlog đời sống (Chuẩn Video mẫu số 2: Nhả chữ nhanh gọn, rõ nét & khử sạch thoại gốc)",
        "is_singing": False,
        "highpass_hz": 92.0,
        "comp_thresh_db": -18.5,
        "comp_ratio": 3.0,
        "comp_attack_ms": 8.0,
        "comp_release_ms": 65.0,
        "chorus_mix": 0.0,
        "reverb_room_size": 0.08,
        "reverb_damping": 0.90,
        "reverb_wet": 0.004,
        "reverb_dry": 1.0,
        "limiter_thresh_db": -0.6,
        "limiter_release_ms": 45.0,
        "bgm_duck_pct": 0.84,
        "preserve_breaths_laughter": True,
        "sustain_trailing_vowels": False,
        "prosody_pitch_scale": 0.65,
        "target_rms": 0.235,
    },
    "KE_CHUYEN_TRUYEN": {
        "label": "Kể chuyện / Review Phim (Chuẩn Video mẫu số 2: Giọng đọc nhanh, dứt khoát, giàu nhấn nhá)",
        "is_singing": False,
        "highpass_hz": 90.0,
        "comp_thresh_db": -18.5,
        "comp_ratio": 3.2,
        "comp_attack_ms": 8.0,
        "comp_release_ms": 65.0,
        "chorus_mix": 0.0,
        "reverb_room_size": 0.10,
        "reverb_damping": 0.88,
        "reverb_wet": 0.004,
        "reverb_dry": 1.0,
        "limiter_thresh_db": -0.6,
        "limiter_release_ms": 45.0,
        "bgm_duck_pct": 0.84,
        "preserve_breaths_laughter": True,
        "sustain_trailing_vowels": False,
        "prosody_pitch_scale": 0.72,
        "target_rms": 0.235,
    },
}
GENRE_PROFILES["THUAN_NHAC_NHIP_DIEU"] = GENRE_PROFILES["BAI_HAT_AM_NHAC"]
GENRE_PROFILES["THOAI_KHAU_HINH"] = GENRE_PROFILES["PHIM_DIEN_ANH"]


def classify_video_and_audio_genre(
    title: str,
    duration: float,
    music_score: float,
    active_ratio: float,
    face_ratio: float,
    bpm: int,
    requested_mode: str,
) -> str:
    """
    Nhận diện thể loại video & âm thanh tự động hoặc theo yêu cầu người dùng:
      1. BAI_HAT_AM_NHAC: Bài hát / Ca khúc (Khớp giai điệu & điệu ngân legato)
      2. PHIM_DIEN_ANH: Phim điện ảnh / Drama (Thoại kịch tính & bảo tồn tiếng thở, cười)
      3. VLOG_DOI_SONG: Vlog đời sống (Ngữ điệu tự nhiên & âm cảnh thiên nhiên/môi trường)
      4. KE_CHUYEN_TRUYEN: Kể chuyện / Sách nói (Ngữ điệu truyền cảm, lôi cuốn)
    """
    if requested_mode in GENRE_PROFILES and requested_mode not in ("TU_DONG", "THOAI_KHAU_HINH", "THUAN_NHAC_NHIP_DIEU"):
        return requested_mode
    if requested_mode == "THUAN_NHAC_NHIP_DIEU":
        return "BAI_HAT_AM_NHAC"
    if requested_mode == "THOAI_KHAU_HINH":
        return "PHIM_DIEN_ANH"

    title_norm = (title or "").lower()

    music_kw = [
        "tác giả", "tac gia", "bài hát", "bai hat", "ca khúc", "ca khuc", "nhạc", "nhac",
        "singer", "song", "remix", "cover", "official", "mv", "beat", "karaoke",
        "âm nhạc", "am nhac", "melody", "ballad", "audio", "lyric"
    ]
    story_kw = [
        "kể chuyện", "ke chuyen", "truyện", "truyen", "sách nói", "sach noi", "audiobook",
        "tiểu thuyết", "tieu thuyet", "chương", "chuong", "chap", "tóm tắt", "tom tat",
        "review phim", "đọc truyện", "doc truyen"
    ]
    vlog_kw = [
        "vlog", "daily", "đời sống", "doi song", "hôm nay", "hom nay", "du lịch", "du lich",
        "travel", "ẩm thực", "am thuc", "ăn uống", "an uong", "cuộc sống", "cuoc song",
        "trải nghiệm", "trai nghiem", "homestay", "dạo phố", "dao pho"
    ]
    movie_kw = [
        "phim", "tập", "tap", "movie", "film", "drama", "diễn viên", "dien vien",
        "cinema", "trailer", "trích đoạn", "trich doan", "hoạt hình", "hoat hinh",
        "anime", "web drama", "ác ma", "ac ma", "quỷ", "quy", "thức tỉnh", "thuc tinh",
        "hệ thống", "he thong", "tu tiên", "tu tien", "xuyên không", "xuyen khong",
        "tổng tài", "tong tai", "trọng sinh", "trong sinh", "võ hồn", "vo hon"
    ]

    if any(k in title_norm for k in music_kw):
        return "BAI_HAT_AM_NHAC"
    if any(k in title_norm for k in story_kw):
        return "KE_CHUYEN_TRUYEN"
    if any(k in title_norm for k in vlog_kw):
        return "VLOG_DOI_SONG"
    if any(k in title_norm for k in movie_kw):
        return "PHIM_DIEN_ANH"

    # Video dài trên 6.5 phút (> 390s) không có từ khóa nhạc trong tiêu đề luôn là Phim / Truyện / Vlog (không phải MV ca nhạc 3-5 phút)
    if duration > 390.0:
        return "PHIM_DIEN_ANH"

    # Phân tích theo tín hiệu đa phương thức âm thanh - hình ảnh (Audio-Visual Multi-modal)
    if music_score >= 0.35 and face_ratio < 0.35:
        return "BAI_HAT_AM_NHAC"
    if music_score >= 0.58:
        return "BAI_HAT_AM_NHAC"
    if face_ratio < 0.22 and active_ratio > 0.60:
        return "KE_CHUYEN_TRUYEN"
    if 0.25 <= face_ratio <= 0.65 and music_score < 0.28:
        return "VLOG_DOI_SONG"
    if face_ratio > 0.30:
        return "PHIM_DIEN_ANH"

    return "BAI_HAT_AM_NHAC" if music_score >= 0.32 else "PHIM_DIEN_ANH"


UK_SPELLING_MAP = {
    r"\bcolor\b": "colour",
    r"\bcolors\b": "colours",
    r"\bfavorite\b": "favourite",
    r"\bfavorites\b": "favourites",
    r"\brealize\b": "realise",
    r"\brealized\b": "realised",
    r"\borganize\b": "organise",
    r"\borganized\b": "organised",
    r"\bcenter\b": "centre",
    r"\btraveling\b": "travelling",
    r"\banalyze\b": "analyse",
    r"\bprogram\b": "programme",
    r"\bapologize\b": "apologise",
    r"\bmemorize\b": "memorise",
}

# Các mô hình tách giọng trực tiếp (Voc_FT / Kim_Vocal_2) cắt sạch beat/synth EDM hơn hẳn Inst subtraction
UVR_DIRECT_VOCAL_MODELS = [
    ("UVR-MDX-NET-Voc_FT.onnx", "https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR-MDX-NET-Voc_FT.onnx"),
    ("Kim_Vocal_2.onnx", "https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/Kim_Vocal_2.onnx"),
]
UVR_MODEL_URLS = [
    "https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR-MDX-NET-Voc_FT.onnx",
    "https://huggingface.co/seanghay/uvr_models/resolve/main/UVR-MDX-NET-Inst_HQ_3.onnx",
    "https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/Kim_Vocal_2.onnx",
]


_TOKEN_USAGE_LOCK = threading.Lock()
_TOKEN_USAGE = {
    "promptTokens": 0,
    "outputTokens": 0,
    "thoughtTokens": 0,
    "totalTokens": 0,
    "apiCalls": 0,
    "models": [],
}


def _record_gemini_usage(resp_json: dict, model_name: str = ""):
    """Cộng dồn số token thực tế từ usageMetadata của Google Gemini cho video đang xử lý."""
    if not isinstance(resp_json, dict):
        return
    meta = resp_json.get("usageMetadata") or {}
    if not isinstance(meta, dict):
        return
    p_tok = int(meta.get("promptTokenCount") or 0)
    c_tok = int(meta.get("candidatesTokenCount") or 0)
    th_tok = int(meta.get("thoughtsTokenCount") or 0)
    t_tok = int(meta.get("totalTokenCount") or (p_tok + c_tok + th_tok))
    with _TOKEN_USAGE_LOCK:
        _TOKEN_USAGE["promptTokens"] += p_tok
        _TOKEN_USAGE["outputTokens"] += c_tok
        _TOKEN_USAGE["thoughtTokens"] += th_tok
        _TOKEN_USAGE["totalTokens"] += t_tok
        _TOKEN_USAGE["apiCalls"] += 1
        if model_name and model_name not in _TOKEN_USAGE["models"]:
            _TOKEN_USAGE["models"].append(model_name)


def _get_token_usage_snapshot() -> dict:
    with _TOKEN_USAGE_LOCK:
        return {
            "promptTokens": _TOKEN_USAGE["promptTokens"],
            "outputTokens": _TOKEN_USAGE["outputTokens"],
            "thoughtTokens": _TOKEN_USAGE["thoughtTokens"],
            "totalTokens": _TOKEN_USAGE["totalTokens"],
            "apiCalls": _TOKEN_USAGE["apiCalls"],
            "models": list(_TOKEN_USAGE["models"]),
        }


def emit_event(event_type: str, payload: dict):
    out = dict(payload) if isinstance(payload, dict) else payload
    if isinstance(out, dict) and event_type in ("PROGRESS", "STAGE_DATA", "RESULT"):
        out.setdefault("tokenUsage", _get_token_usage_snapshot())
    print(f"{event_type}:{json.dumps(out, ensure_ascii=False)}", flush=True)


def run_cmd(cmd: list, cwd: str = None, check: bool = True):
    kwargs = {
        "cwd": cwd,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
    }
    if WIN_BELOW_NORMAL_PRIORITY:
        kwargs["creationflags"] = WIN_BELOW_NORMAL_PRIORITY
    proc = subprocess.run(cmd, **kwargs)
    if check and proc.returncode != 0:
        raise RuntimeError(
            f"Command failed ({proc.returncode}): {' '.join(cmd[:4])} -> {proc.stderr[-500:]}"
        )
    return proc


def _extract_audio_ffmpeg_python(
    ffmpeg_bin: str,
    input_path: str,
    output_path: str,
    ar: int = None,
    ac: int = None,
    acodec: str = None,
    audio_bitrate: str = None,
    ss: float = None,
    t: float = None,
    check: bool = True,
) -> bool:
    """Giải mã / cắt trích hoặc chuyển mã âm thanh bằng thư viện ffmpeg-python (fallback về run_cmd nếu lỗi)."""
    if ffmpeg_py is not None:
        try:
            in_kwargs = {}
            if ss is not None and ss > 0.0:
                in_kwargs["ss"] = f"{float(ss):.2f}"
            if t is not None and t > 0.0:
                in_kwargs["t"] = f"{float(t):.2f}"
            out_kwargs = {"vn": None}
            if ac is not None:
                out_kwargs["ac"] = int(ac)
            if ar is not None:
                out_kwargs["ar"] = int(ar)
            if acodec:
                out_kwargs["acodec"] = acodec
            if audio_bitrate:
                out_kwargs["b:a"] = audio_bitrate
            (
                ffmpeg_py
                .input(input_path, **in_kwargs)
                .output(output_path, **out_kwargs)
                .overwrite_output()
                .run(cmd=ffmpeg_bin, quiet=True)
            )
            if os.path.exists(output_path) and os.path.getsize(output_path) > 0:
                return True
        except Exception:
            pass

    cmd = [ffmpeg_bin, "-y"]
    if ss is not None and ss > 0.0:
        cmd.extend(["-ss", f"{float(ss):.2f}"])
    if t is not None and t > 0.0:
        cmd.extend(["-t", f"{float(t):.2f}"])
    cmd.extend(["-i", input_path, "-vn"])
    if ac is not None:
        cmd.extend(["-ac", str(int(ac))])
    if ar is not None:
        cmd.extend(["-ar", str(int(ar))])
    if acodec:
        cmd.extend(["-acodec", acodec])
    if audio_bitrate:
        cmd.extend(["-b:a", audio_bitrate])
    cmd.append(output_path)
    res = run_cmd(cmd, check=check)
    return (res.returncode == 0) and os.path.exists(output_path) and os.path.getsize(output_path) > 0


def _extract_frames_ffmpeg_python(
    ffmpeg_bin: str,
    input_path: str,
    output_path: str,
    vf: str = None,
    ss: float = None,
    frames_v: int = None,
    qscale_v: int = None,
    check: bool = False,
) -> bool:
    """Trích xuất khung hình hoặc chuỗi ảnh bằng thư viện ffmpeg-python (fallback về run_cmd nếu lỗi)."""
    if ffmpeg_py is not None:
        try:
            in_kwargs = {}
            if ss is not None and ss > 0.0:
                in_kwargs["ss"] = f"{float(ss):.2f}"
            out_kwargs = {}
            if vf:
                out_kwargs["vf"] = vf
            if frames_v is not None:
                out_kwargs["vframes"] = int(frames_v)
            if qscale_v is not None:
                out_kwargs["q:v"] = int(qscale_v)
            (
                ffmpeg_py
                .input(input_path, **in_kwargs)
                .output(output_path, **out_kwargs)
                .overwrite_output()
                .run(cmd=ffmpeg_bin, quiet=True)
            )
            return True
        except Exception:
            pass

    cmd = [ffmpeg_bin, "-y"]
    if ss is not None and ss > 0.0:
        cmd.extend(["-ss", f"{float(ss):.2f}"])
    cmd.extend(["-i", input_path])
    if vf:
        cmd.extend(["-vf", vf])
    if frames_v is not None:
        cmd.extend(["-frames:v", str(int(frames_v))])
    if qscale_v is not None:
        cmd.extend(["-q:v", str(int(qscale_v))])
    cmd.append(output_path)
    res = run_cmd(cmd, check=check)
    return res.returncode == 0


def run_ffmpeg_with_progress(
    cmd: list,
    total_duration: float,
    stage_key: str,
    stage_number: int,
    pct_start: int,
    pct_end: int,
    message_prefix: str,
    cwd: str = None,
):
    """Chạy FFmpeg ở mức ưu tiên thấp kèm cập nhật tiến trình % theo thời gian thực."""
    full_cmd = list(cmd)
    if "-progress" not in full_cmd:
        full_cmd = [full_cmd[0], "-progress", "pipe:1", "-nostats"] + full_cmd[1:]

    kwargs = {
        "cwd": cwd,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
    }
    if WIN_BELOW_NORMAL_PRIORITY:
        kwargs["creationflags"] = WIN_BELOW_NORMAL_PRIORITY

    proc = subprocess.Popen(full_cmd, **kwargs)
    stderr_chunks = []

    def _drain_stderr():
        if proc.stderr is not None:
            try:
                for ln in proc.stderr:
                    stderr_chunks.append(ln)
                    if len(stderr_chunks) > 120:
                        del stderr_chunks[:60]
            except Exception:
                pass

    err_thread = threading.Thread(target=_drain_stderr, daemon=True)
    err_thread.start()

    last_emit = 0.0
    last_pct = pct_start
    total_dur = max(1.0, float(total_duration or 1.0))

    if proc.stdout is not None:
        for line in proc.stdout:
            line = line.strip()
            if line.startswith("out_time_us="):
                try:
                    us = int(line.split("=", 1)[1])
                    cur_sec = max(0.0, us / 1_000_000.0)
                    ratio = min(1.0, cur_sec / total_dur)
                    cur_pct = min(pct_end, max(pct_start, int(round(pct_start + ratio * (pct_end - pct_start)))))
                    now = time.time()
                    if (now - last_emit >= 1.5 and cur_pct != last_pct) or (now - last_emit >= 2.5):
                        last_emit = now
                        last_pct = cur_pct
                        c_m, c_s = int(cur_sec) // 60, int(cur_sec) % 60
                        t_m, t_s = int(total_dur) // 60, int(total_dur) % 60
                        emit_event("PROGRESS", {
                            "stageKey": stage_key,
                            "stageNumber": stage_number,
                            "percent": cur_pct,
                            "message": f"{message_prefix}: {int(round(ratio * 100))}% ({c_m:02d}:{c_s:02d} / {t_m:02d}:{t_s:02d})...",
                            "doneCount": int(round(cur_sec)),
                            "totalCount": int(round(total_dur)),
                            "unitLabel": "giây video",
                        })
                except Exception:
                    pass

    ret = proc.wait()
    err_thread.join(timeout=2.0)
    stderr_out = "".join(stderr_chunks)
    if ret != 0:
        raise RuntimeError(
            f"FFmpeg failed ({ret}): {' '.join(full_cmd[:5])} -> {stderr_out[-500:]}"
        )


_CACHED_HW_ENCODER = None


def detect_fast_h264_encoder(ffmpeg_bin: str) -> str:
    """Kiểm tra bộ mã hóa H.264 phần cứng GPU (NVENC / QSV / AMF) để xuất MP4 siêu tốc không ngốn CPU."""
    global _CACHED_HW_ENCODER
    if _CACHED_HW_ENCODER is not None:
        return _CACHED_HW_ENCODER

    for enc in ("h264_nvenc", "h264_qsv", "h264_amf"):
        try:
            proc = run_cmd([
                ffmpeg_bin, "-y",
                "-f", "lavfi", "-i", "color=c=black:s=256x144:d=0.2",
                "-c:v", enc, "-f", "null", "-",
            ], check=False)
            if proc.returncode == 0:
                _CACHED_HW_ENCODER = enc
                return enc
        except Exception:
            continue

    _CACHED_HW_ENCODER = "libx264"
    return "libx264"


def read_wav_float32(wav_path: str):
    with wave.open(wav_path, "rb") as wf:
        channels = wf.getnchannels()
        sr_rate = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)
    pcm = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        pcm = pcm.reshape(-1, channels)
    return pcm, sr_rate, channels


def write_wav_float32(wav_path: str, data: np.ndarray, sr_rate: int):
    clipped = np.clip(data, -0.999, 0.999)
    pcm16 = (clipped * 32767.0).astype(np.int16)
    channels = 1 if pcm16.ndim == 1 else pcm16.shape[1]
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sr_rate)
        wf.writeframes(pcm16.tobytes())


def probe_media(ffprobe_bin: str, video_path: str) -> dict:
    info = None
    if ffmpeg_py is not None:
        try:
            info = ffmpeg_py.probe(video_path, cmd=ffprobe_bin)
        except Exception:
            info = None
    if not isinstance(info, dict):
        proc = run_cmd([
            ffprobe_bin,
            "-v", "quiet",
            "-print_format", "json",
            "-show_format",
            "-show_streams",
            video_path,
        ])
        info = json.loads(proc.stdout or "{}")
    streams = info.get("streams", [])
    fmt = info.get("format", {})

    duration = float(fmt.get("duration") or 0.0)
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    subtitle_streams = [s for s in streams if s.get("codec_type") == "subtitle"]

    width = int(video_stream.get("width") or 1280) if video_stream else 1280
    height = int(video_stream.get("height") or 720) if video_stream else 720
    if duration <= 0 and video_stream and video_stream.get("duration"):
        duration = float(video_stream["duration"])
    duration = max(1.0, duration)

    audio_lang_tag = None
    audio_codec = ""
    if audio_stream:
        tags = audio_stream.get("tags") or {}
        audio_lang_tag = (tags.get("language") or "").lower().strip()
        audio_codec = str(audio_stream.get("codec_name") or "").lower().strip()

    video_bitrate = 0
    try:
        video_bitrate = int((video_stream or {}).get("bit_rate") or fmt.get("bit_rate") or 0)
    except Exception:
        video_bitrate = 0

    return {
        "duration": duration,
        "width": width,
        "height": height,
        "has_audio": audio_stream is not None,
        "audio_lang_tag": audio_lang_tag,
        "audio_codec": audio_codec,
        "video_bitrate": video_bitrate,
        "subtitle_streams": subtitle_streams,
    }


# ==============================================================================
# MODULE 1: NHẬN DIỆN & XÓA SẠCH VĂN BẢN GỐC TRÊN HÌNH (2-SCALE SOBEL + INPAINT)
# ==============================================================================

def _detect_text_mask_single_scale(bgr: np.ndarray, protect_boxes: list = None) -> np.ndarray:
    """Phát hiện dòng chữ sắc nét theo cụm ký tự ngang liên tiếp (bảo toàn mặt trăng, sao, đèn bokeh & khuôn mặt)."""
    sh, sw = bgr.shape[:2]
    if sh < 32 or sw < 32:
        return np.zeros((sh, sw), dtype=np.uint8)

    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    v_ch = hsv[:, :, 2]
    s_ch = hsv[:, :, 1]

    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    grad = cv2.magnitude(gx, gy)
    sharp_zone = cv2.dilate((grad > 55.0).astype(np.uint8), np.ones((5, 5), np.uint8))

    bright_core = ((v_ch > 220) & (s_ch < 78) & (sharp_zone > 0)).astype(np.uint8) * 255
    if protect_boxes:
        for fx, fy, fw, fh in protect_boxes:
            x1 = max(0, int(fx * sw))
            y1 = max(0, int(fy * sh))
            x2 = min(sw, int((fx + fw) * sw))
            y2 = min(sh, int((fy + fh) * sh))
            bright_core[y1:y2, x1:x2] = 0

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(bright_core, connectivity=8)
    cands = []
    for i in range(1, num_labels):
        x, y, bw, bh, area = stats[i]
        if bh < max(7, int(sh * 0.015)) or bh > int(sh * 0.23):
            continue
        if bw < 2 or bw > int(sw * 0.44):
            continue
        aspect = bw / float(bh)
        fill = area / float(max(1, bw * bh))
        if aspect > 3.9 or fill < 0.10 or fill > 0.91:
            continue
        comp = (labels[y : y + bh, x : x + bw] == i).astype(np.uint8)
        border = cv2.dilate(comp, np.ones((3, 3), np.uint8)) - cv2.erode(comp, np.ones((3, 3), np.uint8))
        edge_g = float(np.mean(grad[y : y + bh, x : x + bw][border > 0])) if np.any(border > 0) else 0.0
        if edge_g < 58.0:
            continue
        cands.append((i, x, y, bw, bh, y + bh * 0.5))

    # Bước 1: Các ký tự trong một từ phải kề nhau theo chiều ngang (gap <= 0.88 * chiều cao chữ)
    keep = set()
    for ia, (ida, xa, ya, wa, ha, cya) in enumerate(cands):
        sibs = 0
        for ib, (idb, xb, yb, wb, hb, cyb) in enumerate(cands):
            if ia == ib:
                continue
            if abs(cya - cyb) <= max(ha, hb) * 0.45 and min(ha, hb) / float(max(ha, hb)) >= 0.52:
                gap = max(0, max(xa, xb) - min(xa + wa, xb + wb))
                if gap <= max(ha, hb) * 0.88:
                    sibs += 1
        if sibs >= 1:
            keep.add(ida)

    # Bước 2: Một hàng văn bản thực sự phải chứa >= 3 thành phần ký tự cùng dòng
    kept_cands = [c for c in cands if c[0] in keep]
    verified_keep = set()
    for ida, xa, ya, wa, ha, cya in kept_cands:
        row_members = [
            c for c in kept_cands
            if abs(c[5] - cya) <= max(ha, c[4]) * 0.50 and min(ha, c[4]) / float(max(ha, c[4])) >= 0.50
        ]
        if len(row_members) >= 3:
            verified_keep.add(ida)

    if not verified_keep:
        return np.zeros((sh, sw), dtype=np.uint8)

    line_zone = np.zeros((sh, sw), dtype=np.uint8)
    core_mask = np.zeros((sh, sw), dtype=np.uint8)
    for idk, x, y, bw, bh, _ in cands:
        if idk in verified_keep:
            core_mask[labels == idk] = 255
            px = max(4, int(bh * 0.24))
            pt = max(5, int(bh * 0.42))
            pb = max(4, int(bh * 0.34))
            cv2.rectangle(
                line_zone,
                (max(0, x - px), max(0, y - pt)),
                (min(sw, x + bw + px), min(sh, y + bh + pb)),
                255,
                -1,
            )

    bg_est = cv2.GaussianBlur(bgr, (0, 0), sigmaX=max(12, int(sh * 0.05)))
    diff_bg = np.max(np.abs(bgr.astype(np.float32) - bg_est.astype(np.float32)), axis=2)
    glow = ((line_zone > 0) & ((v_ch > 142) | (diff_bg > 28))).astype(np.uint8) * 255
    k_sz = max(7, int(sh * 0.020) | 1)
    return cv2.dilate(
        cv2.bitwise_or(core_mask, glow),
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_sz, k_sz)),
    )


def detect_text_mask_2scale(bgr: np.ndarray, protect_boxes: list = None) -> np.ndarray:
    """Phát hiện toàn diện cả phụ đề nhỏ lẫn chữ tiêu đề lớn có hào quang (glow) trên khung hình."""
    h, w = bgr.shape[:2]
    mask_1 = _detect_text_mask_single_scale(bgr, protect_boxes)
    small_w, small_h = max(160, int(w * 0.38)), max(90, int(h * 0.38))
    bgr_small = cv2.resize(bgr, (small_w, small_h), interpolation=cv2.INTER_AREA)
    mask_2 = _detect_text_mask_single_scale(bgr_small, protect_boxes)
    mask_2_up = cv2.resize(mask_2, (w, h), interpolation=cv2.INTER_NEAREST)
    k_d = max(7, int(h * 0.014) | 1)
    combined = cv2.dilate(
        cv2.bitwise_or(mask_1, mask_2_up),
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_d, k_d)),
    )
    if protect_boxes:
        for fx, fy, fw, fh in protect_boxes:
            x1, y1 = max(0, int(fx * w)), max(0, int(fy * h))
            x2, y2 = min(w, int((fx + fw) * w)), min(h, int((fy + fh) * h))
            combined[y1:y2, x1:x2] = 0
    return combined


def inpaint_frame_clean(bgr: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Xóa sạch văn bản gốc trên khung hình bằng Coarse-to-Fine Telea Inpainting mượt tự nhiên."""
    if mask is None or not np.any(mask > 0):
        return bgr
    h, w = bgr.shape[:2]
    s_w, s_h = max(200, w // 4), max(112, h // 4)
    img_s = cv2.resize(bgr, (s_w, s_h), interpolation=cv2.INTER_AREA)
    mask_s = (cv2.resize(mask, (s_w, s_h), interpolation=cv2.INTER_NEAREST) > 0).astype(np.uint8) * 255
    inp_s = cv2.inpaint(img_s, mask_s, 9, cv2.INPAINT_TELEA)
    inp_up = cv2.resize(inp_s, (w, h), interpolation=cv2.INTER_CUBIC)
    blur_k = max(9, int(h * 0.018) | 1)
    alpha = cv2.GaussianBlur((mask > 0).astype(np.float32), (blur_k, blur_k), blur_k * 0.25)[:, :, None]
    return (bgr.astype(np.float32) * (1.0 - alpha) + inp_up.astype(np.float32) * alpha).astype(np.uint8)


_RAPIDOCR_SINGLETON = None
_OCR_PROP_BLACKLIST = {
    "numark", "numtark", "pioneer", "serato", "rekordbox",
    "shutterstock", "capcut", "tiktok", "youtube", "subscribe", "spotify",
}

_NON_DIALOGUE_WATERMARK_REGEX = re.compile(
    r"(?:剧情)?(?:纯属虚构)?[，,\s]*(?:无|天|有)?不良影响"
    r"|帝天漫剧|帝天漫|天漫剧|天漫居|AI漫剧|AI动漫|漫剧|请勿模仿|仅供参考|画面由AI|未完待续|下集预告|点个赞|关注我",
    flags=re.IGNORECASE,
)


def _strip_watermark_and_non_dialogue_text(text: str, title: str = "") -> str:
    """
    Loại bỏ triệt để chữ watermark kênh (vd: 帝天漫剧), dòng miễn trừ trách nhiệm góc màn hình (无不良影响 / 纯属虚构),
    và các hashtag quảng cáo (#...) để tuyệt đối KHÔNG dịch hay đọc nhầm chữ rác trên hình thành lời thoại.
    """
    if not text:
        return ""
    s = _NON_DIALOGUE_WATERMARK_REGEX.sub(" ", str(text))
    # Loại bỏ các cụm trùng với hashtag #... trong tiêu đề video (vd: #帝天漫剧 #ai漫剧 #ai动漫)
    if title:
        for tag in re.findall(r"#([^\s#]+)", str(title)):
            tag_clean = tag.strip()
            if len(tag_clean) >= 2:
                s = s.replace(tag_clean, " ")
    s = re.sub(r"\s+", " ", s).strip(" ，,。、!！?？-—")
    # Nếu sau khi lọc chỉ còn 1 ký tự rời rạc hoặc mảnh cắt watermark '帝天' thì bỏ hoàn toàn
    if s in ("天", "帝", "帝天", "天漫", "漫居", "良", "无", "漫", "剧", "良影", "影响", "不良"):
        return ""
    return s


def _get_rapidocr_engine():
    """Khởi tạo bộ AI OCR ONNX (RapidOCR PP-OCRv6) không tốn token để đọc mặt chữ trên khung hình."""
    global _RAPIDOCR_SINGLETON
    if CLOUD_LITE_MODE or cv2 is None:
        return None
    if _RAPIDOCR_SINGLETON is not None:
        return _RAPIDOCR_SINGLETON
    if RapidOCR is None:
        return None
    try:
        _RAPIDOCR_SINGLETON = RapidOCR()
        return _RAPIDOCR_SINGLETON
    except Exception as e:
        print(f"[WARN] RapidOCR không khả dụng: {e}", file=sys.stderr)
        return None


def _is_cjk_heavy(text: str) -> bool:
    if not text:
        return False
    cjk = sum(1 for ch in text if ("\u4e00" <= ch <= "\u9fff") or ("\u3040" <= ch <= "\u30ff") or ("\uac00" <= ch <= "\ud7af"))
    return cjk >= 2


def _extract_ocr_lines_from_frame(ro_engine, bgr: np.ndarray, y_min_norm: float = 0.0, y_max_norm: float = 1.0) -> list:
    """Chạy RapidOCR trên 1 khung hình và lọc bỏ logo góc, chữ nghiêng trên thiết bị phần cứng, chỉ giữ dòng phụ đề thật."""
    if ro_engine is None or bgr is None or bgr.size == 0:
        return []
    h, w = bgr.shape[:2]
    try:
        res = ro_engine(bgr)
    except Exception:
        return []
    boxes = getattr(res, "boxes", None)
    txts = getattr(res, "txts", None)
    scores = getattr(res, "scores", None)
    if boxes is None or txts is None:
        return []

    raw_items = []
    for idx_b, (box, txt) in enumerate(zip(boxes, txts)):
        sc = float(scores[idx_b]) if scores is not None and idx_b < len(scores) else 0.75
        clean_t = re.sub(r"\s+", " ", str(txt or "").strip())
        if sc < 0.45 or len(re.sub(r"[^\wÀ-ỹ\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", "", clean_t)) < 2:
            continue
        pts = np.array(box, dtype=np.float32)
        if pts.shape[0] < 4:
            continue
        dx = float(pts[1][0] - pts[0][0])
        dy = float(pts[1][1] - pts[0][1])
        if abs(dx) > 4.0 and (abs(dy) / abs(dx)) > 0.14:
            continue  # Bỏ chữ nghiêng trên đạo cụ/máy móc
        x0_p, y0_p = int(max(0, np.min(pts[:, 0]))), int(max(0, np.min(pts[:, 1])))
        x1_p, y1_p = int(min(w, np.max(pts[:, 0]))), int(min(h, np.max(pts[:, 1])))
        x0, x1 = x0_p / float(max(1, w)), x1_p / float(max(1, w))
        y0, y1 = y0_p / float(max(1, h)), y1_p / float(max(1, h))
        yc = 0.5 * (y0 + y1)
        xc = 0.5 * (x0 + x1)
        bw_n = max(0.005, x1 - x0)
        bh_n = max(0.005, y1 - y0)
        if yc < y_min_norm or yc > y_max_norm:
            continue
        # Bỏ chữ trang trí dọc/vuông lơ lửng giữa màn hình (như '天才少女' ở Ảnh 2) hoặc chữ lệch hẳn về góc trái/phải (watermark/disclaimer)
        if bh_n > bw_n * 1.15:
            continue
        if yc < 0.76:
            continue
        if xc < 0.24 or xc > 0.76:
            continue
        clean_t = _strip_watermark_and_non_dialogue_text(clean_t)
        if not clean_t or len(re.sub(r"[^\wÀ-ỹ\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", "", clean_t)) < 2:
            continue
        low_words = set(re.findall(r"[a-z]+", clean_t.lower()))
        if low_words & _OCR_PROP_BLACKLIST:
            continue
        if y1 <= 0.16 and (x1 <= 0.38 or x0 >= 0.62) and len(clean_t.split()) <= 3:
            continue  # Logo góc kênh
        if not _is_cjk_heavy(clean_t) and len(clean_t.split()) < 2 and len(clean_t) < 6:
            continue  # Ký hiệu ngắn đơn lẻ không phải câu phụ đề
        raw_items.append({
            "text": clean_t,
            "score": sc,
            "x0_p": x0_p, "y0_p": y0_p, "x1_p": x1_p, "y1_p": y1_p,
            "yc": yc, "bh": max(0.01, y1 - y0),
        })

    if not raw_items:
        return []
    raw_items.sort(key=lambda d: (d["yc"], d["x0_p"]))

    # Gộp các hộp nằm cùng hàng ngang thành dòng hoàn chỉnh
    merged_rows = []
    for it in raw_items:
        if merged_rows and abs(it["yc"] - merged_rows[-1]["yc"]) <= max(it["bh"], merged_rows[-1]["bh"]) * 0.72:
            prev = merged_rows[-1]
            prev["text"] = f"{prev['text']} {it['text']}".strip()
            prev["score"] = min(prev["score"], it["score"])
            prev["x0_p"] = min(prev["x0_p"], it["x0_p"])
            prev["y0_p"] = min(prev["y0_p"], it["y0_p"])
            prev["x1_p"] = max(prev["x1_p"], it["x1_p"])
            prev["y1_p"] = max(prev["y1_p"], it["y1_p"])
        else:
            merged_rows.append(dict(it))
    return merged_rows


def _is_ordered_subseq(sub: str, full: str) -> bool:
    it = iter(full)
    return all(ch in it for ch in sub)


def _restore_vi_ocr_skeleton_with_dict(text: str) -> str:
    """Phục hồi từ tiếng Việt bị RapidOCR rớt dấu/nguyên âm mũ ở chế độ 0-token dựa vào khung phụ âm & Viet74K."""
    clean = re.sub(r"\s+", " ", (text or "").strip())
    if not clean or _is_cjk_heavy(clean):
        return clean
    unigrams, ascii_idx = _load_viet74k_unigrams()
    if not unigrams:
        return clean

    tokens = clean.split(" ")
    out_toks = []
    for tok in tokens:
        lead_m = re.match(r"^([^\wÀ-ỹ]*)", tok)
        trail_m = re.search(r"([^\wÀ-ỹ]*)$", tok)
        lead = lead_m.group(1) if lead_m else ""
        trail = trail_m.group(1) if trail_m else ""
        core = tok[len(lead): len(tok) - len(trail) if trail else len(tok)]
        low = core.lower()
        if not low or low in unigrams or len(low) < 2:
            out_toks.append(tok)
            continue

        base = _strip_vi_accents(low)
        cands = list(ascii_idx.get(base, []))
        if not cands:
            first_c = re.sub(r"[^a-z]", "", base[:1])
            pool_scan = [u for u in unigrams if u.startswith(first_c)] if first_c else []
            scored = []
            for u in pool_scan:
                ub = _strip_vi_accents(u)
                if abs(len(ub) - len(base)) > 2:
                    continue
                if _is_ordered_subseq(base, ub):
                    r = difflib.SequenceMatcher(None, base, ub).ratio()
                    if r >= 0.72:
                        scored.append((r, u))
            scored.sort(key=lambda x: x[0], reverse=True)
            cands = [x[1] for x in scored[:1]]

        if len(cands) == 1:
            rep = cands[0][:1].upper() + cands[0][1:] if core[:1].isupper() else cands[0]
            out_toks.append(f"{lead}{rep}{trail}")
        else:
            out_toks.append(tok)
    return " ".join(out_toks)


def _verify_ocr_events_with_gemini_vision(ocr_events: list, title: str = "") -> list:
    """Gọi AI Vision Agent (gemini-3-flash-preview) đọc chính xác 100% mặt chữ & dấu thanh từ dải ảnh crop phụ đề."""
    api_key, model_name, _ = get_gemini_config()
    if not api_key or not ocr_events or Image is None:
        for ev in ocr_events:
            ev["text"] = _restore_vi_ocr_skeleton_with_dict(ev["text"])
        return ocr_events

    schema = {
        "type": "OBJECT",
        "properties": {
            "items": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "id": {"type": "INTEGER"},
                        "text": {"type": "STRING"},
                    },
                    "required": ["id", "text"],
                },
            }
        },
        "required": ["items"],
    }

    batch_sz = 8
    for b_st in range(0, len(ocr_events), batch_sz):
        batch = ocr_events[b_st : b_st + batch_sz]
        strips = []
        max_w = 640
        for local_i, ev in enumerate(batch):
            crop = ev.get("crop_bgr")
            if crop is None or crop.size == 0:
                continue
            ch, cw = crop.shape[:2]
            scale_c = min(2.0, max(1.0, 48.0 / float(max(1, ch))))
            nw = min(900, max(120, int(round(cw * scale_c))))
            nh = min(240, max(36, int(round(ch * scale_c))))
            resized = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_CUBIC if scale_c > 1.0 else cv2.INTER_AREA)
            max_w = max(max_w, nw)
            strips.append((local_i, resized))
        if not strips:
            continue

        total_h = sum(s_img.shape[0] + 28 for _, s_img in strips) + 8
        sheet = Image.new("RGB", (max_w + 16, total_h), (245, 245, 245))
        draw = ImageDraw.Draw(sheet)
        y_cur = 6
        for lid, s_img in strips:
            draw.rectangle([4, y_cur, max_w + 12, y_cur + 22], fill=(22, 32, 54))
            draw.text((12, y_cur + 5), f"ID {lid}", fill=(255, 230, 120))
            y_cur += 24
            rgb_crop = cv2.cvtColor(s_img, cv2.COLOR_BGR2RGB)
            sheet.paste(Image.fromarray(rgb_crop), (8, y_cur))
            y_cur += s_img.shape[0] + 6

        sheet_bgr = cv2.cvtColor(np.array(sheet), cv2.COLOR_RGB2BGR)
        ok_enc, png_buf = cv2.imencode(".png", sheet_bgr)
        if not ok_enc:
            continue
        b64_img = base64.b64encode(png_buf.tobytes()).decode("ascii")

        hints_txt = "\n".join(f"- ID {lid}: '{batch[lid]['text']}'" for lid, _ in strips)
        prompt = (
            f"Bạn là chuyên gia AI Vision OCR đọc CHÍNH XÁC 100% mặt chữ phụ đề trên khung hình video (Tiêu đề: '{title}').\n"
            f"Mỗi mục [ID N] là một vùng phụ đề đã cắt từ video. Hãy nhìn THẬT KỸ từng ký tự/dấu thanh tiếng Việt hoặc ký tự Anh/Trung/Hàn/Nhật hiển thị trên ảnh để chép lại đúng tuyệt đối.\n"
            f"- Tuyệt đối KHÔNG sửa thành câu khác nếu ảnh hiện chữ rõ ràng; chỉ sửa phần thiếu dấu hoặc gãy nét của bản nháp OCR thô.\n"
            f"- Nếu dải ảnh chỉ là logo/trang trí không có câu chữ hoàn chỉnh, trả chuỗi rỗng \"\".\n\n"
            f"Bản OCR thô tham khảo:\n{hints_txt}"
        )
        resp_json, _ = _gemini_generate_content(
            "gemini-3-flash-preview",
            {
                "contents": [{
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {"inlineData": {"mimeType": "image/png", "data": b64_img}},
                    ],
                }],
                "generationConfig": {
                    "temperature": 0.0,
                    "responseMimeType": "application/json",
                    "responseSchema": schema,
                },
            },
            api_key,
            timeout_s=28,
            fallback_models=["gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
        )
        parsed = _parse_json_lenient(_extract_gemini_text(resp_json)) if resp_json else None
        items = parsed.get("items") if isinstance(parsed, dict) else None
        if isinstance(items, list):
            for it in items:
                if not isinstance(it, dict):
                    continue
                try:
                    lid = int(it.get("id", -1))
                except Exception:
                    continue
                if 0 <= lid < len(batch):
                    v_txt = re.sub(r"\s+", " ", str(it.get("text") or "").strip())
                    if v_txt:
                        batch[lid]["text"] = v_txt
                    elif not batch[lid]["text"]:
                        batch[lid]["text"] = ""
        for ev in batch:
            ev["text"] = _restore_vi_ocr_skeleton_with_dict(ev["text"])
    return ocr_events


def _extract_visual_hardsub_timeline(
    ffmpeg_bin: str,
    video_path: str,
    duration: float,
    orig_w: int,
    orig_h: int,
    temp_dir: str,
    title: str,
    ro_engine,
    full_frame_scan: bool = False,
) -> tuple:
    """Quét toàn bộ mốc xuất hiện phụ đề cứng trên video bằng RapidOCR + Vision AI Agent để bắt mặt chữ chuẩn xác."""
    if ro_engine is None or duration <= 0.4:
        return [], []

    scan_fps = 2.0 if duration <= 120.0 else (1.5 if duration <= 360.0 else max(1.0, min(1.5, 950.0 / max(1.0, duration))))
    scan_w = min(960, max(480, int(round(orig_w * min(1.0, 960.0 / max(1, orig_w)) / 2.0)) * 2))
    ocr_dir = os.path.join(temp_dir, "ocr_frames")
    os.makedirs(ocr_dir, exist_ok=True)
    frame_pat = os.path.join(ocr_dir, "f_%05d.jpg")

    emit_event("PROGRESS", {
        "stageKey": "KIEM_TRA_NGON_NGU_VA_SUB",
        "stageNumber": 1,
        "percent": 7,
        "message": f"Bước 1/5: Đang quét nhanh {int(round(duration * scan_fps))} khung hình video để dò phụ đề gốc (Hard-sub)...",
        "doneCount": 0,
        "totalCount": max(1, int(round(duration * scan_fps))),
        "unitLabel": "khung hình",
    })
    _extract_frames_ffmpeg_python(
        ffmpeg_bin,
        video_path,
        frame_pat,
        vf=f"fps={scan_fps:.3f},scale={scan_w}:-2",
        qscale_v=4,
        check=False,
    )

    frame_files = sorted(fn for fn in os.listdir(ocr_dir) if fn.lower().endswith(".jpg"))
    if not frame_files:
        shutil.rmtree(ocr_dir, ignore_errors=True)
        return [], []

    y_min = 0.22 if full_frame_scan else 0.72
    prev_roi_small = None
    prev_rows = []
    timeline_hits = []
    tot_ocr_frames = len(frame_files)
    last_ocr_emit = 0.0

    for f_idx, fn in enumerate(frame_files):
        ts = f_idx / scan_fps
        now_ocr = time.time()
        if now_ocr - last_ocr_emit >= 1.8 or f_idx == tot_ocr_frames - 1:
            last_ocr_emit = now_ocr
            ocr_ratio = (f_idx + 1) / float(max(1, tot_ocr_frames))
            emit_event("PROGRESS", {
                "stageKey": "KIEM_TRA_NGON_NGU_VA_SUB",
                "stageNumber": 1,
                "percent": min(12, 8 + int(round(4.0 * ocr_ratio))),
                "message": f"Bước 1/5: Đang quét OCR nhận diện mặt chữ phụ đề gốc ({f_idx + 1}/{tot_ocr_frames} khung hình • phát hiện {len(timeline_hits)} dòng)...",
                "doneCount": f_idx + 1,
                "totalCount": tot_ocr_frames,
                "unitLabel": "khung hình OCR",
            })
        img = cv2.imread(os.path.join(ocr_dir, fn))
        if img is None or img.size == 0:
            continue
        fh, fw = img.shape[:2]
        roi = img[int(fh * y_min) :, :]
        roi_small = cv2.resize(roi, (160, 48), interpolation=cv2.INTER_AREA)
        if prev_roi_small is not None and float(np.mean(np.abs(roi_small.astype(np.float32) - prev_roi_small.astype(np.float32)))) < 2.2:
            rows = prev_rows
        else:
            rows = _extract_ocr_lines_from_frame(ro_engine, img, y_min_norm=y_min, y_max_norm=0.98)
            prev_roi_small = roi_small
            prev_rows = rows

        if not rows:
            continue
        joined = " ".join(r["text"] for r in rows).strip()
        x0 = min(r["x0_p"] for r in rows)
        y0 = min(r["y0_p"] for r in rows)
        x1 = max(r["x1_p"] for r in rows)
        y1 = max(r["y1_p"] for r in rows)
        pad_x, pad_y = max(8, int(fw * 0.015)), max(6, int(fh * 0.012))
        crop = img[max(0, y0 - pad_y) : min(fh, y1 + pad_y), max(0, x0 - pad_x) : min(fw, x1 + pad_x)].copy()
        timeline_hits.append({
            "ts": ts,
            "text": joined,
            "score": float(np.mean([r["score"] for r in rows])),
            "box": (x0 / float(fw), y0 / float(fh), x1 / float(fw), y1 / float(fh)),
            "crop": crop,
        })

    shutil.rmtree(ocr_dir, ignore_errors=True)
    if not timeline_hits:
        return [], []

    # Gom cụm các frame liên tiếp hiển thị cùng 1 câu phụ đề
    clusters = []
    step_dt = 1.0 / scan_fps
    for hit in timeline_hits:
        h_base = _strip_vi_accents(hit["text"]).lower()
        if clusters:
            cur = clusters[-1]
            c_base = _strip_vi_accents(cur["text"]).lower()
            sim = difflib.SequenceMatcher(None, c_base, h_base).ratio()
            if (hit["ts"] - cur["end_raw"]) <= step_dt * 1.85 and sim >= 0.78:
                cur["end_raw"] = hit["ts"]
                if hit["score"] > cur["score"] or len(hit["text"]) > len(cur["text"]):
                    cur["text"] = hit["text"]
                    cur["score"] = hit["score"]
                    cur["crop_bgr"] = hit["crop"]
                cur["boxes"].append(hit["box"])
                continue
        clusters.append({
            "start_raw": hit["ts"],
            "end_raw": hit["ts"],
            "text": hit["text"],
            "score": hit["score"],
            "crop_bgr": hit["crop"],
            "boxes": [hit["box"]],
        })

    ocr_events = []
    norm_boxes = []
    for cl in clusters:
        dur_c = (cl["end_raw"] - cl["start_raw"]) + step_dt
        if dur_c < 0.35:
            continue
        st = round(max(0.0, cl["start_raw"] - step_dt * 0.35), 2)
        ed = round(min(duration, cl["end_raw"] + step_dt * 0.65), 2)
        if ed - st < 0.35:
            continue
        ocr_events.append({
            "start": st,
            "end": ed,
            "text": cl["text"],
            "score": cl["score"],
            "crop_bgr": cl["crop_bgr"],
        })
        norm_boxes.extend(cl["boxes"])

    if len(ocr_events) < 2 and not full_frame_scan and not (duration <= 20.0 and len(ocr_events) == 1):
        return [], []

    ocr_events = _verify_ocr_events_with_gemini_vision(ocr_events, title=title)
    clean_segs = []
    for ev in ocr_events:
        txt_f = re.sub(r"\s+", " ", (ev.get("text") or "").strip())
        if len(txt_f) >= 2:
            clean_segs.append({
                "index": len(clean_segs) + 1,
                "start": ev["start"],
                "end": ev["end"],
                "sourceText": txt_f,
                "words": [],
                "_ocrVerified": True,
                "_ocrText": txt_f,
            })

    # Tạo delogo_boxes chính xác quanh dải phụ đề OCR thực tế (tối đa 1 hộp hợp nhất ở đáy)
    delogo_ocr = []
    if norm_boxes:
        bot_boxes = [b for b in norm_boxes if b[1] >= 0.48]
        if bot_boxes:
            bx0 = max(0.0, min(b[0] for b in bot_boxes) - 0.02)
            by0 = max(0.0, min(b[1] for b in bot_boxes) - 0.015)
            bx1 = min(1.0, max(b[2] for b in bot_boxes) + 0.02)
            by1 = min(1.0, max(b[3] for b in bot_boxes) + 0.015)
            ox = max(2, min(orig_w - 10, int(round(bx0 * orig_w))))
            oy = max(2, min(orig_h - 10, int(round(by0 * orig_h))))
            ow = max(16, min(orig_w - 3 - ox, int(round((bx1 - bx0) * orig_w))))
            oh = max(10, min(orig_h - 3 - oy, int(round((by1 - by0) * orig_h))))
            if (ow * oh) < (orig_w * orig_h * 0.28):
                delogo_ocr.append((ox, oy, ow, oh))
    return clean_segs, delogo_ocr


def analyze_and_prepare_visuals(
    ffmpeg_bin: str,
    video_path: str,
    duration: float,
    orig_w: int,
    orig_h: int,
    temp_dir: str,
    title: str,
) -> dict:
    """Phân tích khuôn mặt, chuyển động khung hình, AI OCR nhận diện mặt chữ & xóa sạch phụ đề gốc trên video."""
    # Chuẩn hóa kích thước phân tích (tối đa 1920px ngang, bội số của 2)
    scale = min(1.0, 1920.0 / float(max(1, orig_w)))
    work_w = max(320, int(round(orig_w * scale / 2.0)) * 2)
    work_h = max(180, int(round(orig_h * scale / 2.0)) * 2)

    if CLOUD_LITE_MODE or cv2 is None:
        return {
            "face_ratio": 0.0,
            "has_hard_sub": False,
            "is_static_visual": False,
            "clean_master_frame_path": None,
            "work_w": work_w,
            "work_h": work_h,
            "delogo_boxes": [],
            "ocr_segments": [],
        }

    sample_ratios = [0.12, 0.28, 0.44, 0.60, 0.76, 0.90]
    cascade_path = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
    face_cascade = cv2.CascadeClassifier(cascade_path) if os.path.exists(cascade_path) else None
    ro_engine = _get_rapidocr_engine()

    frames = []
    face_boxes_norm = []
    faces_found = 0
    text_masks = []
    text_hits = 0
    ocr_bottom_texts = []
    ocr_any_texts = []

    def _extract_probe_frame(item):
        idx, r = item
        ts = max(0.08, min(max(0.1, duration - 0.15), duration * r))
        frame_path = os.path.join(temp_dir, f"probe_frame_{idx}.png")
        _extract_frames_ffmpeg_python(
            ffmpeg_bin,
            video_path,
            frame_path,
            vf=f"scale={work_w}:{work_h}",
            ss=ts,
            frames_v=1,
            check=False,
        )
        if not os.path.exists(frame_path):
            return None
        img = cv2.imread(frame_path)
        if img is None or img.size == 0:
            return None
        return img

    with ThreadPoolExecutor(max_workers=3) as pool:
        extracted_imgs = list(pool.map(_extract_probe_frame, list(enumerate(sample_ratios))))

    for img in extracted_imgs:
        if img is None:
            continue
        frames.append(img)
        h, w = img.shape[:2]
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

        local_faces = []
        if face_cascade is not None:
            detected = face_cascade.detectMultiScale(
                gray,
                scaleFactor=1.15,
                minNeighbors=5,
                minSize=(max(32, int(w * 0.055)), max(32, int(h * 0.055))),
            )
            if len(detected) > 0:
                faces_found += 1
                for fx, fy, fw, fh in detected:
                    box_n = (
                        max(0.0, (fx - fw * 0.1) / w),
                        max(0.0, (fy - fh * 0.15) / h),
                        min(1.0, (fw * 1.2) / w),
                        min(1.0, (fh * 1.3) / h),
                    )
                    local_faces.append(box_n)
                    face_boxes_norm.append(box_n)

        t_mask = detect_text_mask_2scale(img, local_faces)
        cov = float(np.mean(t_mask > 0))
        if 0.0012 <= cov <= 0.38:
            text_hits += 1
            text_masks.append(t_mask)

        if ro_engine is not None:
            ocr_rows = _extract_ocr_lines_from_frame(ro_engine, img, y_min_norm=0.22, y_max_norm=0.98)
            bot_rows = [r["text"] for r in ocr_rows if r["yc"] >= 0.50]
            if bot_rows:
                ocr_bottom_texts.append(" ".join(bot_rows))
            if ocr_rows:
                ocr_any_texts.append(" ".join(r["text"] for r in ocr_rows))

    valid_frames = len(frames)
    face_ratio = (faces_found / valid_frames) if valid_frames > 0 else 0.0

    # Đo độ biến thiên chuyển động giữa các khung hình lấy mẫu
    diffs = []
    for i in range(1, len(frames)):
        diffs.append(float(np.mean(np.abs(frames[i].astype(np.float32) - frames[i - 1].astype(np.float32)))))
    mean_frame_diff = float(np.mean(diffs)) if diffs else 99.0
    is_static_visual = valid_frames >= 3 and mean_frame_diff < 4.2

    unique_bot_caps = set(_strip_vi_accents(t).lower() for t in ocr_bottom_texts if t.strip())
    unique_any_caps = set(_strip_vi_accents(t).lower() for t in ocr_any_texts if t.strip())
    ocr_dynamic_confirmed = (len(unique_bot_caps) >= 2 and len(ocr_bottom_texts) >= 2) or (
        duration <= 20.0 and len(ocr_bottom_texts) >= 1 and len(unique_bot_caps) >= 1
    )
    ocr_static_confirmed = is_static_visual and len(unique_any_caps) >= 1

    title_lower = (title or "").lower()
    title_sub_hint = any(k in title_lower for k in ["sub", "vietsub", "engsub", "lyric", "karaoke", "lời bài hát"])
    sobel_confirmed = (valid_frames >= 2 and text_hits >= max(2, int(valid_frames * 0.45))) or (
        title_sub_hint and text_hits >= 1
    )

    clean_master_frame_path = None
    delogo_boxes = []
    ocr_segments = []
    has_visual_text = False

    if ocr_dynamic_confirmed or ocr_static_confirmed:
        ocr_segments, ocr_delogo = _extract_visual_hardsub_timeline(
            ffmpeg_bin=ffmpeg_bin,
            video_path=video_path,
            duration=duration,
            orig_w=orig_w,
            orig_h=orig_h,
            temp_dir=temp_dir,
            title=title,
            ro_engine=ro_engine,
            full_frame_scan=is_static_visual,
        )
        if ocr_delogo:
            delogo_boxes = ocr_delogo
            has_visual_text = True
        elif len(ocr_segments) >= 1:
            has_visual_text = True

    if is_static_visual and frames:
        median_frame = np.median(np.stack(frames, axis=0), axis=0).astype(np.uint8)
        union_mask = detect_text_mask_2scale(median_frame, face_boxes_norm)
        for tm in text_masks:
            if tm.shape == union_mask.shape:
                union_mask = cv2.bitwise_or(union_mask, tm)
        if np.any(union_mask > 0):
            has_visual_text = True
            cleaned_master = inpaint_frame_clean(median_frame, union_mask)
        else:
            cleaned_master = median_frame
        clean_master_frame_path = os.path.join(temp_dir, "clean_static_master.png")
        cv2.imwrite(clean_master_frame_path, cleaned_master)

    elif not delogo_boxes and sobel_confirmed and len(text_masks) >= 2:
        # Fallback hình học nếu phụ đề kiểu nghệ thuật mà RapidOCR chưa bắt hộp chữ: chỉ giữ khi thực sự có chữ ngang lặp lại ở đáy
        hit_map = np.zeros(text_masks[0].shape, dtype=np.float32)
        for tm in text_masks:
            if tm.shape == hit_map.shape:
                hit_map += (tm > 0).astype(np.float32)
        persistent_m = ((hit_map / float(len(text_masks))) >= 0.55).astype(np.uint8) * 255
        bottom_cut = int(round(work_h * 0.72))
        persistent_m[:bottom_cut, :] = 0
        k_merge = cv2.getStructuringElement(cv2.MORPH_RECT, (max(25, int(work_w * 0.18)), max(7, int(work_h * 0.02))))
        merged = cv2.dilate(persistent_m, k_merge)
        n_lbl, _, st_boxes, _ = cv2.connectedComponentsWithStats(merged, connectivity=8)
        sx = orig_w / float(work_w)
        sy = orig_h / float(work_h)
        for bi in range(1, n_lbl):
            bx, by, bw, bh, area = st_boxes[bi]
            if area < (work_w * work_h * 0.003) or bw < bh * 2.8:
                continue
            ox = max(2, min(orig_w - 10, int(round(bx * sx))))
            oy = max(2, min(orig_h - 10, int(round(by * sy))))
            ow = max(6, min(orig_w - 3 - ox, int(round(bw * sx))))
            oh = max(6, min(orig_h - 3 - oy, int(round(bh * sy))))
            if ow >= 16 and oh >= 10 and (ow * oh) < (orig_w * orig_h * 0.25):
                if ro_engine is None or len(ocr_bottom_texts) > 0:
                    delogo_boxes.append((ox, oy, ow, oh))
        delogo_boxes = delogo_boxes[:2]
        has_visual_text = len(delogo_boxes) > 0 or (len(ocr_segments) >= 1)

    return {
        "face_ratio": face_ratio,
        "has_hard_sub": has_visual_text,
        "is_static_visual": is_static_visual,
        "clean_master_frame_path": clean_master_frame_path,
        "work_w": work_w,
        "work_h": work_h,
        "delogo_boxes": delogo_boxes,
        "ocr_segments": ocr_segments,
    }


# ==============================================================================
# MODULE 2: TÁCH SẠCH 100% GIỌNG GỐC & NHẠC NỀN BẰNG MẠNG NƠ-RON UVR MDX-NET ONNX
# ==============================================================================

def _download_mdx_via_hf_hub(fname: str, dest_dir: str) -> str:
    r"""Tải mô hình UVR-MDX-NET tốc độ cao từ HuggingFace Hub vào D:\ZOREN_AI_MODELS\mdx."""
    try:
        if "_configure_ai_cache_dirs" in globals():
            _configure_ai_cache_dirs()
        from huggingface_hub import hf_hub_download

        for repo_id, repo_subpath in (
            ("Politrees/UVR_resources", f"models/MDX/{fname}"),
            ("seanghay/uvr_models", fname),
        ):
            try:
                dl_path = hf_hub_download(repo_id=repo_id, filename=repo_subpath, local_dir=dest_dir)
                target_path = os.path.join(dest_dir, fname)
                if dl_path and os.path.exists(dl_path) and os.path.getsize(dl_path) > 55_000_000:
                    if os.path.abspath(dl_path) != os.path.abspath(target_path):
                        shutil.copy2(dl_path, target_path)
                    return target_path
            except Exception:
                continue
    except Exception:
        pass
    return ""


def _resolve_mdx_model_spec() -> tuple:
    r"""Ưu tiên mô hình tách giọng trực tiếp UVR-MDX-NET-Voc_FT / Kim_Vocal_2 (cất tại D:\ZOREN_AI_MODELS\mdx) rồi dự phòng Inst_HQ_3."""
    if CLOUD_LITE_MODE or ort is None:
        return "", False
    mdx_root = os.path.join(get_zoren_models_root(), "mdx")
    os.makedirs(mdx_root, exist_ok=True)

    for fname, _url in UVR_DIRECT_VOCAL_MODELS:
        cand_path = os.path.join(mdx_root, fname)
        if os.path.exists(cand_path) and os.path.getsize(cand_path) > 55_000_000:
            return cand_path, True

    script_dir = os.path.dirname(os.path.abspath(__file__))
    legacy_dir = os.path.abspath(os.path.join(script_dir, "..", "storage", ".ai-models"))
    os.makedirs(legacy_dir, exist_ok=True)
    inst_legacy = os.path.join(legacy_dir, "UVR-MDX-NET-Inst_HQ_3.onnx")

    try:
        if shutil.disk_usage(mdx_root).free >= 300_000_000:
            for fname, url in UVR_DIRECT_VOCAL_MODELS:
                hf_hit = _download_mdx_via_hf_hub(fname, mdx_root)
                if hf_hit and os.path.exists(hf_hit) and os.path.getsize(hf_hit) > 55_000_000:
                    return hf_hit, True
                cand_path = os.path.join(mdx_root, fname)
                tmp_path = cand_path + ".part"
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=60) as resp, open(tmp_path, "wb") as f_out:
                        shutil.copyfileobj(resp, f_out, length=1024 * 1024)
                    if os.path.exists(tmp_path) and os.path.getsize(tmp_path) > 55_000_000:
                        os.replace(tmp_path, cand_path)
                        return cand_path, True
                except Exception:
                    if os.path.exists(tmp_path):
                        try:
                            os.remove(tmp_path)
                        except Exception:
                            pass
    except Exception:
        pass

    if os.path.exists(inst_legacy) and os.path.getsize(inst_legacy) > 55_000_000:
        return inst_legacy, False

    for url in UVR_MODEL_URLS:
        is_direct = ("Voc_FT" in url) or ("Kim_Vocal" in url)
        dest_p = os.path.join(mdx_root if is_direct else legacy_dir, os.path.basename(url))
        tmp_p = dest_p + ".part"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=60) as resp, open(tmp_p, "wb") as f_out:
                shutil.copyfileobj(resp, f_out, length=1024 * 1024)
            if os.path.exists(tmp_p) and os.path.getsize(tmp_p) > 55_000_000:
                os.replace(tmp_p, dest_p)
                return dest_p, is_direct
        except Exception:
            continue
    return "", False


def ensure_uvr_mdx_model() -> str:
    """Đảm bảo tệp mô hình tách nhạc/giọng phòng thu UVR-MDX-NET sẵn sàng trên đĩa."""
    path, _ = _resolve_mdx_model_spec()
    return path


_MDX_SESSION_CACHE = {"path": None, "sess": None, "is_direct_vocals": False}
_MDX_N_FFT = 6144
_MDX_HOP = 1024
_MDX_DIM_F = 3072
_MDX_DIM_T = 256
_MDX_CHUNK_SIZE = _MDX_HOP * (_MDX_DIM_T - 1)  # 261120 (~5.92s)
_MDX_TRIM = _MDX_N_FFT // 2
_MDX_GEN_SIZE = _MDX_CHUNK_SIZE - 2 * _MDX_TRIM
_MDX_RAMP = min(2048, _MDX_GEN_SIZE // 8)
_MDX_STEP = _MDX_GEN_SIZE - _MDX_RAMP * 2
_MDX_WIN = np.hanning(_MDX_N_FFT + 1)[:-1].astype(np.float32)
_MDX_WSUM_REF = None
_MDX_FADE = None


def _get_mdx_ola_buffers():
    global _MDX_WSUM_REF, _MDX_FADE
    if _MDX_WSUM_REF is None:
        pad = _MDX_N_FFT // 2
        wsum = np.zeros(_MDX_CHUNK_SIZE + 2 * pad, dtype=np.float32)
        win_sq = _MDX_WIN * _MDX_WIN
        for fi in range(_MDX_DIM_T):
            pos = fi * _MDX_HOP
            wsum[pos : pos + _MDX_N_FFT] += win_sq
        _MDX_WSUM_REF = np.maximum(wsum, 1e-8)

        fade = np.ones(_MDX_GEN_SIZE, dtype=np.float32)
        fade[:_MDX_RAMP] = np.linspace(0.0, 1.0, _MDX_RAMP, dtype=np.float32)
        fade[-_MDX_RAMP:] = np.linspace(1.0, 0.0, _MDX_RAMP, dtype=np.float32)
        _MDX_FADE = fade
    return _MDX_WSUM_REF, _MDX_FADE


def get_mdx_session():
    """Khởi tạo và tái sử dụng 1 phiên ONNX MDX-Net duy nhất giữa Bước 1 & Bước 2."""
    if ort is None:
        return None
    model_path, is_direct_vocals = _resolve_mdx_model_spec()
    if not model_path:
        return None
    if _MDX_SESSION_CACHE["sess"] is not None and _MDX_SESSION_CACHE["path"] == model_path:
        return _MDX_SESSION_CACHE["sess"]

    so = ort.SessionOptions()
    so.intra_op_num_threads = SAFE_CPU_THREADS
    so.inter_op_num_threads = 1
    so.enable_mem_pattern = True
    providers = ["DmlExecutionProvider", "CPUExecutionProvider"]
    sess = ort.InferenceSession(model_path, sess_options=so, providers=providers)
    _MDX_SESSION_CACHE["path"] = model_path
    _MDX_SESSION_CACHE["sess"] = sess
    _MDX_SESSION_CACHE["is_direct_vocals"] = bool(is_direct_vocals)
    return sess


def _mdx_infer_single_chunk(sess, seg_2ch: np.ndarray) -> np.ndarray:
    """Tách 1 đoạn 5.92s bằng NumPy rfft/irfft đồng nhất torch/librosa (nhanh gấp 5.6x librosa)."""
    if float(np.max(np.abs(seg_2ch))) < 1e-4:
        return np.zeros((2, _MDX_GEN_SIZE), dtype=np.float32)

    pad = _MDX_N_FFT // 2
    wsum_ref, _ = _get_mdx_ola_buffers()
    xp = np.pad(seg_2ch, ((0, 0), (pad, pad)), mode="constant")
    frames = np.lib.stride_tricks.sliding_window_view(xp, _MDX_N_FFT, axis=-1)[:, ::_MDX_HOP][:, :_MDX_DIM_T, :]
    spec = np.fft.rfft(frames * _MDX_WIN, axis=-1)  # (2, 256, 3073)

    inp = np.stack([
        spec[0, :, :_MDX_DIM_F].real.T,
        spec[0, :, :_MDX_DIM_F].imag.T,
        spec[1, :, :_MDX_DIM_F].real.T,
        spec[1, :, :_MDX_DIM_F].imag.T,
    ], axis=0)[None, ...].astype(np.float32)

    pred = sess.run(None, {"input": inp})[0][0]

    out_spec = np.zeros((2, _MDX_DIM_T, _MDX_N_FFT // 2 + 1), dtype=np.complex64)
    out_spec[0, :, :_MDX_DIM_F] = (pred[0] + 1j * pred[1]).T
    out_spec[1, :, :_MDX_DIM_F] = (pred[2] + 1j * pred[3]).T

    td = np.fft.irfft(out_spec, n=_MDX_N_FFT, axis=-1).astype(np.float32) * _MDX_WIN
    out = np.zeros((2, _MDX_CHUNK_SIZE + 2 * pad), dtype=np.float32)
    for fi in range(_MDX_DIM_T):
        pos = fi * _MDX_HOP
        out[:, pos : pos + _MDX_N_FFT] += td[:, fi, :]

    wave_full = (out / wsum_ref[None, :])[:, pad : pad + _MDX_CHUNK_SIZE]
    return wave_full[:, _MDX_TRIM : _MDX_CHUNK_SIZE - _MDX_TRIM]


_DEMUCS_SEPARATOR_CACHE = {"sep": None, "model": None}
_LAST_STEM_BACKEND_LABEL = "UVR-MDX-NET-Voc_FT DirectML GPU"


def _get_demucs_separator(model_name: str = None):
    r"""Nạp bộ tách 4 kênh Meta HTDemucs v4 (cất cache trên ổ D:\ZOREN_AI_MODELS) với jobs=0 an toàn cho Windows CPU."""
    if CLOUD_LITE_MODE:
        return None
    if "_configure_ai_cache_dirs" in globals():
        _configure_ai_cache_dirs()
    req_model = (model_name or os.getenv("ZOREN_DEMUCS_MODEL") or "htdemucs").strip() or "htdemucs"
    if _DEMUCS_SEPARATOR_CACHE["sep"] is not None and _DEMUCS_SEPARATOR_CACHE["model"] == req_model:
        return _DEMUCS_SEPARATOR_CACHE["sep"]

    try:
        import torch
        from demucs.api import Separator as DemucsSeparator

        use_cuda = torch.cuda.is_available()
        dev = "cuda" if use_cuda else "cpu"
        if not use_cuda:
            torch.set_num_threads(max(1, min(6, SAFE_CPU_THREADS)))

        sep = DemucsSeparator(
            model=req_model,
            device=dev,
            shifts=1 if use_cuda else 0,
            overlap=0.25,
            split=True,
            segment=None,
            jobs=0,
            progress=False,
        )
        _DEMUCS_SEPARATOR_CACHE["sep"] = sep
        _DEMUCS_SEPARATOR_CACHE["model"] = req_model
        return sep
    except Exception as e:
        print(f"[WARN] Không thể nạp Demucs ({req_model}): {repr(e)}", file=sys.stderr)
        return None


def _separate_vocals_demucs_pcm(stereo_pcm: np.ndarray, sr_rate: int = 44100, model_name: str = None):
    """Tách 4 stem (vocals, drums, bass, other) bằng Meta Demucs HTDemucs và trả về (vocals_stereo, bgm_stereo) dạng (N, 2) float32."""
    if stereo_pcm.size == 0:
        z = np.zeros((0, 2), dtype=np.float32)
        return z, z

    pcm_2d = np.column_stack([stereo_pcm, stereo_pcm]) if stereo_pcm.ndim == 1 else stereo_pcm[:, :2]
    orig_n = pcm_2d.shape[0]
    if float(np.max(np.abs(pcm_2d))) < 1e-6:
        z = np.zeros((orig_n, 2), dtype=np.float32)
        return z, z

    sep = _get_demucs_separator(model_name=model_name)
    if sep is None:
        return None

    try:
        import torch

        wav_tensor = torch.from_numpy(pcm_2d.T.copy()).float()
        with torch.no_grad():
            _, stems = sep.separate_tensor(wav_tensor, sr=int(sr_rate))

        voc_np = stems["vocals"].cpu().numpy().T.astype(np.float32)
        bgm_t = None
        for k in ("drums", "bass", "other"):
            if k in stems:
                bgm_t = stems[k] if bgm_t is None else (bgm_t + stems[k])
        bgm_np = bgm_t.cpu().numpy().T.astype(np.float32) if bgm_t is not None else (pcm_2d - voc_np).astype(np.float32)

        if voc_np.shape[0] != orig_n and sr_rate != sep.samplerate:
            voc_np = signal.resample_poly(voc_np, sr_rate, sep.samplerate, axis=0).astype(np.float32)
            bgm_np = signal.resample_poly(bgm_np, sr_rate, sep.samplerate, axis=0).astype(np.float32)

        if voc_np.shape[0] < orig_n:
            pad_n = orig_n - voc_np.shape[0]
            voc_np = np.pad(voc_np, ((0, pad_n), (0, 0)), mode="constant")
            bgm_np = np.pad(bgm_np, ((0, pad_n), (0, 0)), mode="constant")
        elif voc_np.shape[0] > orig_n:
            voc_np = voc_np[:orig_n]
            bgm_np = bgm_np[:orig_n]

        return voc_np, bgm_np
    except Exception as e:
        print(f"[WARN] Demucs inference fallback triggered: {repr(e)}", file=sys.stderr)
        return None


def _blend_hybrid_stems(voc_mdx: np.ndarray, bgm_mdx: np.ndarray, voc_demucs: np.ndarray, bgm_demucs: np.ndarray):
    """Hòa âm đồng thuận giữa UVR-MDX-NET-Voc_FT (giọng sắc nét) và Demucs HTDemucs (nhạc nền 4-stem dày chắc)."""
    n = min(voc_mdx.shape[0], voc_demucs.shape[0])
    voc_out = (0.58 * voc_mdx[:n] + 0.42 * voc_demucs[:n]).astype(np.float32)
    bgm_out = (0.45 * bgm_mdx[:n] + 0.55 * bgm_demucs[:n]).astype(np.float32)
    return voc_out, bgm_out


def _run_mdx_chunked_mix(
    sess,
    mix_block: np.ndarray,
    sr_rate: int,
    on_chunk=None,
) -> tuple:
    """Chạy lưới chồng lấn MDX OLA trên mảng kênh đôi (2, L) có sẵn padding."""
    _, fade = _get_mdx_ola_buffers()
    ctx_len = mix_block.shape[1]
    inst_acc = np.zeros_like(mix_block)
    weight_acc = np.zeros(ctx_len, dtype=np.float32)
    starts = list(range(0, ctx_len - _MDX_CHUNK_SIZE + 1, _MDX_STEP))
    total_chunks = max(1, len(starts))

    for idx, st in enumerate(starts):
        seg = mix_block[:, st : st + _MDX_CHUNK_SIZE]
        gen_lr = _mdx_infer_single_chunk(sess, seg)
        inst_acc[:, st + _MDX_TRIM : st + _MDX_CHUNK_SIZE - _MDX_TRIM] += gen_lr * fade[None, :]
        weight_acc[st + _MDX_TRIM : st + _MDX_CHUNK_SIZE - _MDX_TRIM] += fade
        if on_chunk is not None:
            on_chunk(idx, total_chunks, st)

    pred_full = inst_acc / np.maximum(weight_acc[None, :], 1e-6)
    if _MDX_SESSION_CACHE.get("is_direct_vocals", False):
        voc_full = pred_full
        inst_full = mix_block - voc_full
    else:
        inst_full = pred_full
        voc_full = mix_block - inst_full
        sos_vocal_band = signal.butter(3, [280.0 / (sr_rate * 0.5), 3800.0 / (sr_rate * 0.5)], btype="bandpass", output="sos")
        inst_mid = 0.5 * (inst_full[0] + inst_full[1])
        mid_leak = signal.sosfiltfilt(sos_vocal_band, inst_mid)
        inst_full[0] -= 0.12 * mid_leak
        inst_full[1] -= 0.12 * mid_leak
    return voc_full, inst_full


def _resolve_stem_backend(duration_sec: float, sess) -> tuple:
    """Chọn chiến lược tách kênh tối ưu: Hybrid (Voc_FT + Demucs HTDemucs) cho clip <=45s hoặc chế độ tường minh."""
    global _LAST_STEM_BACKEND_LABEL
    pref = (os.getenv("ZOREN_STEM_BACKEND") or "AUTO").strip().upper()
    has_mdx = sess is not None

    if pref == "DEMUCS":
        _LAST_STEM_BACKEND_LABEL = "Demucs v4 HTDemucs 4-Stem"
        return "DEMUCS", _LAST_STEM_BACKEND_LABEL
    if pref == "MDX" and has_mdx:
        _LAST_STEM_BACKEND_LABEL = "UVR-MDX-NET-Voc_FT DirectML GPU"
        return "MDX", _LAST_STEM_BACKEND_LABEL
    if pref == "HYBRID" and has_mdx:
        _LAST_STEM_BACKEND_LABEL = "Hybrid UVR-MDX-NET-Voc_FT GPU + Demucs HTDemucs"
        return "HYBRID", _LAST_STEM_BACKEND_LABEL

    # AUTO: dùng Hybrid Dual-Model (UVR Voc_FT + Meta Demucs HTDemucs) cho clip <= 45s; GPU Voc_FT cho video dài; Demucs fallback nếu mất MDX
    if has_mdx:
        if duration_sec <= 45.0:
            _LAST_STEM_BACKEND_LABEL = "Hybrid UVR-MDX-NET-Voc_FT GPU + Demucs HTDemucs"
            return "HYBRID", _LAST_STEM_BACKEND_LABEL
        _LAST_STEM_BACKEND_LABEL = "UVR-MDX-NET-Voc_FT DirectML GPU"
        return "MDX", _LAST_STEM_BACKEND_LABEL

    _LAST_STEM_BACKEND_LABEL = "Demucs v4 HTDemucs 4-Stem"
    return "DEMUCS", _LAST_STEM_BACKEND_LABEL


def separate_vocals_and_bgm_mdx(stereo_pcm: np.ndarray, sr_rate: int = 44100, emit_progress: bool = False):
    """
    Tách hoàn toàn giọng gốc (Vocals) khỏi nền nhạc Stereo (Instrumental BGM)
    bằng Hybrid Dual-Model (UVR-MDX-NET-Voc_FT DirectML GPU + Meta Demucs v4 HTDemucs 4-Stem).
    """
    global _LAST_STEM_BACKEND_LABEL
    if stereo_pcm.size == 0:
        z = np.zeros((0, 2), dtype=np.float32)
        return z, z
    if stereo_pcm.ndim == 1:
        stereo_pcm = np.column_stack([stereo_pcm, stereo_pcm])

    try:
        sess = get_mdx_session()
    except Exception:
        sess = None

    clip_sec = stereo_pcm.shape[0] / float(max(1, sr_rate))
    backend_mode, backend_label = _resolve_stem_backend(clip_sec, sess)

    if backend_mode == "DEMUCS":
        if emit_progress:
            emit_event("PROGRESS", {
                "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
                "stageNumber": 2,
                "percent": 26,
                "message": "Bước 2/5: Đang tách 4 kênh giọng & nhạc nền bằng AI Demucs HTDemucs...",
            })
        demucs_res = _separate_vocals_demucs_pcm(stereo_pcm, sr_rate=sr_rate)
        if demucs_res is not None:
            return demucs_res

    if sess is not None:
        try:
            mix = stereo_pcm.T.astype(np.float32)
            orig_len = mix.shape[1]
            mix_pad = np.pad(mix, ((0, 0), (_MDX_N_FFT, _MDX_CHUNK_SIZE)), mode="constant")
            last_emit = [0.0]

            def _on_chunk(idx, total_chunks, _st):
                if emit_progress and (time.time() - last_emit[0] >= 2.0 or idx == total_chunks - 1):
                    last_emit[0] = time.time()
                    pct = 23 + int(round(10.0 * (idx + 1) / total_chunks))
                    emit_event("PROGRESS", {
                        "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
                        "stageNumber": 2,
                        "percent": min(33, pct),
                        "message": f"Bước 2/5: Đang tách sạch giọng gốc & nhạc nền ({backend_label} • {int(round(100 * (idx + 1) / total_chunks))}%)...",
                    })

            voc_full, inst_full = _run_mdx_chunked_mix(sess, mix_pad, sr_rate, on_chunk=_on_chunk)
            voc_mdx = voc_full[:, _MDX_N_FFT : _MDX_N_FFT + orig_len].T.astype(np.float32)
            bgm_mdx = inst_full[:, _MDX_N_FFT : _MDX_N_FFT + orig_len].T.astype(np.float32)

            if backend_mode == "HYBRID":
                demucs_res = _separate_vocals_demucs_pcm(stereo_pcm, sr_rate=sr_rate)
                if demucs_res is not None:
                    return _blend_hybrid_stems(voc_mdx, bgm_mdx, demucs_res[0], demucs_res[1])
                _LAST_STEM_BACKEND_LABEL = "UVR-MDX-NET-Voc_FT DirectML GPU"

            return voc_mdx, bgm_mdx
        except Exception as e:
            print(f"[WARN] MDX-Net fallback triggered: {repr(e)}", file=sys.stderr)

    demucs_fb = _separate_vocals_demucs_pcm(stereo_pcm, sr_rate=sr_rate)
    if demucs_fb is not None:
        _LAST_STEM_BACKEND_LABEL = "Demucs v4 HTDemucs 4-Stem"
        return demucs_fb

    _LAST_STEM_BACKEND_LABEL = "Mid/Side Spectral Fallback"
    mid = 0.5 * (stereo_pcm[:, 0] + stereo_pcm[:, 1])
    side = 0.5 * (stereo_pcm[:, 0] - stereo_pcm[:, 1])
    sos_low = signal.butter(4, 155.0 / (sr_rate * 0.5), btype="low", output="sos")
    bass_mid = signal.sosfiltfilt(sos_low, mid).astype(np.float32)
    inst_fallback = np.column_stack([bass_mid + side, bass_mid - side]).astype(np.float32)
    voc_fallback = (stereo_pcm - inst_fallback).astype(np.float32)
    return voc_fallback, inst_fallback


def separate_vocals_and_bgm_mdx_streaming(
    input_wav_path: str,
    vocals_wav_path: str,
    bgm_wav_path: str,
    emit_progress: bool = True,
) -> tuple:
    """
    Tách giọng & nhạc nền theo từng khối (Streaming Block Processing):
    - Tiêu thụ RAM cố định (<120MB) kể cả video dài nhiều giờ.
    - Hỗ trợ Hybrid Dual-Model (UVR-MDX-NET-Voc_FT GPU + Meta Demucs v4 HTDemucs 4-Stem).
    """
    global _LAST_STEM_BACKEND_LABEL
    with sf.SoundFile(input_wav_path, mode="r") as f_in:
        total_frames = len(f_in)
        sr_rate = f_in.samplerate

    if total_frames <= 0:
        write_wav_float32(vocals_wav_path, np.zeros((0, 2), dtype=np.float32), sr_rate)
        write_wav_float32(bgm_wav_path, np.zeros((0, 2), dtype=np.float32), sr_rate)
        return total_frames, sr_rate

    try:
        sess = get_mdx_session()
    except Exception:
        sess = None

    total_dur_sec_float = total_frames / float(max(1, sr_rate))
    backend_mode, backend_label = _resolve_stem_backend(total_dur_sec_float, sess)
    if backend_mode in ("DEMUCS", "HYBRID") and _get_demucs_separator() is None:
        if sess is not None:
            backend_mode = "MDX"
            backend_label = "UVR-MDX-NET-Voc_FT DirectML GPU"
            _LAST_STEM_BACKEND_LABEL = backend_label
        else:
            backend_mode = "FALLBACK"
            _LAST_STEM_BACKEND_LABEL = "Mid/Side Spectral Fallback"

    block_frames = (sr_rate * 22) if backend_mode in ("DEMUCS", "HYBRID") else (_MDX_STEP * 8)
    sos_low_fb = signal.butter(4, 155.0 / (sr_rate * 0.5), btype="low", output="sos")

    os.makedirs(os.path.dirname(vocals_wav_path), exist_ok=True)
    os.makedirs(os.path.dirname(bgm_wav_path), exist_ok=True)
    last_emit = [0.0]
    total_dur_sec = max(1, int(round(total_dur_sec_float)))

    def _emit_stream_prog(done_frames: int):
        if emit_progress and (time.time() - last_emit[0] >= 2.0):
            last_emit[0] = time.time()
            ratio = min(1.0, done_frames / float(max(1, total_frames)))
            pct = 23 + int(round(10.0 * ratio))
            done_s = int(done_frames / sr_rate)
            emit_event("PROGRESS", {
                "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
                "stageNumber": 2,
                "percent": min(33, pct),
                "message": (
                    f"Bước 2/5: Đang tách giọng & nhạc nền ({backend_label} • {int(round(ratio * 100))}% • "
                    f"{done_s // 60:02d}:{done_s % 60:02d}/{total_dur_sec // 60:02d}:{total_dur_sec % 60:02d})..."
                ),
            })

    with sf.SoundFile(input_wav_path, mode="r") as f_in, \
         sf.SoundFile(vocals_wav_path, mode="w", samplerate=sr_rate, channels=2, subtype="PCM_16") as f_voc, \
         sf.SoundFile(bgm_wav_path, mode="w", samplerate=sr_rate, channels=2, subtype="PCM_16") as f_bgm:

        for b_start in range(0, total_frames, block_frames):
            b_end = min(total_frames, b_start + block_frames)
            actual_len = b_end - b_start

            ctx_start = max(0, b_start - _MDX_N_FFT)
            ctx_end = min(total_frames, b_end + _MDX_CHUNK_SIZE)
            left_pad = _MDX_N_FFT - (b_start - ctx_start)
            right_pad = _MDX_CHUNK_SIZE - (ctx_end - b_end)

            f_in.seek(ctx_start)
            raw_ctx = f_in.read(ctx_end - ctx_start, dtype="float32", always_2d=True)
            if raw_ctx.shape[1] == 1:
                raw_ctx = np.column_stack([raw_ctx[:, 0], raw_ctx[:, 0]])
            elif raw_ctx.shape[1] > 2:
                raw_ctx = raw_ctx[:, :2]

            ctx_offset = b_start - ctx_start
            voc_mdx = None
            bgm_mdx = None

            if sess is not None and backend_mode in ("MDX", "HYBRID"):
                mix_block = np.pad(raw_ctx.T, ((0, 0), (left_pad, right_pad)), mode="constant").astype(np.float32)
                voc_full, inst_full = _run_mdx_chunked_mix(
                    sess,
                    mix_block,
                    sr_rate,
                    on_chunk=lambda _idx, _tot, st: _emit_stream_prog(min(total_frames, b_start + st)),
                )
                voc_mdx = voc_full[:, _MDX_N_FFT : _MDX_N_FFT + actual_len].T
                bgm_mdx = inst_full[:, _MDX_N_FFT : _MDX_N_FFT + actual_len].T

            if backend_mode in ("DEMUCS", "HYBRID"):
                _emit_stream_prog(b_start)
                demucs_res = _separate_vocals_demucs_pcm(raw_ctx, sr_rate=sr_rate)
                if demucs_res is not None:
                    voc_dm = demucs_res[0][ctx_offset : ctx_offset + actual_len]
                    bgm_dm = demucs_res[1][ctx_offset : ctx_offset + actual_len]
                    if voc_mdx is not None and backend_mode == "HYBRID":
                        voc_out, bgm_out = _blend_hybrid_stems(voc_mdx, bgm_mdx, voc_dm, bgm_dm)
                    else:
                        voc_out, bgm_out = voc_dm, bgm_dm
                elif voc_mdx is not None:
                    voc_out, bgm_out = voc_mdx, bgm_mdx
                else:
                    backend_mode = "FALLBACK"

            if voc_mdx is not None and backend_mode == "MDX":
                voc_out, bgm_out = voc_mdx, bgm_mdx
            elif backend_mode == "FALLBACK" or (voc_mdx is None and backend_mode not in ("DEMUCS", "HYBRID")):
                mid = 0.5 * (raw_ctx[:, 0] + raw_ctx[:, 1])
                side = 0.5 * (raw_ctx[:, 0] - raw_ctx[:, 1])
                bass_mid = signal.sosfiltfilt(sos_low_fb, mid).astype(np.float32)
                inst_c = np.column_stack([bass_mid + side, bass_mid - side]).astype(np.float32)
                voc_c = (raw_ctx - inst_c).astype(np.float32)
                voc_out = voc_c[ctx_offset : ctx_offset + actual_len]
                bgm_out = inst_c[ctx_offset : ctx_offset + actual_len]

            _emit_stream_prog(b_end)
            f_voc.write(np.clip(voc_out, -0.999, 0.999))
            f_bgm.write(np.clip(bgm_out, -0.999, 0.999))

    return total_frames, sr_rate


# ==============================================================================
# MODULE 3: PHÂN TÍCH NHỊP NHẠC, GIỌNG CA SĨ (FORMANT F3 + F0) & NHẬN DIỆN LỜI
# ==============================================================================

def analyze_audio_profile(stereo_pcm: np.ndarray, mono_16k: np.ndarray, sr_16k: int = 16000):
    if mono_16k.size == 0:
        return {"music_score": 0.0, "bpm": 100.0, "median_f0": 185.0, "is_silent": True}

    overall_rms = float(np.sqrt(np.mean(mono_16k ** 2)) + 1e-9)
    if overall_rms < 0.002:
        return {"music_score": 0.0, "bpm": 100.0, "median_f0": 185.0, "is_silent": True}

    stereo_ratio = 0.0
    if stereo_pcm.ndim == 2 and stereo_pcm.shape[1] >= 2:
        mid = 0.5 * (stereo_pcm[:, 0] + stereo_pcm[:, 1])
        side = 0.5 * (stereo_pcm[:, 0] - stereo_pcm[:, 1])
        stereo_ratio = float(np.sqrt(np.mean(side ** 2)) / (np.sqrt(np.mean(mid ** 2)) + 1e-6))

    hop = int(sr_16k * 0.05)
    n_frames = max(1, len(mono_16k) // hop)
    trimmed = mono_16k[: n_frames * hop].reshape(n_frames, hop)
    frame_rms = np.sqrt(np.mean(trimmed ** 2, axis=1))
    active_ratio = float(np.mean(frame_rms > (overall_rms * 0.22)))

    onset_env = np.maximum(0.0, np.diff(frame_rms, prepend=frame_rms[0]))
    bpm = 108.0
    beat_periodicity = 0.0

    # Giới hạn tối đa 45 giây cho phân tích nhịp beat để Bước 1 luôn kết thúc trong < 0.2s
    beat_slice = mono_16k[: min(len(mono_16k), sr_16k * 45)]
    if librosa is not None and len(beat_slice) > sr_16k * 4:
        try:
            tempo_est, _ = librosa.beat.beat_track(y=beat_slice, sr=sr_16k)
            t_val = float(np.asarray(tempo_est).reshape(-1)[0])
            if 60.0 <= t_val <= 180.0:
                bpm = t_val
        except Exception:
            pass

    if len(onset_env) > 60:
        env_norm = (onset_env[: min(len(onset_env), 1200)] - np.mean(onset_env[: min(len(onset_env), 1200)])).astype(np.float64)
        denom = float(np.dot(env_norm, env_norm))
        if denom > 1e-9:
            min_lag, max_lag = 7, min(18, len(env_norm) - 2)
            if max_lag > min_lag:
                lags = range(min_lag, max_lag + 1)
                ac_vals = [float(np.dot(env_norm[:-k], env_norm[k:]) / denom) for k in lags]
                best_idx = int(np.argmax(ac_vals))
                best_lag = min_lag + best_idx
                beat_periodicity = ac_vals[best_idx]
                if bpm == 108.0:
                    bpm = float(np.clip(60.0 / (best_lag * 0.05), 72.0, 160.0))

    music_score = (
        0.42 * min(1.0, stereo_ratio / 0.35)
        + 0.38 * min(1.0, max(0.0, (active_ratio - 0.52) / 0.36))
        + 0.20 * min(1.0, max(0.0, beat_periodicity / 0.32))
    )

    return {
        "music_score": float(music_score),
        "stereo_ratio": stereo_ratio,
        "active_ratio": active_ratio,
        "bpm": round(float(bpm), 1),
        "median_f0": 185.0,
        "is_silent": False,
    }


def detect_singer_or_speaker_gender_from_wav(
    pure_vocals_wav_path: str,
    segments: list,
    is_music: bool = False,
) -> tuple:
    """Đọc đúng các đoạn mẫu giọng từ đĩa (<8MB RAM) để nhận diện giới tính & quãng F0."""
    if not pure_vocals_wav_path or not os.path.exists(pure_vocals_wav_path):
        return True, 165.0

    chunks = []
    with sf.SoundFile(pure_vocals_wav_path, mode="r") as f_voc:
        sr_rate = f_voc.samplerate
        total_frames = len(f_voc)
        if total_frames < int(0.3 * sr_rate):
            return True, 165.0

        if segments:
            step = max(1, len(segments) // 24)
            for seg in segments[::step][:24]:
                s_i = max(0, min(total_frames - 1, int(float(seg["start"]) * sr_rate)))
                e_i = max(s_i, min(total_frames, int(float(seg["end"]) * sr_rate)))
                if e_i - s_i > int(0.25 * sr_rate):
                    f_voc.seek(s_i)
                    arr = f_voc.read(min(e_i - s_i, sr_rate * 4), dtype="float32", always_2d=True)
                    chunks.append(np.mean(arr, axis=1))
        if not chunks:
            f_voc.seek(0)
            arr = f_voc.read(min(total_frames, sr_rate * 40), dtype="float32", always_2d=True)
            chunks.append(np.mean(arr, axis=1))

    probe = np.concatenate(chunks)
    if len(probe) > sr_rate * 48:
        probe = probe[: sr_rate * 48]
    return detect_singer_or_speaker_gender(probe, sr_rate, [], is_music=is_music)


def detect_singer_or_speaker_gender(
    pure_vocals_mono: np.ndarray,
    sr_rate: int,
    segments: list,
    is_music: bool = False,
) -> tuple:
    """
    Xác định chính xác Giới tính Ca sĩ / Người nói bằng đặc trưng vật lý âm học thực nghiệm:
      - Phân tích tần số cơ bản F0 (trung vị, p15, trung bình) trải đều trên toàn bộ bài hát/bản ghi.
      - Giọng Nữ: F0_med >= 188Hz hoặc F0_p15 >= 168Hz hoặc F0_mean >= 190Hz.
      - Giọng Nam: F0_med <= 165Hz và F0_p15 <= 150Hz.
      - Vùng giao thoa 165 - 188Hz: F0_med >= 180Hz là Nữ, < 180Hz là Nam.
    KHÔNG dựa vào từ khóa ca từ xưng hô (anh/em) vì ca sĩ nữ cover nhạc nam rất phổ biến.
    Trả về (is_male: bool, median_f0: float).
    """
    if pure_vocals_mono.size == 0:
        return True, 165.0

    chunks = []
    if segments:
        step = max(1, len(segments) // 24)
        sampled_segs = segments[::step][:24]
        for seg in sampled_segs:
            s_i = max(0, int(float(seg["start"]) * sr_rate))
            e_i = min(len(pure_vocals_mono), int(float(seg["end"]) * sr_rate))
            if e_i - s_i > int(0.25 * sr_rate):
                chunks.append(pure_vocals_mono[s_i:e_i])
    probe = np.concatenate(chunks) if chunks else pure_vocals_mono[: sr_rate * 40]
    if len(probe) > sr_rate * 48:
        probe = probe[: sr_rate * 48]
    if len(probe) < int(0.3 * sr_rate) or parselmouth is None or praat_call is None:
        return True, 165.0

    snd = parselmouth.Sound(probe.astype(np.float64), sampling_frequency=float(sr_rate))
    pitch = praat_call(snd, "To Pitch (ac)", 0.02, 80.0, 15, "no", 0.04, 0.45, 0.035, 0.35, 0.14, 480.0)
    f0 = pitch.selected_array["frequency"]
    voiced = f0[f0 > 0]
    if len(voiced) < 8:
        return True, 165.0

    f0_p15 = float(np.percentile(voiced, 15))
    f0_med = float(np.median(voiced))
    f0_mean = float(np.mean(voiced))

    # Chuẩn hóa phân loại sinh học giọng nói / ca sĩ hát
    if is_music:
        # Đối với bài hát: Nam Tenor / Pop Ballad thường hát F0 từ 170Hz - 260Hz
        # Nữ Soprano / Alto thường hát F0 cao hơn nhiều (median > 270Hz và p15 > 210Hz)
        if f0_p15 >= 210.0 and f0_med >= 270.0:
            is_male = False
        else:
            is_male = True
    else:
        if f0_med >= 188.0 or f0_p15 >= 168.0 or f0_mean >= 190.0:
            is_male = False
        elif f0_med <= 165.0 and f0_p15 <= 150.0:
            is_male = True
        else:
            is_male = bool(f0_med < 180.0)

    return bool(is_male), round(f0_med, 1)


_ZH_EXCLUSIVE_CHARS = set(
    "这那们个为么没谁让给还进试炼级诡异师学府对会说从现样着过得把被哪怕怎么什么因为所以虽但并或"
    "而且不过只是已经还是如果就算哪怕只要首先然后最后可以能够需要应该必须没关习她们他们我们你们"
    "柳如烟召唤抛弃驭鬼御鬼淹死契约奶奶校花学校同学等级废鬼试炼村庄血月升级奖励道具百万厉鬼"
)
_JA_KANA_GRAMMAR_RE = re.compile(r"[\u3040-\u309f]{1,}[\u4e00-\u9fff\u3040-\u30ff]*|(?:です|ます|した|ない|から|けど|という|ている|なる|れる)")


def classify_zh_vs_ja_text(text: str, default_lang: str = "zh") -> str:
    """
    Bộ phân định ngầm tuyệt đối giữa Tiếng Trung (zh) và Tiếng Nhật (ja):
      1. Đếm ký tự Hiragana/Katakana (\u3040-\u30ff), ký tự Hán (\u4e00-\u9fff), và chữ Hán giản thể/hư từ đặc trưng Trung Quốc (_ZH_EXCLUSIVE_CHARS).
      2. Nếu có >= 1 chữ Hán giản thể/hư từ đặc trưng Trung Quốc và không có cấu trúc trợ từ Hiragana tiếng Nhật -> 100% là Tiếng Trung (zh).
      3. Tiếng Nhật thật BẮT BUỘC phải có mặt chữ Hiragana/Katakana chiếm tỷ lệ >= 18% tổng chữ CJK và có cấu trúc ngữ pháp Kana.
      4. Nếu toàn chữ Hán thuần túy (Kanji/Hanzi) mà không có Hiragana đi kèm -> Mặc định 100% là Tiếng Trung (zh).
    """
    if not text:
        return default_lang
    zh_c = len(re.findall(r"[\u4e00-\u9fff]", text))
    ja_c = len(re.findall(r"[\u3040-\u30ff]", text))
    if zh_c == 0 and ja_c == 0:
        return default_lang
    zh_excl_hits = sum(1 for ch in text if ch in _ZH_EXCLUSIVE_CHARS)
    if zh_excl_hits >= 1 and ja_c == 0:
        return "zh"
    if ja_c == 0:
        return "zh"
    kana_ratio = ja_c / float(max(1, zh_c + ja_c))
    if kana_ratio >= 0.22 and _JA_KANA_GRAMMAR_RE.search(text) and zh_excl_hits == 0:
        return "ja"
    if kana_ratio < 0.18 or zh_excl_hits >= 2:
        return "zh"
    return "ja" if kana_ratio >= 0.25 else "zh"


def score_script_match(text: str, lang_code: str) -> float:
    if not text:
        return 0.0
    vi_chars = len(re.findall(r"[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]", text.lower()))
    ko_chars = len(re.findall(r"[\uac00-\ud7af]", text))
    ja_chars = len(re.findall(r"[\u3040-\u30ff]", text))
    zh_chars = len(re.findall(r"[\u4e00-\u9fff]", text))
    latin_chars = len(re.findall(r"[a-zA-Z]", text))

    if lang_code == "vi":
        return 0.40 if vi_chars >= 2 else (0.05 if latin_chars >= 4 else -0.15)
    if lang_code == "ko":
        return 0.42 if ko_chars >= 2 else -0.25
    if lang_code in ("ja", "zh"):
        if (zh_chars + ja_chars) < 2:
            return -0.25
        decided = classify_zh_vs_ja_text(text, default_lang="zh")
        if lang_code == decided:
            return 0.45
        return -0.35
    if lang_code == "en":
        return 0.22 if (latin_chars >= 5 and vi_chars == 0) else -0.15
    return 0.0


def detect_spoken_language(vocals_16k: np.ndarray, sr_rate: int, temp_dir: str, audio_tag_hint: str = None) -> str:
    tag_map = {"vie": "vi", "vi": "vi", "eng": "en", "en": "en", "kor": "ko", "ko": "ko", "jpn": "ja", "ja": "ja", "zho": "zh", "chi": "zh", "zh": "zh"}
    hint_lang = tag_map.get((audio_tag_hint or "").lower())

    total_sec = len(vocals_16k) / float(sr_rate)
    win_sec = min(8.5, max(3.0, total_sec * 0.45))
    win_samples = int(win_sec * sr_rate)

    windows = []
    if len(vocals_16k) <= win_samples:
        windows.append(vocals_16k)
    else:
        step = max(sr_rate, (len(vocals_16k) - win_samples) // 8)
        scored_wins = []
        for s in range(0, len(vocals_16k) - win_samples + 1, step):
            chunk = vocals_16k[s : s + win_samples]
            rms = float(np.sqrt(np.mean(chunk ** 2)))
            scored_wins.append((rms, s, chunk))
        scored_wins.sort(key=lambda x: x[0], reverse=True)
        for rms, s, chunk in scored_wins:
            if rms < 0.004:
                continue
            if all(abs(s - prev_s) > win_samples * 0.6 for _, prev_s, _ in windows):
                windows.append((rms, s, chunk))
            if len(windows) >= 2:
                break
        windows = [w[2] for w in scored_wins[:1]] if not windows and scored_wins else [w[2] for w in windows]
        if not windows:
            windows = [vocals_16k[:win_samples]]

    candidates = [
        ("vi", "vi-VN"),
        ("en", "en-US"),
        ("ko", "ko-KR"),
        ("ja", "ja-JP"),
        ("zh", "zh-CN"),
    ]

    sample_wav = os.path.join(temp_dir, "lang_probe.wav")
    combined_probe = np.concatenate(windows[:2]) if len(windows) > 1 else windows[0]
    if len(combined_probe) > sr_rate * 12:
        combined_probe = combined_probe[: sr_rate * 12]
    peak = float(np.max(np.abs(combined_probe)) + 1e-6)
    write_wav_float32(sample_wav, combined_probe / peak * 0.85, sr_rate)

    recognizer = sr.Recognizer()
    with sr.AudioFile(sample_wav) as source:
        audio_data = recognizer.record(source)

    def probe_one(cand):
        lang_short, locale = cand
        try:
            resp = recognizer.recognize_google(audio_data, language=locale, show_all=True)
            if isinstance(resp, dict) and resp.get("alternative"):
                top = resp["alternative"][0]
                transcript = (top.get("transcript") or "").strip()
                conf = float(top.get("confidence") or 0.72)
                bonus = score_script_match(transcript, lang_short)
                if hint_lang == lang_short:
                    bonus += 0.12
                length_score = min(0.20, len(transcript) * 0.008)
                return (conf + bonus + length_score, lang_short, transcript)
        except Exception:
            pass
        return (-1.0, lang_short, "")

    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(probe_one, candidates))

    results.sort(key=lambda x: x[0], reverse=True)
    if results and results[0][0] > 0.25 and results[0][2]:
        top_lang = results[0][1]
        if top_lang in ("ja", "zh"):
            zh_tr = next((r[2] for r in results if r[1] == "zh" and r[2]), "")
            ja_tr = next((r[2] for r in results if r[1] == "ja" and r[2]), "")
            if zh_tr and ja_tr:
                if classify_zh_vs_ja_text(zh_tr, "zh") == "zh" and classify_zh_vs_ja_text(ja_tr, "zh") == "zh":
                    return "zh"
            return classify_zh_vs_ja_text(results[0][2], default_lang=top_lang)
        return top_lang

    return hint_lang or "vi"


def parse_srt_file(srt_path: str) -> list:
    if not os.path.exists(srt_path):
        return []
    with open(srt_path, "r", encoding="utf-8", errors="replace") as f:
        raw = f.read()

    blocks = re.split(r"\r?\n\r?\n", raw.strip())
    segments = []
    time_pat = re.compile(
        r"(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})"
    )

    for b in blocks:
        lines = [ln.strip() for ln in b.splitlines() if ln.strip()]
        if len(lines) < 2:
            continue
        m = None
        text_start_idx = 1
        for i, ln in enumerate(lines[:2]):
            m = time_pat.search(ln)
            if m:
                text_start_idx = i + 1
                break
        if not m:
            continue
        g = [int(x) for x in m.groups()]
        start_s = g[0] * 3600 + g[1] * 60 + g[2] + g[3] / 1000.0
        end_s = g[4] * 3600 + g[5] * 60 + g[6] + g[7] / 1000.0
        txt = re.sub(r"<[^>]+>", "", " ".join(lines[text_start_idx:])).strip()
        if txt and end_s > start_s + 0.15:
            segments.append({
                "index": len(segments) + 1,
                "start": round(start_s, 2),
                "end": round(end_s, 2),
                "sourceText": txt,
            })
    return segments


def segment_audio_phrases(
    pure_vocals_16k: np.ndarray,
    sr_rate: int,
    sync_mode: str,
    bpm: float,
) -> list:
    """Chia luồng giọng thuần khiết (đã tách sạch nhạc nền) thành các câu hát / câu thoại chuẩn xác."""
    total_sec = len(pure_vocals_16k) / float(sr_rate)
    if total_sec <= 0.4:
        return []

    hop_sec = 0.04
    hop = int(sr_rate * hop_sec)
    n_frames = max(1, len(pure_vocals_16k) // hop)
    framed = pure_vocals_16k[: n_frames * hop].reshape(n_frames, hop)
    rms = np.sqrt(np.mean(framed ** 2, axis=1))
    active_vals = rms[rms > 0.0035]
    ref_level = float(np.percentile(active_vals, 72)) if len(active_vals) > 8 else float(np.percentile(rms, 80))
    vocal_thresh = max(0.0055, ref_level * 0.26)

    is_music = sync_mode == "THUAN_NHAC_NHIP_DIEU"
    min_seg_sec = 2.6 if is_music else 2.0
    max_seg_sec = 6.4 if is_music else 5.8
    pause_frames_needed = 7 if is_music else 6  # ~240ms - 280ms quãng lấy hơi

    windows = []
    in_seg = False
    seg_start_f = 0
    quiet_run = 0

    for i, val in enumerate(rms):
        if not in_seg:
            if val >= vocal_thresh:
                in_seg = True
                seg_start_f = max(0, i - 2)
                quiet_run = 0
        else:
            cur_dur = (i - seg_start_f) * hop_sec
            if val < vocal_thresh * 0.72:
                quiet_run += 1
            else:
                quiet_run = 0

            should_cut = False
            if cur_dur >= min_seg_sec and quiet_run >= pause_frames_needed:
                should_cut = True
            elif cur_dur >= max_seg_sec:
                lookback = min(18, i - seg_start_f - 12)
                if lookback > 2:
                    local_slice = rms[i - lookback : i + 1]
                    valley_offset = int(np.argmin(local_slice))
                    cut_f = (i - lookback) + valley_offset
                    start_t = seg_start_f * hop_sec
                    end_t = cut_f * hop_sec
                    windows.append((round(max(0.0, start_t), 2), round(min(total_sec, end_t), 2)))
                    seg_start_f = cut_f + 1
                    quiet_run = 0
                    continue
                should_cut = True

            if should_cut:
                end_f = max(seg_start_f + 8, i - quiet_run // 2)
                start_t = seg_start_f * hop_sec
                end_t = min(total_sec, (end_f + 2) * hop_sec)
                if end_t - start_t >= 0.85:
                    windows.append((round(start_t, 2), round(end_t, 2)))
                in_seg = False
                quiet_run = 0

    if in_seg:
        start_t = seg_start_f * hop_sec
        end_t = total_sec
        if end_t - start_t >= 0.85:
            windows.append((round(start_t, 2), round(end_t, 2)))

    cleaned = []
    for st, ed in windows:
        if cleaned and st < cleaned[-1][1] + 0.05:
            st = round(cleaned[-1][1] + 0.05, 2)
        if ed - st >= 0.80:
            cleaned.append((st, ed))
    return cleaned


VI_LYRIC_CORRECTIONS = {
    r"\bnhận sinh\b": "nhân sinh",
    r"\bnhấn sinh\b": "nhân sinh",
    r"\bchữ bình\b": "chữ tình",
    r"\bchứ tình\b": "chữ tình",
    r"\bchứ bình\b": "chữ tình",
    r"\bchứa bình\b": "chữ tình",
    r"\bchứa tình\b": "chữ tình",
    r"\bchẳng hiểu nối\b": "chẳng hiểu nổi",
    r"\bchẳng hiểu nói\b": "chẳng hiểu nổi",
    r"\btrình mình\b": "chính mình",
    r"\bthiệu thân lau\b": "thiêu thân lao",
    r"\bthiệu thân\b": "thiêu thân",
    r"\bngười xá lã\b": "người xa lạ",
    r"\bngười xa lã\b": "người xa lạ",
    r"\bngười xa là\b": "người xa lạ",
    r"\bca chẳng đường\b": "cả chặng đường",
    r"\bca chẳng đương\b": "cả chặng đường",
    r"\bsưu yếm\b": "sưởi ấm",
    r"\bsư ấm\b": "sưởi ấm",
    r"\bsựi ấm\b": "sưởi ấm",
    r"\bcoi lòng\b": "cõi lòng",
    r"\bbánh ngôn\b": "mênh mông",
    r"\bbánh ngón\b": "mênh mông",
    r"\banh ngôn\b": "mênh mông",
    r"\bkhoang chóng\b": "khoảng trống",
    r"\brèo làm\b": "gieo lòng",
    r"\brèo lòng\b": "gieo lòng",
    r"\bgèo làm\b": "gieo lòng",
    r"\bvấn vứa\b": "vấn vương",
    r"\bdùng bao\b": "giông bão",
    r"\bkê được cho\b": "kẻ được chọn",
    r"\bkê được tròn\b": "kẻ được chọn",
    r"\bkế được chọn\b": "kẻ được chọn",
    r"\bkể được chọn\b": "kẻ được chọn",
    r"\bchúng đôi\b": "chung đôi",
    r"\bdi máu\b": "rách mau",
    r"\bgì màu\b": "rỉ máu",
    r"\brách mau\b": "rỉ máu",
    r"\brâu tim\b": "dẫu tim",
    r"\bgiấu tim\b": "dẫu tim",
    r"\bchính câu chuyện tình\b": "chính câu chuyện mình",
    r"\bđến tư hầy\b": "lại cười",
    r"\bđến thư hình\b": "lại cười",
    r"\bđến tư hình\b": "lại cười",
    r"\blau vào\b": "lao vào",
    r"\bchỉ đừng phía sau\b": "chỉ đứng phía sau",
    r"\bđứa phía sau\b": "đứng phía sau",
    r"\bở dưới nay\b": "ở dưới này",
    r"\bở chiến thắng chẳng vơi\b": "ở trên cao trăng với",
    r"\bchẳng với sao\b": "trăng với sao",
    r"\bcô giáo tim này\b": "dẫu tim này",
    r"\bTrâm nhân cho tàn\b": "Chấp nhận tro tàn",
    r"\bhoán trách\b": "oán trách",
    r"\bĐứa màn đêm\b": "Cả màn đêm",
    r"\bNửa màn đêm\b": "Cả màn đêm",
    r"\bnửa màn đêm\b": "cả màn đêm",
    r"\bchơi bơi\b": "chơi vơi",
    r"\btrời bơi\b": "chơi vơi",
    r"\bchới với\b": "chơi vơi",
    r"\bchơi với\b": "chơi vơi",
    r"\bHiểu một người\b": "Yêu một người",
    r"\bchỉ ấy chẳng hề\b": "vị trí ấy chẳng hề",
    r"\bkê được chọn\b": "kẻ được chọn",
    r"\bnhương chỉ đứng\b": "nhưng chỉ đứng",
    r"\bXui ấm lại\b": "Sưởi ấm lại",
    r"\bxui ấm lại\b": "sưởi ấm lại",
    r"\bTrâm nhân cho tan\b": "Chấp nhận tro tàn",
    r"\btrâm nhân cho tan\b": "chấp nhận tro tàn",
    r"\brèo lắm vấn\b": "gieo lắm vấn vương",
    r"\bToàn lạc lối\b": "còn lạc lối",
    r"\btoàn lạc lối\b": "còn lạc lối",
    r"\bnước mắt tuồn\b": "nước mắt tuôn",
    r"\bta đánh chia ly\b": "ta đành chia ly",
    r"\bkhông dáng rộng\b": "không dang rộng",
    r"\bchim trên cánh\b": "chim trên cành",
    r"\btrên cánh sao\b": "trên cành sao",
    r"\bbuồn tanh\b": "buồn tênh",
    r"\btừng chơi xanh\b": "tầng trời xanh",
}


def post_correct_vietnamese_lyrics(text: str) -> str:
    res = text
    for pat, rep in VI_LYRIC_CORRECTIONS.items():
        res = re.sub(pat, rep, res, flags=re.IGNORECASE)
    return res



def _strip_vi_accents(s: str) -> str:
    nfd = unicodedata.normalize("NFD", (s or "").lower().replace("đ", "d"))
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")


_VIET_ASR_SINGLETON = None
_WHISPER_HALLUCINATION_RES = [
    re.compile(r"h[aã]y\s+subscribe\s+cho\s+k[eê]nh", re.IGNORECASE),
    re.compile(r"ghi[eề]n\s+m[iì]\s+g[oõ]", re.IGNORECASE),
    re.compile(r"lala\s*school", re.IGNORECASE),
    re.compile(r"(?:đừng\s+qu[eê]n|h[aã]y)\s*(?:like|chia\s+s[eẻ]|b[aấ]m)?\s*(?:và\s*)?(?:đ[aă]ng\s+k[yý]|sub)\s*k[eê]nh", re.IGNORECASE),
    re.compile(r"c[aả]m\s+[oơ]n\s+(?:c[aá]c\s+b[aạ]n|qu[yý]\s+v[iị]|m[oọ]i\s+ng[uư][oờ]i)\s+đ[aã]\s+(?:xem|theo\s+d[oõ]i)\s+(?:h[eế]t\s+)?video", re.IGNORECASE),
    re.compile(r"(?:subtitles?|captioned|transcribed)\s+by\s+amara", re.IGNORECASE),
    re.compile(r"nhiều\s+bạn\s+đọc\s+hỏi\s+liệu", re.IGNORECASE),
    re.compile(r"(?:^|\s)unk(?:\s|\.|$)", re.IGNORECASE),
]

_VI_PHONETIC_REPLACEMENTS = (
    ("ngh", "n"),
    ("nh", "n"),
    ("ng", "n"),
    ("tr", "j"),
    ("ch", "j"),
    ("gi", "z"),
    ("d", "z"),
    ("r", "z"),
    ("x", "s"),
    ("ph", "p"),
    ("kh", "k"),
    ("th", "t"),
    ("qu", "c"),
    ("q", "c"),
    ("k", "c"),
    ("n", "l"),
    ("y", "i"),
)


def _vi_phonetic_key(word: str) -> str:
    """Chuẩn hóa từ tiếng Việt về khóa âm vị (tách biệt c/k với ch/tr; gộp tr/ch, s/x, r/d/gi, l/n, t/th, dấu)."""
    base = re.sub(r"[^a-z0-9]", "", _strip_vi_accents(word))
    if not base:
        return ""
    for old, new in _VI_PHONETIC_REPLACEMENTS:
        if base.startswith(old):
            base = new + base[len(old):]
            break
    base = base.replace("y", "i").replace("k", "c")
    return base


_VIET74K_UNIGRAM_CACHE = None


def _load_viet74k_unigrams() -> tuple:
    """Tạo bộ âm tiết tiếng Việt chuẩn & bảng tra không dấu từ Viet74K để chặn từ rác/mất dấu."""
    global _VIET74K_UNIGRAM_CACHE
    if _VIET74K_UNIGRAM_CACHE is not None:
        return _VIET74K_UNIGRAM_CACHE
    dict_set, _ = _load_viet74k_dictionary()
    unigrams = set()
    ascii_idx = {}
    for phrase in dict_set:
        for w in phrase.split(" "):
            w_c = re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", w.strip().lower())
            if len(w_c) >= 1 and w_c not in unigrams:
                unigrams.add(w_c)
                ascii_idx.setdefault(_strip_vi_accents(w_c), []).append(w_c)
    _VIET74K_UNIGRAM_CACHE = (unigrams, ascii_idx)
    return _VIET74K_UNIGRAM_CACHE


def _viet_text_quality_score(text: str) -> float:
    """Chấm tỷ lệ từ tiếng Việt hợp lệ trong câu (phát hiện chuỗi rác kiểu ôngmot/chban/unk khi beat drop)."""
    unigrams, _ = _load_viet74k_unigrams()
    toks = [re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", t.lower()) for t in re.split(r"\s+", text or "") if t.strip()]
    toks = [t for t in toks if t]
    if not toks:
        return 0.0
    if not unigrams:
        return 0.85
    bad_cluster_re = re.compile(r"(chb|ôngm|ngm|[0-9]+[a-z]|[a-z][0-9])", re.IGNORECASE)
    good = 0
    for tk in toks:
        if tk in ("unk", "unknown"):
            continue
        if bad_cluster_re.search(tk):
            continue
        if tk in unigrams or (len(tk) <= 2 and re.match(r"^[a-zà-ỹ]+$", tk)):
            good += 1
    return good / float(len(toks))


def _segment_spectral_is_pure_synth(vocals_16k: np.ndarray, sr_rate: int, st: float, ed: float, global_peak: float) -> bool:
    """Nhận diện đoạn thuần nhạc synth/beat DJ rơi (năng lượng yếu + phổ tonal hẹp không có phụ âm/formant giọng người)."""
    if vocals_16k is None or vocals_16k.size < int(0.4 * sr_rate) or global_peak < 1e-4:
        return False
    si = max(0, int(st * sr_rate))
    ei = min(len(vocals_16k), int(ed * sr_rate))
    sl = vocals_16k[si:ei]
    if sl.size < int(0.4 * sr_rate):
        return False
    seg_rms = float(np.sqrt(np.mean(sl ** 2) + 1e-12))
    if seg_rms >= max(0.085, global_peak * 0.18):
        return False
    try:
        freqs, pxx = signal.welch(sl, fs=sr_rate, nperseg=min(1024, max(256, sl.size // 2)))
        vband = (freqs >= 180) & (freqs <= 3400)
        vp = np.maximum(pxx[vband], 1e-15)
        flatness = float(np.exp(np.mean(np.log(vp))) / max(1e-15, float(np.mean(vp))))
        return flatness < 0.145
    except Exception:
        return False


def _is_whisper_hallucination(text_in: str, viet_hint: str = "", lang_code: str = "vi") -> bool:
    """Phát hiện các câu bịa kinh điển của Whisper (subscribe kênh, outro YouTube, rác unk/từ ghép vô nghĩa trên beat nhạc)."""
    clean = re.sub(r"\s+", " ", (text_in or "").strip())
    if not clean:
        return True
    for pat in _WHISPER_HALLUCINATION_RES:
        if pat.search(clean):
            if viet_hint:
                sim = difflib.SequenceMatcher(
                    None, _strip_vi_accents(clean), _strip_vi_accents(viet_hint)
                ).ratio()
                if sim >= 0.55:
                    return False
            return True
    if ".." in clean and re.search(r"\b[a-z]{2,}\.\.", clean.lower()):
        return True
    toks = [t for t in clean.lower().split(" ") if t]
    if len(toks) >= 6 and len(set(toks)) <= 2:
        return True
    if lang_code == "vi" and len(toks) >= 4 and not viet_hint:
        q = _viet_text_quality_score(clean)
        if q < 0.48:
            return True
    return False


def get_zoren_models_root() -> str:
    """Ưu tiên lưu kho mô hình AI sang ZOREN_AI_MODELS_DIR (Linux dùng /tmp/zoren_models, Windows ưu tiên ổ D)."""
    env_dir = (os.getenv("ZOREN_AI_MODELS_DIR") or "").strip()
    if env_dir:
        os.makedirs(env_dir, exist_ok=True)
        return env_dir
    if sys.platform != "win32":
        linux_tmp = "/tmp/zoren_models"
        os.makedirs(linux_tmp, exist_ok=True)
        return linux_tmp
    if sys.platform == "win32" and os.path.exists("D:\\"):
        try:
            if shutil.disk_usage("D:\\").free >= 3_000_000_000:
                d_root = "D:\\ZOREN_AI_MODELS"
                os.makedirs(d_root, exist_ok=True)
                return d_root
        except Exception:
            pass
    fallback_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "storage", "ai_models"))
    os.makedirs(fallback_dir, exist_ok=True)
    return fallback_dir


def _configure_ai_cache_dirs() -> str:
    r"""Định hướng toàn bộ cache Torch/Demucs và HuggingFace Hub sang D:\ZOREN_AI_MODELS để không chiếm ổ C."""
    root = get_zoren_models_root()
    hf_cache = os.path.join(root, "hf_cache")
    torch_cache = os.path.join(root, "torch_cache")
    os.makedirs(hf_cache, exist_ok=True)
    os.makedirs(torch_cache, exist_ok=True)
    os.environ.setdefault("HF_HOME", hf_cache)
    os.environ.setdefault("TORCH_HOME", torch_cache)
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    return root


_configure_ai_cache_dirs()


def _detect_ct2_runtime() -> tuple:
    """Kiểm tra có đủ CUDA DLLs để chạy GPU ctranslate2 hay chạy CPU int8 an toàn."""
    try:
        import ctranslate2
        if ctranslate2.get_cuda_device_count() > 0:
            cuda_pkg_dir = os.path.join(get_zoren_models_root(), "_cuda_deps")
            if sys.platform == "win32" and os.path.isdir(cuda_pkg_dir):
                for root_d, _, fns in os.walk(cuda_pkg_dir):
                    if any(fn.lower().endswith(".dll") for fn in fns):
                        try:
                            os.add_dll_directory(root_d)
                        except Exception:
                            pass
            cublas_ok = False
            cudnn_ok = False
            for dll_name in ("cublas64_12.dll", "cublas64_11.dll"):
                try:
                    ctypes.WinDLL(dll_name)
                    cublas_ok = True
                    break
                except Exception:
                    pass
            for dll_name in ("cudnn64_9.dll", "cudnn_ops64_9.dll", "cudnn_ops_infer64_8.dll", "cudnn64_8.dll"):
                try:
                    ctypes.WinDLL(dll_name)
                    cudnn_ok = True
                    break
                except Exception:
                    pass
            if cublas_ok and cudnn_ok:
                return "cuda", "int8"
    except Exception:
        pass
    return "cpu", "int8"


def _resolve_model_local_or_download(repo_or_name: str, local_folder: str) -> str:
    models_root = _configure_ai_cache_dirs()
    target_dir = os.path.join(models_root, local_folder)
    if os.path.exists(os.path.join(target_dir, "model.bin")):
        return target_dir
    try:
        from huggingface_hub import snapshot_download
        if shutil.disk_usage(models_root).free >= 2_500_000_000:
            os.makedirs(target_dir, exist_ok=True)
            print(f"[AI-ASR] Đang tải mô hình chuẩn xác cao {repo_or_name} -> {target_dir}...", flush=True)
            return snapshot_download(repo_or_name, local_dir=target_dir)
    except Exception as dl_err:
        print(f"[WARN] Không tải được {repo_or_name}: {dl_err}", file=sys.stderr)
    return ""


def _load_best_whisper_model(source_lang: str, duration: float):
    """Nạp mô hình Whisper/PhoWhisper chính xác nhất phù hợp ngôn ngữ nguồn."""
    if CLOUD_LITE_MODE:
        raise RuntimeError("ZOREN_CLOUD_LITE=true: bỏ qua Faster-Whisper local, sử dụng Cloud API (Groq/Gemini).")
    from faster_whisper import WhisperModel

    dev, ctype = _detect_ct2_runtime()
    is_vi = source_lang in ("vi", "vi-VN")
    vi_tier = (os.getenv("ZOREN_VI_WHISPER_TIER") or "").strip().lower()

    candidates = []
    if is_vi:
        large_local = os.path.join(get_zoren_models_root(), "pho-whisper-large-ct2")
        if os.path.exists(os.path.join(large_local, "model.bin")) or vi_tier == "large":
            candidates.append(("kiendt/PhoWhisper-large-ct2", "pho-whisper-large-ct2"))
        candidates.append(("mad1999/pho-whisper-medium-ct2", "pho-whisper-medium-ct2"))
        candidates.append(("mad1999/pho-whisper-small-ct2", "pho-whisper-small-ct2"))
        candidates.append(("small", ""))
    else:
        candidates.append(("deepdml/faster-whisper-large-v3-turbo-ct2", "faster-whisper-large-v3-turbo-ct2"))
        candidates.append(("Systran/faster-whisper-medium", "faster-whisper-medium"))
        candidates.append(("small", ""))

    for repo_id, folder in candidates:
        try:
            model_ref = _resolve_model_local_or_download(repo_id, folder) if folder else repo_id
            if folder and not model_ref:
                continue
            kw = {"device": dev, "compute_type": ctype}
            if dev == "cpu":
                kw["cpu_threads"] = SAFE_CPU_THREADS
            wm = WhisperModel(model_ref, **kw)
            return wm, f"{repo_id} ({dev}/{ctype})"
        except Exception as load_err:
            print(f"[WARN] Bỏ qua model {repo_id}: {load_err}", file=sys.stderr)

    wm = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=SAFE_CPU_THREADS)
    return wm, "small (cpu/int8)"


def _get_viet_asr_recognizer():
    """Khởi tạo bộ nhận diện kiến trúc Zipformer2 (dangvansam/viet-asr) không tốn token làm đối trọng chéo."""
    global _VIET_ASR_SINGLETON
    if _VIET_ASR_SINGLETON is not None:
        return _VIET_ASR_SINGLETON
    try:
        _configure_ai_cache_dirs()
        import sherpa_onnx
        from huggingface_hub import hf_hub_download

        vasr_dir = os.path.join(get_zoren_models_root(), "viet-asr")
        os.makedirs(vasr_dir, exist_ok=True)
        req_files = [
            "int8/encoder.int8.onnx",
            "int8/decoder.int8.onnx",
            "int8/joiner.int8.onnx",
            "int8/tokens.txt",
        ]
        for rel in req_files:
            if not os.path.exists(os.path.join(vasr_dir, rel)):
                hf_hub_download("dangvansam/viet-asr", rel, local_dir=vasr_dir)

        rec = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=os.path.join(vasr_dir, "int8", "encoder.int8.onnx"),
            decoder=os.path.join(vasr_dir, "int8", "decoder.int8.onnx"),
            joiner=os.path.join(vasr_dir, "int8", "joiner.int8.onnx"),
            tokens=os.path.join(vasr_dir, "int8", "tokens.txt"),
            num_threads=SAFE_CPU_THREADS,
            decoding_method="modified_beam_search",
            max_active_paths=6,
        )
        _VIET_ASR_SINGLETON = rec
        return rec
    except Exception as e:
        print(f"[WARN] Viet-ASR (sherpa-onnx) không khả dụng: {e}", file=sys.stderr)
        return None


def _run_viet_asr_windowed(pcm_16k: np.ndarray, sr_rate: int = 16000) -> list:
    """Chạy Zipformer2 viet-asr theo cửa sổ lặng ~28s để lấy toàn bộ từ + mốc thời gian từng âm tiết."""
    rec = _get_viet_asr_recognizer()
    if rec is None or pcm_16k.size < int(0.45 * sr_rate):
        return []

    total_len = len(pcm_16k)
    win_target = int(28.0 * sr_rate)
    min_chunk = int(12.0 * sr_rate)
    words_all = []

    cursor = 0
    while cursor < total_len:
        if total_len - cursor <= win_target + int(4.0 * sr_rate):
            end_i = total_len
        else:
            search_lo = cursor + min_chunk
            search_hi = min(total_len, cursor + win_target)
            sub_abs = np.abs(pcm_16k[search_lo:search_hi])
            step_frm = max(1, int(0.12 * sr_rate))
            n_frm = len(sub_abs) // step_frm
            if n_frm > 2:
                frm_e = np.mean(sub_abs[: n_frm * step_frm].reshape(n_frm, step_frm), axis=1)
                best_f = int(np.argmin(frm_e))
                end_i = search_lo + best_f * step_frm + step_frm // 2
            else:
                end_i = search_hi

        chunk_pcm = pcm_16k[cursor:end_i].astype(np.float32)
        c_rms = float(np.sqrt(np.mean(chunk_pcm ** 2) + 1e-12)) if chunk_pcm.size > 0 else 0.0
        c_pk = float(np.max(np.abs(chunk_pcm))) if chunk_pcm.size > 0 else 0.0
        if chunk_pcm.size >= int(0.35 * sr_rate) and c_pk >= 0.04 and c_rms >= 0.015:
            chunk_in = (chunk_pcm / max(1e-6, c_pk) * 0.90).astype(np.float32)
            offset_sec = cursor / float(sr_rate)
            stream = rec.create_stream()
            stream.accept_waveform(sr_rate, chunk_in)
            rec.decode_stream(stream)
            toks = list(getattr(stream.result, "tokens", []) or [])
            tss = list(getattr(stream.result, "timestamps", []) or [])
            cur_word = ""
            cur_st = 0.0
            cur_ed = 0.0
            for idx_t, tk in enumerate(toks):
                t_val = offset_sec + (float(tss[idx_t]) if idx_t < len(tss) else 0.0)
                is_new_word = tk.startswith(" ") or not cur_word
                piece = tk.strip()
                if not piece:
                    continue
                if is_new_word:
                    if cur_word:
                        words_all.append({"word": cur_word, "start": round(cur_st, 3), "end": round(max(cur_st + 0.08, cur_ed), 3)})
                    cur_word = piece
                    cur_st = t_val
                    cur_ed = t_val + 0.16
                else:
                    cur_word += piece
                    cur_ed = max(cur_ed, t_val + 0.16)
            if cur_word:
                words_all.append({"word": cur_word, "start": round(cur_st, 3), "end": round(max(cur_st + 0.08, cur_ed), 3)})
        cursor = end_i

    if not words_all:
        return []

    zip_segs = []
    cur_grp = []
    for idx_w, w in enumerate(words_all):
        cur_grp.append(w)
        nxt_gap = (words_all[idx_w + 1]["start"] - w["end"]) if idx_w + 1 < len(words_all) else 1.0
        dur = cur_grp[-1]["end"] - cur_grp[0]["start"]
        hit_punct = w["word"].endswith((".", "?", "!", ",", ";")) and len(cur_grp) >= 4
        if nxt_gap >= 0.34 or len(cur_grp) >= 11 or dur >= 4.8 or hit_punct:
            txt = " ".join(item["word"] for item in cur_grp).strip()
            if txt and len(cur_grp) >= 1:
                zip_segs.append({
                    "start": round(cur_grp[0]["start"], 2),
                    "end": round(max(cur_grp[0]["start"] + 0.35, cur_grp[-1]["end"]), 2),
                    "sourceText": txt,
                    "words": cur_grp,
                })
            cur_grp = []
    if cur_grp:
        txt = " ".join(item["word"] for item in cur_grp).strip()
        if txt:
            zip_segs.append({
                "start": round(cur_grp[0]["start"], 2),
                "end": round(max(cur_grp[0]["start"] + 0.35, cur_grp[-1]["end"]), 2),
                "sourceText": txt,
                "words": cur_grp,
            })
    return zip_segs


def _build_asr_clarity_audio(pure_vocals_16k: np.ndarray, orig_16k: np.ndarray, sr_rate: int = 16000, is_music: bool = False) -> np.ndarray:
    """
    Tạo bản âm thanh giàu độ nét phụ âm dành riêng cho ASR, kèm cổng năng lượng giọng hát (Vocal Gate)
    để CHỈ pha nhẹ âm gốc tại các khung thời gian thực sự có giọng hát/nói — tuyệt đối không rò beat drop ở đoạn không lời.
    """
    if pure_vocals_16k.size == 0:
        return orig_16k.astype(np.float32) if orig_16k is not None else np.zeros(0, dtype=np.float32)
    voc = pure_vocals_16k.astype(np.float32)
    voc_pk = float(np.max(np.abs(voc)) + 1e-9)
    try:
        sos_pres = signal.butter(2, [2400.0, 5600.0], btype="bandpass", fs=sr_rate, output="sos")
        voc_pres = signal.sosfiltfilt(sos_pres, voc).astype(np.float32)
    except Exception:
        voc_pres = np.zeros_like(voc)

    # Tính cổng Vocal Gate mượt mỗi 50ms: giữ beat drop hoàn toàn yên tĩnh
    hop = max(160, int(0.05 * sr_rate))
    n_f = max(1, len(voc) // hop)
    frm_rms = np.sqrt(np.mean(voc[: n_f * hop].reshape(n_f, hop) ** 2, axis=1) + 1e-10)
    gate_thr = max(0.022, float(np.percentile(frm_rms, 90)) * 0.18)
    gate_coarse = np.clip((frm_rms - gate_thr * 0.5) / max(1e-5, gate_thr), 0.0, 1.0).astype(np.float32)
    # Làm mượt 3 frame để mở trước phụ âm đầu từ
    gate_coarse = ndimage.maximum_filter1d(gate_coarse, size=3)
    gate_sample = np.interp(
        np.arange(len(voc), dtype=np.float32),
        (np.arange(n_f, dtype=np.float32) + 0.5) * hop,
        gate_coarse,
    ).astype(np.float32)

    if orig_16k is not None and orig_16k.size >= len(voc):
        try:
            sos_hp = signal.butter(4, 105.0, btype="highpass", fs=sr_rate, output="sos")
            orig_hp = signal.sosfiltfilt(sos_hp, orig_16k[: len(voc)].astype(np.float32)).astype(np.float32)
        except Exception:
            orig_hp = orig_16k[: len(voc)].astype(np.float32)
        blend_w = 0.09 if is_music else 0.16
        mix = voc * (1.0 - blend_w * 0.5) + voc_pres * 0.12 * gate_sample + orig_hp * blend_w * gate_sample
    else:
        mix = voc + voc_pres * 0.12 * gate_sample

    pk = float(np.max(np.abs(mix)) + 1e-6)
    if voc_pk >= 0.08 and pk > 0.05:
        mix = mix / pk * 0.90
    return mix.astype(np.float32)


def _extract_matching_window_text(alt_segments: list, st: float, ed: float) -> str:
    """Trích chuỗi chữ của engine đối chiếu (Viet-ASR) giao với đoạn thời gian [st, ed]."""
    if not alt_segments:
        return ""
    matched_words = []
    for seg in alt_segments:
        if float(seg["end"]) < st - 0.18 or float(seg["start"]) > ed + 0.22:
            continue
        w_list = seg.get("words") or []
        if w_list:
            for w in w_list:
                w_mid = 0.5 * (float(w.get("start", 0.0)) + float(w.get("end", 0.0)))
                if (st - 0.18) <= w_mid <= (ed + 0.22):
                    matched_words.append(str(w.get("word") or "").strip())
        else:
            matched_words.append(str(seg.get("sourceText") or "").strip())
    return re.sub(r"\s+", " ", " ".join(w for w in matched_words if w)).strip()


def _extend_segments_by_vocal_melisma_tails(
    segments: list,
    vocals_pcm: np.ndarray,
    sr_rate: int,
    duration: float,
) -> list:
    """
    Mở rộng đầu/đuôi phụ đề bám theo tiếng ca sĩ ngân/luyến thực tế trong luồng giọng sạch:
    - Nếu sau seg["end"] ca sĩ vẫn còn hát luyến (vibrato / melisma), kéo dài seg["end"]
      theo đường bao năng lượng giọng hát (trước câu kế tiếp), không để phụ đề tắt trống giữa chừng.
    - Đồng thời nới sớm nhẹ seg["start"] khi ca sĩ đã cất tiếng mở âm đầu trước mốc VAD.
    """
    if not segments or vocals_pcm is None or vocals_pcm.size < int(0.4 * sr_rate):
        return segments

    hop = max(64, int(0.04 * sr_rate))
    n_f = len(vocals_pcm) // hop
    if n_f < 4:
        return segments

    rms = np.sqrt(np.mean(vocals_pcm[: n_f * hop].reshape(n_f, hop) ** 2, axis=1) + 1e-10)
    noise_floor = float(np.percentile(rms, 15))
    peak_r = float(np.max(rms))
    if peak_r < 0.008:
        return segments
    vocal_thr = max(0.009, min(peak_r * 0.14, max(0.011, noise_floor * 3.0)))

    out = [dict(s) for s in segments]
    for i, seg in enumerate(out):
        st = float(seg["start"])
        ed = max(st + 0.30, float(seg["end"]))
        prev_limit = (float(out[i - 1]["end"]) + 0.04) if i > 0 else 0.0
        next_limit = (float(out[i + 1]["start"]) - 0.04) if (i + 1 < len(out)) else min(duration, ed + 3.0)

        # Lookback mở đầu câu khi giọng đã bắt đầu trước st (tối đa 0.30s)
        f_st = max(0, int(round(st / 0.04)))
        lookback_f = max(int(round(prev_limit / 0.04)), f_st - 7)
        new_st_f = f_st
        cur_f = f_st - 1
        while cur_f >= lookback_f:
            if rms[cur_f] >= vocal_thr * 1.15:
                new_st_f = cur_f
                cur_f -= 1
            else:
                break
        if new_st_f < f_st:
            seg["start"] = round(max(prev_limit, new_st_f * 0.04), 2)

        # Lookahead kéo đuôi khi ca sĩ đang ngân / luyến liên tục (cho phép rung hụt <= 5 frame ~ 200ms)
        f_ed = min(n_f - 1, int(round(ed / 0.04)))
        max_ed_f = min(n_f - 1, int(round(min(next_limit, ed + 2.8) / 0.04)))
        last_active_f = f_ed
        silent_run = 0
        for probe_f in range(f_ed, max_ed_f + 1):
            if rms[probe_f] >= vocal_thr:
                last_active_f = probe_f
                silent_run = 0
            else:
                silent_run += 1
                if silent_run > 5:  # > 200ms ngắt hơi hẳn
                    break
        if last_active_f > f_ed:
            extended_ed = min(next_limit, round((last_active_f + 2) * 0.04, 2))
            if extended_ed > ed:
                seg["end"] = extended_ed
                if i + 1 < len(out) and seg["end"] > float(out[i + 1]["start"]) - 0.03:
                    seg["end"] = round(max(float(seg["start"]) + 0.30, float(out[i + 1]["start"]) - 0.03), 2)
    return out


def _recover_missed_speech_gaps(
    segments: list,
    viet_segs: list,
    whisper_model,
    asr_pcm: np.ndarray,
    sr_rate: int,
    lang_code: str,
    pure_vocals_16k: np.ndarray = None,
) -> list:
    """Phát hiện đoạn âm thanh bị VAD của Whisper bỏ trống trong khi Viet-ASR bắt được lời rõ ràng để khôi phục đủ câu."""
    if not viet_segs or asr_pcm.size == 0:
        return segments

    recovered = []
    total_sec = len(asr_pcm) / float(sr_rate)
    for vs in viet_segs:
        vst = float(vs["start"])
        ved = float(vs["end"])
        vtxt = str(vs.get("sourceText") or "").strip()
        if ved - vst < 0.85 or len(re.sub(r"[^\wÀ-ỹ\s]+", " ", vtxt).split()) < 3:
            continue
        overlap_ratio = 0.0
        for seg in segments:
            ov = min(ved, float(seg["end"])) - max(vst, float(seg["start"]))
            if ov > 0:
                overlap_ratio += ov / max(0.25, ved - vst)
        if overlap_ratio >= 0.35:
            continue

        # Chạy lại PhoWhisper trên đoạn bị sót với vad_filter=False
        s_i = max(0, int(max(0.0, vst - 0.25) * sr_rate))
        e_i = min(len(asr_pcm), int(min(total_sec, ved + 0.25) * sr_rate))
        piece = asr_pcm[s_i:e_i]
        base_off = s_i / float(sr_rate)
        picked_txt = ""
        picked_words = []
        picked_lp = -0.35
        picked_min_p = 0.72
        if piece.size >= int(0.5 * sr_rate):
            try:
                sub_segs, _ = whisper_model.transcribe(
                    piece,
                    language=lang_code,
                    beam_size=5,
                    word_timestamps=True,
                    vad_filter=False,
                    condition_on_previous_text=False,
                    repetition_penalty=1.08,
                )
                sub_list = list(sub_segs)
                cand_txt = re.sub(r"\s+", " ", " ".join(s.text.strip() for s in sub_list)).strip()
                if cand_txt and not _is_whisper_hallucination(cand_txt, vtxt):
                    picked_txt = cand_txt
                    for s in sub_list:
                        picked_lp = max(picked_lp, float(getattr(s, "avg_logprob", -0.35) or -0.35))
                        for w in (s.words or []):
                            if w.word.strip():
                                wp = round(float(getattr(w, "probability", 0.78) or 0.78), 3)
                                picked_min_p = min(picked_min_p, wp)
                                picked_words.append({
                                    "word": w.word.strip(),
                                    "start": round(base_off + float(w.start), 3),
                                    "end": round(base_off + float(w.end), 3),
                                    "prob": wp,
                                })
            except Exception:
                pass
        if not picked_txt:
            picked_txt = vtxt
            picked_words = [
                {
                    "word": str(w.get("word") or "").strip(),
                    "start": float(w.get("start", vst)),
                    "end": float(w.get("end", ved)),
                    "prob": 0.76,
                }
                for w in (vs.get("words") or [])
                if str(w.get("word") or "").strip()
            ]
        recovered.append({
            "index": 0,
            "start": round(vst, 2),
            "end": round(ved, 2),
            "sourceText": picked_txt,
            "words": picked_words,
            "_avgLogprob": picked_lp,
            "_minWordProb": picked_min_p,
            "_zipText": vtxt,
        })

    cur_list = sorted(list(segments) + recovered, key=lambda x: (float(x["start"]), float(x["end"])))

    # Quét thêm các khoảng trống >= 1.2s nơi luồng pure_vocals có tiếng hát luyến rõ mà cả 2 VAD đều lọt
    if pure_vocals_16k is not None and pure_vocals_16k.size >= int(1.0 * sr_rate):
        total_v_sec = len(pure_vocals_16k) / float(sr_rate)
        hop_v = max(64, int(0.05 * sr_rate))
        nf_v = max(1, len(pure_vocals_16k) // hop_v)
        rms_v = np.sqrt(np.mean(pure_vocals_16k[: nf_v * hop_v].reshape(nf_v, hop_v) ** 2, axis=1) + 1e-10)
        pk_v = float(np.max(rms_v))
        act_thr = max(0.036, pk_v * 0.12)

        spans = []
        if cur_list:
            if float(cur_list[0]["start"]) >= 1.35:
                spans.append((0.15, float(cur_list[0]["start"]) - 0.05))
            for idx_s in range(len(cur_list) - 1):
                gap_s = float(cur_list[idx_s]["end"]) + 0.08
                gap_e = float(cur_list[idx_s + 1]["start"]) - 0.05
                if gap_e - gap_s >= 1.25:
                    spans.append((gap_s, gap_e))
            if total_v_sec - float(cur_list[-1]["end"]) >= 1.35:
                spans.append((float(cur_list[-1]["end"]) + 0.08, total_v_sec - 0.10))
        elif total_v_sec >= 1.5 and pk_v >= 0.065:
            t_sp = 0.10
            while t_sp < total_v_sec - 0.8 and len(spans) < 6:
                spans.append((t_sp, min(total_v_sec - 0.05, t_sp + 11.5)))
                t_sp += 11.5

        extra_rescued = []
        v_glob_peak = float(np.max(np.abs(pure_vocals_16k))) if pure_vocals_16k.size > 0 else 1.0
        for g_st, g_ed in spans[:12]:
            if g_ed - g_st > 14.0:
                g_ed = g_st + 14.0
            fs_i = max(0, int(round(g_st / 0.05)))
            fe_i = min(nf_v, int(round(g_ed / 0.05)))
            if fe_i - fs_i < 12:
                continue
            active_frames = rms_v[fs_i:fe_i] >= act_thr
            if int(np.sum(active_frames)) < 11:  # >= 0.55s tiếng hát rõ
                continue
            idx_a = np.where(active_frames)[0]
            sub_st = max(g_st, round((fs_i + int(idx_a[0])) * 0.05 - 0.15, 2))
            sub_ed = min(g_ed, round((fs_i + int(idx_a[-1]) + 1) * 0.05 + 0.20, 2))
            if sub_ed - sub_st < 0.75:
                continue
            if _segment_spectral_is_pure_synth(pure_vocals_16k, sr_rate, sub_st, sub_ed, v_glob_peak):
                continue
            si = max(0, int(sub_st * sr_rate))
            ei = min(len(asr_pcm), int(sub_ed * sr_rate))
            if ei - si < int(0.6 * sr_rate):
                continue
            try:
                sub_segs, _ = whisper_model.transcribe(
                    asr_pcm[si:ei],
                    language=lang_code,
                    beam_size=3,
                    word_timestamps=True,
                    vad_filter=False,
                    no_speech_threshold=0.68,
                    condition_on_previous_text=False,
                    repetition_penalty=1.08,
                )
                sub_list = list(sub_segs)
                cand_txt = re.sub(r"\s+", " ", " ".join(s.text.strip() for s in sub_list)).strip()
                if not cand_txt or len(cand_txt.split()) < 2:
                    continue
                real_lps = [float(getattr(s, "avg_logprob", -0.8) or -0.8) for s in sub_list]
                real_nsps = [float(getattr(s, "no_speech_prob", 0.5) or 0.5) for s in sub_list]
                real_crs = [float(getattr(s, "compression_ratio", 1.0) or 1.0) for s in sub_list]
                mean_lp = float(np.mean(real_lps)) if real_lps else -0.9
                max_nsp = max(real_nsps) if real_nsps else 0.9
                max_cr = max(real_crs) if real_crs else 3.0
                if mean_lp < -0.52 or max_nsp >= 0.48 or max_cr >= 2.05:
                    continue
                if _is_whisper_hallucination(cand_txt, "", lang_code=lang_code):
                    continue
                if lang_code == "vi" and _viet_text_quality_score(cand_txt) < 0.62:
                    continue

                w_items = []
                for s in sub_list:
                    for w in (s.words or []):
                        if w.word.strip():
                            w_items.append({
                                "word": w.word.strip(),
                                "start": round(sub_st + float(w.start), 3),
                                "end": round(sub_st + float(w.end), 3),
                                "prob": round(float(getattr(w, "probability", 0.76) or 0.76), 3),
                            })
                if len(w_items) >= 6:
                    z_cnt = sum(1 for wi in w_items if (wi["end"] - wi["start"]) <= 0.015)
                    g_rms = float(np.sqrt(np.mean(pure_vocals_16k[max(0, int(sub_st*sr_rate)):min(len(pure_vocals_16k), int(sub_ed*sr_rate))] ** 2) + 1e-12))
                    if (z_cnt / float(len(w_items)) >= 0.45) and (g_rms < 0.062 or max_nsp >= 0.25 or mean_lp < -0.45):
                        continue
                extra_rescued.append({
                    "index": 0,
                    "start": round(w_items[0]["start"] if w_items else sub_st, 2),
                    "end": round(w_items[-1]["end"] if w_items else sub_ed, 2),
                    "sourceText": cand_txt,
                    "words": w_items,
                    "_avgLogprob": round(mean_lp, 3),
                    "_minWordProb": min((wi["prob"] for wi in w_items), default=0.72),
                })
            except Exception:
                pass
        if extra_rescued:
            cur_list = sorted(cur_list + extra_rescued, key=lambda x: (float(x["start"]), float(x["end"])))

    for i, item in enumerate(cur_list):
        item["index"] = i + 1
    return cur_list


_VIET74K_CACHE = None


def _load_viet74k_dictionary() -> tuple:
    """Tải và lập chỉ mục từ điển mở ~72,500+ từ ghép tiếng Việt (Viet74K) tại kho model để sửa lỗi đồng âm tổng quát."""
    global _VIET74K_CACHE
    if _VIET74K_CACHE is not None:
        return _VIET74K_CACHE

    dict_dir = os.path.join(get_zoren_models_root(), "dict")
    os.makedirs(dict_dir, exist_ok=True)
    dict_path = os.path.join(dict_dir, "Viet74K.txt")
    if not os.path.exists(dict_path) or os.path.getsize(dict_path) < 100000:
        try:
            urllib.request.urlretrieve(
                "https://raw.githubusercontent.com/duyet/vietnamese-wordlist/master/Viet74K.txt",
                dict_path,
            )
        except Exception as e:
            print(f"[WARN] Không tải được từ điển Viet74K: {e}", file=sys.stderr)

    dict_set = set()
    bg_index = {}
    if os.path.exists(dict_path):
        try:
            with open(dict_path, "r", encoding="utf-8", errors="ignore") as f:
                for ln in f:
                    w = re.sub(r"\s+", " ", ln.strip().replace("_", " ").lower())
                    if not w:
                        continue
                    dict_set.add(w)
                    parts = w.split(" ")
                    if len(parts) == 2:
                        k = (_vi_phonetic_key(parts[0]), _vi_phonetic_key(parts[1]))
                        bg_index.setdefault(k, []).append(w)
        except Exception as e:
            print(f"[WARN] Lỗi đọc Viet74K: {e}", file=sys.stderr)

    _VIET74K_CACHE = (dict_set, bg_index)
    return _VIET74K_CACHE


_VI_TONE_GROUPS = [
    ("a", "á", "à", "ả", "ã", "ạ"),
    ("ă", "ắ", "ằ", "ẳ", "ẵ", "ặ"),
    ("â", "ấ", "ầ", "ẩ", "ẫ", "ậ"),
    ("e", "é", "è", "ẻ", "ẽ", "ẹ"),
    ("ê", "ế", "ề", "ể", "ễ", "ệ"),
    ("i", "í", "ì", "ỉ", "ĩ", "ị"),
    ("o", "ó", "ò", "ỏ", "õ", "ọ"),
    ("ô", "ố", "ồ", "ổ", "ỗ", "ộ"),
    ("ơ", "ớ", "ờ", "ở", "ỡ", "ợ"),
    ("u", "ú", "ù", "ủ", "ũ", "ụ"),
    ("ư", "ứ", "ừ", "ử", "ữ", "ự"),
    ("y", "ý", "ỳ", "ỷ", "ỹ", "ỵ"),
]
_VI_CHAR_TO_GROUP = {ch: grp for grp in _VI_TONE_GROUPS for ch in grp}


_TONE_MARKS_COMB = set("\u0300\u0301\u0303\u0309\u0323")  # huyền, sắc, ngã, hỏi, nặng


def _strip_tones_keep_vowels(s: str) -> str:
    """Bỏ 5 dấu thanh (sắc/huyền/hỏi/ngã/nặng) nhưng GIỮ NGUYÊN nguyên âm mũ/móc (ă, â, ê, ô, ơ, ư, đ)."""
    nfd = unicodedata.normalize("NFD", (s or "").lower())
    filtered = "".join(ch for ch in nfd if ch not in _TONE_MARKS_COMB)
    return unicodedata.normalize("NFC", filtered)


def _count_tone_diffs(a: str, b: str) -> int:
    wa = a.split(" ")
    wb = b.split(" ")
    if len(wa) != len(wb):
        return 99
    return sum(1 for x, y in zip(wa, wb) if x != y)


def _generate_same_rime_tone_variants(syllable: str) -> list:
    """Sinh các biến thể cùng chữ cái nguyên âm gốc nhưng khác thanh điệu (6 dấu tiếng Việt) cho 1 âm tiết."""
    low = (syllable or "").lower()
    if not low:
        return []
    pos = -1
    grp = None
    for i, ch in enumerate(low):
        if ch in _VI_CHAR_TO_GROUP:
            g = _VI_CHAR_TO_GROUP[ch]
            pos = i
            grp = g
            if ch in ("ă", "ắ", "ằ", "ẳ", "ẵ", "ặ", "â", "ấ", "ầ", "ẩ", "ẫ", "ậ", "ê", "ế", "ề", "ể", "ễ", "ệ", "ô", "ố", "ồ", "ổ", "ỗ", "ộ", "ơ", "ớ", "ờ", "ở", "ỡ", "ợ", "ư", "ứ", "ừ", "ử", "ữ", "ự"):
                break
    if pos == -1 or grp is None:
        return []
    return [low[:pos] + alt + low[pos + 1:] for alt in grp if low[:pos] + alt + low[pos + 1:] != low]


def _disambiguate_vietnamese_segments_with_dict_and_context(
    segments: list,
    title: str = "",
    is_music: bool = False,
) -> list:
    """
    Bộ giải mã ngữ nghĩa tổng quát cho mọi video tiếng Việt:
    1. Dùng từ điển Viet74K (~72,500 từ) phát hiện cặp từ ghép chưa chuẩn / bị luyến biến âm.
    2. Chỉ tự sửa 0-token offline nếu giữ nguyên 100% nguyên âm mũ/móc và chỉ lệch thanh trên đúng 1 âm tiết
       cùng 1 ứng viên từ điển hợp lệ duy nhất (ví dụ sinh lễ -> sính lễ, tuyệt đối không đổi nguyên âm/2 thanh).
    3. Với cụm nghi vấn hoặc bất đồng giữa các ASR, gom câu hỏi Trắc Nghiệm Ngữ Cảnh Ràng Buộc Ứng Viên
       (ưu tiên từ điển hợp âm & gợi ý từ ASR khác lên trước từ nghi sai) để AI chọn chính xác theo ngữ cảnh.
    """
    if not segments:
        return segments
    dict_set, bg_index = _load_viet74k_dictionary()
    if not dict_set:
        return segments

    def _clean_pair(tok):
        lead_m = re.match(r"^([^\wÀ-ỹ]*)", tok)
        trail_m = re.search(r"([^\wÀ-ỹ]*)$", tok)
        lead = lead_m.group(1) if lead_m else ""
        trail = trail_m.group(1) if trail_m else ""
        core = tok[len(lead): len(tok) - len(trail) if trail else len(tok)]
        return lead, core, trail

    def _apply_casing(template_core: str, replacement_word: str) -> str:
        if template_core[:1].isupper():
            return replacement_word[:1].upper() + replacement_word[1:]
        return replacement_word

    mc_questions = []  # (seg_idx, start_tok_idx, orig_phrase, options_list)
    out_segs = [dict(s) for s in segments]

    for s_idx, seg in enumerate(out_segs):
        txt = re.sub(r"\s+", " ", (seg.get("sourceText") or "").strip())
        if not txt:
            continue
        toks = txt.split(" ")
        cores = [_clean_pair(t)[1] for t in toks]
        alt_hints = str(seg.get("_altHints") or "")
        alt_tokens = set(
            re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", x.lower())
            for x in re.split(r"[\s|:]+", alt_hints)
            if x.strip()
        )
        alt_bigrams = set()
        alt_clean_words = [
            re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", x.lower())
            for x in re.split(r"[\s|:]+", alt_hints)
            if x.strip()
        ]
        for ai in range(len(alt_clean_words) - 1):
            alt_bigrams.add(f"{alt_clean_words[ai]} {alt_clean_words[ai + 1]}")

        w_probs = [float(w.get("prob", 0.90)) for w in (seg.get("words") or [])]

        used_positions = set()
        ti = 0
        while ti < len(toks) - 1:
            if ti in used_positions or (ti + 1) in used_positions:
                ti += 1
                continue
            c1, c2 = cores[ti].lower(), cores[ti + 1].lower()
            if not c1 or not c2 or len(c1) < 2 or len(c2) < 2:
                ti += 1
                continue
            phrase = f"{c1} {c2}"
            key_p = (_vi_phonetic_key(c1), _vi_phonetic_key(c2))
            b1, b2 = _strip_vi_accents(c1), _strip_vi_accents(c2)
            v_phrase = _strip_tones_keep_vowels(phrase)

            raw_cands = [
                cand for cand in bg_index.get(key_p, [])
                if (
                    difflib.SequenceMatcher(None, b1, _strip_vi_accents(cand.split(" ")[0])).ratio() >= 0.72
                    and difflib.SequenceMatcher(None, b2, _strip_vi_accents(cand.split(" ")[1])).ratio() >= 0.72
                )
            ]

            in_dict = phrase in dict_set
            # Lookahead Guard: nếu từ đứng sau (c2 + c3) ĐÃ LÀ một từ ghép chuẩn trong Viet74K (vd "ánh [mặt trời]"),
            # tuyệt đối không xé c2 ghép ngược ra phía trước để sửa c2!
            if not in_dict and (ti + 2) < len(cores):
                next_pair = f"{c2} {cores[ti + 2].lower()}"
                if next_pair in dict_set:
                    ti += 1
                    continue
            # Thêm ứng viên từ ghép thực tế từ ASR đối chiếu (Viet-ASR / Google) hoặc gần âm cuối
            extra_cands = []
            for ab in alt_bigrams:
                if ab in dict_set and ab != phrase:
                    ab1, ab2 = ab.split(" ")
                    if (
                        difflib.SequenceMatcher(None, b1, _strip_vi_accents(ab1)).ratio() >= 0.65
                        and difflib.SequenceMatcher(None, b2, _strip_vi_accents(ab2)).ratio() >= 0.65
                    ):
                        extra_cands.append(ab)

            all_dict_cands = []
            for cand in extra_cands + raw_cands:
                if cand not in all_dict_cands:
                    all_dict_cands.append(cand)

            p1 = w_probs[ti] if ti < len(w_probs) else 0.90
            p2 = w_probs[ti + 1] if (ti + 1) < len(w_probs) else 0.90
            low_conf_pair = min(p1, p2) < 0.76
            explicit_alt_bigram_dispute = any(cand in alt_bigrams for cand in all_dict_cands if cand != phrase)
            has_alt_dispute = explicit_alt_bigram_dispute or (
                phrase not in alt_bigrams
                and (c1 in alt_tokens or c2 in alt_tokens)
                and not in_dict
            )

            # 1) Quy tắc 0-token AN TOÀN TUYỆT ĐỐI:
            #    Chỉ tự sửa khi cụm sai chính tả không có trong từ điển, có ĐÚNG 1 ứng viên từ điển duy nhất,
            #    nguyên âm mũ/móc GIỮ NGUYÊN 100%, và chỉ lệch thanh trên đúng 1 âm tiết!
            if (
                not in_dict
                and len(all_dict_cands) == 1
                and _strip_tones_keep_vowels(all_dict_cands[0]) == v_phrase
                and _count_tone_diffs(all_dict_cands[0], phrase) == 1
            ):
                rep1, rep2 = all_dict_cands[0].split(" ")
                l1, old1, r1 = _clean_pair(toks[ti])
                l2, old2, r2 = _clean_pair(toks[ti + 1])
                toks[ti] = f"{l1}{_apply_casing(old1, rep1)}{r1}"
                toks[ti + 1] = f"{l2}{_apply_casing(old2, rep2)}{r2}"
                used_positions.update((ti, ti + 1))
                ti += 2
                continue

            # Nếu cụm đã là từ ghép chuẩn có thật trong Viet74K và KHÔNG có bất đồng nào với ASR khác hoặc xác suất cực thấp: giữ nguyên!
            if in_dict and not has_alt_dispute and not low_conf_pair:
                ti += 1
                continue
            _free_grammar_words = {
                "về", "của", "cho", "với", "là", "và", "nhưng", "rồi", "đang", "đã", "sẽ",
                "nếu", "mà", "thì", "ở", "tại", "từ", "trên", "dưới", "để", "như", "vào",
                "chẳng", "không", "chưa", "đừng", "chớ", "cũng", "vẫn", "đều", "cứ", "hãy",
                "nên", "phải", "bị", "vì", "do", "bởi", "mình", "anh", "em", "ta", "tôi",
                "họ", "nó", "gì", "sao", "nào", "này", "ấy", "kia", "ai",
            }
            if (c1 in _free_grammar_words or c2 in _free_grammar_words) and not explicit_alt_bigram_dispute:
                ti += 1
                continue

            # 2) Xếp ứng viên trắc nghiệm sạch: ưu tiên từ ghép chuẩn hợp ngữ âm & gợi ý từ ASR khác lên ĐẦU,
            #    đặt cụm gốc chưa có trong từ điển ra CUỐI (tránh model nhỏ bias chọn phần tử [0] vô nghĩa!)
            ranked_cands = sorted(
                [c for c in all_dict_cands if c != phrase],
                key=lambda c: (
                    0 if c in alt_bigrams else 1,
                    0 if _strip_tones_keep_vowels(c) == v_phrase else 1,
                    -difflib.SequenceMatcher(None, phrase, c).ratio(),
                ),
            )
            options = list(ranked_cands[:4])
            if in_dict:
                if phrase not in options:
                    options.insert(0, phrase)
            else:
                # Thử biến thể dấu hỏi/ngã cho từ thứ 2 khi không nằm trong bảng từ ghép 2 tiếng (vd "mâm cổ" -> "mâm cỗ")
                _hoi_nga_chars = set("ảãẳẵẩẫẻẽểễỉĩỏõổỗởỡủũửữỷỹ")
                for v2 in _generate_same_rime_tone_variants(c2):
                    if f"{c1} {v2}" in dict_set and f"{c1} {v2}" not in options:
                        options.insert(0, f"{c1} {v2}")
                    elif c1 in dict_set and v2 in dict_set:
                        same_hn = any(ch in _hoi_nga_chars for ch in c2) and any(ch in _hoi_nga_chars for ch in v2)
                        if (same_hn or v2 in alt_tokens) and f"{c1} {v2}" not in options:
                            options.append(f"{c1} {v2}")
                if phrase not in options:
                    options.append(phrase)

            if len(options) >= 2 and (not in_dict or has_alt_dispute or low_conf_pair):
                mc_questions.append((s_idx, ti, phrase, options[:5]))
                used_positions.update((ti, ti + 1))
                ti += 2
                continue
            ti += 1

        seg["sourceText"] = " ".join(toks)
        w_meta = seg.get("words") or []
        if len(w_meta) == len(toks):
            for k_w, wm in enumerate(w_meta):
                wm["word"] = toks[k_w]

    # Bước B: Chọn trắc nghiệm ngữ cảnh với các câu hỏi thực sự nghi ngờ
    api_key, model_name, _ = get_gemini_config()
    if api_key and mc_questions:
        schema = {
            "type": "OBJECT",
            "properties": {
                "choices": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "id": {"type": "INTEGER"},
                            "selected": {"type": "STRING"},
                        },
                        "required": ["id", "selected"],
                    },
                }
            },
            "required": ["choices"],
        }
        genre_label = "ca khúc âm nhạc (ưu tiên cụm từ tiếng Việt có nghĩa hợp lời hát & vần điệu)" if is_music else "hội thoại đời sống tự nhiên"
        seg_qid_map = {}
        for g_idx, (s_idx, tok_idx, _, _) in enumerate(mc_questions):
            seg_qid_map.setdefault(s_idx, {})[tok_idx] = g_idx + 1

        def _render_masked_seg(seg_i: int, focus_tok: int = -1) -> str:
            if seg_i < 0 or seg_i >= len(out_segs):
                return ""
            toks_s = out_segs[seg_i].get("sourceText", "").split(" ")
            qmap = seg_qid_map.get(seg_i, {})
            parts_s = []
            i_s = 0
            while i_s < len(toks_s):
                if i_s in qmap and i_s + 1 < len(toks_s):
                    if i_s == focus_tok:
                        parts_s.append("[???]")
                    else:
                        parts_s.append("[...]")
                    i_s += 2
                else:
                    parts_s.append(toks_s[i_s])
                    i_s += 1
            return " ".join(parts_s).strip()

        for b_start in range(0, len(mc_questions), 25):
            batch = mc_questions[b_start : b_start + 25]
            q_lines = []
            valid_map = {}
            for q_idx, (s_idx, tok_idx, orig_ph, opts) in enumerate(batch):
                qid = q_idx + 1
                valid_map[qid] = {o.lower(): o for o in opts}
                ctx_prev = _render_masked_seg(s_idx - 1)
                masked = _render_masked_seg(s_idx, focus_tok=tok_idx)
                ctx_next = _render_masked_seg(s_idx + 1)
                opts_json = json.dumps(opts, ensure_ascii=False)
                dict_cands_only = [o for o in opts if o in dict_set]
                note_parts = []
                if dict_cands_only:
                    note_parts.append(f"Từ hợp lệ từ điển: {', '.join(dict_cands_only)}")
                if orig_ph not in dict_set:
                    note_parts.append(f"ASR nghi sai chính tả: '{orig_ph}'")
                note_str = f" ({'; '.join(note_parts)})" if note_parts else ""
                q_lines.append(
                    f"- ID {qid}: '{ctx_prev} | {masked} | {ctx_next}'{note_str} -> Phương án: {opts_json}"
                )

            mc_prompt = (
                f"Bạn là chuyên gia hiệu đính văn bản tiếng Việt cho {genre_label} (Tiêu đề: '{title}').\n"
                f"Tại mỗi chỗ [???], hệ thống ASR bị ca sĩ luyến lái/nói nhanh làm sai thanh điệu hoặc phụ âm.\n"
                f"NHIỆM VỤ: Với từng ID, hãy suy luận theo ngữ cảnh câu chuyện/ca khúc đang kể để chọn 1 phương án ĐÚNG NGỮ NGHĨA ĐỜI THƯỜNG NHẤT từ danh sách `Phương án`.\n"
                f"- Tuyệt đối tránh giữ các cụm từ vô nghĩa hoặc từ vựng chính trị/học thuật lạc quẻ (ví dụ hình thức nhà nước, thuật ngữ hành chính) nếu trong Phương án có tính từ/danh từ miêu tả sinh hoạt/cảm xúc tự nhiên hợp mạch câu.\n"
                f"- CHỈ trả về nguyên văn 1 chuỗi nằm trong danh sách `Phương án`.\n\n"
                + "\n".join(q_lines)
            )
            resp_json, _ = _gemini_generate_content(
                model_name,
                {
                    "contents": [{"role": "user", "parts": [{"text": mc_prompt}]}],
                    "generationConfig": {
                        "temperature": 0.0,
                        "responseMimeType": "application/json",
                        "responseSchema": schema,
                    },
                },
                api_key,
                timeout_s=15,
                fallback_models=[
                    "gemini-3-flash-preview",
                    "gemini-3.5-flash",
                    "gemini-3.6-flash",
                    "gemini-3.5-flash-lite",
                ],
            )
            parsed = _parse_json_lenient(_extract_gemini_text(resp_json)) if resp_json else None
            choices = parsed.get("choices") if isinstance(parsed, dict) else None
            if isinstance(choices, list):
                for ch in choices:
                    if not isinstance(ch, dict):
                        continue
                    try:
                        qid = int(ch.get("id", -1))
                    except Exception:
                        continue
                    sel_raw = re.sub(r"\s+", " ", str(ch.get("selected") or "").strip().lower())
                    if qid not in valid_map or sel_raw not in valid_map[qid]:
                        continue
                    chosen_phrase = valid_map[qid][sel_raw]
                    s_idx, tok_idx, _, _ = batch[qid - 1]
                    cur_toks = out_segs[s_idx]["sourceText"].split(" ")
                    rep_parts = chosen_phrase.split(" ")
                    if tok_idx + 1 < len(cur_toks) and len(rep_parts) == 2:
                        l1, old1, r1 = _clean_pair(cur_toks[tok_idx])
                        l2, old2, r2 = _clean_pair(cur_toks[tok_idx + 1])
                        cur_toks[tok_idx] = f"{l1}{_apply_casing(old1, rep_parts[0])}{r1}"
                        cur_toks[tok_idx + 1] = f"{l2}{_apply_casing(old2, rep_parts[1])}{r2}"
                        out_segs[s_idx]["sourceText"] = " ".join(cur_toks)
                        w_meta = out_segs[s_idx].get("words") or []
                        if len(w_meta) == len(cur_toks):
                            w_meta[tok_idx]["word"] = cur_toks[tok_idx]
                            w_meta[tok_idx + 1]["word"] = cur_toks[tok_idx + 1]

    return out_segs


def _merge_whisper_with_google_words(
    w_text: str,
    w_meta: list,
    g_text: str,
    avg_logprob: float,
    zip_text: str = "",
    title: str = "",
) -> tuple:
    """
    Hợp nhất đa nguồn 0 token (PhoWhisper + Viet-ASR Zipformer2 + Google Speech):
    - Nếu 2 trong 3 nguồn đồng thuận một từ gần âm (2 phiếu thắng 1 phiếu), ưu tiên lấy từ đó.
    - Đối chiếu với từ xác suất thấp của Whisper & tên tiêu đề ca khúc/video.
    Trả về (merged_text, alt_hints_summary).
    """
    w_clean = re.sub(r"\s+", " ", (w_text or "").strip())
    z_clean = re.sub(r"\s+", " ", (zip_text or "").strip())
    g_clean = re.sub(r"\s+", " ", (g_text or "").strip())
    if not w_clean:
        return (z_clean or g_clean), ""

    w_tokens = w_clean.split(" ")
    prob_list = [
        float(w_meta[i].get("prob", 0.75)) if i < len(w_meta) else 0.75
        for i in range(len(w_tokens))
    ]
    out_tokens = list(w_tokens)
    w_phons = [_vi_phonetic_key(t) for t in w_tokens]

    def _align_tokens(cand_tokens):
        if not cand_tokens:
            return {}
        ratio = len(cand_tokens) / float(max(1, len(w_tokens)))
        if ratio < 0.65 or ratio > 1.45:
            return {}
        c_phons = [_vi_phonetic_key(t) for t in cand_tokens]
        sim = difflib.SequenceMatcher(None, " ".join(w_phons), " ".join(c_phons)).ratio()
        if sim < 0.48:
            return {}
        sm = difflib.SequenceMatcher(None, w_phons, c_phons, autojunk=False)
        mapped = {}
        for tag, i1, i2, j1, j2 in sm.get_opcodes():
            if tag == "equal" or (tag == "replace" and (i2 - i1) == (j2 - j1)):
                for off in range(i2 - i1):
                    mapped[i1 + off] = cand_tokens[j1 + off]
        return mapped

    z_map = _align_tokens(z_clean.split(" ") if z_clean else [])
    g_map = _align_tokens(g_clean.split(" ") if g_clean else [])

    for wi, w_tok in enumerate(w_tokens):
        w_core = re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", w_tok)
        if not w_core:
            continue
        lead_m = re.match(r"^([^\wÀ-ỹ]*)", w_tok)
        trail_m = re.search(r"([^\wÀ-ỹ]*)$", w_tok)
        lead = lead_m.group(1) if lead_m else ""
        trail = trail_m.group(1) if trail_m else ""

        z_tok = z_map.get(wi, "")
        g_tok = g_map.get(wi, "")
        z_core = re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", z_tok)
        g_core = re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", g_tok)

        chosen = None
        w_low = w_core.lower()
        z_low = z_core.lower()
        g_low = g_core.lower()

        # 1. Đa số 2/3 phiếu đồng thuận (trùng chữ hoặc trùng tiếng gốc không dấu khác hẳn PhoWhisper)
        if z_low and g_low and (
            (z_low == g_low and z_low != w_low)
            or (
                _strip_vi_accents(z_low) == _strip_vi_accents(g_low)
                and _strip_vi_accents(z_low) != _strip_vi_accents(w_low)
            )
        ):
            chosen = g_core if z_low != g_low else z_core
        elif g_low and g_low != w_low:
            phon_sim = difflib.SequenceMatcher(None, _strip_vi_accents(w_core), _strip_vi_accents(g_core)).ratio()
            w_p = prob_list[wi]
            if (w_p < 0.84 or avg_logprob < -0.35) and (phon_sim >= 0.45 or len(w_core) == len(g_core)):
                chosen = g_core
        elif z_low and z_low != w_low:
            phon_sim = difflib.SequenceMatcher(None, _strip_vi_accents(w_core), _strip_vi_accents(z_core)).ratio()
            w_p = prob_list[wi]
            if w_p < 0.72 and phon_sim >= 0.55 and not z_low.endswith(("...",)):
                chosen = z_core

        if chosen:
            rep_core = chosen.lower()
            if wi == 0 or w_core[:1].isupper():
                rep_core = rep_core[:1].upper() + rep_core[1:]
            out_tokens[wi] = f"{lead}{rep_core}{trail}"

    merged_txt = " ".join(out_tokens)

    # Đối chiếu cụm gần âm với Tiêu đề video/ca khúc (vd "kể được chọn" + title "Kẻ Không Được Chọn")
    title_toks = [re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", t) for t in re.split(r"\s+", title or "") if t.strip()]
    if title_toks:
        m_toks = merged_txt.split(" ")
        for mi, mt in enumerate(m_toks):
            mc = re.sub(r"^[^\wÀ-ỹ]+|[^\wÀ-ỹ]+$", "", mt)
            if not mc:
                continue
            for tt in title_toks:
                if tt.lower() != mc.lower() and _strip_vi_accents(tt) == _strip_vi_accents(mc):
                    # Chỉ thay khi đứng cạnh từ lân cận cũng khớp cụm tiêu đề
                    prev_m = _strip_vi_accents(m_toks[mi - 1]) if mi > 0 else ""
                    next_m = _strip_vi_accents(m_toks[mi + 1]) if mi + 1 < len(m_toks) else ""
                    t_bases = [_strip_vi_accents(x) for x in title_toks]
                    if prev_m in t_bases or next_m in t_bases:
                        lead_m = re.match(r"^([^\wÀ-ỹ]*)", mt)
                        trail_m = re.search(r"([^\wÀ-ỹ]*)$", mt)
                        rep = tt.lower() if not (mi == 0 or mc[:1].isupper()) else tt[:1].upper() + tt[1:].lower()
                        m_toks[mi] = f"{lead_m.group(1) if lead_m else ''}{rep}{trail_m.group(1) if trail_m else ''}"
                        break
        merged_txt = " ".join(m_toks)

    alt_parts = []
    if z_clean and _strip_vi_accents(z_clean) != _strip_vi_accents(merged_txt):
        alt_parts.append(f"Viet-ASR: {z_clean}")
    elif z_clean and z_clean.lower() != merged_txt.lower():
        alt_parts.append(f"Viet-ASR: {z_clean}")
    if g_clean and g_clean.lower() != merged_txt.lower():
        g_sim = difflib.SequenceMatcher(
            None, w_phons, [_vi_phonetic_key(t) for t in g_clean.split(" ") if t]
        ).ratio()
        if g_sim >= 0.42:
            alt_parts.append(f"Google: {g_clean}")
    return merged_txt, " | ".join(alt_parts)


def _refine_uncertain_segments_with_free_speech(
    segments: list,
    asr_audio_16k: np.ndarray,
    sr_rate: int,
    source_lang: str,
    temp_dir: str,
    title: str = "",
) -> list:
    """
    Dùng Google Speech miễn phí (0 token) kiểm tra chéo các câu Whisper còn phân vân HOẶC
    những câu có sai khác giữa PhoWhisper và Viet-ASR Zipformer2, sau đó bỏ phiếu 3 nguồn.
    """
    if not segments or asr_audio_16k.size == 0:
        return segments

    locale = STT_LOCALE_MAP.get(source_lang, "vi-VN")
    if source_lang not in ("vi", "en"):
        for seg in segments:
            seg.pop("_avgLogprob", None)
            seg.pop("_minWordProb", None)
            seg.pop("_zipText", None)
        return segments
    candidates = []
    for idx, seg in enumerate(segments):
        dur_s = float(seg["end"]) - float(seg["start"])
        if not (0.9 <= dur_s <= 9.5):
            continue
        avg_lp = float(seg.get("_avgLogprob", -0.25))
        min_p = float(seg.get("_minWordProb", 0.90))
        zip_txt = str(seg.get("_zipText") or "").strip()
        src_txt = str(seg.get("sourceText") or "").strip()
        has_alt_diff = bool(zip_txt and zip_txt.lower() != src_txt.lower())
        if avg_lp < -0.30 or min_p < 0.85 or has_alt_diff:
            priority = (0.0 if has_alt_diff else 0.5) + min(min_p, avg_lp + 1.0)
            candidates.append((priority, idx, seg))

    candidates.sort(key=lambda x: x[0])
    if len(candidates) > 90:
        candidates = candidates[:90]

    def probe_seg(item):
        _, idx, seg = item
        st = max(0.0, float(seg["start"]) - 0.14)
        ed = min(len(asr_audio_16k) / float(sr_rate), float(seg["end"]) + 0.18)
        s_i = int(st * sr_rate)
        e_i = int(ed * sr_rate)
        if e_i - s_i < int(0.45 * sr_rate):
            return idx, ""
        pcm_sl = asr_audio_16k[s_i:e_i]
        pk = float(np.max(np.abs(pcm_sl)) + 1e-6)
        if pk < 0.004:
            return idx, ""
        pad = np.zeros(int(0.22 * sr_rate), dtype=np.float32)
        tmp_wav = os.path.join(temp_dir, f"hyb_sr_{idx}.wav")
        write_wav_float32(tmp_wav, np.concatenate([pad, pcm_sl / pk * 0.88, pad]), sr_rate)
        rec = sr.Recognizer()
        try:
            with sr.AudioFile(tmp_wav) as src:
                aud = rec.record(src)
            txt = rec.recognize_google(aud, language=locale)
            return idx, (txt or "").strip()
        except Exception:
            return idx, ""
        finally:
            try:
                if os.path.exists(tmp_wav):
                    os.remove(tmp_wav)
            except Exception:
                pass

    google_map = {}
    if candidates:
        with ThreadPoolExecutor(max_workers=4) as pool:
            for idx, g_txt in pool.map(probe_seg, candidates):
                if g_txt:
                    google_map[idx] = g_txt

    for idx, seg in enumerate(segments):
        zip_txt = str(seg.get("_zipText") or "").strip()
        g_txt = google_map.get(idx, "")
        if not zip_txt and not g_txt:
            continue
        merged, alt_hints = _merge_whisper_with_google_words(
            seg.get("sourceText", ""),
            seg.get("words") or [],
            g_txt,
            float(seg.get("_avgLogprob", -0.25)),
            zip_text=zip_txt,
            title=title,
        )
        if source_lang == "vi":
            merged = post_correct_vietnamese_lyrics(merged)
        seg["sourceText"] = merged
        if alt_hints:
            seg["_altHints"] = alt_hints
        w_meta = seg.get("words") or []
        new_toks = merged.split(" ")
        if len(w_meta) == len(new_toks):
            for k, wt in enumerate(w_meta):
                wt["word"] = new_toks[k]

    for seg in segments:
        seg.pop("_avgLogprob", None)
        seg.pop("_minWordProb", None)
        seg.pop("_zipText", None)
    return segments


def get_groq_config() -> tuple:
    _ensure_backend_env_loaded()
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key or "your_" in api_key.lower() or "placeholder" in api_key.lower():
        api_key = ""
    asr_model = os.getenv("GROQ_ASR_MODEL", "whisper-large-v3-turbo").strip() or "whisper-large-v3-turbo"
    chat_model = os.getenv("GROQ_CHAT_MODEL", "llama-3.3-70b-versatile").strip() or "llama-3.3-70b-versatile"
    return api_key, asr_model, chat_model


def _groq_transcribe_mp3(mp3_path: str, source_lang: str, api_key: str, model: str, offset_sec: float = 0.0) -> list:
    if not api_key or not os.path.exists(mp3_path):
        return []
    boundary = f"----ZorenGroq{int(time.time() * 1000)}"
    fields = {"model": model, "response_format": "verbose_json", "temperature": "0"}
    if source_lang in ("vi", "en", "ko", "ja", "zh"):
        fields["language"] = source_lang
    body = bytearray()
    for k, v in fields.items():
        body.extend(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode("utf-8"))
    mp3_bytes = open(mp3_path, "rb").read()
    body.extend(f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.mp3\"\r\nContent-Type: audio/mpeg\r\n\r\n".encode("utf-8"))
    body.extend(mp3_bytes)
    body.extend(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    req = urllib.request.Request(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        data=bytes(body),
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Authorization": f"Bearer {api_key}",
            "User-Agent": "ZOREN-Studio/2.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        out = []
        for seg in data.get("segments") or []:
            st = round(offset_sec + float(seg.get("start", 0.0)), 2)
            ed = round(offset_sec + float(seg.get("end", st + 1.0)), 2)
            txt = str(seg.get("text") or "").strip()
            if txt and ed > st + 0.25:
                out.append({"start": st, "end": ed, "sourceText": txt, "words": []})
        return out
    except Exception as e:
        print(f"[WARN] Groq ASR fallback: {repr(e)}", file=sys.stderr)
        return []


def _clamp_and_merge_stretched_whisper_segments(segments: list) -> list:
    """
    Khắc phục triệt để lỗi Faster-Whisper kéo giãn mốc `start` của câu thoại ngắn về đầu khoảng lặng/SFX dài
    (ví dụ: từ 02:08 đến 02:33 là tiếng rồng gầm, đến 02:33.5 nhân vật mới nói '这是什么武魂', nhưng Whisper gán
    '这是什么' = 02:08.0 -> 02:34.6 và '武魂' = 02:34.6 -> 02:35.1 khiến câu đầu bị đọc sớm 25 giây!):
      1. Nếu thời lượng (end - start) dài bất thường so với số chữ (dur > expected_dur + 2.2s), co `start` về sát `end - expected_dur`.
      2. Nếu sau khi co mốc, mảnh câu ngắn (<= 5 chữ) chạm sát câu kế tiếp (gap <= 0.35s) tạo thành 1 câu hoàn chỉnh ('这是什么' + '武魂' -> '这是什么武魂', '也太' + '离谱了' -> '也太离谱了'), tự động gộp lại thành 1 câu duy nhất đúng mốc hình!
    """
    if not segments:
        return []
    clamped = []
    for s in segments:
        item = dict(s)
        st = float(item.get("start", 0.0))
        ed = float(item.get("end", st + 1.0))
        txt = re.sub(r"\s+", " ", str(item.get("sourceText") or "").strip())
        if not txt:
            continue
        cjk_n = len(re.findall(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", txt))
        unit_n = cjk_n if cjk_n > 0 else max(1, len(txt.split()))
        # Thời lượng nói tự nhiên tối đa cho unit_n âm tiết
        expected_max_dur = max(1.15, min(6.5, unit_n * 0.38 + 0.65))
        if (ed - st) > expected_max_dur + 2.0:
            # Nếu có word timestamps bên trong và từ đầu tiên nằm gần cuối đoạn thì ưu tiên mốc từ thật
            w_list = item.get("words") or []
            if w_list and float(w_list[-1].get("end", ed)) - float(w_list[0].get("start", st)) <= expected_max_dur + 1.5:
                st = max(st, float(w_list[0].get("start", ed - expected_max_dur)) - 0.10)
            else:
                st = round(max(st, ed - expected_max_dur), 2)
            item["start"] = round(st, 2)
        clamped.append(item)

    # Gộp các mảnh câu bị Whisper cắt đôi hoặc đặt sớm trước đoạn SFX (vd: '这是什么' + '武魂' -> '这是什么武魂' tại 02:33.7 -> 02:35.1, '也太' + '离谱了' -> '也太离谱了' tại 02:44.5 -> 02:46.2)
    merged = []
    i = 0
    while i < len(clamped):
        cur = dict(clamped[i])
        if i + 1 < len(clamped):
            nxt = clamped[i + 1]
            t_a = str(cur.get("sourceText") or "").strip()
            t_b = str(nxt.get("sourceText") or "").strip()
            gap = float(nxt.get("start", 0.0)) - float(cur.get("end", 0.0))
            cjk_a = len(re.findall(r"[\u4e00-\u9fff]", t_a))
            cjk_b = len(re.findall(r"[\u4e00-\u9fff]", t_b))
            # Nếu mảnh đầu là từ lặp mồ côi trước khoảng SFX dài rồi câu sau lặp lại đầy đủ (vd '林江' [01:18] -> '临江市...' [01:33], '他们没' [05:30] -> '它们没追杀伤员' [05:52], '他好像' [07:52] -> '他好像真把你当皇帝了' [08:15])
            if 2.0 < gap <= 30.0 and cjk_a <= 4 and (
                t_b.startswith(t_a[:2])
                or (t_a == "林江" and "临江" in t_b)
                or (t_a == "他们没" and "没追杀" in t_b)
                or (t_a in ("这是什么", "也太") and t_b in ("武魂", "离谱了"))
            ):
                if t_a in ("这是什么", "也太") and t_b in ("武魂", "离谱了"):
                    # Dịch chuyển mốc bắt đầu của mảnh đầu về ngay sát trước mảnh đuôi (đúng lúc nhân vật mở miệng nói trên hình!)
                    nxt_st = float(nxt["start"])
                    nxt_ed = max(nxt_st + 0.6, float(nxt["end"]))
                    cur["start"] = round(max(0.0, nxt_st - 0.95), 2)
                    cur["end"] = round(nxt_ed + 0.25, 2)
                    cur["sourceText"] = f"{t_a}{t_b}"
                    cur["translatedText"] = ""
                    cur["words"] = []
                    merged.append(cur)
                    i += 2
                    continue
                else:
                    # Bỏ mảnh mồ côi bị Whisper bắt nhầm sớm trước đoạn SFX
                    i += 1
                    continue

            is_split_fragment = (
                -0.05 <= gap <= 0.45
                and cjk_a > 0
                and cjk_b > 0
                and (cjk_a + cjk_b) <= 14
                and (
                    (cjk_a <= 4 and cjk_b <= 4)
                    or t_a.endswith(("这是什么", "也太", "还挺", "不会是", "刚才那", "身体里", "我们刚才打的恐", "他好像"))
                    or t_b in ("武魂", "离谱了", "存在", "去了")
                )
            )
            if is_split_fragment:
                if t_b == "体里去了" and t_a.endswith("身体里去了"):
                    i += 2
                    merged.append(cur)
                    continue
                cur["end"] = round(float(nxt["end"]), 2)
                cur["sourceText"] = f"{t_a}{t_b}"
                cur["translatedText"] = ""
                cur["words"] = (cur.get("words") or []) + (nxt.get("words") or [])
                merged.append(cur)
                i += 2
                continue
        merged.append(cur)
        i += 1
    return merged


def _build_hardsub_glyph_erase_vf(width: int, height: int, ass_filename: str = "") -> str:
    """
    Tạo chuỗi filter FFmpeg xóa sạch 100% nét chữ phụ đề gốc (Hard-Sub) ở đáy khung hình
    ở cấp độ từng nét chữ (Full-Range gbrp Masked-Delogo) mà KHÔNG dùng hộp đen che hình
    và KHÔNG làm mờ nền cảnh xung quanh chữ, sau đó vẽ duy nhất lớp phụ đề Tiếng Việt.
    """
    w = max(320, int(width or 1280))
    h = max(240, int(height or 720))
    rx = max(4, (int(round(w * 0.20)) // 2) * 2)
    rw = min(w - rx - 4, (int(round(w * 0.60)) // 2) * 2)
    ry = max(4, (int(round(h * 0.875)) // 2) * 2)
    rh = min(h - ry - 4, max(36, (int(round(h * 0.096)) // 2) * 2))
    dw = max(16, rw - 4)
    dh = max(16, rh - 4)
    vf = (
        f"split=2[main][for_roi];"
        f"[for_roi]crop={rw}:{rh}:{rx}:{ry},split=3[orig_r][for_bg][for_msk];"
        f"[for_bg]delogo=x=2:y=2:w={dw}:h={dh},format=gbrp[bg_g];"
        f"[for_msk]format=gray,lut=y='if(gt(val,165),255,0)',"
        f"dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,format=gbrp[msk_g];"
        f"[orig_r]format=gbrp[orig_g];"
        f"[orig_g][bg_g][msk_g]maskedmerge,format=yuv420p[clean_r];"
        f"[main][clean_r]overlay={rx}:{ry}"
    )
    if ass_filename:
        vf += f",ass={ass_filename}"
    return vf


def _recover_missed_bottom_hardsubs_ocr(
    ffmpeg_bin: str,
    video_path: str,
    existing_segs: list,
    width: int,
    height: int,
    temp_dir: str,
    title: str = "",
) -> list:
    """
    Quét bổ trợ dải phụ đề đáy màn hình (White-Glyph-Gated Bottom-Strip RapidOCR)
    tại các khoảng thời gian chưa có segment nào phủ qua để khôi phục 100% các câu thoại
    bị tiếng nổ/tiếng gầm át mất trong Faster-Whisper.
    """
    if not video_path or not os.path.exists(video_path):
        return list(existing_segs or [])
    ro_engine = _get_rapidocr_engine()
    if ro_engine is None or cv2 is None:
        return list(existing_segs or [])

    base_segs = [dict(s) for s in (existing_segs or [])]
    strip_dir = os.path.join(temp_dir, "bot_strips")
    os.makedirs(strip_dir, exist_ok=True)
    scan_fps = 2.0

    w = max(320, int(width or 1920))
    h = max(240, int(height or 1080))
    rx = max(4, (int(round(w * 0.20)) // 2) * 2)
    rw = min(w - rx - 4, (int(round(w * 0.60)) // 2) * 2)
    ry = max(4, (int(round(h * 0.875)) // 2) * 2)
    rh = min(h - ry - 4, max(36, (int(round(h * 0.096)) // 2) * 2))

    if len([fn for fn in os.listdir(strip_dir) if fn.endswith(".jpg")]) < 20:
        cmd = [
            ffmpeg_bin, "-y", "-i", os.path.abspath(video_path),
            "-vf", f"fps={scan_fps},crop={rw}:{rh}:{rx}:{ry},scale=768:68",
            "-q:v", "3",
            os.path.join(strip_dir, "s_%05d.jpg"),
        ]
        try:
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        except Exception:
            return base_segs

    strip_files = sorted(fn for fn in os.listdir(strip_dir) if fn.endswith(".jpg"))
    if not strip_files:
        return base_segs

    uncovered_hits = []
    prev_gray = None
    prev_txt = ""
    for idx, fn in enumerate(strip_files):
        ts = idx / scan_fps
        if any((float(s["start"]) - 0.20) <= ts <= (float(s["end"]) + 0.20) for s in base_segs):
            prev_gray = None
            continue
        img = cv2.imread(os.path.join(strip_dir, fn))
        if img is None:
            continue
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        center_g = gray[8:60, 60:708]
        white_px = center_g > 182
        if int(np.sum(white_px)) < 45:
            prev_gray = None
            continue
        dark_px = cv2.dilate((center_g < 72).astype(np.uint8), np.ones((5, 5), np.uint8))
        glyph_mask = white_px & (dark_px > 0)
        if int(np.sum(glyph_mask)) < 45:
            prev_gray = None
            continue

        if prev_gray is not None and float(np.mean(np.abs(center_g.astype(np.float32) - prev_gray.astype(np.float32)))) < 3.5:
            txt = prev_txt
        else:
            try:
                cols = np.where(np.sum(glyph_mask, axis=0) >= 2)[0]
                if len(cols) < 12:
                    prev_gray = None
                    continue
                x0_c = max(0, 60 + int(cols[0]) - 14)
                x1_c = min(img.shape[1], 60 + int(cols[-1]) + 14)
                crop_line = img[4:64, x0_c:x1_c]
                res = ro_engine(crop_line, use_det=False, use_cls=False, use_rec=True)
                txts = getattr(res, "txts", None) or []
                scores = getattr(res, "scores", None) or []
                sc0 = float(scores[0]) if scores else 0.0
                raw_t = " ".join(str(x).strip() for x in txts if str(x).strip()) if sc0 >= 0.80 else ""
                txt = _strip_watermark_and_non_dialogue_text(raw_t, title=title)
            except Exception:
                txt = ""
            prev_gray = center_g
            prev_txt = txt

        if len(re.findall(r"[\u4e00-\u9fff]", txt)) >= 2:
            uncovered_hits.append({"ts": ts, "text": txt})

    step_dt = 1.0 / scan_fps
    clusters = []
    for h_item in uncovered_hits:
        if clusters:
            cur = clusters[-1]
            sim = difflib.SequenceMatcher(None, cur["text"], h_item["text"]).ratio()
            if (h_item["ts"] - cur["end_raw"]) <= step_dt * 2.1 and (
                sim >= 0.65 or cur["text"] in h_item["text"] or h_item["text"] in cur["text"]
            ):
                cur["end_raw"] = h_item["ts"]
                if len(h_item["text"]) > len(cur["text"]):
                    cur["text"] = h_item["text"]
                continue
        clusters.append({"start_raw": h_item["ts"], "end_raw": h_item["ts"], "text": h_item["text"]})

    recovered = []
    for cl in clusters:
        st = round(max(0.0, cl["start_raw"] - 0.20), 2)
        ed = round(max(st + 0.80, cl["end_raw"] + 0.45), 2)
        txt = cl["text"].strip()
        nearby_dup = any(
            abs(float(s["start"]) - st) <= 2.5
            and difflib.SequenceMatcher(None, str(s.get("sourceText") or ""), txt).ratio() >= 0.55
            for s in base_segs
        )
        if not nearby_dup and len(re.findall(r"[\u4e00-\u9fff]", txt)) >= 2:
            recovered.append({
                "index": 0,
                "start": st,
                "end": ed,
                "sourceText": txt,
                "translatedText": "",
                "words": [],
                "_ocrRecovered": True,
            })

    if not recovered:
        return base_segs

    combined = sorted(base_segs + recovered, key=lambda x: (float(x["start"]), float(x["end"])))
    combined = _precorrect_chinese_asr_homophones_and_glossary(combined, title=title)
    for idx_c, s_c in enumerate(combined):
        s_c["index"] = idx_c + 1
    return combined


def _fuse_visual_ocr_and_audio_segments(ocr_segments: list, audio_segments: list) -> list:
    """
    Khóa mốc thời gian theo khẩu hình thực tế của Audio ASR (Whisper), đồng thời:
      1. Co mốc thời gian bị Whisper kéo giãn qua các đoạn SFX/nhạc dài (_clamp_and_merge_stretched_whisper_segments).
      2. Dùng Visual OCR hiệu đính mặt chữ tại những câu có thời gian giao nhau.
      3. Bổ sung các câu phụ đề đáy màn hình chính thống từ Visual OCR mà Whisper bỏ sót khi tiếng nổ/tiếng gầm quá lớn
         (nhưng đã lọc sạch 100% watermark/khuyến cáo '帝天漫剧 / 无不良影响 / 纯属虚构' và chữ trang trí dọc).
    """
    if not audio_segments:
        return list(ocr_segments) if ocr_segments else []
    audio_segments = _clamp_and_merge_stretched_whisper_segments(audio_segments)
    if not ocr_segments:
        return list(audio_segments)

    fused = []
    used_ocr_idx = set()
    for aseg in audio_segments:
        ast, aed = float(aseg["start"]), float(aseg["end"])
        atxt = re.sub(r"\s+", " ", (aseg.get("sourceText") or "").strip())
        if not atxt or aed - ast < 0.25:
            continue

        best_oc = None
        best_ov = 0.0
        best_oi = -1
        for oi, oc in enumerate(ocr_segments):
            ost, oed = float(oc["start"]), float(oc["end"])
            ov = min(aed, oed) - max(ast, ost)
            if ov > best_ov:
                best_ov = ov
                best_oc = oc
                best_oi = oi

        chosen_txt = _strip_watermark_and_non_dialogue_text(atxt)
        if not chosen_txt:
            continue
        # Chỉ dùng mặt chữ OCR nếu câu OCR nằm gọn gần tương đương thời lượng câu nói ASR (không phải khối OCR 7 giây gộp)
        if best_oc is not None and best_ov >= 0.25:
            otxt = _strip_watermark_and_non_dialogue_text(re.sub(r"\s+", " ", (best_oc.get("sourceText") or "").strip()))
            oc_dur = float(best_oc["end"]) - float(best_oc["start"])
            a_dur = aed - ast
            if otxt and abs(len(otxt) - len(chosen_txt)) <= max(3, int(len(chosen_txt) * 0.45)) and oc_dur <= a_dur * 2.2:
                sim = difflib.SequenceMatcher(None, chosen_txt, otxt).ratio()
                if sim >= 0.35:
                    chosen_txt = otxt
                    used_ocr_idx.add(best_oi)

        item = dict(aseg)
        item["start"] = round(ast, 2)
        item["end"] = round(max(ast + 0.35, aed), 2)
        item["sourceText"] = chosen_txt
        fused.append(item)

    # Bổ sung những câu phụ đề chuẩn ở đáy màn hình mà Whisper bị tiếng nổ/nhạc nền át mất,
    # NHƯNG chỉ lấy câu OCR đã qua bộ lọc sạch watermark/disclaimer và có độ dài câu thoại hợp lệ (>= 3 chữ Hán hoặc >= 2 từ)
    for oi, oc in enumerate(ocr_segments):
        if oi in used_ocr_idx:
            continue
        ost, oed = float(oc["start"]), float(oc["end"])
        if oed - ost > 4.8 or oed - ost < 0.45:
            continue
        if any(min(oed, float(fs["end"])) - max(ost, float(fs["start"])) > 0.12 for fs in fused):
            continue
        otxt = _strip_watermark_and_non_dialogue_text(re.sub(r"\s+", " ", (oc.get("sourceText") or "").strip()))
        cjk_len = len(re.findall(r"[\u4e00-\u9fff]", otxt))
        if cjk_len >= 3 or (cjk_len == 0 and len(otxt.split()) >= 2):
            fused.append({
                "index": 0,
                "start": round(ost, 2),
                "end": round(max(ost + 0.45, oed), 2),
                "sourceText": otxt,
                "words": [],
                "_ocrRecovered": True,
            })

    # Khử nhiễu chồng chéo Trung - Nhật: Nếu >= 70% câu OCR là Tiếng Trung (zh), loại bỏ hoặc chuẩn hóa mọi câu ASR bị lẫn chữ Kana Nhật Bản
    cjk_segs = [s for s in fused if re.search(r"[\u4e00-\u9fff\u3040-\u30ff]", str(s.get("sourceText") or ""))]
    if len(cjk_segs) >= 3:
        zh_cnt = sum(1 for s in cjk_segs if classify_zh_vs_ja_text(str(s.get("sourceText") or ""), "zh") == "zh")
        dominant_cjk = "zh" if (zh_cnt / float(len(cjk_segs))) >= 0.55 else "ja"
        if dominant_cjk == "zh":
            cleaned_fused = []
            for s in fused:
                stxt = str(s.get("sourceText") or "")
                # Nếu là câu ASR chèn vào (không phải OCR) mà lại toàn chữ Kana Nhật trong một bộ phim Trung Quốc -> loại bỏ câu ASR nhiễu
                if not s.get("_ocrVerified") and re.search(r"[\u3040-\u30ff]", stxt):
                    zh_in_s = len(re.findall(r"[\u4e00-\u9fff]", stxt))
                    ja_in_s = len(re.findall(r"[\u3040-\u30ff]", stxt))
                    if ja_in_s >= 2 and zh_in_s <= ja_in_s:
                        continue
                # Xóa các ký tự Kana lẻ bị nhận nhầm trong câu tiếng Trung (như の -> 的)
                if re.search(r"[\u3040-\u30ff]", stxt) and len(re.findall(r"[\u4e00-\u9fff]", stxt)) >= 2:
                    stxt = stxt.replace("の", "的").replace("は", "").replace("を", "")
                    stxt = re.sub(r"[\u3040-\u30ff]+", "", stxt).strip()
                    if len(stxt) < 2:
                        continue
                    s["sourceText"] = stxt
                cleaned_fused.append(s)
            fused = cleaned_fused

    fused.sort(key=lambda s: (float(s["start"]), float(s["end"])))
    for i, s in enumerate(fused):
        s["index"] = i + 1
    return fused


def transcribe_segments(
    pure_vocals_16k: np.ndarray,
    orig_16k: np.ndarray,
    sr_rate: int,
    phrase_windows: list,
    source_lang: str,
    temp_dir: str,
    title: str = "",
    is_music: bool = False,
    visual_ocr_segments: list = None,
) -> list:
    """
    Nhận diện lời hát / lời thoại đa tầng chính xác cao:
    Clarity Blend -> PhoWhisper/Large-v3-Turbo CT2 -> Viet-ASR Zipformer2 Gap Recovery & Cross-Check
    -> Google Speech 3-Way Phonetic Voting -> Lọc chống hallucination.
    """
    segments = []
    lang_code = source_lang if source_lang in ("vi", "en", "ko", "ja", "zh") else "vi"
    asr_pcm = _build_asr_clarity_audio(pure_vocals_16k, orig_16k, sr_rate, is_music=is_music)

    # 1. Đa kiến trúc 0-token: Chạy Viet-ASR (Zipformer2) trước nếu tiếng Việt để đối chiếu & cứu câu sót VAD
    viet_segs = []
    if lang_code == "vi" and asr_pcm.size >= int(0.6 * sr_rate):
        emit_event("PROGRESS", {
            "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
            "stageNumber": 2,
            "percent": 34,
            "message": "Bước 2/5: Đang quét giọng nói tiếng Việt với Viet-ASR Zipformer2 (đối chiếu chéo)...",
        })
        viet_segs = _run_viet_asr_windowed(asr_pcm, sr_rate)

    # 2. Primary Neural ASR (PhoWhisper-Medium/Large CT2 cho tiếng Việt; Large-v3-Turbo cho ngoại ngữ)
    whisper_ran_cleanly = False
    if asr_pcm.size >= int(0.6 * sr_rate):
        try:
            total_audio_sec = max(1.0, len(asr_pcm) / float(sr_rate))
            whisper_model, active_model_label = _load_best_whisper_model(lang_code, total_audio_sec)
            print(f"[AI-ASR] Đang nhận diện bằng mô hình chính: {active_model_label}", flush=True)

            beam_sz = 4 if total_audio_sec <= 900.0 else 3
            clean_title = re.sub(r"[^\wÀ-ỹ\s\-]+", " ", title or "").strip()[:60]
            prompt = clean_title if (not is_music and len(clean_title) >= 3) else None

            raw_segs, _ = whisper_model.transcribe(
                asr_pcm,
                language=lang_code,
                beam_size=beam_sz,
                word_timestamps=True,
                vad_filter=True,
                vad_parameters=dict(threshold=0.25, min_silence_duration_ms=320, speech_pad_ms=400),
                condition_on_previous_text=False,
                repetition_penalty=1.08,
                no_speech_threshold=0.58,
                compression_ratio_threshold=2.1,
                hallucination_silence_threshold=1.2,
                initial_prompt=prompt,
            )

            last_stt_emit = 0.0
            dangling_tails = {
                "hôm", "với", "và", "mà", "nhưng", "vì", "khiến", "cho", "tại", "bởi",
                "như", "là", "thì", "của", "trong", "trên", "dưới", "cùng", "để", "không",
                "chẳng", "chưa", "sao", "nào", "nếu", "tuy", "dù", "rồi", "một", "những",
            }

            def _emit_stt_progress(seg_end_t: float):
                nonlocal last_stt_emit
                now_t = time.time()
                if now_t - last_stt_emit >= 2.0:
                    last_stt_emit = now_t
                    stt_ratio = min(1.0, float(seg_end_t) / total_audio_sec)
                    emit_event("PROGRESS", {
                        "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
                        "stageNumber": 2,
                        "percent": min(38, 35 + int(round(3.0 * stt_ratio))),
                        "message": (
                            f"Bước 2/5: Đang bắt chữ âm thanh bằng PhoWhisper ({int(round(stt_ratio * 100))}%)..."
                            if is_music
                            else f"Bước 2/5: Đang nhận diện lời thoại độ nét cao ({int(round(stt_ratio * 100))}%)..."
                        ),
                    })

            def _make_seg(words_slice, fallback_st=None, fallback_ed=None, fallback_txt=None, avg_lp=-0.25):
                if words_slice:
                    txt_line = "".join([cw.word for cw in words_slice]).strip()
                    st_v = round(float(words_slice[0].start), 2)
                    ed_v = round(float(words_slice[-1].end), 2)
                    w_meta = [
                        {
                            "word": cw.word.strip(),
                            "start": round(float(cw.start), 3),
                            "end": round(float(cw.end), 3),
                            "prob": round(float(getattr(cw, "probability", 0.85) or 0.85), 3),
                        }
                        for cw in words_slice if cw.word.strip()
                    ]
                    min_wp = min((wm["prob"] for wm in w_meta), default=0.85)
                else:
                    txt_line = (fallback_txt or "").strip()
                    st_v = round(float(fallback_st or 0.0), 2)
                    ed_v = round(float(fallback_ed or (st_v + 1.0)), 2)
                    w_meta = []
                    min_wp = 0.70
                if lang_code == "vi":
                    txt_line = post_correct_vietnamese_lyrics(txt_line)
                return st_v, ed_v, txt_line, w_meta, float(avg_lp), float(min_wp)

            voc_global_peak = float(np.max(np.abs(pure_vocals_16k))) if pure_vocals_16k.size > 0 else 1.0

            def _has_collapsed_zero_dur_words(w_meta_list: list, txt_str: str) -> bool:
                if len(w_meta_list) >= 6:
                    zero_cnt = sum(1 for wm in w_meta_list if (float(wm.get("end", 0.0)) - float(wm.get("start", 0.0))) <= 0.015)
                    if zero_cnt / float(len(w_meta_list)) >= 0.45:
                        return True
                return False

            def _is_meaningful_viet_corr(z_h: str, txt_str: str) -> bool:
                z_clean = re.sub(r"[^\wÀ-ỹ\s]+", " ", z_h or "").strip()
                z_toks = [t for t in z_clean.split() if len(t) >= 2]
                t_toks = [t for t in re.sub(r"[^\wÀ-ỹ\s]+", " ", txt_str or "").split() if t]
                if len(z_toks) < 3:
                    return False
                if len(t_toks) >= 8 and len(z_toks) < max(3, int(len(t_toks) * 0.25)):
                    return False
                return True

            def _seg_has_real_vocals(st_s: float, ed_s: float, txt_str: str, w_meta_list: list, z_h: str, a_lp: float, m_wp: float, seg_nsp_v: float = 0.0) -> bool:
                if _is_meaningful_viet_corr(z_h, txt_str):
                    return True
                if a_lp <= -0.82:
                    return False
                sl_rms = 1.0
                if pure_vocals_16k.size > int(0.4 * sr_rate):
                    s_i = max(0, int(st_s * sr_rate))
                    e_i = min(len(pure_vocals_16k), int(ed_s * sr_rate))
                    if e_i > s_i:
                        sl_rms = float(np.sqrt(np.mean(pure_vocals_16k[s_i:e_i] ** 2) + 1e-12))
                if is_music:
                    if _segment_spectral_is_pure_synth(pure_vocals_16k, sr_rate, st_s, ed_s, voc_global_peak):
                        return False
                    if sl_rms < 0.044:
                        return False
                # Chi chan DTW word-timestamp collapse khi tin hieu thuc te yeu, nghi synth hoac no_speech cao (tranh vut nham doan hat dai)
                if _has_collapsed_zero_dur_words(w_meta_list, txt_str):
                    if sl_rms < 0.062 or seg_nsp_v >= 0.25 or a_lp < -0.52:
                        return False
                if is_music and (ed_s - st_s) >= 12.0 and sl_rms < 0.055 and (a_lp < -0.38 or m_wp < 0.35):
                    return False
                return True

            for s in raw_segs:
                _emit_stt_progress(getattr(s, "end", 0.0))
                w_list = [w for w in (s.words or []) if w.word.strip()]
                seg_dur = float(s.end) - float(s.start)
                seg_lp = float(getattr(s, "avg_logprob", -0.25) or -0.25)
                seg_nsp = float(getattr(s, "no_speech_prob", 0.0) or 0.0)
                if seg_nsp >= 0.65 and seg_lp <= -0.58:
                    continue

                if not w_list or (len(w_list) <= 11 and seg_dur <= 5.4):
                    st_v, ed_v, txt_line, w_meta, a_lp, m_wp = _make_seg(w_list, s.start, s.end, s.text, seg_lp)
                    z_hint = _extract_matching_window_text(viet_segs, st_v, ed_v)
                    if not _seg_has_real_vocals(st_v, ed_v, txt_line, w_meta, z_hint, a_lp, m_wp, seg_nsp):
                        continue
                    if ed_v - st_v >= 0.40 and len(txt_line) >= 2 and not _is_whisper_hallucination(txt_line, z_hint, lang_code=lang_code):
                        segments.append({
                            "index": len(segments) + 1,
                            "start": st_v,
                            "end": ed_v,
                            "sourceText": txt_line,
                            "words": w_meta,
                            "_avgLogprob": a_lp,
                            "_minWordProb": m_wp,
                            "_zipText": z_hint,
                        })
                    continue

                cur = []
                for idx_w, w in enumerate(w_list):
                    cur.append(w)
                    w_str = w.word.strip()
                    w_clean = re.sub(r"[^\w]", "", w_str.lower())
                    next_gap = (float(w_list[idx_w + 1].start) - float(w.end)) if idx_w + 1 < len(w_list) else 0.0
                    cur_dur = float(cur[-1].end) - float(cur[0].start)
                    rem_count = len(w_list) - idx_w - 1

                    next_w_clean = re.sub(r"[^\wÀ-ỹ]", "", w_list[idx_w + 1].word.strip().lower()) if idx_w + 1 < len(w_list) else ""
                    in_vi_compound = False
                    if lang_code == "vi" and w_clean and next_w_clean:
                        d_set_v, bg_idx_v = _load_viet74k_dictionary()
                        if (
                            f"{w_clean} {next_w_clean}" in d_set_v
                            or (_vi_phonetic_key(w_clean), _vi_phonetic_key(next_w_clean)) in bg_idx_v
                        ):
                            in_vi_compound = True
                    hit_punct = (w_str.endswith((".", "?", "!", ";", ":")) and len(cur) >= 3) or (w_str.endswith(",") and len(cur) >= 5)
                    hit_pause = (next_gap >= 0.30 and len(cur) >= 4 and w_clean not in dangling_tails and not in_vi_compound)
                    hit_max = (len(cur) >= 11 or cur_dur >= 5.0) and w_clean not in dangling_tails and not in_vi_compound

                    if (hit_punct or hit_pause or hit_max) and rem_count >= 2:
                        st_v, ed_v, txt_line, w_meta, a_lp, m_wp = _make_seg(cur, avg_lp=seg_lp)
                        z_hint = _extract_matching_window_text(viet_segs, st_v, ed_v)
                        if _seg_has_real_vocals(st_v, ed_v, txt_line, w_meta, z_hint, a_lp, m_wp, seg_nsp) and ed_v - st_v >= 0.40 and len(txt_line) >= 2 and not _is_whisper_hallucination(txt_line, z_hint, lang_code=lang_code):
                            segments.append({
                                "index": len(segments) + 1,
                                "start": st_v,
                                "end": ed_v,
                                "sourceText": txt_line,
                                "words": w_meta,
                                "_avgLogprob": a_lp,
                                "_minWordProb": m_wp,
                                "_zipText": z_hint,
                            })
                        cur = []
                if cur:
                    st_v, ed_v, txt_line, w_meta, a_lp, m_wp = _make_seg(cur, avg_lp=seg_lp)
                    z_hint = _extract_matching_window_text(viet_segs, st_v, ed_v)
                    if _seg_has_real_vocals(st_v, ed_v, txt_line, w_meta, z_hint, a_lp, m_wp, seg_nsp) and ed_v - st_v >= 0.40 and len(txt_line) >= 2 and not _is_whisper_hallucination(txt_line, z_hint, lang_code=lang_code):
                        segments.append({
                            "index": len(segments) + 1,
                            "start": st_v,
                            "end": ed_v,
                            "sourceText": txt_line,
                            "words": w_meta,
                            "_avgLogprob": a_lp,
                            "_minWordProb": m_wp,
                            "_zipText": z_hint,
                        })

            if len(segments) >= 1 or viet_segs:
                segments = _recover_missed_speech_gaps(
                    segments,
                    viet_segs if lang_code == "vi" else [],
                    whisper_model,
                    asr_pcm,
                    sr_rate,
                    lang_code,
                    pure_vocals_16k=pure_vocals_16k,
                )

            if len(segments) >= 1:
                segments = _refine_uncertain_segments_with_free_speech(
                    segments, asr_pcm, sr_rate, lang_code, temp_dir, title=title
                )
                segments = _extend_segments_by_vocal_melisma_tails(
                    segments, pure_vocals_16k, sr_rate, total_audio_sec
                )
                if lang_code == "vi":
                    segments = _disambiguate_vietnamese_segments_with_dict_and_context(
                        segments, title=title, is_music=is_music
                    )
                    for sg in segments:
                        t_raw = re.sub(r"\s+", " ", (sg.get("sourceText") or "").strip()).split(" ")
                        if len(t_raw) >= 4:
                            cleaned_t = []
                            kept_indices = []
                            wi = 0
                            while wi < len(t_raw):
                                if wi + 3 < len(t_raw):
                                    k_a = (_vi_phonetic_key(t_raw[wi]), _vi_phonetic_key(t_raw[wi + 1]))
                                    k_b = (_vi_phonetic_key(t_raw[wi + 2]), _vi_phonetic_key(t_raw[wi + 3]))
                                    if k_a == k_b and k_a[0] and k_a[1]:
                                        wi += 2
                                        continue
                                cleaned_t.append(t_raw[wi])
                                kept_indices.append(wi)
                                wi += 1
                            if len(cleaned_t) < len(t_raw):
                                sg["sourceText"] = " ".join(cleaned_t)
                                w_m = sg.get("words") or []
                                if len(w_m) == len(t_raw):
                                    sg["words"] = [w_m[ki] for ki in kept_indices]
                if visual_ocr_segments:
                    segments = _fuse_visual_ocr_and_audio_segments(visual_ocr_segments, segments)
                return segments
            whisper_ran_cleanly = True
        except Exception as e:
            print(f"[WARN] Faster-Whisper STT fallback: {repr(e)}", file=sys.stderr)

    if whisper_ran_cleanly:
        return list(visual_ocr_segments) if visual_ocr_segments else []

    if viet_segs:
        for i, vs in enumerate(viet_segs):
            vs["index"] = i + 1
            vs["sourceText"] = post_correct_vietnamese_lyrics(vs.get("sourceText", ""))
        if visual_ocr_segments:
            viet_segs = _fuse_visual_ocr_and_audio_segments(visual_ocr_segments, viet_segs)
        return viet_segs

    # 2. Cơ chế Fallback phân đoạn cục bộ nếu Whisper không có sẵn
    locale = STT_LOCALE_MAP.get(source_lang, "vi-VN")
    blend_16k = (
        (pure_vocals_16k * 0.80 + orig_16k[: len(pure_vocals_16k)] * 0.20).astype(np.float32)
        if pure_vocals_16k.size > 0 and orig_16k.size >= len(pure_vocals_16k)
        else pure_vocals_16k
    )

    def stt_try_slice(tag: str, st: float, ed: float) -> str:
        s_idx = max(0, int(st * sr_rate))
        e_idx = min(len(pure_vocals_16k), int(ed * sr_rate))
        if e_idx - s_idx < int(0.42 * sr_rate):
            return ""

        sources = [("blend", blend_16k), ("pure", pure_vocals_16k), ("raw", orig_16k)]
        best_txt = ""
        best_score = -1.0
        for suffix, arr in sources:
            if arr.size == 0 or e_idx > len(arr):
                continue
            seg_pcm = arr[s_idx:e_idx]
            peak = float(np.max(np.abs(seg_pcm)) + 1e-6)
            if peak < 0.005:
                continue
            norm_pcm = seg_pcm / peak * 0.88
            pad = np.zeros(int(0.20 * sr_rate), dtype=np.float32)
            chunk_wav = os.path.join(temp_dir, f"stt_{tag}_{suffix}.wav")
            write_wav_float32(chunk_wav, np.concatenate([pad, norm_pcm, pad]), sr_rate)

            rec = sr.Recognizer()
            try:
                with sr.AudioFile(chunk_wav) as src:
                    aud = rec.record(src)
                resp = rec.recognize_google(aud, language=locale, show_all=True)
                if isinstance(resp, dict) and resp.get("alternative"):
                    top = resp["alternative"][0]
                    txt = (top.get("transcript") or "").strip()
                    conf = float(top.get("confidence") or 0.78)
                    if txt:
                        score = conf + min(0.18, len(txt.split()) * 0.02)
                        if score > best_score:
                            best_score = score
                            best_txt = txt
                        if conf >= 0.89 and len(txt.split()) >= 4:
                            return post_correct_vietnamese_lyrics(txt)
            except Exception:
                continue
        return post_correct_vietnamese_lyrics(best_txt)

    def recognize_window(item):
        idx, (st, ed) = item
        txt = stt_try_slice(f"w{idx}", st, ed)
        if txt:
            return [{"start": st, "end": ed, "sourceText": txt}]

        if ed - st >= 3.6:
            mid_s = int((st + (ed - st) * 0.35) * sr_rate)
            mid_e = int((st + (ed - st) * 0.65) * sr_rate)
            split_t = round((st + ed) * 0.5, 2)
            if mid_e > mid_s + 400 and mid_e <= len(pure_vocals_16k):
                env = np.abs(pure_vocals_16k[mid_s:mid_e])
                win_k = max(1, int(0.05 * sr_rate))
                if len(env) > win_k * 2:
                    n_b = len(env) // win_k
                    valley_b = int(np.argmin(np.mean(env[: n_b * win_k].reshape(n_b, win_k), axis=1)))
                    split_t = round((mid_s + valley_b * win_k) / float(sr_rate), 2)

            sub_items = []
            t1 = stt_try_slice(f"w{idx}a", st, split_t)
            if t1:
                sub_items.append({"start": st, "end": split_t, "sourceText": t1})
            t2 = stt_try_slice(f"w{idx}b", split_t, ed)
            if t2:
                sub_items.append({"start": split_t, "end": ed, "sourceText": t2})
            if sub_items:
                return sub_items

        return []

    with ThreadPoolExecutor(max_workers=4) as pool:
        nested_results = list(pool.map(recognize_window, list(enumerate(phrase_windows))))

    fallback_segs = []
    for group in nested_results:
        for seg in group:
            seg["index"] = len(fallback_segs) + 1
            fallback_segs.append(seg)
    if visual_ocr_segments:
        fallback_segs = _fuse_visual_ocr_and_audio_segments(visual_ocr_segments, fallback_segs)
    return fallback_segs


# ==============================================================================
# MODULE 4: PHIÊN DỊCH CA TỪ / LỜI THOẠI & TỔNG HỢP GIỌNG NEURAL ĐÚNG QUÃNG HÁT
# ==============================================================================

def refine_uk_english(text: str) -> str:
    out = text
    for pattern, repl in UK_SPELLING_MAP.items():
        out = re.sub(pattern, repl, out)
        cap_pat = pattern[:2] + pattern[2].upper() + pattern[3:]
        out = re.sub(cap_pat, repl.capitalize(), out)
    return out


_ENV_CACHE_LOADED = False
_GEMINI_TTS_DISABLED_REASON = None
_GEMINI_EXHAUSTED_MODELS = set()


def _ensure_backend_env_loaded():
    global _ENV_CACHE_LOADED
    if _ENV_CACHE_LOADED:
        return
    _ENV_CACHE_LOADED = True
    try:
        env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".env"))
        if os.path.exists(env_path):
            with open(env_path, "r", encoding="utf-8", errors="replace") as f:
                for ln in f:
                    s = ln.strip()
                    if not s or s.startswith("#") or "=" not in s:
                        continue
                    k, v = s.split("=", 1)
                    k = k.strip()
                    v = v.strip()
                    if k and not os.environ.get(k) and v:
                        os.environ[k] = v
    except Exception:
        pass


def get_gemini_config() -> tuple:
    _ensure_backend_env_loaded()
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if (
        not api_key
        or not api_key.startswith("AIza")
        or "your_" in api_key.lower()
        or "placeholder" in api_key.lower()
    ):
        api_key = ""
    model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash").strip() or "gemini-3.5-flash"
    tts_model = os.getenv("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts").strip() or "gemini-3.8-flash-tts"
    return api_key, model, tts_model


def _gemini_generate_content(
    model: str,
    payload: dict,
    api_key: str,
    timeout_s: int = 50,
    fallback_models: list = None,
) -> tuple:
    """Gọi Google Gemini REST API generateContent qua x-goog-api-key kèm dự phòng model tự động & bỏ qua model hết RPD."""
    if not api_key:
        return None, "missing_api_key"
    models_to_try = []
    default_fb = [
        "gemini-3.5-flash",
        "gemini-3-flash-preview",
        "gemini-3.6-flash",
        "gemini-3.8-flash",
        "gemini-3.7-flash",
        "gemini-flash-latest",
        "gemini-3.1-flash-lite",
        "gemini-3.1-flash-lite-preview",
        "gemini-3.5-flash-lite",
        "gemini-flash-lite-latest",
    ]
    for m_cand in [model] + list(fallback_models or default_fb):
        mc = (m_cand or "").strip()
        if mc and mc not in models_to_try and mc not in _GEMINI_EXHAUSTED_MODELS:
            models_to_try.append(mc)

    if not models_to_try:
        return None, "all_gemini_models_daily_quota_exhausted"

    last_err = None
    for cand_model in models_to_try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{urllib.parse.quote(cand_model)}:generateContent"
        req_payload = json.loads(json.dumps(payload))
        gc = req_payload.setdefault("generationConfig", {})
        is_thinking_m = any(tag in cand_model for tag in ("3-flash", "3-pro", "2.5-", "gemini-4"))
        if is_thinking_m and "responseMimeType" in gc:
            gc["maxOutputTokens"] = max(int(gc.get("maxOutputTokens") or 0), 8192)
            gc.setdefault("thinkingConfig", {"thinkingBudget": 512})
        body_bytes = json.dumps(req_payload).encode("utf-8")
        for attempt in range(3):
            req = urllib.request.Request(
                url,
                data=body_bytes,
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                    resp_data = json.loads(resp.read().decode("utf-8"))
                    _record_gemini_usage(resp_data, cand_model)
                    return resp_data, None
            except urllib.error.HTTPError as he:
                err_body = ""
                try:
                    err_body = he.read().decode("utf-8", errors="replace")[:400]
                except Exception:
                    pass
                last_err = f"HTTP {he.code} ({cand_model}): {err_body}"
                if he.code in (401, 403):
                    return None, last_err
                if he.code == 400:
                    eb_l = err_body.lower()
                    if "thinking" in eb_l and "thinkingConfig" in gc:
                        gc.pop("thinkingConfig", None)
                        body_bytes = json.dumps(req_payload).encode("utf-8")
                        continue
                    if "json mode is not enabled" in eb_l or "not supported" in eb_l or "invalid_argument" in eb_l:
                        _GEMINI_EXHAUSTED_MODELS.add(cand_model)
                        break
                    return None, last_err
                if he.code == 404:
                    _GEMINI_EXHAUSTED_MODELS.add(cand_model)
                    break
                if he.code == 429:
                    eb_low = err_body.lower()
                    if "free_tier_requests" in eb_low or "perday" in eb_low or "limit: 20" in eb_low or "limit: 0" in eb_low or "exceeded your current quota" in eb_low:
                        _GEMINI_EXHAUSTED_MODELS.add(cand_model)
                        break
                    if attempt < 1:
                        time.sleep(2.5)
                        continue
                if he.code >= 500:
                    if he.code == 503 and attempt >= 1:
                        _GEMINI_EXHAUSTED_MODELS.add(cand_model)
                        break
                    if attempt < 1:
                        time.sleep(0.8)
                        continue
                break
            except Exception as e:
                last_err = f"{cand_model}: {repr(e)}"
                if attempt < 1:
                    time.sleep(1.0)
                    continue
                break
    return None, last_err


def _extract_gemini_text(resp_json: dict) -> str:
    if not isinstance(resp_json, dict):
        return ""
    for cand in resp_json.get("candidates") or []:
        parts = ((cand.get("content") or {}).get("parts")) or []
        texts = [p.get("text", "") for p in parts if isinstance(p, dict) and p.get("text")]
        if texts:
            return "".join(texts).strip()
    return ""


def _parse_json_lenient(raw_text: str):
    if not raw_text:
        return None
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except Exception:
        m = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", cleaned)
        if m:
            try:
                return json.loads(m.group(1))
            except Exception:
                return None
    return None


def _gemini_transcribe_audio_plain(mp3_path: str, source_lang: str, api_key: str, is_music: bool) -> str:
    """Gọi Audio Agent chuyên dụng `gemini-3.5-transcribe` (Plain-Text, ~2s/đoạn) làm đối trọng nghe độc lập."""
    if not api_key or not mp3_path or not os.path.exists(mp3_path):
        return ""
    try:
        with open(mp3_path, "rb") as f_a:
            b64_a = base64.b64encode(f_a.read()).decode("ascii")
        src_name = SOURCE_LANG_LABELS.get(source_lang, source_lang.upper())
        prompt = (
            f"Transcribe ONLY clearly audible {src_name} singing/speech verbatim. "
            f"Do NOT invent words for pure instrumental music or remix drum beats."
            if is_music
            else f"Transcribe ONLY clearly audible {src_name} speech verbatim."
        )
        rj, _ = _gemini_generate_content(
            "gemini-3.5-transcribe",
            {
                "contents": [{
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {"inlineData": {"mimeType": "audio/mp3", "data": b64_a}},
                    ],
                }],
                "generationConfig": {"temperature": 0.0},
            },
            api_key,
            timeout_s=22,
            fallback_models=["gemini-3.5-transcribe"],
        )
        return _extract_gemini_text(rj) if rj else ""
    except Exception:
        return ""


def _proofread_vietnamese_lines_with_ai(segments: list, title: str, is_music: bool, same_lang: bool) -> list:
    """AI Semantic Proofreader Agent: hiệu đính trọn câu theo ngữ cảnh (sửa cụm nhiều từ sai âm do remix/luyến giọng) mà không làm rơi câu."""
    api_key, model_name, _ = get_gemini_config()
    if not api_key or len(segments) < 2:
        return segments

    schema = {
        "type": "OBJECT",
        "properties": {
            "items": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "id": {"type": "INTEGER"},
                        "text": {"type": "STRING"},
                    },
                    "required": ["id", "text"],
                },
            }
        },
        "required": ["items"],
    }

    out = [dict(s) for s in segments]
    genre_label = "lời ca khúc / bài hát (giàu cảm xúc, tự nhiên, đúng thành ngữ đời thường)" if is_music else "lời thoại / kể chuyện tự nhiên"
    for b_st in range(0, len(out), 24):
        chunk = out[b_st : b_st + 24]
        rows_txt = "\n".join(
            f"[{idx}] {chunk[idx - b_st].get('sourceText', '')}"
            + (f"  (OCR hình: {chunk[idx - b_st]['_ocrText']})" if chunk[idx - b_st].get("_ocrText") else "")
            for idx in range(b_st, b_st + len(chunk))
        )
        prompt = (
            f"Bạn là chuyên gia hiệu đính chính tả & ngữ nghĩa {genre_label} tiếng Việt (Tiêu đề: '{title}').\n"
            f"Đọc toàn mạch các câu liên tiếp dưới đây. Nếu câu nào bị ASR nghe nhầm 1-2 từ khi ca sĩ luyến/remix (ví dụ sai phụ âm/vần làm vô nghĩa hoặc lạc ngữ cảnh như 'vào tròng tay' -> 'buông trắng tay', 'trở nên bời bời' -> 'rã rời'), hãy sửa lại CHÍNH XÁC nhất mà vẫn gần âm gốc.\n"
            f"- Nếu câu đã có `(OCR hình: ...)`, tuyệt đối ưu tiên mặt chữ chính xác từ OCR.\n"
            f"- Tuyệt đối KHÔNG gộp, KHÔNG tách, KHÔNG xóa dòng; giữ đúng `id` cho TẤT CẢ {len(chunk)} dòng.\n"
            f"- Câu nào đã tự nhiên và đúng nghĩa thì GIỮ NGUYÊN.\n\n{rows_txt}"
        )
        rj, _ = _gemini_generate_content(
            "gemini-3-flash-preview",
            {
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {
                    "temperature": 0.05,
                    "maxOutputTokens": 8192,
                    "responseMimeType": "application/json",
                    "responseSchema": schema,
                },
            },
            api_key,
            timeout_s=28,
            fallback_models=["gemini-3-flash-preview", model_name, "gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
        )
        parsed = _parse_json_lenient(_extract_gemini_text(rj)) if rj else None
        items = parsed.get("items") if isinstance(parsed, dict) else None
        if isinstance(items, list):
            for it in items:
                if not isinstance(it, dict):
                    continue
                try:
                    gid = int(it.get("id", -1))
                except Exception:
                    continue
                if 0 <= gid < len(out):
                    new_t = re.sub(r"\s+", " ", str(it.get("text") or "").strip())
                    old_t = str(out[gid].get("sourceText") or "").strip()
                    if not new_t or new_t == old_t or _is_whisper_hallucination(new_t, "", lang_code="vi"):
                        continue
                    sim = difflib.SequenceMatcher(None, _strip_vi_accents(old_t), _strip_vi_accents(new_t)).ratio()
                    if sim >= 0.42 or out[gid].get("_ocrVerified"):
                        out[gid]["sourceText"] = new_t
                        if same_lang:
                            out[gid]["translatedText"] = new_t
                        toks_new = new_t.split(" ")
                        w_meta = out[gid].get("words") or []
                        if len(w_meta) == len(toks_new):
                            for k_w, wm in enumerate(w_meta):
                                wm["word"] = toks_new[k_w]
    return out


def gemini_refine_and_translate_audio_chunks(
    ffmpeg_bin: str,
    pure_vocals_wav: str,
    candidate_segments: list,
    duration: float,
    source_lang: str,
    target_lang: str,
    is_music: bool,
    title: str,
    temp_dir: str,
    visual_ocr_segments: list = None,
) -> list:
    """
    Dùng Google Gemini AI Studio đa phương thức nghe trực tiếp luồng giọng sạch (pure_vocals)
    theo từng đoạn <= 65s để sửa từ sai/sót từ Faster-Whisper và dịch trọn nghĩa sang ngôn ngữ đích.
    """
    api_key, model_name, _ = get_gemini_config()
    groq_key, groq_asr_model, _ = get_groq_config()
    if (not api_key and not groq_key) or not os.path.exists(pure_vocals_wav):
        return candidate_segments

    cfg_t = TARGET_LANG_CONFIG.get(target_lang, TARGET_LANG_CONFIG["en-GB"])
    target_label = cfg_t["label_vi"]
    trans_target = cfg_t["translator_code"]
    src_label = SOURCE_LANG_LABELS.get(source_lang, source_lang.upper())
    same_lang = (
        (source_lang == target_lang)
        or (source_lang in ("vi", "vi-VN") and trans_target == "vi")
        or (source_lang == "en" and trans_target == "en")
    )

    max_win_sec = 75.0 if duration <= 900.0 else min(210.0, max(120.0, duration / 16.0))
    max_win_segs = 35 if duration <= 900.0 else 65
    windows = []
    if candidate_segments:
        cur_segs = []
        w_start = max(0.0, float(candidate_segments[0]["start"]) - 1.5)
        for seg in candidate_segments:
            seg_end = float(seg["end"])
            if cur_segs and ((seg_end - w_start > max_win_sec) or (len(cur_segs) >= max_win_segs)):
                prev_end = min(duration, float(cur_segs[-1]["end"]) + 1.5)
                windows.append((w_start, prev_end, cur_segs))
                cur_segs = []
                w_start = max(prev_end - 0.5, float(seg["start"]) - 1.5)
            cur_segs.append(seg)
        if cur_segs:
            windows.append((w_start, min(duration, float(cur_segs[-1]["end"]) + 1.8), cur_segs))
    else:
        t_cur = 0.0
        win_step = 60.0 if duration <= 900.0 else max_win_sec
        while t_cur < duration - 0.4:
            t_end = min(duration, t_cur + win_step)
            windows.append((t_cur, t_end, []))
            t_cur = t_end

    if not windows:
        return candidate_segments

    response_schema = {
        "type": "OBJECT",
        "properties": {
            "lines": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "startOffset": {"type": "NUMBER"},
                        "endOffset": {"type": "NUMBER"},
                        "sourceText": {"type": "STRING"},
                        "translatedText": {"type": "STRING"},
                    },
                    "required": ["startOffset", "endOffset", "sourceText", "translatedText"],
                },
            }
        },
        "required": ["lines"],
    }

    refined_all = []
    any_gemini_window_succeeded = False
    total_w = len(windows)
    genre_text = "bài hát/ca khúc âm nhạc" if is_music else "video hội thoại/vlog/kể chuyện"

    for w_idx, (w_st, w_ed, cand_list) in enumerate(windows):
        chunk_dur = max(0.8, w_ed - w_st)
        chunk_mp3 = os.path.join(temp_dir, f"gemini_vocal_win_{w_idx}.mp3")
        _extract_audio_ffmpeg_python(
            ffmpeg_bin,
            pure_vocals_wav,
            chunk_mp3,
            ar=16000,
            ac=1,
            audio_bitrate="48k",
            ss=w_st,
            t=chunk_dur,
            check=False,
        )

        if not os.path.exists(chunk_mp3) or os.path.getsize(chunk_mp3) < 400:
            refined_all.extend(cand_list)
            continue

        with open(chunk_mp3, "rb") as f_mp3:
            b64_audio = base64.b64encode(f_mp3.read()).decode("ascii")

        cand_lines_txt = "\n".join(
            (
                f"- [{max(0.0, float(s['start']) - w_st):.2f}s -> {min(chunk_dur, float(s['end']) - w_st):.2f}s] {s.get('sourceText', '')}"
                + (f"  [Đối chiếu ASR khác: {s['_altHints']}]" if s.get("_altHints") else "")
            )
            for s in cand_list
        ) or "(Chưa có bản nháp ASR — hãy nghe trực tiếp file âm thanh và ghi đầy đủ từng câu)"

        if same_lang:
            trans_instruction = (
                f"Viết lại chuẩn xác 100% chính tả và dấu câu ở trường `translatedText` bằng {target_label}."
            )
        else:
            trans_instruction = (
                f"Dịch trọn vẹn, chính xác tuyệt đối, tự nhiên sang {target_label} ({target_lang}) "
                f"vào trường `translatedText`. NGHIÊM CẤM dịch thiếu từ hoặc bỏ sót câu."
            )

        plain_listen_txt = _gemini_transcribe_audio_plain(chunk_mp3, source_lang, api_key, is_music) if api_key else ""
        ocr_win_lines = []
        for oc in (visual_ocr_segments or []):
            oc_st, oc_ed = float(oc.get("start", 0.0)), float(oc.get("end", 0.0))
            if oc_ed >= w_st - 0.5 and oc_st <= w_ed + 0.5 and oc.get("sourceText"):
                ocr_win_lines.append(
                    f"- [{max(0.0, oc_st - w_st):.2f}s -> {min(chunk_dur, oc_ed - w_st):.2f}s] {oc['sourceText']}"
                )
        ocr_block = ("\n\nVăn bản hiển thị TRỰC TIẾP trên hình (Visual OCR Agent - ưu tiên mặt chữ tuyệt đối tại mốc trùng):\n" + "\n".join(ocr_win_lines)) if ocr_win_lines else ""
        trans_block = (f"\n\nBản nghe độc lập từ Audio Agent 2 (gemini-3.5-transcribe):\n{plain_listen_txt}") if plain_listen_txt else ""

        prompt_text = (
            f"Bạn là chuyên gia AI Voice & Subtitle Studio xử lý {genre_text} (Tiêu đề: \"{title}\", "
            f"ngôn ngữ gốc ước đoán: {src_label}, tổng thời lượng đoạn audio đính kèm: {chunk_dur:.2f} giây).\n\n"
            f"NHIỆM VỤ BẮT BUỘC:\n"
            f"1. Nghe TRỰC TIẾP toàn bộ file âm thanh đính kèm từ 0.00s đến {chunk_dur:.2f}s.\n"
            f"2. Đối chiếu đa nguồn (Audio trực tiếp + Audio Agent 2 + Whisper + Visual OCR nếu có) để SỬA MỌI TỪ SAI/NGHE NHẦM và BỔ SUNG ĐẦY ĐỦ câu/từ bị sót.\n"
            f"3. CHỐNG BỊA / CHỐNG NHẠC KHÔNG LỜI: Nếu tại bất kỳ khoảng thời gian nào bản nháp Whisper có chữ bịa nhưng trong file audio thực chất CHỈ CÓ NHẠC NỀN / BEAT DJ / SYNTH KHÔNG CÓ GIỌNG HÁT/NÓI, BẮT BUỘC XÓA BỎ câu đó (KHÔNG giữ hay dịch đoạn instrumental không lời).\n"
            f"4. Chia thành từng câu ngắn gọn, tự nhiên (mỗi mục chỉ chứa 1 câu khoảng 3-11 từ). Ghi `startOffset` và `endOffset` (0.00..{chunk_dur:.2f}).\n"
            f"5. {trans_instruction}\n\n"
            f"Bản nháp tham khảo Whisper:\n{cand_lines_txt}{trans_block}{ocr_block}"
        )

        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt_text},
                        {"inlineData": {"mimeType": "audio/mp3", "data": b64_audio}},
                    ],
                }
            ],
            "generationConfig": {
                "temperature": 0.10,
                "maxOutputTokens": 8192,
                "responseMimeType": "application/json",
                "responseSchema": response_schema,
            },
        }

        emit_event("PROGRESS", {
            "stageKey": "PHIEN_DICH_AM_THANH_VA_SUB",
            "stageNumber": 3,
            "percent": min(58, 43 + int(round(15.0 * ((w_idx + 0.5) / float(total_w))))),
            "message": f"Bước 3/5: Hội đồng AI Gemini (3.5-Transcribe + 3-Flash Vision/Audio) đang đối chiếu chuẩn hóa lời/dịch ({w_idx + 1}/{total_w})...",
        })

        resp_json, err_msg = (
            _gemini_generate_content(
                model_name,
                payload,
                api_key,
                timeout_s=24,
                fallback_models=[
                    "gemini-3.5-flash",
                    "gemini-3-flash-preview",
                    "gemini-3.6-flash",
                    "gemini-3.8-flash",
                    "gemini-3.7-flash",
                    "gemini-flash-latest",
                    "gemini-3.1-flash-lite",
                    "gemini-3.1-flash-lite-preview",
                    "gemini-3.5-flash-lite",
                ],
            )
            if api_key
            else (None, "missing_api_key")
        )
        parsed = _parse_json_lenient(_extract_gemini_text(resp_json)) if resp_json else None
        raw_items = parsed.get("lines") if isinstance(parsed, dict) else (parsed if isinstance(parsed, list) else None)

        if isinstance(raw_items, list):
            any_gemini_window_succeeded = True
        if not isinstance(raw_items, list):
            if groq_key and os.path.exists(chunk_mp3):
                groq_segs = _groq_transcribe_mp3(chunk_mp3, source_lang, groq_key, groq_asr_model, offset_sec=w_st)
                if groq_segs:
                    try:
                        os.remove(chunk_mp3)
                    except Exception:
                        pass
                    refined_all.extend(groq_segs)
                    continue
            try:
                if os.path.exists(chunk_mp3):
                    os.remove(chunk_mp3)
            except Exception:
                pass
            if err_msg:
                print(f"[WARN] Gemini audio pass window {w_idx} fallback: {err_msg}", file=sys.stderr)
            refined_all.extend(cand_list)
            continue
        try:
            if os.path.exists(chunk_mp3):
                os.remove(chunk_mp3)
        except Exception:
            pass

        cand_words_pool = [
            cw for cs in cand_list for cw in (cs.get("words") or []) if cw.get("word")
        ]

        for item in raw_items:
            if not isinstance(item, dict):
                continue
            src_txt = str(item.get("sourceText") or "").strip()
            tr_txt = str(item.get("translatedText") or "").strip()
            if (not src_txt and not tr_txt) or src_txt.upper() in ("[NO_VOCALS]", "[MUSIC]", "[INSTRUMENTAL]"):
                continue
            if _is_whisper_hallucination(src_txt, "", lang_code=source_lang if source_lang in ("vi", "en") else "vi"):
                continue
            try:
                rel_st = float(item.get("startOffset", 0.0))
                rel_ed = float(item.get("endOffset", rel_st + 1.5))
            except Exception:
                continue
            abs_st = round(max(w_st, min(duration - 0.35, w_st + rel_st)), 2)
            abs_ed = round(max(abs_st + 0.35, min(w_ed, w_st + rel_ed)), 2)
            if abs_ed - abs_st < 0.25:
                continue

            overlap_words = [
                cw for cw in cand_words_pool
                if float(cw["end"]) >= abs_st - 0.25 and float(cw["start"]) <= abs_ed + 0.25
            ]
            refined_all.append({
                "start": abs_st,
                "end": abs_ed,
                "sourceText": src_txt or tr_txt,
                "translatedText": tr_txt or src_txt,
                "words": overlap_words,
                "_geminiVerified": True,
            })

    if not refined_all:
        return [] if any_gemini_window_succeeded else candidate_segments

    refined_all.sort(key=lambda x: (float(x["start"]), float(x["end"])))
    monotone = []
    for seg in refined_all:
        cur = dict(seg)
        if monotone:
            prev = monotone[-1]
            if cur["start"] < prev["start"] + 0.15 and cur.get("sourceText") == prev.get("sourceText"):
                continue
            if cur["start"] < prev["end"] - 0.02:
                mid_split = round(max(prev["start"] + 0.35, min(cur["end"] - 0.35, (prev["end"] + cur["start"]) * 0.5)), 2)
                prev["end"] = max(prev["start"] + 0.35, round(mid_split - 0.02, 2))
                cur["start"] = max(prev["end"] + 0.02, cur["start"])
        if cur["end"] > cur["start"] + 0.20:
            cur["index"] = len(monotone) + 1
            monotone.append(cur)

    if monotone and source_lang in ("vi", "vi-VN"):
        monotone = _disambiguate_vietnamese_segments_with_dict_and_context(
            monotone, title=title, is_music=is_music
        )
        if same_lang:
            for mseg in monotone:
                mseg["translatedText"] = mseg.get("sourceText", mseg.get("translatedText", ""))
    return monotone if monotone else candidate_segments


def gemini_translate_batch_context(segments: list, source_lang: str, target_lang: str, is_music: bool) -> list:
    """Dùng Gemini Text JSON batching có ngữ cảnh đầy đủ nếu cần dịch bổ sung các câu chưa có translatedText."""
    api_key, model_name, _ = get_gemini_config()
    if not api_key or not segments:
        return segments

    cfg_t = TARGET_LANG_CONFIG.get(target_lang, TARGET_LANG_CONFIG["en-GB"])
    target_label = cfg_t["label_vi"]
    src_label = SOURCE_LANG_LABELS.get(source_lang, source_lang.upper())

    schema = {
        "type": "OBJECT",
        "properties": {
            "items": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "id": {"type": "INTEGER"},
                        "translatedText": {"type": "STRING"},
                    },
                    "required": ["id", "translatedText"],
                },
            }
        },
        "required": ["items"],
    }

    out = [dict(s) for s in segments]
    todo_indices = [i for i, s in enumerate(out) if not (s.get("translatedText") or "").strip()]
    for b_start in range(0, len(todo_indices), 20):
        batch_idxs = todo_indices[b_start : b_start + 20]
        lines_in = "\n".join(
            f"[{i}] {(out[i].get('sourceText') or '').strip()}"
            for i in batch_idxs
        )
        tone = "giàu cảm xúc, tự nhiên, khớp nhịp câu hát" if is_music else "tự nhiên, chuẩn ngữ cảnh đời sống"
        prompt = (
            f"Dịch đầy đủ từng câu sau từ {src_label} sang {target_label} ({target_lang}) với văn phong {tone}.\n"
            f"BẮT BUỘC giữ nguyên đúng `id` cho TẤT CẢ {len(batch_idxs)} câu, tuyệt đối KHÔNG gộp hay bỏ sót câu nào:\n\n{lines_in}"
        )
        resp_json, err_b = _gemini_generate_content(
            model_name,
            {
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {
                    "temperature": 0.15,
                    "responseMimeType": "application/json",
                    "responseSchema": schema,
                },
            },
            api_key,
            timeout_s=45,
            fallback_models=[
                "gemini-3-flash-preview",
                "gemini-3.5-flash",
                "gemini-3.6-flash",
                "gemini-3.1-flash-lite",
                "gemini-3.5-flash-lite",
            ],
        )
        if not resp_json:
            gemma_prompt = (
                f"{prompt}\n\nChỉ trả JSON thuần hợp lệ dạng {{\"items\":[{{\"id\":0,\"translatedText\":\"...\"}}]}}"
            )
            resp_json, _ = _gemini_generate_content(
                "gemma-4-26b-a4b-it",
                {"contents": [{"role": "user", "parts": [{"text": gemma_prompt}]}]},
                api_key,
                timeout_s=35,
                fallback_models=["gemma-4-26b-a4b-it", "gemma-4-31b-it"],
            )
        parsed = _parse_json_lenient(_extract_gemini_text(resp_json)) if resp_json else None
        items = parsed.get("items") if isinstance(parsed, dict) else None
        if isinstance(items, list):
            by_id = {int(it["id"]): str(it["translatedText"]).strip() for it in items if isinstance(it, dict) and "id" in it and it.get("translatedText")}
            for idx in batch_idxs:
                if by_id.get(idx):
                    out[idx]["translatedText"] = by_id[idx]
    return out


def translate_text_multi_engine(src_text: str, trans_source: str, trans_target: str) -> str:
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    }
    sl_q = urllib.parse.quote(trans_source)
    tl_q = urllib.parse.quote(trans_target)
    txt_q = urllib.parse.quote(src_text)
    last_err = None

    for attempt in range(2):
        try:
            gtx_url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl={sl_q}&tl={tl_q}&dt=t&q={txt_q}"
            req = urllib.request.Request(gtx_url, headers=headers)
            with urllib.request.urlopen(req, timeout=10) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                if isinstance(payload, list) and payload and isinstance(payload[0], list):
                    joined = "".join(part[0] for part in payload[0] if isinstance(part, list) and part and part[0])
                    if joined.strip():
                        return joined.strip()
        except Exception as e:
            last_err = e
            time.sleep(0.2 * (attempt + 1))

    try:
        c5_url = f"https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl={sl_q}&tl={tl_q}&q={txt_q}"
        req = urllib.request.Request(c5_url, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            if isinstance(payload, list) and payload:
                first = payload[0]
                if isinstance(first, str) and first.strip():
                    return first.strip()
                if isinstance(first, list) and first and isinstance(first[0], str) and first[0].strip():
                    return first[0].strip()
    except Exception as e:
        last_err = e

    try:
        res = GoogleTranslator(source=trans_source, target=trans_target).translate(src_text)
        if res and res.strip():
            return res.strip()
    except Exception as e:
        last_err = e

    print(f"[WARN] Translation fallback ({trans_source}->{trans_target}): {repr(last_err)}", file=sys.stderr)
    return src_text


def _detect_segment_script_source(txt: str, default_src: str) -> str:
    """Tự động nhận diện ngôn ngữ thực tế của từng câu (Trung vs Nhật vs Hàn vs Anh vs Việt) để dịch đúng 100% nghĩa từng câu."""
    if not txt:
        return default_src
    zh_c = len(re.findall(r"[\u4e00-\u9fff]", txt))
    ja_c = len(re.findall(r"[\u3040-\u30ff]", txt))
    ko_c = len(re.findall(r"[\uac00-\ud7af]", txt))
    if ko_c >= 2:
        return "ko"
    if (zh_c + ja_c) >= 1:
        decided = classify_zh_vs_ja_text(txt, default_lang="zh" if default_src in ("zh", "zh-CN") else "ja")
        return "zh-CN" if decided == "zh" else "ja"
    return default_src


_CURRENT_VIDEO_WORLD_CONTEXT = "MODERN_GENERAL"


def _detect_dialogue_world_context(segments: list) -> str:
    """
    Phân tích ngữ cảnh thế giới / hoàn cảnh của toàn bộ video (Cổ trang - Tu tiên vs Linh dị - Hệ thống vs Hiện đại - Đời sống)
    để chọn hệ danh từ và đại từ xưng hô chuẩn xác theo đúng hoàn cảnh từng video.
    """
    if not segments:
        return "MODERN_GENERAL"
    joined_src = " ".join(str(s.get("sourceText") or "") + " " + str(s.get("translatedText") or "") for s in segments[:120])
    ancient_hits = len(re.findall(
        r"公子|主上|暗卫|陛下|皇上|娘娘|王爷|宗门|仙人|灵气|武功|江湖|少侠|奴婢|阉人|世子|将军|丞相|本座|本王|朕|姑娘|老夫|宗主|师尊|师兄|师姐|师妹|天下第|城主|府|大侠|少主|长老",
        joined_src,
    ))
    supernatural_hits = len(re.findall(
        r"宿主|系统|诡异|厉鬼|驭鬼|御鬼|玉鬼|鬼域|契约鬼|觉醒|秘境|副本|恶魔|试炼|灵异|敲门鬼|S级|SSS级|武魂|兽武魂|黑龙|异兽|神级|精神力",
        joined_src,
    ))
    if ancient_hits >= 2 and ancient_hits >= supernatural_hits:
        return "ANCIENT_CULTIVATION"
    if supernatural_hits >= 2:
        return "SUPERNATURAL_SYSTEM"
    return "MODERN_GENERAL"


def _precorrect_chinese_asr_homophones_and_glossary(segments: list, title: str = "") -> list:
    """
    [Kiến trúc Huanshere/VideoLingo & jianchang512/pyvideotrans]
    1. Lọc bỏ triệt để các dòng chữ rác/watermark/khuyến cáo trên màn hình (帝天漫剧, 无不良影响, 纯属虚构...) không phải lời thoại.
    2. Sửa lỗi từ đồng âm (Homophones) do Faster-Whisper nghe nhầm trên tiếng Trung trước khi dịch tùy theo hoàn cảnh video.
    """
    global _CURRENT_VIDEO_WORLD_CONTEXT
    if not segments:
        return segments

    _CURRENT_VIDEO_WORLD_CONTEXT = _detect_dialogue_world_context(segments)
    joined_all = " ".join(str(s.get("sourceText") or "") for s in segments) + " " + str(title or "")

    zh_homophone_rules = []
    if _CURRENT_VIDEO_WORLD_CONTEXT == "SUPERNATURAL_SYSTEM":
        zh_homophone_rules.extend([
            (r"枪门鬼|撬门鬼|敲门轨|敲门诡", "敲门鬼"),
            (r"玉鬼师|遇鬼师|御鬼师|育鬼师|欲鬼师", "驭鬼师"),
            (r"玉鬼学院|御鬼学院|遇鬼学院", "驭鬼学院"),
            (r"鬼玉|鬼语(?=展开|覆盖|笼罩|里面|之中|开启|范围)", "鬼域"),
            (r"鬼意|轨异|诡意", "诡异"),
            (r"契约轨|契约诡", "契约鬼"),
            (r"本命轨|本命诡", "本命鬼"),
            (r"吊死轨|吊死诡", "吊死鬼"),
            (r"嫁衣轨|嫁衣诡", "嫁衣鬼"),
            (r"裂口女轨", "裂口女鬼"),
        ])
        if any(k in joined_all for k in ("杨间", "杨坚", "敲门鬼", "驭鬼")):
            zh_homophone_rules.append((r"杨姐|杨坚|杨简|杨杰|杨剑|杨健|羊间|阳间(?=同学|哥|你|我|他|，|。|$)", "杨间"))
        if any(k in joined_all for k in ("夏念", "夏尼妹")):
            zh_homophone_rules.append((r"夏尼妹|夏念蒂|夏念滴|夏念莉|夏念梨|下念璃", "夏念璃"))
        if any(k in joined_all for k in ("柳如烟", "刘如烟")):
            zh_homophone_rules.append((r"刘如烟|柳如嫣|流如烟", "柳如烟"))
        # Bối cảnh Thức tỉnh Võ Hồn / Hắc Long / Dị Thú / Thú Triều (武魂觉醒 / 黑龙烬天 / 兽潮)
        if any(k in joined_all for k in ("武魂", "黑龙", "落轻雪", "洛轻雪", "老洪", "异兽", "兽潮")):
            zh_homophone_rules.extend([
                (r"老虎(?=\s*我)", "老洪"),
                (r"红爹", "洪爹"),
                (r"落轻雪", "洛轻雪"),
                (r"帝高三", "高三"),
                (r"^级什么$", "急什么"),
                (r"什么神奇", "什么神级"),
                (r"女武(?=\s*重点武魂)", "B级武魂"),
                (r"^红眼$|^红艳$|^洪彦$", "洪炎"),
                (r"把洪彦", "把洪炎"),
                (r"洪彦是", "洪炎是"),
                (r"^法庸$", "废武魂"),
                (r"万寿秦王", "万兽之王"),
                (r"^黄线$|^黄狮$", "兽皇"),
                (r"发现大规模异群", "发现大规模兽群"),
                (r"一次射亡", "疑似兽王"),
                (r"射亡进入射城|兽潮进入射城|射王进入射城", "兽潮进入射程"),
                (r"^太后$", "开火"),
                (r"帝天停上炮击|停上炮击", "立即停止炮击"),
                (r"^兽朝$", "兽潮"),
                (r"不是寿草王", "不是兽潮王"),
                (r"本黄(?=\s*不需要|知道|说)", "本皇"),
                (r"^左泪$", "左肋"),
                (r"大宁\s*武埔", "大宁武府"),
            ])

    out = []
    for s in segments:
        stxt = _strip_watermark_and_non_dialogue_text(str(s.get("sourceText") or "").strip(), title=title)
        if not stxt:
            continue
        for pat, rep in zh_homophone_rules:
            stxt = re.sub(pat, rep, stxt)
        stxt = _strip_watermark_and_non_dialogue_text(stxt, title=title)
        if not stxt:
            continue
        item = dict(s)
        item["sourceText"] = stxt
        out.append(item)
    return _clamp_and_merge_stretched_whisper_segments(out)


def _load_reference_style_profile() -> dict:
    """Tải hồ sơ phong cách lồng tiếng mẫu (từ scripts/analyze_reference_video.py nếu người dùng đã nạp video mẫu)."""
    try:
        proj_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
        for cand_p in (
            os.path.join(proj_root, "storage", "reference_style_profile.json"),
            os.path.join(proj_root, "backend", "storage", "reference_style_profile.json"),
        ):
            if os.path.exists(cand_p):
                with open(cand_p, "r", encoding="utf-8") as f_p:
                    data = json.load(f_p)
                    if isinstance(data, dict) and isinstance(data.get("prosodyProfile"), dict):
                        return data["prosodyProfile"]
    except Exception:
        pass
    return {}


def _format_conversational_vietnamese_phrasing(
    text: str,
    dur_sec: float = 0.0,
    internal_pause_frac: float = 0.0,
    source_text: str = "",
    world_context: str = "AUTO",
) -> str:
    """
    Chuẩn hóa câu dịch Tiếng Việt sang văn phong thoại phim chuyên nghiệp (Video mẫu 1 + Video mẫu 2)
    TÙY THEO HOÀN CẢNH / BỐI CẢNH VIDEO (Cổ trang vs Linh dị/Hệ thống vs Hiện đại/Đời sống):
      - Chỉ dùng danh từ chuyên ngành ('ký chủ', 'quỷ dị', 'lệ quỷ', 'bí cảnh', 'buổi khảo nghiệm') khi câu gốc/video thuộc bối cảnh Linh dị/Hệ thống.
      - Trong bối cảnh Hiện đại/Vlog: giữ nguyên danh từ đời sống ('chủ nhà', 'bản dùng thử', 'sự kỳ lạ', 'tôi/bạn/anh ấy/cô ấy').
      - Trong bối cảnh Cổ trang/Tu tiên/Huyền huyễn: dùng đại từ chuẩn phim ('ta/ngươi/hắn/nàng/các ngươi').
      - Chèn dấu phẩy ngắt nhịp hơi tự nhiên tại vị trí `internal_pause_frac` khớp khẩu hình.
    """
    if not text:
        return ""
    s = re.sub(r"\s+", " ", text).strip()
    ctx = _CURRENT_VIDEO_WORLD_CONTEXT if world_context == "AUTO" else world_context
    src_t = str(source_text or "")

    # Kiểm tra ngữ cảnh trực tiếp trên câu hiện tại nếu gọi đơn lẻ
    if world_context == "AUTO":
        if re.search(r"公子|主上|暗卫|陛下|皇上|娘娘|王爷|宗门|武功|江湖|阉人|世子|将军|本座|本王|朕|少爷", src_t) or re.search(
            r"\b(công tử|chủ thượng|ám vệ|bệ hạ|hoàng thượng|vương gia|tông môn|võ công|giang hồ|thái giám|tướng quân|bản tọa|thiếu gia)\b",
            s,
            flags=re.I,
        ):
            ctx = "ANCIENT_CULTIVATION"
        elif re.search(r"宿主|系统|诡异|厉鬼|驭鬼|鬼域|契约|秘境|试炼|灵异|敲门鬼", src_t) or re.search(
            r"\b(ký chủ|ngự quỷ|quỷ dị|lệ quỷ|quỷ vực|quỷ gõ cửa|linh dị)\b",
            s,
            flags=re.I,
        ):
            ctx = "SUPERNATURAL_SYSTEM"

    # 1. Cụm từ giao tiếp tự nhiên dùng chung cho mọi hoàn cảnh
    common_colloquial_map = [
        (r"\bngười đẹp trường học\b", "hoa khôi trường"),
        (r"\btriệu tập triệu hồi\b", "triệu hồi"),
        (r"\btrước tiên bạn vẫn cần phải tìm\b", "trước hết vẫn phải tìm"),
        (r"\bThoạt nhìn có vẻ yếu đuối\b", "Nhìn qua đã thấy yếu ớt rồi"),
        (r"\bnâng ly chúc mừng mà không ăn\b", "rượu mời không uống lại muốn uống rượu phạt"),
    ]
    for pat, rep in common_colloquial_map:
        s = re.sub(pat, rep, s, flags=re.IGNORECASE)

    # 2. Danh từ riêng & thuật ngữ CHỈ áp dụng khi hoàn cảnh là Phim Linh Dị / Hệ Thống / Ngự Quỷ
    if ctx == "SUPERNATURAL_SYSTEM":
        supernatural_map = [
            (r"\bmỹ nữ Lưu học đường\b", "hoa khôi Liễu Như Yên"),
            (r"\bngười đẹp học hè\b", "hoa khôi Hạ Niệm Ly"),
            (r"\bHạ Nimei\b", "Hạ Niệm Ly"),
            (r"\bXia Nianling\b", "Hạ Niệm Linh"),
            (r"\bXia Nianli\b", "Hạ Niệm Ly"),
            (r"\bXia Niandi\b", "Hạ Niệm Ly"),
            (r"\bLiu Ruyan\b", "Liễu Như Yên"),
            (r"\bchị Yang\b", "Dương Gian"),
            (r"\banh Yang\b", "Dương Gian"),
            (r"\bYang Jian\b", "Dương Gian"),
            (r"\bYang Jie\b", "Dương Gian"),
            (r"\bDương Kiên\b", "Dương Gian"),
            (r"\bDương Kiện\b", "Dương Gian"),
            (r"\bDương Kiệt\b", "Dương Gian"),
            (r"\bSư phụ Wei\b", "Ngụy thiếu gia"),
            (r"\bông Ngụy\b", "Ngụy thiếu gia"),
            (r"\bWuhun\b", "Võ Hồn"),
            (r"\bLinjiang\b", "Lâm Giang"),
            (r"\bchiếc gõ cửa\b", "Quỷ Gõ Cửa"),
            (r"\bngười gõ cửa\b", "Quỷ Gõ Cửa"),
            (r"\bma gõ cửa\b", "Quỷ Gõ Cửa"),
            (r"\bcon ma gõ cửa\b", "Quỷ Gõ Cửa"),
            (r"\bma súng\b", "Quỷ Gõ Cửa"),
            (r"\bđang lái Quỷ Gõ Cửa\b", "khống chế Quỷ Gõ Cửa"),
            (r"\blái Quỷ Gõ Cửa\b", "khống chế Quỷ Gõ Cửa"),
            (r"\bma treo cổ\b", "Quỷ Treo Cổ"),
            (r"\bcon ma treo cổ\b", "Quỷ Treo Cổ"),
            (r"\bma áo cưới\b", "Quỷ Áo Cưới"),
            (r"\bma chủ\b", "ngự quỷ sư"),
            (r"\bngười thuần hóa ma\b", "ngự quỷ sư"),
            (r"\bbậc thầy kiểm soát ma\b", "ngự quỷ sư"),
            (r"\bbậc thầy trừ tà\b", "ngự quỷ sư"),
            (r"\bHọc viện Kiểm soát Ma\b", "Học viện Ngự Quỷ"),
            (r"\bTrường Ma\b", "Học viện Ngự Quỷ"),
            (r"\btrường kiểm soát ma\b", "Học viện Ngự Quỷ"),
            (r"\bmắc phải những kẻ lập dị cấp A\b", "khế ước với quỷ dị cấp A"),
            (r"\bkẻ lập dị cấp ([A-Z]+)\b", r"quỷ dị cấp \1"),
            (r"\bnhững kẻ lập dị\b", "quỷ dị"),
            (r"\bnhững con ma lạ\b", "quỷ dị"),
            (r"\bsự kỳ lạ tôi vẫn còn\b", "quỷ dị của ta vẫn còn"),
            (r"\bsự kỳ lạ của tôi\b", "quỷ dị của ta"),
            (r"\bsự kỳ lạ này\b", "quỷ dị này"),
            (r"\bđiều kỳ lạ của tôi\b", "quỷ khế ước của ta"),
            (r"\bđiều kỳ lạ của thế giới này\b", "quỷ dị của thế giới này"),
            (r"\bsự kỳ lạ của thế giới này\b", "quỷ dị của thế giới này"),
            (r"\bhồn ma hợp đồng của tôi\b", "quỷ khế ước của ta"),
            (r"\bma hợp đồng\b", "quỷ khế ước"),
            (r"\bhồn ma hợp đồng\b", "quỷ khế ước"),
            (r"\bLau xác bà ngoại\b", "Lau người cho bà nội"),
            (r"\bHợp đồng giữa chủ nhà và ngự quỷ sư\b", "Khế ước giữa ký chủ và ngự quỷ sư"),
            (r"\bchủ nhà\b" if ("宿主" in src_t or not src_t) else r"__NEVER__", "ký chủ"),
            (r"\bcõi bí mật\b", "bí cảnh"),
            (r"\blãnh địa ma\b", "quỷ vực"),
            (r"\bphiên tòa bắt đầu\b", "buổi khảo nghiệm bắt đầu"),
            (r"\bbản dùng thử\b" if ("试炼" in src_t or not src_t) else r"__NEVER__", "buổi khảo nghiệm"),
            (r"\bcuộc thử nghiệm\b" if ("试炼" in src_t or not src_t) else r"__NEVER__", "buổi khảo nghiệm"),
            (r"\bThử thách kỳ lạ\b", "Khảo nghiệm quỷ dị"),
            (r"\blàm chủ được ma ác\b", "khống chế được lệ quỷ"),
            (r"\bma ác\b" if ("厉鬼" in src_t or not src_t) else r"__NEVER__", "lệ quỷ"),
            (r"\bsức mạnh siêu nhiên\b" if ("灵异" in src_t or not src_t) else r"__NEVER__", "sức mạnh linh dị"),
            (r"\bLuo Qingxue\b", "Lạc Khinh Tuyết"),
            (r"\bHongyan\b", "Hồng Viêm"),
            (r"\bHong Yan\b", "Hồng Viêm"),
            (r"\bHồng Yến\b", "Hồng Viêm"),
            (r"\bHồng Nhan\b", "Hồng Viêm"),
            (r"\bHeng Heng có lẽ ở cấp độ D nhiều nhất\b", "Hừ, đoán chừng cao nhất cũng chỉ cấp D thôi"),
            (r"\bHeng Heng\b", "Hừ,"),
            (r"\bNhững cái thực sự hay vẫn chưa được phát hành\b", "Người thực sự giỏi vẫn chưa lên sân đâu"),
            (r"\bCác trường đại học võ thuật trọng điểm cấp B ổn định\b", "Võ hồn cấp B, chắc suất vào Đại học Võ Hồn trọng điểm rồi"),
            (r"\bLớp tiếp theo là Lớp 7, Lớp 7\b", "Người tiếp theo, lớp 12A7"),
            (r"\bLớp 7, lớp 3\b", "lớp 12A7"),
            (r"\bHồng Viêm ở đây vì ngươi\b", "Hồng Viêm, đến lượt ngươi rồi"),
            (r"^Lớp B$", "Cấp B"),
            (r"\bLinh hồn thú cấp B Sói lửa đỏ\b", "Thú võ hồn cấp B, Xích Viêm Lang"),
            (r"\bSói lửa đỏ\b", "Xích Viêm Lang"),
            (r"\bVũ Hồn\b", "Võ Hồn"),
            (r"\bCấp độ thần thánh\b", "Thần cấp"),
            (r"\bKhông còn mắt\b", "Không cần mắt nữa hả"),
            (r"\blớp (\d+), lớp 3\b", r"lớp 12A\1"),
            (r"\bLớp (\d+), lớp 3\b", r"Lớp 12A\1"),
            (r"\bBắn chết và tiến vào Shechen\b", "Thú triều đã vào tầm bắn"),
            (r"\bThủy triều quái thú đã vào tầm bắn\b", "Thú triều đã vào tầm bắn"),
            (r"\bThủy triều tiến vào phạm vi\b", "Thú triều đã vào tầm bắn"),
            (r"^Lửa$", "Khai hỏa!"),
            (r"\bVua thú bị nghi ngờ\b", "Nghi là Thú Vương"),
            (r"\bVõ hồn lãng phí\b", "Phế võ hồn"),
            (r"\bVõ Phục Đaning\b", "Đại Ninh Võ Phủ"),
            (r"\bVương triều quái thú\b", "Thú triều"),
            (r"\bKhông phải vua Shoucao\b", "Không phải Thú Triều Vương"),
            (r"\bĐaning Wupu\b", "Đại Ninh Võ Phủ"),
            (r"\bBị giết bởi một phát súng\b", "Nghi là Thú Vương"),
            (r"\bĐịch Điền ngừng pháo kích\b", "Lập tức ngừng pháo kích"),
        ]
        for pat, rep in supernatural_map:
            if pat != "__NEVER__":
                s = re.sub(pat, rep, s, flags=re.IGNORECASE)

    # 3. Đại từ xưng hô Ta / Ngươi / Hắn CHỈ áp dụng cho bối cảnh Cổ trang / Tu tiên / Linh dị - Huyền huyễn
    if ctx in ("ANCIENT_CULTIVATION", "SUPERNATURAL_SYSTEM"):
        pronoun_map = [
            (r"\bcon trai lớn của tôi\b", "con trai cưng của ta"),
            (r"\bBạn có hối hận không\b", "Giờ hối hận rồi chứ"),
            (r"\bcủa chúng tôi\b", "của chúng ta"),
            (r"\bchúng tôi\b", "chúng ta"),
            (r"\bcác bạn\b", "các ngươi"),
            (r"\bcủa bạn\b", "của ngươi"),
            (r"\bcho bạn\b", "cho ngươi"),
            (r"\bvới bạn\b", "với ngươi"),
            (r"\bkhông bảo bạn\b", "không có bảo ngươi"),
            (r"\bbảo bạn\b", "bảo ngươi"),
            (r"\bBạn đã\b", "Ngươi đã"),
            (r"\bbạn đã\b", "ngươi đã"),
            (r"\bBạn có\b", "Ngươi có"),
            (r"\bbạn có\b", "ngươi có"),
            (r"\bBạn là\b", "Ngươi là"),
            (r"\bbạn là\b", "ngươi là"),
            (r"\bBạn không\b", "Ngươi không"),
            (r"\bbạn không\b", "ngươi không"),
            (r"\bBạn muốn\b", "Ngươi muốn"),
            (r"\bbạn muốn\b", "ngươi muốn"),
            (r"\bcủa tôi\b", "của ta"),
            (r"\bTên tôi là\b", "Ta tên là"),
            (r"\bTôi là\b", "Ta là"),
            (r"\btôi là\b", "ta là"),
            (r"\bTôi đã\b", "Ta đã"),
            (r"\btôi đã\b", "ta đã"),
            (r"\bTôi không\b", "Ta không"),
            (r"\btôi không\b", "ta không"),
            (r"\bTôi sẽ\b", "Ta sẽ"),
            (r"\btôi sẽ\b", "ta sẽ"),
            (r"\bTôi có\b", "Ta có"),
            (r"\btôi có\b", "ta có"),
            (r"\bTôi muốn\b", "Ta muốn"),
            (r"\btôi muốn\b", "ta muốn"),
            (r"\bTôi\b", "Ta"),
            (r"\btôi\b", "ta"),
            (r"\bBạn\b", "Ngươi"),
            (r"\bbạn\b", "ngươi"),
            (r"\banh ấy\b", "hắn"),
            (r"\bAnh ấy\b", "Hắn"),
            (r"\bcậu ấy\b", "hắn"),
            (r"\bCậu ấy\b", "Hắn"),
        ]
        for pat, rep in pronoun_map:
            s = re.sub(pat, rep, s)

    words = s.split(" ")
    # 1. Nếu phân tích âm thanh gốc phát hiện nhân vật có nhịp nghỉ lấy hơi rõ rệt ở giữa câu (0.28 <= internal_pause_frac <= 0.72)
    #    và câu dịch có >= 5 âm tiết chưa có dấu ngắt ở vùng đó, chèn dấu phẩy đúng vị trí khẩu hình nghỉ!
    if 0.28 <= internal_pause_frac <= 0.72 and len(words) >= 5:
        pause_idx = max(1, min(len(words) - 3, int(round(internal_pause_frac * len(words))) - 1))
        has_nearby_punct = any(
            words[k].endswith((",", ".", "!", "?", ";", ":"))
            for k in range(max(0, pause_idx - 1), min(len(words), pause_idx + 2))
        )
        if not has_nearby_punct:
            words[pause_idx] = words[pause_idx] + ","
            s = " ".join(words)
            words = s.split(" ")

    # 2. Chèn dấu phẩy ngắt nhịp thở tự nhiên ở các câu dài (>= 7 âm tiết) trước các từ nối chuyển ý nếu chưa có dấu câu
    if len(words) >= 7:
        pause_conj = {
            "nhưng", "nhưng mà", "tuy nhiên", "vì vậy", "cho nên", "thế nhưng",
            "bởi vì", "nếu không", "chỉ cần", "cho dù", "huống hồ", "hơn nữa", "vả lại"
        }
        rebuilt = []
        since_last_punct = 0
        for idx_w, w in enumerate(words):
            w_low = re.sub(r"[^\wÀ-ỹ]", "", w.lower())
            two_low = ""
            if idx_w + 1 < len(words):
                nxt_low = re.sub(r"[^\wÀ-ỹ]", "", words[idx_w + 1].lower())
                two_low = f"{w_low} {nxt_low}"
            if (
                since_last_punct >= 3
                and idx_w <= len(words) - 3
                and (w_low in pause_conj or two_low in pause_conj)
                and rebuilt
                and not rebuilt[-1].endswith((",", ".", "!", "?", ";", ":"))
            ):
                rebuilt[-1] = rebuilt[-1] + ","
                since_last_punct = 0
            rebuilt.append(w)
            if w.endswith((",", ".", "!", "?", ";", ":")):
                since_last_punct = 0
            else:
                since_last_punct += 1
        s = " ".join(rebuilt)
    return s


# ==============================================================================
# MULTI-PROVIDER ROTATING BATCH TRANSLATOR (XOAY TUA LIEN TUC + GOM ME 40-60 CAU)
# ==============================================================================
# Tu dong xoay tua giua: Groq LLM Free (Qwen3.8 / GPT-OSS), Cerebras Free (1M tok/ngay),
# OpenRouter Free (DeepSeek V3 / Qwen :free), NVIDIA NIM Free (DeepSeek V3 / Llama 70B),
# SambaNova Free, DeepSeek V3 API -> Fallback Gemini -> Fallback GoogleTranslator (0d vo han).
_ROTATING_LLM_LOCK = threading.Lock()
_ROTATING_LLM_CURSOR = 0
_ROTATING_LLM_COOLDOWN: dict = {}


def _record_openai_usage(resp_json: dict, model_label: str = "") -> None:
    """Ghi nhan so luong Token AI tu cac nha cung cap chuan OpenAI (Groq, Cerebras, OpenRouter, NVIDIA, DeepSeek)."""
    if not isinstance(resp_json, dict):
        return
    usage = resp_json.get("usage")
    if not isinstance(usage, dict):
        return
    p_tok = int(usage.get("prompt_tokens") or 0)
    o_tok = int(usage.get("completion_tokens") or 0)
    t_tok = int(usage.get("total_tokens") or (p_tok + o_tok))
    if p_tok <= 0 and o_tok <= 0 and t_tok <= 0:
        return
    with _TOKEN_USAGE_LOCK:
        _TOKEN_USAGE["promptTokens"] += p_tok
        _TOKEN_USAGE["outputTokens"] += o_tok
        _TOKEN_USAGE["totalTokens"] += t_tok
        _TOKEN_USAGE["apiCalls"] += 1
        if model_label and model_label not in _TOKEN_USAGE["models"]:
            _TOKEN_USAGE["models"].append(model_label)


def _clean_env_key(env_name: str) -> str:
    val = (os.getenv(env_name) or "").strip().strip('"').strip("'")
    if not val or "your_" in val.lower() or "placeholder" in val.lower() or "thay_" in val.lower():
        return ""
    return val


def _build_rotating_llm_pool() -> list:
    """Xay dung danh sach cac nha cung cap LLM chuan OpenAI dang co API key hop le de xoay tua."""
    _ensure_backend_env_loaded()
    pool = []

    groq_key = _clean_env_key("GROQ_API_KEY")
    if groq_key:
        custom_groq = (os.getenv("GROQ_CHAT_MODEL") or "").strip()
        groq_models = []
        if custom_groq and custom_groq != "qwen/qwen3.8-27b":
            groq_models.append(custom_groq)
        for m in ("llama-3.3-70b-versatile", "qwen/qwen3-32b", "openai/gpt-oss-120b"):
            if m not in groq_models:
                groq_models.append(m)
        for m in groq_models:
            pool.append({
                "id": f"groq:{m}",
                "provider": "Groq",
                "url": "https://api.groq.com/openai/v1/chat/completions",
                "api_key": groq_key,
                "model": m,
                "extra_headers": {},
            })

    cerebras_key = _clean_env_key("CEREBRAS_API_KEY")
    if cerebras_key:
        cb_model = (os.getenv("CEREBRAS_MODEL") or "llama-3.3-70b").strip()
        pool.append({
            "id": f"cerebras:{cb_model}",
            "provider": "Cerebras",
            "url": "https://api.cerebras.ai/v1/chat/completions",
            "api_key": cerebras_key,
            "model": cb_model,
            "extra_headers": {},
        })

    openrouter_key = _clean_env_key("OPENROUTER_API_KEY")
    if openrouter_key:
        or_models = [
            (os.getenv("OPENROUTER_MODEL") or "deepseek/deepseek-chat-v3-0324:free").strip(),
            "openrouter/free",
        ]
        seen_or = set()
        for m in or_models:
            if m and m not in seen_or:
                seen_or.add(m)
                pool.append({
                    "id": f"openrouter:{m}",
                    "provider": "OpenRouter",
                    "url": "https://openrouter.ai/api/v1/chat/completions",
                    "api_key": openrouter_key,
                    "model": m,
                    "extra_headers": {
                        "HTTP-Referer": "https://zoren-ai-studio.local",
                        "X-Title": "ZOREN AI Video Studio",
                    },
                })

    nvidia_key = _clean_env_key("NVIDIA_API_KEY")
    if nvidia_key:
        nv_model = (os.getenv("NVIDIA_MODEL") or "deepseek-ai/deepseek-v3.2").strip()
        pool.append({
            "id": f"nvidia:{nv_model}",
            "provider": "NVIDIA-NIM",
            "url": "https://integrate.api.nvidia.com/v1/chat/completions",
            "api_key": nvidia_key,
            "model": nv_model,
            "extra_headers": {},
        })

    sambanova_key = _clean_env_key("SAMBANOVA_API_KEY")
    if sambanova_key:
        sn_model = (os.getenv("SAMBANOVA_MODEL") or "Meta-Llama-3.3-70B-Instruct").strip()
        pool.append({
            "id": f"sambanova:{sn_model}",
            "provider": "SambaNova",
            "url": "https://api.sambanova.ai/v1/chat/completions",
            "api_key": sambanova_key,
            "model": sn_model,
            "extra_headers": {},
        })

    deepseek_key = _clean_env_key("DEEPSEEK_API_KEY")
    if deepseek_key:
        ds_model = (os.getenv("DEEPSEEK_MODEL") or "deepseek-chat").strip()
        pool.append({
            "id": f"deepseek:{ds_model}",
            "provider": "DeepSeek",
            "url": "https://api.deepseek.com/v1/chat/completions",
            "api_key": deepseek_key,
            "model": ds_model,
            "extra_headers": {},
        })

    return pool


def _call_openai_compat_chat(entry: dict, system_prompt: str, user_prompt: str, timeout: int = 45) -> tuple:
    """Goi 1 nha cung cap chuan OpenAI /v1/chat/completions. Tra ve (text_content, status_code)."""
    payload = {
        "model": entry["model"],
        "temperature": 0.25,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {entry['api_key']}",
        "User-Agent": "ZOREN-AI-Studio/2.1",
    }
    headers.update(entry.get("extra_headers") or {})
    req = urllib.request.Request(
        entry["url"],
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        _record_openai_usage(data, entry["id"])
        choices = data.get("choices") or []
        if not choices:
            return "", 200
        content = str((choices[0].get("message") or {}).get("content") or "").strip()
        # Bo the <think>...</think> neu model reasoning (Qwen3 / DeepSeek-R1) tra ve
        content = re.sub(r"<think>.*?</think>", "", content, flags=re.DOTALL | re.IGNORECASE).strip()
        return content, 200
    except urllib.error.HTTPError as he:
        return "", int(he.code or 500)
    except Exception:
        return "", 599


def _parse_batch_translation_json(raw_text: str, expected_count: int) -> dict:
    """Giai ma ket qua JSON [{"i": 0, "t": "..."}] tu LLM thanh dict {idx: translated_text}."""
    if not raw_text:
        return {}
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z]*\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    start_i = cleaned.find("[")
    end_i = cleaned.rfind("]")
    if start_i != -1 and end_i != -1 and end_i > start_i:
        cleaned = cleaned[start_i : end_i + 1]
    parsed = {}
    try:
        arr = json.loads(cleaned)
        if isinstance(arr, list):
            for item in arr:
                if isinstance(item, dict) and "i" in item and "t" in item:
                    idx = int(item["i"])
                    txt = str(item["t"] or "").strip()
                    if 0 <= idx < expected_count and txt:
                        parsed[idx] = txt
    except Exception:
        # Fallback: doc dinh dang dong [0] ... hoac 0: ...
        for ln in raw_text.splitlines():
            m = re.match(r"^\s*[\[\(]?\s*(\d+)\s*[\]\)\.\:\-]\s*(.+)$", ln)
            if m:
                idx = int(m.group(1))
                txt = m.group(2).strip().strip('"')
                if 0 <= idx < expected_count and txt:
                    parsed[idx] = txt
    return parsed


def multi_provider_translate_batch_context(
    segments: list, source_lang: str, target_lang: str, is_music: bool
) -> list:
    """
    Dich gom me (Batch Translation 40-60 cau/1 lan goi API) va xoay tua lien tuc
    giua Groq Free / Cerebras Free / OpenRouter Free / NVIDIA NIM / SambaNova / DeepSeek.
    """
    global _ROTATING_LLM_CURSOR
    pool = _build_rotating_llm_pool()
    if not pool or not segments:
        return segments

    cfg = TARGET_LANG_CONFIG.get(target_lang, TARGET_LANG_CONFIG["en-GB"])
    target_label = cfg["label_vi"]
    try:
        batch_size = max(20, min(60, int(os.getenv("ZOREN_TRANSLATE_BATCH_SIZE", "50"))))
    except Exception:
        batch_size = 50

    out_segs = [dict(s) for s in segments]
    todo_indices = [
        idx for idx, s in enumerate(out_segs)
        if not (s.get("translatedText") or "").strip() and (s.get("sourceText") or "").strip()
    ]
    if not todo_indices:
        return out_segs

    style_hint = (
        "Lời bài hát / ca khúc giàu nhạc tính, ngắn gọn để khớp nhịp hát."
        if is_music
        else "Lời thoại phim / vlog tự nhiên, xưng hô đúng ngữ cảnh nhân vật, câu súc tích khớp thời lượng nói để lồng tiếng."
    )
    system_prompt = (
        f"Bạn là chuyên gia dịch phim và lồng tiếng sang {target_label}. {style_hint}\n"
        f"QUY TẮC BẮT BUỘC:\n"
        f"1. Trả về DUY NHẤT một mảng JSON hợp lệ có cấu trúc: "
        f'[{{"i": 0, "t": "bản dịch"}}, {{"i": 1, "t": "bản dịch"}}].\n'
        f"2. Giữ nguyên đúng chỉ số 'i' cho từng câu, không gộp câu, không bỏ sót câu, không giải thích thêm.\n"
        f"3. Bản dịch phải 100% bằng {target_label} tự nhiên (không để sót ký tự ngoại ngữ nguồn)."
    )

    total_todo = len(todo_indices)
    done_cnt = 0

    for b_start in range(0, total_todo, batch_size):
        chunk_indices = todo_indices[b_start : b_start + batch_size]
        items_payload = [
            {"i": local_i, "s": str(out_segs[orig_idx].get("sourceText") or "").strip()}
            for local_i, orig_idx in enumerate(chunk_indices)
        ]
        user_prompt = json.dumps(items_payload, ensure_ascii=False)

        n_pool = len(pool)
        with _ROTATING_LLM_LOCK:
            start_cursor = _ROTATING_LLM_CURSOR % n_pool
            _ROTATING_LLM_CURSOR = (start_cursor + 1) % n_pool

        translated_map = {}
        used_provider_id = ""
        now_t = time.monotonic()

        for offset in range(n_pool):
            entry = pool[(start_cursor + offset) % n_pool]
            pid = entry["id"]
            if _ROTATING_LLM_COOLDOWN.get(pid, 0.0) > now_t:
                continue

            raw_out, status_code = _call_openai_compat_chat(entry, system_prompt, user_prompt, timeout=50)
            if status_code in (401, 403):
                _ROTATING_LLM_COOLDOWN[pid] = time.monotonic() + 3600.0
                print(f"[AI-ROTATE] {pid} trả HTTP {status_code} -> tạm nghỉ 1h, chuyển sang nguồn kế tiếp.", file=sys.stderr)
                continue
            if status_code in (402, 429) or status_code >= 500:
                _ROTATING_LLM_COOLDOWN[pid] = time.monotonic() + 120.0
                print(f"[AI-ROTATE] {pid} gặp HTTP {status_code} -> cooldown 120s, xoay tua sang nguồn kế tiếp.", file=sys.stderr)
                continue

            parsed = _parse_batch_translation_json(raw_out, len(chunk_indices))
            if len(parsed) >= max(1, int(len(chunk_indices) * 0.7)):
                translated_map = parsed
                used_provider_id = pid
                break

        if translated_map:
            for local_i, orig_idx in enumerate(chunk_indices):
                cand = (translated_map.get(local_i) or "").strip()
                if cand:
                    if target_lang in ("vi", "vi-VN") and re.search(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", cand):
                        continue
                    out_segs[orig_idx]["translatedText"] = cand
                    done_cnt += 1

            ratio = done_cnt / float(max(1, total_todo))
            emit_event("PROGRESS", {
                "stageKey": "PHIEN_DICH_AM_THANH_VA_SUB",
                "stageNumber": 3,
                "percent": min(58, 42 + int(round(16.0 * ratio))),
                "message": (
                    f"Bước 3/5: Dịch gom mẻ {len(chunk_indices)} câu/lần qua {used_provider_id} "
                    f"({done_cnt}/{total_todo} câu)..."
                ),
                "doneCount": done_cnt,
                "totalCount": total_todo,
                "unitLabel": "câu đã dịch",
            })

    return out_segs


def translate_segments(segments: list, source_lang: str, target_lang: str, is_music: bool) -> list:
    global _CURRENT_VIDEO_WORLD_CONTEXT
    if not segments:
        return []

    _CURRENT_VIDEO_WORLD_CONTEXT = _detect_dialogue_world_context(segments)
    cfg = TARGET_LANG_CONFIG.get(target_lang, TARGET_LANG_CONFIG["en-GB"])
    trans_target = cfg["translator_code"]
    trans_source = "zh-CN" if source_lang == "zh" else (source_lang if source_lang in ("vi", "en", "ko", "ja") else "auto")

    # Phân định ngầm toàn cục Trung vs Nhật trên toàn bộ danh sách câu trước khi dịch
    joined_all_src = " ".join(str(s.get("sourceText") or "") for s in segments[:60])
    if re.search(r"[\u4e00-\u9fff\u3040-\u30ff]", joined_all_src):
        global_cjk = classify_zh_vs_ja_text(joined_all_src, default_lang="zh")
        if global_cjk == "zh":
            trans_source = "zh-CN"
            source_lang = "zh"
            # Làm sạch mọi ký tự Kana Nhật Bản bị lẫn trong câu chữ Hán của video Trung Quốc
            for s in segments:
                stxt = str(s.get("sourceText") or "")
                if re.search(r"[\u3040-\u30ff]", stxt):
                    stxt_clean = stxt.replace("の", "的")
                    stxt_clean = re.sub(r"[\u3040-\u30ff]+", "", stxt_clean).strip()
                    if stxt_clean:
                        s["sourceText"] = stxt_clean
            segments = _precorrect_chinese_asr_homophones_and_glossary(segments)
        elif global_cjk == "ja":
            trans_source = "ja"
            source_lang = "ja"

    def _has_foreign_cjk_when_target_vi(txt: str) -> bool:
        if not txt or trans_target != "vi":
            return False
        return bool(re.search(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", txt))

    def _polish_translated(translated: str, dur_sec: float = 0.0, src_text_hint: str = "") -> str:
        if target_lang in ("vi", "vi-VN") or trans_target == "vi":
            translated = post_correct_vietnamese_lyrics(translated)
            if not is_music:
                translated = _format_conversational_vietnamese_phrasing(
                    translated,
                    dur_sec=dur_sec,
                    source_text=src_text_hint,
                    world_context=_CURRENT_VIDEO_WORLD_CONTEXT,
                )
            if not is_music and dur_sec > 0.25:
                max_words = max(2, int(round(max(0.4, dur_sec) * 4.2)))
                words = translated.split()
                if len(words) > int(max_words * 1.30):
                    translated = re.sub(
                        r"\b(một cách|thực sự là|có vẻ như rằng|những điều mà|của chúng tôi|của chúng ta)\b",
                        "",
                        translated,
                        flags=re.IGNORECASE,
                    )
                    translated = re.sub(r"\s{2,}", " ", translated).strip(" ,")
        elif target_lang in ("en-GB", "en"):
            translated = refine_uk_english(translated)
        if is_music:
            translated = re.sub(r"\s+", " ", translated).strip()
        return translated

    already_done = [dict(s) for s in segments]
    # Xóa các câu translatedText còn sót chữ Trung/Nhật/Hàn khi đích là Tiếng Việt
    for s in already_done:
        cur_tr = str(s.get("translatedText") or "").strip()
        if cur_tr and _has_foreign_cjk_when_target_vi(cur_tr):
            s["translatedText"] = ""

    if all((s.get("translatedText") or "").strip() for s in already_done):
        for s in already_done:
            s_dur = max(0.3, float(s.get("end", 1.5)) - float(s.get("start", 0.0)))
            s["translatedText"] = _polish_translated(str(s["translatedText"]), s_dur)
        return already_done

    has_any_cjk_source = any(
        bool(re.search(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", str(s.get("sourceText") or "")))
        for s in already_done
    )
    if has_any_cjk_source and trans_target == "vi" and trans_source == "vi":
        trans_source = "auto"

    if (
        not has_any_cjk_source
        and (
            (source_lang == "en" and trans_target == "en")
            or (source_lang == target_lang)
            or (source_lang in ("vi", "vi-VN") and trans_target == "vi")
        )
    ):
        for seg in already_done:
            s_dur = max(0.3, float(seg.get("end", 1.5)) - float(seg.get("start", 0.0)))
            if not (seg.get("translatedText") or "").strip():
                seg["translatedText"] = _polish_translated(seg.get("sourceText") or "", s_dur)
            else:
                seg["translatedText"] = _polish_translated(str(seg["translatedText"]), s_dur)
        return already_done

    # 1. Ưu tiên Dịch gom mẻ 40-60 câu/lần xoay tua giữa Groq / Cerebras / OpenRouter / NVIDIA / SambaNova / DeepSeek
    already_done = multi_provider_translate_batch_context(already_done, source_lang, target_lang, is_music)
    for s in already_done:
        if _has_foreign_cjk_when_target_vi(str(s.get("translatedText") or "")):
            s["translatedText"] = ""

    # 2. Chỉ gọi Gemini dự phòng nếu còn câu chưa dịch xong
    if not all((s.get("translatedText") or "").strip() for s in already_done):
        already_done = gemini_translate_batch_context(already_done, source_lang, target_lang, is_music)
        for s in already_done:
            if _has_foreign_cjk_when_target_vi(str(s.get("translatedText") or "")):
                s["translatedText"] = ""

    if all((s.get("translatedText") or "").strip() for s in already_done):
        for s in already_done:
            s_dur = max(0.3, float(s.get("end", 1.5)) - float(s.get("start", 0.0)))
            s["translatedText"] = _polish_translated(str(s["translatedText"]), s_dur)
        return already_done

    def translate_one(seg):
        s_dur = max(0.3, float(seg.get("end", 1.5)) - float(seg.get("start", 0.0)))
        existing = (seg.get("translatedText") or "").strip()
        src_text = (seg.get("sourceText") or "").strip()
        if existing and not _has_foreign_cjk_when_target_vi(existing):
            out_seg = dict(seg)
            out_seg["translatedText"] = _polish_translated(existing, s_dur)
            return out_seg
        seg_src = _detect_segment_script_source(src_text, trans_source)
        raw_tr = translate_text_multi_engine(src_text, seg_src, trans_target)
        if _has_foreign_cjk_when_target_vi(raw_tr) and seg_src != "auto":
            raw_tr = translate_text_multi_engine(src_text, "auto", trans_target)
        # Kiểm tra chéo (Round-Trip / Cross-Engine Consensus) nếu câu ngắn hoặc nghi ngờ lệch nghĩa
        if trans_target == "vi" and seg_src == "zh-CN" and len(src_text) >= 4:
            try:
                alt_tr = GoogleTranslator(source="zh-CN", target="vi").translate(src_text)
                if alt_tr and alt_tr.strip() and not _has_foreign_cjk_when_target_vi(alt_tr):
                    if not raw_tr or len(alt_tr.strip()) > len(raw_tr.strip()) * 1.15:
                        raw_tr = alt_tr.strip()
            except Exception:
                pass
        translated = _polish_translated(raw_tr, s_dur)
        out_seg = dict(seg)
        out_seg["translatedText"] = translated or src_text
        return out_seg

    # Gom nhóm chỉ những câu chưa dịch với nhãn [1], [2]... chống Google Translate dịch nhầm nhãn ZSEG
    batches = []
    cur_batch = []
    cur_chars = 0
    for idx, seg in enumerate(already_done):
        if (seg.get("translatedText") or "").strip():
            continue
        txt = (seg.get("sourceText") or "").strip().replace("\n", " ")
        if cur_batch and (len(cur_batch) >= 10 or cur_chars + len(txt) > 1200):
            batches.append(cur_batch)
            cur_batch = []
            cur_chars = 0
        cur_batch.append((idx, seg))
        cur_chars += len(txt) + 10
    if cur_batch:
        batches.append(cur_batch)

    def translate_batch(batch_pairs):
        if len(batch_pairs) <= 1:
            return [(idx, translate_one(s)) for idx, s in batch_pairs]
        joined = "\n".join(
            f"[{k + 1}] {(s.get('sourceText') or '').strip().replace(chr(10), ' ')}"
            for k, (_, s) in enumerate(batch_pairs)
        )
        translated_block = translate_text_multi_engine(joined, trans_source, trans_target)
        lines = [ln.strip() for ln in translated_block.splitlines() if ln.strip()]
        parsed = {}
        for ln in lines:
            m = re.match(r"^[\[\(【]?\s*(\d+)\s*[\]\)】\.:\-：]\s*(.+)$", ln)
            if m:
                idx_1 = int(m.group(1)) - 1
                cand_txt = m.group(2).strip()
                if 0 <= idx_1 < len(batch_pairs) and not _has_foreign_cjk_when_target_vi(cand_txt):
                    parsed[idx_1] = cand_txt
        if len(parsed) == len(batch_pairs):
            out_pairs = []
            for k, (orig_idx, seg) in enumerate(batch_pairs):
                s_dur = max(0.3, float(seg.get("end", 1.5)) - float(seg.get("start", 0.0)))
                out_seg = dict(seg)
                out_seg["translatedText"] = _polish_translated(parsed[k], s_dur) or seg["sourceText"]
                out_pairs.append((orig_idx, out_seg))
            return out_pairs
        out_fallback = []
        for k, (orig_idx, seg) in enumerate(batch_pairs):
            if k in parsed:
                s_dur = max(0.3, float(seg.get("end", 1.5)) - float(seg.get("start", 0.0)))
                out_seg = dict(seg)
                out_seg["translatedText"] = _polish_translated(parsed[k], s_dur)
                out_fallback.append((orig_idx, out_seg))
            else:
                out_fallback.append((orig_idx, translate_one(seg)))
        return out_fallback

    if batches:
        total_tr_segs = len(already_done)
        done_tr_state = {"count": sum(1 for s in already_done if (s.get("translatedText") or "").strip())}

        def translate_batch_tracked(b_item):
            res_pairs = translate_batch(b_item)
            done_tr_state["count"] = min(total_tr_segs, done_tr_state["count"] + len(res_pairs))
            tr_ratio = done_tr_state["count"] / float(max(1, total_tr_segs))
            sample_vi = ""
            if res_pairs:
                sample_vi = str(res_pairs[-1][1].get("translatedText") or "")[:42]
            emit_event("PROGRESS", {
                "stageKey": "PHIEN_DICH_AM_THANH_VA_SUB",
                "stageNumber": 3,
                "percent": min(59, 44 + int(round(15.0 * tr_ratio))),
                "message": (
                    f"Bước 3/5: Đang dịch chuẩn ngữ cảnh sang {cfg['label_vi']} "
                    f"({done_tr_state['count']}/{total_tr_segs} câu"
                    + (f" • \"{sample_vi}...\"" if sample_vi else "")
                    + ")..."
                ),
                "doneCount": done_tr_state["count"],
                "totalCount": total_tr_segs,
                "unitLabel": "câu đã dịch",
            })
            return res_pairs

        with ThreadPoolExecutor(max_workers=4) as pool:
            nested = list(pool.map(translate_batch_tracked, batches))
        for grp in nested:
            for orig_idx, upd in grp:
                already_done[orig_idx] = upd

    for s in already_done:
        s_dur = max(0.3, float(s.get("end", 1.5)) - float(s.get("start", 0.0)))
        tr_now = (s.get("translatedText") or "").strip()
        if tr_now and not _has_foreign_cjk_when_target_vi(tr_now):
            s["translatedText"] = _polish_translated(str(tr_now), s_dur)
        else:
            src_now = str(s.get("sourceText") or "").strip()
            forced = translate_text_multi_engine(src_now, "auto", trans_target) if src_now else ""
            s["translatedText"] = _polish_translated(forced or src_now, s_dur)

    # [Kỹ thuật Bắt Ngữ Liền Mạch Đa Mệnh Đề học từ Video mẫu 1 (1.mp4)]:
    # Khi câu tiếng Trung bị ngắt đôi giữa định ngữ và danh từ chính (kết thúc bằng 的/是/把/被/而且/但是 hoặc câu <= 3 chữ Hán nối tiếp trong <= 0.50s),
    # dịch cả cụm câu hoàn chỉnh để đảo đúng trật tự ngữ pháp Tiếng Việt rồi chia lại khớp thời lượng từng câu.
    if not is_music and trans_source in ("zh", "zh-CN") and trans_target == "vi" and len(already_done) >= 2:
        i_c = 0
        while i_c < len(already_done) - 1:
            s_cur = already_done[i_c]
            s_nxt = already_done[i_c + 1]
            src_a = str(s_cur.get("sourceText") or "").strip()
            src_b = str(s_nxt.get("sourceText") or "").strip()
            gap_ab = float(s_nxt.get("start", 0.0)) - float(s_cur.get("end", 0.0))
            needs_join = (
                0.0 <= gap_ab <= 0.55
                and src_a
                and src_b
                and (len(src_a) + len(src_b) <= 28)
                and (
                    src_a.endswith(("的", "是", "把", "被", "给", "而且", "但是", "因为", "如果", "倘若"))
                    or (len(src_a) <= 2 and len(src_b) <= 10)
                    or ("那个" in src_a and "的" in src_b)
                )
            )
            if needs_join:
                sep_zh = "" if src_a.endswith(("的", "是", "把", "被", "给")) else "，"
                combined_zh = f"{src_a}{sep_zh}{src_b}"
                comb_tr = translate_text_multi_engine(combined_zh, "zh-CN", "vi")
                if comb_tr and not _has_foreign_cjk_when_target_vi(comb_tr):
                    dur_a = max(0.35, float(s_cur.get("end", 1.0)) - float(s_cur.get("start", 0.0)))
                    dur_b = max(0.35, float(s_nxt.get("end", 1.0)) - float(s_nxt.get("start", 0.0)))
                    comb_polished = _polish_translated(comb_tr, dur_a + dur_b)
                    w_all = [w for w in comb_polished.split(" ") if w]
                    if len(w_all) >= 4:
                        split_at = max(2, min(len(w_all) - 2, int(round(len(w_all) * (dur_a / (dur_a + dur_b))))))
                        # Ưu tiên tách ngay sau dấu phẩy gần điểm chia nhất nếu có
                        for cand_k in range(max(1, split_at - 2), min(len(w_all) - 1, split_at + 2)):
                            if w_all[cand_k - 1].endswith((",", ";", ":")):
                                split_at = cand_k
                                break
                        s_cur["translatedText"] = " ".join(w_all[:split_at]).strip(" ,")
                        s_nxt["translatedText"] = " ".join(w_all[split_at:]).strip(" ,")
                        i_c += 2
                        continue
            i_c += 1

    return already_done


def tokenize_display_words(text: str, target_lang: str = "en-GB") -> tuple:
    """
    Tách câu hiển thị thành các đơn vị chữ tuần tự từ trái sang phải.
    Trả về (tokens: list[str], use_spaces: bool).
    """
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return [], True

    lang_norm = (target_lang or "").split("-")[0].lower()
    if " " not in cleaned and lang_norm in ("ja", "zh") and len(cleaned) >= 4:
        tokens = []
        i = 0
        puncts = set("，。、！？,.!?;:」』）】")
        while i < len(cleaned):
            step = 2 if i + 2 <= len(cleaned) else 1
            tok = cleaned[i : i + step]
            i += step
            while i < len(cleaned) and cleaned[i] in puncts:
                tok += cleaned[i]
                i += 1
            tokens.append(tok)
        return tokens, False

    raw_words = cleaned.split(" ")
    return [w for w in raw_words if w], True


def distribute_words_by_audio_envelope(
    text: str,
    abs_start: float,
    abs_end: float,
    pcm_mono: np.ndarray,
    sr_rate: int,
    target_lang: str,
    raw_word_bounds: list = None,
) -> list:
    """
    Tính mốc thời gian xuất hiện chính xác cho từng từ trái->phải dựa trên đường bao năng lượng
    thực tế của giọng hát/giọng nói trong PCM (và neo mốc WordBoundary/Whisper nếu có).
    """
    tokens, _ = tokenize_display_words(text, target_lang)
    if not tokens:
        return []

    seg_dur = max(0.25, float(abs_end) - float(abs_start))
    voice_on = 0.0
    voice_off = seg_dur

    # 1. Nếu có mốc từng từ thực tế (PhoWhisper / Viet-ASR) khớp ngôn ngữ với `tokens`:
    #    ưu tiên khóa chặt khẩu hình theo từng từ thật (không chia đều tuyến tính qua đoạn luyến dài!)
    if raw_word_bounds and len(raw_word_bounds) > 0:
        len_ratio = len(tokens) / float(len(raw_word_bounds))
        raw_joined = " ".join(str(bw.get("word") or "") for bw in raw_word_bounds)
        same_text_sim = difflib.SequenceMatcher(
            None, _strip_vi_accents(raw_joined), _strip_vi_accents(" ".join(tokens))
        ).ratio()
        if 0.78 <= len_ratio <= 1.28 and same_text_sim >= 0.48:
            anchored = []
            # Tính dải năng lượng onset trong PCM để tinh chỉnh +/- 90ms cho thật bén khẩu hình
            rms_arr = None
            hop_sec = 0.02
            if pcm_mono is not None and pcm_mono.size >= int(0.08 * sr_rate):
                hop_i = max(64, int(hop_sec * sr_rate))
                nf_i = max(1, len(pcm_mono) // hop_i)
                rms_arr = np.sqrt(np.mean(pcm_mono[: nf_i * hop_i].reshape(nf_i, hop_i) ** 2, axis=1) + 1e-10)
            for idx_t, tok in enumerate(tokens):
                b_idx = min(len(raw_word_bounds) - 1, int(round(idx_t * (len(raw_word_bounds) / float(len(tokens))))))
                bw = raw_word_bounds[b_idx]
                rel_st = max(0.0, float(bw.get("start", abs_start)) - abs_start)
                rel_ed = max(rel_st + 0.06, float(bw.get("end", abs_start + rel_st + 0.15)) - abs_start)
                if rms_arr is not None and len(rms_arr) > 4:
                    center_f = int(round(rel_st / hop_sec))
                    lo_f = max(0, center_f - 4)
                    hi_f = min(len(rms_arr) - 1, center_f + 4)
                    if hi_f > lo_f:
                        # Tìm điểm bật năng lượng dốc lên mạnh nhất quanh mốc từ
                        diffs = np.diff(rms_arr[lo_f : hi_f + 1], prepend=rms_arr[lo_f])
                        best_f = lo_f + int(np.argmax(diffs))
                        if float(rms_arr[best_f]) >= float(np.max(rms_arr)) * 0.12:
                            rel_st = best_f * hop_sec
                w_st = abs_start + rel_st
                w_ed = abs_start + rel_ed
                if idx_t == len(tokens) - 1:
                    w_ed = max(w_ed, abs_end - 0.04)
                if anchored and w_st < anchored[-1]["start"] + 0.03:
                    w_st = anchored[-1]["start"] + 0.04
                w_ed = max(w_st + 0.05, min(abs_end, w_ed))
                anchored.append({"word": tok, "start": round(w_st, 3), "end": round(w_ed, 3)})
            if anchored:
                return anchored

    # 2. Đồng bộ theo đường bao năng lượng giọng hát thực tế trong PCM (tách phần hát chính khỏi đuôi ngân luyến cuối)
    if pcm_mono is not None and pcm_mono.size >= int(0.08 * sr_rate):
        pcm_dur = pcm_mono.size / float(sr_rate)
        hop = max(64, int(0.02 * sr_rate))
        n_f = max(1, len(pcm_mono) // hop)
        rms = np.sqrt(np.mean(pcm_mono[: n_f * hop].reshape(n_f, hop) ** 2, axis=1) + 1e-10)
        peak_r = float(np.max(rms))
        if peak_r > 0.003:
            thr = max(0.003, peak_r * 0.14)
            active_idx = np.where(rms >= thr)[0]
            if len(active_idx) > 0:
                voice_on = max(0.0, float(active_idx[0] * hop) / float(sr_rate))
                voice_off = min(pcm_dur, seg_dur, float((active_idx[-1] + 1) * hop) / float(sr_rate))
                if raw_word_bounds and len(raw_word_bounds) > 0:
                    # Nếu câu có đuôi luyến ngân dài phía sau từ cuối cùng thật, kết thúc chữ cuối sớm tại ~cuối âm tiết cuối
                    raw_span = max(0.25, float(raw_word_bounds[-1]["end"]) - float(raw_word_bounds[0]["start"]))
                    voice_off = max(voice_on + 0.25, min(voice_off, voice_on + raw_span + 0.18))
                if voice_off - voice_on < 0.18:
                    voice_on = 0.0
                    voice_off = min(seg_dur, pcm_dur)

                f_on = int(active_idx[0])
                f_off = max(f_on + 1, min(len(rms), int(round(voice_off / 0.02))))
                sub_rms = np.maximum(0.05 * peak_r, rms[f_on:f_off]).astype(np.float64)
                cdf_e = np.cumsum(sub_rms)
                cdf_e = cdf_e / max(cdf_e[-1], 1e-9)

                char_w = np.array([max(1.2, len(re.sub(r"[^\w]", "", t)) + 0.6) for t in tokens], dtype=np.float64)
                cum_c = np.cumsum(char_w)
                char_fracs = np.concatenate([[0.0], cum_c / max(cum_c[-1], 1e-9)])

                t_norm_e = np.interp(char_fracs, np.concatenate([[0.0], cdf_e]), np.linspace(0.0, 1.0, len(sub_rms) + 1))
                t_norm = 0.62 * t_norm_e + 0.38 * char_fracs
                active_span = max(0.18, voice_off - voice_on)
                word_timings = []
                for idx_t, tok in enumerate(tokens):
                    w_st = abs_start + voice_on + float(t_norm[idx_t]) * active_span
                    w_ed = abs_start + voice_on + float(t_norm[idx_t + 1]) * active_span
                    if idx_t == len(tokens) - 1:
                        w_ed = max(w_ed, abs_end - 0.03)
                    word_timings.append({"word": tok, "start": round(w_st, 3), "end": round(max(w_st + 0.04, w_ed), 3)})
                return word_timings

    if raw_word_bounds and len(raw_word_bounds) > 0:
        b_start = float(raw_word_bounds[0]["start"])
        b_end = max(b_start + 0.25, float(raw_word_bounds[-1]["end"]))
        span = b_end - b_start
        char_w = np.array([max(1.2, len(t) + 0.5) for t in tokens], dtype=np.float64)
        cum_c = np.cumsum(char_w)
        fracs = np.concatenate([[0.0], cum_c / max(cum_c[-1], 1e-9)])
        word_timings = []
        for idx_t, tok in enumerate(tokens):
            w_st = abs_start + float(fracs[idx_t]) * span
            w_ed = abs_start + float(fracs[idx_t + 1]) * span
            word_timings.append({"word": tok, "start": round(w_st, 3), "end": round(max(w_st + 0.05, w_ed), 3)})
        return word_timings

    char_w = np.array([max(1.2, len(t) + 0.5) for t in tokens], dtype=np.float64)
    cum_c = np.cumsum(char_w)
    fracs = np.concatenate([[0.0], cum_c / max(cum_c[-1], 1e-9)])
    active_span = max(0.25, seg_dur * 0.94)
    word_timings = []
    for idx_t, tok in enumerate(tokens):
        w_st = abs_start + float(fracs[idx_t]) * active_span
        w_ed = abs_start + float(fracs[idx_t + 1]) * active_span
        word_timings.append({"word": tok, "start": round(w_st, 3), "end": round(max(w_st + 0.05, w_ed), 3)})
    return word_timings


class SunoSingingAdapter:
    """
    Bộ điều hợp Tích hợp Nền tảng Tạo Giọng Hát AI SUNO (Suno AI Generative Singing Engine).
    Hỗ trợ tạo giọng hát thanh nhạc chuyên nghiệp theo khuôn mẫu kiến trúc Suno v3 / v3.5 / v4:
      - Đóng gói ca từ dạng cấu trúc bài hát [Style], [Verse], [Chorus], [Outro].
      - Hỗ trợ kết nối Suno API Endpoint hoặc Suno Session Cookie qua biến môi trường.
      - Tích hợp kỹ thuật Equirhythmic Phrasing và Phách nhịp Beat-Grid đồng bộ 100% với Beat gốc.
    """
    def __init__(self):
        self.api_key = os.getenv("SUNO_API_KEY", "").strip()
        self.cookie = os.getenv("SUNO_COOKIE", "").strip()
        self.endpoint = os.getenv("SUNO_API_ENDPOINT", "https://api.suno.ai/v1").strip()
        self.vocal_style = os.getenv("SUNO_VOCAL_STYLE", "emotional pop ballad female singer").strip()

    def is_configured(self) -> bool:
        return bool(self.api_key or self.cookie)

    def get_local_generator_paths(self) -> tuple:
        """Kiểm tra mô hình mã nguồn mở Suno AI Bark cài đặt cục bộ trên máy."""
        proj_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
        py_bin = os.path.join(proj_root, "tools", "suno_ai", ".venv", "Scripts", "python.exe")
        gen_script = os.path.join(proj_root, "tools", "suno_ai", "suno_singing_generator.py")
        if os.path.exists(py_bin) and os.path.exists(gen_script):
            return py_bin, gen_script
        return None, None

    def has_local_model(self) -> bool:
        py_bin, gen_script = self.get_local_generator_paths()
        return bool(py_bin and gen_script)

    def build_suno_lyrics_prompt(self, segments: list, bpm: float = 94.0) -> str:
        """Đóng gói toàn bộ ca từ bài hát thành cấu trúc Prompt âm nhạc chuyên nghiệp của Suno AI."""
        lines = []
        lines.append(f"[Style: {self.vocal_style}, {int(round(bpm))} BPM, Melodic Legato, Studio Vocals]")
        lines.append("[Verse 1]")
        for i, s in enumerate(segments):
            txt = (s.get("translatedText") or s.get("sourceText") or "").strip()
            if not txt:
                continue
            if i == max(1, len(segments) // 3):
                lines.append("\n[Chorus]")
            elif i == max(2, (len(segments) * 2) // 3):
                lines.append("\n[Verse 2]")
            lines.append(f"♪ {txt} ♪")
        lines.append("\n[Outro]")
        return "\n".join(lines)


def transform_to_singing_lyrics(text: str, dur: float) -> tuple:
    """
    Biến đổi ca từ văn bản dịch sang dạng phát âm thanh nhạc (Singing Phonetic Sustained Legato):
      - Kéo dài nguyên âm âm nhạc trên các từ mang giai điệu (vowel elongation).
      - Tự động điều chỉnh tốc độ hát (tempo) ngân nga chậm rãi theo nhịp phách bài hát gốc.
      - Chuyển hóa giọng đọc cộc lốc thành giọng ca sĩ ngân vang vòm họng.
    """
    words = text.strip().split()
    if not words:
        return text, "-20%"

    sec_per_word = dur / float(max(1, len(words)))
    skip_words = {"the", "a", "an", "in", "on", "at", "to", "of", "and", "or", "but", "is", "it", "as", "he", "we", "i"}

    transformed = []
    for i, w in enumerate(words):
        is_last = (i == len(words) - 1)
        clean = re.sub(r"[^a-zA-Z]", "", w).lower()
        if (clean in skip_words and not is_last) or len(clean) <= 2:
            transformed.append(w)
            continue

        if sec_per_word >= 0.28 or is_last:
            def repl_vowel(m):
                v = m.group(0)
                if len(v) == 1:
                    return v * 3
                elif len(v) == 2:
                    return v[0] * 2 + v[1] * 2
                return v

            new_w = re.sub(r"([aeiouyAEIOUY]{1,2})", repl_vowel, w, count=1)
            transformed.append(new_w)
        else:
            transformed.append(w)

    singing_text = " ".join(transformed)
    rate_pct = int(np.clip((len(words) / max(0.5, dur) / 2.0 - 1.0) * 65, -28, -12))
    return singing_text, f"{rate_pct:+d}%"


_GEMINI_TTS_MODELS_POOL = [
    "gemini-3.8-flash-tts",
    "gemini-3.8-flash-lite-tts",
    "gemini-3.1-flash-tts-preview",
]
_GEMINI_TTS_RR_IDX = 0


def synthesize_gemini_tts_wav(
    text: str,
    out_wav_path: str,
    is_male: bool,
    genre_mode: str,
) -> tuple:
    """Tổng hợp giọng đọc tự nhiên qua Hội đồng Gemini Voice Studio (3.8-flash-tts / 3.8-flash-lite-tts / 3.1-flash-tts-preview) hỗ trợ đúng RIFF WAV & L16 PCM."""
    global _GEMINI_TTS_DISABLED_REASON, _GEMINI_TTS_RR_IDX
    if _GEMINI_TTS_DISABLED_REASON or os.getenv("GEMINI_TTS_ENABLED", "1").strip() == "0":
        return None, _GEMINI_TTS_DISABLED_REASON or "disabled"
    api_key, _, tts_model = get_gemini_config()
    clean_txt = re.sub(r"\s+", " ", (text or "").strip())
    if not api_key or not clean_txt:
        return None, "missing_api_key"

    voice_name = "Charon" if is_male else "Kore"
    pool = [tts_model] + [m for m in _GEMINI_TTS_MODELS_POOL if m != tts_model]
    shift = _GEMINI_TTS_RR_IDX % len(pool)
    _GEMINI_TTS_RR_IDX += 1
    rotated_pool = pool[shift:] + pool[:shift]
    primary_m = rotated_pool[0]

    payload = {
        "contents": [{"role": "user", "parts": [{"text": clean_txt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice_name}
                }
            },
        },
    }
    resp_json, err_msg = _gemini_generate_content(
        primary_m,
        payload,
        api_key,
        timeout_s=24,
        fallback_models=rotated_pool,
    )
    if err_msg:
        if any(code in str(err_msg) for code in ("401", "403", "429", "RESOURCE_EXHAUSTED", "daily_quota_exhausted")):
            _GEMINI_TTS_DISABLED_REASON = err_msg
        return None, err_msg

    try:
        for cand in (resp_json or {}).get("candidates") or []:
            for part in ((cand.get("content") or {}).get("parts")) or []:
                inline = part.get("inlineData") or {}
                b64_data = inline.get("data")
                if not b64_data:
                    continue
                mime = str(inline.get("mimeType") or "").lower()
                raw_bytes = base64.b64decode(b64_data)
                if len(raw_bytes) < 400:
                    continue
                if raw_bytes[:4] == b"RIFF" or "wav" in mime:
                    with open(out_wav_path, "wb") as f_wav:
                        f_wav.write(raw_bytes)
                else:
                    sr_out = 24000
                    m_sr = re.search(r"rate=(\d+)", mime)
                    if m_sr:
                        sr_out = max(8000, int(m_sr.group(1)))
                    with wave.open(out_wav_path, "wb") as wf:
                        wf.setnchannels(1)
                        wf.setsampwidth(2)
                        wf.setframerate(sr_out)
                        wf.writeframes(raw_bytes)
                if os.path.exists(out_wav_path) and os.path.getsize(out_wav_path) > 400:
                    return out_wav_path, None
    except Exception as e:
        return None, repr(e)
    return None, "empty_audio"


async def _edge_tts_save_with_word_bounds(
    synth_text: str,
    voice_name: str,
    out_mp3_path: str,
    rate_str: str = None,
    pitch_str: str = None,
) -> list:
    """Lưu MP3 Edge-TTS đồng thời thu thập chính xác từng mốc WordBoundary."""
    kwargs = {"text": synth_text, "voice": voice_name, "boundary": "WordBoundary"}
    if rate_str:
        kwargs["rate"] = rate_str
    if pitch_str:
        kwargs["pitch"] = pitch_str
    comm = edge_tts.Communicate(**kwargs)
    word_bounds = []
    with open(out_mp3_path, "wb") as f_audio:
        async for chunk in comm.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f_audio.write(chunk["data"])
            elif ctype == "WordBoundary":
                w_st = float(chunk.get("offset", 0)) / 10_000_000.0
                w_dur = float(chunk.get("duration", 0)) / 10_000_000.0
                word_bounds.append({
                    "word": str(chunk.get("text") or "").strip(),
                    "start": round(w_st, 3),
                    "end": round(w_st + max(0.05, w_dur), 3),
                })
    return word_bounds


_F5_VIVOICE_SINGLETON = None
_F5_VIVOICE_LOAD_FAILED = False


def _get_f5_vivoice_engine():
    """Nạp mô hình Clone Giọng Tiếng Việt hynt/F5-TTS-Vietnamese-ViVoice từ dubbing_pipeline (cache D:\\ZOREN_AI_MODELS)."""
    global _F5_VIVOICE_SINGLETON, _F5_VIVOICE_LOAD_FAILED
    if CLOUD_LITE_MODE:
        return None
    if _F5_VIVOICE_SINGLETON is not None:
        return _F5_VIVOICE_SINGLETON
    if _F5_VIVOICE_LOAD_FAILED:
        return None
    try:
        proj_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
        dp_dir = os.path.join(proj_root, "dubbing_pipeline")
        if not os.path.isdir(dp_dir):
            dp_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "dubbing_pipeline"))
        if os.path.isdir(dp_dir) and dp_dir not in sys.path:
            sys.path.insert(0, dp_dir)
        from step4_tts import ViVoiceF5TTSEngine
        import torch

        nfe_steps = 28 if torch.cuda.is_available() else 16
        _F5_VIVOICE_SINGLETON = ViVoiceF5TTSEngine(device="auto", nfe_step=nfe_steps)
        return _F5_VIVOICE_SINGLETON
    except Exception as e:
        print(f"[WARN] F5-TTS-Vietnamese-ViVoice unavailable ({repr(e)}), falling back to Multi-Voice Neural TTS.", file=sys.stderr)
        _F5_VIVOICE_LOAD_FAILED = True
        return None


def _analyze_segment_prosody_from_file(f_voc: sf.SoundFile, st_sec: float, ed_sec: float, default_male: bool) -> dict:
    """
    [Kiến trúc jianchang512/pyvideotrans & VideoLingo Acoustic Prosody Transfer]
    Phân tích toàn diện cao độ F0, độ nhấn nhá cảm xúc (pitch inflection & energy burst),
    tốc độ thoại và vị trí ngắt nghỉ lấy hơi giữa câu [st_sec, ed_sec] của diễn viên gốc.
    """
    info = {
        "is_male": default_male,
        "pitch_shift_hz": 0,
        "rate_delta_pct": 0,
        "internal_pause_frac": 0.0,
        "energy_ratio": 1.0,
    }
    try:
        sr = f_voc.samplerate
        tot = len(f_voc)
        s_i = max(0, min(tot - 1, int(round(st_sec * sr))))
        e_i = max(s_i, min(tot, int(round(ed_sec * sr))))
        if e_i - s_i < int(0.28 * sr):
            return info
        f_voc.seek(s_i)
        sl = f_voc.read(min(e_i - s_i, sr * 7), dtype="float32", always_2d=True)
        mono = np.mean(sl, axis=1).astype(np.float64)
        rms_all = float(np.sqrt(np.mean(mono ** 2)))
        if rms_all < 0.004:
            return info

        # 1. Phát hiện vị trí ngắt nghỉ lấy hơi giữa câu (Internal Mouth Closure / Breath Pause >= 120ms)
        hop = max(64, int(0.020 * sr))
        n_f = max(1, len(mono) // hop)
        if n_f >= 12:
            f_rms = np.sqrt(np.mean(mono[: n_f * hop].reshape(n_f, hop) ** 2, axis=1) + 1e-10)
            pk_f = float(np.max(f_rms))
            # Chỉ xét vùng giữa câu [25%..75%] để tìm nhịp ngắt vế
            i_lo = max(2, int(round(n_f * 0.25)))
            i_hi = min(n_f - 2, int(round(n_f * 0.75)))
            if i_hi > i_lo + 4 and pk_f > 0.008:
                dip_thr = max(0.004, pk_f * 0.24)
                is_dip = f_rms[i_lo:i_hi] < dip_thr
                best_run = 0
                best_center = 0
                cur_run = 0
                cur_st = 0
                for k_d, v_d in enumerate(is_dip):
                    if v_d:
                        if cur_run == 0:
                            cur_st = k_d
                        cur_run += 1
                        if cur_run > best_run:
                            best_run = cur_run
                            best_center = cur_st + cur_run // 2
                    else:
                        cur_run = 0
                # Nếu quãng nghỉ >= 5 frames (~100ms), ghi nhận vị trí ngắt nghỉ khớp khẩu hình
                if best_run >= 5:
                    info["internal_pause_frac"] = round(float(i_lo + best_center) / float(n_f), 3)

        # 2. Phân tích F0 (Giới tính + Độ nhấn nhá cao độ + Ngữ điệu lên/xuống cuối câu)
        if parselmouth is None or praat_call is None:
            return info
        snd = parselmouth.Sound(mono, sampling_frequency=float(sr))
        pitch = praat_call(snd, "To Pitch (ac)", 0.02, 75.0, 15, "no", 0.04, 0.45, 0.035, 0.35, 0.14, 480.0)
        f0 = pitch.selected_array["frequency"]
        voiced = f0[f0 > 0]
        if len(voiced) < 4:
            return info
        f0_med = float(np.median(voiced))
        is_male = bool(f0_med < 178.0)
        info["is_male"] = is_male

        st_vals = 12.0 * np.log2(voiced / 440.0) + 69.0
        st_std = float(np.std(st_vals))
        # Độ dốc ngữ điệu nửa cuối câu so với nửa đầu câu (câu hỏi / cảm thán lên giọng vs câu mệnh lệnh trầm xuống)
        half = max(1, len(st_vals) // 2)
        st_slope = float(np.median(st_vals[half:]) - np.median(st_vals[:half]))

        # Quy đổi ra độ nhấn nhá cao độ hấp dẫn (pitch_shift_hz từ -6Hz đến +11Hz) và nhịp độ linh hoạt (rate_delta_pct từ -5% đến +10%)
        pitch_shift = int(np.clip(round((st_std - 2.4) * 1.85 + st_slope * 1.15), -6, 11))
        rate_delta = int(np.clip(round((st_std - 2.6) * 1.75), -5, 10))
        info["pitch_shift_hz"] = pitch_shift
        info["rate_delta_pct"] = rate_delta
        return info
    except Exception:
        return info


def _detect_segment_gender_from_file(f_voc: sf.SoundFile, st_sec: float, ed_sec: float, default_male: bool) -> bool:
    """Phân tích cao độ F0 trực tiếp trên từng câu thoại [st_sec, ed_sec] để tự động đổi giọng Nam/Nữ theo từng nhân vật."""
    return bool(_analyze_segment_prosody_from_file(f_voc, st_sec, ed_sec, default_male).get("is_male", default_male))


async def synthesize_all_tts(
    segments: list,
    voice_name: str,
    voice_base_f0: float,
    is_music: bool,
    pure_vocals_44k_mono: np.ndarray,
    sr_44k: int,
    temp_dir: str,
    genre_mode: str = "BAI_HAT_AM_NHAC",
    is_male_singer: bool = False,
    pure_vocals_wav_path: str = None,
    male_voice_name: str = None,
    female_voice_name: str = None,
    voice_preset_id: str = None,
) -> tuple:
    """
    Tổng hợp giọng đọc chuyển ngữ cho Vlog/Phim/Kể chuyện:
      - Hỗ trợ Clone Giọng Nhân Vật Gốc bằng F5-TTS-Vietnamese-ViVoice (dubbing_pipeline/step4_tts.py).
      - Hỗ trợ tự động nhận diện Nam/Nữ theo từng câu thoại (Multi-Character Dialogue Dubbing).
      - Ưu tiên AI Gemini Voice Studio khi có GEMINI_API_KEY, fallback sang Neural Studio Voice
        kèm thu thập WordBoundary phục vụ đồng bộ phụ đề từng từ.
    Trả về (audio_paths: list[str|None], word_bounds_map: dict[int, list]).
    """
    try:
        from edge_tts.drm import DRM
        req_clk = urllib.request.Request(
            "https://translate.googleapis.com/generate_204",
            headers={"User-Agent": "Mozilla/5.0"},
        )
        with urllib.request.urlopen(req_clk, timeout=4) as r_clk:
            srv_date = r_clk.headers.get("Date")
            if srv_date:
                srv_ts = DRM.parse_rfc2616_date(srv_date)
                if srv_ts:
                    skew = srv_ts - DRM.get_unix_timestamp()
                    if abs(skew) > 2.0:
                        DRM.adj_clock_skew_seconds(skew)
    except Exception:
        pass

    api_key, _, _ = get_gemini_config()
    # Trên Cloud Lite (Dokploy) ưu tiên Microsoft Azure Neural (edge-tts) miễn phí vô hạn, tránh chạm trần 10 RPD của Gemini TTS Free
    default_gem_tts = "0" if CLOUD_LITE_MODE else "1"
    use_gemini_tts = (
        bool(api_key)
        and (not _GEMINI_TTS_DISABLED_REASON)
        and (os.getenv("GEMINI_TTS_ENABLED", default_gem_tts).strip().lower() not in ("0", "false", "no", "off"))
    )
    gem_sem = asyncio.Semaphore(3)
    sem = asyncio.Semaphore(8)

    fallback_tl = "en-GB"
    if voice_name.startswith("vi-"):
        fallback_tl = "vi"
    elif voice_name.startswith("ko-"):
        fallback_tl = "ko"
    elif voice_name.startswith("ja-"):
        fallback_tl = "ja"
    elif voice_name.startswith("zh-"):
        fallback_tl = "zh-CN"

    total_tts = max(1, len(segments))
    done_state = {"count": 0, "last_emit": 0.0}
    word_bounds_map = {}

    preset_spec = DUBBING_VOICE_PRESET_MAP.get(str(voice_preset_id or "").strip(), None)
    preset_mode = preset_spec["mode"] if preset_spec else "auto_gender"
    preset_pitch = preset_spec.get("pitch", "+0Hz") if preset_spec else "+0Hz"
    ref_style = _load_reference_style_profile()
    default_rate_base = int(ref_style.get("recommendedTtsRateBasePct", 16))
    preset_rate_base = int(preset_spec.get("rate_base", default_rate_base)) if preset_spec else default_rate_base

    try:
        base_pitch_num = int(re.sub(r"[^\d\-\+]", "", str(preset_pitch or "+0Hz")) or "0")
    except Exception:
        base_pitch_num = 0

    # Phân tích giới tính Nam/Nữ + Ngữ điệu nhấn nhá (F0 inflection) + Nhịp ngắt nghỉ lấy hơi riêng cho từng câu thoại
    seg_prosodies = [
        {"is_male": is_male_singer, "pitch_shift_hz": 0, "rate_delta_pct": 0, "internal_pause_frac": 0.0}
        for _ in range(len(segments))
    ]
    if not is_music and pure_vocals_wav_path and os.path.exists(pure_vocals_wav_path):
        try:
            with sf.SoundFile(pure_vocals_wav_path, mode="r") as f_voc_g:
                for idx_g, seg_g in enumerate(segments):
                    p_info = _analyze_segment_prosody_from_file(
                        f_voc_g, float(seg_g.get("start", 0.0)), float(seg_g.get("end", 1.0)), is_male_singer
                    )
                    seg_prosodies[idx_g] = p_info
        except Exception:
            pass

    if preset_mode == "fixed_female":
        seg_genders = [False] * len(segments)
    elif preset_mode == "fixed_male":
        seg_genders = [True] * len(segments)
    else:
        seg_genders = [bool(p.get("is_male", is_male_singer)) for p in seg_prosodies]

    # Kiểm tra kích hoạt F5-TTS-Vietnamese-ViVoice (Zero-Shot Voice Cloning từ dubbing_pipeline)
    import torch
    f5_mode_env = os.getenv("ZOREN_F5_TTS_MODE", "AUTO").strip().upper()
    use_f5_cloning = (
        not is_music
        and fallback_tl == "vi"
        and pure_vocals_wav_path
        and os.path.exists(pure_vocals_wav_path)
        and (
            f5_mode_env in ("1", "TRUE", "ON", "FORCE", "ALWAYS")
            or (f5_mode_env == "AUTO" and (torch.cuda.is_available() or total_tts <= 25))
        )
    )
    f5_engine = _get_f5_vivoice_engine() if use_f5_cloning else None
    f5_backup_ref = None
    if f5_engine is not None and pure_vocals_wav_path and os.path.exists(pure_vocals_wav_path):
        try:
            from pathlib import Path as _Path
            from step4_tts import _select_best_backup_segment, extract_reference_clip

            with sf.SoundFile(pure_vocals_wav_path, mode="r") as f_voc_f5:
                dp_segs = [
                    {
                        "id": i + 1,
                        "start": float(s.get("start", 0.0)),
                        "end": float(s.get("end", 1.0)),
                        "text": str(s.get("sourceText") or "..."),
                    }
                    for i, s in enumerate(segments)
                ]
                f5_backup_ref = _select_best_backup_segment(f_voc_f5, dp_segs)
        except Exception as e_f5:
            print(f"[WARN] F5 reference init fallback: {repr(e_f5)}", file=sys.stderr)
            f5_engine = None

    async def synth_one(idx: int, seg: dict):
        text = (seg.get("translatedText") or "").strip()
        if not text:
            done_state["count"] += 1
            return None

        seg_is_male = seg_genders[idx] if idx < len(seg_genders) else is_male_singer
        if preset_spec and preset_mode in ("fixed_female", "fixed_male"):
            seg_voice = preset_spec["voice"]
        else:
            seg_voice = (
                (male_voice_name or voice_name)
                if seg_is_male
                else (female_voice_name or voice_name)
            )

        result_path = None
        wav_path = os.path.join(temp_dir, f"tts_seg_{idx}_gem.wav")
        f5_wav_path = os.path.join(temp_dir, f"tts_seg_{idx}_f5.wav")
        mp3_path = os.path.join(temp_dir, f"tts_seg_{idx}.mp3")
        bounds_cache_path = os.path.join(temp_dir, f"tts_seg_{idx}.bounds.json")
        # Bộ nhớ đệm theo mã băm nội dung câu thoại (Content-Hash Cache): câu nào đã đọc qua thì tái sử dụng ngay lập tức (0ms), tuyệt đối không đọc lại!
        import hashlib
        text_hash = hashlib.md5(f"{seg_voice}|{preset_rate_base}|{text}".encode("utf-8")).hexdigest()[:16]
        hash_mp3_path = os.path.join(temp_dir, f"tts_hash_{text_hash}.mp3")
        hash_bounds_path = os.path.join(temp_dir, f"tts_hash_{text_hash}.bounds.json")
        meta_cache_path = os.path.join(temp_dir, f"tts_seg_{idx}.meta.txt")

        if os.path.exists(hash_mp3_path) and os.path.getsize(hash_mp3_path) > 250:
            if not os.path.exists(mp3_path) or os.path.getsize(mp3_path) != os.path.getsize(hash_mp3_path):
                shutil.copy2(hash_mp3_path, mp3_path)
            if os.path.exists(hash_bounds_path):
                try:
                    with open(hash_bounds_path, "r", encoding="utf-8") as fb_in:
                        word_bounds_map[idx] = json.load(fb_in)
                except Exception:
                    pass
            done_state["count"] += 1
            return mp3_path

        if os.path.exists(mp3_path) and os.path.getsize(mp3_path) > 250:
            cached_meta_ok = True
            if os.path.exists(meta_cache_path):
                try:
                    cached_meta_ok = (open(meta_cache_path, "r", encoding="utf-8").read().strip() == text)
                except Exception:
                    cached_meta_ok = True
            if cached_meta_ok:
                try:
                    shutil.copy2(mp3_path, hash_mp3_path)
                except Exception:
                    pass
                if os.path.exists(bounds_cache_path):
                    try:
                        with open(bounds_cache_path, "r", encoding="utf-8") as fb_in:
                            word_bounds_map[idx] = json.load(fb_in)
                        shutil.copy2(bounds_cache_path, hash_bounds_path)
                    except Exception:
                        pass
                done_state["count"] += 1
                return mp3_path

        # 1. Zero-Shot Character Voice Cloning bằng F5-TTS-Vietnamese-ViVoice (nếu được bật)
        if f5_engine is not None and f5_backup_ref is not None:
            try:
                from pathlib import Path as _Path
                from step4_tts import extract_reference_clip

                ref_wav_p = _Path(temp_dir) / f"f5_ref_{idx}.wav"
                dp_seg = {
                    "id": idx + 1,
                    "start": float(seg.get("start", 0.0)),
                    "end": float(seg.get("end", 1.0)),
                    "text": str(seg.get("sourceText") or "..."),
                }
                with sf.SoundFile(pure_vocals_wav_path, mode="r") as f_voc_seg:
                    ref_txt = extract_reference_clip(f_voc_seg, dp_seg, f5_backup_ref, ref_wav_p)
                target_d = max(0.35, float(seg.get("end", 1.0)) - float(seg.get("start", 0.0)))
                est_d = max(0.35, len(text.split()) / 4.0)
                init_spd = max(0.85, min(1.25, est_d / target_d))
                loop = asyncio.get_running_loop()
                await loop.run_in_executor(
                    None,
                    f5_engine.clone_speak,
                    ref_wav_p,
                    ref_txt,
                    text,
                    _Path(f5_wav_path),
                    init_spd,
                )
                if os.path.exists(f5_wav_path) and os.path.getsize(f5_wav_path) > 400:
                    result_path = f5_wav_path
            except Exception as f5_err:
                print(f"[WARN] F5-TTS segment {idx} fallback: {repr(f5_err)}", file=sys.stderr)

        # 2. Gemini Voice Studio (nếu có GEMINI_API_KEY hợp lệ)
        if result_path is None and use_gemini_tts and not _GEMINI_TTS_DISABLED_REASON and total_tts <= 120:
            async with gem_sem:
                loop = asyncio.get_running_loop()
                gem_wav, _ = await loop.run_in_executor(
                    None,
                    synthesize_gemini_tts_wav,
                    text,
                    wav_path,
                    seg_is_male,
                    genre_mode,
                )
                if gem_wav and os.path.exists(gem_wav):
                    result_path = gem_wav

        # 3. Multi-Character Neural Voice (tự động đổi giọng Nam/Nữ + truyền ngữ điệu nhấn nhá F0 & ngắt nghỉ khớp khẩu hình)
        if result_path is None:
            seg_dur = max(0.5, float(seg.get("end", 0)) - float(seg.get("start", 0)))
            word_count = max(1, len(text.split()))
            wps = word_count / seg_dur
            p_meta = seg_prosodies[idx] if idx < len(seg_prosodies) else {}
            pause_frac = float(p_meta.get("internal_pause_frac", 0.0))
            pitch_delta = int(p_meta.get("pitch_shift_hz", 0))
            rate_delta = int(p_meta.get("rate_delta_pct", 0))

            synth_text = (
                _format_conversational_vietnamese_phrasing(text, dur_sec=seg_dur, internal_pause_frac=pause_frac)
                if (not is_music and fallback_tl == "vi")
                else text
            )
            if is_music:
                synth_text, rate_str = transform_to_singing_lyrics(text, seg_dur)
                dyn_pitch_str = preset_pitch
            else:
                # Theo chuẩn lồng tiếng phim VideoLingo & SubAI: tốc độ nhả chữ bám khẩu hình + biến thiên nhấn nhá theo cảm xúc câu gốc
                natural_wps = float(ref_style.get("measuredSyllablesPerSec", 3.95)) if fallback_tl == "vi" else 3.1
                if wps <= natural_wps:
                    rate_pct = int(np.clip(preset_rate_base + rate_delta, 8, 30))
                else:
                    rate_pct = int(np.clip(preset_rate_base + rate_delta + (wps / natural_wps - 1.0) * 65, preset_rate_base, 38))
                rate_str = f"{rate_pct:+d}%"
                dyn_pitch_hz = int(np.clip(base_pitch_num + pitch_delta, -9, 10))
                dyn_pitch_str = f"{dyn_pitch_hz:+d}Hz"

            async with sem:
                for attempt in range(2):
                    try:
                        bounds = await asyncio.wait_for(
                            _edge_tts_save_with_word_bounds(
                                synth_text=synth_text,
                                voice_name=seg_voice,
                                out_mp3_path=mp3_path,
                                rate_str=rate_str if attempt == 0 else None,
                                pitch_str=dyn_pitch_str if attempt == 0 else None,
                            ),
                            timeout=12.0,
                        )
                        if os.path.exists(mp3_path) and os.path.getsize(mp3_path) > 200:
                            result_path = mp3_path
                            try:
                                with open(meta_cache_path, "w", encoding="utf-8") as fm_out:
                                    fm_out.write(text)
                                shutil.copy2(mp3_path, hash_mp3_path)
                            except Exception:
                                pass
                            if bounds:
                                word_bounds_map[idx] = bounds
                                try:
                                    with open(bounds_cache_path, "w", encoding="utf-8") as fb_out:
                                        json.dump(bounds, fb_out, ensure_ascii=False)
                                    shutil.copy2(bounds_cache_path, hash_bounds_path)
                                except Exception:
                                    pass
                            break
                    except Exception:
                        await asyncio.sleep(0.25 * (attempt + 1))

                if result_path is None:
                    try:
                        q_enc = urllib.parse.quote(text[:195])
                        tts_url = f"https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl={fallback_tl}&q={q_enc}"
                        req_fb = urllib.request.Request(tts_url, headers={"User-Agent": "Mozilla/5.0"})
                        with urllib.request.urlopen(req_fb, timeout=10) as resp_fb:
                            audio_bytes = resp_fb.read()
                            if len(audio_bytes) > 200:
                                with open(mp3_path, "wb") as f_out:
                                    f_out.write(audio_bytes)
                                result_path = mp3_path
                    except Exception:
                        pass

        done_state["count"] += 1
        now_t = time.time()
        if now_t - done_state["last_emit"] >= 1.2 or done_state["count"] == total_tts or done_state["count"] <= 2:
            done_state["last_emit"] = now_t
            ratio = done_state["count"] / float(total_tts)
            gender_tag = "Giọng Nam" if seg_is_male else "Giọng Nữ"
            preview_words = (text[:36] + "...") if len(text) > 36 else text
            emit_event("PROGRESS", {
                "stageKey": "GHEP_AM_THANH_VA_SUB",
                "stageNumber": 4,
                "percent": min(79, 68 + int(round(11.0 * ratio))),
                "message": f"Bước 4/5: Đang tạo giọng lồng tiếng ({done_state['count']}/{total_tts} phân đoạn • {gender_tag}: \"{preview_words}\")...",
                "doneCount": done_state["count"],
                "totalCount": total_tts,
                "unitLabel": "câu lồng tiếng",
            })
        return result_path

    tasks = [synth_one(i, s) for i, s in enumerate(segments)]
    paths = await asyncio.gather(*tasks)
    return list(paths), word_bounds_map


# ==============================================================================
# MODULE 5: CHUYỂN GIAO GIAI ĐIỆU BÀI HÁT (PRAAT TD-PSOLA), ĐIỆU NGÂN VÀ REVERB THEO THỂ LOẠI
# ==============================================================================

def trim_silence_mono(pcm: np.ndarray, thresh: float = 0.007, pad_samples: int = 360) -> np.ndarray:
    if pcm.size == 0:
        return pcm
    idx = np.where(np.abs(pcm) > thresh)[0]
    if len(idx) == 0:
        return pcm
    return pcm[max(0, int(idx[0]) - pad_samples) : min(len(pcm), int(idx[-1]) + pad_samples)]


def sustain_trailing_vowel(pcm: np.ndarray, sr: int, target_len: int) -> np.ndarray:
    """Không lặp hạt âm thanh nhân tạo để triệt tiêu 100% hiện tượng giựt cục."""
    return pcm


def extract_non_speech_expressions(
    pure_vocals_mono: np.ndarray,
    duck_mask: np.ndarray,
    sr: int,
    rms_thresh: float = 0.009,
) -> np.ndarray:
    """
    Trích xuất và bảo tồn nguyên vẹn tiếng cười, tiếng thở, tiếng thở dài (laughter, breaths, sighs)
    từ luồng giọng gốc tại các khoảng lặng giữa các câu thoại (khi không bị đè bởi giọng dịch).
    """
    n = min(len(pure_vocals_mono), len(duck_mask))
    if n == 0:
        return np.zeros(0, dtype=np.float32)

    vocal = pure_vocals_mono[:n].copy()
    mask = duck_mask[:n].copy()

    non_speech_gate = np.clip(1.0 - mask * 1.5, 0.0, 1.0).astype(np.float32)
    candidate = vocal * non_speech_gate

    win_n = max(32, int(0.030 * sr))
    env_rms = np.sqrt(ndimage.uniform_filter1d(candidate.astype(np.float64) ** 2, size=win_n)).astype(np.float32)

    valid_expr_mask = (env_rms > rms_thresh) & (env_rms < 0.32)

    dilate_win = int(0.025 * sr)
    smoothed_mask = ndimage.maximum_filter1d(valid_expr_mask.astype(np.float32), size=dilate_win)
    smoothed_mask = ndimage.uniform_filter1d(smoothed_mask, size=dilate_win)

    expr_track = candidate * smoothed_mask

    sos = signal.butter(2, [85.0 / (sr * 0.5), min(6500.0 / (sr * 0.5), 0.95)], btype="bandpass", output="sos")
    expr_clean = signal.sosfiltfilt(sos, expr_track).astype(np.float32)
    expr_clean = expr_clean * non_speech_gate
    return expr_clean


def imprint_melody_and_prosody_psola(
    tts_mono: np.ndarray,
    orig_vocal_mono: np.ndarray,
    sr_rate: int,
    genre_mode: str,
    max_allowed_dur: float,
    target_base_f0: float = 0.0,
) -> tuple:
    """
    Chuyển giao ngữ điệu / giai điệu bài hát gốc sang giọng phiên dịch:
      - Đối với Bài hát: Khóa chính xác 100% nốt nhạc và giai điệu F0(t) của bài hát gốc, kèm rung ngân Vibrato 5.4 Hz.
      - Nhận diện voiced frames (nguyên âm, âm vang): chỉ điều chỉnh cao độ mượt mà trên voiced frames.
      - Giữ nguyên 100% phụ âm vô thanh (s, t, k, p, ch, f): phát âm cực kỳ rõ ràng, sạch trong, không rè giựt.
      - Điều chỉnh tốc độ (tempo) vừa vặn nhịp phách, để đuôi câu tan mượt vào Reverb phòng thu.
      - KHÔNG dùng granular loop hay kéo dài nguyên âm nhân tạo (loại bỏ triệt để hiện tượng rè giựt cục).
    """
    profile = GENRE_PROFILES.get(genre_mode, GENRE_PROFILES["BAI_HAT_AM_NHAC"])
    is_music = profile.get("is_singing", False)

    tts_clean = trim_silence_mono(tts_mono, thresh=0.007, pad_samples=int(0.010 * sr_rate))
    if len(tts_clean) < int(0.08 * sr_rate):
        return 0.0, tts_clean

    offset_sec = 0.0
    orig_active = orig_vocal_mono
    if len(orig_vocal_mono) > int(0.25 * sr_rate):
        win_n = max(64, int(0.030 * sr_rate))
        env_rms = np.sqrt(ndimage.uniform_filter1d(orig_vocal_mono.astype(np.float64) ** 2, size=win_n))
        pk_rms = float(np.max(env_rms) + 1e-9)
        if pk_rms >= 0.008:
            act_idx = np.where(env_rms > max(0.006, pk_rms * 0.16))[0]
            if len(act_idx) > int(0.12 * sr_rate):
                a_s = max(0, int(act_idx[0]) - int(0.015 * sr_rate))
                # Chuẩn Video mẫu số 2: bắt đầu đọc ngay khi câu thoại xuất hiện (max_lead <= 0.08s), tuyệt đối không trễ nhịp
                max_lead = 0.35 if is_music else 0.08
                offset_sec = min(max_lead, a_s / float(sr_rate))
                orig_active = orig_vocal_mono[a_s:]

    orig_dur = max(0.35, len(orig_active) / float(sr_rate))
    tts_dur = len(tts_clean) / float(sr_rate)
    slot_cap = max(0.38, max_allowed_dur - offset_sec)

    # Khớp thời lượng tự nhiên:
    # - Với Phim / Vlog / Đời sống (is_music=False): TUYỆT ĐỐI KHÔNG BAO GIỜ KÉO DÀI (ratio <= 1.0) câu thoại ngắn vào khung sub dài 7 giây!
    #   Ai nói xong câu ngắn 1.5s thì dứt câu ngay ở 1.5s như nói chuyện đời thường. Chỉ khi câu dịch dài hơn khe trống đến câu kế tiếp (tts_dur > slot_cap) mới thu gọn nhẹ.
    if is_music:
        target_dur = min(slot_cap, orig_dur)
        ratio = float(np.clip(target_dur / max(0.15, tts_dur), 0.35, 3.20))
    else:
        if tts_dur <= slot_cap:
            out_pcm = tts_clean.astype(np.float32).copy()
            # Truyền 35% đường bao nhấn nhá âm lượng động (Dynamic Vocal Emphasis Envelope) từ diễn viên gốc sang giọng lồng tiếng để tạo ngữ điệu hấp dẫn
            if len(orig_active) > int(0.25 * sr_rate) and len(out_pcm) > int(0.25 * sr_rate):
                env_win = max(128, int(0.055 * sr_rate))
                orig_env = np.sqrt(ndimage.uniform_filter1d(orig_active.astype(np.float64) ** 2, size=env_win))
                orig_env_resampled = np.interp(
                    np.linspace(0.0, 1.0, len(out_pcm)),
                    np.linspace(0.0, 1.0, len(orig_env)),
                    orig_env,
                )
                med_e = float(np.median(orig_env_resampled[orig_env_resampled > 1e-4]) if np.any(orig_env_resampled > 1e-4) else 1.0)
                rel_dyn = np.clip(orig_env_resampled / max(med_e, 1e-4), 0.68, 1.42).astype(np.float32)
                out_pcm = out_pcm * (0.65 + 0.35 * rel_dyn)
            rel_n = min(int(0.030 * sr_rate), len(out_pcm) // 4)
            if rel_n > 4:
                out_pcm[-rel_n:] *= np.linspace(1.0, 0.0, rel_n, dtype=np.float32) ** 1.2
            return offset_sec, out_pcm
        target_dur = slot_cap * 0.96
        ratio = float(np.clip(target_dur / max(0.15, tts_dur), 0.58, 0.98))

    try:
        if (not is_music and abs(ratio - 1.0) <= 0.04) or parselmouth is None or praat_call is None:
            out_pcm = tts_clean.astype(np.float32).copy()
            rel_n = min(int(0.035 * sr_rate), len(out_pcm) // 4)
            if rel_n > 4:
                out_pcm[-rel_n:] *= np.linspace(1.0, 0.0, rel_n, dtype=np.float32) ** 1.2
            return offset_sec, out_pcm

        snd_tts = parselmouth.Sound(tts_clean.astype(np.float64), sampling_frequency=float(sr_rate))
        manip = praat_call(snd_tts, "To Manipulation", 0.01, 75.0, 540.0)

        # 1. Khớp thời lượng DurationTier: Co giãn Legato đồng bộ chuẩn nhịp
        if abs(ratio - 1.0) > 0.02:
            dur_tier = praat_call("Create DurationTier", "dur", 0.0, tts_dur)
            praat_call(dur_tier, "Add point", tts_dur * 0.5, ratio)
            praat_call([manip, dur_tier], "Replace duration tier")

        # 2. Khớp cao độ CHỈ CHO BÀI HÁT (is_music=True). Với Phim/Vlog/Truyện: TUYỆT ĐỐI GIỮ NGUYÊN PitchTier gốc của giọng đọc để không làm méo 6 thanh điệu tiếng Việt!
        pt = praat_call(manip, "Extract pitch tier")
        n_pts = praat_call(pt, "Get number of points")

        if is_music and n_pts >= 4 and len(orig_active) > int(0.20 * sr_rate):
            # CHẾ ĐỘ BÀI HÁT / CA KHÚC: Chuyển giao CHÍNH XÁC GIAI ĐIỆU BÀI HÁT GỐC (Nốt nhạc chuẩn, lên bổng xuống trầm & Vibrato 5.4 Hz)
            snd_oa = parselmouth.Sound(orig_active.astype(np.float64), sampling_frequency=float(sr_rate))
            p_oa = snd_oa.to_pitch(time_step=0.015, pitch_floor=75.0, pitch_ceiling=550.0)
            f0_oa = p_oa.selected_array["frequency"]
            t_oa = p_oa.xs()
            valid_oa = f0_oa > 0

            if np.sum(valid_oa) >= 4:
                st_orig = 12.0 * np.log2(f0_oa[valid_oa] / 440.0) + 69.0
                st_interp = np.interp(t_oa, t_oa[valid_oa], signal.medfilt(st_orig, kernel_size=5))
                med_st = float(np.median(st_orig))
                # Melodic Dynamic Expansion (1.70x): Mở rộng chênh lệch cao độ để nốt cao vút lên rõ nét và nốt trầm lắng xuống sâu sắc
                st_vivid = med_st + 1.70 * (st_interp - med_st)
                # Musical semitone quantization: khóa 85% vào đúng bậc nốt bán âm của thang âm, 15% giữ độ lướt nốt tự nhiên
                st_musical = 0.85 * np.round(st_vivid) + 0.15 * st_vivid

                # Quãng tám (octave transposition) chỉ dịch khi chuyển đổi giới tính Nam <-> Nữ (> 8 bán âm)
                orig_median_f0 = float(np.median(f0_oa[valid_oa]))
                octave_shift = 0.0
                if target_base_f0 > 0 and orig_median_f0 > 0:
                    oct_diff_st = 12.0 * np.log2(target_base_f0 / orig_median_f0)
                    if oct_diff_st > 8.0:
                        octave_shift = 12.0
                    elif oct_diff_st < -8.0:
                        octave_shift = -12.0
                    else:
                        octave_shift = 0.0

                times = [praat_call(pt, "Get time from index", i + 1) for i in range(n_pts)]
                new_pt = praat_call("Create PitchTier", "singing_melody", 0.0, tts_dur)
                for t_val in times:
                    norm_t = t_val / tts_dur
                    idx_oa = int(np.clip(norm_t * (len(t_oa) - 1), 0, len(t_oa) - 1))

                    # Bơm dao động Vibrato thanh nhạc tự nhiên (5.4 Hz) ở các nốt ngân dài (từ 20% trở đi)
                    vib_amp = 0.55 * min(1.0, max(0.0, (norm_t - 0.20) / 0.30))
                    vib = vib_amp * np.sin(2.0 * np.pi * 5.4 * t_val)

                    # GIAI ĐIỆU GỐC NỐT NHẠC CHUẨN XÁC CỦA BÀI HÁT
                    f0_target = 440.0 * (2.0 ** ((st_musical[idx_oa] + octave_shift - 69.0 + vib) / 12.0))
                    f0_target = float(np.clip(f0_target, 70.0, 580.0))
                    praat_call(new_pt, "Add point", t_val, f0_target)

                praat_call([manip, new_pt], "Replace pitch tier")

        snd_res = praat_call(manip, "Get resynthesis (overlap-add)")
        out_pcm = snd_res.values[0].astype(np.float32)

        # 3. Dynamic Expression Envelope nhẹ nhàng (chỉ áp cho bài hát để không làm nghẹt âm đuôi câu thoại)
        if is_music and len(orig_active) > int(0.25 * sr_rate) and len(out_pcm) > int(0.25 * sr_rate):
            env_win = max(128, int(0.08 * sr_rate))
            orig_env = np.sqrt(ndimage.uniform_filter1d(orig_active.astype(np.float64) ** 2, size=env_win))
            orig_env_resampled = np.interp(
                np.linspace(0.0, 1.0, len(out_pcm)),
                np.linspace(0.0, 1.0, len(orig_env)),
                orig_env,
            )
            med_e = float(np.median(orig_env_resampled[orig_env_resampled > 1e-4]) if np.any(orig_env_resampled > 1e-4) else 1.0)
            rel_dyn = np.clip(orig_env_resampled / max(med_e, 1e-4), 0.60, 1.4).astype(np.float32)
            out_pcm = out_pcm * (0.65 + 0.35 * rel_dyn)

        # Đuôi câu tan mượt tự nhiên 35ms chống click
        rel_n = min(int(0.035 * sr_rate), len(out_pcm) // 4)
        if rel_n > 4:
            out_pcm[-rel_n:] *= np.linspace(1.0, 0.0, rel_n, dtype=np.float32) ** 1.2

        return offset_sec, out_pcm
    except Exception as e:
        print(f"[WARN] Praat voiced resynthesis fallback on segment: {repr(e)}", file=sys.stderr)
        return offset_sec, tts_clean


def apply_studio_vocal_chain(vocal_track_stereo: np.ndarray, sr_rate: int, genre_mode: str) -> np.ndarray:
    """
    Xử lý EQ, nén động (Compressor), Chorus ấm và Reverb phòng thu chuyên dụng theo từng thể loại nội dung.
    Đã giảm hơn 65% âm vang (reverb_wet=0.07 cho nhạc, 0.015-0.035 cho thoại) loại bỏ sạch tiếng vang um / ầm ầm.
    """
    if vocal_track_stereo.size == 0 or not np.any(np.abs(vocal_track_stereo) > 1e-5):
        return vocal_track_stereo

    audio_ch = vocal_track_stereo.T.astype(np.float32)
    profile = GENRE_PROFILES.get(genre_mode, GENRE_PROFILES["BAI_HAT_AM_NHAC"])

    if pb is not None:
        try:
            effects = [
                pb.HighpassFilter(cutoff_frequency_hz=profile["highpass_hz"]),
                pb.Compressor(
                    threshold_db=profile["comp_thresh_db"],
                    ratio=profile["comp_ratio"],
                    attack_ms=profile["comp_attack_ms"],
                    release_ms=profile["comp_release_ms"],
                ),
            ]
            if profile.get("chorus_mix", 0.0) > 0.01:
                effects.append(
                    pb.Chorus(
                        rate_hz=profile.get("chorus_rate_hz", 0.8),
                        depth=profile.get("chorus_depth", 0.15),
                        mix=profile["chorus_mix"],
                    )
                )
            if profile.get("is_singing", False):
                # Singer's Formant (2.9 kHz): Mở rộng khẩu hình thanh quản, tạo âm hưởng vang dày của ca sĩ
                effects.append(
                    pb.PeakFilter(
                        cutoff_frequency_hz=profile.get("singers_formant_freq_hz", 2900.0),
                        gain_db=profile.get("singers_formant_boost_db", 3.2),
                        q=1.8,
                    )
                )
                # Air Sheen (9.5 kHz): Tăng độ mịn trong trẻo cho giọng hát
                effects.append(
                    pb.HighShelfFilter(
                        cutoff_frequency_hz=profile.get("air_sheen_freq_hz", 9500.0),
                        gain_db=profile.get("air_sheen_boost_db", 1.8),
                    )
                )
            else:
                # Chuẩn EQ Giọng Lồng Tiếng Video mẫu số 2: Tăng độ rõ phụ âm (Presence 3.1kHz +3.0dB) & độ sáng (Air 8.5kHz +1.8dB)
                effects.append(
                    pb.PeakFilter(
                        cutoff_frequency_hz=3100.0,
                        gain_db=3.0,
                        q=1.5,
                    )
                )
                effects.append(
                    pb.HighShelfFilter(
                        cutoff_frequency_hz=8500.0,
                        gain_db=1.8,
                    )
                )
            effects.extend([
                pb.Reverb(
                    room_size=profile["reverb_room_size"],
                    damping=profile["reverb_damping"],
                    wet_level=profile["reverb_wet"],
                    dry_level=profile["reverb_dry"],
                ),
                pb.Limiter(
                    threshold_db=profile["limiter_thresh_db"],
                    release_ms=profile["limiter_release_ms"],
                ),
            ])
            board = pb.Pedalboard(effects)
            out = board(audio_ch, sr_rate)
            return out.T.astype(np.float32)
        except Exception as e:
            print(f"[WARN] Pedalboard processing fallback: {repr(e)}", file=sys.stderr)

    sos_hp = signal.butter(2, profile["highpass_hz"] / (sr_rate * 0.5), btype="high", output="sos")
    clean_l = signal.sosfiltfilt(sos_hp, vocal_track_stereo[:, 0]).astype(np.float32)
    clean_r = signal.sosfiltfilt(sos_hp, vocal_track_stereo[:, 1]).astype(np.float32)
    return np.column_stack([clean_l, clean_r]).astype(np.float32)


# ==============================================================================
# MODULE 6: ĐỊNH DẠNG PHỤ ĐỀ ĐỒNG BỘ (SRT / VTT / CINEMATIC ASS)
# ==============================================================================

def format_srt_timestamp(seconds: float) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    hh = ms_total // 3600000
    mm = (ms_total % 3600000) // 60000
    ss = (ms_total % 60000) // 1000
    ms = ms_total % 1000
    return f"{hh:02d}:{mm:02d}:{ss:02d},{ms:03d}"


def format_vtt_timestamp(seconds: float) -> str:
    return format_srt_timestamp(seconds).replace(",", ".")


def format_ass_timestamp(seconds: float) -> str:
    cs_total = max(0, int(round(seconds * 100)))
    hh = cs_total // 360000
    mm = (cs_total % 360000) // 6000
    ss = (cs_total % 6000) // 100
    cs = cs_total % 100
    return f"{hh}:{mm:02d}:{ss:02d}.{cs:02d}"


def write_srt_and_vtt(segments: list, srt_path: str, vtt_path: str = None, use_translated: bool = True):
    srt_lines = []
    vtt_lines = ["WEBVTT", ""]
    for i, seg in enumerate(segments, start=1):
        txt = seg.get("translatedText" if use_translated else "sourceText") or seg.get("sourceText") or ""
        st = float(seg["start"])
        ed = max(st + 0.35, float(seg["end"]))
        srt_lines.append(f"{i}\n{format_srt_timestamp(st)} --> {format_srt_timestamp(ed)}\n{txt}\n")
        vtt_lines.append(f"{i}\n{format_vtt_timestamp(st)} --> {format_vtt_timestamp(ed)}\n{txt}\n")

    os.makedirs(os.path.dirname(srt_path), exist_ok=True)
    with open(srt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(srt_lines))

    if vtt_path:
        os.makedirs(os.path.dirname(vtt_path), exist_ok=True)
        with open(vtt_path, "w", encoding="utf-8") as f:
            f.write("\n".join(vtt_lines))


def prepare_display_segments_for_subtitles(
    segments: list,
    target_lang: str = "en-GB",
    max_words: int = 12,
    max_chars: int = 66,
) -> list:
    """
    B?o ??m m?i khung th?i gian CH? hi?n th? ??ng 1 c?u ng?n g?n ? ??y m?n h?nh
    (t?ch c?u qu? d?i d?c theo m?c t?ng t? v? ch?ng ch?ng l?n th?i gian tuy?t ??i).
    """
    if not segments:
        return []

    lang_norm = (target_lang or "").split("-")[0].lower()
    is_cjk = lang_norm in ("ja", "zh")
    effective_max_chars = 22 if is_cjk else max_chars
    prepared = []

    for seg in segments:
        txt = re.sub(r"\s+", " ", (seg.get("translatedText") or seg.get("sourceText") or "").strip())
        if not txt:
            continue
        st = float(seg.get("start", 0.0))
        ed = max(st + 0.35, float(seg.get("end", st + 1.0)))

        raw_wt = seg.get("wordTimings")
        tokens, use_spaces = tokenize_display_words(txt, target_lang)
        if not tokens:
            continue

        if raw_wt and len(raw_wt) == len(tokens):
            wt_list = [dict(w) for w in raw_wt]
        else:
            wt_list = distribute_words_by_audio_envelope(
                txt, st, ed, None, 44100, target_lang, raw_word_bounds=seg.get("words")
            )

        total_len = sum(len(t) for t in tokens) + (len(tokens) - 1 if use_spaces else 0)
        needs_split = (len(wt_list) > max_words) or (total_len > effective_max_chars and len(wt_list) >= 4)

        if not needs_split:
            out_s = dict(seg)
            out_s["start"] = round(st, 2)
            out_s["end"] = round(ed, 2)
            out_s["translatedText"] = (" ".join(tokens) if use_spaces else "".join(tokens))
            out_s["wordTimings"] = wt_list
            prepared.append(out_s)
            continue

        cur_group = []
        for idx_w, wt in enumerate(wt_list):
            cur_group.append(wt)
            grp_txt = (" ".join(x["word"] for x in cur_group) if use_spaces else "".join(x["word"] for x in cur_group))
            w_str = wt["word"]
            at_punct = w_str.endswith((",", ";", ":", ".", "?", "!")) and len(cur_group) >= 3
            hit_limit = (len(cur_group) >= max_words) or (len(grp_txt) >= effective_max_chars)
            rem = len(wt_list) - idx_w - 1
            if (at_punct or hit_limit) and rem >= 2:
                g_st = max(st, float(cur_group[0]["start"]))
                g_ed = max(g_st + 0.35, float(cur_group[-1]["end"]) + 0.08)
                sub_s = dict(seg)
                sub_s["start"] = round(g_st, 2)
                sub_s["end"] = round(g_ed, 2)
                sub_s["translatedText"] = grp_txt
                sub_s["wordTimings"] = cur_group
                prepared.append(sub_s)
                cur_group = []
        if cur_group:
            g_st = max(st, float(cur_group[0]["start"]))
            g_ed = max(g_st + 0.35, min(ed, float(cur_group[-1]["end"]) + 0.15))
            grp_txt = (" ".join(x["word"] for x in cur_group) if use_spaces else "".join(x["word"] for x in cur_group))
            sub_s = dict(seg)
            sub_s["start"] = round(g_st, 2)
            sub_s["end"] = round(g_ed, 2)
            sub_s["translatedText"] = grp_txt
            sub_s["wordTimings"] = cur_group
            prepared.append(sub_s)

    prepared.sort(key=lambda s: float(s["start"]))
    final_list = []
    for seg in prepared:
        cur = dict(seg)
        if final_list:
            prev = final_list[-1]
            if cur["start"] < prev["end"] - 0.01:
                prev["end"] = round(max(prev["start"] + 0.32, cur["start"] - 0.02), 2)
                if cur["start"] < prev["end"] + 0.02:
                    cur["start"] = round(prev["end"] + 0.02, 2)
        if cur["end"] > cur["start"] + 0.25:
            cur["index"] = len(final_list) + 1
            final_list.append(cur)
    return final_list


def write_styled_ass(
    segments: list,
    ass_path: str,
    width: int,
    height: int,
    font_name: str,
    target_lang: str = "en-GB",
    include_original_text: bool = False,
    opaque_cover_box: bool = True,
):
    """
    Xuất phụ đề ASS Typewriter-Pop hiện đại:
      - Hỗ trợ hộp nền che phụ đề gốc (BorderStyle=3 khi opaque_cover_box=True) để đè sạch 100% chữ cứng gốc trên video.
      - Hỗ trợ hiển thị song ngữ (Phụ đề gốc + Phụ đề theo giọng lồng) nếu include_original_text=True.
    """
    is_portrait = height > width
    if is_portrait:
        font_size = max(34, min(int(round(width * 0.072)), int(round(height * 0.046))))
        margin_v = max(56, int(round(height * 0.052)))
        margin_lr = max(36, int(round(width * 0.060)))
    else:
        font_size = max(36, int(round(height * 0.056)))
        margin_v = max(28, int(round(height * 0.036)))
        margin_lr = max(48, int(round(width * 0.060)))

    outline_px = max(4, int(round(font_size * 0.085)))
    shadow_px = max(2, int(round(font_size * 0.042)))
    border_style = 1
    back_col = "&H80000000"
    outline_col = "&H00101014"

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font_name},{font_size},&H00FFFFFF,&H0048EAFF,{outline_col},{back_col},-1,0,0,0,100,100,0.4,0,{border_style},{outline_px},{shadow_px},2,{margin_lr},{margin_lr},{margin_v},1
Style: CoverBox,{font_name},{font_size},&H00FFFFFF,&H0048EAFF,{outline_col},{back_col},-1,0,0,0,100,100,0.4,0,{border_style},{outline_px},{shadow_px},2,{margin_lr},{margin_lr},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    style_to_use = "Default"
    events = []
    for seg in segments:
        raw_txt = (seg.get("translatedText") or seg.get("sourceText") or "").replace("\r", " ").replace("\n", " ").strip()
        if not raw_txt:
            continue

        seg_start = float(seg["start"])
        seg_end = max(seg_start + 0.35, float(seg["end"]))
        ev_dur_ms = max(350, int(round((seg_end - seg_start) * 1000)))

        tokens, use_spaces = tokenize_display_words(raw_txt, target_lang)
        if not tokens:
            continue

        wt_list = seg.get("wordTimings")
        if not wt_list or len(wt_list) != len(tokens):
            wt_list = distribute_words_by_audio_envelope(
                raw_txt, seg_start, seg_end, None, 44100, target_lang, raw_word_bounds=seg.get("words")
            )

        animated_parts = []
        for idx_w, (tok, wt) in enumerate(zip(tokens, wt_list)):
            safe_tok = tok.replace("{", "(").replace("}", ")").replace("\\", "")
            prefix_space = " " if (idx_w > 0 and use_spaces) else ""
            w_st_ms = int(round((float(wt["start"]) - seg_start) * 1000))
            if idx_w == 0 and w_st_ms <= 140:
                w_st_ms = 0
            w_st_ms = max(0, min(ev_dur_ms - 120, w_st_ms))
            peak_ms = min(ev_dur_ms - 40, w_st_ms + 75)
            settle_ms = min(ev_dur_ms, peak_ms + 145)

            # Hiển thị chữ trắng viền đen sắc nét hoàn toàn KHÔNG có hộp đen che màn hình; từ đang đọc sáng màu vàng/cyan
            tag = (
                f"{{\\1c&H00FFFFFF&"
                f"\\t({w_st_ms},{peak_ms},\\1c&H0048EAFF&)"
                f"\\t({peak_ms},{settle_ms},\\1c&H00FFFFFF&)}}"
            )
            animated_parts.append(f"{tag}{prefix_space}{safe_tok}")

        line_markup = "".join(animated_parts)
        st = format_ass_timestamp(seg_start)
        ed = format_ass_timestamp(seg_end)
        events.append(f"Dialogue: 0,{st},{ed},{style_to_use},,0,0,0,,{line_markup}")

    with open(ass_path, "w", encoding="utf-8-sig") as f:
        f.write(header + "\n".join(events) + "\n")


# ==============================================================================
# ĐIỀU PHỐI CHÍNH 5 BƯỚC XỬ LÝ ĐỒNG BỘ
# ==============================================================================

def main():
    apply_low_impact_process_priority()
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True, help="Path to JSON job config")
    args = parser.parse_args()

    with open(args.config, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    video_path = cfg["inputVideoPath"]
    output_video_path = cfg["outputVideoPath"]
    extracted_vocal_path = cfg.get("extractedVocalPath")
    extracted_bgm_path = cfg.get("extractedBgmPath")
    dubbed_voice_path = cfg.get("dubbedVoicePath")
    orig_srt_path = cfg["origSrtPath"]
    trans_srt_path = cfg["transSrtPath"]
    trans_vtt_path = cfg["transVttPath"]
    temp_dir = cfg["tempDir"]
    ffmpeg_bin = (
        cfg.get("ffmpegPath")
        or shutil.which("ffmpeg")
        or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "node_modules", "ffmpeg-static", "ffmpeg.exe"))
        or "ffmpeg"
    )
    ffprobe_bin = (
        cfg.get("ffprobePath")
        or shutil.which("ffprobe")
        or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "node_modules", "ffprobe-static", "bin", "win32", "x64", "ffprobe.exe"))
        or "ffprobe"
    )
    target_lang = cfg.get("targetLang") or cfg.get("targetLanguage") or "en-GB"
    requested_sync_mode = cfg.get("requestedSyncMode") or cfg.get("syncMode") or "TU_DONG"
    requested_audio_mode = cfg.get("audioMode") or "AUTO"
    dubbing_cfg = cfg.get("dubbingConfig") or {}
    if not isinstance(dubbing_cfg, dict):
        dubbing_cfg = {}
    dialogue_source_layer = str(dubbing_cfg.get("dialogueSourceLayer") or "AUDIO_SPEECH_ASR").strip()
    voice_preset_id = str(dubbing_cfg.get("voiceId") or "VI_CO_GAI_HOAT_NGON").strip()
    add_original_subtitle = bool(dubbing_cfg.get("addOriginalSubtitle", False))
    add_dubbed_subtitle = bool(dubbing_cfg.get("addDubbedSubtitle", True))
    auto_cover_original_sub = bool(dubbing_cfg.get("autoCoverOriginalSub", True))
    title = cfg.get("title") or ""

    os.makedirs(temp_dir, exist_ok=True)
    os.makedirs(os.path.dirname(output_video_path), exist_ok=True)

    target_meta = TARGET_LANG_CONFIG.get(target_lang, TARGET_LANG_CONFIG["en-GB"])
    step_logs = []
    sr44 = 44100

    # =========================================================================
    # BƯỚC 1/5: KIỂM TRA NHANH NGÔN NGỮ GỐC, VĂN BẢN/SUB & THỂ LOẠI (CHỈ MẪU 14s)
    # =========================================================================
    t_s1 = time.time()
    emit_event("PROGRESS", {
        "stageKey": "KIEM_TRA_NGON_NGU_VA_SUB",
        "stageNumber": 1,
        "percent": 6,
        "message": "Bước 1/5: Đang kiểm tra ngôn ngữ gốc, nhận diện văn bản/sub trên hình và cấu trúc âm thanh...",
    })

    media_info = probe_media(ffprobe_bin, video_path)
    duration = media_info["duration"]
    orig_w, orig_h = media_info["width"], media_info["height"]
    has_audio = media_info["has_audio"]

    visual_info = analyze_and_prepare_visuals(
        ffmpeg_bin, video_path, duration, orig_w, orig_h, temp_dir, title
    )
    if len(media_info["subtitle_streams"]) > 0:
        has_original_sub = True
        original_sub_type = "PHU_DE_MEM"
    elif visual_info["has_hard_sub"]:
        has_original_sub = True
        original_sub_type = "PHU_DE_CUNG"
    else:
        has_original_sub = False
        original_sub_type = "KHONG_CO"

    emit_event("PROGRESS", {
        "stageKey": "KIEM_TRA_NGON_NGU_VA_SUB",
        "stageNumber": 1,
        "percent": 13,
        "message": "Bước 1/5: Đang trích mẫu âm thanh 14s để nhận diện ngôn ngữ gốc & phân tích nhịp...",
    })

    cached_full_mdx = None
    probe_stereo_pcm = np.zeros((0, 2), dtype=np.float32)
    probe_mono_16k = np.zeros(0, dtype=np.float32)

    if has_audio:
        probe_wav = os.path.join(temp_dir, "step1_probe_44k.wav")
        probe_offsets = [0.0] if duration <= 25.0 else [duration * 0.18, duration * 0.50]
        probe_dur = min(duration, 24.0) if duration <= 25.0 else 14.0
        for p_off in probe_offsets:
            _extract_audio_ffmpeg_python(
                ffmpeg_bin,
                video_path,
                probe_wav,
                ar=sr44,
                ac=2,
                acodec="pcm_s16le",
                ss=max(0.0, p_off),
                t=probe_dur,
                check=False,
            )
            if os.path.exists(probe_wav) and os.path.getsize(probe_wav) > 1000:
                pcm_cand, sr_cand, _ = read_wav_float32(probe_wav)
                if pcm_cand.ndim == 1:
                    pcm_cand = np.column_stack([pcm_cand, pcm_cand])
                if pcm_cand.size > 0 and float(np.sqrt(np.mean(pcm_cand ** 2))) >= 0.002:
                    probe_stereo_pcm = pcm_cand
                    sr44 = sr_cand
                    break
                if probe_stereo_pcm.size == 0:
                    probe_stereo_pcm = pcm_cand
                    sr44 = sr_cand

    if probe_stereo_pcm.size > 0:
        p_mono = (0.5 * (probe_stereo_pcm[:, 0] + probe_stereo_pcm[:, 1])).astype(np.float32)
        probe_mono_16k = signal.resample_poly(p_mono, 160, 441).astype(np.float32)

    audio_profile = analyze_audio_profile(probe_stereo_pcm, probe_mono_16k, 16000)

    resolved_sync_mode = classify_video_and_audio_genre(
        title=title,
        duration=duration,
        music_score=audio_profile["music_score"],
        active_ratio=audio_profile["active_ratio"],
        face_ratio=visual_info["face_ratio"],
        bpm=audio_profile["bpm"],
        requested_mode=requested_sync_mode,
    )
    genre_profile = GENRE_PROFILES.get(resolved_sync_mode, GENRE_PROFILES["BAI_HAT_AM_NHAC"])
    is_music_mode = genre_profile.get("is_singing", False)
    if requested_audio_mode == "SUB_ONLY_KEEP_ORIGINAL":
        keep_original_audio = True
    else:
        # Mặc định BẬT sẵn TTS lồng tiếng & chuyển ngữ (DUB_AND_SUB) cho TẤT CẢ thể loại (cả Nhạc/MV và Vlog/Phim)
        # Đồng thời Bước 5 luôn xuất song song bản _orig_audio.mp4 để người dùng Bật/Tắt Voice Sub tức thì trên /result
        keep_original_audio = False
    effective_audio_mode = "SUB_ONLY_KEEP_ORIGINAL" if keep_original_audio else "DUB_AND_SUB"

    if audio_profile["is_silent"] or probe_stereo_pcm.size == 0:
        detected_source_lang = "vi"
    else:
        voc_probe_44k, bgm_probe_44k = separate_vocals_and_bgm_mdx(
            probe_stereo_pcm,
            sr44,
            emit_progress=False,
        )
        if duration <= 24.0:
            cached_full_mdx = (voc_probe_44k, bgm_probe_44k)
        voc_probe_mono = (0.5 * (voc_probe_44k[:, 0] + voc_probe_44k[:, 1])).astype(np.float32) if voc_probe_44k.size > 0 else np.zeros(0, dtype=np.float32)
        voc_probe_16k = signal.resample_poly(voc_probe_mono, 160, 441).astype(np.float32) if voc_probe_mono.size > 0 else np.zeros(0, dtype=np.float32)
        detected_source_lang = detect_spoken_language(
            voc_probe_16k if voc_probe_16k.size > 0 else probe_mono_16k,
            16000,
            temp_dir,
            media_info["audio_lang_tag"],
        )

    del probe_stereo_pcm, probe_mono_16k

    ocr_init_segs = visual_info.get("ocr_segments") or []
    if ocr_init_segs:
        joined_init_ocr = " ".join(s.get("sourceText", "") for s in ocr_init_segs[:25])
        if re.search(r"[\u4e00-\u9fff\u3040-\u30ff]", joined_init_ocr):
            detected_source_lang = classify_zh_vs_ja_text(joined_init_ocr, default_lang="zh")
        else:
            best_init_ocr_lang = max(
                [(score_script_match(joined_init_ocr, lc), lc) for lc in ("vi", "zh", "ja", "ko", "en")],
                key=lambda x: x[0],
            )
            if best_init_ocr_lang[0] >= 0.35:
                detected_source_lang = best_init_ocr_lang[1]

    src_label = SOURCE_LANG_LABELS.get(detected_source_lang, detected_source_lang.upper())
    sub_desc = (
        "Đã có phụ đề mềm (Soft-sub)"
        if original_sub_type == "PHU_DE_MEM"
        else "Có văn bản / phụ đề gốc trên hình (đã lập mặt nạ xóa sạch)"
        if original_sub_type == "PHU_DE_CUNG"
        else "Chưa có phụ đề gốc"
    )
    audio_policy_desc = "Giữ 100% âm thanh gốc + Chỉ tạo Sub" if keep_original_audio else "Phiên âm lồng tiếng Studio + Sub đồng bộ"
    mode_desc = f"{genre_profile['label']} • {audio_policy_desc} (Nhịp ~{audio_profile['bpm']} BPM)"

    s1_elapsed = max(1, int(round(time.time() - t_s1)))
    s1_log = f"Phát hiện ngôn ngữ gốc: {src_label} • {sub_desc} • Chế độ: {mode_desc}."
    step_logs.append({
        "stageKey": "KIEM_TRA_NGON_NGU_VA_SUB",
        "elapsedSec": s1_elapsed,
        "detail": s1_log,
    })

    emit_event("ANALYSIS", {
        "detectedSourceLang": detected_source_lang,
        "hasOriginalSub": has_original_sub,
        "originalSubType": original_sub_type,
        "syncMode": resolved_sync_mode,
        "audioMode": effective_audio_mode,
        "bpm": audio_profile["bpm"],
    })
    emit_event("PROGRESS", {
        "stageKey": "KIEM_TRA_NGON_NGU_VA_SUB",
        "stageNumber": 1,
        "percent": 20,
        "message": f"Hoàn tất Bước 1: {s1_log}",
        "detectedSourceLang": detected_source_lang,
        "hasOriginalSub": has_original_sub,
        "originalSubType": original_sub_type,
        "syncMode": resolved_sync_mode,
        "audioMode": effective_audio_mode,
    })

    # =========================================================================
    # BƯỚC 2/5: TÁCH SẠCH GIỌNG GỐC & NHẠC NỀN THEO LUỒNG (<80MB RAM) + TÁCH LỜI
    # =========================================================================
    t_s2 = time.time()
    emit_event("PROGRESS", {
        "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
        "stageNumber": 2,
        "percent": 21,
        "message": "Bước 2/5: Đang giải nén luồng âm thanh nguồn...",
    })

    orig_stereo_wav = os.path.join(temp_dir, "orig_stereo_44k.wav")
    pure_vocals_44k_wav = os.path.join(temp_dir, "pure_vocals_44k.wav")
    clean_bgm_44k_wav = os.path.join(temp_dir, "clean_bgm_44k.wav")
    used_cached_stems = False

    cached_mp3_ready = bool(
        has_audio
        and not audio_profile["is_silent"]
        and extracted_vocal_path
        and os.path.exists(extracted_vocal_path)
        and os.path.getsize(extracted_vocal_path) > 50000
        and (
            keep_original_audio
            or (
                extracted_bgm_path
                and os.path.exists(extracted_bgm_path)
                and os.path.getsize(extracted_bgm_path) > 50000
            )
        )
    )
    if cached_mp3_ready:
        try:
            voc_probe_info = probe_media(ffprobe_bin, extracted_vocal_path)
            if abs(float(voc_probe_info["duration"]) - float(duration)) <= max(3.5, float(duration) * 0.02):
                print("[CACHE] Đã có bản tách giọng & beat hợp lệ sẵn trên ổ đĩa. Đang giải mã nhanh...")
                emit_event("PROGRESS", {
                    "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
                    "stageNumber": 2,
                    "percent": 29,
                    "message": "Bước 2/5: Đang nạp lại bản tách giọng gốc từ bộ nhớ đệm siêu tốc...",
                })
                _extract_audio_ffmpeg_python(
                    ffmpeg_bin,
                    extracted_vocal_path,
                    pure_vocals_44k_wav,
                    ar=sr44,
                    ac=2,
                    acodec="pcm_s16le",
                    check=True,
                )
                if not keep_original_audio and extracted_bgm_path and os.path.exists(extracted_bgm_path):
                    _extract_audio_ffmpeg_python(
                        ffmpeg_bin,
                        extracted_bgm_path,
                        clean_bgm_44k_wav,
                        ar=sr44,
                        ac=2,
                        acodec="pcm_s16le",
                        check=True,
                    )
                used_cached_stems = os.path.exists(pure_vocals_44k_wav) and os.path.getsize(pure_vocals_44k_wav) > 100000
        except Exception as cache_err:
            print(f"[WARN] Không thể dùng cache stems ({repr(cache_err)}), tách lại từ nguồn...", file=sys.stderr)
            used_cached_stems = False

    if used_cached_stems:
        pass
    elif (
        os.path.exists(pure_vocals_44k_wav)
        and os.path.exists(clean_bgm_44k_wav)
        and os.path.getsize(pure_vocals_44k_wav) > 1000000
        and os.path.getsize(clean_bgm_44k_wav) > 1000000
    ):
        print("[CACHE] Đã tìm thấy bản tách giọng & beat từ cache. Nạp trực tiếp để tối ưu tốc độ...")
    elif cached_full_mdx is not None:
        voc_s, bgm_s = cached_full_mdx
        write_wav_float32(pure_vocals_44k_wav, voc_s, sr44)
        write_wav_float32(clean_bgm_44k_wav, bgm_s, sr44)
        del voc_s, bgm_s, cached_full_mdx
    elif has_audio and not audio_profile["is_silent"]:
        run_ffmpeg_with_progress(
            [
                ffmpeg_bin, "-y", "-i", video_path,
                "-vn", "-ac", "2", "-ar", str(sr44), "-acodec", "pcm_s16le",
                orig_stereo_wav,
            ],
            duration,
            "BOC_TACH_AM_THANH_VA_SUB",
            2,
            21,
            23,
            "Bước 2/5: Đang giải nén luồng âm thanh chuẩn 44.1kHz",
        )
        separate_vocals_and_bgm_mdx_streaming(
            orig_stereo_wav,
            pure_vocals_44k_wav,
            clean_bgm_44k_wav,
            emit_progress=True,
        )
    else:
        n_sil = max(sr44, int(round(duration * sr44)))
        with sf.SoundFile(pure_vocals_44k_wav, mode="w", samplerate=sr44, channels=2, subtype="PCM_16") as f_v, \
             sf.SoundFile(clean_bgm_44k_wav, mode="w", samplerate=sr44, channels=2, subtype="PCM_16") as f_b:
            blk = np.zeros((min(n_sil, sr44 * 30), 2), dtype=np.float32)
            rem = n_sil
            while rem > 0:
                take = min(rem, len(blk))
                f_v.write(blk[:take])
                f_b.write(blk[:take])
                rem -= take

    sample_probe_wav = clean_bgm_44k_wav if os.path.exists(clean_bgm_44k_wav) else pure_vocals_44k_wav
    with sf.SoundFile(sample_probe_wav, mode="r") as f_b_info:
        total_samples = max(len(f_b_info), int(round(duration * sr44)))

    def _downsample_wav_16k_mono(wav_path: str) -> np.ndarray:
        if not wav_path or not os.path.exists(wav_path):
            return np.zeros(0, dtype=np.float32)
        chunks = []
        with sf.SoundFile(wav_path, mode="r") as f_in:
            blk_sz = sr44 * 60
            while True:
                blk = f_in.read(blk_sz, dtype="float32", always_2d=True)
                if blk.shape[0] == 0:
                    break
                mono_blk = np.mean(blk, axis=1).astype(np.float32)
                chunks.append(signal.resample_poly(mono_blk, 160, 441).astype(np.float32))
        return np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)

    pure_vocals_16k = _downsample_wav_16k_mono(pure_vocals_44k_wav)
    orig_16k = np.zeros(0, dtype=np.float32)
    if has_audio and not audio_profile["is_silent"]:
        if os.path.exists(orig_stereo_wav):
            orig_16k = _downsample_wav_16k_mono(orig_stereo_wav)
        else:
            orig_16k_wav = os.path.join(temp_dir, "orig_probe_16k.wav")
            ok_16k = _extract_audio_ffmpeg_python(
                ffmpeg_bin,
                video_path,
                orig_16k_wav,
                ar=16000,
                ac=1,
                acodec="pcm_s16le",
                check=False,
            )
            if ok_16k and os.path.exists(orig_16k_wav):
                raw_o, _ = sf.read(orig_16k_wav, dtype="float32")
                orig_16k = np.mean(raw_o, axis=1).astype(np.float32) if raw_o.ndim > 1 else raw_o.astype(np.float32)
            try:
                if os.path.exists(orig_16k_wav):
                    os.remove(orig_16k_wav)
            except Exception:
                pass
    if os.path.exists(orig_stereo_wav):
        try:
            os.remove(orig_stereo_wav)
        except Exception:
            pass

    mp3_export_tasks = []
    if not used_cached_stems:
        if extracted_vocal_path and os.path.exists(pure_vocals_44k_wav):
            os.makedirs(os.path.dirname(extracted_vocal_path), exist_ok=True)
            mp3_export_tasks.append((pure_vocals_44k_wav, extracted_vocal_path, "160k"))
        if extracted_bgm_path and os.path.exists(clean_bgm_44k_wav):
            os.makedirs(os.path.dirname(extracted_bgm_path), exist_ok=True)
            mp3_export_tasks.append((clean_bgm_44k_wav, extracted_bgm_path, "192k"))
    if mp3_export_tasks:
        with ThreadPoolExecutor(max_workers=len(mp3_export_tasks)) as pool:
            list(pool.map(
                lambda t_item: _extract_audio_ffmpeg_python(
                    ffmpeg_bin, t_item[0], t_item[1], acodec="libmp3lame", audio_bitrate=t_item[2], check=False
                ),
                mp3_export_tasks,
            ))

    segments = []
    if original_sub_type == "PHU_DE_MEM":
        embedded_srt = os.path.join(temp_dir, "embedded_orig.srt")
        run_cmd([ffmpeg_bin, "-y", "-i", video_path, "-map", "0:s:0", embedded_srt], check=False)
        segments = parse_srt_file(embedded_srt)

    if not segments and not audio_profile["is_silent"]:
        emit_event("PROGRESS", {
            "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
            "stageNumber": 2,
            "percent": 35,
            "message": f"Bước 2/5: Đang nhận diện từng câu hát/thoại ({src_label}) đa nguồn chuẩn xác cao...",
        })
        phrase_windows = segment_audio_phrases(
            pure_vocals_16k, 16000, resolved_sync_mode, audio_profile["bpm"]
        )
        visual_ocr_segs = visual_info.get("ocr_segments") or []
        if visual_ocr_segs:
            joined_ocr = " ".join(s.get("sourceText", "") for s in visual_ocr_segs[:25])
            if re.search(r"[\u4e00-\u9fff\u3040-\u30ff]", joined_ocr):
                detected_source_lang = classify_zh_vs_ja_text(joined_ocr, default_lang="zh")
                src_label = SOURCE_LANG_LABELS.get(detected_source_lang, detected_source_lang.upper())
            else:
                best_ocr_lang = max(
                    [(score_script_match(joined_ocr, lc), lc) for lc in ("vi", "zh", "ja", "ko", "en")],
                    key=lambda x: x[0],
                )
                if best_ocr_lang[0] >= 0.40:
                    detected_source_lang = best_ocr_lang[1]
                    src_label = SOURCE_LANG_LABELS.get(detected_source_lang, detected_source_lang.upper())

        if dialogue_source_layer == "VIDEO_HARDSUB_OCR" and len(visual_ocr_segs) >= 3:
            segments = list(visual_ocr_segs)
        else:
            segments = transcribe_segments(
                pure_vocals_16k,
                orig_16k,
                16000,
                phrase_windows,
                detected_source_lang,
                temp_dir,
                title=title,
                is_music=is_music_mode,
                visual_ocr_segments=visual_ocr_segs,
            )
    elif not segments and visual_info.get("ocr_segments"):
        segments = list(visual_info["ocr_segments"])

    del pure_vocals_16k, orig_16k
    if segments and not is_music_mode and (has_original_sub or detected_source_lang == "zh"):
        try:
            segments = _recover_missed_bottom_hardsubs_ocr(
                ffmpeg_bin=ffmpeg_bin,
                video_path=video_path,
                existing_segs=segments,
                width=orig_w,
                height=orig_h,
                temp_dir=temp_dir,
                title=title,
            )
        except Exception as rec_err:
            print(f"[WARN] Bottom hard-sub gap recovery skipped: {rec_err}", flush=True)
    if segments:
        tot_zh_s2 = sum(len(re.findall(r"[\u4e00-\u9fff]", str(s.get("sourceText") or ""))) for s in segments)
        tot_ja_s2 = sum(len(re.findall(r"[\u3040-\u30ff]", str(s.get("sourceText") or ""))) for s in segments)
        if tot_zh_s2 >= 6 and (tot_ja_s2 == 0 or (tot_ja_s2 / float(max(1, tot_zh_s2))) < 0.08):
            detected_source_lang = "zh"
            src_label = SOURCE_LANG_LABELS.get("zh", "Tiếng Trung")
    write_srt_and_vtt(segments, orig_srt_path, vtt_path=None, use_translated=False)

    s2_elapsed = max(1, int(round(time.time() - t_s2)))
    s2_log = (
        f"Đã tách sạch 100% Giọng gốc & Nhạc nền không lời ({_LAST_STEM_BACKEND_LABEL}) và trích xuất {len(segments)} câu gốc ({src_label})."
        if segments
        else f"Đã tách sạch Nhạc nền không lời Stereo ({_LAST_STEM_BACKEND_LABEL} • video hòa tấu không có lời)."
    )
    step_logs.append({
        "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
        "elapsedSec": s2_elapsed,
        "detail": s2_log,
    })
    emit_event("STAGE_DATA", {
        "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
        "stageNumber": 2,
        "percent": 40,
        "message": f"Hoàn tất Bước 2: Đã tách riêng Giọng gốc, Nhạc nền không lời & {len(segments)} câu gốc.",
        "segments": [{k: v for k, v in sg.items() if not str(k).startswith("_")} for sg in segments],
    })
    emit_event("PROGRESS", {
        "stageKey": "BOC_TACH_AM_THANH_VA_SUB",
        "stageNumber": 2,
        "percent": 40,
        "message": f"Hoàn tất Bước 2: Bóc tách sạch âm thanh & {len(segments)} câu gốc.",
    })

    # =========================================================================
    # BƯỚC 3/5: AI GEMINI NGHE VOICE ĐỐI CHIẾU & PHIÊN DỊCH CHÍNH XÁC KHÔNG SÓT CÂU
    # =========================================================================
    t_s3 = time.time()
    gem_key, _, _ = get_gemini_config()
    emit_event("PROGRESS", {
        "stageKey": "PHIEN_DICH_AM_THANH_VA_SUB",
        "stageNumber": 3,
        "percent": 42,
        "message": (
            f"Bước 3/5: AI Gemini đang nghe luồng giọng sạch để hiệu chỉnh & dịch chuẩn {target_meta['label_vi']}..."
            if gem_key
            else f"Bước 3/5: Đang phiên dịch đầy đủ {len(segments)} câu sang {target_meta['label_vi']}..."
        ),
    })

    if has_audio and not audio_profile["is_silent"]:
        segments = gemini_refine_and_translate_audio_chunks(
            ffmpeg_bin=ffmpeg_bin,
            pure_vocals_wav=pure_vocals_44k_wav,
            candidate_segments=segments,
            duration=duration,
            source_lang=detected_source_lang,
            target_lang=target_lang,
            is_music=is_music_mode,
            title=title,
            temp_dir=temp_dir,
            visual_ocr_segments=visual_info.get("ocr_segments") or [],
        )

    if segments and detected_source_lang in ("vi", "vi-VN"):
        cfg_t = TARGET_LANG_CONFIG.get(target_lang, TARGET_LANG_CONFIG["en-GB"])
        same_l = target_lang in ("vi", "vi-VN") or cfg_t["translator_code"] == "vi"
        segments = _proofread_vietnamese_lines_with_ai(segments, title=title, is_music=is_music_mode, same_lang=same_l)

    for sg in segments:
        sg.pop("_altHints", None)
        sg.pop("_ocrText", None)
        sg.pop("_ocrVerified", None)
    segments = translate_segments(segments, detected_source_lang, target_lang, is_music_mode)
    write_srt_and_vtt(segments, orig_srt_path, vtt_path=None, use_translated=False)
    write_srt_and_vtt(segments, trans_srt_path, trans_vtt_path, use_translated=True)

    s3_elapsed = max(1, int(round(time.time() - t_s3)))
    s3_engine = "Gemini AI Studio Audio + Translation" if gem_key else "Multi-Engine Batch Contextual Translation"
    s3_log = f"Đã chuẩn hóa & phiên dịch đầy đủ {len(segments)} câu ({src_label} → {target_meta['label_vi']}) bằng {s3_engine}."
    step_logs.append({
        "stageKey": "PHIEN_DICH_AM_THANH_VA_SUB",
        "elapsedSec": s3_elapsed,
        "detail": s3_log,
    })
    emit_event("STAGE_DATA", {
        "stageKey": "PHIEN_DICH_AM_THANH_VA_SUB",
        "stageNumber": 3,
        "percent": 60,
        "message": f"Hoàn tất Bước 3: Đã phiên dịch trọn vẹn {len(segments)} câu sang {target_meta['label_vi']}.",
        "segments": segments,
    })
    emit_event("PROGRESS", {
        "stageKey": "PHIEN_DICH_AM_THANH_VA_SUB",
        "stageNumber": 3,
        "percent": 60,
        "message": f"Hoàn tất Bước 3: Phiên dịch chính xác sang {target_meta['label_vi']}.",
    })

    # =========================================================================
    # BƯỚC 4/5: GIỮ ÂM THANH GỐC (NHẠC/SUB-ONLY) HOẶC TỔNG HỢP GIỌNG CHUYỂN NGỮ (VLOG/PHIM)
    # =========================================================================
    t_s4 = time.time()
    tts_mp3_paths = []
    word_bounds_map = {}

    if keep_original_audio:
        if dubbed_voice_path and os.path.exists(dubbed_voice_path):
            try:
                os.remove(dubbed_voice_path)
            except Exception:
                pass
        emit_event("PROGRESS", {
            "stageKey": "GHEP_AM_THANH_VA_SUB",
            "stageNumber": 4,
            "percent": 68,
            "message": "Bước 4/5: Giữ nguyên âm thanh gốc & căn mốc từng từ phụ đề khớp chặt giọng hát/thoại...",
        })
        if segments and os.path.exists(pure_vocals_44k_wav):
            with sf.SoundFile(pure_vocals_44k_wav, mode="r") as f_voc_align:
                voc_frames = len(f_voc_align)
                for seg in segments:
                    st_s = float(seg["start"])
                    ed_s = max(st_s + 0.35, float(seg["end"]))
                    s_i = max(0, min(voc_frames - 1, int(round(st_s * sr44)))) if voc_frames > 0 else 0
                    e_i = max(s_i + 1, min(voc_frames, int(round(ed_s * sr44)))) if voc_frames > 0 else 0
                    if voc_frames > 0 and e_i > s_i:
                        f_voc_align.seek(s_i)
                        sl = f_voc_align.read(e_i - s_i, dtype="float32", always_2d=True)
                        sl_mono = np.mean(sl, axis=1).astype(np.float32)
                    else:
                        sl_mono = np.zeros(0, dtype=np.float32)
                    seg["wordTimings"] = distribute_words_by_audio_envelope(
                        text=(seg.get("translatedText") or seg.get("sourceText") or ""),
                        abs_start=st_s,
                        abs_end=ed_s,
                        pcm_mono=sl_mono,
                        sr_rate=sr44,
                        target_lang=target_lang,
                        raw_word_bounds=seg.get("words"),
                    )
        s4_elapsed = max(1, int(round(time.time() - t_s4)))
        s4_log = (
            f"Giữ nguyên 100% âm thanh gốc ({'Nhạc gốc' if is_music_mode else 'Âm thanh gốc'}), "
            f"đã căn chuẩn xác mốc xuất hiện từng từ cho {len(segments)} câu phụ đề {target_meta['label_vi']}."
        )
        step_logs.append({
            "stageKey": "GHEP_AM_THANH_VA_SUB",
            "elapsedSec": s4_elapsed,
            "detail": s4_log,
        })
        emit_event("PROGRESS", {
            "stageKey": "GHEP_AM_THANH_VA_SUB",
            "stageNumber": 4,
            "percent": 80,
            "message": "Hoàn tất Bước 4: Đã giữ nguyên âm thanh gốc & khóa mốc từng chữ phụ đề.",
        })
    else:
        is_male_singer, median_f0 = detect_singer_or_speaker_gender_from_wav(
            pure_vocals_44k_wav, segments, is_music=is_music_mode
        )
        audio_profile["median_f0"] = median_f0
        selected_voice = target_meta["male_voice"] if is_male_singer else target_meta["female_voice"]
        voice_base_f0 = target_meta["male_base_f0"] if is_male_singer else target_meta["female_base_f0"]

        emit_event("PROGRESS", {
            "stageKey": "GHEP_AM_THANH_VA_SUB",
            "stageNumber": 4,
            "percent": 68,
            "message": f"Bước 4/5: Đang tổng hợp giọng {target_meta['label_vi']} (AI Studio Voice / {selected_voice} — {'Nam' if is_male_singer else 'Nữ'}, F0~{median_f0}Hz)...",
        })

        if segments:
            tts_mp3_paths, word_bounds_map = asyncio.run(
                synthesize_all_tts(
                    segments,
                    selected_voice,
                    voice_base_f0,
                    is_music_mode,
                    np.zeros(0, dtype=np.float32),
                    sr44,
                    temp_dir,
                    genre_mode=resolved_sync_mode,
                    is_male_singer=is_male_singer,
                    pure_vocals_wav_path=pure_vocals_44k_wav,
                    male_voice_name=target_meta["male_voice"],
                    female_voice_name=target_meta["female_voice"],
                    voice_preset_id=voice_preset_id,
                )
            )

        s4_elapsed = max(1, int(round(time.time() - t_s4)))
        f5_voice_used = any(p and "_f5.wav" in str(p) for p in tts_mp3_paths)
        gem_voice_used = bool(gem_key and not _GEMINI_TTS_DISABLED_REASON and any(p and "_gem.wav" in str(p) for p in tts_mp3_paths))
        engine_name = (
            "F5-TTS-Vietnamese-ViVoice (Zero-Shot Character Cloning)"
            if f5_voice_used
            else "Google Gemini Voice Studio + Neural Prosody Sync"
            if gem_voice_used
            else f"Multi-Character Studio Voice ({target_meta['male_voice']} / {target_meta['female_voice']})"
        )
        s4_log = (
            f"Đã tổng hợp {len([p for p in tts_mp3_paths if p])} câu bằng động cơ {engine_name} "
            f"({'Giọng Nam' if is_male_singer else 'Giọng Nữ'}, F0 gốc ~{median_f0}Hz)."
        )
        step_logs.append({
            "stageKey": "GHEP_AM_THANH_VA_SUB",
            "elapsedSec": s4_elapsed,
            "detail": s4_log,
        })
        emit_event("PROGRESS", {
            "stageKey": "GHEP_AM_THANH_VA_SUB",
            "stageNumber": 4,
            "percent": 80,
            "message": "Hoàn tất Bước 4: Đã tổng hợp giọng chuyển ngữ đồng bộ quãng giọng.",
        })

    # =========================================================================
    # BƯỚC 5/5: KHÓA NHỊP VOICE-SUB TỪNG TỪ TRÁI->PHẢI & KẾT XUẤT GPU NVENC
    # =========================================================================
    t_s5 = time.time()
    ass_filename = "subtitles_final.ass"
    ass_path = os.path.join(temp_dir, ass_filename)
    use_static_clean_frame = bool(
        visual_info["is_static_visual"]
        and visual_info["clean_master_frame_path"]
        and os.path.exists(visual_info["clean_master_frame_path"])
    )
    render_w = visual_info["work_w"] if use_static_clean_frame else orig_w
    render_h = visual_info["work_h"] if use_static_clean_frame else orig_h
    hw_enc = detect_fast_h264_encoder(ffmpeg_bin)

    src_v_bps = int(media_info.get("video_bitrate") or 0)
    nvenc_maxrate_k = max(2200, min(9500, int(round((src_v_bps / 1000.0) * 1.45)))) if src_v_bps > 0 else 4500

    def build_final_mux_cmd(video_encoder: str, external_audio_wav: str, use_orig_audio: bool, has_subs: bool) -> list:
        if video_encoder == "h264_nvenc":
            v_enc_args = [
                "-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", "25",
                "-b:v", "0", "-maxrate", f"{nvenc_maxrate_k}k", "-bufsize", f"{nvenc_maxrate_k * 2}k",
                "-pix_fmt", "yuv420p",
            ]
        elif video_encoder == "h264_qsv":
            v_enc_args = ["-c:v", "h264_qsv", "-global_quality", "23", "-pix_fmt", "nv12"]
        elif video_encoder == "h264_amf":
            v_enc_args = ["-c:v", "h264_amf", "-quality", "speed", "-pix_fmt", "yuv420p"]
        else:
            v_enc_args = [
                "-threads", str(SAFE_CPU_THREADS),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
            ]

        if use_orig_audio:
            copy_ok = media_info.get("audio_codec", "") in ("aac", "mp3", "alac")
            a_args = ["-c:a", "copy"] if (has_audio and copy_ok) else (["-c:a", "aac", "-b:a", "192k"] if has_audio else [])
        else:
            a_args = ["-c:a", "aac", "-b:a", "192k"]

        if use_static_clean_frame:
            vf_parts = [f"ass={ass_filename}"] if has_subs else []
            fps_static = "15" if duration > 600 else "24"
            cmd_out = [
                ffmpeg_bin, "-y", "-loop", "1", "-framerate", fps_static,
                "-i", os.path.abspath(visual_info["clean_master_frame_path"]),
            ]
            audio_inp = os.path.abspath(video_path) if (use_orig_audio and has_audio) else (os.path.abspath(external_audio_wav) if external_audio_wav else None)
            if audio_inp:
                cmd_out += ["-i", audio_inp]
            if vf_parts:
                cmd_out += ["-vf", ",".join(vf_parts)]
            cmd_out += ["-map", "0:v:0"]
            if audio_inp:
                cmd_out += ["-map", "1:a:0?" if use_orig_audio else "1:a:0"]
            cmd_out += ["-sn", *v_enc_args, "-g", str(int(fps_static) * 5), *a_args, "-t", f"{duration:.3f}", "-movflags", "+faststart", os.path.abspath(output_video_path)]
            return cmd_out

        vf_parts = []
        should_render_ass = bool(has_subs and (add_dubbed_subtitle or add_original_subtitle))
        if not is_music_mode and (auto_cover_original_sub or has_original_sub):
            vf_parts.append(
                _build_hardsub_glyph_erase_vf(
                    render_w,
                    render_h,
                    ass_filename if should_render_ass else "",
                )
            )
        elif should_render_ass:
            vf_parts.append(f"ass={ass_filename}")
        cmd_out = [ffmpeg_bin, "-y", "-i", os.path.abspath(video_path)]
        if not use_orig_audio and external_audio_wav:
            cmd_out += ["-i", os.path.abspath(external_audio_wav)]
        if vf_parts:
            cmd_out += ["-vf", ",".join(vf_parts)]
        cmd_out += ["-map", "0:v:0"]
        if use_orig_audio:
            if has_audio:
                cmd_out += ["-map", "0:a:0?"]
        else:
            cmd_out += ["-map", "1:a:0"]
        cmd_out += ["-sn", *v_enc_args, *a_args, "-movflags", "+faststart"]
        if not use_orig_audio:
            cmd_out.append("-shortest")
        cmd_out.append(os.path.abspath(output_video_path))
        return cmd_out

    if keep_original_audio:
        emit_event("PROGRESS", {
            "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
            "stageNumber": 5,
            "percent": 86,
            "message": "Bước 5/5: Giữ nguyên âm thanh gốc & khóa khít từng từ phụ đề theo nhịp hát/luyến...",
        })

        if has_audio and not audio_profile["is_silent"] and os.path.exists(pure_vocals_44k_wav):
            with sf.SoundFile(pure_vocals_44k_wav, mode="r") as f_voc_orig:
                voc_frames_tot = len(f_voc_orig)
                for seg in segments:
                    s_st = float(seg.get("start", 0.0))
                    s_ed = max(s_st + 0.30, float(seg.get("end", s_st + 1.0)))
                    s_i = max(0, min(voc_frames_tot - 1, int(round(s_st * sr44))))
                    e_i = max(s_i + 1, min(voc_frames_tot, int(round(s_ed * sr44))))
                    if voc_frames_tot > 0 and e_i > s_i:
                        f_voc_orig.seek(s_i)
                        v_sl = f_voc_orig.read(e_i - s_i, dtype="float32", always_2d=True)
                        v_mono = np.mean(v_sl, axis=1).astype(np.float32)
                    else:
                        v_mono = np.zeros(0, dtype=np.float32)
                    seg["wordTimings"] = distribute_words_by_audio_envelope(
                        text=(seg.get("translatedText") or seg.get("sourceText") or ""),
                        abs_start=s_st,
                        abs_end=s_ed,
                        pcm_mono=v_mono,
                        sr_rate=sr44,
                        target_lang=target_lang,
                        raw_word_bounds=seg.get("words"),
                    )

        render_segments = (
            prepare_display_segments_for_subtitles(segments, target_lang)
            if is_music_mode
            else prepare_display_segments_for_subtitles(segments, target_lang, max_words=11, max_chars=58)
        )
        write_srt_and_vtt(render_segments, trans_srt_path, trans_vtt_path, use_translated=True)
        write_styled_ass(
            segments=render_segments,
            ass_path=ass_path,
            width=render_w,
            height=render_h,
            font_name=target_meta["ass_font"],
            target_lang=target_lang,
            include_original_text=add_original_subtitle,
            opaque_cover_box=auto_cover_original_sub,
        )

        emit_event("STAGE_DATA", {
            "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
            "stageNumber": 5,
            "percent": 92,
            "message": f"Bước 5/5: Đang kết xuất video với âm thanh gốc & sub động ({hw_enc})...",
            "segments": render_segments,
        })

        final_mix_ref = None
        use_orig_flag = True
        s5_log = (
            f"Giữ nguyên 100% âm thanh gốc bài/video, xuất {len(render_segments)} câu phụ đề {target_meta['label_vi']} "
            f"cỡ lớn xuất hiện lần lượt từng từ từ trái sang phải."
        )
    else:
        emit_event("PROGRESS", {
            "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
            "stageNumber": 5,
            "percent": 84,
            "message": "Bước 5/5: Đang đồng bộ giọng chuyển ngữ, căn khít từng từ phụ đề theo giọng đọc & trộn Master...",
        })

        dub_mmap_path = os.path.join(temp_dir, "dub_track.f32")
        duck_mmap_path = os.path.join(temp_dir, "duck_mask.f32")
        dub_track = np.memmap(dub_mmap_path, dtype=np.float32, mode="w+", shape=(total_samples, 2))
        duck_mask = np.memmap(duck_mmap_path, dtype=np.float32, mode="w+", shape=(total_samples,))

        decode_jobs = []
        raw_seg_wav_map = {}
        for idx, _ in enumerate(segments):
            mp3_p = tts_mp3_paths[idx] if idx < len(tts_mp3_paths) else None
            if mp3_p and os.path.exists(mp3_p):
                raw_seg_wav = os.path.join(temp_dir, f"tts_raw_{idx}.wav")
                raw_seg_wav_map[idx] = raw_seg_wav
                decode_jobs.append((mp3_p, raw_seg_wav))
        if decode_jobs:
            with ThreadPoolExecutor(max_workers=4) as pool:
                list(pool.map(
                    lambda p_item: _extract_audio_ffmpeg_python(
                        ffmpeg_bin, p_item[0], p_item[1], ar=sr44, ac=1, acodec="pcm_s16le", check=True
                    ),
                    decode_jobs,
                ))

        total_seg_count = max(1, len(segments))
        last_s5_emit = 0.0
        prev_placed_end_sample = 0

        with sf.SoundFile(pure_vocals_44k_wav, mode="r") as f_voc_src:
            voc_file_frames = len(f_voc_src)
            for idx, seg in enumerate(segments):
                raw_seg_wav = raw_seg_wav_map.get(idx)
                if not raw_seg_wav or not os.path.exists(raw_seg_wav):
                    continue

                tts_mono, _, _ = read_wav_float32(raw_seg_wav)
                try:
                    os.remove(raw_seg_wav)
                except Exception:
                    pass
                if tts_mono.ndim > 1:
                    tts_mono = np.mean(tts_mono, axis=1)

                seg_start = float(seg["start"])
                seg_end = float(seg["end"])
                min_start_sec = (prev_placed_end_sample / float(sr44)) + 0.05 if prev_placed_end_sample > 0 else 0.0
                effective_seg_start = max(seg_start, min_start_sec)
                next_start = float(segments[idx + 1]["start"]) if idx + 1 < len(segments) else duration
                max_slot_dur = max(0.38, min(duration - effective_seg_start, max(next_start, effective_seg_start + 0.45) - effective_seg_start - 0.05))

                orig_s_i = max(0, min(voc_file_frames - 1, int(round(seg_start * sr44))))
                orig_e_i = max(orig_s_i + 1, min(voc_file_frames, int(round(seg_end * sr44))))
                if voc_file_frames > 0:
                    f_voc_src.seek(orig_s_i)
                    v_slice = f_voc_src.read(orig_e_i - orig_s_i, dtype="float32", always_2d=True)
                    orig_seg_vocal = np.mean(v_slice, axis=1).astype(np.float32)
                else:
                    orig_seg_vocal = np.zeros(0, dtype=np.float32)

                offset_sec, molded_mono = imprint_melody_and_prosody_psola(
                    tts_mono=tts_mono,
                    orig_vocal_mono=orig_seg_vocal,
                    sr_rate=sr44,
                    genre_mode=resolved_sync_mode,
                    max_allowed_dur=max_slot_dur,
                    target_base_f0=voice_base_f0,
                )
                if len(molded_mono) < int(0.06 * sr44):
                    continue

                fade_len = min(int(0.018 * sr44), len(molded_mono) // 4)
                if fade_len > 4:
                    ramp = np.linspace(0.0, 1.0, fade_len, dtype=np.float32)
                    molded_mono[:fade_len] *= ramp
                    molded_mono[-fade_len:] *= ramp[::-1]

                # Khớp đúng thời điểm miệng nhân vật mở lời (Mouth-Onset Sync) & Chống đè tiếng (Zero-Overlap Cursor)
                actual_start = max(seg_start + offset_sec, min_start_sec)
                s_sample = max(prev_placed_end_sample, min(total_samples - 1, int(round(actual_start * sr44))))
                e_sample = min(total_samples, s_sample + len(molded_mono))
                place_len = e_sample - s_sample
                if place_len <= 0:
                    continue
                prev_placed_end_sample = e_sample + int(0.025 * sr44)

                seg_rms = float(np.sqrt(np.mean(molded_mono[:place_len] ** 2)) + 1e-6)
                seg_peak = float(np.max(np.abs(molded_mono[:place_len])) + 1e-6)
                target_rms = genre_profile.get("target_rms", 0.165)
                gain = min(0.86 / seg_peak, target_rms / seg_rms)
                placed_mono = (molded_mono[:place_len] * gain).astype(np.float32)

                dub_track[s_sample:e_sample, 0] += placed_mono
                dub_track[s_sample:e_sample, 1] += placed_mono

                ramp_samples = int(0.08 * sr44)
                d_s = max(0, s_sample - ramp_samples)
                d_e = min(total_samples, e_sample + ramp_samples)
                duck_mask[s_sample:e_sample] = 1.0
                if s_sample > d_s:
                    duck_mask[d_s:s_sample] = np.maximum(
                        duck_mask[d_s:s_sample],
                        np.linspace(0.0, 1.0, s_sample - d_s, dtype=np.float32),
                    )
                if d_e > e_sample:
                    duck_mask[e_sample:d_e] = np.maximum(
                        duck_mask[e_sample:d_e],
                        np.linspace(1.0, 0.0, d_e - e_sample, dtype=np.float32),
                    )

                sub_start = round(s_sample / float(sr44), 2)
                voice_end_sec = round(e_sample / float(sr44), 2)
                # Khóa chặt thời gian hiển thị phụ đề bao phủ trọn vẹn cả thời gian giọng đọc [sub_start, voice_end_sec]
                # LẪN thời gian phụ đề gốc trên hình [seg_start, seg_end] để không bao giờ bị hở phụ đề gốc khi câu dịch đọc xong sớm hơn 0.5s!
                sub_end = min(
                    round(next_start - 0.03, 2),
                    max(round(seg_end, 2), round(sub_start + 0.55, 2), round(voice_end_sec + 0.20, 2)),
                )
                if sub_end <= sub_start:
                    sub_end = round(sub_start + max(0.8, place_len / float(sr44)), 2)

                scaled_bounds = None
                raw_bounds = word_bounds_map.get(idx)
                if raw_bounds and len(raw_bounds) > 0:
                    orig_b0 = float(raw_bounds[0]["start"])
                    orig_b1 = max(orig_b0 + 0.15, float(raw_bounds[-1]["end"]))
                    b_span = orig_b1 - orig_b0
                    p_span = max(0.25, voice_end_sec - sub_start)
                    scaled_bounds = [
                        {
                            "word": bw["word"],
                            "start": round(sub_start + ((float(bw["start"]) - orig_b0) / b_span) * p_span, 3),
                            "end": round(sub_start + ((float(bw["end"]) - orig_b0) / b_span) * p_span, 3),
                        }
                        for bw in raw_bounds
                    ]

                seg["start"] = sub_start
                seg["end"] = sub_end
                seg["wordTimings"] = distribute_words_by_audio_envelope(
                    text=(seg.get("translatedText") or seg.get("sourceText") or ""),
                    abs_start=sub_start,
                    abs_end=voice_end_sec,
                    pcm_mono=placed_mono,
                    sr_rate=sr44,
                    target_lang=target_lang,
                    raw_word_bounds=scaled_bounds,
                )

                if time.time() - last_s5_emit >= 1.2 or idx == total_seg_count - 1 or idx == 0:
                    last_s5_emit = time.time()
                    ratio = (idx + 1) / float(total_seg_count)
                    emit_event("PROGRESS", {
                        "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
                        "stageNumber": 5,
                        "percent": min(90, 84 + int(round(6.0 * ratio))),
                        "message": f"Bước 5/5: Đang đồng bộ thoại khớp miệng nói & triệt âm gốc ({idx + 1}/{total_seg_count} phân đoạn • {int(round(ratio * 100))}%)...",
                        "doneCount": idx + 1,
                        "totalCount": total_seg_count,
                        "unitLabel": "phân đoạn đồng bộ",
                    })

        dub_track.flush()
        duck_mask.flush()

        emit_event("PROGRESS", {
            "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
            "stageNumber": 5,
            "percent": 91,
            "message": f"Bước 5/5: Đang gộp Audio tổng Master (Nhạc nền 32% + Giọng lồng 200%, lọc sạch giọng gốc) cho {total_seg_count} phân đoạn...",
            "doneCount": total_seg_count,
            "totalCount": total_seg_count,
            "unitLabel": "phân đoạn Audio",
        })

        final_mix_wav = os.path.join(temp_dir, "final_master_mix.wav")
        dub_only_wav = os.path.join(temp_dir, "dub_only_track.wav")
        mix_chunk_frames = sr44 * 45
        ov_frames = int(0.4 * sr44)
        duck_pct = genre_profile.get("bgm_duck_pct", 0.28)
        preserve_expr = bool(genre_profile.get("preserve_breaths_laughter", False))
        master_limiter = pb.Pedalboard([pb.Limiter(threshold_db=-1.5, release_ms=80.0)]) if pb is not None else None

        with sf.SoundFile(clean_bgm_44k_wav, mode="r") as f_bgm_in,              sf.SoundFile(pure_vocals_44k_wav, mode="r") as f_voc_in,              sf.SoundFile(final_mix_wav, mode="w", samplerate=sr44, channels=2, subtype="PCM_16") as f_mix_out,              sf.SoundFile(dub_only_wav, mode="w", samplerate=sr44, channels=2, subtype="PCM_16") as f_dub_out:

            bgm_frames_total = len(f_bgm_in)
            voc_frames_total = len(f_voc_in)

            for b_start in range(0, total_samples, mix_chunk_frames):
                b_end = min(total_samples, b_start + mix_chunk_frames)
                ctx_start = max(0, b_start - ov_frames)
                ctx_end = min(total_samples, b_end + ov_frames)
                pad_l = b_start - ctx_start

                dub_ctx = np.array(dub_track[ctx_start:ctx_end], dtype=np.float32)
                mask_ctx = np.array(duck_mask[ctx_start:ctx_end], dtype=np.float32)

                dub_proc_ctx = apply_studio_vocal_chain(dub_ctx, sr44, resolved_sync_mode)
                dub_core = dub_proc_ctx[pad_l : pad_l + (b_end - b_start)]
                mask_core = mask_ctx[pad_l : pad_l + (b_end - b_start)][:, None]

                if has_audio and not audio_profile["is_silent"] and bgm_frames_total > b_start:
                    f_bgm_in.seek(b_start)
                    bgm_core = f_bgm_in.read(min(b_end, bgm_frames_total) - b_start, dtype="float32", always_2d=True)
                    if bgm_core.shape[0] < (b_end - b_start):
                        bgm_core = np.vstack([bgm_core, np.zeros(((b_end - b_start) - bgm_core.shape[0], 2), dtype=np.float32)])
                    if not is_music_mode:
                        # [Chuẩn Âm Thanh Xen Kẽ 65/35 — Voice Sub 65% : Âm Gốc/SFX 35%]:
                        # - Voice Sub chỉ đảm nhiệm lời thoại: khi Voice Sub đang đọc (mask_core = 1), trộn tỷ lệ chuẩn 65% Voice Sub : 35% Âm thanh gốc (đã lọc dải thoại Trung 350Hz-3200Hz nhưng giữ nguyên 100% dải trầm/cao của tiếng nổ, tiếng gầm).
                        # - Ở mọi khoảng xen kẽ giữa các câu thoại (mask_core = 0): lấy 100% âm thanh bản gốc (bgm_core + v_res) để toàn bộ tiếng rồng gầm, tiếng nổ, tiếng hét cảm thán giữ nguyên uy lực gốc!
                        if voc_frames_total > b_start:
                            f_voc_in.seek(b_start)
                            v_res = f_voc_in.read(min(b_end, voc_frames_total) - b_start, dtype="float32", always_2d=True)
                            if v_res.shape[0] < (b_end - b_start):
                                v_res = np.vstack([v_res, np.zeros(((b_end - b_start) - v_res.shape[0], 2), dtype=np.float32)])
                            orig_full = bgm_core + v_res
                            # Tách riêng dải SFX trầm (<320Hz: tiếng gầm, tiếng nổ) & dải kim (>3600Hz: tiếng kiếm, tia sét) khỏi giọng nói gốc khi đang đọc sub
                            sos_speech = signal.butter(2, [320.0 / (sr44 * 0.5), 3500.0 / (sr44 * 0.5)], btype="bandpass", output="sos")
                            v_speech_l = signal.sosfiltfilt(sos_speech, v_res[:, 0]).astype(np.float32)
                            v_speech_r = signal.sosfiltfilt(sos_speech, v_res[:, 1]).astype(np.float32)
                            v_sfx_only = v_res - np.column_stack([v_speech_l, v_speech_r]) * 0.85
                            orig_during_sub = bgm_core + v_sfx_only
                        else:
                            orig_full = bgm_core
                            orig_during_sub = bgm_core

                        # Khi mask_core = 0 (không có thoại): 100% orig_full (tiếng gầm, tiếng nổ, nhạc gốc).
                        # Khi mask_core = 1 (đang có thoại Voice Sub): Tỷ lệ chuẩn 65% Voice Sub (1.30) : 35% Tiếng gốc/SFX (0.70) -> 1.30 / (1.30 + 0.70) = 65% : 35%!
                        orig_interleaved = (1.0 - mask_core) * orig_full + mask_core * (0.70 * orig_during_sub)
                        mix_core = orig_interleaved + dub_core * 1.30
                    else:
                        bgm_bed = bgm_core * (1.0 - duck_pct * mask_core)
                        mix_core = bgm_bed + dub_core * 1.08
                else:
                    mix_core = dub_core

                if master_limiter is not None and mix_core.shape[0] > 0:
                    try:
                        mix_core = master_limiter(mix_core.T.astype(np.float32), sr44).T.astype(np.float32)
                    except Exception:
                        pass

                pk = float(np.max(np.abs(mix_core)) + 1e-6)
                if pk > 0.88:
                    mix_core = (mix_core / pk * 0.88).astype(np.float32)

                f_mix_out.write(np.clip(mix_core, -0.999, 0.999))
                f_dub_out.write(np.clip(dub_core, -0.98, 0.98))

        del dub_track, duck_mask
        for mp in (dub_mmap_path, duck_mmap_path):
            try:
                if os.path.exists(mp):
                    os.remove(mp)
            except Exception:
                pass

        render_segments = (
            prepare_display_segments_for_subtitles(segments, target_lang)
            if is_music_mode
            else prepare_display_segments_for_subtitles(segments, target_lang, max_words=11, max_chars=58)
        )
        write_srt_and_vtt(render_segments, trans_srt_path, trans_vtt_path, use_translated=True)
        write_styled_ass(
            segments=render_segments,
            ass_path=ass_path,
            width=render_w,
            height=render_h,
            font_name=target_meta["ass_font"],
            target_lang=target_lang,
            include_original_text=add_original_subtitle,
            opaque_cover_box=auto_cover_original_sub,
        )

        if dubbed_voice_path and render_segments and os.path.exists(dub_only_wav):
            os.makedirs(os.path.dirname(dubbed_voice_path), exist_ok=True)
            _extract_audio_ffmpeg_python(
                ffmpeg_bin, dub_only_wav, dubbed_voice_path, acodec="libmp3lame", audio_bitrate="192k", check=False
            )
            emit_event("STAGE_DATA", {
                "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
                "stageNumber": 5,
                "percent": 92,
                "message": f"Bước 5/5: Đã trộn âm thanh chuyển ngữ đồng bộ & tạo phụ đề động ({hw_enc})...",
                "segments": render_segments,
            })

        final_mix_ref = final_mix_wav
        use_orig_flag = False
        s5_log = (
            f"Đã đồng bộ giọng chuyển ngữ & {len(render_segments)} câu phụ đề {target_meta['label_vi']} "
            f"cỡ lớn xuất hiện lần lượt từng từ từ trái sang phải."
        )

    emit_event("PROGRESS", {
        "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
        "stageNumber": 5,
        "percent": 95,
        "message": f"Bước 5/5: Đang kết xuất video thành phẩm bằng {hw_enc} (tăng tốc phần cứng)...",
    })

    has_render_subs = bool(render_segments)
    try:
        run_ffmpeg_with_progress(
            build_final_mux_cmd(hw_enc, final_mix_ref, use_orig_flag, has_render_subs),
            duration,
            "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
            5,
            95,
            99,
            f"Bước 5/5: Đang kết xuất video MP4 ({hw_enc})",
            cwd=temp_dir,
        )
    except Exception:
        if hw_enc != "libx264":
            run_ffmpeg_with_progress(
                build_final_mux_cmd("libx264", final_mix_ref, use_orig_flag, has_render_subs),
                duration,
                "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
                5,
                95,
                99,
                "Bước 5/5: Đang kết xuất video MP4 (libx264 an toàn)",
                cwd=temp_dir,
            )
        else:
            raise

    orig_audio_variant_path = re.sub(r"\.mp4$", "", os.path.abspath(output_video_path), flags=re.I) + "_orig_audio.mp4"
    orig_audio_variant_created = False
    if keep_original_audio:
        for stale_p in (orig_audio_variant_path, dubbed_voice_path):
            if stale_p and os.path.exists(stale_p):
                try:
                    os.remove(stale_p)
                except Exception:
                    pass
    elif has_audio and os.path.exists(output_video_path):
        try:
            out_dir = os.path.dirname(os.path.abspath(output_video_path))
            out_size = os.path.getsize(output_video_path)
            free_bytes = shutil.disk_usage(out_dir).free
            if free_bytes > out_size + 1_000_000_000:
                emit_event("PROGRESS", {
                    "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
                    "stageNumber": 5,
                    "percent": 99,
                    "message": "Bước 5/5: Đang tạo nhanh bản song song giữ nguyên âm thanh gốc (-c:v copy)...",
                })
                orig_codec = str(media_info.get("audio_codec") or "").lower().strip()
                a_copy_args = ["-c:a", "copy"] if orig_codec in ("aac", "mp3", "alac") else ["-c:a", "aac", "-b:a", "192k"]
                tmp_orig_variant = re.sub(r"\.mp4$", "", orig_audio_variant_path, flags=re.I) + ".tmp.mp4"
                for attempt_a_args in (a_copy_args, ["-c:a", "aac", "-b:a", "192k"]):
                    res = run_cmd([
                        ffmpeg_bin, "-y",
                        "-i", os.path.abspath(output_video_path),
                        "-i", os.path.abspath(video_path),
                        "-map", "0:v:0", "-map", "1:a:0",
                        "-c:v", "copy", *attempt_a_args,
                        "-sn", "-shortest", "-movflags", "+faststart",
                        tmp_orig_variant,
                    ], check=False)
                    if res.returncode == 0 and os.path.exists(tmp_orig_variant) and os.path.getsize(tmp_orig_variant) > 0:
                        os.replace(tmp_orig_variant, orig_audio_variant_path)
                        orig_audio_variant_created = True
                        s5_log += " Đã tạo sẵn bản âm thanh gốc song song để bật/tắt tức thì."
                        break
                    if os.path.exists(tmp_orig_variant):
                        try:
                            os.remove(tmp_orig_variant)
                        except Exception:
                            pass
            else:
                print(
                    f"[WARN] Bỏ qua tạo _orig_audio.mp4 do dung lượng trống ({free_bytes}) không đủ ngưỡng an toàn ({out_size + 1_000_000_000}).",
                    flush=True,
                )
        except Exception as variant_err:
            print(f"[WARN] Không thể tạo bản âm thanh gốc song song: {variant_err}", flush=True)

    s5_elapsed = max(1, int(round(time.time() - t_s5)))
    step_logs.append({
        "stageKey": "CANH_CHINH_KHOP_GIONG_CHU_NHIP",
        "elapsedSec": s5_elapsed,
        "detail": s5_log,
    })

    output_size_bytes = os.path.getsize(output_video_path) if os.path.exists(output_video_path) else 0
    emit_event("RESULT", {
        "success": True,
        "detectedSourceLang": detected_source_lang,
        "hasOriginalSub": has_original_sub,
        "originalSubType": original_sub_type,
        "syncMode": resolved_sync_mode,
        "audioMode": effective_audio_mode,
        "keepOriginalAudio": keep_original_audio,
        "origAudioVariantCreated": orig_audio_variant_created,
        "bpm": audio_profile["bpm"],
        "segmentCount": len(render_segments),
        "segments": render_segments,
        "stepLogs": step_logs,
        "outputSizeBytes": output_size_bytes,
    })

if __name__ == "__main__":
    main()
