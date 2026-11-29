"""Shared configuration, cache routing, FFmpeg helpers, and JSON utilities for dubbing_pipeline."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

PIPELINE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = PIPELINE_DIR.parent
DEFAULT_INPUT_DIR = PIPELINE_DIR / "input"
DEFAULT_WORK_DIR = PIPELINE_DIR / "work"
DEFAULT_OUTPUT_DIR = PIPELINE_DIR / "output"
DEFAULT_INPUT_VIDEO = DEFAULT_INPUT_DIR / "video.mp4"


def setup_utf8_console() -> None:
    """Force UTF-8 stdout/stderr on Windows terminals to prevent cp1252 encode errors."""
    for stream_name in ("stdout", "stderr"):
        stream = getattr(sys, stream_name, None)
        if stream is not None and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def load_dotenv_defaults() -> None:
    """Load non-empty env vars from dubbing_pipeline/.env or backend/.env without overriding OS env."""
    for env_path in (PIPELINE_DIR / ".env", PROJECT_ROOT / "backend" / ".env", PROJECT_ROOT / ".env"):
        if not env_path.is_file():
            continue
        try:
            for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                key = key.strip()
                val = val.strip().strip('"').strip("'")
                if key and val and key not in os.environ:
                    os.environ[key] = val
        except Exception:
            pass


def get_models_cache_root() -> Path:
    """Keep heavy HuggingFace & Torch weights on D:\\ZOREN_AI_MODELS when available to protect C:."""
    env_dir = (os.getenv("ZOREN_AI_MODELS_DIR") or "").strip()
    if env_dir:
        root = Path(env_dir)
    elif sys.platform == "win32" and Path("D:\\").exists():
        try:
            if shutil.disk_usage("D:\\").free >= 3_000_000_000:
                root = Path(r"D:\ZOREN_AI_MODELS")
            else:
                root = PIPELINE_DIR / ".cache"
        except Exception:
            root = PIPELINE_DIR / ".cache"
    else:
        root = PIPELINE_DIR / ".cache"

    (root / "hf_cache").mkdir(parents=True, exist_ok=True)
    (root / "torch_cache").mkdir(parents=True, exist_ok=True)
    return root


def configure_runtime_env() -> Path:
    """Initialize UTF-8, env vars, and D: cache paths before importing torch/transformers/demucs."""
    setup_utf8_console()
    load_dotenv_defaults()
    root = get_models_cache_root()
    os.environ.setdefault("HF_HOME", str(root / "hf_cache"))
    os.environ.setdefault("TORCH_HOME", str(root / "torch_cache"))
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    return root


def ensure_pipeline_dirs(
    input_dir: Path | str = DEFAULT_INPUT_DIR,
    work_dir: Path | str = DEFAULT_WORK_DIR,
    output_dir: Path | str = DEFAULT_OUTPUT_DIR,
) -> tuple[Path, Path, Path]:
    """Create input/, work/, and output/ directories cleanly."""
    inp = Path(input_dir)
    wrk = Path(work_dir)
    out = Path(output_dir)
    for d in (inp, wrk, out):
        d.mkdir(parents=True, exist_ok=True)
    return inp, wrk, out


def find_ffmpeg_binaries() -> tuple[str, str]:
    """Locate ffmpeg & ffprobe from env, PATH, or repo backend/node_modules static binaries."""
    ffmpeg_bin = (
        (os.getenv("FFMPEG_PATH") or "").strip()
        or shutil.which("ffmpeg")
        or str(PROJECT_ROOT / "backend" / "node_modules" / "ffmpeg-static" / "ffmpeg.exe")
    )
    ffprobe_bin = (
        (os.getenv("FFPROBE_PATH") or "").strip()
        or shutil.which("ffprobe")
        or str(PROJECT_ROOT / "backend" / "node_modules" / "ffprobe-static" / "bin" / "win32" / "x64" / "ffprobe.exe")
    )

    if not Path(ffmpeg_bin).exists() and shutil.which(ffmpeg_bin) is None:
        raise FileNotFoundError(f"FFmpeg binary not found: {ffmpeg_bin}")
    if not Path(ffprobe_bin).exists() and shutil.which(ffprobe_bin) is None:
        raise FileNotFoundError(f"FFprobe binary not found: {ffprobe_bin}")

    # Expose binary directory to PATH so pydub/demucs subprocess calls work on Windows
    extra_dirs = {str(Path(ffmpeg_bin).resolve().parent), str(Path(ffprobe_bin).resolve().parent)}
    cur_path = os.environ.get("PATH", "")
    for d in extra_dirs:
        if d and d not in cur_path:
            cur_path = d + os.pathsep + cur_path
    os.environ["PATH"] = cur_path
    return ffmpeg_bin, ffprobe_bin


def patch_pydub_ffmpeg(ffmpeg_bin: str, ffprobe_bin: str) -> None:
    """Point pydub cleanly to resolved ffmpeg/ffprobe binaries (used internally by F5-TTS)."""
    try:
        from pydub import AudioSegment

        AudioSegment.converter = ffmpeg_bin
        AudioSegment.ffmpeg = ffmpeg_bin
        AudioSegment.ffprobe = ffprobe_bin
    except Exception:
        pass


def run_subprocess(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess:
    """Run subprocess safely without stdout encoding failures on Windows."""
    proc = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if check and proc.returncode != 0:
        raise RuntimeError(f"Command failed ({proc.returncode}): {' '.join(cmd[:6])}\n{proc.stderr[-600:]}")
    return proc


def probe_video_ffprobe(video_path: str | Path, ffprobe_bin: str | None = None) -> dict[str, Any]:
    """Probe duration, resolution, fps, and audio availability using ffmpeg-python."""
    if ffprobe_bin is None:
        _, ffprobe_bin = find_ffmpeg_binaries()

    try:
        import ffmpeg as ffmpeg_py

        info = ffmpeg_py.probe(str(video_path), cmd=ffprobe_bin)
    except Exception:
        proc = run_subprocess(
            [ffprobe_bin, "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(video_path)]
        )
        info = json.loads(proc.stdout or "{}")

    streams = info.get("streams", [])
    fmt = info.get("format", {})
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    duration = float(fmt.get("duration") or (v_stream or {}).get("duration") or 0.0)
    fps_raw = (v_stream or {}).get("avg_frame_rate") or "30/1"
    fps = 30.0
    if "/" in fps_raw:
        num, den = fps_raw.split("/", 1)
        if float(den or 0) > 0:
            fps = float(num) / float(den)

    return {
        "duration": max(0.0, duration),
        "width": int((v_stream or {}).get("width") or 1280),
        "height": int((v_stream or {}).get("height") or 720),
        "fps": round(fps, 3),
        "has_audio": a_stream is not None,
        "sample_rate": int((a_stream or {}).get("sample_rate") or 44100),
    }


def extract_audio_wav(
    input_path: str | Path,
    output_wav: str | Path,
    ar: int = 44100,
    ac: int = 2,
    ss: float | None = None,
    t: float | None = None,
    ffmpeg_bin: str | None = None,
) -> Path:
    """Extract PCM 16-bit WAV from media using ffmpeg-python (fallback to subprocess)."""
    if ffmpeg_bin is None:
        ffmpeg_bin, _ = find_ffmpeg_binaries()

    out_p = Path(output_wav)
    out_p.parent.mkdir(parents=True, exist_ok=True)

    try:
        import ffmpeg as ffmpeg_py

        in_kw: dict[str, Any] = {}
        if ss is not None and ss > 0:
            in_kw["ss"] = f"{float(ss):.3f}"
        if t is not None and t > 0:
            in_kw["t"] = f"{float(t):.3f}"

        (
            ffmpeg_py.input(str(input_path), **in_kw)
            .output(str(out_p), vn=None, ac=int(ac), ar=int(ar), acodec="pcm_s16le")
            .overwrite_output()
            .run(cmd=ffmpeg_bin, quiet=True)
        )
        return out_p
    except Exception:
        cmd = [ffmpeg_bin, "-y"]
        if ss is not None and ss > 0:
            cmd.extend(["-ss", f"{float(ss):.3f}"])
        if t is not None and t > 0:
            cmd.extend(["-t", f"{float(t):.3f}"])
        cmd.extend(["-i", str(input_path), "-vn", "-ac", str(int(ac)), "-ar", str(int(ar)), "-acodec", "pcm_s16le", str(out_p)])
        run_subprocess(cmd, check=True)
        return out_p


def build_atempo_chain(speed_ratio: float) -> list[str]:
    """Break arbitrary speed factor into valid chained FFmpeg atempo filters in [0.5, 2.0]."""
    ratio = max(0.25, min(4.0, float(speed_ratio)))
    filters: list[str] = []
    while ratio > 2.0:
        filters.append("atempo=2.0")
        ratio /= 2.0
    while ratio < 0.5:
        filters.append("atempo=0.5")
        ratio /= 0.5
    if abs(ratio - 1.0) > 0.008:
        filters.append(f"atempo={ratio:.5f}")
    return filters


def adjust_wav_speed_to_duration(
    src_wav: str | Path,
    dst_wav: str | Path,
    target_duration: float,
    ar: int = 44100,
    ac: int = 2,
    ffmpeg_bin: str | None = None,
) -> float:
    """Time-stretch/compress src_wav via FFmpeg atempo so final duration matches target_duration."""
    import soundfile as sf

    if ffmpeg_bin is None:
        ffmpeg_bin, _ = find_ffmpeg_binaries()

    src_p = Path(src_wav)
    dst_p = Path(dst_wav)
    dst_p.parent.mkdir(parents=True, exist_ok=True)
    target_dur = max(0.15, float(target_duration))

    info = sf.info(str(src_p))
    src_dur = max(0.05, float(info.duration))
    ratio = src_dur / target_dur

    filter_parts = build_atempo_chain(ratio)
    # Trim ultra-quiet tail if stretched slightly long, or pad cleanly to exact target_dur
    fade_start = max(0.0, target_dur - 0.015)
    filter_parts.append(f"apad=whole_dur={target_dur:.4f}")
    filter_parts.append(f"atrim=0:{target_dur:.4f}")
    filter_parts.append("afade=t=in:st=0:d=0.008")
    filter_parts.append(f"afade=t=out:st={fade_start:.4f}:d=0.015")
    af_expr = ",".join(filter_parts)

    run_subprocess(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            str(src_p),
            "-af",
            af_expr,
            "-ar",
            str(int(ar)),
            "-ac",
            str(int(ac)),
            "-acodec",
            "pcm_s16le",
            str(dst_p),
        ],
        check=True,
    )
    out_info = sf.info(str(dst_p))
    return float(out_info.duration)


def load_segments(json_path: str | Path) -> list[dict[str, Any]]:
    """Read segments.json whether stored as a JSON list or {'segments': [...]} object."""
    raw = json.loads(Path(json_path).read_text(encoding="utf-8"))
    if isinstance(raw, dict):
        items = raw.get("segments", [])
    elif isinstance(raw, list):
        items = raw
    else:
        raise ValueError(f"Unsupported segments JSON structure in {json_path}")
    return [dict(item) for item in items]


def save_segments(json_path: str | Path, segments: list[dict[str, Any]]) -> Path:
    """Persist segments list to UTF-8 JSON cleanly."""
    out_p = Path(json_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    out_p.write_text(json.dumps(segments, ensure_ascii=False, indent=2), encoding="utf-8")
    return out_p


def format_srt_timestamp(seconds: float) -> str:
    """Format seconds as HH:MM:SS,mmm for SubRip (.srt) files."""
    total_ms = max(0, int(round(float(seconds) * 1000.0)))
    hrs, rem = divmod(total_ms, 3_600_000)
    mins, rem = divmod(rem, 60_000)
    secs, ms = divmod(rem, 1000)
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"
