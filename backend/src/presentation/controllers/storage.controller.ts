import {
  Controller,
  Put,
  Get,
  Query,
  Req,
  Res,
  BadRequestException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';
import * as path from 'path';
import { MediaStorageService } from '../../infrastructure/storage/media-storage.service';

const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm']);

@Controller('storage')
export class StorageController {
  private static getMaxUploadMb(): number {
    const raw = Number(process.env.MAX_UPLOAD_MB || '');
    if (Number.isFinite(raw) && raw > 0) return Math.round(raw);
    const isCloudLite = /^(1|true|yes|on)$/i.test(String(process.env.ZOREN_CLOUD_LITE || '').trim());
    return isCloudLite ? 50 : 2048; // Cloud Lite: 50MB; Local: 2GB
  }

  private static getMaxUploadBytes(): number {
    return StorageController.getMaxUploadMb() * 1024 * 1024;
  }

  constructor(private readonly mediaStorage: MediaStorageService) {}

  // SKILL 2 & SKILL 8: Nhận trực tiếp luồng nhị phân Video từ trình duyệt qua Presigned PUT URL
  @Put('presigned-upload')
  async handlePresignedUpload(
    @Query('key') key: string,
    @Query('expires') expiresStr: string,
    @Query('sig') sig: string,
    @Req() req: Request,
    @Res() res: Response
  ) {
    const safeKey = this.mediaStorage.sanitizeStorageKey(key);
    const ext = path.extname(safeKey).toLowerCase();
    if (!ALLOWED_VIDEO_EXTS.has(ext)) {
      throw new BadRequestException({
        message: 'Chỉ cho phép tải lên định dạng tệp video .MP4, .MOV, .MKV hoặc .WEBM.',
      });
    }

    this.mediaStorage.verifySignedToken('PUT', safeKey, Number(expiresStr), sig);

    const diskPath = this.mediaStorage.resolveDiskPath(safeKey, false);
    const parentDir = path.dirname(diskPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    if (Buffer.isBuffer((req as any).body) && (req as any).body.length > 0) {
      if ((req as any).body.length > StorageController.getMaxUploadBytes()) {
        throw new BadRequestException({
          message: `Dung lượng tệp vượt quá giới hạn cho phép (${StorageController.getMaxUploadMb()} MB).`,
        });
      }
      await fs.promises.writeFile(diskPath, (req as any).body);
      return res.status(200).json({
        success: true,
        storageKey: safeKey,
        bytesWritten: (req as any).body.length,
      });
    }

    let bytesWritten = 0;
    let clientAborted = false;
    await new Promise<void>((resolve, reject) => {
      const writeStream = fs.createWriteStream(diskPath, {
        highWaterMark: 4 * 1024 * 1024, // Bộ đệm 4MB giúp ghi luồng video dung lượng lớn siêu tốc
      });
      let settled = false;
      const cleanupPartial = () => {
        writeStream.destroy();
        fs.unlink(diskPath, () => {});
      };
      const failOnce = (err: unknown) => {
        if (settled) return;
        settled = true;
        cleanupPartial();
        reject(err);
      };

      req.on('data', (chunk: Buffer) => {
        bytesWritten += chunk.length;
        if (bytesWritten > StorageController.getMaxUploadBytes()) {
          req.destroy();
          failOnce(
            new BadRequestException({
              message: `Dung lượng tệp vượt quá giới hạn cho phép (${StorageController.getMaxUploadMb()} MB).`,
            })
          );
        }
      });

      req.on('aborted', () => {
        clientAborted = true;
        if (!settled) {
          settled = true;
          cleanupPartial();
          resolve();
        }
      });

      req.on('error', (err) => {
        failOnce(err);
      });

      writeStream.on('error', (err) => {
        failOnce(err);
      });

      writeStream.on('finish', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      req.pipe(writeStream);
    });

    if (clientAborted) {
      return res.status(499).end();
    }

    if (bytesWritten <= 0) {
      throw new BadRequestException({
        message: 'Tệp video tải lên trống hoặc bị gián đoạn.',
      });
    }

    return res.status(200).json({
      success: true,
      storageKey: safeKey,
      bytesWritten,
    });
  }

  // SKILL 8: Phát trực tuyến Video / Âm thanh / Phụ đề hỗ trợ HTTP Range (206 Partial Content) chuẩn CORS trình duyệt
  @Get('stream')
  async streamMedia(
    @Query('key') key: string,
    @Query('expires') expiresStr: string,
    @Query('sig') sig: string,
    @Req() req: Request,
    @Res() res: Response
  ) {
    const safeKey = this.mediaStorage.sanitizeStorageKey(key);
    this.mediaStorage.verifySignedToken('STREAM', safeKey, Number(expiresStr), sig);

    const diskPath = this.mediaStorage.resolveDiskPath(safeKey, false);
    if (!fs.existsSync(diskPath)) {
      const cloudUrl = this.mediaStorage.getCloudAssetUrl(safeKey);
      if (cloudUrl) {
        return res.redirect(302, cloudUrl);
      }
      this.mediaStorage.resolveDiskPath(safeKey, true);
    }
    const stat = await fs.promises.stat(diskPath);
    const fileSize = stat.size;
    const mimeType = this.mediaStorage.getMimeType(diskPath);
    const range = req.headers.range;

    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? Math.min(fileSize - 1, parseInt(parts[1], 10)) : fileSize - 1;

      if (Number.isNaN(start) || start >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
        return res.end();
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', chunkSize);
      const stream = fs.createReadStream(diskPath, {
        start,
        end,
        highWaterMark: 1024 * 1024,
      });
      res.on('close', () => stream.destroy());
      stream.on('error', () => {
        if (!res.headersSent) res.status(500);
        res.end();
      });
      return stream.pipe(res);
    }

    res.status(200);
    res.setHeader('Content-Length', fileSize);
    const stream = fs.createReadStream(diskPath, { highWaterMark: 1024 * 1024 });
    res.on('close', () => stream.destroy());
    stream.on('error', () => {
      if (!res.headersSent) res.status(500);
      res.end();
    });
    return stream.pipe(res);
  }

  // SKILL 8: Tải xuống tệp thành phẩm (.MP4 / .SRT / .MP3) trực tiếp về máy khách
  @Get('download')
  async downloadMedia(
    @Query('key') key: string,
    @Query('filename') filename: string,
    @Query('expires') expiresStr: string,
    @Query('sig') sig: string,
    @Res() res: Response
  ) {
    const safeKey = this.mediaStorage.sanitizeStorageKey(key);
    this.mediaStorage.verifySignedToken('DOWNLOAD', safeKey, Number(expiresStr), sig);

    const diskPath = this.mediaStorage.resolveDiskPath(safeKey, false);
    const safeDownloadName = (filename || path.basename(diskPath)).replace(/["\r\n]/g, '');
    const asciiFallback = safeDownloadName.replace(/[^\x20-\x7E]/g, '_') || 'video-output.mp4';
    const contentDisposition = `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(
      safeDownloadName
    )}`;

    if (!fs.existsSync(diskPath)) {
      const cloudUrl = this.mediaStorage.getCloudAssetUrl(safeKey);
      if (cloudUrl) {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Content-Type', this.mediaStorage.getMimeType(diskPath));
        res.setHeader('Content-Disposition', contentDisposition);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');

        const client = cloudUrl.startsWith('https:') ? https : http;
        return client
          .get(cloudUrl, (upstream) => {
            if (upstream.headers['content-length']) {
              res.setHeader('Content-Length', upstream.headers['content-length']);
            }
            res.status(upstream.statusCode || 200);
            upstream.pipe(res);
          })
          .on('error', () => {
            if (!res.headersSent) res.status(502).end();
          });
      }
      this.mediaStorage.resolveDiskPath(safeKey, true);
    }

    const stat = await fs.promises.stat(diskPath);
    const mimeType = this.mediaStorage.getMimeType(diskPath);

    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Content-Disposition', contentDisposition);

    const stream = fs.createReadStream(diskPath, { highWaterMark: 1024 * 1024 });
    res.on('close', () => stream.destroy());
    stream.on('error', () => {
      if (!res.headersSent) res.status(500);
      res.end();
    });
    return stream.pipe(res);
  }
}
