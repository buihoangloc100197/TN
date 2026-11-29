"""Step 2: Transcribe dialogue from vocals.wav via Faster-Whisper into work/segments.json."""

from __future__ import annotations

import argparse
import os
from math import gcd
from pathlib import Path

import numpy as np
import soundfile as sf

from common import (
    DEFAULT_WORK_DIR,
    configure_runtime_env,
    ensure_pipeline_dirs,
    get_models_cache_root,
    save_segments,
)


def _resolve_whisper_model_ref(requested_model: str) -> str:
    """Prefer pre-cached Faster-Whisper folder on D:\\ZOREN_AI_MODELS if matching requested size."""
    if Path(requested_model).exists():
        return requested_model
    models_root = get_models_cache_root()
    candidates = {
        "small": [models_root / "pho-whisper-small-ct2"],
        "medium": [models_root / "pho-whisper-medium-ct2"],
        "large-v3-turbo": [models_root / "faster-whisper-large-v3-turbo-ct2"],
    }
    for local_dir in candidates.get(requested_model, []):
        if (local_dir / "model.bin").is_file() and requested_model.startswith("pho"):
            return str(local_dir)
    return requested_model


def _load_vocals_mono_16k(vocals_wav: Path) -> np.ndarray:
    """Decode vocals.wav via soundfile + resample_poly to 16kHz mono float32 (bypasses PyAV metadata_errors mismatch)."""
    pcm, sr = sf.read(str(vocals_wav), dtype="float32", always_2d=True)
    mono = np.mean(pcm, axis=1).astype(np.float32) if pcm.shape[1] > 1 else pcm[:, 0].astype(np.float32)
    if int(sr) != 16000 and mono.size > 0:
        from scipy import signal

        g = gcd(int(sr), 16000)
        mono = signal.resample_poly(mono, 16000 // g, int(sr) // g).astype(np.float32)
    return mono


def run_step2(
    vocals_wav: Path = DEFAULT_WORK_DIR / "vocals.wav",
    output_json: Path = DEFAULT_WORK_DIR / "segments.json",
    model_name: str = "small",
    language: str | None = None,
    device: str = "auto",
    compute_type: str = "auto",
) -> list[dict]:
    """Run Faster-Whisper with Silero VAD on vocals.wav and export work/segments.json."""
    configure_runtime_env()
    ensure_pipeline_dirs(work_dir=Path(vocals_wav).parent)

    vocals_p = Path(vocals_wav)
    if not vocals_p.is_file():
        raise FileNotFoundError(f"Vocals WAV not found: {vocals_p}")

    import ctranslate2
    from faster_whisper import WhisperModel

    if device == "auto":
        try:
            use_cuda = ctranslate2.get_cuda_device_count() > 0
        except Exception:
            use_cuda = False
        run_device = "cuda" if use_cuda else "cpu"
    else:
        run_device = device

    if compute_type == "auto":
        run_ctype = "float16" if run_device == "cuda" else "int8"
    else:
        run_ctype = compute_type

    cpu_threads = max(1, min(6, (os.cpu_count() or 4))) if run_device == "cpu" else 0
    model_ref = _resolve_whisper_model_ref(model_name)
    dl_root = str(get_models_cache_root() / "hf_cache")

    print(f"[Step 2] Loading Faster-Whisper '{model_ref}' ({run_device}/{run_ctype})...", flush=True)
    model = WhisperModel(
        model_ref,
        device=run_device,
        compute_type=run_ctype,
        cpu_threads=cpu_threads,
        download_root=dl_root,
    )

    transcribe_kw = {
        "beam_size": 5,
        "best_of": 5,
        "vad_filter": True,
        "vad_parameters": {
            "min_silence_duration_ms": 350,
            "speech_pad_ms": 180,
        },
        "condition_on_previous_text": True,
    }
    if language and language.lower() != "auto":
        transcribe_kw["language"] = language

    print(f"[Step 2] Transcribing {vocals_p.name}...", flush=True)
    audio_16k = _load_vocals_mono_16k(vocals_p)
    raw_segments, info = model.transcribe(audio_16k, **transcribe_kw)
    detected_lang = getattr(info, "language", None) or (language or "en")

    segments: list[dict] = []
    idx = 1
    for seg in raw_segments:
        txt = (seg.text or "").strip()
        start_t = round(max(0.0, float(seg.start)), 3)
        end_t = round(max(start_t + 0.25, float(seg.end)), 3)
        if not txt:
            continue
        # Skip low-confidence hallucinated non-speech bursts when no_speech_prob is high
        no_speech = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
        avg_lp = float(getattr(seg, "avg_logprob", -0.5) or -0.5)
        if no_speech > 0.85 and avg_lp < -1.1:
            continue
        segments.append(
            {
                "id": idx,
                "start": start_t,
                "end": end_t,
                "text": txt,
                "language": detected_lang,
            }
        )
        idx += 1

    save_segments(output_json, segments)
    print(f"[Step 2] Exported {len(segments)} dialogue segments (lang={detected_lang}) -> {output_json}", flush=True)
    return segments


def main() -> None:
    parser = argparse.ArgumentParser(description="Step 2: Transcribe vocals.wav into work/segments.json using faster-whisper.")
    parser.add_argument("--vocals", type=Path, default=DEFAULT_WORK_DIR / "vocals.wav", help="Path to separated vocals.wav")
    parser.add_argument("--output", type=Path, default=DEFAULT_WORK_DIR / "segments.json", help="Output segments JSON path")
    parser.add_argument("--model", type=str, default="small", help="Whisper model size or local path (default: small)")
    parser.add_argument("--language", type=str, default="auto", help="Source language code or 'auto'")
    parser.add_argument("--device", type=str, default="auto", choices=["auto", "cpu", "cuda"], help="Inference device")
    parser.add_argument("--compute-type", type=str, default="auto", help="CTranslate2 compute type (auto/int8/float16)")
    args = parser.parse_args()
    run_step2(
        vocals_wav=args.vocals,
        output_json=args.output,
        model_name=args.model,
        language=None if args.language == "auto" else args.language,
        device=args.device,
        compute_type=args.compute_type,
    )


if __name__ == "__main__":
    main()
