import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { Response } from 'express';
import { SpExecutorService } from '../../infrastructure/database/sp-executor.service';
import {
  SecurityResiliencyService,
  SingleSessionGuard,
} from '../../infrastructure/security/security.guard';

interface TiktokStatePayload {
  userId: string;
  nonce: string;
  exp: number;
}

@Controller()
export class TiktokController {
  private readonly logger = new Logger(TiktokController.name);
  private readonly ephemeralSecret = crypto.randomBytes(32).toString('hex');
  private tableEnsured = false;

  constructor(
    private readonly spExecutor: SpExecutorService,
    private readonly securityService: SecurityResiliencyService
  ) {}

  private deriveAesKey(): Buffer {
    return crypto.createHash('sha256').update(this.getSigningSecret()).digest();
  }

  private encryptSecretToken(plain: string): string {
    if (!plain) return '';
    if (plain.startsWith('enc:v1:')) return plain;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.deriveAesKey(), iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `enc:v1:${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
  }

  private decryptSecretToken(stored: string): string {
    if (!stored) return '';
    if (!stored.startsWith('enc:v1:')) return stored; // Tương thích ngược với token cũ chưa mã hóa
    try {
      const parts = stored.slice('enc:v1:'.length).split('.');
      if (parts.length !== 3) return '';
      const iv = Buffer.from(parts[0], 'base64url');
      const tag = Buffer.from(parts[1], 'base64url');
      const data = Buffer.from(parts[2], 'base64url');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.deriveAesKey(), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  }

  private getClientKey(): string {
    return (process.env.TIKTOK_CLIENT_KEY || '').trim();
  }

  private getClientSecret(): string {
    return (process.env.TIKTOK_CLIENT_SECRET || '').trim();
  }

  private getRedirectUri(): string {
    return (
      (process.env.TIKTOK_REDIRECT_URI || '').trim() ||
      'https://zoren.lhutech.click/api/tiktok/callback'
    );
  }

  private getSigningSecret(): string {
    return (
      (process.env.SESSION_SECRET || '').trim() ||
      this.getClientSecret() ||
      this.ephemeralSecret
    );
  }

  private signState(payload: TiktokStatePayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifyState(state: string): TiktokStatePayload | null {
    if (!state || !state.includes('.')) return null;
    const [encoded, sig] = state.split('.');
    const expected = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    try {
      const payload = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8')
      ) as TiktokStatePayload;
      if (!payload.userId || !payload.exp || Date.now() > payload.exp) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  private async ensureTable(): Promise<void> {
    if (this.tableEnsured) return;
    await this.spExecutor.executeSp(`
      IF OBJECT_ID(N'dbo.lien_ket_tiktok', N'U') IS NULL
      BEGIN
        CREATE TABLE dbo.lien_ket_tiktok (
          ma_nguoi_dung UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
          tiktok_open_id NVARCHAR(128) NOT NULL,
          display_name NVARCHAR(200) NULL,
          avatar_url NVARCHAR(600) NULL,
          access_token NVARCHAR(MAX) NOT NULL,
          refresh_token NVARCHAR(MAX) NULL,
          scope NVARCHAR(500) NULL,
          expires_at DATETIME2 NOT NULL,
          ngay_cap_nhat DATETIME2 NOT NULL DEFAULT GETDATE()
        );
      END
    `);
    this.tableEnsured = true;
  }

  private async getValidAccessToken(userId: string): Promise<{
    accessToken: string;
    openId: string;
    displayName: string;
    scope: string;
  }> {
    await this.ensureTable();
    const rows = await this.spExecutor.executeSp(
      `SELECT TOP 1 tiktok_open_id, display_name, access_token, refresh_token, scope, expires_at
       FROM dbo.lien_ket_tiktok
       WHERE ma_nguoi_dung = @0`,
      [userId]
    );
    const row = rows?.[0];
    if (!row || !row.access_token) {
      throw new BadRequestException({
        errorCode: 'TIKTOK_NOT_CONNECTED',
        message: 'Bạn chưa kết nối kênh TikTok. Vui lòng kết nối kênh trước khi đăng video.',
      });
    }

    const decryptedAccess = this.decryptSecretToken(String(row.access_token || ''));
    const decryptedRefresh = this.decryptSecretToken(String(row.refresh_token || ''));
    if (!decryptedAccess) {
      throw new BadRequestException({
        errorCode: 'TIKTOK_TOKEN_INVALID',
        message: 'Phiên kết nối TikTok đã hết hạn. Vui lòng kết nối lại kênh TikTok.',
      });
    }

    const expiresAt = row.expires_at ? new Date(row.expires_at).getTime() : 0;
    const needsRefresh = Date.now() > expiresAt - 5 * 60 * 1000;

    if (needsRefresh && decryptedRefresh && this.getClientKey() && this.getClientSecret()) {
      try {
        const body = new URLSearchParams({
          client_key: this.getClientKey(),
          client_secret: this.getClientSecret(),
          grant_type: 'refresh_token',
          refresh_token: decryptedRefresh,
        });
        const resp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
        const data: any = await resp.json().catch(() => ({}));
        if (resp.ok && data?.access_token) {
          const nextExpires = new Date(
            Date.now() + Number(data.expires_in || 86400) * 1000
          );
          const freshAccess = String(data.access_token);
          const freshRefresh = String(data.refresh_token || decryptedRefresh);
          await this.spExecutor.executeSp(
            `UPDATE dbo.lien_ket_tiktok
             SET access_token = @0,
                 refresh_token = @1,
                 scope = @2,
                 expires_at = @3,
                 ngay_cap_nhat = GETDATE()
             WHERE ma_nguoi_dung = @4`,
            [
              this.encryptSecretToken(freshAccess),
              this.encryptSecretToken(freshRefresh),
              String(data.scope || row.scope || ''),
              nextExpires,
              userId,
            ]
          );
          return {
            accessToken: freshAccess,
            openId: String(row.tiktok_open_id),
            displayName: String(row.display_name || 'Kênh TikTok'),
            scope: String(data.scope || row.scope || ''),
          };
        }
      } catch (err: any) {
        this.logger.warn(`TikTok token refresh failed: ${err?.message || err}`);
      }
    }

    return {
      accessToken: decryptedAccess,
      openId: String(row.tiktok_open_id),
      displayName: String(row.display_name || 'Kênh TikTok'),
      scope: String(row.scope || ''),
    };
  }

  // ============================================================================
  // 1. OAUTH CONNECT & CALLBACK (zoren://tiktok-callback)
  // ============================================================================

  @Post('tiktok/connect-url')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async createConnectUrl(@Req() req: any) {
    const clientKey = this.getClientKey();
    if (!clientKey || !this.getClientSecret()) {
      throw new BadRequestException({
        message:
          'Máy chủ chưa cấu hình TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET.',
      });
    }

    const state = this.signState({
      userId: req.user.ma_nguoi_dung,
      nonce: crypto.randomBytes(8).toString('hex'),
      exp: Date.now() + 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_key: clientKey,
      scope: 'user.info.basic,video.upload,video.publish',
      response_type: 'code',
      redirect_uri: this.getRedirectUri(),
      state,
    });

    return {
      success: true,
      data: {
        authUrl: `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`,
      },
    };
  }

  @Get('auth/tiktok/callback')
  async handleTiktokCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') oauthError: string,
    @Query('error_description') oauthErrorDesc: string,
    @Req() req: any,
    @Res() res: Response
  ) {
    if (oauthError) {
      return this.sendDeepLinkHtml(
        res,
        `zoren://tiktok-callback?status=error&message=${encodeURIComponent(oauthErrorDesc || oauthError)}`,
        'Kết nối TikTok chưa hoàn tất',
        oauthErrorDesc || oauthError
      );
    }

    const verified = this.verifyState(state);
    if (!code || !verified) {
      return this.sendDeepLinkHtml(
        res,
        `zoren://tiktok-callback?status=error&message=${encodeURIComponent('Phiên xác thực TikTok không hợp lệ hoặc đã hết hạn.')}`,
        'Phiên xác thực không hợp lệ',
        'Vui lòng quay lại ZOREN Studio và bấm Kết nối TikTok lại.'
      );
    }

    try {
      await this.ensureTable();
      const tokenBody = new URLSearchParams({
        client_key: this.getClientKey(),
        client_secret: this.getClientSecret(),
        code,
        grant_type: 'authorization_code',
        redirect_uri: this.getRedirectUri(),
      });

      const tokenResp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
      });
      const tokenData: any = await tokenResp.json().catch(() => ({}));

      if (!tokenResp.ok || !tokenData?.access_token) {
        const errMsg =
          tokenData?.error_description ||
          tokenData?.error ||
          'Không thể đổi mã xác thực TikTok.';
        throw new Error(errMsg);
      }

      const accessToken = String(tokenData.access_token);
      const refreshToken = String(tokenData.refresh_token || '');
      const openId = String(tokenData.open_id || '');
      const scope = String(tokenData.scope || '');
      const expiresAt = new Date(
        Date.now() + Number(tokenData.expires_in || 86400) * 1000
      );

      // Lấy tên hiển thị & ảnh đại diện kênh TikTok
      let displayName = 'Kênh TikTok';
      let avatarUrl = '';
      try {
        const userResp = await fetch(
          'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url',
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        );
        const userJson: any = await userResp.json().catch(() => ({}));
        const u = userJson?.data?.user;
        if (u?.display_name) displayName = String(u.display_name);
        if (u?.avatar_url) avatarUrl = String(u.avatar_url);
      } catch {
        // Fallback giữ tên mặc định nếu user.info.basic chưa trả về
      }

      await this.spExecutor.executeSp(
        `MERGE dbo.lien_ket_tiktok AS target
         USING (SELECT @0 AS ma_nguoi_dung) AS src
         ON target.ma_nguoi_dung = src.ma_nguoi_dung
         WHEN MATCHED THEN
           UPDATE SET
             tiktok_open_id = @1,
             display_name = @2,
             avatar_url = @3,
             access_token = @4,
             refresh_token = @5,
             scope = @6,
             expires_at = @7,
             ngay_cap_nhat = GETDATE()
         WHEN NOT MATCHED THEN
           INSERT (ma_nguoi_dung, tiktok_open_id, display_name, avatar_url, access_token, refresh_token, scope, expires_at, ngay_cap_nhat)
           VALUES (@0, @1, @2, @3, @4, @5, @6, @7, GETDATE());`,
        [
          verified.userId,
          openId,
          displayName,
          avatarUrl,
          this.encryptSecretToken(accessToken),
          this.encryptSecretToken(refreshToken),
          scope,
          expiresAt,
        ]
      );

      await this.spExecutor.writeAuditLog({
        userId: verified.userId,
        action: 'LIEN_KET_KENH_TIKTOK',
        target: `tiktok:${openId}`,
        ip: req.ip || '127.0.0.1',
        userAgent: req.headers['user-agent'],
        result: 'THANH_CONG',
        detail: `Kết nối kênh TikTok "${displayName}"`,
      });

      const deepLinkUrl = `zoren://tiktok-callback?status=ok&name=${encodeURIComponent(displayName)}`;
      return this.sendDeepLinkHtml(
        res,
        deepLinkUrl,
        `Đã kết nối kênh TikTok "${displayName}"!`,
        'Trình duyệt đang tự động mở lại ZOREN Studio. Bạn có thể đóng tab này.'
      );
    } catch (err: any) {
      this.logger.error(`TikTok OAuth callback failed: ${err?.message || err}`);
      return this.sendDeepLinkHtml(
        res,
        `zoren://tiktok-callback?status=error&message=${encodeURIComponent(err?.message || 'Lỗi kết nối TikTok')}`,
        'Không thể kết nối TikTok',
        err?.message || 'Vui lòng thử lại từ ZOREN Studio.'
      );
    }
  }

  private sendDeepLinkHtml(
    res: Response,
    deepLinkUrl: string,
    title: string,
    subtitle: string
  ) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'"
    );
    const esc = (s: string) =>
      String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    return res.send(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <meta http-equiv="refresh" content="0;url=${esc(deepLinkUrl)}" />
  <style>
    body { font-family: system-ui, sans-serif; background: #0b0f19; color: #f1f5f9; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { background: #121827; border: 1px solid #23304a; border-radius: 16px; padding: 32px; max-width: 460px; text-align: center; }
    a.btn { display: inline-block; margin-top: 18px; padding: 12px 24px; border-radius: 999px; background: #22d3ee; color: #06101c; font-weight: 700; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <h2>${esc(title)}</h2>
    <p>${esc(subtitle)}</p>
    <a class="btn" href="${esc(deepLinkUrl)}">Mở lại ZOREN Studio</a>
  </div>
</body>
</html>`);
  }

  // ============================================================================
  // 2. STATUS, DISCONNECT & CREATOR INFO
  // ============================================================================

  @Get('tiktok/status')
  @UseGuards(SingleSessionGuard)
  async getStatus(@Req() req: any) {
    const configured = Boolean(this.getClientKey() && this.getClientSecret());
    await this.ensureTable();
    const rows = await this.spExecutor.executeSp(
      `SELECT TOP 1 tiktok_open_id, display_name, avatar_url, scope, ngay_cap_nhat
       FROM dbo.lien_ket_tiktok
       WHERE ma_nguoi_dung = @0`,
      [req.user.ma_nguoi_dung]
    );
    const row = rows?.[0];
    return {
      success: true,
      data: {
        configured,
        connected: Boolean(row),
        profile: row
          ? {
              openId: row.tiktok_open_id,
              displayName: row.display_name || 'Kênh TikTok',
              avatarUrl: row.avatar_url || '',
              scope: row.scope || '',
              updatedAt: row.ngay_cap_nhat,
            }
          : null,
      },
    };
  }

  @Delete('tiktok/disconnect')
  @UseGuards(SingleSessionGuard)
  async disconnect(@Req() req: any) {
    await this.ensureTable();
    await this.spExecutor.executeSp(
      `DELETE FROM dbo.lien_ket_tiktok WHERE ma_nguoi_dung = @0`,
      [req.user.ma_nguoi_dung]
    );
    return {
      success: true,
      message: 'Đã ngắt kết nối kênh TikTok.',
    };
  }

  @Get('tiktok/creator-info')
  @UseGuards(SingleSessionGuard)
  async getCreatorInfo(@Req() req: any) {
    const { accessToken, displayName } = await this.getValidAccessToken(
      req.user.ma_nguoi_dung
    );

    const resp = await fetch(
      'https://open.tiktokapis.com/v2/post/publish/creator_info/query/',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({}),
      }
    );
    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok || (json?.error?.code && json.error.code !== 'ok')) {
      return {
        success: true,
        data: {
          creatorNickname: displayName,
          privacyLevelOptions: ['SELF_ONLY'],
          commentDisabled: false,
          duetDisabled: false,
          stitchDisabled: false,
          maxVideoPostDurationSec: 600,
          warning: json?.error?.message || undefined,
        },
      };
    }

    const d = json?.data || {};
    return {
      success: true,
      data: {
        creatorNickname: d.creator_nickname || displayName,
        creatorAvatarUrl: d.creator_avatar_url || '',
        privacyLevelOptions:
          Array.isArray(d.privacy_level_options) && d.privacy_level_options.length > 0
            ? d.privacy_level_options
            : ['SELF_ONLY'],
        commentDisabled: Boolean(d.comment_disabled),
        duetDisabled: Boolean(d.duet_disabled),
        stitchDisabled: Boolean(d.stitch_disabled),
        maxVideoPostDurationSec: Number(d.max_video_post_duration_sec || 600),
      },
    };
  }

  // ============================================================================
  // 3. CONTENT POSTING API: INIT UPLOAD (DIRECT POST / DRAFT INBOX) & STATUS
  // ============================================================================

  @Post('tiktok/publish/init')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async initPublish(@Body() body: any, @Req() req: any) {
    const { accessToken } = await this.getValidAccessToken(req.user.ma_nguoi_dung);

    const mode: 'direct' | 'draft' =
      body?.mode === 'draft' ? 'draft' : 'direct';
    const videoSize = Number(body?.fileSizeBytes || 0);
    if (!Number.isFinite(videoSize) || videoSize <= 0) {
      throw new BadRequestException({
        message: 'Dung lượng tệp video không hợp lệ.',
      });
    }

    // Quy tắc chunk TikTok FILE_UPLOAD:
    // - Video <= 64MB: 1 chunk duy nhất bằng đúng videoSize
    // - Video > 64MB: mỗi chunk 10MB (nằm trong khoảng 5MB..64MB), total_chunk_count = floor(videoSize / chunkSize)
    const MAX_SINGLE_CHUNK = 64 * 1024 * 1024;
    const MULTI_CHUNK_SIZE = 10 * 1024 * 1024;
    const chunkSize =
      videoSize <= MAX_SINGLE_CHUNK ? videoSize : MULTI_CHUNK_SIZE;
    const totalChunkCount =
      videoSize <= MAX_SINGLE_CHUNK
        ? 1
        : Math.max(1, Math.floor(videoSize / chunkSize));

    const endpoint =
      mode === 'draft'
        ? 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/'
        : 'https://open.tiktokapis.com/v2/post/publish/video/init/';

    const payload: Record<string, any> =
      mode === 'draft'
        ? {
            source_info: {
              source: 'FILE_UPLOAD',
              video_size: videoSize,
              chunk_size: chunkSize,
              total_chunk_count: totalChunkCount,
            },
          }
        : {
            post_info: {
              title: String(body?.title || '').slice(0, 2200),
              privacy_level: String(body?.privacyLevel || 'SELF_ONLY'),
              disable_comment: Boolean(body?.disableComment),
              disable_duet: Boolean(body?.disableDuet),
              disable_stitch: Boolean(body?.disableStitch),
              brand_content_toggle: Boolean(body?.brandContentToggle),
              brand_organic_toggle: Boolean(body?.brandOrganicToggle),
            },
            source_info: {
              source: 'FILE_UPLOAD',
              video_size: videoSize,
              chunk_size: chunkSize,
              total_chunk_count: totalChunkCount,
            },
          };

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify(payload),
    });

    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok || (json?.error?.code && json.error.code !== 'ok')) {
      throw new BadRequestException({
        errorCode: json?.error?.code || 'TIKTOK_INIT_FAILED',
        message:
          json?.error?.message ||
          'TikTok từ chối khởi tạo phiên tải video. Vui lòng kiểm tra quyền ứng dụng hoặc trạng thái Sandbox.',
      });
    }

    const d = json?.data || {};
    if (!d.publish_id || !d.upload_url) {
      throw new BadRequestException({
        message: 'TikTok không trả về đường dẫn upload video.',
      });
    }

    return {
      success: true,
      data: {
        mode,
        publishId: String(d.publish_id),
        uploadUrl: String(d.upload_url),
        chunkSize,
        totalChunkCount,
      },
    };
  }

  @Post('tiktok/publish/status')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async fetchPublishStatus(@Body() body: any, @Req() req: any) {
    const publishId = String(body?.publishId || '').trim();
    if (!publishId) {
      throw new BadRequestException({ message: 'Thiếu publishId.' });
    }
    const { accessToken } = await this.getValidAccessToken(req.user.ma_nguoi_dung);

    const resp = await fetch(
      'https://open.tiktokapis.com/v2/post/publish/status/fetch/',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({ publish_id: publishId }),
      }
    );
    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok || (json?.error?.code && json.error.code !== 'ok')) {
      throw new UnauthorizedException({
        message:
          json?.error?.message || 'Không thể kiểm tra trạng thái đăng TikTok.',
      });
    }

    return {
      success: true,
      data: {
        status: json?.data?.status || 'PROCESSING_UPLOAD',
        failReason: json?.data?.fail_reason || null,
        publicalyAvailablePostId:
          json?.data?.publicaly_available_post_id || null,
      },
    };
  }

  // ============================================================================
  // 4. AI TẠO CAPTION & HASHTAG CHUẨN THUẬT TOÁN TIKTOK (3 TẦNG — 5 HASHTAG)
  // ============================================================================

  @Post('tiktok/generate-caption')
  @UseGuards(SingleSessionGuard)
  @HttpCode(HttpStatus.OK)
  async generateAlgorithmCaption(@Body() body: any, @Req() req: any) {
    this.securityService.checkRateLimit(
      `tiktok_caption:${req.user.ma_nguoi_dung}`,
      15,
      60
    );
    const title = String(body?.title || '').trim().slice(0, 200);
    const transcriptSample = String(body?.transcriptSample || '')
      .trim()
      .slice(0, 1500);
    const targetLang = String(body?.targetLang || 'vi').trim().toLowerCase();

    const groqKey = process.env.GROQ_API_KEY?.trim();
    const providers = [
      ...(groqKey
        ? [
            {
              url: 'https://api.groq.com/openai/v1/chat/completions',
              key: groqKey,
              model: 'qwen/qwen3.8-27b',
            },
            {
              url: 'https://api.groq.com/openai/v1/chat/completions',
              key: groqKey,
              model: 'openai/gpt-oss-120b',
            },
          ]
        : []),
      ...(process.env.OPENROUTER_API_KEY?.trim()
        ? [
            {
              url: 'https://openrouter.ai/api/v1/chat/completions',
              key: process.env.OPENROUTER_API_KEY.trim(),
              model: (process.env.OPENROUTER_MODEL || 'openrouter/free').trim(),
            },
          ]
        : []),
    ];

    const systemPrompt =
      `You are a top TikTok Vietnam content strategist & copywriter. Write a compelling, concise TikTok caption based on the actual video plot/dialogue so viewers get hooked, stay until the end, comment, and FOLLOW the channel.\n` +
      `STRICT FORMAT (3 blocks, in ${targetLang === 'en' ? 'English' : 'natural Vietnamese'}):\n` +
      `Block 1 (Video Hook & Plot Teaser): 2 short, punchy sentences (total ~140–240 characters) summarizing the most dramatic/interesting twist from the video dialogue to spark curiosity without spoiling the very ending.\n` +
      `Block 2 (Comment + Follow CTA): 1 warm, engaging sentence inviting viewers to comment their thoughts AND hit Follow so they don't miss the next episode/video (e.g. "Cú lật kèo này quá đỉnh, bạn nghĩ sao? Bấm Follow kênh ngay để xem tiếp tập sau nhé!").\n` +
      `Block 3 (Blank line, then EXACTLY 5 TikTok 3-tier SEO hashtags — NEVER spam 8+ generic tags):\n` +
      `   - 2 ultra-specific NICHE hashtags matching the exact video story/genre (lowercase, no accents/spaces, e.g. #phimngantrungquoc #reviewphim #hoathinh3d #truyenai #tongtai #kiemhiep).\n` +
      `   - 2 mid-volume discovery hashtags (e.g. #phimhaymoingay #vietsub #longtieng #tomtatphim).\n` +
      `   - 1 broad discovery hashtag (#xuhuong).\n` +
      `Return ONLY the final caption text (no labels like "Block 1:", no quotes, no markdown).`;

    const userPrompt = `Video title: ${title || 'Video mới'}\nVideo dialogue excerpt:\n${transcriptSample || '(Không có trích đoạn lời thoại)'}`;

    for (const p of providers) {
      try {
        const resp = await fetch(p.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${p.key}`,
          },
          body: JSON.stringify({
            model: p.model,
            temperature: 0.72,
            max_tokens: 360,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (!resp.ok) continue;
        const json: any = await resp.json();
        const caption = String(json?.choices?.[0]?.message?.content || '')
          .replace(/^["'`]+|["'`]+$/g, '')
          .trim();
        if (caption && caption.includes('#')) {
          return {
            success: true,
            data: { caption, source: 'ai' },
          };
        }
      } catch {
        // Thử provider tiếp theo
      }
    }

    // Fallback chuẩn 3 tầng (đúng 5 hashtag, không spam)
    const fallback = `${title || 'Đoạn kết khiến ai cũng bất ngờ, bạn nghĩ sao?'}\n\n#phimnganhay #reviewphim #vietsub #longtieng #xuhuong`;
    return {
      success: true,
      data: { caption: fallback, source: 'fallback' },
    };
  }
}
