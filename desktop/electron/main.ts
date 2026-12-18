import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  safeStorage,
  shell,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import { ChildProcess, execFile, spawn } from 'child_process';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import { promisify } from 'util';

// Đăng ký giao thức stream video cục bộ zoren-media:// hỗ trợ tua nhanh (Range 206)
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'zoren-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

const execFileAsync = promisify(execFile);

function resolveBinaryPath(rawPath: string): string {
  // Khi đóng gói Electron ASAR, binary được giải nén vào app.asar.unpacked
  return rawPath.replace('app.asar', 'app.asar.unpacked');
}

function getFfmpegPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const bin: string = require('ffmpeg-static');
  return resolveBinaryPath(bin);
}

function getFfprobePath(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const bin: string = require('ffprobe-static').path;
  return resolveBinaryPath(bin);
}

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

function sanitizeFileName(raw: string): string {
  return (
    raw
      .replace(/[<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'zoren_video'
  );
}

const APP_PROTOCOL = 'zoren';
let mainWindow: BrowserWindow | null = null;
let activeFfmpegProcess: ChildProcess | null = null;
let processingCancelled = false;
let localMediaPort = 0;
const localMediaToken = crypto.randomBytes(16).toString('hex');

function startLocalMediaServer(): void {
  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (
        reqUrl.pathname !== '/media' ||
        reqUrl.searchParams.get('token') !== localMediaToken
      ) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const filePath = reqUrl.searchParams.get('path') || '';
      if (!filePath || !fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      if (!['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'].includes(ext)) {
        res.writeHead(403);
        res.end('Unsupported media');
        return;
      }

      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const mimeType =
        ext === '.webm'
          ? 'video/webm'
          : ext === '.mov'
            ? 'video/quicktime'
            : 'video/mp4';

      const range = req.headers.range;
      if (range) {
        const match = range.match(/bytes=(\d*)-(\d*)/);
        const start = match && match[1] ? parseInt(match[1], 10) : 0;
        const end =
          match && match[2] ? Math.min(fileSize - 1, parseInt(match[2], 10)) : fileSize - 1;

        if (start >= fileSize || start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
          res.end();
          return;
        }

        const chunkSize = end - start + 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkSize,
          'Content-Type': mimeType,
          'Cache-Control': 'no-cache',
        });

        const stream = fs.createReadStream(filePath, { start, end });
        stream.on('error', () => {
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
        req.on('close', () => stream.destroy());
        stream.pipe(res);
      } else {
        res.writeHead(200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': fileSize,
          'Content-Type': mimeType,
          'Cache-Control': 'no-cache',
        });
        const stream = fs.createReadStream(filePath);
        stream.on('error', () => {
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
        req.on('close', () => stream.destroy());
        stream.pipe(res);
      }
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  server.listen(0, '127.0.0.1', () => {
    const addr = server.address();
    if (addr && typeof addr === 'object') {
      localMediaPort = addr.port;
    }
  });
}

interface FfmpegProgressEvent {
  phase: 'extract-audio' | 'tts-dubbing' | 'render-video';
  percent: number;
  currentTimeSec: number;
  totalDurationSec: number;
  frame?: number;
  fps?: number;
  speed?: string;
  sizeText?: string;
  message: string;
}

const CLOUD_TTS_VOICES: Record<string, { female: string; male: string }> = {
  vi: { female: 'vi-VN-HoaiMyNeural', male: 'vi-VN-NamMinhNeural' },
  en: { female: 'en-US-AriaNeural', male: 'en-US-GuyNeural' },
  ja: { female: 'ja-JP-NanamiNeural', male: 'ja-JP-KeitaNeural' },
  ko: { female: 'ko-KR-SunHiNeural', male: 'ko-KR-InJoonNeural' },
  zh: { female: 'zh-CN-XiaoxiaoNeural', male: 'zh-CN-YunxiNeural' },
};

function decodeAudioBufferToPcm24k(
  ffmpegBin: string,
  mp3Buffer: Buffer,
  atempo?: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0'];
    if (atempo && Math.abs(atempo - 1) > 0.025 && atempo >= 0.85 && atempo <= 1.5) {
      args.push('-filter:a', `atempo=${atempo.toFixed(3)}`);
    }
    args.push('-f', 's16le', '-ar', '24000', '-ac', '1', 'pipe:1');
    const child = spawn(ffmpegBin, args, { windowsHide: true });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`FFmpeg PCM decode exited with ${code}`));
    });
    child.stdin.end(mp3Buffer);
  });
}

function trimAndNormalizePcm24k(pcmBuf: Buffer, emotion?: string): Float32Array {
  const total = Math.floor(pcmBuf.length / 2);
  if (total === 0) return new Float32Array(0);

  const raw = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    raw[i] = pcmBuf.readInt16LE(i * 2) / 32768;
  }

  // 1. Cắt bỏ khoảng lặng thừa ở đầu & cuối mỗi câu TTS — giữ ngưỡng thấp (0.0035) và đuôi dài 110ms
  // để KHÔNG BAO GIỜ cắt mất âm cuối mềm của tiếng Việt (nh, ng, m, nguyên âm cuối)
  const silenceThreshold = 0.0035;
  let startIdx = 0;
  while (startIdx < total && Math.abs(raw[startIdx]) < silenceThreshold) {
    startIdx++;
  }
  let endIdx = total - 1;
  while (endIdx > startIdx && Math.abs(raw[endIdx]) < silenceThreshold) {
    endIdx--;
  }
  if (endIdx <= startIdx) return new Float32Array(0);

  // Giữ đệm đầu 15ms (360 samples) và đệm đuôi 110ms (2640 samples) để kết câu trọn vẹn, tự nhiên
  const leadPad = 360;
  const tailPad = 2640;
  const s = Math.max(0, startIdx - leadPad);
  const e = Math.min(total, endIdx + tailPad + 1);
  const trimmed = raw.slice(s, e);

  // 2. Chuẩn hóa âm lượng êm tai kèm sắc thái động lực nhẹ theo cảm xúc (không gây méo tiếng)
  let targetRms = 0.155;
  if (emotion === 'angry' || emotion === 'urgent') {
    targetRms = 0.182; // dứt khoát, nhấn mạnh rõ hơn
  } else if (emotion === 'happy') {
    targetRms = 0.168; // tươi sáng, hào hứng
  } else if (emotion === 'sad') {
    targetRms = 0.142; // mềm mại, sâu lắng
  } else if (emotion === 'whisper') {
    targetRms = 0.128; // thì thầm dịu nhẹ
  }

  let sumSq = 0;
  for (let i = 0; i < trimmed.length; i++) {
    sumSq += trimmed[i] * trimmed[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, trimmed.length));
  if (rms > 0.002) {
    const gain = Math.min(2.4, Math.max(0.5, targetRms / rms));
    for (let i = 0; i < trimmed.length; i++) {
      trimmed[i] = Math.max(-0.9, Math.min(0.9, trimmed[i] * gain));
    }
  }

  // 3. Micro fade-in / fade-out 10ms (240 samples) chống tiếng "tách/pop" khi nối câu
  const fadeLen = Math.min(240, Math.floor(trimmed.length / 4));
  for (let i = 0; i < fadeLen; i++) {
    const w = i / fadeLen;
    trimmed[i] *= w;
    trimmed[trimmed.length - 1 - i] *= w;
  }

  return trimmed;
}

function writeMonoWav24k(filePath: string, floatSamples: Float32Array): void {
  const sampleRate = 24000;
  const numSamples = floatSamples.length;
  const dataSize = numSamples * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // Mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  header.writeUInt16LE(2, 32); // Block align
  header.writeUInt16LE(16, 34); // Bits per sample
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  const pcm = Buffer.allocUnsafe(dataSize);
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, floatSamples[i]));
    pcm.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }
  fs.writeFileSync(filePath, Buffer.concat([header, pcm]));
}

function resolveVoiceAndProsody(
  targetLang: string,
  voiceMode: 'auto' | 'female' | 'male',
  speaker?: string,
  emotion?: string,
  slotDurationSec?: number,
  textLength?: number
): { voiceName: string; rate: string; pitch: string; volume: string } {
  const langVoices = CLOUD_TTS_VOICES[targetLang] || CLOUD_TTS_VOICES.vi;

  // 1. Chọn đúng 1 cặp giọng Nam / Nữ chuẩn đồng bộ theo giới tính nhân vật đang nói
  let isMale = voiceMode === 'male';
  if (voiceMode === 'auto') {
    isMale = speaker === 'male_young' || speaker === 'male_elder';
  }
  const voiceName = isMale ? langVoices.male : langVoices.female;

  // 2. Giữ chất giọng tự nhiên gốc của mô hình Neural (KHÔNG bẻ cao độ hay tua nhanh gây gắt tai)
  let pitchHz = 0;
  let ratePct = 0;

  // Nhịp cảm xúc cực nhẹ để giọng đọc mềm mại, thoải mái cho người xem
  if (emotion === 'urgent' || emotion === 'angry') {
    ratePct = 4;
  } else if (emotion === 'sad' || emotion === 'whisper') {
    ratePct = -3;
  }

  // Đẩy nhẹ tốc độ tối đa +10% nếu câu dịch dài hơn khung thời gian (giữ giọng hoàn toàn tự nhiên)
  if (slotDurationSec && slotDurationSec > 0.4 && textLength && textLength > 14) {
    const estNaturalSec = textLength / 14.5;
    if (estNaturalSec > slotDurationSec * 1.15) {
      const neededBoost = Math.min(10, Math.round(((estNaturalSec / slotDurationSec) - 1) * 28));
      ratePct += neededBoost;
    }
  }

  const clampedPitch = Math.max(-2, Math.min(2, pitchHz));
  const clampedRate = Math.max(-5, Math.min(12, ratePct));

  return {
    voiceName,
    pitch: `${clampedPitch >= 0 ? '+' : ''}${clampedPitch}Hz`,
    rate: `${clampedRate >= 0 ? '+' : ''}${clampedRate}%`,
    volume: '+0%',
  };
}

async function synthesizeEdgeLineWithRetry(
  cleanText: string,
  profile: { voiceName: string; rate: string; pitch: string; volume: string },
  maxRetries = 5,
  targetLang = 'vi'
): Promise<Buffer | null> {
  // Lọc sạch ký tự phá vỡ XML SSML (&, <, >, emoji) — đây là nguyên nhân khiến msedge-tts đóng stream ngang
  const speakable = cleanText
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/&/g, targetLang === 'vi' ? ' và ' : ' and ')
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!speakable || !/[\p{L}\p{N}]/u.test(speakable)) {
    return null;
  }

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const tts = new MsEdgeTTS();
    const mp3Chunks: Buffer[] = [];
    let timer: NodeJS.Timeout | null = null;
    try {
      const buf = await Promise.race<Buffer | null>([
        (async () => {
          await tts.setMetadata(
            profile.voiceName,
            OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
          );
          // KHÔNG truyền { rate, pitch, volume } vì thẻ <prosody> trong msedge-tts v2.1.1 làm Microsoft ngắt kết nối 70% câu!
          // Gọi toStream(speakable) thuần cho chất giọng tự nhiên nhất và tỷ lệ thành công ~100%
          const { audioStream } = tts.toStream(speakable);
          for await (const chunk of audioStream) {
            mp3Chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const combined = Buffer.concat(mp3Chunks);
          return combined.length > 256 ? combined : null;
        })(),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            try {
              tts.close();
            } catch {
              // ignore
            }
            resolve(null);
          }, 8_000);
        }),
      ]);
      if (buf && buf.length > 256) {
        return buf;
      }
    } catch {
      // Nếu stream đã nhận được phần lớn âm thanh trước khi đóng -> giữ lại nếu đủ lớn
      const partial = Buffer.concat(mp3Chunks);
      if (partial.length > 2048) {
        return partial;
      }
    } finally {
      if (timer) clearTimeout(timer);
      try {
        tts.close();
      } catch {
        // ignore
      }
    }
    if (attempt < maxRetries - 1) {
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }

  // Lưới an toàn cuối cùng (Google Translate TTS): đảm bảo KHÔNG BAO GIỜ bỏ trống bất kỳ câu nào
  try {
    const gTtsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(targetLang)}&q=${encodeURIComponent(speakable.slice(0, 190))}`;
    const resp = await fetch(gTtsUrl, {
      headers: { 'User-Agent': CHROME_DESKTOP_UA },
      signal: AbortSignal.timeout(8_000),
    });
    if (resp.ok) {
      const ab = await resp.arrayBuffer();
      const gBuf = Buffer.from(ab);
      if (gBuf.length > 256) return gBuf;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Giải mã 1 lần duy nhất toàn bộ luồng âm thanh gốc của video ra PCM 16kHz Mono Int16
 * để cắt nhanh đoạn giọng mẫu (reference_audio 2.5–6.5s) cho từng nhân vật (Kiểu A — Zero-Shot Cross-Lingual Cloning)
 * mà không cần gọi FFmpeg lặp lại hàng trăm lần.
 */
function extractOriginalVideoPcm16k(ffmpegBin: string, videoPath: string): Promise<Int16Array | null> {
  return new Promise((resolve) => {
    if (!videoPath || !fs.existsSync(videoPath)) {
      resolve(null);
      return;
    }
    const chunks: Buffer[] = [];
    const child = spawn(
      ffmpegBin,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        videoPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        's16le',
        'pipe:1',
      ],
      { windowsHide: true }
    );
    let totalBytes = 0;
    const MAX_BYTES = 16000 * 2 * 3600 * 2; // giới hạn tối đa 2 giờ âm thanh (~230 MB RAM)
    child.stdout.on('data', (d: Buffer) => {
      if (totalBytes < MAX_BYTES) {
        chunks.push(d);
        totalBytes += d.length;
      }
    });
    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      if (code !== 0 || totalBytes < 16000) {
        resolve(null);
        return;
      }
      const raw = Buffer.concat(chunks);
      const sampleCount = Math.floor(raw.length / 2);
      const pcm = new Int16Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        pcm[i] = raw.readInt16LE(i * 2);
      }
      resolve(pcm);
    });
  });
}

/**
 * Cắt nhanh đoạn WAV 16kHz Mono (2.5s – 6.5s) của đúng nhân vật đang nói tại [startSec..endSec]
 * để gửi làm reference_audio cho Fish Audio S3 Pro (Kiểu A).
 */
function sliceReferenceWavBase64(
  pcm16k: Int16Array | null,
  startSec: number,
  endSec: number
): string | null {
  if (!pcm16k || pcm16k.length < 16000) return null;
  const sr = 16000;
  let s0 = Math.max(0, Math.floor(Math.max(0, startSec - 0.15) * sr));
  let s1 = Math.min(pcm16k.length, Math.ceil(Math.max(startSec + 0.5, endSec + 0.15) * sr));

  // Nếu câu ngắn < 2.2s, mở rộng nhẹ sang hai bên; tối đa 4.0s để giảm ~40% dung lượng tải lên mà vẫn giữ đủ chất giọng & cảm xúc
  const minSamples = Math.floor(2.2 * sr);
  const maxSamples = Math.floor(4.0 * sr);
  if (s1 - s0 < minSamples) {
    const pad = Math.floor((minSamples - (s1 - s0)) / 2);
    s0 = Math.max(0, s0 - pad);
    s1 = Math.min(pcm16k.length, s0 + minSamples);
  }
  if (s1 - s0 > maxSamples) {
    s1 = s0 + maxSamples;
  }
  const len = s1 - s0;
  if (len < Math.floor(1.0 * sr)) return null;

  // Kiểm tra RMS để tránh gửi đoạn im lặng làm giọng mẫu
  let sumSq = 0;
  for (let i = s0; i < s1; i++) {
    const v = pcm16k[i] / 32768;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / len);
  if (rms < 0.012) return null;

  const dataBytes = len * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // Mono
  wav.writeUInt32LE(sr, 24);
  wav.writeUInt32LE(sr * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < len; i++) {
    wav.writeInt16LE(pcm16k[s0 + i], 44 + i * 2);
  }
  return wav.toString('base64');
}

interface SubtitleSegInput {
  id: number;
  start: number;
  end: number;
  originalText?: string;
  translatedText: string;
  speaker?: string;
  emotion?: string;
}

interface PlacedSubtitleSeg {
  start: number;
  end: number;
  text: string;
}

/**
 * Tự động tách các đoạn thoại quá dài (khi Whisper gộp 5-8 câu vào 1 segment duy nhất)
 * thành từng câu ngắn độc lập (tối đa 1-2 dòng, <= 58 ký tự) để:
 * 1. Không bao giờ hiện 1 mảng chữ 4-5 dòng che màn hình.
 * 2. Mỗi câu ngắn được Fish Audio đọc ổn định giọng & dứt câu tròn trịa.
 */
function splitLongSegments(segments: SubtitleSegInput[]): SubtitleSegInput[] {
  const result: SubtitleSegInput[] = [];
  let nextId = 1;

  for (const seg of segments || []) {
    const rawText = String(seg.translatedText || '').replace(/\s+/g, ' ').trim();
    if (!rawText) continue;

    const segStart = Math.max(0, Number(seg.start || 0));
    const segEnd = Math.max(segStart + 0.4, Number(seg.end || segStart + 1.5));
    const segDur = segEnd - segStart;

    // 1. Tách theo dấu kết thúc câu (. ! ? 。 ！ ？)
    const sentenceParts = rawText
      .split(/(?<=[.!?。！？])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    // 2. Nếu 1 câu đơn vẫn quá dài (> 58 ký tự), tách tiếp theo dấu phẩy hoặc theo cụm từ (<= 11 từ)
    const finalChunks: string[] = [];
    for (const part of sentenceParts) {
      if (part.length <= 58) {
        finalChunks.push(part);
        continue;
      }
      const clauseParts = part
        .split(/(?<=[,;:])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const cl of clauseParts) {
        if (cl.length <= 58) {
          finalChunks.push(cl);
        } else {
          const words = cl.split(/\s+/).filter(Boolean);
          let buf: string[] = [];
          for (const w of words) {
            if (buf.length > 0 && (buf.join(' ').length + w.length + 1 > 52 || buf.length >= 10)) {
              finalChunks.push(buf.join(' '));
              buf = [w];
            } else {
              buf.push(w);
            }
          }
          if (buf.length > 0) finalChunks.push(buf.join(' '));
        }
      }
    }

    if (finalChunks.length <= 1) {
      result.push({ ...seg, id: nextId++, start: segStart, end: segEnd, translatedText: rawText });
      continue;
    }

    // Phân bổ lại mốc thời gian theo tỷ trọng độ dài ký tự
    const totalChars = finalChunks.reduce((acc, c) => acc + Math.max(1, c.length), 0);
    let cursor = segStart;
    for (let i = 0; i < finalChunks.length; i++) {
      const chunk = finalChunks[i];
      const weight = Math.max(1, chunk.length) / totalChars;
      const chunkEnd = i === finalChunks.length - 1 ? segEnd : Math.min(segEnd, cursor + segDur * weight);
      result.push({
        ...seg,
        id: nextId++,
        start: cursor,
        end: Math.max(cursor + 0.35, chunkEnd),
        translatedText: chunk,
      });
      cursor = chunkEnd;
    }
  }

  return result;
}

function formatAssTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.min(99, Math.floor((safe - Math.floor(safe)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

/**
 * Tạo tệp phụ đề .ASS hiệu ứng hiện LẦN LƯỢT TỪNG CHỮ TỪ TRÁI QUA PHẢI
 * khớp chính xác theo thời điểm thực tế nhân vật nói từng câu (hết câu chuyển sang câu tiếp).
 * Ví dụ: "Bạn" -> "Bạn đi" -> "Bạn đi đâu" -> "Bạn đi đâu đó"
 */
function writeProgressiveWordByWordAss(placedSegments: PlacedSubtitleSeg[], assPath: string): void {
  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1280',
    'PlayResY: 720',
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: ZorenWord,Arial,36,&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3.2,1.2,2,48,48,78,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const dialogues: string[] = [];
  const sorted = (placedSegments || [])
    .filter((s) => s.text && s.text.trim().length > 0 && s.end > s.start)
    .slice()
    .sort((a, b) => a.start - b.start);

  for (let i = 0; i < sorted.length; i++) {
    const seg = sorted[i];
    const nextSeg = i + 1 < sorted.length ? sorted[i + 1] : null;
    const startSec = Math.max(0, seg.start);
    let endSec = Math.max(startSec + 0.25, seg.end);
    if (nextSeg && endSec > nextSeg.start - 0.02) {
      endSec = Math.max(startSec + 0.18, nextSeg.start - 0.02);
    }

    const words = seg.text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (words.length === 0) continue;

    // Chia thời gian cho từng từ theo tỷ trọng độ dài ký tự (+ nhịp nghỉ nhẹ ở dấu phẩy)
    const weights = words.map((w) => {
      let wt = Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length);
      if (/[,;:]$/.test(w)) wt += 2.2;
      if (/[.!?]$/.test(w)) wt += 1.5;
      return wt;
    });
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const dur = endSec - startSec;

    let t = startSec;
    for (let wi = 0; wi < words.length; wi++) {
      const wEnd = wi === words.length - 1 ? endSec : Math.min(endSec, t + (dur * weights[wi]) / totalWeight);
      if (wEnd > t + 0.01) {
        const progressiveText = escapeAssText(words.slice(0, wi + 1).join(' '));
        dialogues.push(
          `Dialogue: 0,${formatAssTime(t)},${formatAssTime(wEnd)},ZorenWord,,0,0,0,,${progressiveText}`
        );
      }
      t = wEnd;
    }
  }

  fs.writeFileSync(assPath, [...header, ...dialogues, ''].join('\r\n'), 'utf-8');
}

async function synthesizeCloudTtsTrack(
  ffmpegBin: string,
  segments: SubtitleSegInput[],
  targetLang: string,
  voiceGender: 'auto' | 'female' | 'male',
  totalDurationSec: number,
  outWavPath: string,
  cloudApi?: { apiBaseUrl?: string; authToken?: string; jobToken?: string },
  sourceVideoPath?: string
): Promise<{ count: number; placedSegments: PlacedSubtitleSeg[] }> {
  // Sắp xếp nghiêm ngặt theo mốc thời gian tăng dần để chống đè tiếng giữa các dòng
  const validSegments = (segments || [])
    .filter((s) => s.translatedText && s.translatedText.trim().length > 0)
    .slice()
    .sort((a, b) => Number(a.start || 0) - Number(b.start || 0));
  if (validSegments.length === 0) return { count: 0, placedSegments: [] };

  const sampleRate = 24000;
  const maxEnd = Math.max(
    totalDurationSec + 12,
    ...validSegments.map((s) => Number(s.end || 0) + 12)
  );
  const timeline = new Float32Array(Math.ceil(maxEnd * sampleRate));

  // Luôn ưu tiên Cloud TTS (Fish Audio S3 Pro Kiểu A — nhân bản giọng & cảm xúc nhân vật gốc) cho mọi độ dài video!
  let cloudTtsActive = Boolean(
    cloudApi?.apiBaseUrl && cloudApi?.authToken && cloudApi?.jobToken
  );

  // Giải mã âm thanh gốc 1 lần để cắt nhanh reference_audio cho từng nhân vật (Kiểu A)
  const sourcePcm16k =
    cloudTtsActive && sourceVideoPath
      ? await extractOriginalVideoPcm16k(ffmpegBin, sourceVideoPath)
      : null;

  let completed = 0;
  let synthesizedCount = 0;
  let fishAudioUsedCount = 0;
  let fishClonedCount = 0;
  let elevenLabsUsedCount = 0;
  // 6 luồng song song tối ưu tốc độ Fish Audio S3 Pro (kết hợp mp3 64kbps & ref <= 4s tăng tốc ~2x)
  const CONCURRENCY = 6;
  // Bộ nhớ đệm giọng mẫu gần nhất của từng vai để câu ngắn/nhỏ vẫn giữ đúng chất giọng nhân vật
  const speakerRefCache = new Map<string, string>();

  const clips: Array<Float32Array | null> = new Array(validSegments.length).fill(null);

  const synthesizeOneSegment = async (idx: number, allowCloudTts: boolean): Promise<boolean> => {
    const seg = validSegments[idx];
    const nextSeg = idx + 1 < validSegments.length ? validSegments[idx + 1] : null;
    const cleanText = seg.translatedText.replace(/\s+/g, ' ').trim();
    if (!cleanText) return false;

    const ownDur = Math.max(0.5, Number(seg.end || 0) - Number(seg.start || 0));
    const maxWindowSec = nextSeg
      ? Math.max(0.5, Number(nextSeg.start || 0) - Number(seg.start || 0) - 0.05)
      : ownDur + 1.2;

    let mp3Buf: Buffer | null = null;

    if (allowCloudTts && cloudTtsActive && cloudApi?.apiBaseUrl && cloudApi?.authToken) {
      const effectiveSpeaker =
        voiceGender === 'auto'
          ? seg.speaker || 'female_young'
          : voiceGender === 'male'
            ? 'male_young'
            : 'female_young';
      let refAudioBase64 = sliceReferenceWavBase64(
        sourcePcm16k,
        Number(seg.start || 0),
        Number(seg.end || 0)
      );
      if (refAudioBase64) {
        speakerRefCache.set(effectiveSpeaker, refAudioBase64);
      } else {
        refAudioBase64 = speakerRefCache.get(effectiveSpeaker) || null;
      }

      for (let attempt = 0; attempt < 3; attempt++) {
        if (processingCancelled) return false;
        try {
          const resp = await fetch(`${cloudApi.apiBaseUrl}/desktop/ai/tts-line`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cloudApi.authToken}`,
            },
            body: JSON.stringify({
              jobToken: cloudApi.jobToken,
              text: cleanText,
              originalText: seg.originalText || '',
              speaker: effectiveSpeaker,
              emotion: seg.emotion || 'neutral',
              targetLang,
              referenceAudioBase64: refAudioBase64 || undefined,
            }),
            signal: AbortSignal.timeout(22_000),
          });
          if (resp.ok) {
            const json: any = await resp.json().catch(() => ({}));
            const prov = json?.data?.provider;
            if ((prov === 'fish_audio' || prov === 'elevenlabs') && json?.data?.audioBase64) {
              mp3Buf = Buffer.from(json.data.audioBase64, 'base64');
              if (prov === 'fish_audio') {
                fishAudioUsedCount++;
                if (json?.data?.cloned) fishClonedCount++;
              } else {
                elevenLabsUsedCount++;
              }
              break;
            } else if (prov === 'fallback') {
              // Máy chủ chưa cấu hình FISH_AUDIO_API_KEY
              cloudTtsActive = false;
              break;
            }
          } else if (resp.status === 401 || resp.status === 403) {
            cloudTtsActive = false;
            break;
          } else if (resp.status === 429) {
            await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
            continue;
          }
        } catch {
          // retry transient network error
        }
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }

    // Chỉ fallback cục bộ khi máy chủ chưa cấu hình FISH_AUDIO_API_KEY
    if ((!mp3Buf || mp3Buf.length === 0) && !cloudTtsActive) {
      const profile = resolveVoiceAndProsody(
        targetLang,
        voiceGender,
        seg.speaker,
        seg.emotion,
        maxWindowSec,
        cleanText.length
      );
      mp3Buf = await synthesizeEdgeLineWithRetry(cleanText, profile, 5, targetLang);
    }

    if (!mp3Buf || mp3Buf.length === 0) return false;

    try {
      const rawPcm = await decodeAudioBufferToPcm24k(ffmpegBin, mp3Buf);
      let samples = trimAndNormalizePcm24k(rawPcm, seg.emotion);
      const clipSec = samples.length / sampleRate;

      // Chỉ gọi FFmpeg atempo lần 2 khi câu thực sự tràn >15% khung thời gian (nén nhịp nhẹ tối đa 1.22x để kịp khung mà KHÔNG bao giờ cắt cụt chữ cuối!)
      if (clipSec > maxWindowSec * 1.15 && maxWindowSec >= 0.55) {
        const fitRatio = Math.min(1.22, clipSec / (maxWindowSec * 1.04));
        if (fitRatio > 1.04) {
          try {
            const fittedPcm = await decodeAudioBufferToPcm24k(ffmpegBin, mp3Buf, fitRatio);
            const fittedSamples = trimAndNormalizePcm24k(fittedPcm, seg.emotion);
            if (fittedSamples.length > 0) {
              samples = fittedSamples;
            }
          } catch {
            // giữ bản gốc mượt mà nếu atempo lỗi
          }
        }
      }

      if (samples.length > 0) {
        clips[idx] = samples;
        return true;
      }
    } catch {
      // ignore decode error
    }
    return false;
  };

  // Vòng 1: Chạy 3 luồng ổn định (có retry 3 lần/câu)
  for (let i = 0; i < validSegments.length; i += CONCURRENCY) {
    if (processingCancelled) {
      throw new Error('Người dùng đã hủy tiến trình xử lý video.');
    }
    const batchIndices = Array.from(
      { length: Math.min(CONCURRENCY, validSegments.length - i) },
      (_, k) => i + k
    );
    await Promise.all(
      batchIndices.map(async (idx) => {
        const ok = await synthesizeOneSegment(idx, true);
        if (ok) synthesizedCount++;
        completed++;
      })
    );

    const pct = Math.min(95, Math.round((completed / validSegments.length) * 100));
    const providerLabel =
      fishAudioUsedCount > 0
        ? `Fish Audio S3 Pro (Nhân bản giọng & cảm xúc gốc: ${fishClonedCount} câu)`
        : elevenLabsUsedCount > 0
          ? 'ElevenLabs Expressive AI'
          : 'Cloud Voice AI';
    sendProcessProgress({
      phase: 'tts-dubbing',
      percent: pct,
      currentTimeSec: completed,
      totalDurationSec: validSegments.length,
      message: `Đang tổng hợp ${providerLabel}: ${completed} / ${validSegments.length} câu (${pct}%)`,
    });
  }

  // Vòng 2 (Cứu câu bị rớt): Chạy tuần tự có cập nhật tiến độ & giữ nguyên Cloud TTS (không hạ về TTS trình duyệt)
  const missingIndices = clips
    .map((c, idx) => (c === null ? idx : -1))
    .filter((idx) => idx >= 0);
  if (missingIndices.length > 0) {
    let rescued = 0;
    for (let mi = 0; mi < missingIndices.length; mi++) {
      if (processingCancelled) {
        throw new Error('Người dùng đã hủy tiến trình xử lý video.');
      }
      const idx = missingIndices[mi];
      sendProcessProgress({
        phase: 'tts-dubbing',
        percent: Math.min(99, 95 + Math.round(((mi + 1) / missingIndices.length) * 4)),
        currentTimeSec: synthesizedCount,
        totalDurationSec: validSegments.length,
        message: `Đang hoàn thiện bổ sung câu hụt (${mi + 1}/${missingIndices.length})...`,
      });
      await new Promise((r) => setTimeout(r, 300));
      const ok = await synthesizeOneSegment(idx, cloudTtsActive);
      if (ok) {
        synthesizedCount++;
        rescued++;
      }
    }
    if (rescued > 0) {
      sendProcessProgress({
        phase: 'tts-dubbing',
        percent: 99,
        currentTimeSec: synthesizedCount,
        totalDurationSec: validSegments.length,
        message: `Đã bổ sung xong ${rescued}/${missingIndices.length} câu, chuẩn bị ghép âm thanh...`,
      });
    }
  }

  // Bước 2: Ghép tuần tự lên timeline — ĐỌC TRỌN VẸN 100% ÂM CUỐI CÂU, KHÔNG BAO GIỜ CẮT CỤT CHỮ CUỐI
  const minGapSamples = Math.floor(0.14 * sampleRate); // 140ms khoảng thở tự nhiên giữa 2 câu
  let cursorSample = 0;
  const placedSegments: PlacedSubtitleSeg[] = [];

  for (let i = 0; i < validSegments.length; i++) {
    const samples = clips[i];
    if (!samples || samples.length === 0) continue;

    const seg = validSegments[i];
    const idealStart = Math.max(0, Math.floor(Number(seg.start || 0) * sampleRate));

    // Nếu câu trước vừa kết thúc, đợi đủ khoảng thở 140ms rồi mới bắt đầu câu kế tiếp (KHÔNG đẩy đè hay cắt âm cuối!)
    let startSample = idealStart;
    if (cursorSample > 0 && startSample < cursorSample + minGapSamples) {
      startSample = cursorSample + minGapSamples;
    }

    const writeLen = Math.min(samples.length, timeline.length - startSample);
    if (writeLen <= 0) continue;

    for (let k = 0; k < writeLen; k++) {
      timeline[startSample + k] = samples[k];
    }

    placedSegments.push({
      start: startSample / sampleRate,
      end: (startSample + writeLen) / sampleRate,
      text: seg.translatedText.replace(/\s+/g, ' ').trim(),
    });

    cursorSample = startSample + writeLen;
  }

  if (synthesizedCount > 0) {
    // Cắt độ dài WAV đúng bằng max(độ dài video gốc, thời điểm kết thúc câu chót + 0.35s) để không thừa khoảng lặng dài mà vẫn giữ 100% câu chót!
    const exactEndSample = Math.min(
      timeline.length,
      Math.max(Math.ceil(totalDurationSec * sampleRate), cursorSample + Math.floor(0.35 * sampleRate))
    );
    writeMonoWav24k(outWavPath, timeline.subarray(0, exactEndSample));
    sendProcessProgress({
      phase: 'tts-dubbing',
      percent: 100,
      currentTimeSec: validSegments.length,
      totalDurationSec: validSegments.length,
      message: `Hoàn tất tổng hợp ${synthesizedCount}/${validSegments.length} câu giọng lồng tiếng (Trọn câu chót • 0% đè tiếng)`,
    });
  }
  return { count: synthesizedCount, placedSegments };
}

function sendProcessProgress(payload: FfmpegProgressEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('zoren:process-progress', payload);
  }
}

function parseFfmpegTimeToSec(raw: string): number {
  const parts = raw.trim().split(':');
  if (parts.length !== 3) return 0;
  const h = parseFloat(parts[0]) || 0;
  const m = parseFloat(parts[1]) || 0;
  const s = parseFloat(parts[2]) || 0;
  return h * 3600 + m * 60 + s;
}

function formatSecClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function runFfmpegWithProgress(
  ffmpegBin: string,
  args: string[],
  phase: 'extract-audio' | 'render-video',
  totalDurationSec: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin, args, { windowsHide: true });
    activeFfmpegProcess = child;

    const recentStderr: string[] = [];
    let lastEmitAt = 0;
    const safeTotal = Math.max(1, totalDurationSec || 1);

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const lines = text.split(/[\r\n]+/).filter(Boolean);
      for (const line of lines) {
        recentStderr.push(line);
        if (recentStderr.length > 30) recentStderr.shift();

        const timeMatch = line.match(/time=(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/);
        if (timeMatch) {
          const now = Date.now();
          if (now - lastEmitAt < 400) continue;
          lastEmitAt = now;

          const currentTimeSec = parseFfmpegTimeToSec(timeMatch[1]);
          const percent = Math.min(99, Math.max(1, Math.round((currentTimeSec / safeTotal) * 100)));
          const frameMatch = line.match(/frame=\s*(\d+)/);
          const fpsMatch = line.match(/fps=\s*([\d.]+)/);
          const speedMatch = line.match(/speed=\s*([\d.]+x)/);
          const sizeMatch = line.match(/size=\s*(\S+)/);

          const frame = frameMatch ? Number(frameMatch[1]) : undefined;
          const fps = fpsMatch ? Number(fpsMatch[1]) : undefined;
          const speed = speedMatch ? speedMatch[1] : undefined;
          const sizeText = sizeMatch ? sizeMatch[1] : undefined;

          const phaseLabel =
            phase === 'extract-audio'
              ? `Đang tách âm thanh: ${formatSecClock(currentTimeSec)} / ${formatSecClock(safeTotal)}`
              : `Đang mã hóa video: ${formatSecClock(currentTimeSec)} / ${formatSecClock(safeTotal)}`;

          const extras = [
            frame !== undefined ? `Frame ${frame}` : '',
            fps !== undefined && fps > 0 ? `${fps} fps` : '',
            speed ? `Tốc độ ${speed}` : '',
            sizeText ? `Đã ghi ${sizeText}` : '',
          ]
            .filter(Boolean)
            .join(' • ');

          sendProcessProgress({
            phase,
            percent,
            currentTimeSec,
            totalDurationSec: safeTotal,
            frame,
            fps,
            speed,
            sizeText,
            message: extras ? `${phaseLabel} (${extras})` : phaseLabel,
          });
        }
      }
    });

    child.on('error', (err) => {
      if (activeFfmpegProcess === child) activeFfmpegProcess = null;
      reject(err);
    });

    child.on('close', (code, signal) => {
      if (activeFfmpegProcess === child) activeFfmpegProcess = null;
      if (signal === 'SIGKILL' || signal === 'SIGTERM') {
        reject(new Error('Người dùng đã hủy tiến trình xử lý video.'));
        return;
      }
      if (code === 0) {
        sendProcessProgress({
          phase,
          percent: 100,
          currentTimeSec: safeTotal,
          totalDurationSec: safeTotal,
          message:
            phase === 'extract-audio'
              ? 'Đã tách & nén âm thanh hoàn tất (100%)'
              : 'Đã mã hóa & xuất tệp video MP4 hoàn tất (100%)',
        });
        resolve();
      } else {
        const tail = recentStderr.slice(-4).join(' | ');
        reject(new Error(`FFmpeg dừng với mã lỗi ${code}. ${tail}`.trim()));
      }
    });
  });
}

function getSessionFilePath(): string {
  return path.join(app.getPath('userData'), 'zoren-session.bin');
}

function getDefaultExportDir(): string {
  const dir = path.join(app.getPath('documents'), 'ZOREN Studio', 'Exports');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#0b0f19',
    title: 'ZOREN Studio',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function handleDeepLink(rawUrl: string): void {
  if (!rawUrl || !rawUrl.startsWith(`${APP_PROTOCOL}://`)) return;
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.send('zoren:deep-link', rawUrl);
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const deepLinkArg = commandLine.find((arg) =>
      arg.startsWith(`${APP_PROTOCOL}://`)
    );
    if (deepLinkArg) {
      handleDeepLink(deepLinkArg);
    } else if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(APP_PROTOCOL, process.execPath, [
        path.resolve(process.argv[1]),
      ]);
    }
  } else {
    app.setAsDefaultProtocolClient(APP_PROTOCOL);
  }

  app.whenReady().then(() => {
    startLocalMediaServer();
    // Giao thức phát video thành phẩm cục bộ (hỗ trợ Range 206 cho tua video mượt mà)
    protocol.handle('zoren-media', (request) => {
      try {
        const parsedUrl = new URL(request.url);
        const filePath = parsedUrl.searchParams.get('path') || '';
        if (!filePath || !fs.existsSync(filePath)) {
          return new Response('File not found', { status: 404 });
        }
        const ext = path.extname(filePath).toLowerCase();
        if (!['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'].includes(ext)) {
          return new Response('Unsupported media type', { status: 403 });
        }

        const stat = fs.statSync(filePath);
        const fileSize = stat.size;
        const mimeType =
          ext === '.webm'
            ? 'video/webm'
            : ext === '.mov'
              ? 'video/quicktime'
              : 'video/mp4';

        const rangeHeader = request.headers.get('range');
        if (rangeHeader) {
          const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
          if (match) {
            const start = Math.min(fileSize - 1, parseInt(match[1], 10));
            const end = match[2]
              ? Math.min(fileSize - 1, parseInt(match[2], 10))
              : Math.min(fileSize - 1, start + 4 * 1024 * 1024 - 1);
            const chunkSize = end - start + 1;
            const nodeStream = fs.createReadStream(filePath, { start, end });
            const webStream = Readable.toWeb(nodeStream) as ReadableStream;
            return new Response(webStream, {
              status: 206,
              headers: {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': String(chunkSize),
                'Content-Type': mimeType,
              },
            });
          }
        }

        const nodeStream = fs.createReadStream(filePath);
        const webStream = Readable.toWeb(nodeStream) as ReadableStream;
        return new Response(webStream, {
          status: 200,
          headers: {
            'Accept-Ranges': 'bytes',
            'Content-Length': String(fileSize),
            'Content-Type': mimeType,
          },
        });
      } catch {
        return new Response('Stream error', { status: 500 });
      }
    });

    createWindow();
    setupAutoUpdater();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

// ============================================================================
// IN-APP AUTO-UPDATER (electron-updater + GitHub Releases)
// ============================================================================

function sendUpdateStatus(payload: {
  status: 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('zoren:update-status', payload);
  }
}

function setupAutoUpdater(): void {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // Tắt tải chênh lệch (.blockmap) vì app Windows chưa ký số dễ kẹt/lỗi checksum -> tải trực tiếp 1 luồng ổn định
  (autoUpdater as any).disableDifferentialDownload = true;

  let isBusyUpdating = false;
  let isDownloaded = false;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ status: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    isBusyUpdating = true;
    sendUpdateStatus({ status: 'available', version: info?.version });
  });

  autoUpdater.on('update-not-available', () => {
    isBusyUpdating = false;
    sendUpdateStatus({ status: 'not-available' });
  });

  autoUpdater.on('download-progress', (progressObj) => {
    isBusyUpdating = true;
    sendUpdateStatus({
      status: 'downloading',
      percent: Math.round(progressObj?.percent || 0),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    isBusyUpdating = false;
    isDownloaded = true;
    sendUpdateStatus({ status: 'downloaded', version: info?.version });
  });

  autoUpdater.on('error', (err) => {
    isBusyUpdating = false;
    sendUpdateStatus({
      status: 'error',
      message: err?.message || 'Không thể kiểm tra cập nhật.',
    });
  });

  const safeCheck = () => {
    // KHÔNG bao giờ kiểm tra lại khi đang tải dở hoặc đã tải xong (tránh ngắt luồng tải 200MB giữa chừng!)
    if (isBusyUpdating || isDownloaded) return;
    autoUpdater.checkForUpdates().catch(() => {});
  };

  // Tự động kiểm tra bản mới sau 4 giây kể từ khi mở App và lặp lại mỗi 10 phút khi rảnh
  setTimeout(safeCheck, 4000);
  setInterval(safeCheck, 10 * 60 * 1000);
}

ipcMain.handle('zoren:check-updates', async () => {
  if (!app.isPackaged) {
    return { status: 'dev-mode' };
  }
  try {
    await autoUpdater.checkForUpdates();
    return { status: 'checking' };
  } catch (err: any) {
    return { status: 'error', message: err?.message || 'Lỗi kiểm tra cập nhật.' };
  }
});

ipcMain.handle('zoren:install-update', () => {
  if (app.isPackaged) {
    // isSilent = true: cập nhật âm thầm không hiện cửa sổ cài đặt .exe, tự mở lại App ngay sau đó
    autoUpdater.quitAndInstall(true, true);
  }
  return true;
});

// ============================================================================
// IPC HANDLERS (SECURE BRIDGE)
// ============================================================================

ipcMain.handle('zoren:get-app-info', () => ({
  version: app.getVersion(),
  platform: process.platform,
  defaultExportDir: getDefaultExportDir(),
  mediaBaseUrl: localMediaPort
    ? `http://127.0.0.1:${localMediaPort}/media?token=${localMediaToken}`
    : '',
}));

ipcMain.handle('zoren:get-media-url', (_event, filePath: string) => {
  const clean = String(filePath || '').trim();
  if (!clean) return '';
  if (localMediaPort) {
    return `http://127.0.0.1:${localMediaPort}/media?token=${localMediaToken}&path=${encodeURIComponent(clean)}`;
  }
  return `zoren-media://local?path=${encodeURIComponent(clean)}`;
});

ipcMain.handle('zoren:select-video-file', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Chọn video cần chuyển ngữ',
    properties: ['openFile'],
    filters: [
      {
        name: 'Tệp Video',
        extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'],
      },
    ],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  const filePath = result.filePaths[0];
  const stat = fs.statSync(filePath);
  return {
    path: filePath,
    name: path.basename(filePath),
    sizeBytes: stat.size,
  };
});

ipcMain.handle('zoren:select-export-dir', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Chọn thư mục lưu video thành phẩm',
    defaultPath: getDefaultExportDir(),
    properties: ['openDirectory', 'createDirectory'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  return result.filePaths[0];
});

ipcMain.handle('zoren:select-video-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Chọn thư mục chứa nhiều phim / tập video',
    properties: ['openDirectory'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  const folderPath = result.filePaths[0];
  const videoExts = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);
  const entries = fs
    .readdirSync(folderPath, { withFileTypes: true })
    .filter((d) => d.isFile() && videoExts.has(path.extname(d.name).toLowerCase()))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  const ffprobeBin = getFfprobePath();
  const files: Array<{
    path: string;
    name: string;
    title: string;
    sizeBytes: number;
    durationSec: number;
    estimatedMinutes: number;
  }> = [];

  const CONCURRENCY = 4;
  for (let i = 0; i < entries.length; i += CONCURRENCY) {
    const chunk = entries.slice(i, i + CONCURRENCY);
    const probedChunk = await Promise.all(
      chunk.map(async (name) => {
        const fullPath = path.join(folderPath, name);
        const stat = fs.statSync(fullPath);
        let durationSec = 60;
        try {
          const { stdout } = await execFileAsync(ffprobeBin, [
            '-v',
            'error',
            '-show_entries',
            'format=duration',
            '-of',
            'default=noprint_wrappers=1:nokey=1',
            fullPath,
          ]);
          durationSec = Math.max(1, Math.round(parseFloat(stdout.trim()) || 60));
        } catch {
          durationSec = Math.max(60, Math.round(stat.size / (12 * 1024 * 1024)) * 60);
        }
        return {
          path: fullPath,
          name,
          title: name.replace(/\.[^.]+$/, ''),
          sizeBytes: stat.size,
          durationSec,
          estimatedMinutes: Math.max(1, Math.ceil(durationSec / 60)),
        };
      })
    );
    files.push(...probedChunk);
  }

  return {
    folderPath,
    folderName: path.basename(folderPath),
    files,
  };
});

ipcMain.handle('zoren:open-path', async (_event, targetPath: string) => {
  const safeTarget = String(targetPath || '').trim() || getDefaultExportDir();
  if (!fs.existsSync(safeTarget)) {
    fs.mkdirSync(safeTarget, { recursive: true });
  }
  const stat = fs.statSync(safeTarget);
  if (stat.isFile()) {
    shell.showItemInFolder(safeTarget);
  } else {
    await shell.openPath(safeTarget);
  }
  return true;
});

ipcMain.handle('zoren:open-external', async (_event, url: string) => {
  const cleanUrl = String(url || '').trim();
  if (
    /^https:\/\//i.test(cleanUrl) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(cleanUrl)
  ) {
    await shell.openExternal(cleanUrl);
    return true;
  }
  return false;
});

ipcMain.handle('zoren:save-session', async (_event, payloadJson: string) => {
  const filePath = getSessionFilePath();
  if (!payloadJson) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return true;
  }
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(payloadJson);
    fs.writeFileSync(filePath, encrypted);
  } else {
    fs.writeFileSync(filePath, Buffer.from(payloadJson, 'utf-8'));
  }
  return true;
});

ipcMain.handle('zoren:load-session', async () => {
  const filePath = getSessionFilePath();
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath);
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(raw);
    }
    return raw.toString('utf-8');
  } catch {
    return null;
  }
});

ipcMain.handle('zoren:probe-video', async (_event, videoPath: string) => {
  const ffprobeBin = getFfprobePath();
  const { stdout } = await execFileAsync(ffprobeBin, [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    videoPath,
  ]);
  const durationSec = Math.max(1, Math.round(parseFloat(stdout.trim()) || 60));
  return { durationSec };
});

ipcMain.handle('zoren:cancel-processing', () => {
  processingCancelled = true;
  if (activeFfmpegProcess && !activeFfmpegProcess.killed) {
    try {
      activeFfmpegProcess.kill('SIGTERM');
    } catch {
      // ignore
    }
    activeFfmpegProcess = null;
    return true;
  }
  return true;
});

ipcMain.handle(
  'zoren:extract-audio',
  async (_event, videoPath: string, durationSec?: number) => {
    processingCancelled = false;
    const ffmpegBin = getFfmpegPath();
    const tempAudioPath = path.join(
      os.tmpdir(),
      `zoren_audio_${Date.now()}_${Math.random().toString(16).slice(2)}.mp3`
    );
    try {
      await runFfmpegWithProgress(
        ffmpegBin,
        [
          '-y',
          '-i',
          videoPath,
          '-vn',
          '-ac',
          '1',
          '-ar',
          '16000',
          '-b:a',
          '64k',
          tempAudioPath,
        ],
        'extract-audio',
        Math.max(1, Number(durationSec || 60))
      );
      const buf = fs.readFileSync(tempAudioPath);
      return {
        audioBase64: buf.toString('base64'),
        sizeBytes: buf.length,
      };
    } finally {
      if (fs.existsSync(tempAudioPath)) {
        fs.unlinkSync(tempAudioPath);
      }
    }
  }
);

ipcMain.handle(
  'zoren:render-video',
  async (
    _event,
    args: {
      videoPath: string;
      exportDir: string;
      projectTitle: string;
      burnSubtitles: boolean;
      audioMode?: 'dubbing' | 'subtitle_only';
      voiceGender?: 'auto' | 'female' | 'male';
      targetLang?: string;
      resolution?: 'original' | '720p' | '1080p' | '4k';
      durationSec?: number;
      apiBaseUrl?: string;
      authToken?: string;
      jobToken?: string;
      segments: Array<{
        id: number;
        start: number;
        end: number;
        translatedText: string;
        speaker?: string;
        emotion?: string;
      }>;
    }
  ) => {
    const ffmpegBin = getFfmpegPath();
    processingCancelled = false;
    const outDir = args.exportDir || getDefaultExportDir();
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }

    const baseName = sanitizeFileName(args.projectTitle);
    const srtPath = path.join(outDir, `${baseName}.srt`);
    let outputVideoPath = path.join(outDir, `${baseName}.mp4`);
    if (
      path.resolve(outputVideoPath).toLowerCase() ===
      path.resolve(args.videoPath).toLowerCase()
    ) {
      outputVideoPath = path.join(outDir, `${baseName}_zoren.mp4`);
    }

    // Tách sạch các segment bị Whisper gộp quá dài (5-8 câu viết liền) thành từng câu ngắn độc lập (<= 58 ký tự)
    const cleanSegments = splitLongSegments(args.segments || []);

    const totalSec = Math.max(1, Number(args.durationSec || 60));
    const shouldDub =
      (args.audioMode || 'dubbing') === 'dubbing' &&
      cleanSegments.length > 0;

    const tempDubWavPath = path.join(
      os.tmpdir(),
      `zoren_dub_${Date.now()}_${Math.random().toString(16).slice(2)}.wav`
    );

    let hasDubTrack = false;
    let placedSubSegments: PlacedSubtitleSeg[] = cleanSegments.map((s) => ({
      start: s.start,
      end: s.end,
      text: s.translatedText,
    }));

    try {
      if (shouldDub) {
        const ttsResult = await synthesizeCloudTtsTrack(
          ffmpegBin,
          cleanSegments,
          args.targetLang || 'vi',
          args.voiceGender || 'auto',
          totalSec,
          tempDubWavPath,
          {
            apiBaseUrl: args.apiBaseUrl,
            authToken: args.authToken,
            jobToken: args.jobToken,
          },
          args.videoPath
        );
        hasDubTrack = ttsResult.count > 0 && fs.existsSync(tempDubWavPath);
        if (ttsResult.placedSegments.length > 0) {
          placedSubSegments = ttsResult.placedSegments;
        }
      }

      // Xuất tệp .SRT khớp chính xác từng câu ngắn & mốc thời gian đã phát thực tế
      const srtContent = placedSubSegments
        .map(
          (seg, idx) =>
            `${idx + 1}\r\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\r\n${seg.text}\r\n`
        )
        .join('\r\n');
      fs.writeFileSync(srtPath, srtContent, 'utf-8');

      const hasSubtitles =
        Boolean(args.burnSubtitles) &&
        placedSubSegments.length > 0;

      // Kiểm tra nhanh luồng video/audio của tệp nguồn với probesize/analyzeduration 100M
      // (tránh bỏ sót luồng hình ở các file Douyin/HLS có metadata dài hoặc cảnh báo ngay nếu file gốc hoàn toàn không có hình)
      let hasVideoStream = true;
      let hasAudioStream = true;
      try {
        await execFileAsync(
          ffmpegBin,
          ['-hide_banner', '-analyzeduration', '100M', '-probesize', '100M', '-i', args.videoPath],
          { windowsHide: true }
        );
      } catch (probeErr: any) {
        const probeOut = String(probeErr?.stderr || '');
        if (probeOut.includes('Input #0')) {
          hasVideoStream = /Stream #0:\d+.*Video:/i.test(probeOut);
          hasAudioStream = /Stream #0:\d+.*Audio:/i.test(probeOut);
        }
      }

      if (!hasVideoStream) {
        throw new Error(
          'Tệp nguồn này KHÔNG chứa luồng hình ảnh (file chỉ có âm thanh hoặc bị lỗi khi tải từ Douyin/TikTok). Vui lòng mở thử tệp gốc trên máy tính hoặc tải lại bản video có hình ảnh rồi thử lại.'
        );
      }

      // Tạo tệp phụ đề .ASS hiệu ứng hiện từng chữ từ trái qua phải (khớp thời điểm thực tế nhân vật nói)
      // đặt ở đường dẫn thuần ASCII để tránh lỗi libass/FFmpeg với ký tự Trung/Nhật, '#', '：'
      const tempAssPath = path.join(os.tmpdir(), `zoren_sub_${Date.now()}.ass`);
      const tempOutMp4Path = path.join(os.tmpdir(), `zoren_out_${Date.now()}.mp4`);
      if (hasSubtitles) {
        writeProgressiveWordByWordAss(placedSubSegments, tempAssPath);
      }

      const escapedAss = tempAssPath
        .replace(/\\/g, '/')
        .replace(/:/g, '\\:')
        .replace(/'/g, "\\'");
      const resMap: Record<string, string> = {
        '720p': 'scale=-2:720:flags=lanczos',
        '1080p': 'scale=-2:1080:flags=lanczos',
        '4k': 'scale=-2:2160:flags=lanczos',
      };
      // Luôn đảm bảo kích thước chẵn (chia hết cho 2) để libx264 + yuv420p không bao giờ lỗi trên video kích thước lẻ (TikTok/quay màn hình)
      const scaleFilter =
        resMap[args.resolution || 'original'] || 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
      const subFilter = hasSubtitles && fs.existsSync(tempAssPath)
        ? `ass='${escapedAss}'`
        : '';
      // Nếu câu chót tiếng Việt kéo dài hơn khung hình cuối video gốc -> tự giữ khung hình cuối (tpad clone) vừa khít để KHÔNG BAO GIỜ bị cắt mất câu chót!
      const lastSubEndSec =
        placedSubSegments.length > 0
          ? placedSubSegments[placedSubSegments.length - 1].end
          : totalSec;
      const extraTailSec =
        hasDubTrack && lastSubEndSec > totalSec + 0.15
          ? Math.min(8, Number((lastSubEndSec - totalSec + 0.35).toFixed(2)))
          : 0;
      const tpadFilter =
        extraTailSec > 0 ? `tpad=stop_mode=clone:stop_duration=${extraTailSec}` : '';

      const combinedVf = hasVideoStream
        ? [tpadFilter, scaleFilter, subFilter, 'format=yuv420p'].filter(Boolean).join(',')
        : '';

      // Tỷ lệ hòa trộn âm thanh êm tai, ấm và tự nhiên (KHÔNG dùng dynaudnorm gây bơm nén chói tai):
      // - Giọng Việt đã chuẩn hóa RMS từng câu -> lọc sạch ù trầm (<75Hz) & chói gắt (>11kHz), tăng ấm 240Hz, Stereo 48kHz
      // - Dùng duration=longest để câu chót luôn phát trọn vẹn 100% không bị cắt ngang theo độ dài audio gốc
      const dubChain =
        '[1:a:0]aformat=channel_layouts=stereo,aresample=48000,highpass=f=75,lowpass=f=11000,equalizer=f=240:t=q:w=1.2:g=1.8,volume=1.30[dub]';
      const audioMixFilter = hasAudioStream
        ? `[0:a:0]volume=0.14[orig];${dubChain};[orig][dub]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]`
        : `${dubChain.replace('[dub]', ',alimiter=limit=0.95[aout]')}`;

      // KHÔNG dùng +igndts vì sẽ làm hỏng thứ tự B-frame của H.264/HEVC gây đen màn hình!
      // Dùng analyzeduration/probesize 100M để FFmpeg luôn tìm thấy luồng hình trên các tệp Douyin/HLS dài
      const safeInputFlags = ['-analyzeduration', '100M', '-probesize', '100M', '-err_detect', 'ignore_err'];
      const safeVideoEncodeFlags = [
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '22',
        '-pix_fmt',
        'yuv420p',
        '-threads',
        '0',
        '-max_muxing_queue_size',
        '2048',
        '-dn',
        '-sn',
      ];

      const runPrimaryRender = async () => {
        if (hasDubTrack && combinedVf && hasVideoStream) {
          // Gộp bộ lọc video & audio vào chung 1 -filter_complex (tránh xung đột -vf + -filter_complex của FFmpeg)
          const fullFilterComplex = `[0:v:0]${combinedVf}[vout];${audioMixFilter}`;
          await runFfmpegWithProgress(
            ffmpegBin,
            [
              '-y',
              ...safeInputFlags,
              '-i',
              args.videoPath,
              '-i',
              tempDubWavPath,
              '-filter_complex',
              fullFilterComplex,
              '-map',
              '[vout]',
              '-map',
              '[aout]',
              ...safeVideoEncodeFlags,
              '-c:a',
              'aac',
              '-b:a',
              '160k',
              '-movflags',
              '+faststart',
              tempOutMp4Path,
            ],
            'render-video',
            totalSec
          );
        } else if (hasDubTrack) {
          const mapArgs = hasVideoStream
            ? ['-map', '0:v:0?', '-map', '[aout]', '-c:v', 'copy', '-dn', '-sn']
            : ['-map', '[aout]'];
          await runFfmpegWithProgress(
            ffmpegBin,
            [
              '-y',
              ...safeInputFlags,
              '-i',
              args.videoPath,
              '-i',
              tempDubWavPath,
              '-filter_complex',
              audioMixFilter,
              ...mapArgs,
              '-max_muxing_queue_size',
              '2048',
              '-c:a',
              'aac',
              '-b:a',
              '160k',
              '-movflags',
              '+faststart',
              tempOutMp4Path,
            ],
            'render-video',
            totalSec
          );
        } else if (combinedVf && hasVideoStream) {
          await runFfmpegWithProgress(
            ffmpegBin,
            [
              '-y',
              ...safeInputFlags,
              '-i',
              args.videoPath,
              '-vf',
              combinedVf,
              ...safeVideoEncodeFlags,
              '-c:a',
              'aac',
              '-b:a',
              '128k',
              '-movflags',
              '+faststart',
              tempOutMp4Path,
            ],
            'render-video',
            totalSec
          );
        } else {
          await runFfmpegWithProgress(
            ffmpegBin,
            ['-y', ...safeInputFlags, '-i', args.videoPath, '-c', 'copy', '-dn', '-sn', tempOutMp4Path],
            'render-video',
            totalSec
          );
        }
      };

      try {
        try {
          await runPrimaryRender();
        } catch (primaryErr: any) {
          // Tự động phục hồi (Safe-Mode Fallback) nếu gặp file codec dị biệt / container lỗi:
          // Đơn giản hóa bộ lọc âm thanh (bỏ dynaudnorm) nhưng vẫn giữ nguyên lồng tiếng Stereo 1.85x + nền 10% + phụ đề
          if (/hủy|cancel/i.test(String(primaryErr?.message || ''))) throw primaryErr;
          sendProcessProgress({
            phase: 'render-video',
            percent: 5,
            currentTimeSec: 0,
            totalDurationSec: totalSec,
            message: 'Phát hiện định dạng video đặc biệt — tự động chuyển chế độ tương thích an toàn...',
          });
          const fallbackAudioFilter = hasAudioStream
            ? '[0:a:0]volume=0.10[orig];[1:a:0]aformat=channel_layouts=stereo,aresample=48000,volume=1.85[dub];[orig][dub]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]'
            : '[1:a:0]aformat=channel_layouts=stereo,aresample=48000,volume=1.85[aout]';
          if (hasDubTrack && hasVideoStream) {
            const fbFilter = combinedVf
              ? `[0:v:0]${combinedVf}[vout];${fallbackAudioFilter}`
              : fallbackAudioFilter;
            const fbMap = combinedVf
              ? ['-map', '[vout]', '-map', '[aout]']
              : ['-map', '0:v:0?', '-map', '[aout]'];
            await runFfmpegWithProgress(
              ffmpegBin,
              [
                '-y',
                ...safeInputFlags,
                '-i',
                args.videoPath,
                '-i',
                tempDubWavPath,
                '-filter_complex',
                fbFilter,
                ...fbMap,
                ...safeVideoEncodeFlags,
                '-c:a',
                'aac',
                '-b:a',
                '160k',
                '-movflags',
                '+faststart',
                tempOutMp4Path,
              ],
              'render-video',
              totalSec
            );
          } else {
            throw primaryErr;
          }
        }

        // Di chuyển tệp tạm ASCII sang đường dẫn đích (hỗ trợ mọi ký tự Unicode/tiếng Trung/Việt an toàn)
        if (fs.existsSync(tempOutMp4Path)) {
          try {
            fs.renameSync(tempOutMp4Path, outputVideoPath);
          } catch {
            fs.copyFileSync(tempOutMp4Path, outputVideoPath);
          }
        }
      } finally {
        for (const tmp of [tempAssPath, tempOutMp4Path]) {
          if (fs.existsSync(tmp)) {
            try {
              fs.unlinkSync(tmp);
            } catch {
              // ignore
            }
          }
        }
      }
    } finally {
      if (fs.existsSync(tempDubWavPath)) {
        try {
          fs.unlinkSync(tempDubWavPath);
        } catch {
          // ignore
        }
      }
    }

    return {
      outputVideoPath,
      srtPath,
    };
  }
);

ipcMain.handle('zoren:stat-file', (_event, filePath: string) => {
  try {
    const clean = String(filePath || '').trim();
    if (!clean || !fs.existsSync(clean)) {
      return { exists: false, sizeBytes: 0 };
    }
    const stat = fs.statSync(clean);
    return { exists: stat.isFile(), sizeBytes: stat.size };
  } catch {
    return { exists: false, sizeBytes: 0 };
  }
});

ipcMain.handle(
  'zoren:rename-project-file',
  (_event, args: { oldVideoPath?: string; newTitle: string }) => {
    try {
      const oldPath = String(args?.oldVideoPath || '').trim();
      const safeName = sanitizeFileName(String(args?.newTitle || ''));
      if (!oldPath || !fs.existsSync(oldPath)) {
        return { renamed: false, newVideoPath: oldPath };
      }
      const dir = path.dirname(oldPath);
      const ext = path.extname(oldPath) || '.mp4';
      const newVideoPath = path.join(dir, `${safeName}${ext}`);
      if (path.resolve(oldPath).toLowerCase() !== path.resolve(newVideoPath).toLowerCase()) {
        fs.renameSync(oldPath, newVideoPath);
        const oldSrt = oldPath.replace(/(_zoren)?\.[^.]+$/i, '.srt');
        const newSrt = path.join(dir, `${safeName}.srt`);
        if (fs.existsSync(oldSrt) && !fs.existsSync(newSrt)) {
          fs.renameSync(oldSrt, newSrt);
        }
      }
      return { renamed: true, newVideoPath };
    } catch (err: any) {
      return { renamed: false, error: err?.message || 'Không thể đổi tên tệp.' };
    }
  }
);

ipcMain.handle(
  'zoren:delete-project-file',
  (_event, args: { videoPath?: string }) => {
    try {
      const target = String(args?.videoPath || '').trim();
      if (target && fs.existsSync(target)) {
        fs.unlinkSync(target);
        const srtPath = target.replace(/(_zoren)?\.[^.]+$/i, '.srt');
        if (fs.existsSync(srtPath)) {
          fs.unlinkSync(srtPath);
        }
      }
      return { deleted: true };
    } catch (err: any) {
      return { deleted: false, error: err?.message || 'Không thể xóa tệp.' };
    }
  }
);

ipcMain.handle(
  'zoren:split-video-for-tiktok',
  async (_event, filePath: string, maxPartSec = 540) => {
    const cleanPath = String(filePath || '').trim();
    if (!cleanPath || !fs.existsSync(cleanPath)) {
      throw new Error('Không tìm thấy tệp video MP4 để chuẩn bị đăng TikTok.');
    }

    const ffprobeBin = getFfprobePath();
    const ffmpegBin = getFfmpegPath();

    let totalDurationSec = 60;
    try {
      const { stdout } = await execFileAsync(ffprobeBin, [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        cleanPath,
      ]);
      totalDurationSec = Math.max(1, Math.round(parseFloat(stdout.trim()) || 60));
    } catch {
      totalDurationSec = 60;
    }

    const safeMax = Math.max(60, Math.min(580, Number(maxPartSec || 540)));
    if (totalDurationSec <= safeMax) {
      const stat = fs.statSync(cleanPath);
      return {
        totalDurationSec,
        parts: [
          {
            index: 1,
            total: 1,
            filePath: cleanPath,
            sizeBytes: stat.size,
            durationSec: totalDurationSec,
            isTemp: false,
          },
        ],
      };
    }

    const totalParts = Math.ceil(totalDurationSec / safeMax);
    const parts: Array<{
      index: number;
      total: number;
      filePath: string;
      sizeBytes: number;
      durationSec: number;
      isTemp: boolean;
    }> = [];

    const batchTag = `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
    for (let i = 0; i < totalParts; i++) {
      const startSec = i * safeMax;
      const partDuration = Math.min(safeMax, totalDurationSec - startSec);
      if (partDuration <= 1) break;

      const partPath = path.join(
        os.tmpdir(),
        `zoren_tiktok_${batchTag}_part${i + 1}.mp4`
      );
      await execFileAsync(ffmpegBin, [
        '-y',
        '-ss',
        String(startSec),
        '-i',
        cleanPath,
        '-t',
        String(partDuration),
        '-c',
        'copy',
        '-avoid_negative_ts',
        'make_zero',
        '-movflags',
        '+faststart',
        partPath,
      ]);

      const st = fs.statSync(partPath);
      parts.push({
        index: i + 1,
        total: totalParts,
        filePath: partPath,
        sizeBytes: st.size,
        durationSec: partDuration,
        isTemp: true,
      });
    }

    return {
      totalDurationSec,
      parts,
    };
  }
);

ipcMain.handle('zoren:cleanup-temp-files', (_event, paths: string[]) => {
  if (!Array.isArray(paths)) return true;
  for (const p of paths) {
    try {
      if (p && fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore
    }
  }
  return true;
});

ipcMain.handle(
  'zoren:upload-tiktok',
  async (
    _event,
    args: {
      filePath: string;
      uploadUrl: string;
      chunkSize: number;
      totalChunkCount: number;
    }
  ) => {
    const { filePath, uploadUrl, chunkSize, totalChunkCount } = args;
    if (!fs.existsSync(filePath)) {
      throw new Error('Không tìm thấy tệp video MP4 trên máy để tải lên TikTok.');
    }
    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const fd = fs.openSync(filePath, 'r');

    try {
      const chunks = Math.max(1, Number(totalChunkCount || 1));
      const safeChunkSize = Math.max(1, Number(chunkSize || totalSize));

      for (let i = 0; i < chunks; i++) {
        const start = i * safeChunkSize;
        // Chunk cuối cùng nhận toàn bộ phần byte còn lại (theo chuẩn TikTok FILE_UPLOAD)
        const isLast = i === chunks - 1;
        const endExclusive = isLast ? totalSize : Math.min(totalSize, start + safeChunkSize);
        const len = endExclusive - start;
        if (len <= 0) break;

        const buffer = Buffer.allocUnsafe(len);
        fs.readSync(fd, buffer, 0, len, start);

        const contentRange = `bytes ${start}-${endExclusive - 1}/${totalSize}`;
        const resp = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Length': String(len),
            'Content-Range': contentRange,
          },
          body: new Uint8Array(buffer),
        });

        if (!resp.ok && resp.status !== 201 && resp.status !== 206) {
          const text = await resp.text().catch(() => '');
          throw new Error(
            `TikTok upload chunk ${i + 1}/${chunks} thất bại (HTTP ${resp.status}): ${text.slice(0, 180)}`
          );
        }

        const percent = Math.min(100, Math.round((endExclusive / totalSize) * 100));
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('zoren:tiktok-upload-progress', {
            percent,
            uploadedBytes: endExclusive,
            totalBytes: totalSize,
            chunkIndex: i + 1,
            totalChunks: chunks,
          });
        }
      }

      return { uploaded: true, totalBytes: totalSize };
    } finally {
      fs.closeSync(fd);
    }
  }
);

// ============================================================================
// TẢI VIDEO TỪ ĐƯỜNG LINK (URL) CỤC BỘ (Douyin / TikTok / YouTube / MP4)
// Chạy hoàn toàn trên máy người dùng (IP nội bộ), không đi qua máy chủ ZOREN
// ============================================================================

function extractFirstHttpUrl(rawInput: string): string | null {
  const match = String(rawInput || '').match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) return null;
  // Loại bỏ dấu câu tiếng Trung/Anh bám ở cuối link chia sẻ Douyin
  const cleaned = match[0].replace(/[.,;!?)}\]】」』，。！？；：]+$/u, '');
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    // Chặn SSRF vào địa chỉ nội bộ
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function sendUrlDownloadProgress(payload: {
  percent: number;
  message: string;
  downloadedMb?: number;
  totalMb?: number;
}): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('zoren:url-download-progress', payload);
  }
}

async function streamUrlToFile(
  targetUrl: string,
  destPath: string,
  extraHeaders?: Record<string, string>,
  onProgress?: (downloadedBytes: number, totalBytes: number) => void
): Promise<{ sizeBytes: number; contentType: string }> {
  const resp = await fetch(targetUrl, {
    method: 'GET',
    redirect: 'follow',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ...extraHeaders,
    },
    signal: AbortSignal.timeout(180_000),
  });

  if (!resp.ok || !resp.body) {
    throw new Error(`Không thể tải tệp video từ liên kết (HTTP ${resp.status}).`);
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  const totalBytes = parseInt(resp.headers.get('content-length') || '0', 10) || 0;
  const nodeStream = Readable.fromWeb(resp.body as any);
  let downloadedBytes = 0;
  let lastEmitAt = 0;

  if (onProgress) {
    nodeStream.on('data', (chunk: Buffer) => {
      downloadedBytes += chunk.length;
      const now = Date.now();
      if (now - lastEmitAt >= 250) {
        lastEmitAt = now;
        onProgress(downloadedBytes, totalBytes);
      }
    });
  }

  await new Promise<void>((resolve, reject) => {
    const ws = fs.createWriteStream(destPath);
    nodeStream.on('error', reject);
    ws.on('error', reject);
    ws.on('finish', resolve);
    nodeStream.pipe(ws);
  });

  const stat = fs.statSync(destPath);
  if (onProgress) {
    onProgress(stat.size, totalBytes || stat.size);
  }
  return { sizeBytes: stat.size, contentType };
}

async function ensureYtDlpBinary(): Promise<string> {
  const binDir = path.join(app.getPath('userData'), 'bin');
  if (!fs.existsSync(binDir)) {
    fs.mkdirSync(binDir, { recursive: true });
  }
  const fileName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const binPath = path.join(binDir, fileName);

  if (fs.existsSync(binPath) && fs.statSync(binPath).size > 1_000_000) {
    return binPath;
  }

  const downloadUrl =
    process.platform === 'win32'
      ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
      : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';

  const tempBinPath = `${binPath}.downloading`;
  try {
    await streamUrlToFile(downloadUrl, tempBinPath);
    if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
    fs.renameSync(tempBinPath, binPath);
    if (process.platform !== 'win32') {
      fs.chmodSync(binPath, 0o755);
    }
    return binPath;
  } catch (err) {
    if (fs.existsSync(tempBinPath)) {
      try {
        fs.unlinkSync(tempBinPath);
      } catch {
        // ignore
      }
    }
    throw err;
  }
}

async function probeDownloadedVideo(
  filePath: string
): Promise<{ durationSec: number; hasVideo: boolean; hasAudio: boolean }> {
  const ffprobeBin = getFfprobePath();
  let durationSec = 60;
  let hasVideo = false;
  let hasAudio = false;
  try {
    const { stdout } = await execFileAsync(ffprobeBin, [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=codec_type',
      '-of',
      'json',
      filePath,
    ]);
    const parsed = JSON.parse(stdout || '{}');
    const rawDur = parseFloat(parsed?.format?.duration || '0');
    if (Number.isFinite(rawDur) && rawDur > 0) {
      durationSec = Math.max(1, Math.round(rawDur));
    }
    const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
    hasVideo = streams.some((s: any) => s?.codec_type === 'video');
    hasAudio = streams.some((s: any) => s?.codec_type === 'audio');
  } catch {
    hasVideo = false;
    hasAudio = false;
  }
  return { durationSec, hasVideo, hasAudio };
}

const CHROME_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function normalizeVideoUrl(rawUrl: string): Promise<string> {
  let current = rawUrl;
  try {
    const parsed = new URL(current);
    const host = parsed.hostname.toLowerCase();

    // Giải link rút gọn v.douyin.com -> link đầy đủ
    if (host === 'v.douyin.com' || host.endsWith('.v.douyin.com')) {
      try {
        const resp = await fetch(current, {
          method: 'GET',
          redirect: 'follow',
          headers: { 'User-Agent': CHROME_DESKTOP_UA },
          signal: AbortSignal.timeout(12_000),
        });
        if (resp.url && resp.url.startsWith('http')) {
          current = resp.url;
        }
      } catch {
        // giữ nguyên nếu redirect lỗi
      }
    }

    const finalParsed = new URL(current);
    const finalHost = finalParsed.hostname.toLowerCase();
    if (finalHost.includes('douyin.com') || finalHost.includes('iesdouyin.com')) {
      // Chuẩn hóa mọi dạng link Douyin Web (?modal_id=..., ?vid=..., /jingxuan?modal_id=..., /share/video/...)
      const modalId =
        finalParsed.searchParams.get('modal_id') ||
        finalParsed.searchParams.get('vid') ||
        '';
      if (/^\d{10,25}$/.test(modalId)) {
        return `https://www.douyin.com/video/${modalId}`;
      }
      const pathIdMatch = finalParsed.pathname.match(/\/(?:video|note|slides)\/(\d{10,25})/);
      if (pathIdMatch) {
        return `https://www.douyin.com/video/${pathIdMatch[1]}`;
      }
    }
  } catch {
    // giữ nguyên URL gốc
  }
  return current;
}

async function extractDouyinViaHiddenElectron(videoUrl: string): Promise<{
  mediaCandidates: Array<{ url: string; size: number; isAudioHint: boolean }>;
  title: string;
  cookieHeader: string;
  netscapeCookies: string;
}> {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    webPreferences: {
      partition: 'persist:zoren-douyin-fetcher',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.webContents.setAudioMuted(true);
  // Chặn tuyệt đối các custom protocol của Douyin (bitbrowser://, douyin://, snssdk1128://...)
  // để Windows KHÔNG BAO GIỜ bật popup "Get an app to open this 'bitbrowser' link"
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, navUrl) => {
    if (!/^https?:\/\//i.test(navUrl)) e.preventDefault();
  });
  win.webContents.on('will-redirect', (e, navUrl) => {
    if (!/^https?:\/\//i.test(navUrl)) e.preventDefault();
  });
  win.webContents.on('will-frame-navigate', (e) => {
    if (!/^https?:\/\//i.test(e.url || '')) e.preventDefault();
  });
  const ses = win.webContents.session;

  const candidateMap = new Map<string, { url: string; size: number; isAudioHint: boolean }>();
  let firstStreamSeenAt = 0;

  const filter = { urls: ['https://*/*', 'http://*/*'] };
  ses.webRequest.onHeadersReceived(filter, (details, callback) => {
    try {
      const url = details.url || '';
      const status = details.statusCode || 0;
      if (status === 200 || status === 206) {
        const headers = details.responseHeaders || {};
        const ctKey = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type');
        const ct = ctKey ? String(headers[ctKey]?.[0] || '').toLowerCase() : '';
        const clKey = Object.keys(headers).find((k) => k.toLowerCase() === 'content-length');
        const crKey = Object.keys(headers).find((k) => k.toLowerCase() === 'content-range');
        let totalSize = clKey ? parseInt(String(headers[clKey]?.[0] || '0'), 10) || 0 : 0;
        if (crKey) {
          const m = String(headers[crKey]?.[0] || '').match(/\/(\d+)/);
          if (m) totalSize = Math.max(totalSize, parseInt(m[1], 10) || 0);
        }

        const isAudioHint =
          ct.startsWith('audio/') ||
          /[?&]mime_type=audio/i.test(url) ||
          /\/audio[_-]/i.test(url);
        const isVideoCt = ct.startsWith('video/') || ct.includes('octet-stream');
        const isDouyinMediaHost =
          url.includes('douyinvod.com') ||
          url.includes('zjcdn.com') ||
          url.includes('aweme/v1/play') ||
          url.includes('bytevcloudapi');

        if (
          !url.includes('.m3u8') &&
          !url.includes('blob:') &&
          !ct.includes('image/') &&
          !ct.includes('text/') &&
          !ct.includes('javascript') &&
          !ct.includes('json') &&
          (isAudioHint || isVideoCt || isDouyinMediaHost)
        ) {
          // Chuẩn hóa khóa theo pathname để không trùng nhiều chunk Range của cùng 1 luồng
          let dedupKey = url;
          try {
            const u = new URL(url);
            dedupKey = `${u.origin}${u.pathname}`;
          } catch {
            // keep raw
          }
          const score = totalSize > 0 ? totalSize : isDouyinMediaHost ? 200_000 : 50_000;
          const prev = candidateMap.get(dedupKey);
          if (!prev || score > prev.size) {
            candidateMap.set(dedupKey, {
              url,
              size: score,
              isAudioHint: isAudioHint || Boolean(prev?.isAudioHint),
            });
          }
          if (!firstStreamSeenAt && score >= 50_000) {
            firstStreamSeenAt = Date.now();
          }
        }
      }
    } catch {
      // ignore
    }
    callback({ cancel: false });
  });

  let pageTitle = '';
  try {
    await win.loadURL(videoUrl, { userAgent: CHROME_DESKTOP_UA }).catch(() => {
      // trang có thể vẫn đang chạy JS sau timeout/redirect
    });

    const deadline = Date.now() + 18_000;
    while (Date.now() < deadline) {
      if (win.isDestroyed()) break;
      try {
        const domInfo: { src?: string; title?: string } = await win.webContents.executeJavaScript(`
          (() => {
            const title = (document.title || '').replace(/\\s*-\\s*抖音.*$/u, '').trim();
            const vids = Array.from(document.querySelectorAll('video, video source'));
            let src = '';
            for (const el of vids) {
              if (el.tagName === 'VIDEO' && el.paused && typeof el.play === 'function') {
                el.muted = true;
                el.play().catch(() => {});
              }
              const cand = el.currentSrc || el.src || el.getAttribute('src') || '';
              if (cand && /^https?:\\/\\//i.test(cand)) {
                src = cand;
                break;
              }
            }
            return { src, title };
          })()
        `);
        if (domInfo?.title && !pageTitle) {
          pageTitle = domInfo.title;
        }
        if (domInfo?.src) {
          let dk = domInfo.src;
          try {
            const u = new URL(domInfo.src);
            dk = `${u.origin}${u.pathname}`;
          } catch {
            // ignore
          }
          if (!candidateMap.has(dk)) {
            candidateMap.set(dk, { url: domInfo.src, size: 300_000, isAudioHint: false });
            if (!firstStreamSeenAt) firstStreamSeenAt = Date.now();
          }
        }
      } catch {
        // ignore JS eval error during navigation
      }

      // Đợi có ít nhất 2 luồng (Video + Audio DASH) hoặc đã đợi 4 giây kể từ khi bắt luồng đầu tiên
      if (
        firstStreamSeenAt > 0 &&
        ((candidateMap.size >= 2 && Date.now() - firstStreamSeenAt >= 1800) ||
          Date.now() - firstStreamSeenAt >= 4500)
      ) {
        break;
      }
      await new Promise((r) => setTimeout(r, 700));
    }

    const cookies = await ses.cookies.get({});
    const douyinCookies = cookies.filter(
      (c) =>
        (c.domain || '').includes('douyin.com') || (c.domain || '').includes('iesdouyin.com')
    );
    const cookieHeader = douyinCookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const netscapeLines = ['# Netscape HTTP Cookie File'];
    for (const c of douyinCookies) {
      const domain = c.domain || '.douyin.com';
      const includeSub = domain.startsWith('.') ? 'TRUE' : 'FALSE';
      const cookiePath = c.path || '/';
      const secure = c.secure ? 'TRUE' : 'FALSE';
      const expiry = c.expirationDate ? Math.floor(c.expirationDate) : Math.floor(Date.now() / 1000) + 86400;
      netscapeLines.push(
        `${domain}\t${includeSub}\t${cookiePath}\t${secure}\t${expiry}\t${c.name}\t${c.value}`
      );
    }

    const mediaCandidates = Array.from(candidateMap.values())
      .sort((a, b) => b.size - a.size)
      .slice(0, 8);

    return {
      mediaCandidates,
      title: pageTitle ? sanitizeFileName(pageTitle) : '',
      cookieHeader,
      netscapeCookies: netscapeLines.join('\n'),
    };
  } finally {
    try {
      ses.webRequest.onHeadersReceived(null);
    } catch {
      // ignore
    }
    if (!win.isDestroyed()) {
      win.destroy();
    }
  }
}

ipcMain.handle('zoren:download-video-url', async (_event, rawInput: string) => {
  sendUrlDownloadProgress({
    percent: 5,
    message: 'Đang phân tích & chuẩn hóa đường link video...',
  });
  const extractedUrl = extractFirstHttpUrl(rawInput);
  if (!extractedUrl) {
    throw new Error(
      'Không tìm thấy đường link hợp lệ (http/https). Vui lòng dán link Douyin, TikTok, YouTube hoặc link MP4 trực tiếp.'
    );
  }

  const targetUrl = await normalizeVideoUrl(extractedUrl);
  sendUrlDownloadProgress({
    percent: 12,
    message: 'Đang kết nối máy chủ nguồn để tìm luồng video & âm thanh...',
  });

  const downloadDir = path.join(os.tmpdir(), 'zoren_url_downloads');
  if (!fs.existsSync(downloadDir)) {
    fs.mkdirSync(downloadDir, { recursive: true });
  }

  const fileTag = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const outPath = path.join(downloadDir, `zoren_url_${fileTag}.mp4`);
  let resolvedTitle = '';
  let downloaded = false;
  let electronNetscapeCookies = '';

  const parsedUrl = new URL(targetUrl);
  const host = parsedUrl.hostname.toLowerCase();
  const isDirectVideoExt = /\.(mp4|mov|mkv|webm|m4v|avi)(\?|$)/i.test(parsedUrl.pathname);
  const isDouyin = host.includes('douyin.com') || host.includes('iesdouyin.com');
  const isTikTok = host.includes('tiktok.com');
  const isDouyinOrTikTok = isDouyin || isTikTok;

  // TẦNG 1: Link trực tiếp đuôi video (.mp4 / .mov / .webm...)
  if (isDirectVideoExt) {
    try {
      const { sizeBytes, contentType } = await streamUrlToFile(targetUrl, outPath);
      if (sizeBytes > 10_240 && !contentType.includes('text/html')) {
        downloaded = true;
        resolvedTitle = sanitizeFileName(
          decodeURIComponent(path.basename(parsedUrl.pathname).replace(/\.[^.]+$/, ''))
        );
      }
    } catch {
      downloaded = false;
    }
  }

  // TẦNG 2A: Trình duyệt Chromium ngầm của Electron cho Douyin (thử & ghép tự động Video + Audio DASH bằng ffprobe)
  if (!downloaded && isDouyin) {
    try {
      sendUrlDownloadProgress({
        percent: 20,
        message: 'Đang mở phiên trình duyệt ngầm bắt luồng video Douyin...',
      });
      const extracted = await extractDouyinViaHiddenElectron(targetUrl);
      if (extracted.title) {
        resolvedTitle = extracted.title;
      }
      if (extracted.netscapeCookies) {
        electronNetscapeCookies = extracted.netscapeCookies;
      }
      if (extracted.mediaCandidates.length > 0) {
        sendUrlDownloadProgress({
          percent: 32,
          message: `Đã tìm thấy ${extracted.mediaCandidates.length} luồng media — đang tải dữ liệu về máy...`,
        });
        const headers: Record<string, string> = {
          'User-Agent': CHROME_DESKTOP_UA,
          Referer: 'https://www.douyin.com/',
        };
        if (extracted.cookieHeader) {
          headers.Cookie = extracted.cookieHeader;
        }

        let videoOnlyTmp: string | null = null;
        let audioOnlyTmp: string | null = null;
        const tempParts: string[] = [];

        try {
          for (let ci = 0; ci < extracted.mediaCandidates.length; ci++) {
            const cand = extracted.mediaCandidates[ci];
            const candPath = path.join(downloadDir, `zoren_cand_${fileTag}_${ci}.mp4`);
            tempParts.push(candPath);
            try {
              const res = await streamUrlToFile(
                cand.url,
                candPath,
                headers,
                (dlBytes, totBytes) => {
                  const dlMb = +(dlBytes / (1024 * 1024)).toFixed(1);
                  const totMb = totBytes > 0 ? +(totBytes / (1024 * 1024)).toFixed(1) : undefined;
                  const ratio = totBytes > 0 ? Math.min(1, dlBytes / totBytes) : 0.5;
                  const pct = Math.min(86, Math.round(32 + ratio * 52));
                  sendUrlDownloadProgress({
                    percent: pct,
                    downloadedMb: dlMb,
                    totalMb: totMb,
                    message: totMb
                      ? `Đang tải luồng #${ci + 1}: ${dlMb} / ${totMb} MB (${pct}%)`
                      : `Đang tải luồng #${ci + 1}: ${dlMb} MB (${pct}%)`,
                  });
                }
              );
              if (res.sizeBytes < 8192 || res.contentType.includes('text/html')) continue;
              const check = await probeDownloadedVideo(candPath);

              if (check.hasVideo && check.hasAudio) {
                // Đã là tệp MP4 đầy đủ Hình + Tiếng!
                if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
                fs.renameSync(candPath, outPath);
                downloaded = true;
                break;
              }
              if (check.hasVideo && !check.hasAudio && !videoOnlyTmp) {
                videoOnlyTmp = candPath;
              }
              if (check.hasAudio && !check.hasVideo && !audioOnlyTmp) {
                audioOnlyTmp = candPath;
              }
              if (videoOnlyTmp && audioOnlyTmp) {
                break;
              }
            } catch {
              // thử luồng tiếp theo
            }
          }

          // Nếu bắt được cặp Video DASH + Audio DASH riêng -> ghép không nén bằng FFmpeg
          if (!downloaded && videoOnlyTmp && audioOnlyTmp) {
            sendUrlDownloadProgress({
              percent: 90,
              message: 'Đang ghép luồng Hình + Tiếng (FFmpeg không nén)...',
            });
            await execFileAsync(getFfmpegPath(), [
              '-y',
              '-i',
              videoOnlyTmp,
              '-i',
              audioOnlyTmp,
              '-map',
              '0:v:0',
              '-map',
              '1:a:0',
              '-c',
              'copy',
              '-movflags',
              '+faststart',
              outPath,
            ]);
            const mergedCheck = await probeDownloadedVideo(outPath);
            if (mergedCheck.hasVideo && mergedCheck.hasAudio) {
              downloaded = true;
            }
          }
        } finally {
          for (const tp of tempParts) {
            if (fs.existsSync(tp)) {
              try {
                fs.unlinkSync(tp);
              } catch {
                // ignore
              }
            }
          }
        }
      }
    } catch {
      downloaded = false;
    }
  }

  // TẦNG 2B: Fast No-Watermark API cho TikTok (và dự phòng Douyin)
  if (!downloaded && isDouyinOrTikTok) {
    try {
      const apiResp = await fetch(
        `https://www.tikwm.com/api/?url=${encodeURIComponent(targetUrl)}&hd=1`,
        {
          method: 'GET',
          headers: {
            'User-Agent': CHROME_DESKTOP_UA,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(20_000),
        }
      );
      if (apiResp.ok) {
        const json: any = await apiResp.json().catch(() => null);
        const mediaRaw: string = json?.data?.hdplay || json?.data?.play || '';
        if (json?.code === 0 && mediaRaw) {
          const mediaUrl = mediaRaw.startsWith('http')
            ? mediaRaw
            : `https://www.tikwm.com${mediaRaw.startsWith('/') ? '' : '/'}${mediaRaw}`;
          if (json?.data?.title && !resolvedTitle) {
            resolvedTitle = sanitizeFileName(String(json.data.title));
          }
          const { sizeBytes, contentType } = await streamUrlToFile(mediaUrl, outPath, {
            Referer: 'https://www.tikwm.com/',
          });
          if (sizeBytes > 10_240 && !contentType.includes('text/html')) {
            downloaded = true;
          }
        }
      }
    } catch {
      downloaded = false;
    }
  }

  // TẦNG 3: Công cụ đa nền tảng cục bộ yt-dlp (YouTube, Bilibili, Facebook, Douyin dự phòng kèm cookie Electron)
  if (!downloaded) {
    const ytdlpBin = await ensureYtDlpBinary();
    const ffmpegDir = path.dirname(getFfmpegPath());
    const titleFile = path.join(downloadDir, `zoren_title_${fileTag}.txt`);
    const cookieFile = path.join(downloadDir, `zoren_cookies_${fileTag}.txt`);

    const runYtDlp = async (extraArgs: string[] = []): Promise<void> => {
      if (fs.existsSync(outPath)) {
        try {
          fs.unlinkSync(outPath);
        } catch {
          // ignore
        }
      }
      const args = [
        '--no-playlist',
        '--no-warnings',
        '--ffmpeg-location',
        ffmpegDir,
        '-f',
        'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b',
        '--merge-output-format',
        'mp4',
        '--print-to-file',
        'title',
        titleFile,
        '-o',
        outPath,
        ...extraArgs,
        targetUrl,
      ];
      await execFileAsync(ytdlpBin, args, {
        windowsHide: true,
        timeout: 240_000,
        maxBuffer: 10 * 1024 * 1024,
      });
    };

    try {
      if (electronNetscapeCookies && isDouyin) {
        fs.writeFileSync(cookieFile, electronNetscapeCookies, 'utf8');
        await runYtDlp(['--cookies', cookieFile, '--user-agent', CHROME_DESKTOP_UA]);
      } else {
        await runYtDlp();
      }
      downloaded = fs.existsSync(outPath) && fs.statSync(outPath).size > 10_240;
    } catch (firstErr: any) {
      if (isDouyinOrTikTok) {
        let cookieOk = false;
        for (const browser of ['edge', 'chrome']) {
          try {
            await runYtDlp(['--cookies-from-browser', browser]);
            if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10_240) {
              cookieOk = true;
              break;
            }
          } catch {
            // thử trình duyệt tiếp theo
          }
        }
        downloaded = cookieOk;
      }
      if (!downloaded) {
        const msg = String(firstErr?.stderr || firstErr?.message || '').slice(0, 220);
        throw new Error(
          `Không thể tải video từ đường link này. Vui lòng kiểm tra link công khai hoặc tải video về máy rồi chọn từ máy tính. (${msg})`
        );
      }
    } finally {
      for (const tmpFile of [titleFile, cookieFile]) {
        if (fs.existsSync(tmpFile)) {
          try {
            if (tmpFile === titleFile) {
              const t = fs.readFileSync(tmpFile, 'utf8').trim();
              if (t && !resolvedTitle) resolvedTitle = sanitizeFileName(t);
            }
            fs.unlinkSync(tmpFile);
          } catch {
            // ignore
          }
        }
      }
    }
  }

  if (!downloaded || !fs.existsSync(outPath)) {
    throw new Error('Không thể tải được tệp video hợp lệ từ đường link đã dán.');
  }

  const { durationSec, hasVideo, hasAudio } = await probeDownloadedVideo(outPath);
  if (!hasVideo || !hasAudio) {
    try {
      fs.unlinkSync(outPath);
    } catch {
      // ignore
    }
    throw new Error(
      !hasVideo
        ? 'Đường link không trả về tệp video có hình ảnh hợp lệ (có thể link là ảnh trượt hoặc bị giới hạn riêng tư).'
        : 'Video tải về không có luồng âm thanh (không có tiếng để nhận diện và dịch). Vui lòng thử link khác hoặc tải video đầy đủ từ trình duyệt.'
    );
  }

  const stat = fs.statSync(outPath);
  const finalTitle = resolvedTitle || `Video_${fileTag.slice(0, 8)}`;
  sendUrlDownloadProgress({
    percent: 100,
    downloadedMb: +(stat.size / (1024 * 1024)).toFixed(1),
    totalMb: +(stat.size / (1024 * 1024)).toFixed(1),
    message: 'Tải video hoàn tất (100%)!',
  });
  return {
    path: outPath,
    name: `${finalTitle}.mp4`,
    title: finalTitle,
    sizeBytes: stat.size,
    durationSec,
  };
});
