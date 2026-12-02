import { Logger } from '@nestjs/common';
import { execFile } from 'child_process';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';
import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';
import * as path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffmpegStaticPath: string = require('ffmpeg-static');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffprobeStaticPath: string = require('ffprobe-static').path;

export interface CloudAssetRecord {
  storageKey: string;
  publicId: string;
  resourceType: 'video' | 'raw' | 'image';
  format?: string;
  secureUrl: string;
  bytes: number;
  version?: number | string;
  compressedForCloud?: boolean;
  originalBytes?: number;
  updatedAt: number;
}

export interface CloudStorageStatus {
  provider: 'cloudinary' | 'local';
  driverSetting: string;
  configured: boolean;
  cloudName: string | null;
  folder: string;
  maxVideoMb: number;
  purgeLocalAfterUpload: boolean;
  indexedAssetsCount: number;
}

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac']);
const VIDEO_OR_AUDIO_EXTS = new Set([...VIDEO_EXTS, ...AUDIO_EXTS]);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

export class CloudinaryStorageAdapter {
  private readonly logger = new Logger(CloudinaryStorageAdapter.name);
  private readonly indexFilePath: string;
  private readonly indexMap = new Map<string, CloudAssetRecord>();
  private initializedSdk = false;

  constructor(private readonly storageRoot: string) {
    this.indexFilePath = path.join(this.storageRoot, '.cloud-index.json');
    this.loadIndexFromDisk();
    this.configureSdkIfReady();
  }

  public get driverSetting(): string {
    return (process.env.STORAGE_DRIVER || 'auto').trim().toLowerCase();
  }

  public get folder(): string {
    const raw = (process.env.CLOUDINARY_FOLDER || 'zoren-ai-studio').trim();
    return raw.replace(/^\/+|\/+$/g, '') || 'zoren-ai-studio';
  }

  public get purgeLocalAfterUpload(): boolean {
    return (process.env.CLOUDINARY_PURGE_LOCAL || '').trim().toLowerCase() === 'true';
  }

  public get maxVideoMb(): number {
    const raw = Number(process.env.CLOUDINARY_MAX_VIDEO_MB || 95);
    if (!Number.isFinite(raw) || raw < 10) return 95;
    return Math.round(raw);
  }

  public get maxVideoBytes(): number {
    return this.maxVideoMb * 1024 * 1024;
  }

  private resolveCredentials(): {
    cloudName: string;
    apiKey: string;
    apiSecret: string;
  } | null {
    let cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
    let apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
    let apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();

    const cloudinaryUrl = (process.env.CLOUDINARY_URL || '').trim();
    if ((!cloudName || !apiKey || !apiSecret) && cloudinaryUrl.startsWith('cloudinary://')) {
      try {
        const parsed = new URL(cloudinaryUrl);
        cloudName = cloudName || parsed.hostname;
        apiKey = apiKey || decodeURIComponent(parsed.username);
        apiSecret = apiSecret || decodeURIComponent(parsed.password);
      } catch {
        // Bỏ qua CLOUDINARY_URL sai cú pháp
      }
    }

    if (!cloudName || !apiKey || !apiSecret) {
      return null;
    }
    return { cloudName, apiKey, apiSecret };
  }

  private configureSdkIfReady(): boolean {
    const creds = this.resolveCredentials();
    if (!creds || this.driverSetting === 'local') {
      return false;
    }
    if (!this.initializedSdk) {
      cloudinary.config({
        cloud_name: creds.cloudName,
        api_key: creds.apiKey,
        api_secret: creds.apiSecret,
        secure: true,
      });
      this.initializedSdk = true;
    }
    return true;
  }

  public isEnabled(): boolean {
    if (this.driverSetting === 'local') return false;
    return this.configureSdkIfReady();
  }

  public getStatus(): CloudStorageStatus {
    const creds = this.resolveCredentials();
    const enabled = this.isEnabled();
    return {
      provider: enabled ? 'cloudinary' : 'local',
      driverSetting: this.driverSetting,
      configured: Boolean(creds),
      cloudName: creds?.cloudName || null,
      folder: this.folder,
      maxVideoMb: this.maxVideoMb,
      purgeLocalAfterUpload: this.purgeLocalAfterUpload,
      indexedAssetsCount: this.indexMap.size,
    };
  }

  public getTargetDescriptor(safeKey: string): {
    publicId: string;
    resourceType: 'video' | 'raw' | 'image';
    format?: string;
  } {
    const cleanKey = safeKey.replace(/^\/+/, '');
    const ext = path.extname(cleanKey).toLowerCase();
    if (VIDEO_OR_AUDIO_EXTS.has(ext)) {
      const noExt = cleanKey.slice(0, -ext.length);
      return {
        publicId: `${this.folder}/${noExt}`,
        resourceType: 'video',
        format: ext.slice(1),
      };
    }
    if (IMAGE_EXTS.has(ext)) {
      const noExt = cleanKey.slice(0, -ext.length);
      return {
        publicId: `${this.folder}/${noExt}`,
        resourceType: 'image',
        format: ext.slice(1),
      };
    }
    return {
      publicId: `${this.folder}/${cleanKey}`,
      resourceType: 'raw',
    };
  }

  public getRecord(safeKey: string): CloudAssetRecord | null {
    return this.indexMap.get(safeKey) || null;
  }

  public rememberFromDbRow(
    safeKey: string,
    cdnUrl?: string | null,
    bytes?: number | null
  ): void {
    const cleanUrl = String(cdnUrl || '').trim();
    if (!cleanUrl || !cleanUrl.includes('res.cloudinary.com/')) {
      return;
    }
    if (this.indexMap.has(safeKey)) {
      return;
    }
    const target = this.getTargetDescriptor(safeKey);
    this.indexMap.set(safeKey, {
      storageKey: safeKey,
      publicId: target.publicId,
      resourceType: target.resourceType,
      format: target.format,
      secureUrl: cleanUrl,
      bytes: Number(bytes) || 0,
      updatedAt: Date.now(),
    });
  }

  public flushIndexToDisk(): void {
    try {
      const obj: Record<string, CloudAssetRecord> = {};
      for (const [k, v] of this.indexMap.entries()) {
        obj[k] = v;
      }
      const tmpPath = `${this.indexFilePath}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.indexFilePath);
    } catch (err: any) {
      this.logger.warn(`Không thể ghi .cloud-index.json: ${err?.message || err}`);
    }
  }

  private loadIndexFromDisk(): void {
    try {
      if (!fs.existsSync(this.indexFilePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.indexFilePath, 'utf-8'));
      if (raw && typeof raw === 'object') {
        for (const [key, val] of Object.entries(raw)) {
          if (val && typeof val === 'object' && (val as any).secureUrl) {
            this.indexMap.set(key, val as CloudAssetRecord);
          }
        }
      }
    } catch {
      // Bỏ qua file index hỏng
    }
  }

  public async ping(): Promise<{ ok: boolean; cloudName: string | null; detail?: any }> {
    if (!this.isEnabled()) {
      return { ok: false, cloudName: null, detail: 'Chưa cấu hình CLOUDINARY_* trong .env' };
    }
    const status = this.getStatus();
    const res = await cloudinary.api.ping();
    return { ok: res?.status === 'ok', cloudName: status.cloudName, detail: res };
  }

  private async probeDurationSeconds(mediaPath: string): Promise<number> {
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
          mediaPath,
        ],
        { timeout: 15000 }
      );
      const parsed = JSON.parse(stdout || '{}');
      const vStream = (parsed.streams || []).find((s: any) => s.codec_type === 'video');
      const dur = Number(parsed?.format?.duration || vStream?.duration || 0);
      return dur > 0.5 ? dur : 60;
    } catch {
      return 60;
    }
  }

  private cachedNvencAvailable: boolean | null = null;

  private async isNvencAvailable(): Promise<boolean> {
    if (this.cachedNvencAvailable !== null) {
      return this.cachedNvencAvailable;
    }
    try {
      await execFileAsync(
        ffmpegStaticPath,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          'color=c=black:s=256x144:d=0.2',
          '-c:v',
          'h264_nvenc',
          '-f',
          'null',
          '-',
        ],
        { timeout: 8000 }
      );
      this.cachedNvencAvailable = true;
    } catch {
      this.cachedNvencAvailable = false;
    }
    return this.cachedNvencAvailable;
  }

  public async compressMediaForCloud(
    inputPath: string,
    maxBytes = this.maxVideoBytes
  ): Promise<{ tempPath: string; finalBytes: number } | null> {
    const ext = path.extname(inputPath).toLowerCase();
    const origBytes = fs.statSync(inputPath).size;
    if (origBytes <= maxBytes) return null;

    const durationSec = await this.probeDurationSeconds(inputPath);
    const outExt = AUDIO_EXTS.has(ext) ? '.mp3' : '.mp4';
    const tempPath = `${inputPath}.cloud_comp_${Date.now()}${outExt}`;

    const runAudioCompress = async (bitrateKbps: number) => {
      await execFileAsync(
        ffmpegStaticPath,
        [
          '-y',
          '-i',
          inputPath,
          '-vn',
          '-c:a',
          'libmp3lame',
          '-b:a',
          `${bitrateKbps}k`,
          tempPath,
        ],
        { timeout: 600000, maxBuffer: 16 * 1024 * 1024 }
      );
    };

    const useNvenc = !AUDIO_EXTS.has(ext) && (await this.isNvencAvailable());

    const runVideoCompress = async (safetyRatio: number) => {
      const targetBytes = Math.floor(maxBytes * safetyRatio);
      const audioKbps = durationSec <= 1800 ? 128 : durationSec <= 5400 ? 96 : 64;
      const totalKbps = (targetBytes * 8) / (Math.max(1, durationSec) * 1000);
      const videoKbps = Math.max(220, Math.floor(totalKbps - audioKbps));
      const maxShortSide = videoKbps < 850 ? 480 : videoKbps < 2200 ? 720 : 1080;
      const scaleFilter = `scale=w='if(gte(iw,ih),-2,min(iw,${maxShortSide}))':h='if(gte(iw,ih),min(ih,${maxShortSide}),-2)'`;

      const buildArgs = (encoder: 'h264_nvenc' | 'libx264') => [
        '-y',
        '-i',
        inputPath,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        scaleFilter,
        ...(encoder === 'h264_nvenc'
          ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr']
          : ['-c:v', 'libx264', '-preset', 'veryfast']),
        '-b:v',
        `${videoKbps}k`,
        '-maxrate',
        `${Math.floor(videoKbps * 1.15)}k`,
        '-bufsize',
        `${Math.floor(videoKbps * 2)}k`,
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        `${audioKbps}k`,
        '-movflags',
        '+faststart',
        tempPath,
      ];

      if (useNvenc) {
        try {
          await execFileAsync(ffmpegStaticPath, buildArgs('h264_nvenc'), {
            timeout: 1_800_000,
            maxBuffer: 24 * 1024 * 1024,
          });
          return;
        } catch {
          if (fs.existsSync(tempPath)) {
            try {
              fs.unlinkSync(tempPath);
            } catch {
              // ignore cleanup
            }
          }
        }
      }

      await execFileAsync(ffmpegStaticPath, buildArgs('libx264'), {
        timeout: 1_800_000,
        maxBuffer: 24 * 1024 * 1024,
      });
    };

    try {
      if (AUDIO_EXTS.has(ext)) {
        const targetKbps = Math.max(
          48,
          Math.min(128, Math.floor(((maxBytes * 0.9 * 8) / (durationSec * 1000))))
        );
        await runAudioCompress(targetKbps);
      } else {
        await runVideoCompress(0.9);
        if (fs.existsSync(tempPath) && fs.statSync(tempPath).size > maxBytes) {
          fs.unlinkSync(tempPath);
          await runVideoCompress(0.74);
        }
      }

      if (fs.existsSync(tempPath)) {
        const finalBytes = fs.statSync(tempPath).size;
        if (finalBytes > 0 && finalBytes <= maxBytes) {
          return { tempPath, finalBytes };
        }
        fs.unlinkSync(tempPath);
      }
    } catch (err) {
      if (fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch {
          // ignore cleanup failure
        }
      }
      throw err;
    }

    return null;
  }

  public async uploadLocalFile(
    safeKey: string,
    diskPath: string,
    options?: { compressIfOversize?: boolean }
  ): Promise<CloudAssetRecord | null> {
    if (!this.isEnabled() || !fs.existsSync(diskPath)) {
      return null;
    }

    const stat = fs.statSync(diskPath);
    if (stat.size <= 0) return null;

    const target = this.getTargetDescriptor(safeKey);
    const shouldCompress = options?.compressIfOversize !== false;
    let uploadSourcePath = diskPath;
    let compressedTempPath: string | null = null;
    let uploadBytes = stat.size;

    if (shouldCompress && target.resourceType === 'video' && stat.size > this.maxVideoBytes) {
      const origMb = (stat.size / (1024 * 1024)).toFixed(1);
      this.logger.log(
        `[Cloudinary] '${safeKey}' (${origMb} MB) vượt ngưỡng ${this.maxVideoMb} MB -> đang tự động nén tối ưu trước khi tải lên Cloud...`
      );
      const comp = await this.compressMediaForCloud(diskPath, this.maxVideoBytes);
      if (comp) {
        compressedTempPath = comp.tempPath;
        uploadSourcePath = comp.tempPath;
        uploadBytes = comp.finalBytes;
        this.logger.log(
          `[Cloudinary] Đã nén xong '${safeKey}': ${origMb} MB -> ${(
            comp.finalBytes /
            (1024 * 1024)
          ).toFixed(1)} MB (<= ${this.maxVideoMb} MB).`
        );
      }
    }

    const uploadOpts: Record<string, any> = {
      resource_type: target.resourceType,
      public_id: target.publicId,
      overwrite: true,
      invalidate: true,
      use_filename: false,
      unique_filename: false,
    };

    try {
      let uploadRes: UploadApiResponse;
      if (target.resourceType === 'video' && uploadBytes > 20 * 1024 * 1024) {
        uploadRes = await new Promise<UploadApiResponse>((resolve, reject) => {
          cloudinary.uploader.upload_large(
            uploadSourcePath,
            { ...uploadOpts, chunk_size: 20 * 1024 * 1024 },
            (err, result) => {
              if (err || !result) return reject(err || new Error('Cloudinary upload_large thất bại'));
              resolve(result);
            }
          );
        });
      } else {
        uploadRes = await cloudinary.uploader.upload(uploadSourcePath, uploadOpts);
      }

      const record: CloudAssetRecord = {
        storageKey: safeKey,
        publicId: uploadRes.public_id || target.publicId,
        resourceType: target.resourceType,
        format: uploadRes.format || target.format,
        secureUrl: uploadRes.secure_url,
        bytes: Number(uploadRes.bytes || uploadBytes),
        version: uploadRes.version,
        compressedForCloud: Boolean(compressedTempPath),
        originalBytes: stat.size,
        updatedAt: Date.now(),
      };
      this.indexMap.set(safeKey, record);
      this.flushIndexToDisk();

      if (this.purgeLocalAfterUpload) {
        try {
          fs.unlinkSync(diskPath);
        } catch {
          // Giữ nguyên nếu file đang mở
        }
      }

      return record;
    } finally {
      if (compressedTempPath && fs.existsSync(compressedTempPath)) {
        try {
          fs.unlinkSync(compressedTempPath);
        } catch {
          // ignore temp cleanup failure
        }
      }
    }
  }

  public async downloadToDisk(safeKey: string, destDiskPath: string): Promise<boolean> {
    const rec = this.getRecord(safeKey);
    if (!rec?.secureUrl) return false;

    fs.mkdirSync(path.dirname(destDiskPath), { recursive: true });
    const tmpDest = `${destDiskPath}.dl_${Date.now()}.tmp`;
    const client = rec.secureUrl.startsWith('https:') ? https : http;

    await new Promise<void>((resolve, reject) => {
      const req = client.get(rec.secureUrl, (resp) => {
        if (resp.statusCode && resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
          resp.resume();
          const redirClient = resp.headers.location.startsWith('https:') ? https : http;
          redirClient
            .get(resp.headers.location, (r2) => {
              if (r2.statusCode !== 200) {
                r2.resume();
                return reject(new Error(`Cloudinary download HTTP ${r2.statusCode}`));
              }
              const ws = fs.createWriteStream(tmpDest);
              r2.pipe(ws);
              ws.on('finish', () => ws.close(() => resolve()));
              ws.on('error', reject);
            })
            .on('error', reject);
          return;
        }
        if (resp.statusCode !== 200) {
          resp.resume();
          return reject(new Error(`Cloudinary download HTTP ${resp.statusCode}`));
        }
        const ws = fs.createWriteStream(tmpDest);
        resp.pipe(ws);
        ws.on('finish', () => ws.close(() => resolve()));
        ws.on('error', reject);
      });
      req.on('error', reject);
    });

    if (fs.existsSync(tmpDest) && fs.statSync(tmpDest).size > 0) {
      fs.renameSync(tmpDest, destDiskPath);
      return true;
    }
    return false;
  }

  public async deleteRemoteAsset(safeKey: string): Promise<void> {
    const rec = this.indexMap.get(safeKey);
    this.indexMap.delete(safeKey);
    if (!this.isEnabled()) {
      this.flushIndexToDisk();
      return;
    }
    const target = rec || {
      ...this.getTargetDescriptor(safeKey),
      publicId: this.getTargetDescriptor(safeKey).publicId,
    };
    try {
      await cloudinary.uploader.destroy(target.publicId, {
        resource_type: target.resourceType,
        invalidate: true,
      });
    } catch {
      // Bỏ qua nếu asset không tồn tại trên Cloudinary
    }
    this.flushIndexToDisk();
  }
}
