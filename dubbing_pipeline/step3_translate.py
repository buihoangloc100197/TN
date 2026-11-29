"""Step 3: Translate segments.json into concise, natural Vietnamese matching end - start duration."""

from __future__ import annotations

import argparse
import json
import os
import re
import urllib.error
import urllib.request
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

from common import DEFAULT_WORK_DIR, configure_runtime_env, load_segments, save_segments

AVG_VI_WORDS_PER_SEC = 4.0


def compute_word_budget(duration_sec: float) -> int:
    """Estimate maximum spoken Vietnamese word count to fit duration comfortably."""
    return max(2, int(round(max(0.4, float(duration_sec)) * AVG_VI_WORDS_PER_SEC)))


def _extract_json_payload(raw_text: str) -> dict[str, Any]:
    """Parse JSON object cleanly even if wrapped in markdown fences by an LLM."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, flags=re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    else:
        brace_match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if brace_match:
            cleaned = brace_match.group(0)
    return json.loads(cleaned)


def _build_translation_prompt(batch: list[dict[str, Any]], source_lang: str) -> str:
    """Construct strict isochronous film-dubbing prompt for LLM providers."""
    payload = [
        {
            "id": seg["id"],
            "duration_sec": round(max(0.3, float(seg["end"]) - float(seg["start"])), 2),
            "max_words": compute_word_budget(float(seg["end"]) - float(seg["start"])),
            "text": seg["text"],
        }
        for seg in batch
    ]
    return (
        "Bạn là biên dịch viên lồng tiếng phim chuyên nghiệp (Isochronous Film Dubbing).\n"
        f"Hãy dịch từng câu thoại sau từ ngôn ngữ nguồn ({source_lang}) sang TIẾNG VIỆT.\n"
        "YÊU CẦU BẮT BUỘC:\n"
        "1. Văn phong khẩu ngữ tự nhiên theo bối cảnh phim (xưng hô hợp lý: tôi/anh/em/cô/chú...), KHÔNG dịch word-by-word cứng nhắc.\n"
        "2. Ngắn gọn, súc tích: số từ tiếng Việt PHẢI <= `max_words` để kịp khớp thời lượng `duration_sec` khi đọc lồng tiếng.\n"
        "3. Giữ đúng dấu câu tự nhiên để TTS ngắt nghỉ có cảm xúc.\n"
        '4. Trả về ĐÚNG JSON theo mẫu: {"translations": [{"id": 1, "text_vi": "..."}]}.\n\n'
        f"Dữ liệu đầu vào:\n{json.dumps(payload, ensure_ascii=False, indent=2)}"
    )


def _http_post_json(url: str, payload: dict[str, Any], headers: dict[str, str], timeout: int = 45) -> dict[str, Any]:
    """Minimal stdlib HTTP JSON POST helper so OpenAI/Gemini/Ollama require zero extra SDK bloat."""
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


class BaseTranslator(ABC):
    """Abstract translator interface for pluggable LLM or local backends."""

    name: str = "base"

    @abstractmethod
    def translate_batch(self, batch: list[dict[str, Any]], source_lang: str = "auto") -> dict[int, str]:
        """Return mapping {segment_id: translated_vietnamese_text}."""


class GeminiTranslator(BaseTranslator):
    """Google Gemini AI Studio REST translator with automatic model rotation on 429/503."""

    name = "gemini"
    FALLBACK_MODELS = ("gemini-3-flash-preview", "gemini-2.5-flash", "gemini-2.5-flash-lite")

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self.api_key = (api_key or os.getenv("GEMINI_API_KEY") or "").strip()
        self.model = (model or os.getenv("GEMINI_MODEL") or "gemini-3-flash-preview").strip()
        if not self.api_key:
            raise ValueError("Missing GEMINI_API_KEY")

    def translate_batch(self, batch: list[dict[str, Any]], source_lang: str = "auto") -> dict[int, str]:
        candidates = list(dict.fromkeys([self.model, *self.FALLBACK_MODELS]))
        body = {
            "contents": [{"parts": [{"text": _build_translation_prompt(batch, source_lang)}]}],
            "generationConfig": {
                "temperature": 0.25,
                "responseMimeType": "application/json",
            },
        }
        last_err: Exception | None = None
        for model_id in candidates:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent?key={self.api_key}"
            try:
                res = _http_post_json(url, body, headers={}, timeout=25)
                raw_text = res["candidates"][0]["content"]["parts"][0]["text"]
                parsed = _extract_json_payload(raw_text)
                out = {int(row["id"]): str(row["text_vi"]).strip() for row in parsed.get("translations", []) if row.get("text_vi")}
                if out:
                    return out
            except Exception as err:
                last_err = err
                continue
        raise RuntimeError(f"Gemini models exhausted ({last_err})")


class OpenAITranslator(BaseTranslator):
    """OpenAI-compatible Chat Completions REST translator (works for OpenAI, Groq, vLLM, LMStudio)."""

    name = "openai"

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        base_url: str | None = None,
        provider_name: str = "openai",
    ) -> None:
        self.name = provider_name
        self.api_key = (api_key or os.getenv("OPENAI_API_KEY") or "").strip()
        self.model = (model or os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip()
        self.base_url = (base_url or os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        if not self.api_key:
            raise ValueError(f"Missing API key for {provider_name}")

    def translate_batch(self, batch: list[dict[str, Any]], source_lang: str = "auto") -> dict[int, str]:
        url = f"{self.base_url}/chat/completions"
        body = {
            "model": self.model,
            "temperature": 0.25,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": "You output only valid JSON objects matching the requested schema."},
                {"role": "user", "content": _build_translation_prompt(batch, source_lang)},
            ],
        }
        res = _http_post_json(url, body, headers={"Authorization": f"Bearer {self.api_key}"}, timeout=25)
        raw_text = res["choices"][0]["message"]["content"]
        parsed = _extract_json_payload(raw_text)
        return {int(row["id"]): str(row["text_vi"]).strip() for row in parsed.get("translations", []) if row.get("text_vi")}


class OllamaTranslator(BaseTranslator):
    """Local Ollama REST translator (offline zero-cost LLM)."""

    name = "ollama"

    def __init__(self, base_url: str | None = None, model: str | None = None) -> None:
        self.base_url = (base_url or os.getenv("OLLAMA_BASE_URL") or "http://localhost:11434").rstrip("/")
        self.model = (model or os.getenv("OLLAMA_MODEL") or "qwen2.5:7b").strip()

    @classmethod
    def is_running(cls, base_url: str = "http://localhost:11434") -> bool:
        try:
            with urllib.request.urlopen(f"{base_url.rstrip('/')}/api/tags", timeout=1.5) as r:
                return r.status == 200
        except Exception:
            return False

    def translate_batch(self, batch: list[dict[str, Any]], source_lang: str = "auto") -> dict[int, str]:
        url = f"{self.base_url}/api/chat"
        body = {
            "model": self.model,
            "stream": False,
            "format": "json",
            "options": {"temperature": 0.25},
            "messages": [{"role": "user", "content": _build_translation_prompt(batch, source_lang)}],
        }
        res = _http_post_json(url, body, headers={}, timeout=90)
        raw_text = res["message"]["content"]
        parsed = _extract_json_payload(raw_text)
        return {int(row["id"]): str(row["text_vi"]).strip() for row in parsed.get("translations", []) if row.get("text_vi")}


class GoogleWebFallbackTranslator(BaseTranslator):
    """Zero-key fallback translator using Google GTX JSON endpoint then deep_translator."""

    name = "google-free"

    @staticmethod
    def _gtx_translate(text: str, src: str) -> str:
        import urllib.parse

        q = urllib.parse.quote(text)
        url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl={src}&tl=vi&dt=t&q={q}"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return "".join(part[0] for part in (data[0] or []) if part and part[0]).strip()

    def translate_batch(self, batch: list[dict[str, Any]], source_lang: str = "auto") -> dict[int, str]:
        src = "auto" if not source_lang or source_lang == "auto" else source_lang.split("-")[0]
        out: dict[int, str] = {}
        dt = None
        for seg in batch:
            src_txt = seg["text"].strip()
            if src == "vi":
                out[int(seg["id"])] = src_txt
                continue
            vi = ""
            try:
                vi = self._gtx_translate(src_txt, src)
            except Exception:
                pass
            if not vi:
                try:
                    if dt is None:
                        from deep_translator import GoogleTranslator

                        dt = GoogleTranslator(source=src, target="vi")
                    vi = (dt.translate(src_txt) or "").strip()
                except Exception:
                    vi = ""
            out[int(seg["id"])] = vi or src_txt
        return out


def _make_groq_translator(model_override: str | None = None) -> OpenAITranslator:
    return OpenAITranslator(
        api_key=os.getenv("GROQ_API_KEY"),
        model=model_override or os.getenv("GROQ_CHAT_MODEL") or "llama-3.3-70b-versatile",
        base_url="https://api.groq.com/openai/v1",
        provider_name="groq",
    )


def resolve_translator(provider: str = "auto", model_override: str | None = None) -> BaseTranslator:
    """Select translator backend by explicit flag or automatic priority (Gemini -> OpenAI -> Groq -> Ollama -> Free)."""
    pref = (provider or "auto").strip().lower()
    if pref == "gemini":
        return GeminiTranslator(model=model_override)
    if pref == "openai":
        return OpenAITranslator(model=model_override)
    if pref == "groq":
        return _make_groq_translator(model_override=model_override)
    if pref == "ollama":
        return OllamaTranslator(model=model_override)
    if pref == "google":
        return GoogleWebFallbackTranslator()

    if (os.getenv("GEMINI_API_KEY") or "").strip():
        return GeminiTranslator(model=model_override)
    if (os.getenv("OPENAI_API_KEY") or "").strip():
        return OpenAITranslator(model=model_override)
    if (os.getenv("GROQ_API_KEY") or "").strip():
        return _make_groq_translator(model_override=model_override)
    ollama_url = (os.getenv("OLLAMA_BASE_URL") or "http://localhost:11434").strip()
    if OllamaTranslator.is_running(ollama_url):
        return OllamaTranslator(base_url=ollama_url, model=model_override)
    return GoogleWebFallbackTranslator()


def _tighten_concise_vietnamese(text_vi: str, max_words: int) -> str:
    """Remove redundant filler words gently if translation significantly exceeds speaking budget."""
    words = text_vi.split()
    if len(words) <= int(max_words * 1.35):
        return text_vi.strip()

    condensed = re.sub(r"\b(một cách|thực sự là|có vẻ như rằng|những điều mà)\b", "", text_vi, flags=re.IGNORECASE)
    condensed = re.sub(r"\s{2,}", " ", condensed).strip(" ,")
    return condensed or text_vi.strip()


def run_step3(
    segments_json: Path = DEFAULT_WORK_DIR / "segments.json",
    output_json: Path | None = None,
    provider: str = "auto",
    model_name: str | None = None,
    batch_size: int = 20,
    translator: BaseTranslator | None = None,
) -> list[dict[str, Any]]:
    """Translate segments in batches and update text_vi + target_duration in segments.json."""
    configure_runtime_env()
    seg_p = Path(segments_json)
    out_p = Path(output_json) if output_json else seg_p
    segments = load_segments(seg_p)
    if not segments:
        save_segments(out_p, [])
        return []

    backend = translator or resolve_translator(provider=provider, model_override=model_name)
    fallback_chain: list[BaseTranslator] = [backend]
    if provider == "auto":
        if backend.name != "openai" and (os.getenv("OPENAI_API_KEY") or "").strip():
            fallback_chain.append(OpenAITranslator())
        if backend.name != "groq" and (os.getenv("GROQ_API_KEY") or "").strip():
            fallback_chain.append(_make_groq_translator())
        if backend.name != "ollama" and OllamaTranslator.is_running():
            fallback_chain.append(OllamaTranslator())
        if backend.name != "google-free":
            fallback_chain.append(GoogleWebFallbackTranslator())

    source_lang = str(segments[0].get("language") or "auto")
    print(f"[Step 3] Translating {len(segments)} segments via '{backend.name}' (src={source_lang})...", flush=True)

    active_provider_name = backend.name
    translated_map: dict[int, str] = {}
    for st in range(0, len(segments), max(1, batch_size)):
        batch = segments[st : st + batch_size]
        batch_res: dict[int, str] = {}
        for cand in fallback_chain:
            try:
                batch_res = cand.translate_batch(batch, source_lang=source_lang)
                if batch_res:
                    active_provider_name = cand.name
                    break
            except Exception as err:
                print(f"[WARN] Provider '{cand.name}' failed ({err}), trying next fallback...", flush=True)
        translated_map.update(batch_res)

    for seg in segments:
        seg_id = int(seg["id"])
        dur = round(max(0.25, float(seg["end"]) - float(seg["start"])), 3)
        raw_vi = translated_map.get(seg_id) or str(seg.get("text_vi") or seg["text"])
        seg["text_vi"] = _tighten_concise_vietnamese(raw_vi, compute_word_budget(dur))
        seg["target_duration"] = dur
        seg["translator"] = active_provider_name

    save_segments(out_p, segments)
    print(f"[Step 3] Saved Vietnamese translations -> {out_p}", flush=True)
    return segments


def main() -> None:
    parser = argparse.ArgumentParser(description="Step 3: Translate segments.json to concise Vietnamese.")
    parser.add_argument("--input", type=Path, default=DEFAULT_WORK_DIR / "segments.json", help="Input segments.json")
    parser.add_argument("--output", type=Path, default=None, help="Output JSON (defaults to updating input file)")
    parser.add_argument(
        "--provider",
        type=str,
        default="auto",
        choices=["auto", "gemini", "openai", "groq", "ollama", "google"],
        help="Translation provider backend",
    )
    parser.add_argument("--model", type=str, default=None, help="Optional model name override for LLM backend")
    parser.add_argument("--batch-size", type=int, default=20, help="Segments per API call batch")
    args = parser.parse_args()
    run_step3(
        segments_json=args.input,
        output_json=args.output,
        provider=args.provider,
        model_name=args.model,
        batch_size=args.batch_size,
    )


if __name__ == "__main__":
    main()
