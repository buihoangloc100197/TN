import { Injectable, OnModuleInit } from '@nestjs/common';
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as readline from 'readline';
import { SpExecutorService } from '../database/sp-executor.service';
import { MediaStorageService } from '../storage/media-storage.service';
import { ProgressGateway } from '../../presentation/gateways/progress.gateway';
import { TokenUsageSnapshot } from '../../domain/interfaces/saas-domain.interface';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffmpegStaticPath: string = require('ffmpeg-static');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffprobeStaticPath: string = require('ffprobe-static').path;

export interface AiVideoJobPayload {
  videoId: string;
  userId: string;
  title: string;
  sourceStorageKey: string;
  sourceLang: string;
  targetLang: string;
  syncMode: string;
  audioMode?: 'AUTO' | 'SUB_ONLY_KEEP_ORIGINAL' | 'DUB_AND_SUB';
  dubbingConfig?: {
    dialogueSourceLayer?: 'AUTO_DETECT' | 'AUDIO_SPEECH_ASR' | 'VIDEO_HARDSUB_OCR';
    audioLayer?: string;
    voiceId?: string;
    addOriginalSubtitle?: boolean;
    addDubbedSubtitle?: boolean;
    autoCoverOriginalSub?: boolean;
  };
  requiredMinutes: number;
}

interface WorkerJobPaths {
  inputDiskPath: string;
  outputDiskPath: string;
  extractedVocalDiskPath: string;
  extractedBgmDiskPath: string;
  dubbedVoiceDiskPath: string;
  origSrtDiskPath: string;
  transSrtDiskPath: string;
  transVttDiskPath: string;
  outputStorageKey: string;
  extractedVocalKey: string;
  extractedBgmKey: string;
  dubbedVoiceKey: string;
  origSrtKey: string;
  transSrtKey: string;
  tempJobDir: string;
}

@Injectable()
export class AiPipelineWorkerService implements OnModuleInit {
  // Hàng đợi FIFO tuần tự (concurrency = 1) hỗ trợ đẩy hàng loạt cả thư mục video mà không gây tràn RAM/GPU
  private readonly pendingQueue: AiVideoJobPayload[] = [];
  private activeJobVideoId: string | null = null;
  private isDrainingQueue = false;

  private readonly liveProgressByVideo = new Map<
    string,
    {
      stageKey: string;
      stageNumber: number;
      percent: number;
      message: string;
      doneCount?: number;
      totalCount?: number;
      unitLabel?: string;
      queuePosition?: number;
      queueLength?: number;
      tokenUsage?: TokenUsageSnapshot;
      updatedAt: string;
      logs: Array<{
        time: string;
        stageKey: string;
        stageNumber: number;
        percent: number;
        message: string;
        doneCount?: number;
        totalCount?: number;
        unitLabel?: string;
      }>;
    }
  >();

  constructor(
    private readonly spExecutor: SpExecutorService,
    private readonly mediaStorage: MediaStorageService,
    private readonly progressGateway: ProgressGateway
  ) {}

  getLiveProgressSnapshot(videoId: string) {
    return this.liveProgressByVideo.get(videoId) || null;
  }

  getQueueSummary() {
    return {
      activeVideoId: this.activeJobVideoId,
      pendingCount: this.pendingQueue.length,
      pendingVideoIds: this.pendingQueue.map((j) => j.videoId),
    };
  }

  private recordLiveProgress(
    videoId: string,
    entry: {
      stageKey: string;
      stageNumber: number;
      percent: number;
      message: string;
      doneCount?: number;
      totalCount?: number;
      unitLabel?: string;
      queuePosition?: number;
      queueLength?: number;
      tokenUsage?: TokenUsageSnapshot;
    }
  ) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const timeStr = `${hh}:${mm}:${ss}`;

    const existing = this.liveProgressByVideo.get(videoId) || {
      stageKey: entry.stageKey,
      stageNumber: entry.stageNumber,
      percent: entry.percent,
      message: entry.message,
      updatedAt: now.toISOString(),
      logs: [],
    };

    existing.stageKey = entry.stageKey;
    existing.stageNumber = entry.stageNumber;
    existing.percent = entry.percent;
    existing.message = entry.message;
    if (entry.doneCount !== undefined) existing.doneCount = entry.doneCount;
    if (entry.totalCount !== undefined) existing.totalCount = entry.totalCount;
    if (entry.unitLabel !== undefined) existing.unitLabel = entry.unitLabel;
    if (entry.queuePosition !== undefined) existing.queuePosition = entry.queuePosition;
    if (entry.queueLength !== undefined) existing.queueLength = entry.queueLength;
    if (entry.tokenUsage !== undefined) existing.tokenUsage = entry.tokenUsage;
    existing.updatedAt = now.toISOString();

    const lastLog = existing.logs[existing.logs.length - 1];
    if (!lastLog || lastLog.message !== entry.message) {
      existing.logs.push({
        time: timeStr,
        stageKey: entry.stageKey,
        stageNumber: entry.stageNumber,
        percent: entry.percent,
        message: entry.message,
        doneCount: entry.doneCount,
        totalCount: entry.totalCount,
        unitLabel: entry.unitLabel,
      });
      if (existing.logs.length > 250) {
        existing.logs.splice(0, existing.logs.length - 250);
      }
    }
    this.liveProgressByVideo.set(videoId, existing);
    return timeStr;
  }

  async onModuleInit() {
    // Khôi phục & hoàn trả Quota tự động cho các tác vụ bị gián đoạn khi máy chủ khởi động lại
    setImmediate(async () => {
      try {
        const stuckRows = await this.spExecutor.executeSp(
          `SELECT ma_video, ma_nguoi_dung, thoi_luong_giay
           FROM dbo.du_an_video
           WHERE trang_thai_xu_ly IN ('DANG_XU_LY', 'DANG_CHO_HANG_DOI')`
        );
        for (const row of stuckRows || []) {
          const refundMins = Math.max(1, Math.ceil((Number(row.thoi_luong_giay) || 60) / 60));
          await this.spExecutor
            .executeSp(
              `EXEC dbo.sp_xu_ly_loi_va_hoan_tra_han_muc
                @ma_video = @0,
                @ma_nguoi_dung = @1,
                @so_phut_hoan_tra = @2,
                @thong_bao_loi = @3`,
              [
                row.ma_video,
                row.ma_nguoi_dung,
                refundMins,
                'Tiến trình xử lý trước đó bị gián đoạn khi khởi động lại máy chủ — hệ thống đã tự động hoàn trả Quota.',
              ]
            )
            .catch(() => {});
        }
      } catch {
        // Bỏ qua nếu CSDL chưa sẵn sàng tại thời điểm boot
      }

      // Đồng bộ lại danh mục tệp Cloudinary từ DB khi khởi động lại trên máy chủ mới
      try {
        const cloudRows = await this.spExecutor.executeSp(
          `SELECT khoa_luu_tru, ten_mien_cdn, dung_luong_byte
           FROM dbo.tai_san_luu_tru_cdn
           WHERE ten_mien_cdn LIKE 'https://res.cloudinary.com/%'`
        );
        for (const r of cloudRows || []) {
          this.mediaStorage.rememberCloudAsset(
            r.khoa_luu_tru,
            r.ten_mien_cdn,
            r.dung_luong_byte
          );
        }
        if ((cloudRows || []).length > 0) {
          this.mediaStorage.flushCloudIndex();
        }
      } catch {
        // Bỏ qua nếu chưa có bảng/CSDL khi boot
      }

      // Dọn các thư mục tạm job_* cũ còn sót lại
      try {
        const tempRoot = path.join(this.mediaStorage.storageRoot, 'temp');
        if (fs.existsSync(tempRoot)) {
          const cutoff = Date.now() - 10 * 60 * 1000;
          for (const entry of fs.readdirSync(tempRoot, { withFileTypes: true })) {
            if (entry.isDirectory() && entry.name.startsWith('job_')) {
              const fullDir = path.join(tempRoot, entry.name);
              const st = fs.statSync(fullDir);
              if (st.mtimeMs < cutoff) {
                fs.rmSync(fullDir, { recursive: true, force: true });
              }
            }
          }
        }
      } catch {
        // Bỏ qua lỗi dọn thư mục tạm
      }
    });
  }

  // SKILL 3 & SKILL 6: Xếp hàng FIFO tuần tự (concurrency = 1) hỗ trợ đẩy hàng loạt 1 thư mục nhiều video an toàn RAM/GPU
  async enqueueAndProcessJob(job: AiVideoJobPayload) {
    this.spExecutor.incrementActiveJob();
    this.liveProgressByVideo.delete(job.videoId);

    // Tránh xếp trùng cùng 1 videoId nếu người dùng bấm nhiều lần
    const alreadyQueued =
      this.activeJobVideoId === job.videoId ||
      this.pendingQueue.some((item) => item.videoId === job.videoId);
    if (alreadyQueued) {
      this.spExecutor.decrementActiveJob();
      return;
    }

    this.pendingQueue.push(job);
    const queuePos = this.pendingQueue.length + (this.activeJobVideoId ? 1 : 0);
    const queueLen = this.pendingQueue.length + (this.activeJobVideoId ? 1 : 0);

    if (this.activeJobVideoId) {
      const waitMsg = `Đang chờ trong hàng đợi xử lý hàng loạt (vị trí #${queuePos}/${queueLen})...`;
      const waitTime = this.recordLiveProgress(job.videoId, {
        stageKey: 'KIEM_TRA_NGON_NGU_VA_SUB',
        stageNumber: 1,
        percent: 1,
        message: waitMsg,
        queuePosition: queuePos,
        queueLength: queueLen,
      });
      this.progressGateway.broadcastProgress({
        videoId: job.videoId,
        status: 'DANG_CHO_HANG_DOI',
        currentStage: 'KIEM_TRA_NGON_NGU_VA_SUB',
        stageNumber: 1,
        totalStages: 5,
        progressPercent: 1,
        message: waitMsg,
        queuePosition: queuePos,
        queueLength: queueLen,
        timestamp: waitTime,
      });
    }

    if (!this.isDrainingQueue) {
      setImmediate(() => {
        void this.drainJobQueue();
      });
    }
  }

  private async drainJobQueue() {
    if (this.isDrainingQueue) return;
    this.isDrainingQueue = true;
    try {
      while (this.pendingQueue.length > 0) {
        const nextJob = this.pendingQueue.shift()!;
        this.activeJobVideoId = nextJob.videoId;
        // Cập nhật vị trí hàng đợi mới cho các video còn chờ phía sau
        this.pendingQueue.forEach((waitingJob, idx) => {
          const pos = idx + 2;
          const total = this.pendingQueue.length + 1;
          const msg = `Đang chờ trong hàng đợi xử lý hàng loạt (vị trí #${pos}/${total})...`;
          const ts = this.recordLiveProgress(waitingJob.videoId, {
            stageKey: 'KIEM_TRA_NGON_NGU_VA_SUB',
            stageNumber: 1,
            percent: 1,
            message: msg,
            queuePosition: pos,
            queueLength: total,
          });
          this.progressGateway.broadcastProgress({
            videoId: waitingJob.videoId,
            status: 'DANG_CHO_HANG_DOI',
            currentStage: 'KIEM_TRA_NGON_NGU_VA_SUB',
            stageNumber: 1,
            totalStages: 5,
            progressPercent: 1,
            message: msg,
            queuePosition: pos,
            queueLength: total,
            timestamp: ts,
          });
        });
        await this.processSingleJob(nextJob);
        this.activeJobVideoId = null;
      }
    } finally {
      this.activeJobVideoId = null;
      this.isDrainingQueue = false;
    }
  }

  private async processSingleJob(job: AiVideoJobPayload) {
    const initMsg = 'Bước 1/5: Đang khởi chạy ngay quy trình phân tích ngôn ngữ, sub & âm thanh...';
    const initTime = this.recordLiveProgress(job.videoId, {
      stageKey: 'KIEM_TRA_NGON_NGU_VA_SUB',
      stageNumber: 1,
      percent: 5,
      message: initMsg,
      queuePosition: 1,
      queueLength: this.pendingQueue.length + 1,
      tokenUsage: { promptTokens: 0, outputTokens: 0, thoughtTokens: 0, totalTokens: 0, apiCalls: 0, models: [] },
    });

    this.progressGateway.broadcastProgress({
      videoId: job.videoId,
      status: 'DANG_XU_LY',
      currentStage: 'KIEM_TRA_NGON_NGU_VA_SUB',
      stageNumber: 1,
      totalStages: 5,
      progressPercent: 5,
      message: initMsg,
      queuePosition: 1,
      queueLength: this.pendingQueue.length + 1,
      tokenUsage: { promptTokens: 0, outputTokens: 0, thoughtTokens: 0, totalTokens: 0, apiCalls: 0, models: [] },
      timestamp: initTime,
    });

    this.spExecutor
      .executeSp(
        `EXEC dbo.sp_cap_nhat_tien_trinh_pipeline_ai
          @ma_video = @0,
          @giai_doan_hien_tai = @1,
          @phan_tram_tien_do = @2`,
        [job.videoId, 'KIEM_TRA_NGON_NGU_VA_SUB', 5]
      )
      .catch(() => {});

    {
      const safeLangTag = job.targetLang.replace(/[^a-zA-Z0-9_-]/g, '_');
      const outputStorageKey = `processed-videos/${job.userId}/${job.videoId}_${safeLangTag}.mp4`;
      const extractedVocalKey = `extracted-audio/${job.userId}/${job.videoId}_vocals.mp3`;
      const extractedBgmKey = `extracted-audio/${job.userId}/${job.videoId}_bgm.mp3`;
      const dubbedVoiceKey = `dubbed-audio/${job.userId}/${job.videoId}_${safeLangTag}_dub.mp3`;
      const origSrtKey = `subtitles/${job.userId}/${job.videoId}_orig.srt`;
      const transSrtKey = `subtitles/${job.userId}/${job.videoId}_${safeLangTag}.srt`;
      const transVttKey = `subtitles/${job.userId}/${job.videoId}_${safeLangTag}.vtt`;
      const tempJobDir = path.join(
        this.mediaStorage.storageRoot,
        'temp',
        `job_${job.videoId}_${Date.now()}`
      );

      try {
        const inputDiskPath = await this.mediaStorage.ensureLocalFileForProcessing(
          job.sourceStorageKey
        );
        const jobPaths: WorkerJobPaths = {
          inputDiskPath,
          outputDiskPath: this.mediaStorage.resolveDiskPath(outputStorageKey, false),
          extractedVocalDiskPath: this.mediaStorage.resolveDiskPath(extractedVocalKey, false),
          extractedBgmDiskPath: this.mediaStorage.resolveDiskPath(extractedBgmKey, false),
          dubbedVoiceDiskPath: this.mediaStorage.resolveDiskPath(dubbedVoiceKey, false),
          origSrtDiskPath: this.mediaStorage.resolveDiskPath(origSrtKey, false),
          transSrtDiskPath: this.mediaStorage.resolveDiskPath(transSrtKey, false),
          transVttDiskPath: this.mediaStorage.resolveDiskPath(transVttKey, false),
          outputStorageKey,
          extractedVocalKey,
          extractedBgmKey,
          dubbedVoiceKey,
          origSrtKey,
          transSrtKey,
          tempJobDir,
        };

        const result = await this.executeRealProcessorWithRetry(job, jobPaths, 3);

        // Xác minh tệp video thành phẩm thực tế đã được tạo và có dữ liệu hợp lệ trên ổ đĩa
        if (!fs.existsSync(jobPaths.outputDiskPath) || fs.statSync(jobPaths.outputDiskPath).size < 1024) {
          throw new Error('Không tạo được tệp video MP4 thành phẩm hợp lệ sau Bước 5.');
        }

        // Ghi nhận nhật ký 5 bước xử lý vào bảng nhat_ky_tien_trinh_ai qua Stored Procedure
        const stepLogs: Array<{ stageKey: string; elapsedSec: number; detail: string }> =
          Array.isArray(result?.stepLogs) ? result.stepLogs : [];
        for (const lg of stepLogs) {
          await this.spExecutor.executeSp(
            `EXEC dbo.sp_ghi_nhat_ky_tung_buoc_ai
              @ma_video = @0,
              @ten_giai_doan = @1,
              @thoi_gian_thuc_thi_giay = @2,
              @trang_thai_giai_doan = @3,
              @chi_tiet_nhat_ky = @4`,
            [
              job.videoId,
              lg.stageKey,
              Math.max(1, Number(lg.elapsedSec) || 2),
              'THANH_CONG',
              lg.detail || 'Hoàn tất bước xử lý thành công.',
            ]
          );
        }

        const resultAudioMode = String(result?.audioMode || job.audioMode || 'AUTO');
        const keepOriginalAudio =
          result?.keepOriginalAudio !== undefined
            ? Boolean(result.keepOriginalAudio)
            : resultAudioMode === 'SUB_ONLY_KEEP_ORIGINAL';

        // Nếu video Nhạc hoặc chế độ giữ tiếng gốc: dọn sạch file lồng tiếng cũ (nếu có từ phiên trước)
        if (keepOriginalAudio) {
          try {
            if (fs.existsSync(jobPaths.dubbedVoiceDiskPath)) {
              fs.unlinkSync(jobPaths.dubbedVoiceDiskPath);
            }
            const dubDir = path.dirname(jobPaths.dubbedVoiceDiskPath);
            if (fs.existsSync(dubDir)) {
              for (const f of fs.readdirSync(dubDir)) {
                if (f.startsWith(`${job.videoId}_`) && f.toLowerCase().endsWith('.mp3')) {
                  fs.unlinkSync(path.join(dubDir, f));
                }
              }
            }
            const staleOrigVariantKey =
              this.mediaStorage.deriveOriginalAudioVariantKey(outputStorageKey);
            if (staleOrigVariantKey) {
              this.mediaStorage.deleteStoredKeys([staleOrigVariantKey]);
            }
          } catch {
            // Bỏ qua lỗi dọn tệp lồng tiếng cũ
          }
        }

        // Hoàn tất dự án video kèm toàn bộ tài sản âm thanh bóc tách, giọng dịch, phụ đề và câu song ngữ JSON
        const segmentsJson = JSON.stringify(result?.segments || []);
        const dubbedKeyForDb = keepOriginalAudio
          ? ''
          : fs.existsSync(jobPaths.dubbedVoiceDiskPath)
          ? dubbedVoiceKey
          : null;
        await this.spExecutor.executeSp(
          `EXEC dbo.sp_hoan_tat_du_an_video
            @ma_video = @0,
            @khoa_luu_tru_thanh_pham = @1,
            @khoa_luu_tru_phu_de_dich = @2,
            @du_lieu_phu_de_json = @3,
            @khoa_luu_tru_am_thanh_goc = @4,
            @khoa_luu_tru_nhac_nen = @5,
            @khoa_luu_tru_am_thanh_dich = @6`,
          [
            job.videoId,
            outputStorageKey,
            transSrtKey,
            segmentsJson,
            fs.existsSync(jobPaths.extractedVocalDiskPath) ? extractedVocalKey : null,
            fs.existsSync(jobPaths.extractedBgmDiskPath) ? extractedBgmKey : null,
            dubbedKeyForDb,
          ]
        );

        const origVariantKey =
          this.mediaStorage.deriveOriginalAudioVariantKey(outputStorageKey);
        const origVariantDiskPath = origVariantKey
          ? this.mediaStorage.resolveDiskPath(origVariantKey, false)
          : '';

        const vocalOkFinal = fs.existsSync(jobPaths.extractedVocalDiskPath);
        const bgmOkFinal = fs.existsSync(jobPaths.extractedBgmDiskPath);
        const dubOkFinal =
          !keepOriginalAudio && fs.existsSync(jobPaths.dubbedVoiceDiskPath);
        const origVariantOkFinal =
          Boolean(origVariantKey && origVariantDiskPath && fs.existsSync(origVariantDiskPath));

        // Đẩy toàn bộ video thành phẩm, bản âm gốc, giọng tách và phụ đề lên Cloudinary (nếu đã cấu hình) trước khi trả link cho người dùng
        const assetsToRegister: Array<{
          type: string;
          key: string;
          diskPath: string;
          mime: string;
        }> = [
          {
            type: 'AUDIO_TRICH_XUAT',
            key: extractedVocalKey,
            diskPath: jobPaths.extractedVocalDiskPath,
            mime: 'audio/mpeg',
          },
          {
            type: 'AUDIO_NHAC_NEN',
            key: extractedBgmKey,
            diskPath: jobPaths.extractedBgmDiskPath,
            mime: 'audio/mpeg',
          },
          ...(!keepOriginalAudio
            ? [
                {
                  type: 'AUDIO_LONG_TIENG',
                  key: dubbedVoiceKey,
                  diskPath: jobPaths.dubbedVoiceDiskPath,
                  mime: 'audio/mpeg',
                },
              ]
            : []),
          {
            type: 'VIDEO_THANH_PHAM',
            key: outputStorageKey,
            diskPath: jobPaths.outputDiskPath,
            mime: 'video/mp4',
          },
          ...(origVariantOkFinal
            ? [
                {
                  type: 'VIDEO_AM_GOC',
                  key: origVariantKey,
                  diskPath: origVariantDiskPath,
                  mime: 'video/mp4',
                },
              ]
            : []),
          {
            type: 'PHU_DE_SRT',
            key: transSrtKey,
            diskPath: jobPaths.transSrtDiskPath,
            mime: 'application/x-subrip',
          },
          {
            type: 'PHU_DE_VTT',
            key: transVttKey,
            diskPath: jobPaths.transVttDiskPath,
            mime: 'text/vtt',
          },
        ];

        const existingAssets = assetsToRegister.filter((a) => fs.existsSync(a.diskPath));
        const assetSizes = new Map<string, number>();
        for (const asset of existingAssets) {
          assetSizes.set(asset.key, fs.statSync(asset.diskPath).size);
        }

        if (this.mediaStorage.isCloudEnabled()) {
          const maxMb = this.mediaStorage.cloudinary.maxVideoMb;
          const hasOversize = existingAssets.some(
            (a) => (assetSizes.get(a.key) || 0) > this.mediaStorage.cloudinary.maxVideoBytes
          );
          const cloudMsg = hasOversize
            ? `Bước 5/5: Đang nén video về <= ${maxMb} MB và tải thành phẩm lên Cloudinary...`
            : 'Bước 5/5: Đang đồng bộ video thành phẩm & phụ đề lên Cloudinary...';
          const cloudTime = this.recordLiveProgress(job.videoId, {
            stageKey: 'CANH_CHINH_KHOP_GIONG_CHU_NHIP',
            stageNumber: 5,
            percent: 98,
            message: cloudMsg,
          });
          this.progressGateway.broadcastProgress({
            videoId: job.videoId,
            status: 'DANG_XU_LY',
            currentStage: 'CANH_CHINH_KHOP_GIONG_CHU_NHIP',
            stageNumber: 5,
            totalStages: 5,
            progressPercent: 98,
            message: cloudMsg,
            timestamp: cloudTime,
          });

          // Nén & đẩy tuần tự các tệp video nặng để tránh dồn CPU, và song song các tệp audio/sub nhỏ
          const heavyVideos = existingAssets.filter((a) => a.mime === 'video/mp4');
          const lightAssets = existingAssets.filter((a) => a.mime !== 'video/mp4');
          for (const hv of heavyVideos) {
            await this.mediaStorage.syncToCloudIfEnabled(hv.key, hv.diskPath, {
              compressIfOversize: true,
            });
          }
          await Promise.allSettled(
            lightAssets.map((a) =>
              this.mediaStorage.syncToCloudIfEnabled(a.key, a.diskPath, {
                compressIfOversize: true,
              })
            )
          );
          if (fs.existsSync(jobPaths.origSrtDiskPath)) {
            await this.mediaStorage.syncToCloudIfEnabled(origSrtKey, jobPaths.origSrtDiskPath);
          }
        }

        const bucket = this.mediaStorage.getBucketNameForDb();
        for (const asset of existingAssets) {
          if (asset.type === 'PHU_DE_VTT' || asset.type === 'VIDEO_AM_GOC') {
            continue;
          }
          const byteSize = assetSizes.get(asset.key) || 0;
          const cdnDomainOrUrl = this.mediaStorage.getCdnUrlForDb(asset.key);
          await this.spExecutor.executeSp(
            `EXEC dbo.sp_dang_ky_tai_san_luu_tru_cdn 
              @ma_video = @0,
              @loai_tai_san = @1,
              @ten_bucket = @2,
              @khoa_luu_tru = @3,
              @ten_mien_cdn = @4,
              @dung_luong_byte = @5,
              @dinh_dang_mime = @6`,
            [job.videoId, asset.type, bucket, asset.key, cdnDomainOrUrl, byteSize, asset.mime]
          );
        }

        const outputVideoStreamUrl = this.mediaStorage.createSignedStreamUrl(
          outputStorageKey,
          900
        );
        const origVariantStreamUrl = this.mediaStorage.createSignedStreamUrl(
          origVariantKey,
          900
        );

        const originalAudioOutputStreamUrl = dubOkFinal
          ? origVariantStreamUrl
          : outputVideoStreamUrl;
        const voiceSubOutputStreamUrl = dubOkFinal ? outputVideoStreamUrl : null;

        const finalTokenUsage: TokenUsageSnapshot | undefined = result?.tokenUsage;
        const doneMsg =
          'Hoàn tất toàn bộ 5 bước chuyển ngữ & đồng bộ! Đang mở trang xem và tải video thành phẩm...';
        const doneTime = this.recordLiveProgress(job.videoId, {
          stageKey: 'CANH_CHINH_KHOP_GIONG_CHU_NHIP',
          stageNumber: 5,
          percent: 100,
          message: doneMsg,
          doneCount: Array.isArray(result?.segments) ? result.segments.length : undefined,
          totalCount: Array.isArray(result?.segments) ? result.segments.length : undefined,
          unitLabel: 'câu thành phẩm',
          tokenUsage: finalTokenUsage,
        });

        this.progressGateway.broadcastProgress({
          videoId: job.videoId,
          status: 'HOAN_TAT',
          currentStage: 'HOAN_TAT_TOAN_BO',
          stageNumber: 5,
          totalStages: 5,
          progressPercent: 100,
          message: doneMsg,
          tokenUsage: finalTokenUsage,
          timestamp: doneTime,
          detectedSourceLang: result?.detectedSourceLang,
          hasOriginalSub: result?.hasOriginalSub,
          originalSubType: result?.originalSubType,
          syncMode: result?.syncMode,
          audioMode: result?.audioMode,
          extractedVocalStreamUrl: vocalOkFinal
            ? this.mediaStorage.createSignedStreamUrl(extractedVocalKey, 900)
            : null,
          extractedBgmStreamUrl: bgmOkFinal
            ? this.mediaStorage.createSignedStreamUrl(extractedBgmKey, 900)
            : null,
          dubbedVoiceStreamUrl: dubOkFinal
            ? this.mediaStorage.createSignedStreamUrl(dubbedVoiceKey, 900)
            : null,
          outputVideoStreamUrl,
          originalAudioOutputStreamUrl,
          voiceSubOutputStreamUrl,
          segments: result?.segments || [],
        });
      } catch (err: any) {
        // SKILL 6: Circuit Breaker Fallback — Khi 3 lần Retry đều thất bại, đánh dấu THAT_BAI, ghi SystemLog và HOÀN TRẢ QUOTA!
        await this.spExecutor.writeSystemLog(
          'CRITICAL',
          'AI_PIPELINE_WORKER_CIRCUIT_BREAKER',
          `Pipeline 5 bước thất bại cho video ${job.videoId}: ${err?.message}`,
          err?.stack,
          job.userId
        );

        await this.spExecutor.executeSp(
          `EXEC dbo.sp_xu_ly_loi_va_hoan_tra_han_muc
            @ma_video = @0,
            @ma_nguoi_dung = @1,
            @so_phut_hoan_tra = @2,
            @thong_bao_loi = @3`,
          [
            job.videoId,
            job.userId,
            job.requiredMinutes,
            err?.message || 'Lỗi xử lý phương tiện AI, hệ thống đã hoàn trả Quota tự động.',
          ]
        );

        this.progressGateway.broadcastProgress({
          videoId: job.videoId,
          status: 'THAT_BAI',
          currentStage: 'ERROR_FALLBACK_REFUNDED',
          stageNumber: 0,
          totalStages: 5,
          progressPercent: 0,
          message: `Sự cố xử lý video: Hệ thống đã tự động hoàn trả ${job.requiredMinutes} phút Quota vào tài khoản của bạn.`,
        });
      } finally {
        try {
          if (fs.existsSync(tempJobDir)) {
            fs.rmSync(tempJobDir, { recursive: true, force: true });
          }
        } catch {
          // Bỏ qua lỗi dọn thư mục tạm
        }
        this.spExecutor.decrementActiveJob();
      }
    }
  }

  private async executeRealProcessorWithRetry(
    job: AiVideoJobPayload,
    paths: WorkerJobPaths,
    maxAttempts: number
  ): Promise<any> {
    let attempt = 0;
    while (attempt < maxAttempts) {
      try {
        attempt++;
        return await this.runSingleProcessorPass(job, paths);
      } catch (err) {
        if (attempt >= maxAttempts) {
          throw err;
        }
        const backoffMs = 800 * Math.pow(2, attempt - 1);
        await new Promise((r) => setTimeout(r, backoffMs));
      }
    }
  }

  private async runSingleProcessorPass(
    job: AiVideoJobPayload,
    paths: WorkerJobPaths
  ): Promise<any> {
    fs.mkdirSync(paths.tempJobDir, { recursive: true });
    const configPath = path.join(paths.tempJobDir, 'job_config.json');
    const candidateScripts = [
      path.resolve(__dirname, '..', '..', '..', 'scripts', 'ai_media_processor.py'),
      path.resolve(__dirname, '..', '..', 'scripts', 'ai_media_processor.py'),
      path.resolve(process.cwd(), 'backend', 'scripts', 'ai_media_processor.py'),
      path.resolve(process.cwd(), 'scripts', 'ai_media_processor.py'),
    ];
    const scriptPath = candidateScripts.find((p) => fs.existsSync(p)) || candidateScripts[0];

    const configPayload = {
      videoId: job.videoId,
      title: job.title,
      inputVideoPath: paths.inputDiskPath,
      outputVideoPath: paths.outputDiskPath,
      extractedVocalPath: paths.extractedVocalDiskPath,
      extractedBgmPath: paths.extractedBgmDiskPath,
      dubbedVoicePath: paths.dubbedVoiceDiskPath,
      origSrtPath: paths.origSrtDiskPath,
      transSrtPath: paths.transSrtDiskPath,
      transVttPath: paths.transVttDiskPath,
      tempDir: paths.tempJobDir,
      ffmpegPath: ffmpegStaticPath,
      ffprobePath: ffprobeStaticPath,
      requestedSourceLang: job.sourceLang || 'auto',
      targetLang: job.targetLang || 'vi',
      requestedSyncMode: job.syncMode || 'TU_DONG',
      audioMode: job.audioMode || 'AUTO',
      dubbingConfig: job.dubbingConfig || null,
    };

    fs.writeFileSync(configPath, JSON.stringify(configPayload, null, 2), 'utf-8');

    const pythonCmd = process.env.PYTHON_BIN || 'python';
    const safeThreads = String(Math.max(2, Math.min(6, Math.floor((os.cpus().length || 4) / 2))));

    return new Promise((resolve, reject) => {
      const child = spawn(pythonCmd, [scriptPath, '--config', configPath], {
        cwd: process.cwd(),
        windowsHide: true,
        env: {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          OMP_NUM_THREADS: safeThreads,
          MKL_NUM_THREADS: safeThreads,
          OPENBLAS_NUM_THREADS: safeThreads,
        },
      });

      let finalResult: any = null;
      let stderrTail = '';
      const pendingDbWrites: Promise<unknown>[] = [];

      const rl = readline.createInterface({ input: child.stdout });
      const rlClosed = new Promise<void>((res) => rl.on('close', () => res()));

      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;

        if (trimmed.startsWith('PROGRESS:')) {
          try {
            const p = JSON.parse(trimmed.slice('PROGRESS:'.length));
            const pct = Math.min(99, Math.max(1, Number(p.percent) || 5));
            const stageKey = String(p.stageKey || 'KIEM_TRA_NGON_NGU_VA_SUB');
            const stageNumber = Number(p.stageNumber) || 1;
            const msgText = p.message || 'Đang xử lý...';
            const doneCount = p.doneCount !== undefined ? Number(p.doneCount) : undefined;
            const totalCount = p.totalCount !== undefined ? Number(p.totalCount) : undefined;
            const unitLabel = p.unitLabel ? String(p.unitLabel) : undefined;
            const tokenUsage: TokenUsageSnapshot | undefined =
              p.tokenUsage && typeof p.tokenUsage === 'object' ? p.tokenUsage : undefined;

            const logTime = this.recordLiveProgress(job.videoId, {
              stageKey,
              stageNumber,
              percent: pct,
              message: msgText,
              doneCount,
              totalCount,
              unitLabel,
              tokenUsage,
            });

            pendingDbWrites.push(
              this.spExecutor
                .executeSp(
                  `EXEC dbo.sp_cap_nhat_tien_trinh_pipeline_ai
                    @ma_video = @0,
                    @giai_doan_hien_tai = @1,
                    @phan_tram_tien_do = @2`,
                  [job.videoId, stageKey, pct]
                )
                .catch(() => {})
            );

            this.progressGateway.broadcastProgress({
              videoId: job.videoId,
              status: 'DANG_XU_LY',
              currentStage: stageKey,
              stageNumber,
              totalStages: 5,
              progressPercent: pct,
              message: msgText,
              doneCount,
              totalCount,
              unitLabel,
              tokenUsage,
              timestamp: logTime,
              detectedSourceLang: p.detectedSourceLang,
              hasOriginalSub: p.hasOriginalSub,
              originalSubType: p.originalSubType,
              syncMode: p.syncMode,
            });
          } catch {
            // Bỏ qua dòng log không phải JSON
          }
        } else if (trimmed.startsWith('ANALYSIS:')) {
          try {
            const a = JSON.parse(trimmed.slice('ANALYSIS:'.length));
            pendingDbWrites.push(
              this.spExecutor
                .executeSp(
                  `EXEC dbo.sp_cap_nhat_ket_qua_phan_tich_video
                    @ma_video = @0,
                    @ngon_ngu_nguon_phat_hien = @1,
                    @co_phu_de_goc = @2,
                    @loai_phu_de_goc = @3,
                    @che_do_dong_bo = @4,
                    @khoa_luu_tru_phu_de_goc = @5`,
                  [
                    job.videoId,
                    a.detectedSourceLang || 'vi',
                    a.hasOriginalSub ? 1 : 0,
                    a.originalSubType || 'KHONG_CO',
                    a.syncMode || 'THOAI_KHAU_HINH',
                    paths.origSrtKey,
                  ]
                )
                .catch(() => {})
            );
          } catch {
            // Bỏ qua lỗi parse phụ
          }
        } else if (trimmed.startsWith('STAGE_DATA:')) {
          try {
            const sd = JSON.parse(trimmed.slice('STAGE_DATA:'.length));
            const vocalOk = fs.existsSync(paths.extractedVocalDiskPath);
            const bgmOk = fs.existsSync(paths.extractedBgmDiskPath);
            const dubOk = fs.existsSync(paths.dubbedVoiceDiskPath);
            const origSrtOk = fs.existsSync(paths.origSrtDiskPath);
            const transSrtOk = fs.existsSync(paths.transSrtDiskPath);
            const segJson = Array.isArray(sd.segments) ? JSON.stringify(sd.segments) : null;

            pendingDbWrites.push(
              this.spExecutor
                .executeSp(
                  `EXEC dbo.sp_cap_nhat_tai_san_trung_gian_video
                    @ma_video = @0,
                    @khoa_luu_tru_am_thanh_goc = @1,
                    @khoa_luu_tru_nhac_nen = @2,
                    @khoa_luu_tru_phu_de_goc = @3,
                    @khoa_luu_tru_phu_de_dich = @4,
                    @khoa_luu_tru_am_thanh_dich = @5,
                    @du_lieu_phu_de_json = @6`,
                  [
                    job.videoId,
                    vocalOk ? paths.extractedVocalKey : null,
                    bgmOk ? paths.extractedBgmKey : null,
                    origSrtOk ? paths.origSrtKey : null,
                    transSrtOk ? paths.transSrtKey : null,
                    dubOk ? paths.dubbedVoiceKey : null,
                    segJson,
                  ]
                )
                .catch(() => {})
            );

            const stageKeySd = String(sd.stageKey || 'BOC_TACH_AM_THANH_VA_SUB');
            const stageNumSd = Number(sd.stageNumber) || 2;
            const pctSd = Math.min(99, Number(sd.percent) || 40);
            const msgSd = sd.message || 'Đã cập nhật dữ liệu giai đoạn trung gian.';
            const sdTime = this.recordLiveProgress(job.videoId, {
              stageKey: stageKeySd,
              stageNumber: stageNumSd,
              percent: pctSd,
              message: msgSd,
              doneCount: Array.isArray(sd.segments) ? sd.segments.length : undefined,
              totalCount: Array.isArray(sd.segments) ? sd.segments.length : undefined,
              unitLabel: 'câu phụ đề',
            });

            this.progressGateway.broadcastProgress({
              videoId: job.videoId,
              status: 'DANG_XU_LY',
              currentStage: stageKeySd,
              stageNumber: stageNumSd,
              totalStages: 5,
              progressPercent: pctSd,
              message: msgSd,
              timestamp: sdTime,
              doneCount: Array.isArray(sd.segments) ? sd.segments.length : undefined,
              totalCount: Array.isArray(sd.segments) ? sd.segments.length : undefined,
              unitLabel: 'câu phụ đề',
              extractedVocalStreamUrl: vocalOk
                ? this.mediaStorage.createSignedStreamUrl(paths.extractedVocalKey, 900)
                : null,
              extractedBgmStreamUrl: bgmOk
                ? this.mediaStorage.createSignedStreamUrl(paths.extractedBgmKey, 900)
                : null,
              dubbedVoiceStreamUrl: dubOk
                ? this.mediaStorage.createSignedStreamUrl(paths.dubbedVoiceKey, 900)
                : null,
              segments: Array.isArray(sd.segments) ? sd.segments : undefined,
            });
          } catch {
            // Bỏ qua lỗi parse STAGE_DATA
          }
        } else if (trimmed.startsWith('RESULT:')) {
          try {
            finalResult = JSON.parse(trimmed.slice('RESULT:'.length));
          } catch (e) {
            stderrTail += `\nFailed parsing RESULT JSON: ${String(e)}`;
          }
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf-8')).slice(-2500);
      });

      child.on('error', (err) => {
        reject(err);
      });

      child.on('close', async (code) => {
        await rlClosed;
        if (pendingDbWrites.length > 0) {
          await Promise.allSettled(pendingDbWrites);
        }
        if (code === 0 && finalResult?.success) {
          resolve(finalResult);
        } else {
          reject(
            new Error(
              `AI Media Processor exited with code ${code}. Details: ${stderrTail.slice(-600)}`
            )
          );
        }
      });
    });
  }
}
