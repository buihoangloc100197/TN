"""End-to-end orchestrator running Steps 1 -> 5 sequentially for dubbing_pipeline/."""

from __future__ import annotations

import argparse
from pathlib import Path

from common import (
    DEFAULT_INPUT_VIDEO,
    DEFAULT_OUTPUT_DIR,
    DEFAULT_WORK_DIR,
    configure_runtime_env,
    ensure_pipeline_dirs,
)
from step1_extract import run_step1
from step2_transcribe import run_step2
from step3_translate import run_step3
from step4_tts import DEFAULT_HF_REPO, synthesize_segments
from step5_merge import run_step5


def run_all(
    input_video: Path = DEFAULT_INPUT_VIDEO,
    work_dir: Path = DEFAULT_WORK_DIR,
    output_dir: Path = DEFAULT_OUTPUT_DIR,
    whisper_model: str = "small",
    source_language: str | None = None,
    translate_provider: str = "auto",
    nfe_step: int = 28,
    burn_sub: bool = False,
) -> dict[str, Path]:
    """Execute complete 5-step Vietnamese movie auto-dubbing pipeline."""
    configure_runtime_env()
    _, work_p, out_p = ensure_pipeline_dirs(input_video.parent, work_dir, output_dir)

    run_step1(input_video=input_video, work_dir=work_p)
    segments_json = work_p / "segments.json"
    run_step2(
        vocals_wav=work_p / "vocals.wav",
        output_json=segments_json,
        model_name=whisper_model,
        language=source_language,
    )
    run_step3(segments_json=segments_json, provider=translate_provider)
    synthesize_segments(
        segments_json=segments_json,
        vocals_wav=work_p / "vocals.wav",
        work_dir=work_p,
        hf_repo=DEFAULT_HF_REPO,
        nfe_step=nfe_step,
    )
    return run_step5(
        input_video=input_video,
        no_vocals_wav=work_p / "no_vocals.wav",
        segments_json=segments_json,
        sub_out=out_p / "sub_vi.srt",
        video_out=out_p / "final_dubbed.mp4",
        burn_sub=burn_sub,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Run full 5-step Vietnamese Auto-Dubbing movie pipeline.")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT_VIDEO, help="Input movie path (default: input/video.mp4)")
    parser.add_argument("--work-dir", type=Path, default=DEFAULT_WORK_DIR, help="Intermediate work directory")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR, help="Final output directory")
    parser.add_argument("--whisper-model", type=str, default="small", help="Faster-Whisper model size/path")
    parser.add_argument("--language", type=str, default="auto", help="Source spoken language (or 'auto')")
    parser.add_argument("--provider", type=str, default="auto", choices=["auto", "gemini", "openai", "groq", "ollama", "google"])
    parser.add_argument("--nfe-step", type=int, default=28, help="F5-TTS ODE steps")
    parser.add_argument("--burn-sub", action="store_true", help="Hard-burn subtitles directly onto output video")
    args = parser.parse_args()

    run_all(
        input_video=args.input,
        work_dir=args.work_dir,
        output_dir=args.output_dir,
        whisper_model=args.whisper_model,
        source_language=None if args.language == "auto" else args.language,
        translate_provider=args.provider,
        nfe_step=args.nfe_step,
        burn_sub=args.burn_sub,
    )


if __name__ == "__main__":
    main()
