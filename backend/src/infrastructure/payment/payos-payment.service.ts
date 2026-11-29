import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import * as QRCode from 'qrcode';
import { PayOS } from '@payos/node';
import { SpExecutorService } from '../database/sp-executor.service';
import { ProgressGateway } from '../../presentation/gateways/progress.gateway';

export interface PendingCheckoutSession {
  orderCode: number;
  checkoutToken: string;
  userId: string;
  packageId: number;
  packageName: string;
  amount: number;
  quotaMinutes: number;
  description: string;
  paymentLinkId: string;
  checkoutUrl: string;
  qrCode: string;
  qrImageUrl: string;
  bin: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  createdAt: string;
  expiresAt: string;
  settled: boolean;
  newRemainingMinutes?: number;
}

export interface PayOSConnectionDiagnostic {
  connected: boolean;
  configured: boolean;
  status: 'CONNECTED' | 'PLACEHOLDER_KEYS' | 'INVALID_CREDENTIALS' | 'NETWORK_ERROR';
  payosCode?: string;
  message: string;
  checkedAt: string;
}

interface SignedCheckoutTokenPayload {
  o: number; // orderCode
  u: string; // userId
  p: number; // packageId
  exp: number; // expiresAtUnix
}

const PLACEHOLDER_SECRETS = new Set([
  '',
  'payos_client_motive_2026',
  'payos_api_key_motive_2026',
  'payos_hmac_sha256_checksum_secret_2026',
  'your_client_id',
  'your_api_key',
  'your_checksum_key',
]);

const FORBIDDEN_CLIENT_FIELDS = [
  'amount',
  'price',
  'gia_tien_vnd',
  'quotaMinutes',
  'so_phut_cong_them',
  'so_phut_quy_doi',
  'orderCode',
  'ma_don_hang',
  'webhookSignature',
];

const FORBIDDEN_URL_QUERY_FIELDS = [
  'packageId',
  'ma_goi',
  'amount',
  'price',
  'gia_tien_vnd',
  'quotaMinutes',
  'so_phut_cong_them',
  'so_phut_quy_doi',
];

const NAPAS_BIN_BANK_NAMES: Record<string, string> = {
  '970422': 'MB Bank (Quân Đội)',
  '970436': 'Vietcombank',
  '970418': 'BIDV',
  '970415': 'VietinBank',
  '970407': 'Techcombank',
  '970416': 'ACB',
  '970432': 'VPBank',
  '970423': 'TPBank',
  '970403': 'Sacombank',
  '970437': 'HDBank',
  '970448': 'OCB',
  '970441': 'VIB',
  '970443': 'SHB',
  '970440': 'SeABank',
  '970426': 'MSB',
  '970431': 'Eximbank',
  '970452': 'KienlongBank',
  '970414': 'MBV (OceanBank)',
  '970405': 'Agribank',
  '970449': 'LPBank',
  '970454': 'BVBank (Bản Việt)',
  '970438': 'BaoVietBank',
  '970429': 'SCB',
  '970433': 'VietBank',
  '970427': 'VietABank',
  '970428': 'Nam A Bank',
  '970406': 'Vikki Bank',
  '970409': 'Bac A Bank',
  '963388': 'Timo by BVBank',
  '546034': 'CAKE by VPBank',
  '546035': 'Ubank by VPBank',
};

@Injectable()
export class PayOSPaymentService {
  private payosClient: PayOS | null = null;
  private cachedCredentialFingerprint = '';
  private cachedEnvMtime = -1;
  private cachedEnvMap: Record<string, string> = {};

  private readonly pendingSessions = new Map<number, PendingCheckoutSession>();
  private readonly inFlightCreates = new Map<string, Promise<PendingCheckoutSession>>();
  private readonly inFlightSettlements = new Map<number, Promise<any>>();
  private readonly ephemeralCheckoutSecret = crypto.randomBytes(32).toString('hex');
  private readonly cacheFilePath: string;

  constructor(
    private readonly spExecutor: SpExecutorService,
    private readonly progressGateway: ProgressGateway
  ) {
    this.cacheFilePath = path.resolve(process.cwd(), '.payos-pending-orders.json');
    this.loadPendingCacheFromDisk();
  }

  private resolveEnvValues(): {
    clientId: string;
    apiKey: string;
    checksumKey: string;
    sessionSecret: string;
    frontendOrigin: string;
  } {
    const candidatePaths = [
      path.resolve(process.cwd(), '.env'),
      path.resolve(__dirname, '../../../.env'),
    ];
    for (const envPath of candidatePaths) {
      try {
        if (fs.existsSync(envPath)) {
          const stat = fs.statSync(envPath);
          if (stat.mtimeMs !== this.cachedEnvMtime) {
            this.cachedEnvMap = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
            this.cachedEnvMtime = stat.mtimeMs;
          }
          break;
        }
      } catch {
        // Ignore .env hot-read error and fallback to process.env
      }
    }

    const pick = (key: string, fallback = '') =>
      (this.cachedEnvMap[key] ?? process.env[key] ?? fallback).trim();

    const rawSessionSecret = pick('SESSION_SECRET');
    if (!rawSessionSecret && (process.env.NODE_ENV || '').toLowerCase() === 'production') {
      throw new Error('Thiếu SESSION_SECRET trong biến môi trường khi chạy production.');
    }

    return {
      clientId: pick('PAYOS_CLIENT_ID'),
      apiKey: pick('PAYOS_API_KEY'),
      checksumKey: pick('PAYOS_CHECKSUM_KEY'),
      sessionSecret: rawSessionSecret || this.ephemeralCheckoutSecret,
      frontendOrigin: pick('FRONTEND_ORIGIN', 'http://localhost:3000').replace(/\/+$/, ''),
    };
  }

  private getCheckoutSigningKey(): string {
    const { sessionSecret, checksumKey } = this.resolveEnvValues();
    return `${sessionSecret}::PAYOS_CHECKOUT_GUARD::${checksumKey}`;
  }

  // Ký số HMAC-SHA256 tạo Checkout Session Token chống giả mạo tham số URL (?packageId=...)
  signCheckoutToken(payload: SignedCheckoutTokenPayload): string {
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sigB64 = crypto
      .createHmac('sha256', this.getCheckoutSigningKey())
      .update(payloadB64)
      .digest('base64url');
    return `${payloadB64}.${sigB64}`;
  }

  // Xác thực chữ ký HMAC-SHA256 thời gian hằng số (timingSafeEqual) & chống IDOR chéo tài khoản
  async verifyCheckoutTokenOrThrow(params: {
    token?: string;
    userId: string;
    ip?: string;
    userAgent?: string;
  }): Promise<{ payload: SignedCheckoutTokenPayload; session: PendingCheckoutSession }> {
    const rawToken = String(params.token || '').trim();
    const dotIndex = rawToken.indexOf('.');

    if (!rawToken || dotIndex <= 0 || dotIndex !== rawToken.lastIndexOf('.')) {
      await this.spExecutor.writeAuditLog({
        userId: params.userId,
        action: 'CANH_BAO_THIEU_HOAC_SAI_TOKEN_THANH_TOAN',
        target: 'checkout_url_token',
        ip: params.ip,
        userAgent: params.userAgent,
        result: 'THAT_BAI',
        detail: 'Truy cập trang thanh toán không có Checkout Token hợp lệ (nghi vấn tự gõ URL).',
      });
      throw new ForbiddenException({
        errorCode: 'INVALID_CHECKOUT_TOKEN',
        message:
          'Liên kết phiên thanh toán không hợp lệ! Vui lòng chọn gói cước trực tiếp từ trang Bảng giá.',
      });
    }

    const payloadB64 = rawToken.slice(0, dotIndex);
    const providedSigB64 = rawToken.slice(dotIndex + 1);
    const expectedSigB64 = crypto
      .createHmac('sha256', this.getCheckoutSigningKey())
      .update(payloadB64)
      .digest('base64url');

    const providedBuf = Buffer.from(providedSigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSigB64, 'utf8');

    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      await this.spExecutor.writeAuditLog({
        userId: params.userId,
        action: 'CANH_BAO_CHINH_SUA_URL_THANH_TOAN',
        target: 'checkout_url_token',
        ip: params.ip,
        userAgent: params.userAgent,
        result: 'THAT_BAI',
        detail: 'Phát hiện hành vi chỉnh sửa chữ ký Checkout Token trên thanh địa chỉ URL!',
      });
      throw new ForbiddenException({
        errorCode: 'TAMPERED_CHECKOUT_TOKEN',
        message:
          'Phát hiện liên kết thanh toán đã bị can thiệp hoặc chỉnh sửa trái phép! Hệ thống đã ghi nhận cảnh báo bảo mật.',
      });
    }

    let decoded: SignedCheckoutTokenPayload;
    try {
      decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      throw new ForbiddenException({
        errorCode: 'CORRUPTED_CHECKOUT_TOKEN',
        message: 'Dữ liệu phiên thanh toán không hợp lệ.',
      });
    }

    // Chống IDOR: Chặn tuyệt đối tài khoản B mở link thanh toán của tài khoản A
    if (!decoded?.u || decoded.u !== params.userId) {
      await this.spExecutor.writeAuditLog({
        userId: params.userId,
        action: 'CANH_BAO_IDOR_TRUY_CAP_DON_NGUOI_KHAC',
        target: `orderCode:${decoded?.o}`,
        ip: params.ip,
        userAgent: params.userAgent,
        result: 'THAT_BAI',
        detail: `Tài khoản ${params.userId} cố gắng truy cập phiên thanh toán của người dùng khác (${decoded?.u}).`,
      });
      throw new ForbiddenException({
        errorCode: 'ORDER_FORBIDDEN_IDOR',
        message: 'Phiên thanh toán này không thuộc tài khoản đang đăng nhập của bạn!',
      });
    }

    // Cho phép biên độ 30 phút sau hạn QR để kiểm tra trạng thái đơn đã trả hoặc đã hết hạn
    const nowUnix = Math.floor(Date.now() / 1000);
    if (!decoded.exp || nowUnix > decoded.exp + 30 * 60) {
      throw new BadRequestException({
        errorCode: 'CHECKOUT_SESSION_EXPIRED',
        message: 'Phiên thanh toán này đã hết thời hạn hiệu lực. Vui lòng chọn lại gói cước.',
      });
    }

    const session = this.pendingSessions.get(Number(decoded.o));
    if (
      !session ||
      session.userId !== params.userId ||
      session.packageId !== Number(decoded.p)
    ) {
      throw new NotFoundException({
        errorCode: 'CHECKOUT_SESSION_NOT_FOUND',
        message: 'Phiên thanh toán không còn tồn tại hoặc đã bị hủy. Vui lòng chọn lại gói cước.',
      });
    }

    return { payload: decoded, session };
  }

  async assertNoClientParameterTampering(
    body: any,
    userId: string,
    ip?: string,
    userAgent?: string
  ) {
    if (!body || typeof body !== 'object') return;
    for (const field of FORBIDDEN_CLIENT_FIELDS) {
      if (body[field] !== undefined) {
        await this.spExecutor.writeAuditLog({
          userId,
          action: 'CANH_BAO_CAN_THIEP_GIA_TIEN_API',
          target: `field:${field}`,
          ip,
          userAgent,
          result: 'THAT_BAI',
          detail: `Phát hiện client gửi trường nhạy cảm trái phép [${field}=${body[field]}] lên API khởi tạo thanh toán!`,
        });
        throw new BadRequestException({
          errorCode: 'TAMPERED_PAYMENT_PARAMETERS',
          message:
            'Từ chối yêu cầu: Phát hiện tham số giá tiền/thời lượng bất thường gửi từ phía trình duyệt!',
        });
      }
    }
  }

  async assertNoUrlQueryTampering(
    query: any,
    userId: string,
    ip?: string,
    userAgent?: string
  ) {
    if (!query || typeof query !== 'object') return;
    for (const field of FORBIDDEN_URL_QUERY_FIELDS) {
      if (query[field] !== undefined) {
        await this.spExecutor.writeAuditLog({
          userId,
          action: 'CANH_BAO_CHINH_SUA_THAM_SO_URL_THANH_TOAN',
          target: `query:${field}`,
          ip,
          userAgent,
          result: 'THAT_BAI',
          detail: `Phát hiện truyền hoặc chỉnh sửa tham số URL trái phép [${field}=${query[field]}] tại trang thanh toán!`,
        });
        throw new ForbiddenException({
          errorCode: 'FORBIDDEN_CHECKOUT_URL_PARAM',
          message:
            'Không cho phép truyền hoặc chỉnh sửa tham số gói cước/giá tiền trực tiếp trên URL! Vui lòng chọn gói cước từ Bảng giá.',
        });
      }
    }
  }

  private isRealCredential(val: string): boolean {
    return (
      Boolean(val) &&
      !PLACEHOLDER_SECRETS.has(val.toLowerCase()) &&
      !PLACEHOLDER_SECRETS.has(val)
    );
  }

  private getPayOSClientOrThrow(): { client: PayOS; frontendOrigin: string } {
    const { clientId, apiKey, checksumKey, frontendOrigin } = this.resolveEnvValues();

    if (
      !this.isRealCredential(clientId) ||
      !this.isRealCredential(apiKey) ||
      !this.isRealCredential(checksumKey)
    ) {
      throw new BadRequestException({
        errorCode: 'PAYOS_NOT_CONFIGURED',
        message:
          'Cổng thanh toán PayOS chưa được cấu hình khóa thật. Vui lòng điền PAYOS_CLIENT_ID, PAYOS_API_KEY và PAYOS_CHECKSUM_KEY từ https://my.payos.vn vào tệp backend/.env (hệ thống tự nhận ngay khi lưu file).',
      });
    }

    const fingerprint = `${clientId}:${apiKey}:${checksumKey}`;
    if (!this.payosClient || this.cachedCredentialFingerprint !== fingerprint) {
      this.payosClient = new PayOS({
        clientId,
        apiKey,
        checksumKey,
      });
      this.cachedCredentialFingerprint = fingerprint;
    }

    return { client: this.payosClient, frontendOrigin };
  }

  private loadPendingCacheFromDisk() {
    try {
      if (!fs.existsSync(this.cacheFilePath)) return;
      const raw = fs.readFileSync(this.cacheFilePath, 'utf8');
      const items: PendingCheckoutSession[] = JSON.parse(raw);
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item?.orderCode && new Date(item.createdAt).getTime() >= cutoff) {
            if (!item.checkoutToken) {
              const expUnix = Math.floor(new Date(item.expiresAt).getTime() / 1000);
              item.checkoutToken = this.signCheckoutToken({
                o: Number(item.orderCode),
                u: item.userId,
                p: Number(item.packageId),
                exp: expUnix,
              });
            }
            this.pendingSessions.set(Number(item.orderCode), item);
          }
        }
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  private persistPendingCacheToDisk() {
    try {
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const validItems = Array.from(this.pendingSessions.values())
        .filter((s) => new Date(s.createdAt).getTime() >= cutoff)
        .slice(-500);
      fs.writeFileSync(this.cacheFilePath, JSON.stringify(validItems, null, 2), 'utf8');
    } catch {
      // Non-critical persistence error
    }
  }

  private getBankName(bin?: string): string {
    if (!bin) return 'Ngân hàng liên kết VietQR';
    return NAPAS_BIN_BANK_NAMES[bin] || `Ngân hàng NAPAS (${bin})`;
  }

  private generateUniqueOrderCode(): number {
    for (let i = 0; i < 10; i++) {
      const tsPart = String(Date.now()).slice(-7);
      const randPart = String(Math.floor(10 + Math.random() * 90));
      const code = Number(`${tsPart}${randPart}`);
      if (!this.pendingSessions.has(code)) {
        return code;
      }
    }
    return Number(String(Date.now()).slice(-9));
  }

  async checkConnection(): Promise<PayOSConnectionDiagnostic> {
    const { clientId, apiKey, checksumKey } = this.resolveEnvValues();
    const checkedAt = new Date().toISOString();

    if (
      !this.isRealCredential(clientId) ||
      !this.isRealCredential(apiKey) ||
      !this.isRealCredential(checksumKey)
    ) {
      return {
        connected: false,
        configured: false,
        status: 'PLACEHOLDER_KEYS',
        message:
          'Đang dùng khóa mẫu giả lập trong backend/.env. Hãy thay PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY bằng khóa thật từ https://my.payos.vn.',
        checkedAt,
      };
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch('https://api-merchant.payos.vn/v2/payment-requests/1', {
        method: 'GET',
        headers: {
          'x-client-id': clientId,
          'x-api-key': apiKey,
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const payload: any = await res.json().catch(() => ({}));
      const payosCode = String(payload?.code ?? '');

      if (res.status === 401 || res.status === 403 || payosCode === '214') {
        return {
          connected: false,
          configured: true,
          status: 'INVALID_CREDENTIALS',
          payosCode: payosCode || String(res.status),
          message:
            payload?.desc ||
            'Client ID hoặc API Key PayOS không hợp lệ, hoặc kênh thanh toán đang tạm dừng trên my.payos.vn.',
          checkedAt,
        };
      }

      return {
        connected: true,
        configured: true,
        status: 'CONNECTED',
        payosCode: payosCode || '00',
        message: 'Kết nối xác thực với cổng thanh toán PayOS hoạt động tốt.',
        checkedAt,
      };
    } catch (err: any) {
      return {
        connected: false,
        configured: true,
        status: 'NETWORK_ERROR',
        message: `Không thể kết nối tới máy chủ api-merchant.payos.vn: ${err?.message || 'Lỗi mạng'}`,
        checkedAt,
      };
    }
  }

  async createOrReuseCheckoutSession(params: {
    userId: string;
    packageId: number;
    forceNew?: boolean;
    ip?: string;
    userAgent?: string;
  }): Promise<PendingCheckoutSession> {
    if (!Number.isInteger(params.packageId) || params.packageId <= 0) {
      await this.spExecutor.writeAuditLog({
        userId: params.userId,
        action: 'CANH_BAO_MA_GOI_CUOC_KHONG_HOP_LE',
        target: `packageId:${params.packageId}`,
        ip: params.ip,
        userAgent: params.userAgent,
        result: 'THAT_BAI',
        detail: 'Mã gói dịch vụ gửi lên không phải số nguyên dương hợp lệ.',
      });
      throw new BadRequestException({
        errorCode: 'INVALID_PACKAGE_ID',
        message: 'Mã gói cước dịch vụ không hợp lệ! Vui lòng chọn trực tiếp từ Bảng giá.',
      });
    }

    const lockKey = `${params.userId}:${params.packageId}`;
    const existingLock = this.inFlightCreates.get(lockKey);
    if (existingLock && !params.forceNew) {
      return existingLock;
    }

    const task = this.executeCreateCheckoutSession(params).finally(() => {
      if (this.inFlightCreates.get(lockKey) === task) {
        this.inFlightCreates.delete(lockKey);
      }
    });

    this.inFlightCreates.set(lockKey, task);
    return task;
  }

  private async executeCreateCheckoutSession(params: {
    userId: string;
    packageId: number;
    forceNew?: boolean;
    ip?: string;
    userAgent?: string;
  }): Promise<PendingCheckoutSession> {
    // Kiểm tra chặt chẽ gói dịch vụ có tồn tại & đang hoạt động trong CSDL (KHÔNG tự động fallback sang gói khác!)
    const packages = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_goi_dich_vu`
    );
    const selectedPkg = packages.find(
      (p: any) => Number(p.ma_goi) === params.packageId
    );

    if (!selectedPkg) {
      await this.spExecutor.writeAuditLog({
        userId: params.userId,
        action: 'CANH_BAO_CHON_GOI_KHONG_TON_TAI',
        target: `packageId:${params.packageId}`,
        ip: params.ip,
        userAgent: params.userAgent,
        result: 'THAT_BAI',
        detail: `Người dùng gửi mã gói không tồn tại trong CSDL (packageId=${params.packageId}).`,
      });
      throw new BadRequestException({
        errorCode: 'PACKAGE_NOT_FOUND',
        message: `Gói dịch vụ (#${params.packageId}) không tồn tại hoặc đã ngừng cung cấp!`,
      });
    }

    const { client, frontendOrigin } = this.getPayOSClientOrThrow();

    // Đối soát toàn bộ phiên đang chờ của người dùng trước khi tạo/tái sử dụng
    const now = Date.now();
    for (const session of Array.from(this.pendingSessions.values())) {
      if (session.userId === params.userId && !session.settled) {
        const expiresMs = new Date(session.expiresAt).getTime();

        try {
          const liveStatus = await client.paymentRequests.get(session.orderCode);
          if (
            liveStatus.status === 'PAID' &&
            Number(liveStatus.amountPaid) >= session.amount
          ) {
            const bankRef =
              liveStatus.transactions?.[0]?.reference ||
              liveStatus.id ||
              `PAYOS_${session.orderCode}`;
            const settledRes = await this.settlePaidOrder({
              orderCode: session.orderCode,
              payosReference: bankRef,
              rawPayload: JSON.stringify({
                source: 'PAYOS_RECHECK_ON_REFRESH',
                paymentLink: liveStatus,
              }),
              fallbackUserId: params.userId,
            });
            session.settled = true;
            session.newRemainingMinutes = settledRes?.spResult?.so_phut_con_lai_moi;
            this.pendingSessions.set(session.orderCode, session);
            this.persistPendingCacheToDisk();

            if (session.packageId === params.packageId && !params.forceNew) {
              return session;
            }
            continue;
          }

          if (
            liveStatus.status === 'CANCELLED' ||
            liveStatus.status === 'EXPIRED' ||
            liveStatus.status === 'FAILED'
          ) {
            this.pendingSessions.delete(session.orderCode);
            this.persistPendingCacheToDisk();
            continue;
          }

          if (session.packageId === params.packageId) {
            if (params.forceNew) {
              try {
                await client.paymentRequests.cancel(
                  session.orderCode,
                  'Tao ma thanh toan moi'
                );
              } catch {
                // Ignore if already cancelled/expired on PayOS
              }
              this.pendingSessions.delete(session.orderCode);
              this.persistPendingCacheToDisk();
              continue;
            }

            if (
              expiresMs > now + 60_000 &&
              (liveStatus.status === 'PENDING' || liveStatus.status === 'PROCESSING')
            ) {
              return session;
            }
          }
        } catch {
          if (
            session.packageId === params.packageId &&
            !params.forceNew &&
            expiresMs > now + 60_000
          ) {
            return session;
          }
        }
      }
    }

    const orderCode = this.generateUniqueOrderCode();
    const amount = Math.round(Number(selectedPkg.gia_tien_vnd));
    const quotaMinutes = Number(selectedPkg.so_phut_quy_doi);
    const description = `DH${String(orderCode).slice(-7)}`;
    const expiredAtUnix = Math.floor(Date.now() / 1000) + 15 * 60;

    // Sinh chữ ký HMAC-SHA256 khóa chặt (orderCode + userId + packageId + thời hạn)
    const checkoutToken = this.signCheckoutToken({
      o: orderCode,
      u: params.userId,
      p: Number(selectedPkg.ma_goi),
      exp: expiredAtUnix,
    });
    const encodedToken = encodeURIComponent(checkoutToken);

    let payosLink;
    try {
      payosLink = await client.paymentRequests.create({
        orderCode,
        amount,
        description,
        items: [
          {
            name: String(selectedPkg.ten_goi),
            quantity: 1,
            price: amount,
          },
        ],
        returnUrl: `${frontendOrigin}/checkout?s=${encodedToken}&payosReturn=1`,
        cancelUrl: `${frontendOrigin}/checkout?s=${encodedToken}&cancelled=1`,
        expiredAt: expiredAtUnix,
      });
    } catch (err: any) {
      throw new BadRequestException({
        errorCode: 'PAYOS_CREATE_LINK_FAILED',
        message:
          err?.desc ||
          err?.message ||
          'Không thể tạo liên kết thanh toán thực tế từ PayOS. Vui lòng kiểm tra lại khóa API và trạng thái kênh trên my.payos.vn.',
      });
    }

    const qrImageUrl = await QRCode.toDataURL(payosLink.qrCode, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
    });

    const session: PendingCheckoutSession = {
      orderCode,
      checkoutToken,
      userId: params.userId,
      packageId: Number(selectedPkg.ma_goi),
      packageName: String(selectedPkg.ten_goi),
      amount,
      quotaMinutes,
      description: payosLink.description || description,
      paymentLinkId: payosLink.paymentLinkId,
      checkoutUrl: payosLink.checkoutUrl,
      qrCode: payosLink.qrCode,
      qrImageUrl,
      bin: payosLink.bin,
      bankName: this.getBankName(payosLink.bin),
      accountNumber: payosLink.accountNumber,
      accountName: payosLink.accountName,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(
        (payosLink.expiredAt || expiredAtUnix) * 1000
      ).toISOString(),
      settled: false,
    };

    this.pendingSessions.set(orderCode, session);
    this.persistPendingCacheToDisk();

    return session;
  }

  // Tải chi tiết phiên thanh toán thông qua Checkout Token đã ký số HMAC-SHA256 (Không lộ packageId trên URL)
  async getCheckoutSessionByToken(params: {
    token?: string;
    userId: string;
    ip?: string;
    userAgent?: string;
  }): Promise<PendingCheckoutSession> {
    const { session } = await this.verifyCheckoutTokenOrThrow(params);

    if (!session.settled) {
      try {
        const statusRes = await this.verifyOrderStatusFromPayOS({
          orderCode: session.orderCode,
          token: params.token,
          userId: params.userId,
          ip: params.ip,
          userAgent: params.userAgent,
        });
        if (statusRes.isPaid) {
          session.settled = true;
          session.newRemainingMinutes = statusRes.newRemainingMinutes;
        }
      } catch {
        // Ignore transient network check error while loading QR
      }
    }

    return session;
  }

  // Đổi mã QR mới nhưng giữ nguyên gói cước đã khóa trong chữ ký số của Checkout Token
  async renewCheckoutByToken(params: {
    token?: string;
    userId: string;
    ip?: string;
    userAgent?: string;
  }): Promise<PendingCheckoutSession> {
    const { payload, session } = await this.verifyCheckoutTokenOrThrow(params);
    if (session.settled) {
      return session;
    }

    return this.createOrReuseCheckoutSession({
      userId: params.userId,
      packageId: payload.p,
      forceNew: true,
      ip: params.ip,
      userAgent: params.userAgent,
    });
  }

  async verifyOrderStatusFromPayOS(params: {
    orderCode: number;
    token?: string;
    userId: string;
    ip?: string;
    userAgent?: string;
  }) {
    const { session } = await this.verifyCheckoutTokenOrThrow({
      token: params.token,
      userId: params.userId,
      ip: params.ip,
      userAgent: params.userAgent,
    });

    if (session.orderCode !== params.orderCode) {
      await this.spExecutor.writeAuditLog({
        userId: params.userId,
        action: 'CANH_BAO_LECH_MA_DON_THANH_TOAN',
        target: `orderCode:${params.orderCode}`,
        ip: params.ip,
        userAgent: params.userAgent,
        result: 'THAT_BAI',
        detail: `Mã đơn truy vấn (${params.orderCode}) không khớp với mã đơn trong chữ ký Token (${session.orderCode})!`,
      });
      throw new ForbiddenException({
        errorCode: 'ORDER_TOKEN_MISMATCH',
        message: 'Mã đơn hàng không khớp với phiên thanh toán đã ký số!',
      });
    }

    if (session.settled) {
      return {
        orderCode: params.orderCode,
        status: 'PAID',
        isPaid: true,
        amount: session.amount,
        amountPaid: session.amount,
        quotaMinutes: session.quotaMinutes,
        newRemainingMinutes: session.newRemainingMinutes,
        message: 'Đơn hàng đã được PayOS xác nhận thanh toán thành công.',
        redirectUrl: '/',
      };
    }

    const { client } = this.getPayOSClientOrThrow();

    let paymentLink;
    try {
      paymentLink = await client.paymentRequests.get(params.orderCode);
    } catch (err: any) {
      throw new BadRequestException({
        errorCode: 'PAYOS_QUERY_FAILED',
        message:
          err?.desc ||
          err?.message ||
          'Không thể truy vấn trạng thái đơn hàng từ cổng PayOS.',
      });
    }

    const isFullyPaid =
      paymentLink.status === 'PAID' && Number(paymentLink.amountPaid) >= session.amount;

    if (!isFullyPaid) {
      return {
        orderCode: params.orderCode,
        status: paymentLink.status,
        isPaid: false,
        amount: paymentLink.amount,
        amountPaid: paymentLink.amountPaid,
        amountRemaining: paymentLink.amountRemaining,
      };
    }

    const bankReference =
      paymentLink.transactions?.[0]?.reference ||
      paymentLink.id ||
      `PAYOS_${params.orderCode}`;

    const settlement = await this.settlePaidOrder({
      orderCode: params.orderCode,
      payosReference: bankReference,
      paidAmountFromPayOS: Number(paymentLink.amountPaid),
      rawPayload: JSON.stringify({
        source: 'PAYOS_DIRECT_API_VERIFICATION',
        paymentLink,
      }),
      ip: params.ip,
      userAgent: params.userAgent,
      fallbackUserId: params.userId,
    });

    return {
      orderCode: params.orderCode,
      status: 'PAID',
      isPaid: true,
      amount: paymentLink.amount,
      amountPaid: paymentLink.amountPaid,
      quotaMinutes: settlement?.quotaMinutes ?? session.quotaMinutes,
      newRemainingMinutes: settlement?.spResult?.so_phut_con_lai_moi,
      message:
        settlement?.spResult?.thong_diep ||
        'PayOS đã xác nhận thanh toán thành công và cộng hạn mức vào tài khoản.',
      redirectUrl: '/',
    };
  }

  async cancelUnpaidOrder(params: {
    orderCode: number;
    token?: string;
    userId: string;
    ip?: string;
    userAgent?: string;
  }) {
    const { session } = await this.verifyCheckoutTokenOrThrow({
      token: params.token,
      userId: params.userId,
      ip: params.ip,
      userAgent: params.userAgent,
    });

    if (session.orderCode !== params.orderCode) {
      throw new ForbiddenException({
        errorCode: 'ORDER_TOKEN_MISMATCH',
        message: 'Mã đơn hàng hủy không khớp với phiên thanh toán đã ký số!',
      });
    }

    if (session.settled) {
      throw new BadRequestException({
        errorCode: 'ORDER_ALREADY_PAID',
        message: 'Đơn hàng đã thanh toán thành công, không thể hủy.',
      });
    }

    const { client } = this.getPayOSClientOrThrow();
    try {
      await client.paymentRequests.cancel(
        params.orderCode,
        'Khach hang huy don tren trang thanh toan'
      );
    } catch {
      // Ignore if already cancelled on PayOS
    }

    this.pendingSessions.delete(params.orderCode);
    this.persistPendingCacheToDisk();

    return {
      orderCode: params.orderCode,
      status: 'CANCELLED',
    };
  }

  async handleOfficialWebhook(body: any, ip?: string, userAgent?: string) {
    const { client } = this.getPayOSClientOrThrow();

    let verifiedData;
    try {
      verifiedData = await client.webhooks.verify(body);
    } catch (err: any) {
      await this.spExecutor.writeAuditLog({
        action: 'WEBHOOK_PAYOS_SAI_CHU_KY',
        target: `orderCode:${body?.data?.orderCode || 'unknown'}`,
        ip,
        userAgent,
        result: 'THAT_BAI',
        detail: `Từ chối Webhook PayOS do chữ ký HMAC-SHA256 không hợp lệ: ${err?.message || ''}`,
      });
      throw new BadRequestException({
        errorCode: 'INVALID_SIGNATURE',
        message: 'Chữ ký bảo mật HMAC-SHA256 từ PayOS không hợp lệ! Từ chối Webhook.',
      });
    }

    const orderCode = Number(verifiedData.orderCode);

    if (orderCode === 123 || verifiedData.description === 'VQRIO123') {
      return {
        success: true,
        message: 'Xác thực đường dẫn Webhook PayOS thành công.',
        data: { testWebhook: true, orderCode },
      };
    }

    if (body?.code !== '00' || verifiedData.code !== '00') {
      return {
        success: true,
        message: 'Đã tiếp nhận thông báo trạng thái không phải thanh toán thành công.',
        data: { orderCode, code: verifiedData.code },
      };
    }

    const session = this.pendingSessions.get(orderCode);
    if (session && Number(verifiedData.amount) < session.amount) {
      await this.spExecutor.writeAuditLog({
        userId: session.userId,
        action: 'WEBHOOK_PAYOS_THIEU_TIEN',
        target: `don_hang:${orderCode}`,
        ip,
        userAgent,
        result: 'THAT_BAI',
        detail: `Số tiền chuyển (${verifiedData.amount}) thấp hơn giá gói (${session.amount}).`,
      });
      return {
        success: true,
        message: 'Số tiền chuyển khoản chưa đủ mệnh giá đơn hàng.',
      };
    }

    const settlement = await this.settlePaidOrder({
      orderCode,
      payosReference: verifiedData.reference || `PAYOS_${orderCode}`,
      paidAmountFromPayOS: Number(verifiedData.amount),
      rawPayload: JSON.stringify(body),
      ip,
      userAgent,
    });

    return {
      success: true,
      message: settlement?.spResult?.thong_diep || 'Webhook processed successfully',
      data: settlement?.spResult,
    };
  }

  private async settlePaidOrder(params: {
    orderCode: number;
    payosReference: string;
    paidAmountFromPayOS?: number;
    rawPayload: string;
    ip?: string;
    userAgent?: string;
    fallbackUserId?: string;
  }) {
    const existingLock = this.inFlightSettlements.get(params.orderCode);
    if (existingLock) {
      return existingLock;
    }

    const task = this.executeSettlePaidOrder(params).finally(() => {
      if (this.inFlightSettlements.get(params.orderCode) === task) {
        this.inFlightSettlements.delete(params.orderCode);
      }
    });

    this.inFlightSettlements.set(params.orderCode, task);
    return task;
  }

  private async executeSettlePaidOrder(params: {
    orderCode: number;
    payosReference: string;
    paidAmountFromPayOS?: number;
    rawPayload: string;
    ip?: string;
    userAgent?: string;
    fallbackUserId?: string;
  }) {
    const session = this.pendingSessions.get(params.orderCode);

    // Bước 1: Kiểm tra Idempotency trực tiếp trên CSDL SQL Server
    let rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_xu_ly_webhook_thanh_toan_payos
        @ma_don_hang = @0,
        @ma_giao_dich_payos = @1,
        @du_lieu_webhook_goc = @2`,
      [params.orderCode, params.payosReference, params.rawPayload]
    );

    let spResult = rows?.[0];
    let authoritativeMinutes = session?.quotaMinutes || 0;

    // Bước 2: Đối chiếu chéo lại giá gói & số phút trực tiếp từ bảng goi_dich_vu trước khi ghi CSDL
    if (spResult?.ma_trang_thai === 'KHONG_TIM_THAY_DON_HANG') {
      if (!session) {
        await this.spExecutor.writeSystemLog(
          'WARN',
          'PAYOS_WEBHOOK_UNKNOWN_ORDER',
          `Nhận thông báo thanh toán cho mã đơn #${params.orderCode} không thuộc phiên khởi tạo của hệ thống này.`
        );
        return {
          spResult: {
            thanh_cong: 1,
            ma_trang_thai: 'BO_QUA_DON_NGOAI_HE_THONG',
            thong_diep: `Đã bỏ qua mã đơn #${params.orderCode} không thuộc hệ thống.`,
          },
          quotaMinutes: 0,
        };
      }

      const packages = await this.spExecutor.executeSp(
        `EXEC dbo.sp_lay_danh_sach_goi_dich_vu`
      );
      const dbPkg = packages.find(
        (p: any) => Number(p.ma_goi) === Number(session.packageId)
      );
      const authoritativeAmount = dbPkg
        ? Math.round(Number(dbPkg.gia_tien_vnd))
        : session.amount;
      authoritativeMinutes = dbPkg
        ? Number(dbPkg.so_phut_quy_doi)
        : session.quotaMinutes;

      if (
        params.paidAmountFromPayOS !== undefined &&
        params.paidAmountFromPayOS < authoritativeAmount
      ) {
        await this.spExecutor.writeAuditLog({
          userId: session.userId,
          action: 'CHAN_THANH_TOAN_KHONG_DU_MENH_GIA_CSDL',
          target: `don_hang:${params.orderCode}`,
          ip: params.ip,
          userAgent: params.userAgent,
          result: 'THAT_BAI',
          detail: `Số tiền thực nhận từ PayOS (${params.paidAmountFromPayOS}) nhỏ hơn mệnh giá gói trong CSDL (${authoritativeAmount})!`,
        });
        throw new BadRequestException({
          errorCode: 'UNDERPAID_AMOUNT',
          message: 'Số tiền thanh toán không đủ mệnh giá gói cước trong cơ sở dữ liệu.',
        });
      }

      try {
        await this.spExecutor.executeSp(
          `EXEC dbo.sp_tao_don_thanh_toan_cho
            @ma_don_hang = @0,
            @ma_nguoi_dung = @1,
            @ma_goi = @2,
            @so_tien = @3,
            @so_phut_cong_them = @4`,
          [
            session.orderCode,
            session.userId,
            session.packageId,
            authoritativeAmount,
            authoritativeMinutes,
          ]
        );
      } catch {
        // Bỏ qua nếu luồng song song vừa chèn xong (UNIQUE constraint uq_giao_dich_ma_don_hang)
      }

      rows = await this.spExecutor.executeSp(
        `EXEC dbo.sp_xu_ly_webhook_thanh_toan_payos
          @ma_don_hang = @0,
          @ma_giao_dich_payos = @1,
          @du_lieu_webhook_goc = @2`,
        [params.orderCode, params.payosReference, params.rawPayload]
      );
      spResult = rows?.[0];
    }

    if (session) {
      session.settled = true;
      session.quotaMinutes = authoritativeMinutes;
      if (spResult?.so_phut_con_lai_moi !== undefined) {
        session.newRemainingMinutes = Number(spResult.so_phut_con_lai_moi);
      }
      this.pendingSessions.set(params.orderCode, session);
      this.persistPendingCacheToDisk();
    }

    const resolvedUserId =
      spResult?.ma_nguoi_dung || session?.userId || params.fallbackUserId || null;

    await this.spExecutor.writeAuditLog({
      userId: resolvedUserId,
      action:
        spResult?.ma_trang_thai === 'TRUNG_LAP_IDEMPOTENT'
          ? 'THANH_TOAN_IDEMPOTENT_SKIP'
          : 'THANH_TOAN_PAYOS_THANH_CONG',
      target: `don_hang:${params.orderCode}`,
      ip: params.ip,
      userAgent: params.userAgent,
      result: 'THANH_CONG',
      detail: spResult?.thong_diep,
    });

    if (resolvedUserId) {
      this.progressGateway.broadcastPaymentUpdate({
        orderCode: params.orderCode,
        checkoutToken: session?.checkoutToken,
        userId: resolvedUserId,
        status: 'PAID',
        quotaAdded: authoritativeMinutes,
        newRemainingMinutes: spResult?.so_phut_con_lai_moi,
        message:
          spResult?.thong_diep || 'Thanh toán thành công! Đang chuyển về trang chủ...',
        redirectUrl: '/',
      });
    }

    return {
      spResult,
      quotaMinutes: authoritativeMinutes,
    };
  }
}
