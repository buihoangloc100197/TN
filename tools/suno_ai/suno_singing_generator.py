import sys
import os

# Fix Windows console encoding
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

import argparse
import json

# Ensure bark is in sys.path
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BARK_DIR = os.path.join(SCRIPT_DIR, "bark")
if BARK_DIR not in sys.path:
    sys.path.insert(0, BARK_DIR)

import torch
import soundfile as sf
import numpy as np
from bark import generate_audio, SAMPLE_RATE
from bark.generation import preload_models


def main():
    parser = argparse.ArgumentParser(description="SUNO AI Bark Open Source Singing Voice Generator")
    parser.add_argument("--batch-json", type=str, default="", help="Path to batch JSON config")
    parser.add_argument("--text", type=str, default="", help="Lyrics text enclosed in ♪ for singing")
    parser.add_argument("--output", type=str, default="", help="Output WAV path")
    parser.add_argument("--voice", type=str, default="v2/en_speaker_1", help="Bark voice preset")
    parser.add_argument("--small-models", action="store_true", help="Use small models for faster inference")
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"[SUNO-AI-BARK] Khởi động động cơ ca hát trên thiết bị: {device.upper()}", flush=True)
    if device == "cuda":
        total_vram_gb = torch.cuda.get_device_properties(0).total_memory / 1e9
        print(f"[SUNO-AI-BARK] GPU Card: {torch.cuda.get_device_name(0)} (VRAM: {total_vram_gb:.1f} GB)", flush=True)

    # Preload models once into GPU
    use_small = args.small_models or (device == "cpu")
    print(f"[SUNO-AI-BARK] Đang nạp mô hình Suno AI Bark (small_models={use_small})...", flush=True)
    preload_models(
        text_use_small=use_small,
        coarse_use_small=use_small,
        fine_use_small=use_small,
        codec_use_gpu=(device == "cuda"),
    )
    print(f"[SUNO-AI-BARK] Đã nạp xong toàn bộ mô hình vào {device.upper()} VRAM!", flush=True)

    if args.batch_json and os.path.exists(args.batch_json):
        with open(args.batch_json, "r", encoding="utf-8") as f:
            batch_data = json.load(f)

        voice = batch_data.get("voice", args.voice)
        items = batch_data.get("items", [])
        total = len(items)
        print(f"[SUNO-AI-BARK] Bắt đầu tổng hợp giọng hát hàng loạt: {total} câu (Voice preset: {voice})", flush=True)

        for i, item in enumerate(items):
            out_p = item["output"]
            text = (item.get("text") or "").strip()
            if not text:
                continue

            # Nạp tức thì nếu đã tạo trước đó để tiết kiệm thời gian và tiếp tục ngay lập tức
            if os.path.exists(out_p) and os.path.getsize(out_p) > 2000:
                print(f"[SUNO-AI-BARK] [{i+1}/{total}] Đã có sẵn trong bộ đệm -> nạp trực tiếp {os.path.basename(out_p)}", flush=True)
                try:
                    audio_clean, sr_out = sf.read(out_p)
                    dur = float(len(audio_clean) / sr_out)
                    print(json.dumps({
                        "status": "ok",
                        "index": i,
                        "id": item.get("id", i),
                        "output": out_p,
                        "duration": dur,
                    }), flush=True)
                    continue
                except Exception:
                    pass

            prompt = text
            if not prompt.startswith("♪"):
                prompt = f"♪ {prompt} ♪"

            os.makedirs(os.path.dirname(os.path.abspath(out_p)), exist_ok=True)
            print(f"[SUNO-AI-BARK] [{i+1}/{total}] Đang sinh giọng hát: '{prompt}' -> {os.path.basename(out_p)}", flush=True)

            try:
                audio_array = generate_audio(
                    prompt,
                    history_prompt=voice,
                    text_temp=0.7,
                    waveform_temp=0.7,
                    silent=True,
                )
                audio_clean = audio_array.astype(np.float32)
                sf.write(out_p, audio_clean, SAMPLE_RATE)
                dur = float(len(audio_clean) / SAMPLE_RATE)
                print(f"[SUNO-AI-BARK] [{i+1}/{total}] Thành công! ({dur:.2f}s) -> {os.path.basename(out_p)}", flush=True)
                print(json.dumps({
                    "status": "ok",
                    "index": i,
                    "id": item.get("id", i),
                    "output": out_p,
                    "duration": dur,
                }), flush=True)
            except Exception as e:
                print(f"[SUNO-AI-BARK] [LỖI] Câu {i+1} thất bại: {e}", flush=True)
                print(json.dumps({
                    "status": "error",
                    "index": i,
                    "id": item.get("id", i),
                    "error": str(e),
                }), flush=True)

        print("[SUNO-AI-BARK] Hoàn tất toàn bộ danh sách ca từ!", flush=True)
    elif args.text and args.output:
        prompt = args.text.strip()
        if not prompt.startswith("♪"):
            prompt = f"♪ {prompt} ♪"

        print(f"[SUNO-AI-BARK] Đang sinh giọng hát cho ca từ: {prompt}", flush=True)
        audio_array = generate_audio(
            prompt,
            history_prompt=args.voice,
            text_temp=0.7,
            waveform_temp=0.7,
            silent=False,
        )
        audio_clean = audio_array.astype(np.float32)
        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
        sf.write(args.output, audio_clean, SAMPLE_RATE)
        print(f"[SUNO-AI-BARK] Hoàn tất! Tệp âm thanh giọng hát đã lưu tại: {args.output}", flush=True)


if __name__ == "__main__":
    main()
