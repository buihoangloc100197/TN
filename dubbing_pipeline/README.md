# Pipeline Tự Động Lồng Tiếng Việt Cho Phim (`dubbing_pipeline`)

## Cấu trúc thư mục
```
dubbing_pipeline/
├── input/               # Đặt video nguồn tại input/video.mp4
├── work/                # Tự sinh vocals.wav, no_vocals.wav, segments.json, refs/, tts_raw/, tts_aligned/
├── output/              # Thành phẩm output/final_dubbed.mp4 & output/sub_vi.srt
├── common.py            # Cấu hình FFmpeg, cache HuggingFace/Torch ổ D:\ZOREN_AI_MODELS & hàm dùng chung
├── step1_extract.py     # FFmpeg tách audio + Demucs tách vocals.wav & no_vocals.wav
├── step2_transcribe.py  # Faster-Whisper nhận diện thoại -> work/segments.json
├── step3_translate.py   # Interface dịch Gemini / OpenAI / Ollama khớp thời lượng (end - start)
├── step4_tts.py         # F5-TTS (hynt/F5-TTS-Vietnamese-ViVoice) clone giọng + FFmpeg atempo khớp thời lượng
├── step5_merge.py       # Trộn thoại tiếng Việt + giảm nhạc nền 30% + xuất sub_vi.srt & final_dubbed.mp4
└── run_pipeline.py      # Chạy tự động cả 5 bước nối tiếp
```

## Cách sử dụng

Đặt file phim vào `dubbing_pipeline/input/video.mp4`, sau đó chạy từng bước hoặc chạy trọn bộ:

```bash
# Chạy toàn bộ từ đầu đến cuối
python dubbing_pipeline/run_pipeline.py

# Hoặc chạy độc lập từng bước
python dubbing_pipeline/step1_extract.py
python dubbing_pipeline/step2_transcribe.py --model small
python dubbing_pipeline/step3_translate.py --provider auto
python dubbing_pipeline/step4_tts.py
python dubbing_pipeline/step5_merge.py
```

### Tùy chọn dịch thuật (`step3_translate.py`)
- `--provider auto`: tự ưu tiên `GEMINI_API_KEY` -> `OPENAI_API_KEY` -> Ollama local (`http://localhost:11434`) -> Google dịch dự phòng.
- Có thể ép rõ backend qua `--provider gemini | openai | ollama | google`.
