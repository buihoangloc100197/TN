"""Step 1: Extract audio from input/video.mp4 via FFmpeg and separate vocals/no_vocals via Demucs."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import soundfile as sf

from common import (
    DEFAULT_INPUT_VIDEO,
    DEFAULT_WORK_DIR,
    configure_runtime_env,
    ensure_pipeline_dirs,
    extract_audio_wav,
    find_ffmpeg_binaries,
    probe_video_ffprobe,
)


def separate_with_demucs(
    audio_wav: Path,
    vocals_wav: Path,
    no_vocals_wav: Path,
    model_name: str = "htdemucs",
    device: str = "auto",
) -> tuple[Path, Path]:
    """Separate audio_raw.wav into vocals.wav and no_vocals.wav using Meta Demucs v4."""
    import torch
    from demucs.api import Separator

    if device == "auto":
        run_device = "cuda" if torch.cuda.is_available() else "cpu"
    else:
        run_device = device

    if run_device == "cpu":
        import os

        cpu_threads = max(1, min(6, (os.cpu_count() or 4)))
        torch.set_num_threads(cpu_threads)

    print(f"[Step 1] Loading Demucs model '{model_name}' on {run_device}...", flush=True)
    separator = Separator(
        model=model_name,
        device=run_device,
        shifts=1 if run_device == "cuda" else 0,
        overlap=0.25,
        split=True,
        jobs=0,
        progress=True,
    )

    pcm, sr = sf.read(str(audio_wav), dtype="float32", always_2d=True)
    if pcm.shape[1] == 1:
        pcm = np.column_stack([pcm[:, 0], pcm[:, 0]])
    elif pcm.shape[1] > 2:
        pcm = pcm[:, :2]

    if float(np.max(np.abs(pcm))) < 1e-6:
        sf.write(str(vocals_wav), np.zeros_like(pcm), sr, subtype="PCM_16")
        sf.write(str(no_vocals_wav), np.zeros_like(pcm), sr, subtype="PCM_16")
        return vocals_wav, no_vocals_wav

    print(f"[Step 1] Separating stems ({pcm.shape[0] / sr:.2f}s @ {sr}Hz)...", flush=True)
    wav_tensor = torch.from_numpy(pcm.T.copy()).float()
    with torch.no_grad():
        _, stems = separator.separate_tensor(wav_tensor, sr=sr)

    vocals = stems["vocals"].cpu().numpy().T.astype(np.float32)
    no_vocals_acc = None
    for stem_key, stem_tensor in stems.items():
        if stem_key != "vocals":
            no_vocals_acc = stem_tensor if no_vocals_acc is None else (no_vocals_acc + stem_tensor)
    no_vocals = (
        no_vocals_acc.cpu().numpy().T.astype(np.float32)
        if no_vocals_acc is not None
        else (pcm - vocals).astype(np.float32)
    )

    # Align exact frame length back to source WAV
    n_orig = pcm.shape[0]
    if vocals.shape[0] != n_orig:
        from scipy import signal

        vocals = signal.resample_poly(vocals, sr, separator.samplerate, axis=0)[:n_orig].astype(np.float32)
        no_vocals = signal.resample_poly(no_vocals, sr, separator.samplerate, axis=0)[:n_orig].astype(np.float32)

    sf.write(str(vocals_wav), np.clip(vocals, -0.999, 0.999), sr, subtype="PCM_16")
    sf.write(str(no_vocals_wav), np.clip(no_vocals, -0.999, 0.999), sr, subtype="PCM_16")
    print(f"[Step 1] Saved: {vocals_wav} and {no_vocals_wav}", flush=True)
    return vocals_wav, no_vocals_wav


def run_step1(
    input_video: Path = DEFAULT_INPUT_VIDEO,
    work_dir: Path = DEFAULT_WORK_DIR,
    demucs_model: str = "htdemucs",
    device: str = "auto",
) -> dict:
    """Execute full Step 1 audio extraction + Demucs separation."""
    configure_runtime_env()
    _, work_p, _ = ensure_pipeline_dirs(work_dir=work_dir)
    ffmpeg_bin, ffprobe_bin = find_ffmpeg_binaries()

    video_p = Path(input_video)
    if not video_p.is_file():
        raise FileNotFoundError(f"Input video not found: {video_p}")

    media_info = probe_video_ffprobe(video_p, ffprobe_bin=ffprobe_bin)
    (work_p / "media_info.json").write_text(json.dumps(media_info, ensure_ascii=False, indent=2), encoding="utf-8")

    audio_raw = work_p / "audio_raw.wav"
    vocals_wav = work_p / "vocals.wav"
    no_vocals_wav = work_p / "no_vocals.wav"

    if not media_info["has_audio"]:
        sr = 44100
        samples = max(sr, int(round(max(1.0, media_info["duration"]) * sr)))
        silence = np.zeros((samples, 2), dtype=np.float32)
        sf.write(str(audio_raw), silence, sr, subtype="PCM_16")
        sf.write(str(vocals_wav), silence, sr, subtype="PCM_16")
        sf.write(str(no_vocals_wav), silence, sr, subtype="PCM_16")
        return {"vocals": vocals_wav, "no_vocals": no_vocals_wav, "media_info": media_info}

    print(f"[Step 1] Extracting audio from {video_p.name} via FFmpeg...", flush=True)
    extract_audio_wav(video_p, audio_raw, ar=44100, ac=2, ffmpeg_bin=ffmpeg_bin)
    separate_with_demucs(audio_raw, vocals_wav, no_vocals_wav, model_name=demucs_model, device=device)

    return {"audio_raw": audio_raw, "vocals": vocals_wav, "no_vocals": no_vocals_wav, "media_info": media_info}


def main() -> None:
    parser = argparse.ArgumentParser(description="Step 1: Extract audio with FFmpeg and separate stems with Demucs.")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT_VIDEO, help="Path to input video (default: input/video.mp4)")
    parser.add_argument("--work-dir", type=Path, default=DEFAULT_WORK_DIR, help="Working directory (default: work/)")
    parser.add_argument("--demucs-model", type=str, default="htdemucs", help="Demucs model name (default: htdemucs)")
    parser.add_argument("--device", type=str, default="auto", choices=["auto", "cpu", "cuda"], help="Compute device")
    args = parser.parse_args()
    run_step1(input_video=args.input, work_dir=args.work_dir, demucs_model=args.demucs_model, device=args.device)


if __name__ == "__main__":
    main()
