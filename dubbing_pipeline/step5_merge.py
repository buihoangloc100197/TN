"""Step 5: Place aligned dubbing clips at exact timestamps, duck BGM 30%, write sub_vi.srt & final_dubbed.mp4."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

from common import (
    DEFAULT_INPUT_VIDEO,
    DEFAULT_OUTPUT_DIR,
    DEFAULT_WORK_DIR,
    configure_runtime_env,
    ensure_pipeline_dirs,
    find_ffmpeg_binaries,
    format_srt_timestamp,
    load_segments,
    probe_video_ffprobe,
    run_subprocess,
)


def write_srt_subtitles(segments: list[dict[str, Any]], srt_path: Path) -> Path:
    """Export UTF-8 SubRip (.srt) subtitles from Vietnamese translated dialogue."""
    srt_path.parent.mkdir(parents=True, exist_ok=True)
    blocks: list[str] = []
    idx = 1
    for seg in segments:
        txt = str(seg.get("text_vi") or seg.get("text") or "").strip()
        if not txt:
            continue
        st = format_srt_timestamp(float(seg["start"]))
        ed = format_srt_timestamp(max(float(seg["start"]) + 0.15, float(seg["end"])))
        blocks.append(f"{idx}\n{st} --> {ed}\n{txt}\n")
        idx += 1

    srt_path.write_text("\n".join(blocks), encoding="utf-8")
    return srt_path


def _ensure_stereo(pcm: np.ndarray) -> np.ndarray:
    if pcm.ndim == 1:
        return np.column_stack([pcm, pcm]).astype(np.float32)
    if pcm.shape[1] == 1:
        return np.column_stack([pcm[:, 0], pcm[:, 0]]).astype(np.float32)
    return pcm[:, :2].astype(np.float32)


def mix_dub_and_bgm(
    no_vocals_wav: Path,
    segments: list[dict[str, Any]],
    mixed_wav_out: Path,
    total_duration_hint: float,
    bgm_duck_gain: float = 0.70,
    sr: int = 44100,
) -> Path:
    """
    Assemble timeline dub track and mix cleanly with no_vocals.wav.
    BGM is smoothly attenuated by 30% (gain=0.70) wherever dubbed speech is present.
    Uses disk-backed memmaps so multi-hour films use minimal RAM.
    """
    work_dir = mixed_wav_out.parent
    work_dir.mkdir(parents=True, exist_ok=True)

    if no_vocals_wav.is_file():
        bgm_info = sf.info(str(no_vocals_wav))
        sr = int(bgm_info.samplerate)
        total_samples = max(int(bgm_info.frames), int(round(total_duration_hint * sr)))
    else:
        total_samples = max(sr, int(round(max(1.0, total_duration_hint) * sr)))

    for seg in segments:
        total_samples = max(total_samples, int(round(float(seg["end"]) * sr)) + sr)

    dub_mmap_path = work_dir / "_tmp_dub.f32"
    duck_mmap_path = work_dir / "_tmp_duck.f32"
    dub_buf = np.memmap(dub_mmap_path, dtype=np.float32, mode="w+", shape=(total_samples, 2))
    duck_mask = np.memmap(duck_mmap_path, dtype=np.float32, mode="w+", shape=(total_samples,))
    duck_mask[:] = 1.0

    ramp_samples = int(0.14 * sr)  # Smooth 140ms fade-down & release avoids abrupt volume jumps
    duck_val = max(0.10, min(1.0, float(bgm_duck_gain)))

    for seg in segments:
        tts_path_raw = seg.get("tts_wav")
        if not tts_path_raw:
            continue
        tts_path = Path(tts_path_raw)
        if not tts_path.is_file():
            continue

        clip, clip_sr = sf.read(str(tts_path), dtype="float32", always_2d=True)
        clip = _ensure_stereo(clip)
        if clip_sr != sr and clip.shape[0] > 0:
            from scipy import signal

            clip = signal.resample_poly(clip, sr, clip_sr, axis=0).astype(np.float32)

        n_clip = clip.shape[0]
        if n_clip <= 0:
            continue

        st_idx = max(0, min(total_samples - 1, int(round(float(seg["start"]) * sr))))
        ed_idx = min(total_samples, st_idx + n_clip)
        use_len = ed_idx - st_idx
        if use_len <= 0:
            continue

        # Mild per-clip edge de-click
        fade_len = min(int(0.008 * sr), use_len // 4)
        clip_seg = clip[:use_len].copy()
        if fade_len > 1:
            ramp_in = np.linspace(0.0, 1.0, fade_len, dtype=np.float32)[:, None]
            ramp_out = np.linspace(1.0, 0.0, fade_len, dtype=np.float32)[:, None]
            clip_seg[:fade_len] *= ramp_in
            clip_seg[-fade_len:] *= ramp_out

        # Prevent clipping if slight speech overlap occurs
        overlap_peak = float(np.max(np.abs(dub_buf[st_idx:ed_idx])))
        if overlap_peak > 0.08:
            dub_buf[st_idx:ed_idx] *= 0.65
        dub_buf[st_idx:ed_idx] += clip_seg

        # Build smooth 30% BGM ducking envelope around dialogue span
        d_start = max(0, st_idx - ramp_samples)
        d_end = min(total_samples, ed_idx + ramp_samples)
        env = np.full(d_end - d_start, duck_val, dtype=np.float32)
        in_len = st_idx - d_start
        out_len = d_end - ed_idx
        if in_len > 1:
            env[:in_len] = np.linspace(1.0, duck_val, in_len, dtype=np.float32)
        if out_len > 1:
            env[-out_len:] = np.linspace(duck_val, 1.0, out_len, dtype=np.float32)
        duck_mask[d_start:d_end] = np.minimum(duck_mask[d_start:d_end], env)

    dub_buf.flush()
    duck_mask.flush()

    chunk_frames = sr * 15
    with sf.SoundFile(str(mixed_wav_out), mode="w", samplerate=sr, channels=2, subtype="PCM_16") as f_out:
        if no_vocals_wav.is_file():
            f_bgm = sf.SoundFile(str(no_vocals_wav), mode="r")
        else:
            f_bgm = None

        try:
            pos = 0
            while pos < total_samples:
                take = min(chunk_frames, total_samples - pos)
                if f_bgm is not None:
                    bgm_blk = _ensure_stereo(f_bgm.read(take, dtype="float32", always_2d=True))
                    if bgm_blk.shape[0] < take:
                        bgm_blk = np.pad(bgm_blk, ((0, take - bgm_blk.shape[0]), (0, 0)), mode="constant")
                else:
                    bgm_blk = np.zeros((take, 2), dtype=np.float32)

                duck_blk = duck_mask[pos : pos + take][:, None]
                dub_blk = dub_buf[pos : pos + take]
                mixed_blk = bgm_blk * duck_blk + dub_blk

                # Soft limiter preserves clean dynamics without harsh digital clipping
                peak = float(np.max(np.abs(mixed_blk)))
                if peak > 0.96:
                    mixed_blk = np.tanh(mixed_blk / 0.96) * 0.96

                f_out.write(np.clip(mixed_blk, -0.995, 0.995))
                pos += take
        finally:
            if f_bgm is not None:
                f_bgm.close()

    del dub_buf, duck_mask
    for tmp_f in (dub_mmap_path, duck_mmap_path):
        try:
            tmp_f.unlink(missing_ok=True)
        except Exception:
            pass
    return mixed_wav_out


def mux_final_video(
    input_video: Path,
    mixed_audio_wav: Path,
    srt_path: Path,
    output_mp4: Path,
    burn_sub: bool = False,
) -> Path:
    """Mux original video stream with mixed Vietnamese audio (and soft/hard subtitles)."""
    ffmpeg_bin, _ = find_ffmpeg_binaries()
    output_mp4.parent.mkdir(parents=True, exist_ok=True)

    if burn_sub and srt_path.is_file() and srt_path.stat().st_size > 0:
        escaped_srt = str(srt_path.resolve()).replace("\\", "/").replace(":", "\\:")
        cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(input_video),
            "-i",
            str(mixed_audio_wav),
            "-vf",
            f"subtitles='{escaped_srt}':force_style='FontSize=20,PrimaryColour=&H00FFFFFF,Outline=2'",
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-shortest",
            str(output_mp4),
        ]
        run_subprocess(cmd, check=True)
        return output_mp4

    # Fast lossless video copy + mixed Vietnamese AAC + soft-sub mov_text track (fallback without mov_text if needed)
    if srt_path.is_file() and srt_path.stat().st_size > 0:
        cmd_soft = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(input_video),
            "-i",
            str(mixed_audio_wav),
            "-i",
            str(srt_path),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-map",
            "2:s:0",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-c:s",
            "mov_text",
            "-metadata:s:a:0",
            "language=vie",
            "-metadata:s:s:0",
            "language=vie",
            "-movflags",
            "+faststart",
            str(output_mp4),
        ]
        proc = run_subprocess(cmd_soft, check=False)
        if proc.returncode == 0 and output_mp4.is_file() and output_mp4.stat().st_size > 1000:
            return output_mp4

    cmd_plain = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(input_video),
        "-i",
        str(mixed_audio_wav),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-metadata:s:a:0",
        "language=vie",
        "-movflags",
        "+faststart",
        str(output_mp4),
    ]
    run_subprocess(cmd_plain, check=True)
    return output_mp4


def run_step5(
    input_video: Path = DEFAULT_INPUT_VIDEO,
    no_vocals_wav: Path = DEFAULT_WORK_DIR / "no_vocals.wav",
    segments_json: Path = DEFAULT_WORK_DIR / "segments.json",
    sub_out: Path = DEFAULT_OUTPUT_DIR / "sub_vi.srt",
    video_out: Path = DEFAULT_OUTPUT_DIR / "final_dubbed.mp4",
    bgm_duck_gain: float = 0.70,
    burn_sub: bool = False,
) -> dict[str, Path]:
    """Assemble dubbed timeline, duck BGM by 30%, write output/sub_vi.srt & output/final_dubbed.mp4."""
    configure_runtime_env()
    _, work_p, out_p = ensure_pipeline_dirs(work_dir=Path(no_vocals_wav).parent, output_dir=Path(video_out).parent)
    _, ffprobe_bin = find_ffmpeg_binaries()

    video_p = Path(input_video)
    if not video_p.is_file():
        raise FileNotFoundError(f"Input video not found: {video_p}")

    media_info = probe_video_ffprobe(video_p, ffprobe_bin=ffprobe_bin)
    segments = load_segments(segments_json)

    print(f"[Step 5] Generating subtitles -> {sub_out}", flush=True)
    write_srt_subtitles(segments, Path(sub_out))

    mixed_wav = work_p / "mixed_audio.wav"
    print(f"[Step 5] Mixing dubbed clips + no_vocals (BGM duck={int((1.0 - bgm_duck_gain) * 100)}%)...", flush=True)
    mix_dub_and_bgm(
        Path(no_vocals_wav),
        segments,
        mixed_wav,
        total_duration_hint=float(media_info["duration"]),
        bgm_duck_gain=bgm_duck_gain,
    )

    print(f"[Step 5] Muxing final video -> {video_out}", flush=True)
    mux_final_video(video_p, mixed_wav, Path(sub_out), Path(video_out), burn_sub=burn_sub)
    print(f"[Step 5] Done! Outputs: {video_out} & {sub_out}", flush=True)
    return {"srt": Path(sub_out), "video": Path(video_out), "mixed_wav": mixed_wav}


def main() -> None:
    parser = argparse.ArgumentParser(description="Step 5: Merge dubbed clips, duck BGM 30%, output SRT & final_dubbed.mp4.")
    parser.add_argument("--video", type=Path, default=DEFAULT_INPUT_VIDEO, help="Original input video path")
    parser.add_argument("--no-vocals", type=Path, default=DEFAULT_WORK_DIR / "no_vocals.wav", help="BGM stem no_vocals.wav")
    parser.add_argument("--segments", type=Path, default=DEFAULT_WORK_DIR / "segments.json", help="Translated & TTS segments.json")
    parser.add_argument("--sub-out", type=Path, default=DEFAULT_OUTPUT_DIR / "sub_vi.srt", help="Output SRT file path")
    parser.add_argument("--video-out", type=Path, default=DEFAULT_OUTPUT_DIR / "final_dubbed.mp4", help="Final MP4 path")
    parser.add_argument("--bgm-duck", type=float, default=0.70, help="BGM multiplier during dialogue (0.70 = 30%% reduction)")
    parser.add_argument("--burn-sub", action="store_true", help="Hard-burn SRT subtitles into video pixels (re-encodes video)")
    args = parser.parse_args()
    run_step5(
        input_video=args.video,
        no_vocals_wav=args.no_vocals,
        segments_json=args.segments,
        sub_out=args.sub_out,
        video_out=args.video_out,
        bgm_duck_gain=args.bgm_duck,
        burn_sub=args.burn_sub,
    )


if __name__ == "__main__":
    main()
