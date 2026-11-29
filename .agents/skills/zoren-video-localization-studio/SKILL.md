---
name: zoren-video-localization-studio
description: >-
  Dedicated skill and rules for ZOREN AI video/music/vlog localization, Gemini AI Studio
  multimodal transcription/translation/voice synthesis, audio preservation vs dubbing rules,
  and progressive left-to-right animated bottom subtitles. Use whenever modifying or running
  the ZOREN video pipeline, subtitle renderer, translation, TTS voiceover, or upload/progress UI.
---

# ZOREN Video, Music & Vlog Localization Studio Skill

Follow all mandatory rules below across `backend/scripts/ai_media_processor.py`, `backend/src/`, and `frontend/src/`.

## 1. Audio Preservation vs. Voice Dubbing Rules

- **Global Default (`AUTO` / `DUB_AND_SUB` ON for ALL Genres — Music/MV & Vlog/Film):**
  - Default behavior across **ALL** modes (`BAI_HAT_AM_NHAC`, `THUAN_NHAC_NHIP_DIEU`, `VLOG_DOI_SONG`, `PHIM_DIEN_ANH`, `KE_CHUYEN_TRUYEN`) **MUST enable Voice Sub (`DUB_AND_SUB`) by default** on upload (`keep_original_audio=False`): extract pure vocals (`pure_vocals`) & BGM (`clean_bgm`), translate & synthesize dubbed vocals/speech, imprint F0 melody & rhythm (Praat TD-PSOLA for singing/prosody), duck BGM smoothly, and burn progressive left-to-right subtitles synced tightly to the active voice track.
  - Whenever Voice Sub is generated (`DUB_AND_SUB`), Step 5 **MUST ALSO** remux (`-c:v copy -c:a copy` with safety disk check) a parallel **Original Audio Processed Variant** (`<base>_orig_audio.mp4`, keeping burned subtitles + 100% original audio) so `/result` provides **instant zero-rerender Voice Sub ON/OFF playback** (`voiceSubOutputStreamUrl` vs `originalAudioOutputStreamUrl`) and matching variant downloads (`GET /videos/:videoId/download-url?variant=dub|orig`).
  - UI & API preserve the explicit **Voice Sub ON/OFF Toggle** (`DUB_AND_SUB` vs `SUB_ONLY_KEEP_ORIGINAL`):
    - Users can turn **OFF** Voice Sub (`SUB_ONLY_KEEP_ORIGINAL`) before processing or from `/result` if they strictly want original voice/singing audio (`keep_original_audio=True`); when turned OFF before processing, Step 5 outputs strictly original audio + subtitles and worker cleans stale `*_dub.mp3` / `*_orig_audio.mp4`.
    - For legacy videos lacking `<base>_orig_audio.mp4`, `POST /videos/:videoId/prepare-original-variant` remuxes it on demand (`-c:v copy`).
  - For Singing/Music mode (`DUB_AND_SUB`): separate clean stems via `UVR-MDX-NET-Voc_FT`, synthesize target-language singing/recitation via Hybrid TTS (`Gemini TTS` + `Edge-TTS`), transfer original `F0(t)` melody & vibrato (`imprint_melody_and_prosody_psola`), mix gently (`bgm_duck_pct=0.15`), and remux parallel `<base>_orig_audio.mp4`.

## 2. Google Gemini AI Studio & Voice Integration (`GEMINI_API_KEY`)

- Configure `GEMINI_API_KEY` (and optional `GEMINI_MODEL`, `GEMINI_TTS_MODEL`) in `backend/.env` without hardcoding secrets.
- **No Unrelated Prompt Bias & No Omitted Lines:**
  - Never hardcode unrelated song lyrics inside Faster-Whisper's `initial_prompt`.
  - **Visual Frame OCR Agent ("Nhận diện Mặt Chữ" — Hybrid 0-Token & Vision AI):**
    - Module 1 (`analyze_and_prepare_visuals`, `_extract_visual_hardsub_timeline`) integrates **RapidOCR (`rapidocr` ONNX Runtime PP-OCRv6)** scanning probe frames & keyframe transitions (frame-diff caching in ROI) while excluding corner channel watermarks (`H2O`, `LIVE TV`) and tilted hardware props (`Numark/Pioneer`) to avoid false `delogo` artifacts.
    - When dynamic burned-in subtitles or static lyric overlays are present, Vision AI (**`gemini-3-flash-preview`** packed contact-sheet strips `_verify_ocr_events_with_gemini_vision`, with offline 0-token `_restore_vi_ocr_skeleton_with_dict` consonantal subsequence matching via `Viet74K`) verifies 100% exact characters/diacritics, and `_fuse_visual_ocr_and_audio_segments` prioritizes OCR spelling aligned to audio timestamps.
  - **Clean Vocal Stem Extraction & Anti-Hallucination Audio Council (`transcribe_segments`, $0 base):**
    - Store heavy neural ASR/MDX weights on `D:\ZOREN_AI_MODELS` (`get_zoren_models_root`) when `D:\` has >= 3 GB free to preserve `C:` disk space.
    - Prefer direct vocal predictors **`UVR-MDX-NET-Voc_FT.onnx`** / `Kim_Vocal_2.onnx` (`D:\ZOREN_AI_MODELS\mdx`, `is_direct_vocals=True` where `vocals = pred`, `inst = mix - vocals`) over legacy `Inst_HQ_3` subtraction, suppressing EDM beat-drop bleed by ~11 dB.
    - Build **Vocal-Gated** clarity audio (`_build_asr_clarity_audio`) applying a smooth 50ms `pure_vocals` gate before blending 9–16% high-passed original audio + 2.4–5.6 kHz consonant presence so instrumental drops remain silent (`0` phantom Silero VAD hallucinations).
    - Enforce Beat-Drop & Gibberish Guards (`_is_whisper_hallucination`, `_viet_text_quality_score`, `_segment_spectral_is_pure_synth`): check real `avg_logprob`, `no_speech_prob`, `compression_ratio`, `Viet74K` syllable coverage, and tonal spectral flatness across both main Whisper decoding and `_recover_missed_speech_gaps` (never blinding `vad_filter=False` over silent/synth intros or outros).
    - Vietnamese (`vi`): run **`mad1999/pho-whisper-medium-ct2`** (or `kiendt/PhoWhisper-large-ct2` when present/configured) **+ `dangvansam/viet-asr` (`sherpa-onnx` Zipformer2)** **+ free `Google Speech`** (`_merge_whisper_with_google_words` 3-way phonetic majority voting); emit `_altHints` for disputed tokens.
    - **General Dictionary & Context Disambiguation (ZERO per-video hardcoding):** Automatically load `Viet74K` (`_load_viet74k_dictionary`, `_load_viet74k_unigrams`) and run `_disambiguate_vietnamese_segments_with_dict_and_context` (Phonetic guards + offline single-candidate 1-tone auto-fix + Multiple-Choice Context selection).
    - Multilingual (`en`, `ko`, `ja`, `zh`): run **`deepdml/faster-whisper-large-v3-turbo-ct2`** (fallback `Systran/faster-whisper-medium` / `small`) + free `Google Speech` (`en`) / optional Groq `whisper-large-v3-turbo`.
  - When `GEMINI_API_KEY` is present: Step 3 orchestrates **`gemini-3.5-transcribe`** (dedicated ~2s plain-text Audio Listener Agent `_gemini_transcribe_audio_plain`, decoupled from JSON mode) + Multimodal Arbiter (**`gemini-3.5-flash` -> `gemini-3-flash-preview` -> `3.6-flash` -> `3.8-flash` -> `flash-lite`**, strictly instructing deletion of instrumental-only Whisper hallucinations & favoring `Visual OCR` hints) + **Whole-Line Semantic Proofreader Agent (`_proofread_vietnamese_lines_with_ai`)** repairing multi-word remix idioms coherently without adding or dropping lines.
    - Contextual Text Translation: Fallback through `Gemma 4` (`gemma-4-26b-a4b-it`) -> `Multi-Engine Batch Translate` (`translate_text_multi_engine` `ZSEGxxx`) with per-line guarantee so zero sentence is ever dropped.
  - For `DUB_AND_SUB` Hybrid voice synthesis (`synthesize_gemini_tts_wav` + `synthesize_all_tts`), round-robin across live Gemini Voice Studio TTS models (**`gemini-3.8-flash-tts` -> `gemini-3.8-flash-lite-tts` -> `gemini-3.1-flash-tts-preview`**, handling both RIFF `audio/wav` headers and raw `audio/l16` PCM cleanly without English read-aloud prefixes) combined with unlimited $0 **`Edge-TTS Neural`** + `WordBoundary` timing + Praat `imprint_melody_and_prosody_psola` F0/melody transfer & Google TTS backup.

## 3. Progressive Left-to-Right Typewriter-Pop Subtitle Spec (`write_styled_ass`)

- **Strict 1-Sentence-Per-Window Rule:**
  - Never dump the entire video transcript or show past/future lines stacked from start to finish.
  - Show only **one active sentence/clause per time window**; split long sentences proportionally into short consecutive non-overlapping segments before rendering.
- **Left-to-Right Word-by-Word Reveal + Animation:**
  - Keep tokens hidden (`\alpha&HFF&`) until each word's vocal/voice onset time `t_on`, then reveal sequentially left-to-right with smooth Typewriter-Pop animation (`\t(t_on, t_peak, ...)` pop zoom + highlight color transitioning smoothly to crisp white).
  - Sync word reveal timings against the active voice envelope (dubbed voice PCM in `DUB_AND_SUB`, or clean `pure_vocals_44k_wav` PCM + real `raw_word_bounds` onset alignment in Music / `SUB_ONLY_KEEP_ORIGINAL`):
    - **Melisma & Vibrato Continuity (`_extend_segments_by_vocal_melisma_tails` + Harmonic Energy Gap Rescue):** Extend segment `end` along sustained singing tails (allowing brief <=200ms vibrato dips) and force-decode any >=1.25s vocal-energy gap (`vad_filter=False`) so subtitles **never** vanish while a singer holds/trills notes.
    - **True Mouth/Vocal Lip-Sync Anchoring (`distribute_words_by_audio_envelope`):** In `keep_original_audio=True`, MUST pass real `pure_vocals_44k_wav` slices per segment and anchor matching-language words directly to `raw_word_bounds` + PCM onset slope (+/-80ms) instead of falling back to uniform character-length division across long melisma holds; reveal first word briskly (`<=140ms -> 0ms`) in `write_styled_ass`.
- **Typography & Placement:**
  - `Alignment=2` (bottom-center).
  - Large, high-contrast bold typography (`~6.8%` of video height on landscape, scaled safely for portrait) with strong dark border & shadow.
  - Balanced bottom offset (`MarginV` around `9.8%` of height on landscape / `8.5%` on portrait): close to the bottom edge with comfortable breathing room (neither touching the edge/player controls nor floating mid-frame).

## 4. Verification Checklist

1. Syntax & build checks pass (`python -m py_compile`, `npm --prefix backend run build`, `tsc --noEmit`, `npm --prefix frontend run build`).
2. Extract video frames before/mid/end of a sentence rendered via FFmpeg + `ass=...` to visually confirm left-to-right sequential appearance, pop animation, large bottom-center sizing, and spacing.
3. Run live pipeline tests covering Music (`keepOriginalAudio=True`) and Vlog (`DUB_AND_SUB` and `SUB_ONLY_KEEP_ORIGINAL`).
4. **NEVER block Antigravity chat sessions with multi-minute full-length background video encodes (`>60s`):** verify long videos cleanly via short (`<=45s`) end-to-end snippets + fast unit checks, and let the persistent NestJS backend queue (`AiPipelineWorkerService`) execute full long videos cleanly when triggered by the user from `/pipeline/progress` or `/result`.

## 5. Hybrid Stem Separation (`demucs` + `ffmpeg-python` + `huggingface_hub`)
- **Packages Integrated:** `demucs 4.1.0` (Meta Hybrid Transformer `htdemucs`, `torch` CPU with `jobs=0` to prevent OpenMP thread contention), `ffmpeg-python 0.2.0` (`probe_media`, `_extract_audio_ffmpeg_python`, `_extract_frames_ffmpeg_python` with explicit `cmd=ffmpeg_bin`/`ffprobe_bin`), and `huggingface_hub 1.33.0` (`hf_hub_download` / `snapshot_download`).
- **Drive D Cache Protection:** `_configure_ai_cache_dirs()` routes `HF_HOME` (`D:\ZOREN_AI_MODELS\hf_cache`), `TORCH_HOME` (`D:\ZOREN_AI_MODELS\torch_cache`), and sets `HF_HUB_DISABLE_SYMLINKS_WARNING=1` automatically at import and lazy model-load time.
- **Stem Routing Policy (`_resolve_stem_backend`, overrideable via `ZOREN_STEM_BACKEND=AUTO|HYBRID|DEMUCS|MDX`):**
  - Clips `<= 45s` in `AUTO`: run **Hybrid Ensemble (`UVR-MDX-NET-Voc_FT` DirectML GPU + Meta `Demucs htdemucs` 4-stem)** combining crisp `Voc_FT` vocal articulation with `htdemucs` `drums+bass+other` lossless stereo BGM.
  - Long videos `> 45s` in `AUTO`: run fast **`UVR-MDX-NET-Voc_FT` DirectML GPU** streaming blocks (`Demucs htdemucs` serves as neural fallback instead of crude mid/side lowpass if MDX/DirectML is unavailable).
