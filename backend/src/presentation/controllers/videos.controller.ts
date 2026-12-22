import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SpExecutorService } from '../../infrastructure/database/sp-executor.service';
import { MediaStorageService } from '../../infrastructure/storage/media-storage.service';
import {
  SingleSessionGuard,
  SecurityResiliencyService,
} from '../../infrastructure/security/security.guard';
import { AiPipelineWorkerService } from '../../infrastructure/queue/ai-pipeline.worker';

// Cho phép các ngôn ngữ đích: Tiếng Việt (Bắt chữ âm thanh sub), Tiếng Anh (UK), Hàn, Nhật, Trung Quốc
const ALLOWED_TARGET_LANGUAGES = new Set(['vi', 'vi-VN', 'en-GB', 'ko', 'ja', 'zh']);
const ALLOWED_SYNC_MODES = new Set([
  'TU_DONG',
  'THOAI_KHAU_HINH',
  'THUAN_NHAC_NHIP_DIEU',
  'BAI_HAT_AM_NHAC',
  'PHIM_DIEN_ANH',
  'VLOG_DOI_SONG',
  'KE_CHUYEN_TRUYEN',
]);
const ALLOWED_UPLOAD_FORMATS = new Set(['MP4', 'MOV', 'MKV', 'WEBM']);
const ALLOWED_AUDIO_MODES = new Set([
  'AUTO',
  'SUB_ONLY_KEEP_ORIGINAL',
  'DUB_AND_SUB',
]);

@Controller('videos')
@UseGuards(SingleSessionGuard)
export class VideosController {
  constructor(
    private readonly spExecutor: SpExecutorService,
    private readonly mediaStorage: MediaStorageService,
    private readonly securityService: SecurityResiliencyService,
    private readonly aiWorker: AiPipelineWorkerService
  ) {}

  // Lấy danh sách dự án video thực tế của người dùng (Phân trang, Sort, Filter, Search)
  @Get()
  async listVideos(@Query() query: any, @Req() req: any) {
    const page = Number(query.page) || 1;
    const limit = query.limit !== undefined ? Number(query.limit) : 20;
    const search = query.search || null;
    const status = query.status || null;
    const targetLang = query.targetLang || null;
    const sortBy = query.sortBy || 'ngay_tao';
    const sortOrder = query.sortOrder === 'ASC' ? 'ASC' : 'DESC';

    const userIdFilter =
      req.user.vai_tro === 'quan_tri_vien' && query.all === '1'
        ? null
        : req.user.ma_nguoi_dung;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_du_an_video
        @ma_nguoi_dung = @0,
        @tu_khoa_tim_kiem = @1,
        @loc_trang_thai = @2,
        @loc_ngon_ngu_dich = @3,
        @cot_sap_xep = @4,
        @thu_tu_sap_xep = @5,
        @so_trang = @6,
        @so_dong_moi_trang = @7`,
      [userIdFilter, search, status, targetLang, sortBy, sortOrder, page, limit]
    );

    const totalRecords = rows?.[0]?.tong_so_ban_ghi ? Number(rows[0].tong_so_ban_ghi) : 0;
    const enrichedItems = (rows || []).map((item: any) => ({
      ...item,
      sourceVideoStreamUrl: this.mediaStorage.createSignedStreamUrl(
        item.khoa_luu_tru_video_goc,
        900
      ),
      outputVideoStreamUrl: this.mediaStorage.createSignedStreamUrl(
        item.khoa_luu_tru_video_thanh_pham,
        900
      ),
    }));

    return {
      success: true,
      data: {
        totalRecords,
        page,
        limit,
        items: enrichedItems,
      },
    };
  }

  // PIPE-UC-01 (SKILL 2 & SKILL 8): Xin Presigned Upload URL (TTL 15 phút = 900s) & Tạo bản ghi CHO_TAI_LEN
  @Post('presigned-upload-url')
  async createPresignedUploadUrl(@Body() body: any, @Req() req: any) {
    if (req.user?.vai_tro === 'quan_tri_vien') {
      throw new ForbiddenException({
        message: 'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống, không có quyền tạo hoặc xử lý video.',
      });
    }
    const { title, fileExtension } = body || {};
    const ext = String(fileExtension || 'mp4').toUpperCase();
    if (!ALLOWED_UPLOAD_FORMATS.has(ext)) {
      throw new BadRequestException({
        message: 'Chỉ hỗ trợ định dạng tệp video MP4, MOV, MKV hoặc WEBM.',
      });
    }

    const rows = await this.spExecutor.executeSp(
      `DECLARE @vid UNIQUEIDENTIFIER;
       EXEC dbo.sp_khoi_tao_du_an_video
         @ma_nguoi_dung = @0,
         @tieu_de_video = @1,
         @dinh_dang_tep = @2,
         @ma_video_moi = @vid OUTPUT;`,
      [req.user.ma_nguoi_dung, title || 'Dự án Video AI Mới', ext]
    );

    const videoId = rows?.[0]?.ma_video;
    const storageKey = `raw-videos/${req.user.ma_nguoi_dung}/${videoId}.${ext.toLowerCase()}`;
    const { uploadUrl, expiresAt } = this.mediaStorage.createPresignedUploadUrl(storageKey, 900);

    return {
      success: true,
      data: {
        videoId,
        storageKey,
        uploadUrl,
        expiresAt,
        expiresInSeconds: 900,
      },
    };
  }

  // PIPE-UC-01: Xác nhận tải lên kho lưu trữ hoàn tất, kiểm tra thông số siêu tốc (remux tức thì nếu cần)
  @Post(':videoId/upload-complete')
  async confirmUploadComplete(
    @Param('videoId') videoId: string,
    @Body() body: any,
    @Req() req: any
  ) {
    if (req.user?.vai_tro === 'quan_tri_vien') {
      throw new ForbiddenException({
        errorCode: 'ADMIN_MANAGEMENT_ONLY',
        message: 'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống, không có quyền tải lên hoặc xử lý video.',
      });
    }
    const { storageKey, durationSeconds, browserCanPlay } = body || {};
    if (!storageKey || String(storageKey).startsWith('/videos/')) {
      throw new BadRequestException({
        message: 'Thiếu tệp video thực tế tải lên từ thiết bị của bạn.',
      });
    }

    // Chống IDOR: Xác nhận videoId và storageKey đều thuộc đúng chủ sở hữu đang đăng nhập
    const ownerRows = await this.spExecutor.executeSp(
      `SELECT TOP 1 ma_nguoi_dung FROM dbo.du_an_video WHERE ma_video = @0`,
      [videoId]
    );
    const ownerId = ownerRows?.[0]?.ma_nguoi_dung;
    if (!ownerId || String(ownerId).toLowerCase() !== String(req.user.ma_nguoi_dung).toLowerCase()) {
      throw new ForbiddenException({
        errorCode: 'VIDEO_ACCESS_DENIED',
        message: 'Bạn không có quyền xác nhận tải lên cho dự án video này.',
      });
    }
    const cleanKey = this.mediaStorage.sanitizeStorageKey(String(storageKey));
    const expectedPrefix = `raw-videos/${req.user.ma_nguoi_dung}/`;
    if (!cleanKey.startsWith(expectedPrefix)) {
      throw new ForbiddenException({
        errorCode: 'STORAGE_KEY_FORBIDDEN',
        message: 'Khóa lưu trữ tệp không thuộc sở hữu tài khoản của bạn.',
      });
    }

    const {
      normalizedStorageKey,
      durationSeconds: probedDuration,
      fileSizeBytes: actualBytes,
    } = await this.mediaStorage.ensureBrowserPlayableVideo(
      String(storageKey),
      typeof browserCanPlay === 'boolean' ? browserCanPlay : undefined
    );

    const finalDuration = Math.max(
      1,
      probedDuration || Math.round(Number(durationSeconds) || 60)
    );
    const diskPath = this.mediaStorage.resolveDiskPath(normalizedStorageKey, true);
    const sourceMime = this.mediaStorage.getMimeType(diskPath);

    // Nếu video gốc <= giới hạn Cloudinary thì đẩy trực tiếp; nếu rất nặng (>95MB) thì nén & đồng bộ chạy ngầm để không làm treo nút Upload
    if (actualBytes <= this.mediaStorage.cloudinary.maxVideoBytes) {
      await this.mediaStorage.syncToCloudIfEnabled(normalizedStorageKey, diskPath);
    } else if (this.mediaStorage.isCloudEnabled()) {
      void this.mediaStorage.syncToCloudIfEnabled(normalizedStorageKey, diskPath, {
        compressIfOversize: true,
      });
    }

    await this.spExecutor.executeSp(
      `EXEC dbo.sp_xac_nhan_tai_len_video_thanh_cong
        @ma_video = @0,
        @khoa_luu_tru = @1,
        @thoi_luong_giay = @2`,
      [videoId, normalizedStorageKey, finalDuration]
    );

    await this.spExecutor.executeSp(
      `EXEC dbo.sp_dang_ky_tai_san_luu_tru_cdn
        @ma_video = @0,
        @loai_tai_san = @1,
        @ten_bucket = @2,
        @khoa_luu_tru = @3,
        @ten_mien_cdn = @4,
        @dung_luong_byte = @5,
        @dinh_dang_mime = @6`,
      [
        videoId,
        'VIDEO_GOC',
        this.mediaStorage.getBucketNameForDb(),
        normalizedStorageKey,
        this.mediaStorage.getCdnUrlForDb(normalizedStorageKey),
        actualBytes,
        sourceMime,
      ]
    );

    return {
      success: true,
      message: 'Video đã tải lên và chuẩn hóa thành công, sẵn sàng xử lý 5 bước.',
      data: {
        videoId,
        userId: req.user.ma_nguoi_dung,
        storageKey: normalizedStorageKey,
        durationSeconds: finalDuration,
        fileSizeBytes: actualBytes,
        sourceVideoStreamUrl: this.mediaStorage.createSignedStreamUrl(
          normalizedStorageKey,
          900
        ),
      },
    };
  }

  // PIPE-UC-02 (SKILL 3, SKILL 12, SKILL 15): Kiểm tra 4 ngôn ngữ đích, trừ Quota & Khởi chạy Pipeline 5 bước thực tế
  @Post(':videoId/dispatch-job')
  async dispatchAiJob(
    @Param('videoId') videoId: string,
    @Body() body: any,
    @Req() req: any
  ) {
    if (req.user?.vai_tro === 'quan_tri_vien') {
      throw new ForbiddenException({
        errorCode: 'ADMIN_MANAGEMENT_ONLY',
        message: 'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống, không có quyền tạo hoặc xử lý video.',
      });
    }
    const idempotencyKey = req.headers['idempotency-key'] as string | undefined;
    const cached = this.securityService.getIdempotentResponse(idempotencyKey);
    if (cached) {
      return cached;
    }

    this.securityService.checkRateLimit(`ai_dispatch:${req.user.ma_nguoi_dung}`, 8, 60);

    const {
      sourceLanguage,
      targetLanguage,
      syncMode,
      audioMode,
      dubbingConfig,
      requiredMinutes,
      title,
    } = body || {};
    const normalizedTarget =
      targetLanguage === 'en'
        ? 'en-GB'
        : targetLanguage === 'vi-VN'
        ? 'vi'
        : String(targetLanguage || 'vi');

    if (!ALLOWED_TARGET_LANGUAGES.has(normalizedTarget)) {
      throw new BadRequestException({
        message:
          'Hệ thống hiện hỗ trợ các ngôn ngữ đích: Tiếng Việt (Bắt chữ âm thanh sub), Tiếng Anh (UK), Tiếng Hàn (Korea), Tiếng Nhật (Japan) và Tiếng Trung Quốc (China).',
      });
    }

    const normalizedSyncMode = ALLOWED_SYNC_MODES.has(String(syncMode || 'TU_DONG'))
      ? String(syncMode || 'TU_DONG')
      : 'TU_DONG';
    const rawAudioMode = String(audioMode || 'AUTO');
    const normalizedAudioMode = (ALLOWED_AUDIO_MODES.has(rawAudioMode) && rawAudioMode !== 'AUTO'
      ? rawAudioMode
      : 'DUB_AND_SUB') as 'AUTO' | 'SUB_ONLY_KEEP_ORIGINAL' | 'DUB_AND_SUB';

    const videoRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_chi_tiet_du_an_video @ma_video = @0, @ma_nguoi_dung = @1`,
      [videoId, req.user.ma_nguoi_dung]
    );
    const videoRecord = videoRows?.[0];
    if (!videoRecord) {
      throw new ForbiddenException({
        message: 'Không tìm thấy dự án video hoặc bạn không có quyền khởi chạy.',
      });
    }

    if (
      !videoRecord.khoa_luu_tru_video_goc ||
      String(videoRecord.khoa_luu_tru_video_goc).startsWith('/videos/')
    ) {
      throw new BadRequestException({
        message: 'Dự án này chưa có tệp video tải lên thực tế. Vui lòng tải video lên trước.',
      });
    }

    // Xác minh tệp video gốc tồn tại (trên đĩa hoặc tự tải về từ Cloudinary nếu đã purge local)
    await this.mediaStorage.ensureLocalFileForProcessing(videoRecord.khoa_luu_tru_video_goc);

    const requestedTitle = typeof title === 'string' ? title.trim().slice(0, 255) : '';
    const finalTitle = requestedTitle || videoRecord.tieu_de_video || 'Dự án Video';
    if (requestedTitle && requestedTitle !== videoRecord.tieu_de_video) {
      await this.spExecutor
        .executeSp(
          `UPDATE dbo.du_an_video SET tieu_de_video = @0, ngay_cap_nhat = GETUTCDATE() WHERE ma_video = @1 AND ma_nguoi_dung = @2`,
          [requestedTitle, videoId, req.user.ma_nguoi_dung]
        )
        .catch(() => {});
    }

    const computedMinutes = Math.max(
      1,
      Math.ceil((Number(videoRecord.thoi_luong_giay) || Number(requiredMinutes) * 60 || 60) / 60)
    );

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_kiem_tra_va_tru_han_muc_cho_tac_vu
        @ma_video = @0,
        @ma_nguoi_dung = @1,
        @ngon_ngu_nguon = @2,
        @ngon_ngu_dich = @3,
        @so_phut_yeu_cau = @4,
        @che_do_dong_bo = @5`,
      [
        videoId,
        req.user.ma_nguoi_dung,
        sourceLanguage || 'auto',
        normalizedTarget,
        computedMinutes,
        normalizedSyncMode,
      ]
    );

    const deductResult = rows?.[0];
    if (!deductResult || Number(deductResult.thanh_cong) !== 1) {
      throw new HttpException(
        {
          success: false,
          errorCode: 'INSUFFICIENT_QUOTA',
          message:
            deductResult?.thong_diep ||
            'Hạn mức thời lượng không đủ để xử lý video này. Vui lòng nạp thêm Quota!',
          currentBalance: deductResult?.so_phut_con_lai ?? 0,
        },
        HttpStatus.PAYMENT_REQUIRED
      );
    }

    await this.aiWorker.enqueueAndProcessJob({
      videoId,
      userId: req.user.ma_nguoi_dung,
      title: finalTitle,
      sourceStorageKey: videoRecord.khoa_luu_tru_video_goc,
      sourceLang: sourceLanguage || 'auto',
      targetLang: normalizedTarget,
      syncMode: normalizedSyncMode,
      audioMode: normalizedAudioMode,
      dubbingConfig: dubbingConfig && typeof dubbingConfig === 'object' ? dubbingConfig : undefined,
      requiredMinutes: computedMinutes,
    });

    const responsePayload = {
      success: true,
      message: deductResult.thong_diep,
      data: {
        jobId: `zoren_job_${Date.now()}`,
        videoId,
        targetLanguage: normalizedTarget,
        remainingQuotaMinutes: deductResult.so_phut_con_lai,
      },
    };

    this.securityService.saveIdempotentResponse(idempotencyKey, responsePayload);
    return responsePayload;
  }

  // Kiểm tra nhanh trạng thái kết nối các động cơ AI (không trả secret key)
  @Get('ai-capabilities')
  getAiCapabilities() {
    const rawKey = (process.env.GEMINI_API_KEY || '').trim();
    const geminiConfigured = Boolean(
      rawKey &&
        !rawKey.toLowerCase().includes('your_') &&
        !rawKey.toLowerCase().includes('placeholder')
    );
    const rawGroqKey = (process.env.GROQ_API_KEY || '').trim();
    const groqConfigured = Boolean(
      rawGroqKey &&
        !rawGroqKey.toLowerCase().includes('your_') &&
        !rawGroqKey.toLowerCase().includes('placeholder')
    );
    return {
      success: true,
      data: {
        geminiConfigured,
        geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
        geminiTtsModel: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts',
        groqConfigured,
        groqModel: process.env.GROQ_ASR_MODEL || 'whisper-large-v3-turbo',
        freeZeroTokenEngines: [
          'Visual Hard-Sub OCR (RapidOCR ONNX + Gemini 3 Flash Vision) & Hybrid Demucs HTDemucs + UVR Voc_FT DirectML (0 token)',
          'ffmpeg-python Engine + HuggingFace Hub Cache (D:\\ZOREN_AI_MODELS) • Tách 4 kênh Vocals/Drums/Bass/Other',
          'PhoWhisper-Medium CT2 + Viet-ASR Zipformer2 + Google Speech 3-Way Consensus + Viet74K (0 token)',
          'Gemini 3.5-Transcribe Plain Audio Listener + Gemini 3 Flash Semantic Proofreader',
          'Hybrid TTS Lồng Tiếng & Chuyển Ngữ (Gemini 3.8/3.1 TTS + Edge-TTS Neural $0 + Praat Melody PSOLA)',
        ],
      },
    };
  }

  private resolveOutputVariants(video: any) {
    const rawMainKey = video?.khoa_luu_tru_video_thanh_pham
      ? String(video.khoa_luu_tru_video_thanh_pham)
      : '';
    const mainExists = Boolean(rawMainKey) && this.mediaStorage.exists(rawMainKey);
    const mainKey = mainExists ? rawMainKey : null;

    const dubbedVoiceStreamUrl = this.mediaStorage.createSignedStreamUrl(
      video?.khoa_luu_tru_am_thanh_dich,
      900
    );
    const hasDubbedOutput = Boolean(mainKey) && Boolean(dubbedVoiceStreamUrl);

    const origVariantKey = mainKey
      ? this.mediaStorage.deriveOriginalAudioVariantKey(mainKey)
      : '';
    const origVariantExists =
      hasDubbedOutput && Boolean(origVariantKey) && this.mediaStorage.exists(origVariantKey);

    const voiceSubKey = hasDubbedOutput ? mainKey : null;
    const originalAudioKey = !mainKey
      ? null
      : hasDubbedOutput
      ? origVariantExists
        ? origVariantKey
        : null
      : mainKey;

    const syncMode = String(video?.che_do_dong_bo || '').trim();
    const isMusicProject =
      syncMode === 'BAI_HAT_AM_NHAC' || syncMode === 'THUAN_NHAC_NHIP_DIEU';

    const voiceSubOutputStreamUrl = this.mediaStorage.createSignedStreamUrl(
      voiceSubKey,
      900
    );
    const originalAudioOutputStreamUrl = this.mediaStorage.createSignedStreamUrl(
      originalAudioKey,
      900
    );

    const preferredDefaultKey = mainKey || originalAudioKey;
    const outputVideoStreamUrl = this.mediaStorage.createSignedStreamUrl(
      preferredDefaultKey,
      900
    );
    const voiceSubEnabled = Boolean(voiceSubOutputStreamUrl);

    return {
      mainKey,
      origVariantKey,
      voiceSubKey,
      originalAudioKey,
      dubbedVoiceStreamUrl,
      hasDubbedOutput,
      hasOriginalAudioOutput: Boolean(originalAudioOutputStreamUrl),
      voiceSubOutputStreamUrl,
      originalAudioOutputStreamUrl,
      outputVideoStreamUrl,
      voiceSubEnabled,
      isMusicProject,
    };
  }

  // Xem chi tiết dự án video + Signed Stream URLs toàn diện cho từng giai đoạn + Nhật ký 5 bước AI
  @Get(':videoId')
  async getVideoDetail(@Param('videoId') videoId: string, @Req() req: any) {
    const ownerParam =
      req.user.vai_tro === 'quan_tri_vien' ? null : req.user.ma_nguoi_dung;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_chi_tiet_du_an_video @ma_video = @0, @ma_nguoi_dung = @1`,
      [videoId, ownerParam]
    );
    const video = rows?.[0];
    if (!video) {
      throw new ForbiddenException({
        message: 'Không tìm thấy dự án video hoặc bạn không có quyền truy cập.',
      });
    }

    const logRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_nhat_ky_tien_trinh_ai_theo_video @ma_video = @0`,
      [videoId]
    );

    const sourceVideoStreamUrl = this.mediaStorage.createSignedStreamUrl(
      video.khoa_luu_tru_video_goc,
      900
    );
    const extractedVocalStreamUrl = this.mediaStorage.createSignedStreamUrl(
      video.khoa_luu_tru_am_thanh_goc,
      900
    );
    const extractedBgmStreamUrl = this.mediaStorage.createSignedStreamUrl(
      video.khoa_luu_tru_nhac_nen,
      900
    );
    const variants = this.resolveOutputVariants(video);

    const originalSubtitleSrtDownloadUrl = video.khoa_luu_tru_phu_de_goc
      ? this.mediaStorage.createSignedDownloadUrl(
          video.khoa_luu_tru_phu_de_goc,
          `${video.tieu_de_video || 'phu-de-goc'}_orig.srt`,
          900
        )
      : null;

    let translatedSubtitleVttUrl: string | null = null;
    let translatedSubtitleSrtDownloadUrl: string | null = null;
    if (video.khoa_luu_tru_phu_de_dich) {
      const srtKey = String(video.khoa_luu_tru_phu_de_dich);
      const vttKey = srtKey.replace(/\.srt$/i, '.vtt');
      translatedSubtitleVttUrl = this.mediaStorage.createSignedStreamUrl(vttKey, 900);
      translatedSubtitleSrtDownloadUrl = this.mediaStorage.createSignedDownloadUrl(
        srtKey,
        `${video.tieu_de_video || 'phu-de'}_${video.ngon_ngu_dich || 'sub'}.srt`,
        900
      );
    }

    const liveProgress = this.aiWorker.getLiveProgressSnapshot(videoId);

    return {
      success: true,
      data: {
        ...video,
        sourceVideoStreamUrl,
        outputVideoStreamUrl: variants.outputVideoStreamUrl,
        originalAudioOutputStreamUrl: variants.originalAudioOutputStreamUrl,
        voiceSubOutputStreamUrl: variants.voiceSubOutputStreamUrl,
        hasDubbedOutput: variants.hasDubbedOutput,
        hasOriginalAudioOutput: variants.hasOriginalAudioOutput,
        extractedVocalStreamUrl,
        extractedBgmStreamUrl,
        dubbedVoiceStreamUrl: variants.dubbedVoiceStreamUrl,
        voiceSubEnabled: variants.voiceSubEnabled,
        originalSubtitleSrtDownloadUrl,
        translatedSubtitleVttUrl,
        translatedSubtitleSrtDownloadUrl,
        pipelineLogs: logRows,
        liveProgress,
      },
    };
  }

  @Post(':videoId/prepare-original-variant')
  async prepareOriginalVariant(@Param('videoId') videoId: string, @Req() req: any) {
    const ownerParam =
      req.user.vai_tro === 'quan_tri_vien' ? null : req.user.ma_nguoi_dung;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_chi_tiet_du_an_video @ma_video = @0, @ma_nguoi_dung = @1`,
      [videoId, ownerParam]
    );
    const video = rows?.[0];
    if (!video) {
      throw new ForbiddenException({
        message: 'Bạn không phải là chủ sở hữu của dự án video này!',
      });
    }
    if (!video.khoa_luu_tru_video_thanh_pham || !video.khoa_luu_tru_video_goc) {
      throw new BadRequestException({
        message: 'Video chưa có đủ tệp thành phẩm và video gốc để tách giữ âm thanh gốc.',
      });
    }

    const variants = this.resolveOutputVariants(video);
    if (variants.originalAudioOutputStreamUrl) {
      return {
        success: true,
        data: {
          videoId,
          created: false,
          originalAudioOutputStreamUrl: variants.originalAudioOutputStreamUrl,
        },
      };
    }

    const { variantKey, created } = await this.mediaStorage.ensureOriginalAudioVariant(
      String(video.khoa_luu_tru_video_thanh_pham),
      String(video.khoa_luu_tru_video_goc)
    );

    return {
      success: true,
      data: {
        videoId,
        created,
        originalAudioOutputStreamUrl: this.mediaStorage.createSignedStreamUrl(
          variantKey,
          900
        ),
      },
    };
  }

  // PIPE-UC-05 (SKILL 8): Cấp Presigned Download URL (TTL 15 phút) sau khi xác thực quyền sở hữu
  @Get(':videoId/download-url')
  async getPresignedDownloadUrl(
    @Param('videoId') videoId: string,
    @Query('variant') variant: string | undefined,
    @Req() req: any
  ) {
    const ownerParam =
      req.user.vai_tro === 'quan_tri_vien' ? null : req.user.ma_nguoi_dung;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_chi_tiet_du_an_video @ma_video = @0, @ma_nguoi_dung = @1`,
      [videoId, ownerParam]
    );

    const video = rows?.[0];
    if (!video) {
      throw new ForbiddenException({
        message: 'Bạn không phải là chủ sở hữu của dự án video này!',
      });
    }

    if (!video.khoa_luu_tru_video_thanh_pham) {
      throw new BadRequestException({
        message: 'Video này chưa xử lý hoàn tất nên chưa có tệp thành phẩm để tải xuống.',
      });
    }

    const variants = this.resolveOutputVariants(video);
    const reqVar = String(variant || '').trim().toLowerCase();
    const baseTitle = video.tieu_de_video || 'video-chuyen-ngu';
    const langSuffix = video.ngon_ngu_dich || 'localized';

    let targetKey: string | null = null;
    let resolvedVariant: 'orig' | 'dub' = 'orig';

    if (reqVar === 'orig' || reqVar === 'original') {
      resolvedVariant = 'orig';
      targetKey = variants.originalAudioKey;
      if (
        !targetKey &&
        variants.hasDubbedOutput &&
        variants.mainKey &&
        video.khoa_luu_tru_video_goc
      ) {
        const remux = await this.mediaStorage.ensureOriginalAudioVariant(
          variants.mainKey,
          String(video.khoa_luu_tru_video_goc)
        );
        targetKey = remux.variantKey;
      }
      if (!targetKey) {
        throw new BadRequestException({
          message: 'Không tìm thấy bản video âm thanh gốc đã xử lý để tải xuống.',
        });
      }
    } else if (reqVar === 'dub' || reqVar === 'voice_sub') {
      resolvedVariant = 'dub';
      if (!variants.voiceSubKey) {
        throw new BadRequestException({
          message:
            'Video này chưa tạo bản Voice Sub lồng tiếng. Hãy bật/tạo Voice Sub trước khi tải.',
        });
      }
      targetKey = variants.voiceSubKey;
    } else {
      resolvedVariant =
        variants.voiceSubEnabled && variants.voiceSubKey ? 'dub' : 'orig';
      targetKey =
        resolvedVariant === 'dub'
          ? variants.voiceSubKey
          : variants.originalAudioKey || variants.mainKey;
    }

    const variantTag = resolvedVariant === 'dub' ? 'voice_sub' : 'am_goc';
    const downloadFilename = `${baseTitle}_${langSuffix}_${variantTag}.mp4`;

    const downloadUrl = this.mediaStorage.createSignedDownloadUrl(
      targetKey,
      downloadFilename,
      900
    );

    const subtitleSrtDownloadUrl = video.khoa_luu_tru_phu_de_dich
      ? this.mediaStorage.createSignedDownloadUrl(
          video.khoa_luu_tru_phu_de_dich,
          `${video.tieu_de_video || 'phu-de'}_${video.ngon_ngu_dich || 'sub'}.srt`,
          900
        )
      : null;

    const originalSubtitleSrtDownloadUrl = video.khoa_luu_tru_phu_de_goc
      ? this.mediaStorage.createSignedDownloadUrl(
          video.khoa_luu_tru_phu_de_goc,
          `${video.tieu_de_video || 'phu-de-goc'}_orig.srt`,
          900
        )
      : null;

    const expiresAt = Math.floor(Date.now() / 1000) + 900;

    return {
      success: true,
      data: {
        videoId,
        variant: resolvedVariant,
        downloadUrl,
        subtitleSrtDownloadUrl,
        originalSubtitleSrtDownloadUrl,
        expiresInSeconds: 900,
        expiresAt,
      },
    };
  }

  // Xóa sạch dự án video và các tệp vật lý liên quan qua Stored Procedure sp_xoa_du_an_video
  @Delete(':videoId')
  async deleteVideoProject(@Param('videoId') videoId: string, @Req() req: any) {
    const ownerParam =
      req.user.vai_tro === 'quan_tri_vien' ? null : req.user.ma_nguoi_dung;

    const existingRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_chi_tiet_du_an_video @ma_video = @0, @ma_nguoi_dung = @1`,
      [videoId, ownerParam]
    );
    const projectOwnerId = existingRows?.[0]?.ma_nguoi_dung || req.user.ma_nguoi_dung;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_xoa_du_an_video @ma_video = @0, @ma_nguoi_dung = @1`,
      [videoId, ownerParam]
    );
    const del = rows?.[0];
    if (!del || Number(del.thanh_cong) !== 1) {
      throw new ForbiddenException({
        message: del?.thong_diep || 'Không tìm thấy dự án hoặc bạn không có quyền xóa.',
      });
    }

    const translatedVttKey = del.khoa_luu_tru_phu_de_dich
      ? String(del.khoa_luu_tru_phu_de_dich).replace(/\.srt$/i, '.vtt')
      : null;
    const origVariantKey = del.khoa_luu_tru_video_thanh_pham
      ? this.mediaStorage.deriveOriginalAudioVariantKey(del.khoa_luu_tru_video_thanh_pham)
      : null;

    this.mediaStorage.deleteStoredKeys([
      del.khoa_luu_tru_video_goc,
      del.khoa_luu_tru_am_thanh_goc,
      del.khoa_luu_tru_nhac_nen,
      del.khoa_luu_tru_am_thanh_dich,
      del.khoa_luu_tru_video_thanh_pham,
      origVariantKey,
      del.khoa_luu_tru_phu_de_goc,
      del.khoa_luu_tru_phu_de_dich,
      translatedVttKey,
    ]);
    this.mediaStorage.deleteRawFilesByVideoId(projectOwnerId, videoId);

    return {
      success: true,
      message: 'Đã xóa dự án video và dọn dẹp tệp lưu trữ thành công.',
    };
  }
}
