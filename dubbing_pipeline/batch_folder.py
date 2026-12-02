"""Batch Folder Auto-Dubbing runner: process an entire directory of videos sequentially with resume support."""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from common import configure_runtime_env
from run_pipeline import run_all

VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".avi"}


def discover_videos(input_dir: Path, recursive: bool = True) -> list[Path]:
    """Scan folder for supported video files sorted deterministically."""
    if not input_dir.is_dir():
        raise FileNotFoundError(f"Input directory not found: {input_dir}")
    iterator = input_dir.rglob("*") if recursive else input_dir.glob("*")
    videos = [
        p
        for p in iterator
        if p.is_file() and p.suffix.lower() in VIDEO_EXTS and not p.name.startswith(".")
    ]
    return sorted(videos, key=lambda p: str(p).lower())


def run_batch_folder(
    input_dir: Path,
    output_dir: Path,
    work_root: Path | None = None,
    whisper_model: str = "small",
    source_language: str | None = None,
    translate_provider: str = "auto",
    nfe_step: int = 28,
    burn_sub: bool = False,
    resume: bool = True,
) -> dict:
    """Process every video inside input_dir one-by-one (FIFO) so RAM/GPU never overflows."""
    configure_runtime_env()
    videos = discover_videos(input_dir, recursive=True)
    output_dir.mkdir(parents=True, exist_ok=True)
    work_base = work_root or (output_dir / "_batch_work")
    work_base.mkdir(parents=True, exist_ok=True)

    summary = {
        "inputDir": str(input_dir),
        "outputDir": str(output_dir),
        "totalFound": len(videos),
        "completed": 0,
        "skipped": 0,
        "failed": 0,
        "items": [],
    }
    print(f"[Batch] Found {len(videos)} video(s) in {input_dir}", flush=True)

    for idx, vid in enumerate(videos, 1):
        rel = vid.relative_to(input_dir)
        out_sub_dir = output_dir / rel.parent / vid.stem
        final_mp4 = out_sub_dir / "final_dubbed.mp4"
        final_srt = out_sub_dir / "sub_vi.srt"
        job_work = work_base / rel.parent / vid.stem

        if resume and final_mp4.is_file() and final_mp4.stat().st_size > 10_000:
            print(f"[Batch {idx}/{len(videos)}] SKIP (already done): {rel}", flush=True)
            summary["skipped"] += 1
            summary["items"].append({"file": str(rel), "status": "SKIPPED", "output": str(final_mp4)})
            continue

        t0 = time.perf_counter()
        print(f"\n[Batch {idx}/{len(videos)}] START: {rel}", flush=True)
        try:
            run_all(
                input_video=vid,
                work_dir=job_work,
                output_dir=out_sub_dir,
                whisper_model=whisper_model,
                source_language=source_language,
                translate_provider=translate_provider,
                nfe_step=nfe_step,
                burn_sub=burn_sub,
            )
            elapsed = round(time.perf_counter() - t0, 1)
            print(f"[Batch {idx}/{len(videos)}] DONE ({elapsed}s): {final_mp4}", flush=True)
            summary["completed"] += 1
            summary["items"].append(
                {
                    "file": str(rel),
                    "status": "COMPLETED",
                    "elapsedSec": elapsed,
                    "output": str(final_mp4),
                    "srt": str(final_srt),
                }
            )
        except Exception as err:
            elapsed = round(time.perf_counter() - t0, 1)
            print(f"[Batch {idx}/{len(videos)}] FAILED ({elapsed}s): {rel} -> {err}", flush=True)
            summary["failed"] += 1
            summary["items"].append(
                {"file": str(rel), "status": "FAILED", "elapsedSec": elapsed, "error": str(err)}
            )

    report_path = output_dir / "batch_report.json"
    report_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"\n[Batch Complete] Completed={summary['completed']} | Skipped={summary['skipped']} | Failed={summary['failed']} | Report={report_path}",
        flush=True,
    )
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Batch-dub all videos inside a folder sequentially.")
    parser.add_argument("--input-dir", type=Path, required=True, help="Folder containing source videos")
    parser.add_argument("--output-dir", type=Path, required=True, help="Destination folder for dubbed videos")
    parser.add_argument("--work-dir", type=Path, default=None, help="Optional scratch work root")
    parser.add_argument("--whisper-model", type=str, default="small")
    parser.add_argument("--language", type=str, default="auto")
    parser.add_argument("--provider", type=str, default="auto", choices=["auto", "gemini", "openai", "groq", "ollama", "google"])
    parser.add_argument("--nfe-step", type=int, default=28)
    parser.add_argument("--burn-sub", action="store_true")
    parser.add_argument("--no-resume", action="store_true", help="Re-process even if output already exists")
    args = parser.parse_args()

    run_batch_folder(
        input_dir=args.input_dir,
        output_dir=args.output_dir,
        work_root=args.work_dir,
        whisper_model=args.whisper_model,
        source_language=None if args.language == "auto" else args.language,
        translate_provider=args.provider,
        nfe_step=args.nfe_step,
        burn_sub=args.burn_sub,
        resume=not args.no_resume,
    )


if __name__ == "__main__":
    main()
