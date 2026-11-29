import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { execFile } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import {
  CloudAssetRecord,
  CloudStorageStatus,
  CloudinaryStorageAdapter,
} from './cloudinary-storage';

const execFileAsync = promisify(execFile);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffmpegStaticPath: string = require('ffmpeg-static');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffprobeStaticPath: string = require('ffprobe-static').path;

@Injectable()
export class MediaStorageService {
  // Lưu tệp nhị phân ngoài web root theo đúng chuẩn bảo mật skill.md (Mục 5 - dòng 76)
  public readonly storageRoot: string;
  public readonly publicVideosRoot: string;
  public readonly cloudinary: CloudinaryStorageAdapter;
  private readonly logger = new Logger(MediaStorageService.name);
  private readonly signingSecret: string;

  constructor() {
    this.storageRoot = path.resolve(process.cwd(), 'storage');
    this.publicVideosRoot = path.resolve(process.cwd(), '..', 'frontend', 'public');
    const configuredSecret = (process.env.SESSION_SECRET || '').trim();
    if (!configuredSecret) {
      if ((process.env.NODE_ENV || '').toLowerCase() === 'production') {
        throw new Error('Thiếu SESSION_SECRET trong biến môi trường khi chạy production.');
      }
      this.signingSecret = crypto.randomBytes(32).toString('hex');
      this.logger.warn(
        'Chưa đặt SESSION_SECRET trong .env — đang dùng khóa tạm ngẫu nhiên cho phiên dev hiện tại.'
      );
    } else {
      this.signingSecret = configuredSecret;
    }

    for (const sub of [
      'raw-videos',
      'processed-videos',
      'extracted-audio',
      'dubbed-audio',
      'subtitles',
      'temp',
    ]) {
      const dir = path.join(this.storageRoot, sub);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    this.cloudinary = new CloudinaryStorageAdapter(this.storageRoot);

    // Dọn ngầm các tệp tạm .transcoding_*.mp4 còn sót lại từ các phiên cũ bị gián đoạn
    setImmediate(() => {
      this.cleanupStaleTranscodingFiles().catch(() => {});
    });
  }

  private async cleanupStaleTranscodingFiles(): Promise<void> {
    const rawRoot = path.join(this.storageRoot, 'raw-videos');
    if (!fs.existsSync(rawRoot)) return;
    const entries = await fs.promises.readdir(rawRoot, { withFileTypes: true });
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const userDir = path.join(rawRoot, entry.name);
      const files = await fs.promises.readdir(userDir).catch(() => []);
      for (const f of files) {
        if (f.includes('.transcoding_')) {
          const full = path.join(userDir, f);
          const st = await fs.promises.stat(full).catch(() => null);
          if (st && st.mtimeMs < cutoff) {
            await fs.promises.unlink(full).catch(() => {});
          }
        }
      }
    }
  }

  public getBackendOrigin(): string {
    if (process.env.BACKEND_PUBLIC_URL) {
      return process.env.BACKEND_PUBLIC_URL.replace(/\/$/, '');
    }
    const port = Number(process.env.PORT || 4000);
    return `http://localhost:${port}`;
  }

  public sanitizeStorageKey(rawKey: string): string {
    const cleaned = String(rawKey || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!cleaned || cleaned.includes('..') || !/^[a-zA-Z0-9_\-./]+$/.test(cleaned)) {
      throw new BadRequestException({
        message: 'Khóa lưu trữ tệp không hợp lệ.',
      });
    }
    return cleaned;
  }

  private signToken(purpose: 'PUT' | 'STREAM' | 'DOWNLOAD', key: string, expires: number): string {
    return crypto
      .createHmac('sha256', this.signingSecret)
      .update(`${purpose}:${key}:${expires}`)
      .digest('hex');
  }

  public verifySignedToken(
    purpose: 'PUT' | 'STREAM' | 'DOWNLOAD',
    key: string,
    expires: number,
    signature: string
  ): void {
    const now = Math.floor(Date.now() / 1000);
    if (!expires || Number.isNaN(expires) || now > expires) {
      throw new ForbiddenException({
        message: 'Đường dẫn Presigned URL đã hết thời hạn hiệu lực (TTL 15 phút).',
      });
    }
    const expected = this.signToken(purpose, key, expires);
    if (
      !signature ||
      signature.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    ) {
      throw new ForbiddenException({
        message: 'Chữ ký bảo mật Presigned URL không hợp lệ.',
      });
    }
  }

  // Lượng tử hóa thời점 hết hạn theo khung 5 phút để URL phát video không đổi liên tục mỗi lần polling (tránh nhấp nháy remount thẻ <video>)
  private computeStableExpiry(ttlSeconds = 900): number {
    const now = Math.floor(Date.now() / 1000);
    const windowSec = 300;
    return Math.ceil((now + ttlSeconds) / windowSec) * windowSec;
  }

  // SKILL 2 & SKILL 8: Cấp Presigned Upload URL sống tối đa 15 phút (900 giây)
  public createPresignedUploadUrl(storageKey: string, ttlSeconds = 900): {
    uploadUrl: string;
    expiresAt: number;
  } {
    const safeKey = this.sanitizeStorageKey(storageKey);
    const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = this.signToken('PUT', safeKey, expiresAt);
    const uploadUrl = `${this.getBackendOrigin()}/api/v1/storage/presigned-upload?key=${encodeURIComponent(
      safeKey
    )}&expires=${expiresAt}&sig=${sig}`;
    return { uploadUrl, expiresAt };
  }

  public isCloudEnabled(): boolean {
    return this.cloudinary.isEnabled();
  }

  public getCloudStatus(): CloudStorageStatus {
    return this.cloudinary.getStatus();
  }

  public getCloudAssetUrl(storageKey?: string | null): string | null {
    if (!storageKey || storageKey.startsWith('/videos/')) return null;
    try {
      const safeKey = this.sanitizeStorageKey(storageKey);
      return this.cloudinary.getRecord(safeKey)?.secureUrl || null;
    } catch {
      return null;
    }
  }

  public getBucketNameForDb(): string {
    const status = this.cloudinary.getStatus();
    if (status.provider === 'cloudinary' && status.cloudName) {
      return `cloudinary:${status.cloudName}`;
    }
    return process.env.CLOUD_STORAGE_BUCKET || 'zoren-ai-media-bucket';
  }

  public getCdnUrlForDb(storageKey?: string | null): string {
    const cloudUrl = this.getCloudAssetUrl(storageKey);
    if (cloudUrl) return cloudUrl;
    return process.env.CDN_DOMAIN || this.getBackendOrigin();
  }

  public rememberCloudAsset(
    storageKey: string,
    cdnUrl?: string | null,
    bytes?: number | null
  ): void {
    try {
      const safeKey = this.sanitizeStorageKey(storageKey);
      this.cloudinary.rememberFromDbRow(safeKey, cdnUrl, bytes);
    } catch {
      // Bỏ qua key không hợp lệ
    }
  }

  public flushCloudIndex(): void {
    this.cloudinary.flushIndexToDisk();
  }

  public async syncToCloudIfEnabled(
    storageKey?: string | null,
    diskPathOverride?: string,
    options?: { compressIfOversize?: boolean }
  ): Promise<CloudAssetRecord | null> {
    if (!storageKey || storageKey.startsWith('/videos/') || !this.cloudinary.isEnabled()) {
      return null;
    }
    try {
      const safeKey = this.sanitizeStorageKey(storageKey);
      const localPath = diskPathOverride || this.resolveDiskPath(safeKey, false);
      if (!fs.existsSync(localPath)) return null;
      return await this.cloudinary.uploadLocalFile(safeKey, localPath, options);
    } catch (err: any) {
      this.logger.warn(
        `[Cloudinary] Không thể đồng bộ '${storageKey}' lên Cloud (giữ fallback local): ${
          err?.message || err
        }`
      );
      return null;
    }
  }

  public async ensureLocalFileForProcessing(storageKey: string): Promise<string> {
    const safeKey = this.sanitizeStorageKey(storageKey);
    const localPath = this.resolveDiskPath(safeKey, false);
    if (fs.existsSync(localPath) && fs.statSync(localPath).size > 0) {
      return localPath;
    }
    if (this.cloudinary.isEnabled()) {
      const ok = await this.cloudinary.downloadToDisk(safeKey, localPath).catch(() => false);
      if (ok && fs.existsSync(localPath)) {
        return localPath;
      }
    }
    throw new NotFoundException({
      message: 'Không tìm thấy tệp phương tiện trong kho lưu trữ.',
    });
  }

  private statStorageFile(storageKey: string): { safeKey: string; mtimeVersion: number } | null {
    const safeKey = this.sanitizeStorageKey(storageKey);
    const diskCandidate = path.resolve(this.storageRoot, safeKey);
    try {
      const stat = fs.statSync(diskCandidate);
      if (!stat.isFile()) return null;
      return { safeKey, mtimeVersion: Math.floor(stat.mtimeMs) };
    } catch {
      return null;
    }
  }

  // SKILL 8: Cấp Signed Stream URL (ưu tiên trực tiếp Cloudinary CDN khi đã bật, hoặc Backend Range stream)
  public createSignedStreamUrl(storageKey?: string | null, ttlSeconds = 900): string | null {
    if (!storageKey || storageKey.startsWith('/videos/')) {
      return null;
    }
    const safeKey = this.sanitizeStorageKey(storageKey);
    if (this.cloudinary.isEnabled()) {
      const cloudRec = this.cloudinary.getRecord(safeKey);
      if (cloudRec?.secureUrl) {
        return cloudRec.secureUrl;
      }
    }
    const fileInfo = this.statStorageFile(safeKey);
    if (!fileInfo) {
      return null;
    }
    const expiresAt = this.computeStableExpiry(ttlSeconds);
    const sig = this.signToken('STREAM', fileInfo.safeKey, expiresAt);
    return `${this.getBackendOrigin()}/api/v1/storage/stream?key=${encodeURIComponent(
      fileInfo.safeKey
    )}&expires=${expiresAt}&sig=${sig}&v=${fileInfo.mtimeVersion}`;
  }

  // SKILL 8: Cấp Signed Download URL (StorageController phục vụ cả file local lẫn proxy từ Cloudinary với tên Unicode chuẩn)
  public createSignedDownloadUrl(
    storageKey?: string | null,
    downloadFilename = 'video-chuyen-ngu.mp4',
    ttlSeconds = 900
  ): string | null {
    if (!storageKey || storageKey.startsWith('/videos/')) return null;
    const safeKey = this.sanitizeStorageKey(storageKey);
    const fileInfo = this.statStorageFile(safeKey);
    const cloudRec = this.cloudinary.isEnabled() ? this.cloudinary.getRecord(safeKey) : null;
    if (!fileInfo && !cloudRec?.secureUrl) {
      return null;
    }
    const expiresAt = this.computeStableExpiry(ttlSeconds);
    const sig = this.signToken('DOWNLOAD', safeKey, expiresAt);
    const ver = fileInfo?.mtimeVersion || cloudRec?.version || cloudRec?.updatedAt || Date.now();
    return `${this.getBackendOrigin()}/api/v1/storage/download?key=${encodeURIComponent(
      safeKey
    )}&filename=${encodeURIComponent(downloadFilename)}&expires=${expiresAt}&sig=${sig}&v=${ver}`;
  }

  // Giải mã đường dẫn vật lý trên ổ đĩa an toàn (chống Path Traversal 100%)
  public resolveDiskPath(storageKey: string, mustExist = true): string {
    const cleaned = String(storageKey || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!cleaned || cleaned.includes('..')) {
      throw new BadRequestException({ message: 'Đường dẫn tệp không hợp lệ.' });
    }

    let resolved: string;
    if (cleaned.startsWith('videos/')) {
      resolved = path.resolve(this.publicVideosRoot, cleaned);
      if (!resolved.startsWith(this.publicVideosRoot)) {
        throw new ForbiddenException({ message: 'Truy cập đường dẫn bị từ chối.' });
      }
    } else {
      const safeKey = this.sanitizeStorageKey(cleaned);
      resolved = path.resolve(this.storageRoot, safeKey);
      if (!resolved.startsWith(this.storageRoot)) {
        throw new ForbiddenException({ message: 'Truy cập kho lưu trữ bị từ chối.' });
      }
    }

    if (mustExist && !fs.existsSync(resolved)) {
      throw new NotFoundException({
        message: 'Không tìm thấy tệp phương tiện trong kho lưu trữ.',
      });
    }
    return resolved;
  }

  // Kiểm tra nhanh thông số bằng ffprobe và chỉ remux siêu tốc (-c:v copy) khi cần, tuyệt đối không chặn upload bằng transcode nặng
  public async ensureBrowserPlayableVideo(
    storageKey: string,
    browserCanPlay?: boolean
  ): Promise<{
    normalizedStorageKey: string;
    durationSeconds: number;
    fileSizeBytes: number;
  }> {
    const safeKey = this.sanitizeStorageKey(storageKey);
    const inputPath = this.resolveDiskPath(safeKey, true);
    const ext = path.extname(inputPath).toLowerCase();
    const inputStat = await fs.promises.stat(inputPath);

    let durationSeconds = 60;
    let videoCodec = '';
    let audioCodec = '';

    try {
      const { stdout } = await execFileAsync(
        ffprobeStaticPath,
        [
          '-v',
          'quiet',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          inputPath,
        ],
        { timeout: 15000 }
      );
      const probe = JSON.parse(stdout || '{}');
      const streams: any[] = probe.streams || [];
      const vStream = streams.find((s) => s.codec_type === 'video');
      const aStream = streams.find((s) => s.codec_type === 'audio');
      const fmtDur = Number(probe?.format?.duration || vStream?.duration || 0);
      if (fmtDur > 0) {
        durationSeconds = Math.max(1, Math.round(fmtDur));
      }
      videoCodec = String(vStream?.codec_name || '').toLowerCase();
      audioCodec = String(aStream?.codec_name || '').toLowerCase();
    } catch {
      // Nếu ffprobe gặp container lạ vẫn giữ nguyên tệp gốc để xử lý trực tiếp ở pipeline AI
    }

    const modernMp4VideoCodecs = new Set(['h264', 'av1', 'vp9', 'vp8', 'hevc']);
    const modernWebmVideoCodecs = new Set(['vp8', 'vp9', 'av1']);
    const mp4AudioCodecs = new Set(['', 'aac', 'mp3', 'opus', 'flac']);
    const webmAudioCodecs = new Set(['', 'opus', 'vorbis']);

    const isInstantPlayableMp4 =
      ext === '.mp4' &&
      (browserCanPlay === true ||
        (modernMp4VideoCodecs.has(videoCodec) && mp4AudioCodecs.has(audioCodec)));

    const isInstantPlayableWebm =
      ext === '.webm' &&
      (browserCanPlay === true ||
        (modernWebmVideoCodecs.has(videoCodec) && webmAudioCodecs.has(audioCodec)));

    if (isInstantPlayableMp4 || isInstantPlayableWebm) {
      return {
        normalizedStorageKey: safeKey,
        durationSeconds,
        fileSizeBytes: inputStat.size,
      };
    }

    // Với .mov/.mkv dùng codec hiện đại: chỉ remux container sang .mp4 (-c:v copy, hoàn tất trong 0.5-2s, không nén lại)
    const normalizedKey = safeKey.replace(/\.[^/.]+$/, '') + '.mp4';
    const targetMp4Path = this.resolveDiskPath(normalizedKey, false);
    const tempTranscodePath = targetMp4Path + `.transcoding_${Date.now()}.mp4`;

    try {
      if ((ext === '.mov' || ext === '.mkv') && modernMp4VideoCodecs.has(videoCodec)) {
        const audioCopyOk = audioCodec === '' || audioCodec === 'aac' || audioCodec === 'mp3';
        await execFileAsync(
          ffmpegStaticPath,
          [
            '-y',
            '-i',
            inputPath,
            '-map',
            '0:v:0',
            '-map',
            '0:a:0?',
            '-c:v',
            'copy',
            ...(audioCopyOk ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k']),
            '-movflags',
            '+faststart',
            tempTranscodePath,
          ],
          { maxBuffer: 20 * 1024 * 1024, timeout: 25000 }
        );
      } else if (browserCanPlay === false && inputStat.size <= 80 * 1024 * 1024) {
        // Chỉ transcode nhanh khi trình duyệt không giải mã được VÀ tệp nhỏ <= 80MB
        await execFileAsync(
          ffmpegStaticPath,
          [
            '-y',
            '-i',
            inputPath,
            '-map',
            '0:v:0',
            '-map',
            '0:a:0?',
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-crf',
            '23',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-b:a',
            '160k',
            '-movflags',
            '+faststart',
            tempTranscodePath,
          ],
          { maxBuffer: 20 * 1024 * 1024, timeout: 45000 }
        );
      }

      if (fs.existsSync(tempTranscodePath) && fs.statSync(tempTranscodePath).size > 512) {
        await fs.promises.rename(tempTranscodePath, targetMp4Path);
        if (inputPath !== targetMp4Path && fs.existsSync(inputPath)) {
          await fs.promises.unlink(inputPath).catch(() => {});
        }
        const finalStat = await fs.promises.stat(targetMp4Path);
        return {
          normalizedStorageKey: normalizedKey,
          durationSeconds,
          fileSizeBytes: finalStat.size,
        };
      }
    } catch {
      // Nếu remux/transcode lỗi hoặc quá thời gian, trả về ngay tệp gốc để không làm treo quy trình
    } finally {
      if (fs.existsSync(tempTranscodePath)) {
        await fs.promises.unlink(tempTranscodePath).catch(() => {});
      }
    }

    return {
      normalizedStorageKey: safeKey,
      durationSeconds,
      fileSizeBytes: inputStat.size,
    };
  }

  public deleteRawFilesByVideoId(userId: string, videoId: string): void {
    try {
      const safeUser = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const safeVid = String(videoId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeUser || !safeVid) return;
      const userDir = path.resolve(this.storageRoot, 'raw-videos', safeUser);
      if (!userDir.startsWith(this.storageRoot) || !fs.existsSync(userDir)) return;
      for (const f of fs.readdirSync(userDir)) {
        if (f.startsWith(`${safeVid}.`)) {
          fs.unlinkSync(path.join(userDir, f));
        }
      }
    } catch {
      // Bỏ qua lỗi dọn tệp lẻ
    }
  }

  private readonly inFlightVariantRemuxes = new Map<
    string,
    Promise<{ variantKey: string; created: boolean }>
  >();

  public deriveOriginalAudioVariantKey(mainOutputKey?: string | null): string {
    const raw = String(mainOutputKey || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!raw) return '';
    return raw.replace(/\.mp4$/i, '') + '_orig_audio.mp4';
  }

  public exists(storageKey?: string | null): boolean {
    try {
      const normalized = this.sanitizeStorageKey(String(storageKey || ''));
      if (!normalized) return false;
      if (this.cloudinary.isEnabled() && this.cloudinary.getRecord(normalized)?.secureUrl) {
        return true;
      }
      this.resolveDiskPath(normalized, true);
      return true;
    } catch {
      return false;
    }
  }

  public async ensureOriginalAudioVariant(
    mainOutputKey: string,
    sourceVideoKey: string
  ): Promise<{ variantKey: string; created: boolean }> {
    const variantKey = this.deriveOriginalAudioVariantKey(mainOutputKey);
    if (!variantKey) {
      throw new BadRequestException('Không xác định được khóa lưu trữ video thành phẩm.');
    }

    const existingPromise = this.inFlightVariantRemuxes.get(variantKey);
    if (existingPromise) {
      return existingPromise;
    }

    const task = (async () => {
      const variantPath = this.resolveDiskPath(variantKey, false);

      if (fs.existsSync(variantPath) && fs.statSync(variantPath).size > 0) {
        await this.syncToCloudIfEnabled(variantKey, variantPath);
        return { variantKey, created: false };
      }

      if (this.cloudinary.isEnabled() && this.cloudinary.getRecord(variantKey)?.secureUrl) {
        return { variantKey, created: false };
      }

      const mainPath = await this.ensureLocalFileForProcessing(mainOutputKey);
      const sourcePath = await this.ensureLocalFileForProcessing(sourceVideoKey);

      let sourceAudioCodec = '';
      let hasSourceAudio = true;
      try {
        const { stdout } = await execFileAsync(
          ffprobeStaticPath,
          [
            '-v',
            'quiet',
            '-print_format',
            'json',
            '-show_streams',
            sourcePath,
          ],
          { timeout: 15000 }
        );
        const probe = JSON.parse(stdout || '{}');
        const streams: any[] = probe.streams || [];
        const aStream = streams.find((s) => s.codec_type === 'audio');
        hasSourceAudio = Boolean(aStream);
        sourceAudioCodec = String(aStream?.codec_name || '').toLowerCase().trim();
      } catch {
        hasSourceAudio = true;
      }

      if (!hasSourceAudio) {
        throw new BadRequestException(
          'Video gốc không có rãnh âm thanh để tạo bản giữ nguyên âm gốc.'
        );
      }

      const mainStat = fs.statSync(mainPath);
      const statfsFn = (fs as any).statfsSync;
      if (typeof statfsFn === 'function') {
        try {
          const statfs = statfsFn.call(fs, path.dirname(variantPath));
          const freeBytes = Number(statfs.bavail) * Number(statfs.bsize);
          const safetyBufferBytes = 1_500_000_000;
          if (freeBytes < mainStat.size + safetyBufferBytes) {
            const freeGb = (freeBytes / 1024 ** 3).toFixed(2);
            const needGb = ((mainStat.size + safetyBufferBytes) / 1024 ** 3).toFixed(2);
            throw new BadRequestException(
              `Ổ đĩa hiện còn ${freeGb} GB trống, cần tối thiểu ${needGb} GB để tạo bản âm thanh gốc song song (-c:v copy).`
            );
          }
        } catch (err) {
          if (err instanceof BadRequestException) throw err;
        }
      }

      fs.mkdirSync(path.dirname(variantPath), { recursive: true });
      const tmpPath = variantPath.replace(/\.mp4$/i, '') + `.remux.${Date.now()}.tmp.mp4`;
      const copyOk = new Set(['aac', 'mp3', 'alac']).has(sourceAudioCodec);
      const codecAttempts: string[][] = copyOk
        ? [
            ['-c:a', 'copy'],
            ['-c:a', 'aac', '-b:a', '192k'],
          ]
        : [['-c:a', 'aac', '-b:a', '192k']];

      let remuxSucceeded = false;
      let lastErr: any = null;
      try {
        for (const aArgs of codecAttempts) {
          try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            await execFileAsync(
              ffmpegStaticPath,
              [
                '-y',
                '-i',
                mainPath,
                '-i',
                sourcePath,
                '-map',
                '0:v:0',
                '-map',
                '1:a:0',
                '-c:v',
                'copy',
                ...aArgs,
                '-sn',
                '-shortest',
                '-movflags',
                '+faststart',
                tmpPath,
              ],
              { timeout: 600000, maxBuffer: 16 * 1024 * 1024 }
            );
            if (fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 0) {
              fs.renameSync(tmpPath, variantPath);
              remuxSucceeded = true;
              break;
            }
          } catch (err) {
            lastErr = err;
          }
        }
      } finally {
        if (!remuxSucceeded && fs.existsSync(tmpPath)) {
          try {
            fs.unlinkSync(tmpPath);
          } catch {
            // ignore cleanup failure
          }
        }
      }

      if (!remuxSucceeded) {
        throw new BadRequestException(
          `Không thể ghép lại âm thanh gốc vào video đã phụ đề: ${lastErr?.message || 'FFmpeg remux thất bại'}`
        );
      }

      return { variantKey, created: true };
    })().finally(() => {
      this.inFlightVariantRemuxes.delete(variantKey);
    });

    this.inFlightVariantRemuxes.set(variantKey, task);
    const out = await task;
    await this.syncToCloudIfEnabled(variantKey);
    return out;
  }

  public deleteStoredKeys(keys: Array<string | null | undefined>): void {
    for (const rawKey of keys) {
      if (!rawKey || rawKey.startsWith('/videos/')) continue;
      try {
        const safeKey = this.sanitizeStorageKey(rawKey);
        const diskPath = path.resolve(this.storageRoot, safeKey);
        if (diskPath.startsWith(this.storageRoot) && fs.existsSync(diskPath)) {
          fs.unlinkSync(diskPath);
        }
        void this.cloudinary.deleteRemoteAsset(safeKey);
        // Dọn kèm tệp .vtt tương ứng nếu là khóa .srt
        if (safeKey.toLowerCase().endsWith('.srt')) {
          const vttKey = safeKey.replace(/\.srt$/i, '.vtt');
          const vttPath = diskPath.replace(/\.srt$/i, '.vtt');
          if (vttPath.startsWith(this.storageRoot) && fs.existsSync(vttPath)) {
            fs.unlinkSync(vttPath);
          }
          void this.cloudinary.deleteRemoteAsset(vttKey);
        }
      } catch {
        // Bỏ qua lỗi dọn tệp lẻ
      }
    }
  }

  public getMimeType(filePath: string): string {
    const ext = path.extname(filePath).toLowerCase();
    switch (ext) {
      case '.mp4':
        return 'video/mp4';
      case '.mov':
        return 'video/quicktime';
      case '.mkv':
        return 'video/x-matroska';
      case '.webm':
        return 'video/webm';
      case '.mp3':
        return 'audio/mpeg';
      case '.wav':
        return 'audio/wav';
      case '.vtt':
        return 'text/vtt; charset=utf-8';
      case '.srt':
        return 'application/x-subrip; charset=utf-8';
      default:
        return 'application/octet-stream';
    }
  }
}
