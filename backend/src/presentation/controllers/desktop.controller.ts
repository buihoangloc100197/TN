import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { Response } from 'express';
import { SpExecutorService } from '../../infrastructure/database/sp-executor.service';
import { GoogleOAuthService } from '../../infrastructure/security/google-oauth.service';
import {
  SecurityResiliencyService,
  SingleSessionGuard,
} from '../../infrastructure/security/security.guard';
import { MediaStorageService } from '../../infrastructure/storage/media-storage.service';

interface DesktopJobPayload {
  jobId: string;
  userId: string;
  minutesReserved: number;
  maxDurationSec: number;
  exp: number;
}

type SpeakerArchetype =
  | 'female_young'
  | 'male_young'
  | 'female_elder'
  | 'male_elder'
  | 'child';

type EmotionTone =
  | 'neutral'
  | 'sad'
  | 'angry'
  | 'happy'
  | 'urgent'
  | 'whisper';

interface TranslatedSegment {
  id: number;
  start: number;
  end: number;
  originalText: string;
  translatedText: string;
  speaker?: SpeakerArchetype;
  emotion?: EmotionTone;
}

const LANG_NAMES: Record<string, string> = {
  vi: 'Vietnamese',
  en: 'English',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese (Simplified)',
};

@Controller()
export class DesktopController {
  private readonly logger = new Logger(DesktopController.name);
  private readonly ephemeralSecret = crypto.randomBytes(32).toString('hex');
  private commitTableEnsured = false;

  private async ensureCommitLockTable(): Promise<void> {
    if (this.commitTableEnsured) return;
    await this.spExecutor.executeSp(`
      IF OBJECT_ID(N'dbo.desktop_job_da_quyet_toan', N'U') IS NULL
      BEGIN
        CREATE TABLE dbo.desktop_job_da_quyet_toan (
          job_id NVARCHAR(80) NOT NULL PRIMARY KEY,
          ma_nguoi_dung NVARCHAR(64) NOT NULL,
          so_phut_da_tru INT NOT NULL,
          ngay_tao DATETIME2 NOT NULL DEFAULT GETUTCDATE()
        );
      END
    `);
    this.commitTableEnsured = true;
  }

  constructor(
    private readonly spExecutor: SpExecutorService,
    private readonly googleOAuth: GoogleOAuthService,
    private readonly securityService: SecurityResiliencyService,
    private readonly mediaStorage: MediaStorageService
  ) {}

  private getSigningSecret(): string {
    const s = (process.env.SESSION_SECRET || '').trim();
    return s || this.ephemeralSecret;
  }

  private signJobToken(payload: DesktopJobPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifyJobToken(token: string, expectedUserId: string): DesktopJobPayload {
    if (!token || !token.includes('.')) {
      throw new UnauthorizedException({ message: 'Mã phiên xử lý video không hợp lệ.' });
    }
    const [encoded, sig] = token.split('.');
    const expected = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw new UnauthorizedException({ message: 'Chữ ký phiên xử lý video không hợp lệ.' });
    }
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as DesktopJobPayload;
    if (!payload.exp || Date.now() > payload.exp) {
      throw new UnauthorizedException({ message: 'Phiên xử lý video đã hết hạn.' });
    }
    if (payload.userId !== expectedUserId) {
      throw new UnauthorizedException({ message: 'Phiên xử lý không khớp tài khoản hiện tại.' });
    }
    return payload;
  }

  private assertCustomerOnlyForDesktop(req: any): void {
    if (req?.user?.vai_tro === 'quan_tri_vien') {
      throw new HttpException(
        {
          errorCode: 'ADMIN_DESKTOP_FORBIDDEN',
          message:
            'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống tại Cổng Quản trị (https://adzoren.lhutech.click), không được phép đăng nhập hoặc xử lý video trên ZOREN Studio Desktop.',
        },
        HttpStatus.FORBIDDEN
      );
    }
  }

  // ============================================================================
  // 1. GOOGLE OAUTH DEEP LINK CHO DESKTOP APP (RFC 8252: System Browser -> zoren://)
  // ============================================================================

  @Get('auth/google/desktop-start')
  startDesktopGoogleOAuth(@Res() res: Response) {
    const clientId = this.googleOAuth.getGoogleClientId();
    if (!clientId) {
      return res
        .status(500)
        .send('<h3>Hệ thống chưa cấu hình GOOGLE_CLIENT_ID trên máy chủ.</h3>');
    }
    const redirectUri = `${this.mediaStorage.getBackendOrigin()}/api/v1/auth/google/desktop-callback`;
    const state = this.googleOAuth.createDesktopOAuthState();

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
      state,
    });

    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  @Get('auth/google/desktop-callback')
  async handleDesktopGoogleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: any,
    @Res() res: Response
  ) {
    if (!code || !this.googleOAuth.verifyDesktopOAuthState(state)) {
      return res
        .status(400)
        .send('<h3>Yêu cầu xác thực Google không hợp lệ hoặc đã hết hạn. Vui lòng thử lại từ ZOREN Studio.</h3>');
    }

    try {
      const redirectUri = `${this.mediaStorage.getBackendOrigin()}/api/v1/auth/google/desktop-callback`;
      const googleProfile = await this.googleOAuth.exchangeAuthorizationCode(code, redirectUri);

      // Quy tắc mới: 1 Gmail = 1 tài khoản duy nhất
      const existingAccounts = await this.spExecutor.executeSp(
        `EXEC dbo.sp_lay_tai_khoan_theo_email @email = @0`,
        [googleProfile.email]
      );

      let userId: string;
      const deviceInfo = 'ZOREN Studio Desktop (Google OAuth)';

      if (existingAccounts && existingAccounts.length > 0) {
        if (String(existingAccounts[0].vai_tro || '').toLowerCase() === 'quan_tri_vien') {
          await this.spExecutor.writeAuditLog({
            userId: existingAccounts[0].ma_nguoi_dung,
            action: 'DANG_NHAP_BI_CHAN_PHAN_QUYEN',
            target: `email:${googleProfile.email}`,
            ip: req.ip || '127.0.0.1',
            userAgent: req.headers['user-agent'],
            result: 'THAT_BAI',
            detail: 'Chặn tài khoản Quản trị viên đăng nhập Google vào ZOREN Studio Desktop',
          });
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          return res.status(403).send(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Không được phép đăng nhập Desktop</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0b0f19; color: #f1f5f9; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { background: #121827; border: 1px solid #ef4444; border-radius: 16px; padding: 32px; max-width: 480px; text-align: center; }
    h2 { color: #f87171; }
    a.btn { display: inline-block; margin-top: 18px; padding: 12px 24px; border-radius: 999px; background: #22d3ee; color: #06101c; font-weight: 700; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Tài khoản Quản trị viên không được phép đăng nhập Desktop</h2>
    <p>Tài khoản <strong>Quản trị viên (Admin)</strong> chỉ dùng để quản lý hệ thống tại Cổng Quản trị, không có quyền sử dụng ứng dụng xử lý video <strong>ZOREN Studio Desktop</strong>.</p>
    <a class="btn" href="https://adzoren.lhutech.click/sign-in">Mở Cổng Quản Trị (adzoren)</a>
  </div>
</body>
</html>`);
        }
        userId = existingAccounts[0].ma_nguoi_dung;
      } else {
        // Tự động tạo đúng 1 tài khoản duy nhất cho Gmail này
        const baseName = googleProfile.email
          .split('@')[0]
          .replace(/[^a-zA-Z0-9_]/g, '')
          .slice(0, 16) || 'zoren_user';
        const uniqueUsername = `${baseName}_${crypto.randomBytes(2).toString('hex')}`;
        const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);
        const tempSession = `pending_${crypto.randomBytes(16).toString('hex')}`;

        const createdRows = await this.spExecutor.executeSp(
          `DECLARE @new_id UNIQUEIDENTIFIER;
           EXEC dbo.sp_dang_ky_tai_khoan_tu_google
             @ten_dang_nhap = @0,
             @email = @1,
             @mat_khau_ma_hoa = @2,
             @ho_ten = @3,
             @ma_google_id = @4,
             @anh_dai_dien = @5,
             @token_phien_moi = @6,
             @thiet_bi = @7,
             @ma_nguoi_dung_moi = @new_id OUTPUT;`,
          [
            uniqueUsername,
            googleProfile.email,
            randomPasswordHash,
            googleProfile.fullName || uniqueUsername,
            googleProfile.googleId,
            googleProfile.avatar,
            tempSession,
            deviceInfo,
          ]
        );
        userId = createdRows?.[0]?.ma_nguoi_dung;
      }

      const sessionToken = `${userId}:sess_${crypto.randomBytes(24).toString('hex')}`;
      await this.spExecutor.executeSp(
        `EXEC dbo.sp_cap_nhat_phien_don @ma_nguoi_dung = @0, @token_phien_moi = @1, @thiet_bi = @2`,
        [userId, sessionToken, deviceInfo]
      );

      const profileRows = await this.spExecutor.executeSp(
        `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
        [userId]
      );
      const fullProfile = profileRows?.[0];

      await this.spExecutor.writeAuditLog({
        userId,
        action: 'DANG_NHAP_GOOGLE_DESKTOP',
        target: `email:${googleProfile.email}`,
        ip: req.ip || '127.0.0.1',
        userAgent: req.headers['user-agent'],
        result: 'THANH_CONG',
        detail: `Đăng nhập ZOREN Studio Desktop qua Google (${googleProfile.email})`,
      });

      const desktopCode = this.googleOAuth.createDesktopExchangeCode(sessionToken, fullProfile);
      const deepLinkUrl = `zoren://auth-callback?code=${encodeURIComponent(desktopCode)}`;

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'"
      );
      return res.send(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Đăng nhập ZOREN Studio thành công</title>
  <meta http-equiv="refresh" content="0;url=${deepLinkUrl}" />
  <style>
    body { font-family: system-ui, sans-serif; background: #0b0f19; color: #f1f5f9; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { background: #121827; border: 1px solid #23304a; border-radius: 16px; padding: 32px; max-width: 440px; text-align: center; }
    a.btn { display: inline-block; margin-top: 18px; padding: 12px 24px; border-radius: 999px; background: #22d3ee; color: #06101c; font-weight: 700; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Xác thực Google thành công!</h2>
    <p>Trình duyệt đang tự động mở lại ứng dụng <strong>ZOREN Studio</strong>. Bạn có thể đóng tab này sau khi ứng dụng hiện lên.</p>
    <a class="btn" href="${deepLinkUrl}">Mở lại ZOREN Studio</a>
  </div>
</body>
</html>`);
    } catch (err: any) {
      this.logger.error(`Desktop Google OAuth error: ${err?.message || err}`);
      return res
        .status(500)
        .send('<h3>Không thể hoàn tất đăng nhập Google. Vui lòng thử lại từ ZOREN Studio.</h3>');
    }
  }

  @Post('auth/google/desktop-exchange')
  @HttpCode(HttpStatus.OK)
  async exchangeDesktopCode(@Body() body: any) {
    const code = String(body?.code || '').trim();
    if (!code) {
      throw new BadRequestException({ message: 'Thiếu mã xác thực Google từ Deep Link.' });
    }
    const result = this.googleOAuth.consumeDesktopExchangeCode(code);
    if (!result) {
      throw new UnauthorizedException({
        message: 'Mã xác thực đã hết hạn hoặc đã được sử dụng. Vui lòng đăng nhập Google lại.',
      });
    }
    if (String((result as any)?.user?.vai_tro || '').toLowerCase() === 'quan_tri_vien') {
      throw new HttpException(
        {
          errorCode: 'ADMIN_DESKTOP_FORBIDDEN',
          message:
            'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống tại Cổng Quản trị (https://adzoren.lhutech.click), không được phép đăng nhập vào ứng dụng xử lý video ZOREN Studio Desktop.',
        },
        HttpStatus.FORBIDDEN
      );
    }
    return {
      success: true,
      data: result,
    };
  }

  // ============================================================================
  // 2. DESKTOP AI GATEWAY & SERVER-AUTHORITATIVE QUOTA (RESERVE -> PROCESS -> COMMIT)
  // ============================================================================

  @Post('desktop/jobs/reserve')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async reserveDesktopJob(@Body() body: any, @Req() req: any) {
    this.assertCustomerOnlyForDesktop(req);
    const userId = req.user.ma_nguoi_dung;
    this.securityService.checkRateLimit(`desktop_reserve:${userId}`, 20, 60);

    const durationSeconds = Math.max(1, Number(body?.durationSeconds || 60));
    const minutesNeeded = Math.max(1, Math.ceil(durationSeconds / 60));

    const profileRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
      [userId]
    );
    const remaining = Number(profileRows?.[0]?.so_phut_con_lai ?? 0);

    if (remaining < minutesNeeded) {
      throw new HttpException(
        {
          errorCode: 'INSUFFICIENT_QUOTA',
          message: `Số dư hiện có (${remaining} phút) không đủ để xử lý video ${minutesNeeded} phút. Vui lòng nạp thêm phút.`,
          remainingMinutes: remaining,
          requiredMinutes: minutesNeeded,
        },
        HttpStatus.PAYMENT_REQUIRED
      );
    }

    const jobId = `djob_${crypto.randomBytes(12).toString('hex')}`;
    const jobToken = this.signJobToken({
      jobId,
      userId,
      minutesReserved: minutesNeeded,
      maxDurationSec: durationSeconds + 30,
      exp: Date.now() + 180 * 60 * 1000,
    });

    return {
      success: true,
      data: {
        jobId,
        jobToken,
        minutesReserved: minutesNeeded,
        remainingMinutes: remaining,
      },
    };
  }

  @Post('desktop/ai/process-audio')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async processDesktopAudio(@Body() body: any, @Req() req: any) {
    this.assertCustomerOnlyForDesktop(req);
    const userId = req.user.ma_nguoi_dung;
    const job = this.verifyJobToken(String(body?.jobToken || ''), userId);

    const audioBase64 = String(body?.audioBase64 || '').trim();
    const sourceLang = String(body?.sourceLang || 'auto').trim().toLowerCase();
    const targetLang = String(body?.targetLang || 'en').trim().toLowerCase();

    if (!audioBase64) {
      throw new BadRequestException({ message: 'Thiếu dữ liệu âm thanh nén để nhận diện.' });
    }

    const audioBuffer = Buffer.from(audioBase64, 'base64');
    if (audioBuffer.length > 25 * 1024 * 1024) {
      throw new BadRequestException({ message: 'Tệp âm thanh nén vượt quá giới hạn 25 MB.' });
    }

    // Bước A: Nhận diện giọng nói bằng Groq Whisper (API Key giữ hoàn toàn trên Server)
    const asrResult = await this.transcribeWithGroq(audioBuffer, sourceLang);
    const actualDurationSec = Math.max(1, Math.round(asrResult.duration || job.maxDurationSec));
    const actualMinutes = Math.max(1, Math.ceil(actualDurationSec / 60));

    // Bước B: Dịch ngữ cảnh bằng bộ xoay tua miễn phí (Groq -> OpenRouter -> SambaNova)
    const { segments, providerUsed } = await this.translateSegmentsRotating(
      asrResult.segments,
      asrResult.detectedLang || sourceLang,
      targetLang
    );

    return {
      success: true,
      data: {
        jobId: job.jobId,
        detectedLang: asrResult.detectedLang || sourceLang,
        targetLang,
        actualDurationSec,
        actualMinutes,
        providerUsed,
        segments,
      },
    };
  }

  /**
   * Bước 2 tách riêng: Chỉ nhận diện lời thoại Whisper ASR (tránh timeout cho video dài 30-120 phút)
   */
  @Post('desktop/ai/transcribe')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async transcribeDesktopAudio(@Body() body: any, @Req() req: any) {
    this.assertCustomerOnlyForDesktop(req);
    const userId = req.user.ma_nguoi_dung;
    const job = this.verifyJobToken(String(body?.jobToken || ''), userId);

    const audioBase64 = String(body?.audioBase64 || '').trim();
    const sourceLang = String(body?.sourceLang || 'auto').trim().toLowerCase();

    if (!audioBase64) {
      throw new BadRequestException({ message: 'Thiếu dữ liệu âm thanh nén để nhận diện.' });
    }

    const audioBuffer = Buffer.from(audioBase64, 'base64');
    if (audioBuffer.length > 25 * 1024 * 1024) {
      throw new BadRequestException({ message: 'Tệp âm thanh nén vượt quá giới hạn 25 MB.' });
    }

    const asrResult = await this.transcribeWithGroq(audioBuffer, sourceLang);
    const actualDurationSec = Math.max(1, Math.round(asrResult.duration || job.maxDurationSec));
    const actualMinutes = Math.max(1, Math.ceil(actualDurationSec / 60));

    return {
      success: true,
      data: {
        jobId: job.jobId,
        detectedLang: asrResult.detectedLang || sourceLang,
        actualDurationSec,
        actualMinutes,
        segments: asrResult.segments,
      },
    };
  }

  /**
   * Bước 3 tách riêng: Dịch từng cụm nhỏ (tối đa 80 câu/request) để mỗi request chỉ mất ~8-15 giây,
   * loại bỏ hoàn toàn lỗi timeout 180s trên video dài 30-180 phút.
   */
  @Post('desktop/ai/translate-batch')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async translateDesktopBatch(@Body() body: any, @Req() req: any) {
    this.assertCustomerOnlyForDesktop(req);
    const userId = req.user.ma_nguoi_dung;
    const job = this.verifyJobToken(String(body?.jobToken || ''), userId);
    this.securityService.checkRateLimit(`desktop_translate:${userId}`, 120, 60);

    const sourceLang = String(body?.sourceLang || 'auto').trim().toLowerCase();
    const targetLang = String(body?.targetLang || 'vi').trim().toLowerCase();
    const rawSegments = Array.isArray(body?.segments) ? body.segments.slice(0, 80) : [];

    if (rawSegments.length === 0) {
      return {
        success: true,
        data: { jobId: job.jobId, providerUsed: 'none', segments: [] },
      };
    }

    const normalized = rawSegments.map((s: any, idx: number) => ({
      id: Number(s?.id ?? idx + 1),
      start: Number(s?.start ?? 0),
      end: Number(s?.end ?? 0),
      text: String(s?.text ?? s?.originalText ?? '').trim(),
    }));

    const { segments, providerUsed } = await this.translateSegmentsRotating(
      normalized,
      sourceLang,
      targetLang
    );

    return {
      success: true,
      data: {
        jobId: job.jobId,
        providerUsed,
        segments,
      },
    };
  }

  /**
   * Bộ đóng gói MessagePack thuần TypeScript (không cần thư viện ngoài)
   * dùng để gửi trực tiếp binary reference_audio lên Fish Audio /v1/tts (Kiểu A — Zero-Shot Cross-Lingual Cloning).
   */
  private encodeFishMsgPack(val: any): Buffer {
    if (val === null || val === undefined) return Buffer.from([0xc0]);
    if (typeof val === 'boolean') return Buffer.from([val ? 0xc3 : 0xc2]);
    if (typeof val === 'number' && Number.isInteger(val)) {
      if (val >= 0 && val <= 127) return Buffer.from([val]);
      const b = Buffer.alloc(5);
      b[0] = 0xd2;
      b.writeInt32BE(val, 1);
      return b;
    }
    if (typeof val === 'string') {
      const sb = Buffer.from(val, 'utf8');
      if (sb.length <= 31) return Buffer.concat([Buffer.from([0xa0 | sb.length]), sb]);
      if (sb.length <= 255) return Buffer.concat([Buffer.from([0xd9, sb.length]), sb]);
      const hdr = Buffer.alloc(3);
      hdr[0] = 0xda;
      hdr.writeUInt16BE(sb.length, 1);
      return Buffer.concat([hdr, sb]);
    }
    if (Buffer.isBuffer(val)) {
      if (val.length <= 255) return Buffer.concat([Buffer.from([0xc4, val.length]), val]);
      if (val.length <= 65535) {
        const hdr = Buffer.alloc(3);
        hdr[0] = 0xc5;
        hdr.writeUInt16BE(val.length, 1);
        return Buffer.concat([hdr, val]);
      }
      const hdr = Buffer.alloc(5);
      hdr[0] = 0xc6;
      hdr.writeUInt32BE(val.length, 1);
      return Buffer.concat([hdr, val]);
    }
    if (Array.isArray(val)) {
      const parts: Uint8Array[] = [Buffer.from([0x90 | (val.length & 0x0f)])];
      for (const item of val) parts.push(this.encodeFishMsgPack(item));
      return Buffer.concat(parts);
    }
    if (typeof val === 'object') {
      const entries = Object.entries(val).filter(([, v]) => v !== undefined);
      const parts: Uint8Array[] = [Buffer.from([0x80 | (entries.length & 0x0f)])];
      for (const [k, v] of entries) {
        parts.push(this.encodeFishMsgPack(k));
        parts.push(this.encodeFishMsgPack(v));
      }
      return Buffer.concat(parts);
    }
    return Buffer.from([0xc0]);
  }

  private applyFishEmotionTag(text: string, emotion: string): string {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return clean;
    // Tránh chèn trùng nếu câu đã có thẻ diễn xuất (...) ở đầu
    if (/^\([a-z\s-]{2,20}\)\s+/i.test(clean)) return clean;
    const emo = (emotion || 'neutral').toLowerCase().trim();
    const map: Record<string, string> = {
      angry: '(angry)',
      sad: '(sad)',
      happy: '(excited)',
      urgent: '(panicked)',
      whisper: '(whispering)',
    };
    const tag = map[emo];
    return tag ? `${tag} ${clean}` : clean;
  }

  @Post('desktop/ai/tts-line')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async synthesizeElevenLabsLine(@Body() body: any, @Req() req: any) {
    this.assertCustomerOnlyForDesktop(req);
    const userId = req.user.ma_nguoi_dung;
    // Bắt buộc có jobToken hợp lệ (đã kiểm tra đủ số dư phút) + rate-limit cao đủ cho video dài 4-6 luồng song song
    this.verifyJobToken(String(body?.jobToken || ''), userId);
    this.securityService.checkRateLimit(`desktop_tts:${userId}`, 600, 60);

    const text = String(body?.text || '').trim().slice(0, 1000);
    const targetLang = String(body?.targetLang || 'vi').trim().toLowerCase();
    const speaker = String(body?.speaker || 'female_young').trim();
    const emotion = String(body?.emotion || 'neutral').trim();
    const originalText = String(body?.originalText || '').trim().slice(0, 400);
    const refAudioBase64 =
      typeof body?.referenceAudioBase64 === 'string' ? body.referenceAudioBase64.trim() : '';

    if (!text) {
      return { success: true, data: { provider: 'fallback', audioBase64: null } };
    }

    // =========================================================================
    // ƯU TIÊN SỐ 1: FISH AUDIO S3 PRO (KIỂU A — ZERO-SHOT CROSS-LINGUAL CLONING)
    // Lấy trực tiếp đoạn giọng gốc của nhân vật trong phim (referenceAudioBase64)
    // để giữ nguyên chất giọng, giới tính, độ tuổi, cảm xúc & nhịp ngắt nghỉ!
    // =========================================================================
    const fishApiKey = (process.env.FISH_AUDIO_API_KEY || '').trim();
    if (fishApiKey) {
      const expressiveText = this.applyFishEmotionTag(text, emotion);
      const primaryModel = (process.env.FISH_AUDIO_MODEL || 's3-pro-free').trim();
      const fishModels = Array.from(new Set([primaryModel, 's2.1-pro-free']));

      // Giọng cộng đồng tiếng Việt chuẩn phim trên Fish Audio (dùng khi đoạn gốc im lặng/nhiễu không clone được)
      const isMaleSpeaker = speaker.includes('male');
      const fallbackRefId = isMaleSpeaker
        ? (process.env.FISH_AUDIO_VI_MALE_ID || '8e6df6520c4e404cab5d1ebb48a8c815').trim()
        : (process.env.FISH_AUDIO_VI_FEMALE_ID || '9ac6a11757ed4662aff7cb64bc33e868').trim();

      let refAudioBuf: Buffer | null = null;
      if (refAudioBase64 && refAudioBase64.length >= 256 && refAudioBase64.length <= 1_800_000) {
        try {
          const decoded = Buffer.from(refAudioBase64, 'base64');
          if (decoded.length >= 512) refAudioBuf = decoded;
        } catch {
          refAudioBuf = null;
        }
      }

      // Thử chế độ 1: Zero-Shot Cloning từ chính giọng gốc nhân vật; nếu Fish báo 400 (âm gốc quá ồn/ngắn) -> thử chế độ 2: reference_id tiếng Việt
      const attempts: Array<{ useInlineRef: boolean; model: string }> = [];
      for (const m of fishModels) {
        if (refAudioBuf) attempts.push({ useInlineRef: true, model: m });
        attempts.push({ useInlineRef: false, model: m });
      }

      for (const att of attempts) {
        try {
          const payload: Record<string, any> = {
            text: expressiveText,
            format: 'mp3',
            mp3_bitrate: 64,
            normalize: true,
          };
          if (att.useInlineRef && refAudioBuf) {
            payload.references = [{ audio: refAudioBuf, text: originalText }];
          } else if (fallbackRefId) {
            payload.reference_id = fallbackRefId;
          }

          const resp = await fetch('https://api.fish.audio/v1/tts', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${fishApiKey}`,
              'Content-Type': 'application/msgpack',
              model: att.model,
            },
            body: new Uint8Array(this.encodeFishMsgPack(payload)),
            signal: AbortSignal.timeout(22_000),
          });

          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            if (buf.length >= 512) {
              return {
                success: true,
                data: {
                  provider: 'fish_audio',
                  model: att.model,
                  cloned: att.useInlineRef,
                  audioBase64: buf.toString('base64'),
                },
              };
            }
          } else {
            this.logger.warn(
              `Fish Audio TTS (${att.model}, clone=${att.useInlineRef}) HTTP ${resp.status}`
            );
            // Nếu 401/403 (sai key) thì dừng vòng lặp ngay
            if (resp.status === 401 || resp.status === 403) break;
          }
        } catch (err: any) {
          this.logger.warn(`Fish Audio TTS error (${att.model}): ${err?.message || err}`);
        }
      }
    }

    const apiKey = (process.env.ELEVENLABS_API_KEY || '').trim();
    if (!apiKey) {
      return {
        success: true,
        data: { provider: 'fallback', audioBase64: null, reason: 'fish_not_configured' },
      };
    }

    // Các giọng mặc định của ElevenLabs (Sarah, Adam, Matilda, Bill, Lily) là giọng NGƯỜI ANH/MỸ
    // nên khi đọc tiếng Việt sẽ nghe như giọng Tây lơ lớ + méo tiếng ở mấy giây đầu rồi mới chuyển sang giọng Việt.
    // Do đó với tiếng Việt ('vi'), CHỈ dùng ElevenLabs khi đã cấu hình Voice ID người Việt bản xứ riêng
    // (ELEVENLABS_VI_VOICE_FEMALE / ELEVENLABS_VI_VOICE_MALE); nếu chưa có -> chuyển thẳng sang fallback.
    const hasNativeViVoices = Boolean(
      (process.env.ELEVENLABS_VI_VOICE_FEMALE || '').trim() ||
        (process.env.ELEVENLABS_VI_VOICE_MALE || '').trim()
    );
    if (targetLang === 'vi' && !hasNativeViVoices) {
      return {
        success: true,
        data: { provider: 'fallback', audioBase64: null, reason: 'native_vi_preferred' },
      };
    }

    // 5 giọng ElevenLabs Multilingual v2 riêng biệt cho Nam/Nữ/Già/Trẻ/Trẻ em
    const voiceMap: Record<string, string> =
      targetLang === 'vi'
        ? {
            female_young: (process.env.ELEVENLABS_VI_VOICE_FEMALE || '').trim(),
            male_young:
              (process.env.ELEVENLABS_VI_VOICE_MALE || process.env.ELEVENLABS_VI_VOICE_FEMALE || '').trim(),
            female_elder: (process.env.ELEVENLABS_VI_VOICE_FEMALE || '').trim(),
            male_elder:
              (process.env.ELEVENLABS_VI_VOICE_MALE || process.env.ELEVENLABS_VI_VOICE_FEMALE || '').trim(),
            child: (process.env.ELEVENLABS_VI_VOICE_FEMALE || '').trim(),
          }
        : {
            female_young: process.env.ELEVENLABS_VOICE_FEMALE_YOUNG || 'EXAVITQu4vr4xnSDxMaL',
            male_young: process.env.ELEVENLABS_VOICE_MALE_YOUNG || 'pNInz6obpgDQGcFmaJgB',
            female_elder: process.env.ELEVENLABS_VOICE_FEMALE_ELDER || 'XrExE9yKIg1WjnnlVkGX',
            male_elder: process.env.ELEVENLABS_VOICE_MALE_ELDER || 'pqHfZKP75CvOlQylNhV4',
            child: process.env.ELEVENLABS_VOICE_CHILD || 'pFZP5JQG7iQjIQuC4Bku',
          };
    const voiceId = voiceMap[speaker] || voiceMap.female_young;

    // Tinh chỉnh sắc thái biểu cảm thực tế theo emotion từng câu thoại
    const emotionSettings: Record<
      string,
      { stability: number; similarity_boost: number; style: number }
    > = {
      angry: { stability: 0.32, similarity_boost: 0.82, style: 0.78 },
      sad: { stability: 0.52, similarity_boost: 0.78, style: 0.68 },
      happy: { stability: 0.4, similarity_boost: 0.8, style: 0.72 },
      urgent: { stability: 0.35, similarity_boost: 0.8, style: 0.7 },
      whisper: { stability: 0.65, similarity_boost: 0.72, style: 0.45 },
      neutral: { stability: 0.48, similarity_boost: 0.78, style: 0.52 },
    };
    const settings = emotionSettings[emotion] || emotionSettings.neutral;

    try {
      const resp = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_22050_32`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            text,
            model_id: (process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2').trim(),
            voice_settings: {
              ...settings,
              use_speaker_boost: true,
            },
          }),
        }
      );

      if (!resp.ok) {
        this.logger.warn(`ElevenLabs TTS fallback (HTTP ${resp.status})`);
        return {
          success: true,
          data: { provider: 'fallback', audioBase64: null, status: resp.status },
        };
      }

      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length < 256) {
        return { success: true, data: { provider: 'fallback', audioBase64: null } };
      }

      return {
        success: true,
        data: {
          provider: 'elevenlabs',
          audioBase64: buf.toString('base64'),
        },
      };
    } catch (err: any) {
      this.logger.warn(`ElevenLabs TTS error: ${err?.message || err}`);
      return { success: true, data: { provider: 'fallback', audioBase64: null } };
    }
  }

  @Post('desktop/jobs/commit')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async commitDesktopJob(@Body() body: any, @Req() req: any) {
    this.assertCustomerOnlyForDesktop(req);
    const userId = req.user.ma_nguoi_dung;
    const job = this.verifyJobToken(String(body?.jobToken || ''), userId);

    const minutesToDeduct = Math.max(
      1,
      Number(body?.actualMinutes || job.minutesReserved)
    );

    // Khóa nguyên tử cấp SQL Server PRIMARY KEY để chống trừ phút trùng
    // khi bấm 2 lần cách nhau 0.001 giây hoặc sau khi Backend restart/redeploy
    await this.ensureCommitLockTable();
    const lockRows = await this.spExecutor.executeSp(
      `BEGIN TRY
         INSERT INTO dbo.desktop_job_da_quyet_toan (job_id, ma_nguoi_dung, so_phut_da_tru)
         VALUES (@0, @1, @2);
         SELECT 1 AS acquired;
       END TRY
       BEGIN CATCH
         IF ERROR_NUMBER() IN (2627, 2601)
           SELECT 0 AS acquired;
         ELSE
           THROW;
       END CATCH`,
      [job.jobId, String(userId), minutesToDeduct]
    );

    if (Number(lockRows?.[0]?.acquired ?? 0) !== 1) {
      const profileRows = await this.spExecutor.executeSp(
        `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
        [userId]
      );
      return {
        success: true,
        alreadyCommitted: true,
        data: { remainingMinutes: Number(profileRows?.[0]?.so_phut_con_lai ?? 0) },
      };
    }

    await this.spExecutor.executeSp(
      `UPDATE dbo.han_muc_nguoi_dung
       SET so_phut_con_lai = CASE WHEN so_phut_con_lai >= @0 THEN so_phut_con_lai - @0 ELSE 0 END,
           so_phut_da_su_dung = so_phut_da_su_dung + @0,
           ngay_cap_nhat = GETDATE()
       WHERE ma_nguoi_dung = @1`,
      [minutesToDeduct, userId]
    );

    // Đồng bộ dự án video Desktop vào bảng dbo.du_an_video để Admin & Web Portal cùng theo dõi
    const safeTitle = String(body?.title || `Desktop Video ${job.jobId}`).slice(0, 240);
    const durationSec = Math.max(
      60,
      Number(body?.durationSec || minutesToDeduct * 60)
    );
    const srcLang = String(body?.sourceLang || 'auto').slice(0, 32);
    const tgtLang = String(body?.targetLang || 'vi').slice(0, 32);
    try {
      await this.spExecutor.executeSp(
        `INSERT INTO dbo.du_an_video (
           ma_nguoi_dung,
           tieu_de_video,
           thoi_luong_giay,
           dinh_dang_tep,
           ngon_ngu_nguon,
           ngon_ngu_dich,
           trang_thai_xu_ly,
           giai_doan_hien_tai,
           phan_tram_tien_do,
           ngay_tao,
           ngay_cap_nhat
         ) VALUES (
           @0, @1, @2, N'MP4', @3, @4, N'HOAN_TAT', N'XUAT_DESKTOP_HOAN_TAT', 100, GETUTCDATE(), GETUTCDATE()
         )`,
        [userId, safeTitle, durationSec, srcLang, tgtLang]
      );
    } catch (syncErr: any) {
      this.logger.warn(
        `Could not insert desktop video into dbo.du_an_video: ${syncErr?.message || syncErr}`
      );
    }

    await this.spExecutor.writeAuditLog({
      userId,
      action: 'XUAT_VIDEO_DESKTOP',
      target: `job:${job.jobId}`,
      ip: req.ip || '127.0.0.1',
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Trừ ${minutesToDeduct} phút cho dự án Desktop "${String(body?.title || '').slice(0, 80)}"`,
    });

    const profileRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
      [userId]
    );

    return {
      success: true,
      data: {
        minutesDeducted: minutesToDeduct,
        remainingMinutes: Number(profileRows?.[0]?.so_phut_con_lai ?? 0),
      },
    };
  }

  /**
   * Quyết toán theo tỷ lệ API đã sử dụng khi người dùng bấm "Hủy xử lý" giữa chừng:
   * - Nếu chưa gọi AI API (apiRatio = 0) -> trừ 0 phút (trả lại 100% phút tạm giữ)
   * - Nếu đã gọi AI API (0 < apiRatio < 1) -> chỉ thu đúng phần phút tương ứng lượng API đã chạy,
   *   bảo toàn/trả lại toàn bộ phần phút chưa dùng, và KHÔNG tạo bản ghi dự án (xem như chưa từng xử lý).
   */
  @Post('desktop/jobs/cancel-settle')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async cancelSettleDesktopJob(@Body() body: any, @Req() req: any) {
    this.assertCustomerOnlyForDesktop(req);
    const userId = req.user.ma_nguoi_dung;
    const job = this.verifyJobToken(String(body?.jobToken || ''), userId);

    const rawRatio = Number(body?.apiRatio ?? 0);
    const safeRatio = Number.isFinite(rawRatio) ? Math.min(0.95, Math.max(0, rawRatio)) : 0;
    const minutesToDeduct =
      safeRatio <= 0
        ? 0
        : Math.min(job.minutesReserved, Math.max(1, Math.round(job.minutesReserved * safeRatio)));
    const minutesRefunded = Math.max(0, job.minutesReserved - minutesToDeduct);

    // Khóa nguyên tử theo job_id để job đã hủy không bao giờ bị trừ đúp hoặc commit lại sau đó
    await this.ensureCommitLockTable();
    const lockRows = await this.spExecutor.executeSp(
      `BEGIN TRY
         INSERT INTO dbo.desktop_job_da_quyet_toan (job_id, ma_nguoi_dung, so_phut_da_tru)
         VALUES (@0, @1, @2);
         SELECT 1 AS acquired;
       END TRY
       BEGIN CATCH
         IF ERROR_NUMBER() IN (2627, 2601)
           SELECT 0 AS acquired;
         ELSE
           THROW;
       END CATCH`,
      [job.jobId, String(userId), minutesToDeduct]
    );

    const acquired = Number(lockRows?.[0]?.acquired ?? 0) === 1;
    if (acquired && minutesToDeduct > 0) {
      await this.spExecutor.executeSp(
        `UPDATE dbo.han_muc_nguoi_dung
         SET so_phut_con_lai = CASE WHEN so_phut_con_lai >= @0 THEN so_phut_con_lai - @0 ELSE 0 END,
             so_phut_da_su_dung = so_phut_da_su_dung + @0,
             ngay_cap_nhat = GETDATE()
         WHERE ma_nguoi_dung = @1`,
        [minutesToDeduct, userId]
      );
    }

    const profileRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
      [userId]
    );

    return {
      success: true,
      data: {
        cancelled: true,
        minutesReserved: job.minutesReserved,
        minutesDeducted: acquired ? minutesToDeduct : 0,
        minutesRefunded: acquired ? minutesRefunded : job.minutesReserved,
        remainingMinutes: Number(profileRows?.[0]?.so_phut_con_lai ?? 0),
      },
    };
  }

  // ============================================================================
  // HELPER: GROQ WHISPER ASR + ROTATING FREE LLM TRANSLATION
  // ============================================================================

  private async transcribeWithGroq(
    audioBuffer: Buffer,
    sourceLang: string
  ): Promise<{
    detectedLang: string;
    duration: number;
    segments: Array<{ id: number; start: number; end: number; text: string }>;
  }> {
    const apiKey = (process.env.GROQ_API_KEY || '').trim();
    if (!apiKey) {
      throw new BadRequestException({
        message: 'Máy chủ chưa cấu hình GROQ_API_KEY cho bộ nhận diện giọng nói.',
      });
    }

    const model = (process.env.GROQ_ASR_MODEL || 'whisper-large-v3-turbo').trim();
    const form = new FormData();
    const blob = new Blob([new Uint8Array(audioBuffer)], { type: 'audio/mpeg' });
    form.append('file', blob, 'audio.mp3');
    form.append('model', model);
    form.append('response_format', 'verbose_json');
    form.append('temperature', '0');
    if (['vi', 'en', 'ja', 'ko', 'zh'].includes(sourceLang)) {
      form.append('language', sourceLang);
    }

    const resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });

    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new BadRequestException({
        message: data?.error?.message || 'Không thể nhận diện giọng nói từ âm thanh.',
      });
    }

    const rawSegments = Array.isArray(data.segments) ? data.segments : [];
    const segments = rawSegments
      .map((s: any, idx: number) => ({
        id: idx + 1,
        start: Number(s.start || 0),
        end: Number(s.end || Number(s.start || 0) + 2),
        text: String(s.text || '').trim(),
      }))
      .filter((s: any) => s.text.length > 0);

    return {
      detectedLang: String(data.language || sourceLang || 'auto'),
      duration: Number(data.duration || 0),
      segments,
    };
  }

  private polishTranslatedLine(text: string, targetLang: string): string {
    let out = String(text || '').trim();
    if (!out) return out;
    // Chuẩn hóa dấu câu toàn chiều rộng (tiếng Trung/Nhật) sang dấu câu chuẩn
    out = out
      .replace(/，/g, ', ')
      .replace(/。/g, '. ')
      .replace(/！/g, '! ')
      .replace(/？/g, '? ')
      .replace(/：/g, ': ')
      .replace(/；/g, '; ')
      .replace(/[（【]/g, '(')
      .replace(/[）】]/g, ')')
      .replace(/[「」『』《》“”]/g, '"')
      .replace(/、/g, ', ')
      .replace(/\s+([,.\?!;:])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (targetLang === 'vi') {
      // Loại bỏ một số cụm dịch máy sát chữ phổ biến để giọng đọc tự nhiên hơn
      out = out
        .replace(/\bCái này là\b/g, 'Đây là')
        .replace(/\bcái này là\b/g, 'đây là')
        .replace(/\bkhông có vấn đề gì cả\b/gi, 'không sao đâu')
        .replace(/\btiến hành kiểm tra\b/gi, 'kiểm tra')
        .replace(/\btiến hành xử lý\b/gi, 'xử lý')
        .replace(/\brất là\b/gi, 'rất')
        .replace(/\bở trong\b/gi, 'trong');
    }
    return out;
  }

  private async translateSegmentsRotating(
    segments: Array<{ id: number; start: number; end: number; text: string }>,
    sourceLang: string,
    targetLang: string
  ): Promise<{ segments: TranslatedSegment[]; providerUsed: string }> {
    if (segments.length === 0) {
      return { segments: [], providerUsed: 'none' };
    }

    const targetName = LANG_NAMES[targetLang] || targetLang;
    const groqKey = process.env.GROQ_API_KEY?.trim();
    const configuredGroqModel = process.env.GROQ_CHAT_MODEL?.trim();
    const groqModels = Array.from(
      new Set(
        [
          // Ưu tiên các model đa ngôn ngữ chuẩn đang hoạt động trên Groq (Qwen3-32B cực giỏi Trung->Việt, GPT-OSS-120B, Llama 3.3 70B)
          configuredGroqModel &&
          configuredGroqModel !== 'qwen/qwen3.8-27b'
            ? configuredGroqModel
            : 'qwen/qwen3-32b',
          'qwen/qwen3-32b',
          'openai/gpt-oss-120b',
          'llama-3.3-70b-versatile',
          'openai/gpt-oss-20b',
        ].filter(Boolean)
      )
    );

    const providers = [
      ...(groqKey
        ? groqModels.map((model) => ({
            name: `Groq(${model})`,
            url: 'https://api.groq.com/openai/v1/chat/completions',
            key: groqKey,
            model,
          }))
        : []),
      process.env.OPENROUTER_API_KEY?.trim()
        ? {
            name: 'OpenRouter',
            url: 'https://openrouter.ai/api/v1/chat/completions',
            key: process.env.OPENROUTER_API_KEY.trim(),
            model: (process.env.OPENROUTER_MODEL || 'openrouter/free').trim(),
          }
        : null,
      process.env.SAMBANOVA_API_KEY?.trim()
        ? {
            name: 'SambaNova',
            url: 'https://api.sambanova.ai/v1/chat/completions',
            key: process.env.SAMBANOVA_API_KEY.trim(),
            model: (process.env.SAMBANOVA_MODEL || 'gemma-4-31B-it').trim(),
          }
        : null,
    ].filter(Boolean) as Array<{ name: string; url: string; key: string; model: string }>;

    const vietnameseStyleRules =
      targetLang === 'vi'
        ? `\nQUY TẮC BẮT BUỘC KHI DỊCH SANG TIẾNG VIỆT (LỒNG TIẾNG THUẦN VIỆT 100%):\n` +
          `1. Dịch THOÁT Ý theo đúng văn nói đời thường của người Việt Nam, ngắn gọn, tự nhiên như diễn viên lồng tiếng thật. TUYỆT ĐỐI KHÔNG dịch sát chữ (word-by-word) và KHÔNG dịch kiểu convert Hán-Việt cứng nhắc.\n` +
          `2. Xưng hô linh hoạt và NHẤT QUÁN theo đúng quan hệ nhân vật trong mạch thoại (anh/em, cậu/tớ, tao/mày, con/bố mẹ, chú/cháu, cô/chú, sếp/em, tôi/anh, tôi/cô...). KHÔNG dùng máy móc "tôi - bạn" cho mọi tình huống; KHÔNG dùng "ngươi/ta/hắn ta" trừ khi bối cảnh chắc chắn là phim cổ trang/kiếm hiệp.\n` +
          `3. Bỏ cấu trúc câu dịch máy rườm rà (ví dụ: không viết "Bạn có biết hay không?" -> viết "Cậu có biết không?"; không viết "Ở trong phòng có một người" -> viết "Trong phòng có người"; không viết "Cái này là..." -> viết "Đây là...").\n` +
          `4. Chuyển hoàn toàn thành ngữ, khẩu ngữ, tiếng lóng nước ngoài sang cách nói tự nhiên của người Việt (ví dụ: "没事" -> "Không sao đâu", "算了" -> "Thôi bỏ đi", "天啊/卧槽" -> "Trời đất ơi!", "厉害/666" -> "Đỉnh thật!").\n` +
          `5. Tuyệt đối KHÔNG để sót bất kỳ ký tự tiếng Trung/Nhật/Hàn, Pinyin hay dấu câu tiếng Trung (，。！？「」《》).\n` +
          `6. NHẤN NHÁ ÂM TIẾT & CẢM XÚC CHO GIỌNG ĐỌC NEURAL TIẾNG VIỆT (RẤT QUAN TRỌNG):\n` +
          `   - Sử dụng tinh tế các tiểu từ tình thái tự nhiên của người Việt (à, ư, nhỉ, nhé, cơ, đấy, chứ, thôi mà, hả, ơ, trời ơi...) đúng ngữ cảnh để giọng AI tự lên xuống tự nhiên thay vì đọc đều đều.\n` +
          `   - Dùng dấu phẩy (,) để ngắt hơi đúng cụm từ; dùng dấu ba chấm (...) khi nhân vật ngập ngừng, buồn bã hoặc thì thầm (ví dụ: "Anh... sao anh nỡ làm vậy với em chứ?"); dùng dấu chấm than (!) hoặc (?!) khi tức giận, bất ngờ, hào hứng (ví dụ: "Hả?! Cậu mua xe thật rồi á?!", "Đứng lại! Không được đi!").\n` +
          `   - KHÔNG viết câu quá dài không có dấu ngắt; mỗi câu phải có nhịp thở như diễn viên lồng tiếng thật đang nói chuyện.\n`
        : '';

    const systemPrompt =
      `You are a senior Vietnamese & multilingual film dubbing translator and voice director. ` +
      `Translate ALL subtitle lines from ${sourceLang} to natural, idiomatic, spoken ${targetName} with natural rhythm and punctuation so voice actors sound completely human and emotional.` +
      vietnameseStyleRules +
      `\nFor EACH line, carefully track WHO is speaking across the dialogue (male vs female) using pronouns, titles, and conversation turns:\n` +
      `- "speaker": one of "female_young", "male_young", "female_elder", "male_elder", "child".\n` +
      `  * IMPORTANT GENDER RULE: Keep the SAME gender for consecutive lines spoken by the same person (e.g. a narrator or one character speaking multiple sentences in a row). Only switch between male and female when the dialogue actually changes speaker (e.g. "Anh ơi..." -> female_young, reply "Em đừng lo..." -> male_young).\n` +
      `- "emotion": one of "neutral", "sad", "angry", "happy", "urgent", "whisper"\n` +
      `Keep exact "id" for every input line. Return ONLY a valid JSON array: [{"id": number, "translated": string, "speaker": string, "emotion": string}]. No markdown, no <think> block, no extra explanation.`;

    // Chia nhỏ từng lô 25 câu + xoay vòng tự động qua các pool model miễn phí (Groq Qwen -> GPT-OSS-120B -> GPT-OSS-20B -> OpenRouter)
    const BATCH_SIZE = 25;
    const translatedMap = new Map<
      number,
      { text: string; speaker?: SpeakerArchetype; emotion?: EmotionTone }
    >();
    const validSpeakers = new Set<SpeakerArchetype>([
      'female_young',
      'male_young',
      'female_elder',
      'male_elder',
      'child',
    ]);
    const validEmotions = new Set<EmotionTone>([
      'neutral',
      'sad',
      'angry',
      'happy',
      'urgent',
      'whisper',
    ]);
    const providersUsed = new Set<string>();

    const batches: Array<{ offset: number; items: typeof segments }> = [];
    for (let offset = 0; offset < segments.length; offset += BATCH_SIZE) {
      batches.push({ offset, items: segments.slice(offset, offset + BATCH_SIZE) });
    }

    const translateOneBatch = async (batchObj: { offset: number; items: typeof segments }) => {
      const { offset, items: batch } = batchObj;
      const compactInput = batch.map((s) => ({ id: s.id, text: s.text }));
      let batchTranslated = false;

      for (const provider of providers) {
        try {
          const resp = await fetch(provider.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${provider.key}`,
            },
            body: JSON.stringify({
              model: provider.model,
              temperature: targetLang === 'vi' ? 0.35 : 0.25,
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: JSON.stringify(compactInput) },
              ],
            }),
            // Cắt kết nối cứng sau 22 giây nếu nhà cung cấp AI bị treo mạng -> lập tức chuyển model khác, không bao giờ gây timeout 120s
            signal: AbortSignal.timeout(22_000),
          });

          if (!resp.ok) {
            this.logger.warn(
              `Batch ${offset}-${offset + batch.length} HTTP ${resp.status} from ${provider.name}`
            );
            continue;
          }
          const json: any = await resp.json();
          const rawContent = String(json?.choices?.[0]?.message?.content || '').trim();
          // Loại bỏ khối suy luận <think>...</think> (nếu Qwen3/GPT-OSS trả ra) trước khi trích JSON
          const content = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
          const match = content.match(/\[[\s\S]*\]/);
          if (!match) continue;

          const parsed = JSON.parse(match[0]) as Array<{
            id: number;
            translated: string;
            speaker?: string;
            emotion?: string;
          }>;
          let countInBatch = 0;
          for (const item of parsed) {
            if (
              item &&
              typeof item.id === 'number' &&
              typeof item.translated === 'string' &&
              item.translated.trim().length > 0
            ) {
              const spk = validSpeakers.has(item.speaker as SpeakerArchetype)
                ? (item.speaker as SpeakerArchetype)
                : undefined;
              const emo = validEmotions.has(item.emotion as EmotionTone)
                ? (item.emotion as EmotionTone)
                : 'neutral';
              translatedMap.set(item.id, {
                text: this.polishTranslatedLine(item.translated, targetLang),
                speaker: spk,
                emotion: emo,
              });
              countInBatch++;
            }
          }

          if (countInBatch > 0) {
            providersUsed.add(`${provider.name}:${provider.model}`);
            batchTranslated = true;
            break;
          }
        } catch (err: any) {
          this.logger.warn(
            `Translate batch fallback from ${provider.name}: ${err?.message || err}`
          );
        }
      }

      // Dự phòng siêu tốc (Google Translate) nếu tất cả model LLM cùng quá tải/treo
      if (!batchTranslated) {
        try {
          const joined = batch.map((s) => s.text.replace(/\r?\n/g, ' ')).join('\n');
          const gUrl =
            `https://translate.googleapis.com/translate_a/single?client=gtx` +
            `&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(joined)}`;
          const gResp = await fetch(gUrl, { signal: AbortSignal.timeout(10_000) });
          if (gResp.ok) {
            const gJson: any = await gResp.json();
            const fullText = Array.isArray(gJson?.[0])
              ? gJson[0].map((part: any) => String(part?.[0] || '')).join('')
              : '';
            const lines = fullText.split(/\r?\n/);
            if (lines.length === batch.length) {
              batch.forEach((s, idx) => {
                const tr = String(lines[idx] || '').trim();
                if (tr) translatedMap.set(s.id, { text: tr, emotion: 'neutral' });
              });
              providersUsed.add('GoogleTranslate(fallback)');
              batchTranslated = true;
            }
          }
        } catch (gErr: any) {
          this.logger.warn(`GoogleTranslate fallback error: ${gErr?.message || gErr}`);
        }
      }

      if (!batchTranslated) {
        this.logger.warn(
          `All providers failed for subtitle batch ${offset}-${offset + batch.length}; keeping original text for this batch.`
        );
      }
    };

    // Chạy song song các lô 25 câu trong cùng 1 request cụm -> giảm 50% thời gian phản hồi
    await Promise.all(batches.map((b) => translateOneBatch(b)));

    // Kiểm tra hậu kỳ: Bắt buộc dịch nốt mọi câu bị sót hoặc vẫn còn ký tự Trung/Nhật/Hàn khi đích là tiếng Việt
    const cjkRegex = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
    const findLeftovers = () =>
      segments.filter((s) => {
        const entry = translatedMap.get(s.id);
        if (!entry || !entry.text.trim()) return true;
        if (targetLang === 'vi' && cjkRegex.test(entry.text)) return true;
        return false;
      });

    let leftoverSegments = findLeftovers();

    // Tầng cứu hậu kỳ 1: Gọi lại nhanh 1 lượt LLM dự phòng cho các câu sót/còn chữ Trung (giữ văn nói tự nhiên!)
    if (leftoverSegments.length > 0 && providers.length > 0) {
      this.logger.warn(
        `Retrying ${leftoverSegments.length} untranslated/CJK lines via LLM rescue`
      );
      const rescueProvider = providers[Math.min(1, providers.length - 1)] || providers[0];
      try {
        const rescueInput = leftoverSegments.map((s) => ({ id: s.id, text: s.text }));
        const resp = await fetch(rescueProvider.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${rescueProvider.key}`,
          },
          body: JSON.stringify({
            model: rescueProvider.model,
            temperature: 0.3,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: JSON.stringify(rescueInput) },
            ],
          }),
          signal: AbortSignal.timeout(18_000),
        });
        if (resp.ok) {
          const json: any = await resp.json();
          const rawContent = String(json?.choices?.[0]?.message?.content || '')
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .trim();
          const match = rawContent.match(/\[[\s\S]*\]/);
          if (match) {
            const parsed = JSON.parse(match[0]) as Array<{
              id: number;
              translated: string;
              speaker?: string;
              emotion?: string;
            }>;
            for (const item of parsed) {
              if (
                item &&
                typeof item.id === 'number' &&
                typeof item.translated === 'string' &&
                item.translated.trim() &&
                !(targetLang === 'vi' && cjkRegex.test(item.translated))
              ) {
                const prev = translatedMap.get(item.id);
                translatedMap.set(item.id, {
                  text: this.polishTranslatedLine(item.translated, targetLang),
                  speaker: validSpeakers.has(item.speaker as SpeakerArchetype)
                    ? (item.speaker as SpeakerArchetype)
                    : prev?.speaker,
                  emotion: validEmotions.has(item.emotion as EmotionTone)
                    ? (item.emotion as EmotionTone)
                    : prev?.emotion || 'neutral',
                });
              }
            }
          }
        }
      } catch {
        // tiếp tục sang tầng 2
      }
      leftoverSegments = findLeftovers();
    }

    // Tầng cứu hậu kỳ 2: Dịch từng câu còn sót qua 2 endpoint Google Translate có retry -> Đảm bảo 0% chữ Trung!
    if (leftoverSegments.length > 0) {
      this.logger.warn(
        `Cleaning up ${leftoverSegments.length} remaining CJK lines via dual GoogleTranslate fallback`
      );
      const CLEANUP_CONCURRENCY = 5;
      let cleanIdx = 0;
      const cleanupWorkers = Array.from(
        { length: Math.min(CLEANUP_CONCURRENCY, leftoverSegments.length) },
        async () => {
          while (cleanIdx < leftoverSegments.length) {
            const seg = leftoverSegments[cleanIdx++];
            let tr = '';
            for (let attempt = 0; attempt < 2 && !tr; attempt++) {
              try {
                const gUrl =
                  attempt === 0
                    ? `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(seg.text)}`
                    : `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(targetLang)}&q=${encodeURIComponent(seg.text)}`;
                const gResp = await fetch(gUrl, { signal: AbortSignal.timeout(8_000) });
                if (gResp.ok) {
                  const gJson: any = await gResp.json();
                  const cand =
                    attempt === 0
                      ? Array.isArray(gJson?.[0])
                        ? gJson[0].map((part: any) => String(part?.[0] || '')).join('').trim()
                        : ''
                      : Array.isArray(gJson)
                        ? String(Array.isArray(gJson[0]) ? gJson[0][0] : gJson[0] || '').trim()
                        : '';
                  if (cand && !(targetLang === 'vi' && cjkRegex.test(cand))) {
                    tr = cand;
                  }
                }
              } catch {
                // thử endpoint dự phòng
              }
            }
            if (tr) {
              const prev = translatedMap.get(seg.id);
              translatedMap.set(seg.id, {
                text: this.polishTranslatedLine(tr, targetLang),
                speaker: prev?.speaker,
                emotion: prev?.emotion || 'neutral',
              });
              providersUsed.add('GoogleTranslate(cleanup)');
            }
          }
        }
      );
      await Promise.all(cleanupWorkers);
    }

    let lastKnownSpeaker: SpeakerArchetype = 'female_young';
    const merged: TranslatedSegment[] = segments.map((s) => {
      const entry = translatedMap.get(s.id);
      const spk = entry?.speaker || lastKnownSpeaker;
      lastKnownSpeaker = spk;
      return {
        id: s.id,
        start: s.start,
        end: s.end,
        originalText: s.text,
        translatedText: entry?.text || s.text,
        speaker: spk,
        emotion: entry?.emotion || 'neutral',
      };
    });

    return {
      segments: merged,
      providerUsed:
        providersUsed.size > 0
          ? Array.from(providersUsed).join(', ')
          : 'fallback-original',
    };
  }
}
