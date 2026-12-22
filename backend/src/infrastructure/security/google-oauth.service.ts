import { Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as https from 'https';

export interface GoogleTokenPayload {
  email: string;
  googleId: string;
  fullName: string;
  avatar: string | null;
}

@Injectable()
export class GoogleOAuthService {
  constructor(private readonly configService: ConfigService) {}

  public getGoogleClientId(): string {
    return (this.configService.get<string>('GOOGLE_CLIENT_ID') || '').trim();
  }

  public getGoogleClientSecret(): string {
    return (this.configService.get<string>('GOOGLE_CLIENT_SECRET') || '').trim();
  }

  private readonly desktopExchangeCodes = new Map<
    string,
    { sessionToken: string; user: any; expiresAt: number }
  >();

  public createDesktopOAuthState(): string {
    const secret = this.getSigningSecret();
    const payload = Buffer.from(
      JSON.stringify({ nonce: crypto.randomBytes(12).toString('hex'), exp: Date.now() + 10 * 60 * 1000 }),
      'utf8'
    ).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  public verifyDesktopOAuthState(state: string): boolean {
    if (!state || !state.includes('.')) return false;
    const [payload, sig] = state.split('.');
    const expected = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(payload)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
    try {
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      return Boolean(decoded.exp && Date.now() <= decoded.exp);
    } catch {
      return false;
    }
  }

  public async exchangeAuthorizationCode(
    code: string,
    redirectUri: string
  ): Promise<GoogleTokenPayload> {
    const clientId = this.getGoogleClientId();
    const clientSecret = this.getGoogleClientSecret();
    if (!clientId || !clientSecret) {
      throw new BadRequestException({
        message: 'Hệ thống chưa cấu hình đủ GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET.',
      });
    }

    const params = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });

    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const tokenData: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !tokenData.id_token) {
      throw new UnauthorizedException({
        message:
          tokenData?.error_description ||
          tokenData?.error ||
          'Không thể đổi Google authorization code lấy token.',
      });
    }
    return this.verifyGoogleIdToken(String(tokenData.id_token));
  }

  public createDesktopExchangeCode(sessionToken: string, user: any): string {
    const now = Date.now();
    for (const [k, v] of this.desktopExchangeCodes.entries()) {
      if (v.expiresAt < now) this.desktopExchangeCodes.delete(k);
    }
    const code = crypto.randomBytes(24).toString('base64url');
    this.desktopExchangeCodes.set(code, {
      sessionToken,
      user,
      expiresAt: now + 90 * 1000, // hiệu lực 90 giây, dùng 1 lần
    });
    return code;
  }

  public consumeDesktopExchangeCode(
    code: string
  ): { sessionToken: string; user: any } | null {
    const entry = this.desktopExchangeCodes.get(code);
    if (!entry) return null;
    this.desktopExchangeCodes.delete(code);
    if (Date.now() > entry.expiresAt) return null;
    return { sessionToken: entry.sessionToken, user: entry.user };
  }

  // Xác thực Google ID Token trực tiếp với máy chủ Google OAuth 2.0
  public async verifyGoogleIdToken(idToken: string): Promise<GoogleTokenPayload> {
    const clientId = this.getGoogleClientId();
    if (!clientId) {
      throw new BadRequestException({
        errorCode: 'GOOGLE_CLIENT_ID_MISSING',
        message: 'Hệ thống chưa cấu hình GOOGLE_CLIENT_ID trong file .env phía Backend!',
      });
    }

    const tokenInfo: any = await new Promise((resolve, reject) => {
      const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
      https
        .get(url, (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(raw);
              if (res.statusCode && res.statusCode >= 400) {
                reject(
                  new Error(parsed?.error_description || parsed?.error || 'Invalid Google ID Token')
                );
              } else {
                resolve(parsed);
              }
            } catch (e) {
              reject(e);
            }
          });
        })
        .on('error', (err) => reject(err));
    }).catch((err: any) => {
      throw new UnauthorizedException({
        errorCode: 'GOOGLE_TOKEN_INVALID',
        message: `Xác thực Google ID Token thất bại: ${err?.message || 'Token không hợp lệ'}`,
      });
    });

    if (tokenInfo.aud !== clientId) {
      throw new UnauthorizedException({
        errorCode: 'GOOGLE_AUDIENCE_MISMATCH',
        message: 'Google Client ID (aud) trong Token không khớp với cấu hình hệ thống!',
      });
    }

    if (String(tokenInfo.email_verified) !== 'true') {
      throw new UnauthorizedException({
        errorCode: 'GOOGLE_EMAIL_UNVERIFIED',
        message: 'Tài khoản Google này chưa được xác minh địa chỉ Email!',
      });
    }

    return {
      email: String(tokenInfo.email).trim().toLowerCase(),
      googleId: String(tokenInfo.sub).trim(),
      fullName: String(tokenInfo.name || tokenInfo.email.split('@')[0]).trim(),
      avatar: tokenInfo.picture ? String(tokenInfo.picture) : null,
    };
  }

  private readonly ephemeralDevSecret = crypto.randomBytes(32).toString('hex');

  private getSigningSecret(): string {
    const secret = (this.configService.get<string>('SESSION_SECRET') || '').trim();
    if (secret) return secret;
    if ((process.env.NODE_ENV || '').toLowerCase() === 'production') {
      throw new Error('Thiếu SESSION_SECRET trong biến môi trường khi chạy production.');
    }
    return this.ephemeralDevSecret;
  }

  // Ký HMAC-SHA256 Token ngắn hạn (10 phút) sau khi xác thực Google thành công
  // Giúp người dùng chọn 1 trong 2 tài khoản độc lập hoặc tạo tài khoản độc lập mới một cách an toàn tuyệt đối
  public createSignedGoogleSession(payload: GoogleTokenPayload): string {
    const secret = this.getSigningSecret();
    const data = {
      ...payload,
      exp: Date.now() + 10 * 60 * 1000, // 10 phút
    };
    const base64Data = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
    const signature = crypto
      .createHmac('sha256', secret)
      .update(base64Data)
      .digest('base64url');
    return `${base64Data}.${signature}`;
  }

  public verifySignedGoogleSession(signedToken: string): GoogleTokenPayload {
    if (!signedToken || !signedToken.includes('.')) {
      throw new UnauthorizedException({
        message: 'Phiên xác thực Google không hợp lệ. Vui lòng bấm Đăng nhập Google lại!',
      });
    }
    const [base64Data, signature] = signedToken.split('.');
    const secret = this.getSigningSecret();
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(base64Data)
      .digest('base64url');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw new UnauthorizedException({
        message: 'Chữ ký phiên Google không hợp lệ!',
      });
    }

    const decoded = JSON.parse(Buffer.from(base64Data, 'base64url').toString('utf8'));
    if (!decoded.exp || Date.now() > decoded.exp) {
      throw new UnauthorizedException({
        message: 'Phiên xác thực Google đã hết hạn (10 phút). Vui lòng xác thực lại!',
      });
    }

    return {
      email: decoded.email,
      googleId: decoded.googleId,
      fullName: decoded.fullName,
      avatar: decoded.avatar || null,
    };
  }
}
