# Skill Chuyên Biệt: Xử Lý Nhạc, Vlog, Tích Hợp AI Gemini & Phụ Đề Động Từng Từ

Tài liệu quy chuẩn đồng bộ với Antigravity Skill tại [SKILL.md](../.agents/skills/zoren-video-localization-studio/SKILL.md).

## 1. Quy tắc Âm Thanh & Công tắc Bật / Tắt Voice Sub
- **Mặc định BẬT Voice Sub (`DUB_AND_SUB`) cho TẤT CẢ thể loại (cả Nhạc/MV & Vlog/Phim/Truyện):**
  - Khi người dùng tải video lên ở chế độ `AUTO` hoặc chọn thể loại Nhạc/Vlog/Phim/Truyện, hệ thống **tự động BẬT sẵn Voice Sub (`DUB_AND_SUB`)**: tách sạch giọng (`Voc_FT`) & beat nền (`clean_bgm`), dịch & tổng hợp giọng TTS lồng tiếng chuyển ngữ, chuyển giao đường cong giai điệu/ngữ điệu `F0(t)` (Praat PSOLA) + trộn sub động từng từ.
  - Bước 5 **tự động xuất song song 2 biến thể MP4** bằng `-c:v copy`: file chính (giọng TTS Voice Sub + phụ đề) và `<base>_orig_audio.mp4` (100% âm thanh gốc + phụ đề đã xử lý).
- **Công tắc Bật / Tắt Voice Sub theo ý người dùng (`/upload`, `/pipeline/progress`, `/result`):**
  - Tại `/result`, công tắc **Bật / Tắt Voice Sub** chuyển phát tức thì luồng tương ứng (`Mở` -> `voiceSubOutputStreamUrl`, `Tắt` -> `originalAudioOutputStreamUrl`) và tải đúng file khi bấm tải (`?variant=dub` tải bản `_voice_sub.mp4`; `?variant=orig` tải bản `_am_goc.mp4`).
  - Với video cũ chưa tách sẵn `<base>_orig_audio.mp4`, endpoint `POST /videos/:videoId/prepare-original-variant` cho phép ghép nhanh âm thanh gốc bằng `-c:v copy`.
  - Nếu người dùng chủ động **TẮT (`SUB_ONLY_KEEP_ORIGINAL`)** trước khi chạy, pipeline giữ 100% âm thanh gốc + sub, Worker dọn file `_dub.mp3` và `_orig_audio.mp4` cũ.

## 2. Quy tắc AI Nhận Diện Giọng, Không Tốn Token & Dịch Chính Xác
- Thiết lập biến `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-3.5-flash`), `GEMINI_TTS_MODEL` (`gemini-3.8-flash-tts`), cùng tùy chọn miễn phí `GROQ_API_KEY` (`whisper-large-v3-turbo`) trong `backend/.env`.
- **Hội đồng AI Agent Nhận Diện Mặt Chữ & Âm Thanh Đa Tầng (Bảo vệ ổ C:, tối ưu $0):**
  - Kho model lưu tại `D:\ZOREN_AI_MODELS` (`mdx/`, `pho-whisper-medium-ct2/`, `viet-asr/`, `dict/`).
  - **AI Agent 1 & 2 — Visual Hard-Sub OCR (`RapidOCR PP-OCRv6` + `Gemini 3 Flash Vision`):** Quét trực tiếp phụ đề/chữ cứng trên khung hình (loại trừ logo góc và chữ nghiêng trên đạo cụ), trích xuất dải ảnh crop xác minh từng dấu thanh/ký tự Việt-Anh-Hàn-Nhật-Trung và ưu tiên mặt chữ OCR khi hợp nhất (`_fuse_visual_ocr_and_audio_segments`).
  - **AI Agent 3 — Tách giọng trực tiếp (`UVR-MDX-NET-Voc_FT.onnx`):** Triệt tiêu nhạc nền/beat synth EDM ở đoạn outro/beat-drop (-11 dB so với Inst subtraction); kết hợp **Vocal-Gated Clarity Blend** chỉ mở âm gió ở vùng thực sự có giọng hát để không kích hoạt VAD giả.
  - **AI Agent 4 — Chống bịa & Đồng thuận Âm thanh:** Kiểm tra `avg_logprob`, `no_speech_prob`, phổ phẳng thuần synth (`_segment_spectral_is_pure_synth`) và tỷ lệ từ hợp lệ `Viet74K` (`_viet_text_quality_score`) trên **PhoWhisper CT2 + Viet-ASR Zipformer2 + Google Speech**.
  - **AI Agent 5 — Hội đồng Gemini Audio + Hiệu đính Ngữ nghĩa:** Kết hợp **`gemini-3.5-transcribe`** (nghe độc lập plain-text) + **`gemini-3-flash-preview` / `3.5-flash`** (lập luận đa nguồn, xóa bỏ các đoạn nháp bịa trên nền nhạc không lời) + **Whole-Line Semantic Proofreader** (`_proofread_vietnamese_lines_with_ai`) sửa cụm từ remix/luyến giọng sai âm theo toàn mạch câu.
  - **Chuẩn hóa từ điển `Viet74K` (không hardcode từng bài):** Lookahead Guard, Function-Word Guard, Phonetic Stutter Deduplication & Trắc nghiệm ngữ cảnh.
  - **Đồng bộ ca sĩ luyến lái & khẩu hình thật:** `_extend_segments_by_vocal_melisma_tails` kéo dài đuôi sub bám theo tiếng ngân/rung luyến trên `pure_vocals` để không bị bỏ trống giữa chừng; `keep_original_audio=True` phải truyền sóng vocal thật vào `distribute_words_by_audio_envelope` và neo từng từ theo `raw_word_bounds` + dốc năng lượng âm tiết (không chia đều tuyến tính qua quãng luyến).
  - Nhận diện đa ngôn ngữ: **Faster-Whisper Large-v3-Turbo CT2** (dự phòng `medium` / `small`) + Google Speech (`en`) / Groq ASR tùy chọn.
  - Dịch ngữ cảnh vô hạn: `Gemini Multi-Model` (cửa sổ `<= 75s–210s` kèm gợi ý đối chiếu `[Đối chiếu ASR khác]`) → `Gemma 4` → `Multi-Engine Batch Translate` (`ZSEGxxx` 0 token).
  - Giọng đọc khi mở Voice Sub: Hybrid TTS kết hợp **Gemini Voice Studio TTS** (`gemini-3.8-flash-tts` / `3.8-flash-lite-tts` / `3.1-flash-tts-preview`, xoay vòng hạn mức & xử lý chuẩn RIFF WAV + PCM L16) với **`Edge-TTS Neural`** ($0 vô hạn + `WordBoundary`) và Praat PSOLA đồng bộ cao độ/nhịp bài hát.
- Không nhồi lời bài hát khác vào `initial_prompt` của Whisper.

## 3. Quy tắc Hiển Thị Phụ Đề Từng Từ Trái Sang Phải
- Chỉ hiển thị **1 câu/đoạn duy nhất** trong mỗi khung thời gian; dứt câu hiện tại mới chuyển sang câu kế tiếp.
- Trong 1 câu, **từng từ xuất hiện tuần tự từ trái sang phải** theo nhịp giọng/hát với hiệu ứng animation nảy sáng (`Typewriter Pop`).
- Cỡ chữ lớn, đậm nét có viền & bóng đổ; canh giữa sát lề dưới nhưng chừa khoảng cách hợp lý (`MarginV ~ 9.8%` chiều cao khung hình ngang, `~8.5%` khung hình dọc).

## 4. Kiện toàn thư viện tách giọng & media (`demucs` + `ffmpeg-python` + `huggingface_hub`)
- **Cache ổ D bắt buộc (`_configure_ai_cache_dirs`):** Định hướng `HF_HOME` (`D:\ZOREN_AI_MODELS\hf_cache`), `TORCH_HOME` (`D:\ZOREN_AI_MODELS\torch_cache`) và bật `HF_HUB_DISABLE_SYMLINKS_WARNING=1` để trọng số `adefossez/HTDemucs`, PhoWhisper, Viet-ASR và UVR-MDX-NET không làm đầy ổ C.
- **`demucs 4.1.0` (`htdemucs` 4-stem, `jobs=0`):**
  - Với clip `<= 45s` (`ZOREN_STEM_BACKEND=AUTO`): chạy **Hybrid Dual-Model (`UVR-MDX-NET-Voc_FT DirectML GPU` + `Meta Demucs HTDemucs`)** lấy vocal sắc nét + hòa âm nền `drums + bass + other`.
  - Với video dài `> 45s`: tự động ưu tiên GPU `UVR-MDX-NET-Voc_FT` để không treo CPU, dùng `Demucs HTDemucs` làm lưới dự phòng neural nếu mất ONNX/DirectML (hoặc ép qua `ZOREN_STEM_BACKEND=DEMUCS|HYBRID`).
- **`ffmpeg-python 0.2.0`:** Cung cấp `probe_media`, `_extract_audio_ffmpeg_python`, `_extract_frames_ffmpeg_python` (truyền tường minh `cmd=ffmpeg_bin`/`ffprobe_bin`, luôn có fallback `run_cmd`), giữ nguyên `run_ffmpeg_with_progress` cho thanh `%` thời gian thực.
- **`huggingface_hub 1.33.0`:** Ưu tiên `_download_mdx_via_hf_hub` (`hf_hub_download`) kèm `snapshot_download` trước khi dùng HTTP urllib dự phòng.
