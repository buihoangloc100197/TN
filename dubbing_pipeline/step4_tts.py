"""Step 4: Clone character voice from vocals.wav via hynt/F5-TTS-Vietnamese-ViVoice and match duration via FFmpeg."""

from __future__ import annotations

import argparse
import shutil
from pathlib import Path
from typing import Any, Protocol

import numpy as np
import soundfile as sf

from common import (
    DEFAULT_WORK_DIR,
    adjust_wav_speed_to_duration,
    configure_runtime_env,
    find_ffmpeg_binaries,
    load_segments,
    patch_pydub_ffmpeg,
    save_segments,
)

DEFAULT_HF_REPO = "hynt/F5-TTS-Vietnamese-ViVoice"
DEFAULT_MODEL_TYPE = "F5TTS_Base"
DEFAULT_CKPT_FILE = "model_last.pt"
DEFAULT_VOCAB_FILE = "config.json"


class VoiceCloningTTSEngine(Protocol):
    """Minimal protocol allowing production F5-TTS or lightweight test engines."""

    def clone_speak(self, ref_wav: Path, ref_text: str, gen_text: str, out_wav: Path, speed: float = 1.0) -> Path:
        ...


def _patch_torchaudio_load_with_soundfile() -> None:
    """Replace torchaudio.load with soundfile loader so PyTorch 2.15 does not require libtorchcodec DLLs."""
    import torch
    import torchaudio

    def _sf_load(uri, *args, **kwargs):
        data, sr = sf.read(str(uri), dtype="float32", always_2d=True)
        return torch.from_numpy(data.T.copy()), int(sr)

    torchaudio.load = _sf_load


class ViVoiceF5TTSEngine:
    """Vietnamese F5-TTS wrapper configured specifically for hynt/F5-TTS-Vietnamese-ViVoice."""

    def __init__(
        self,
        hf_repo: str = DEFAULT_HF_REPO,
        model_type: str = DEFAULT_MODEL_TYPE,
        ckpt_filename: str = DEFAULT_CKPT_FILE,
        vocab_filename: str = DEFAULT_VOCAB_FILE,
        device: str = "auto",
        nfe_step: int = 28,
        cfg_strength: float = 2.0,
    ) -> None:
        import torch
        from huggingface_hub import hf_hub_download

        models_root = configure_runtime_env()
        hf_cache_dir = str(models_root / "hf_cache")
        ffmpeg_bin, ffprobe_bin = find_ffmpeg_binaries()
        patch_pydub_ffmpeg(ffmpeg_bin, ffprobe_bin)
        _patch_torchaudio_load_with_soundfile()

        run_device = ("cuda" if torch.cuda.is_available() else "cpu") if device == "auto" else device
        print(f"[Step 4] Downloading/loading '{hf_repo}' ({ckpt_filename}) -> cache {hf_cache_dir}...", flush=True)
        ckpt_path = hf_hub_download(repo_id=hf_repo, filename=ckpt_filename, cache_dir=hf_cache_dir)
        cfg_vocab_path = hf_hub_download(repo_id=hf_repo, filename=vocab_filename, cache_dir=hf_cache_dir)

        # Ensure clean LF vocab file copy so f5_tts.get_tokenizer reads exact character tokens
        vivoice_dir = models_root / "f5_tts_vivoice"
        vivoice_dir.mkdir(parents=True, exist_ok=True)
        vocab_txt_path = vivoice_dir / "vocab.txt"
        raw_vocab = Path(cfg_vocab_path).read_text(encoding="utf-8")
        vocab_txt_path.write_bytes(raw_vocab.replace("\r\n", "\n").encode("utf-8"))

        self.nfe_step = int(nfe_step)
        self.cfg_strength = float(cfg_strength)
        self.f5tts = self._load_f5_model(model_type, ckpt_path, str(vocab_txt_path), run_device, hf_cache_dir)

    @staticmethod
    def _load_f5_model(model_type: str, ckpt_path: str, vocab_path: str, device: str, hf_cache_dir: str):
        import torch
        import f5_tts.infer.utils_infer as f5_ui
        from f5_tts.api import F5TTS

        orig_torch_load = f5_ui.torch.load

        def _compat_load(*args, **kwargs):
            kwargs["weights_only"] = False
            return orig_torch_load(*args, **kwargs)

        for use_ema in (True, False):
            try:
                return F5TTS(
                    model=model_type,
                    ckpt_file=ckpt_path,
                    vocab_file=vocab_path,
                    use_ema=use_ema,
                    device=device,
                    hf_cache_dir=hf_cache_dir,
                )
            except Exception as err:
                err_msg = str(err)
                if "Weights only load failed" in err_msg or "UnpicklingError" in err_msg:
                    f5_ui.torch.load = _compat_load
                    try:
                        return F5TTS(
                            model=model_type,
                            ckpt_file=ckpt_path,
                            vocab_file=vocab_path,
                            use_ema=use_ema,
                            device=device,
                            hf_cache_dir=hf_cache_dir,
                        )
                    finally:
                        f5_ui.torch.load = orig_torch_load
                if use_ema and "ema_model_state_dict" in err_msg:
                    continue
                raise
        raise RuntimeError(f"Unable to load F5-TTS model from {ckpt_path}")

    def clone_speak(self, ref_wav: Path, ref_text: str, gen_text: str, out_wav: Path, speed: float = 1.0) -> Path:
        out_wav.parent.mkdir(parents=True, exist_ok=True)
        clean_ref_text = (ref_text or "...").strip()
        # hynt/F5-TTS-Vietnamese-ViVoice was trained on lowercase normalized Vietnamese text
        clean_gen_text = (gen_text or "").strip().lower()
        if clean_gen_text and clean_gen_text[-1] not in ".!?":
            clean_gen_text += "."

        self.f5tts.infer(
            ref_file=str(ref_wav),
            ref_text=clean_ref_text,
            gen_text=clean_gen_text,
            nfe_step=self.nfe_step,
            cfg_strength=self.cfg_strength,
            speed=max(0.75, min(1.35, float(speed))),
            remove_silence=False,
            file_wave=str(out_wav),
        )
        return out_wav


def _slice_vocals_segment(
    vocals_info: sf.SoundFile,
    start_sec: float,
    end_sec: float,
) -> np.ndarray:
    """Read bounded audio slice cleanly from an already opened SoundFile handle."""
    sr = vocals_info.samplerate
    total = len(vocals_info)
    s_idx = max(0, min(total, int(round(start_sec * sr))))
    e_idx = max(s_idx, min(total, int(round(end_sec * sr))))
    if e_idx <= s_idx:
        return np.zeros((0, vocals_info.channels), dtype=np.float32)
    vocals_info.seek(s_idx)
    return vocals_info.read(e_idx - s_idx, dtype="float32", always_2d=True)


def _select_best_backup_segment(
    vocals_file: sf.SoundFile,
    segments: list[dict[str, Any]],
) -> tuple[float, float, str]:
    """Find the clearest active dialogue span in vocals.wav as backup if a segment is tiny/silent."""
    best_score = -1.0
    best_tuple = (0.0, 2.5, "...")
    for seg in segments[:40]:
        st = float(seg["start"])
        ed = float(seg["end"])
        span = min(ed, st + 9.0)
        pcm = _slice_vocals_segment(vocals_file, st, span)
        if pcm.size == 0:
            continue
        rms = float(np.sqrt(np.mean(pcm ** 2)))
        dur = span - st
        score = rms * min(dur, 6.0)
        if dur >= 1.5 and score > best_score:
            best_score = score
            best_tuple = (st, span, str(seg.get("text") or "..."))
    return best_tuple


def extract_reference_clip(
    vocals_file: sf.SoundFile,
    seg: dict[str, Any],
    backup_ref: tuple[float, float, str],
    out_ref_wav: Path,
) -> str:
    """
    Extract matching speaker slice [start, end] from vocals.wav into out_ref_wav.
    Guarantees 1.8s-10.5s audible audio so F5-TTS preprocess_ref_audio_text never receives silent/0-len clips.
    """
    sr = vocals_file.samplerate
    total_sec = len(vocals_file) / float(sr)
    st = float(seg["start"])
    ed = float(seg["end"])
    ref_text = str(seg.get("text") or "").strip() or "..."

    # Keep optimal 2.5s - 10.5s slice centered on segment
    orig_dur = max(0.1, ed - st)
    if orig_dur > 10.5:
        mid = 0.5 * (st + ed)
        st, ed = mid - 5.0, mid + 5.0
    elif orig_dur < 2.2:
        pad = (2.4 - orig_dur) * 0.5
        st = max(0.0, st - pad)
        ed = min(total_sec, ed + pad)

    pcm = _slice_vocals_segment(vocals_file, st, ed)
    rms = float(np.sqrt(np.mean(pcm ** 2))) if pcm.size > 0 else 0.0

    # Fall back to cleanest clear reference clip if segment is near-silent or too brief (<10 chars breaks F5 max_chars)
    b_st, b_ed, b_txt = backup_ref
    if (pcm.shape[0] < int(0.8 * sr) or rms < 0.0025 or (orig_dur < 1.3 and len(ref_text) < 12 and len(b_txt) >= 12)):
        pcm_bk = _slice_vocals_segment(vocals_file, b_st, b_ed)
        if pcm_bk.shape[0] > 0 and float(np.sqrt(np.mean(pcm_bk ** 2))) > max(0.002, rms * 0.6):
            pcm = pcm_bk
            ref_text = b_txt

    if pcm.shape[0] < int(1.5 * sr):
        need = int(1.5 * sr) - pcm.shape[0]
        pcm = np.pad(pcm, ((0, need), (0, 0)), mode="constant")

    mono = np.mean(pcm, axis=1).astype(np.float32) if pcm.ndim > 1 else pcm.astype(np.float32)
    out_ref_wav.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_ref_wav), np.clip(mono, -0.999, 0.999), sr, subtype="PCM_16")
    return ref_text


def synthesize_segments(
    segments_json: Path = DEFAULT_WORK_DIR / "segments.json",
    vocals_wav: Path = DEFAULT_WORK_DIR / "vocals.wav",
    work_dir: Path = DEFAULT_WORK_DIR,
    hf_repo: str = DEFAULT_HF_REPO,
    model_type: str = DEFAULT_MODEL_TYPE,
    ckpt_filename: str = DEFAULT_CKPT_FILE,
    vocab_filename: str = DEFAULT_VOCAB_FILE,
    device: str = "auto",
    nfe_step: int = 28,
    tts_engine: VoiceCloningTTSEngine | None = None,
) -> list[dict[str, Any]]:
    """Generate character-cloned Vietnamese audio per segment and time-fit with FFmpeg atempo."""
    configure_runtime_env()
    ffmpeg_bin, _ = find_ffmpeg_binaries()

    work_p = Path(work_dir)
    refs_dir = work_p / "refs"
    raw_dir = work_p / "tts_raw"
    aligned_dir = work_p / "tts_aligned"
    for d in (refs_dir, raw_dir, aligned_dir):
        d.mkdir(parents=True, exist_ok=True)

    segments = load_segments(segments_json)
    if not segments:
        save_segments(segments_json, [])
        return []

    vocals_p = Path(vocals_wav)
    if not vocals_p.is_file():
        raise FileNotFoundError(f"Separated vocals.wav not found: {vocals_p}")

    engine = tts_engine or ViVoiceF5TTSEngine(
        hf_repo=hf_repo,
        model_type=model_type,
        ckpt_filename=ckpt_filename,
        vocab_filename=vocab_filename,
        device=device,
        nfe_step=nfe_step,
    )

    with sf.SoundFile(str(vocals_p), mode="r") as f_voc:
        backup_ref = _select_best_backup_segment(f_voc, segments)

        for idx, seg in enumerate(segments):
            seg_id = int(seg["id"])
            target_dur = round(max(0.25, float(seg["end"]) - float(seg["start"])), 3)
            gen_text = str(seg.get("text_vi") or seg.get("text") or "").strip()
            if not gen_text:
                continue

            ref_wav = refs_dir / f"ref_{seg_id:04d}.wav"
            raw_wav = raw_dir / f"seg_{seg_id:04d}_raw.wav"
            aligned_wav = aligned_dir / f"seg_{seg_id:04d}.wav"

            ref_text = extract_reference_clip(f_voc, seg, backup_ref, ref_wav)

            # Guide initial F5-TTS speaking rate slightly toward target_dur to minimize heavy atempo distortion
            est_sec = max(0.35, len(gen_text.split()) / 4.0)
            init_speed = max(0.85, min(1.25, est_sec / target_dur))

            print(
                f"[Step 4] ({idx + 1}/{len(segments)}) id={seg_id} target={target_dur:.2f}s | {gen_text[:55]}...",
                flush=True,
            )
            engine.clone_speak(ref_wav, ref_text, gen_text, raw_wav, speed=init_speed)

            if raw_wav.is_file() and raw_wav.stat().st_size > 100:
                actual_dur = adjust_wav_speed_to_duration(raw_wav, aligned_wav, target_dur, ar=44100, ac=2, ffmpeg_bin=ffmpeg_bin)
            else:
                # Safe fallback: keep silence placeholder so merge never fails
                n_sil = max(1, int(round(target_dur * 44100)))
                sf.write(str(aligned_wav), np.zeros((n_sil, 2), dtype=np.float32), 44100, subtype="PCM_16")
                actual_dur = target_dur

            seg["ref_wav"] = str(ref_wav)
            seg["tts_raw_wav"] = str(raw_wav)
            seg["tts_wav"] = str(aligned_wav)
            seg["actual_duration"] = round(actual_dur, 3)

    save_segments(segments_json, segments)
    print(f"[Step 4] Synthesized & aligned {len(segments)} voice-cloned segments.", flush=True)
    return segments


def main() -> None:
    parser = argparse.ArgumentParser(description="Step 4: Voice-cloned Vietnamese TTS using F5-TTS + FFmpeg atempo.")
    parser.add_argument("--segments", type=Path, default=DEFAULT_WORK_DIR / "segments.json", help="Path to segments.json")
    parser.add_argument("--vocals", type=Path, default=DEFAULT_WORK_DIR / "vocals.wav", help="Path to work/vocals.wav")
    parser.add_argument("--work-dir", type=Path, default=DEFAULT_WORK_DIR, help="Working directory")
    parser.add_argument("--hf-repo", type=str, default=DEFAULT_HF_REPO, help="HuggingFace F5-TTS Vietnamese checkpoint repo")
    parser.add_argument("--model-type", type=str, default=DEFAULT_MODEL_TYPE, help="F5-TTS backbone config name")
    parser.add_argument("--ckpt-file", type=str, default=DEFAULT_CKPT_FILE, help="Checkpoint filename inside HF repo")
    parser.add_argument("--vocab-file", type=str, default=DEFAULT_VOCAB_FILE, help="Vocab filename inside HF repo")
    parser.add_argument("--device", type=str, default="auto", choices=["auto", "cpu", "cuda"], help="Inference device")
    parser.add_argument("--nfe-step", type=int, default=28, help="ODE diffusion steps (higher = cleaner, slower on CPU)")
    args = parser.parse_args()
    synthesize_segments(
        segments_json=args.segments,
        vocals_wav=args.vocals,
        work_dir=args.work_dir,
        hf_repo=args.hf_repo,
        model_type=args.model_type,
        ckpt_filename=args.ckpt_file,
        vocab_filename=args.vocab_file,
        device=args.device,
        nfe_step=args.nfe_step,
    )


if __name__ == "__main__":
    main()
