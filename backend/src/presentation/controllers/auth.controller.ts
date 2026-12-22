import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { SpExecutorService } from '../../infrastructure/database/sp-executor.service';
import { MediaStorageService } from '../../infrastructure/storage/media-storage.service';
import { GoogleMailService } from '../../infrastructure/mail/google-mail.service';
import { GoogleOAuthService } from '../../infrastructure/security/google-oauth.service';
import {
  SingleSessionGuard,
  AdminRoleGuard,
  SecurityResiliencyService,
} from '../../infrastructure/security/security.guard';

@Controller()
export class AuthAndUsersController {
  constructor(
    private readonly spExecutor: SpExecutorService,
    private readonly mediaStorage: MediaStorageService,
    private readonly securityService: SecurityResiliencyService,
    private readonly googleMail: GoogleMailService,
    private readonly googleOAuth: GoogleOAuthService
  ) {}

  private resolvePortalContext(body: any, req: any): 'admin' | 'customer' | 'desktop' | 'unknown' {
    const rawClientType = String(
      body?.clientType || req?.headers?.['x-zoren-client'] || ''
    )
      .trim()
      .toLowerCase();
    if (rawClientType === 'desktop') return 'desktop';
    if (rawClientType === 'admin') return 'admin';
    if (rawClientType === 'customer') return 'customer';

    const deviceInfo = String(body?.deviceInfo || '').toLowerCase();
    if (deviceInfo.includes('zoren studio desktop')) return 'desktop';

    const originHeader = String(req?.headers?.origin || req?.headers?.referer || '').trim();
    if (originHeader) {
      try {
        const host = new URL(originHeader).hostname.toLowerCase();
        if (host.startsWith('adzoren.')) return 'admin';
        if (host.startsWith('zoren.')) return 'customer';
      } catch {
        // Bỏ qua URL không hợp lệ
      }
    }
    return 'unknown';
  }

  private async assertPortalRoleAccess(
    userRecord: any,
    body: any,
    req: any,
    ip: string
  ): Promise<void> {
    const role = String(userRecord?.vai_tro || '').trim().toLowerCase();
    const portal = this.resolvePortalContext(body, req);

    if (role === 'quan_tri_vien' && portal === 'desktop') {
      await this.spExecutor.writeAuditLog({
        userId: userRecord?.ma_nguoi_dung,
        action: 'DANG_NHAP_BI_CHAN_PHAN_QUYEN',
        target: `username:${userRecord?.ten_dang_nhap || 'admin'}`,
        ip,
        userAgent: req?.headers?.['user-agent'],
        result: 'THAT_BAI',
        detail: 'Chặn tài khoản Quản trị viên đăng nhập vào ứng dụng xử lý video Desktop',
      });
      throw new ForbiddenException({
        errorCode: 'ADMIN_DESKTOP_FORBIDDEN',
        message:
          'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống tại Cổng Quản trị (https://adzoren.lhutech.click), không được phép đăng nhập vào ứng dụng xử lý video ZOREN Studio Desktop.',
      });
    }

    if (role === 'quan_tri_vien' && portal === 'customer') {
      await this.spExecutor.writeAuditLog({
        userId: userRecord?.ma_nguoi_dung,
        action: 'DANG_NHAP_BI_CHAN_PHAN_QUYEN',
        target: `username:${userRecord?.ten_dang_nhap || 'admin'}`,
        ip,
        userAgent: req?.headers?.['user-agent'],
        result: 'THAT_BAI',
        detail: 'Chặn tài khoản Quản trị viên đăng nhập vào Cổng Khách hàng (zoren)',
      });
      throw new ForbiddenException({
        errorCode: 'ADMIN_CUSTOMER_PORTAL_FORBIDDEN',
        message:
          'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống, không được phép đăng nhập vào cổng Khách hàng. Vui lòng đăng nhập tại Cổng Quản trị (https://adzoren.lhutech.click/sign-in).',
      });
    }

    if (role !== 'quan_tri_vien' && portal === 'admin') {
      await this.spExecutor.writeAuditLog({
        userId: userRecord?.ma_nguoi_dung,
        action: 'DANG_NHAP_BI_CHAN_PHAN_QUYEN',
        target: `username:${userRecord?.ten_dang_nhap || 'user'}`,
        ip,
        userAgent: req?.headers?.['user-agent'],
        result: 'THAT_BAI',
        detail: 'Chặn tài khoản Khách hàng đăng nhập vào Cổng Quản trị (adzoren)',
      });
      throw new ForbiddenException({
        errorCode: 'CUSTOMER_ADMIN_PORTAL_FORBIDDEN',
        message:
          'Cổng adzoren chỉ dành riêng cho Quản trị viên (Admin). Tài khoản khách hàng vui lòng đăng nhập tại https://zoren.lhutech.click/sign-in.',
      });
    }
  }

  // Health Check tối giản (không tiết lộ tên CSDL, kiến trúc hay dịch vụ nội bộ ra ngoài)
  @Get('system/health')
  async healthCheck() {
    await this.spExecutor.executeSp(`SELECT 1 AS ok`);
    return {
      success: true,
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  // AUTH-UC-01: Đăng ký tài khoản (Kiểm tra Trigger trg_kiem_tra_gioi_han_tai_khoan_theo_email <= 2 TK/Email)
  @Post('auth/register')
  async register(@Body() body: any, @Req() req: any) {
    const ip = req.ip || '127.0.0.1';
    this.securityService.checkRateLimit(`register:${ip}`, 10, 60);

    const { username, email, password, fullName } = body || {};
    if (!username || !email || !password) {
      throw new BadRequestException({
        errorCode: 'VALIDATION_ERROR',
        message: 'Vui lòng nhập đầy đủ Tên đăng nhập, Email và Mật khẩu!',
      });
    }

    const passwordHash = await bcrypt.hash(String(password), 12);

    try {
      const rows = await this.spExecutor.executeSp(
        `DECLARE @new_id UNIQUEIDENTIFIER;
         EXEC dbo.sp_dang_ky_tai_khoan
           @ten_dang_nhap = @0,
           @email = @1,
           @mat_khau_ma_hoa = @2,
           @ho_ten = @3,
           @ma_nguoi_dung_moi = @new_id OUTPUT;`,
        [String(username).trim(), String(email).trim(), passwordHash, fullName || username]
      );

      const created = rows?.[0];
      await this.spExecutor.writeAuditLog({
        userId: created?.ma_nguoi_dung || null,
        action: 'DANG_KY_TAI_KHOAN',
        target: `nguoi_dung:${username}`,
        ip,
        userAgent: req.headers['user-agent'],
        result: 'THANH_CONG',
        detail: `Đăng ký tài khoản mới với email ${email}`,
      });

      return {
        success: true,
        message: 'Đăng ký tài khoản thành công',
        data: {
          userId: created?.ma_nguoi_dung,
          username,
          email,
          role: 'khach_hang',
        },
      };
    } catch (err: any) {
      const sqlMsg = String(err?.message || '');
      await this.spExecutor.writeAuditLog({
        action: 'DANG_KY_THAT_BAI',
        target: `email:${email}`,
        ip,
        userAgent: req.headers['user-agent'],
        result: 'THAT_BAI',
        detail: sqlMsg,
      });

      if (
        sqlMsg.includes('1 tài khoản') ||
        sqlMsg.includes('2 tài khoản') ||
        sqlMsg.includes('ROLLBACK')
      ) {
        throw new BadRequestException({
          errorCode: 'MAX_ACCOUNTS_EXCEEDED',
          message:
            'Mỗi địa chỉ email hợp lệ chỉ được phép đăng ký duy nhất 1 tài khoản trên hệ thống!',
        });
      }

      if (sqlMsg.includes('uq_nguoi_dung_ten_dang_nhap') || sqlMsg.includes('UNIQUE')) {
        throw new BadRequestException({
          errorCode: 'USERNAME_EXISTS',
          message: 'Tên đăng nhập (Username) này đã tồn tại trên hệ thống. Vui lòng chọn tên khác!',
        });
      }

      throw new BadRequestException({
        errorCode: 'REGISTER_FAILED',
        message: sqlMsg || 'Không thể đăng ký tài khoản.',
      });
    }
  }

  // AUTH-UC-02: Đăng nhập & Ghi đè Phiên làm việc đơn (Single Active Session)
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: any, @Req() req: any) {
    const ip = req.ip || '127.0.0.1';
    // SKILL 12: Giới hạn tần suất đăng nhập chống Brute-force
    this.securityService.checkRateLimit(`login:${ip}`, 10, 60);

    const { username, password, deviceInfo } = body || {};
    if (!username || !password) {
      throw new BadRequestException({
        message: 'Vui lòng nhập Tên đăng nhập và Mật khẩu.',
      });
    }

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_xac_thuc_dang_nhap @ten_dang_nhap = @0`,
      [String(username).trim()]
    );

    const userRecord = rows?.[0];
    if (!userRecord) {
      await this.spExecutor.writeAuditLog({
        action: 'DANG_NHAP_THAT_BAI',
        target: `username:${username}`,
        ip,
        userAgent: req.headers['user-agent'],
        result: 'THAT_BAI',
        detail: 'Không tìm thấy tài khoản hoặc đã bị khóa',
      });
      throw new UnauthorizedException({
        message: 'Tên đăng nhập hoặc mật khẩu không chính xác!',
      });
    }

    const isMatch = await bcrypt.compare(
      String(password),
      String(userRecord.mat_khau_ma_hoa || '')
    );
    if (!isMatch) {
      await this.spExecutor.writeAuditLog({
        userId: userRecord.ma_nguoi_dung,
        action: 'DANG_NHAP_SAI_MAT_KHAU',
        target: `username:${username}`,
        ip,
        userAgent: req.headers['user-agent'],
        result: 'THAT_BAI',
        detail: 'Sai mật khẩu đăng nhập',
      });
      throw new UnauthorizedException({
        message: 'Tên đăng nhập hoặc mật khẩu không chính xác!',
      });
    }

    // RBAC Nghiêm ngặt: Chặn Admin vào cổng Khách hàng / Desktop App, chặn Khách hàng vào cổng Admin
    await this.assertPortalRoleAccess(userRecord, body, req, ip);

    // Sinh Session Token CSPRNG mới và ghi đè vào CSDL (vô hiệu hóa thiết bị cũ)
    const randomHex = crypto.randomBytes(24).toString('hex');
    const sessionToken = `${userRecord.ma_nguoi_dung}:sess_${randomHex}`;

    await this.spExecutor.executeSp(
      `EXEC dbo.sp_cap_nhat_phien_don
        @ma_nguoi_dung = @0,
        @token_phien_moi = @1,
        @thiet_bi = @2`,
      [
        userRecord.ma_nguoi_dung,
        sessionToken,
        (deviceInfo || req.headers['user-agent'] || 'Web Client').slice(0, 450),
      ]
    );

    const profileRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
      [userRecord.ma_nguoi_dung]
    );
    const fullProfile = profileRows?.[0] || userRecord;

    await this.spExecutor.writeAuditLog({
      userId: userRecord.ma_nguoi_dung,
      action: 'DANG_NHAP_THANH_CONG',
      target: `username:${userRecord.ten_dang_nhap}`,
      ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: 'Ghi đè Single Active Session Token mới thành công',
    });

    return {
      success: true,
      message: 'Đăng nhập thành công',
      data: {
        sessionToken,
        user: fullProfile,
        redirectTo:
          fullProfile.vai_tro === 'quan_tri_vien' ? '/admin/users' : '/dashboard',
      },
    };
  }

  // Lấy thông tin hồ sơ người dùng đang đăng nhập
  @Get('auth/me')
  @UseGuards(SingleSessionGuard)
  async getMe(@Req() req: any) {
    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
      [req.user.ma_nguoi_dung]
    );
    const profile = rows?.[0] || null;
    if (profile) {
      const portal = this.resolvePortalContext(null, req);
      if (profile.vai_tro === 'quan_tri_vien' && portal === 'desktop') {
        throw new ForbiddenException({
          errorCode: 'ADMIN_DESKTOP_FORBIDDEN',
          message:
            'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống tại Cổng Quản trị, không được phép sử dụng ứng dụng xử lý video ZOREN Studio Desktop.',
        });
      }
      if (profile.vai_tro === 'quan_tri_vien' && portal === 'customer') {
        throw new ForbiddenException({
          errorCode: 'ADMIN_CUSTOMER_PORTAL_FORBIDDEN',
          message:
            'Tài khoản Quản trị viên không được phép truy cập cổng Khách hàng. Vui lòng đăng nhập tại https://adzoren.lhutech.click.',
        });
      }
    }
    return {
      success: true,
      data: profile,
    };
  }

  // Cập nhật thông tin hồ sơ
  @Put('auth/profile')
  @UseGuards(SingleSessionGuard)
  async updateProfile(@Body() body: any, @Req() req: any) {
    const { fullName, email } = body || {};
    try {
      await this.spExecutor.executeSp(
        `EXEC dbo.sp_cap_nhat_ho_so_nguoi_dung
          @ma_nguoi_dung = @0,
          @ho_ten = @1,
          @email = @2`,
        [req.user.ma_nguoi_dung, fullName, email]
      );
      return {
        success: true,
        message: 'Đã cập nhật thông tin hồ sơ thành công!',
      };
    } catch (err: any) {
      throw new BadRequestException({
        message: err?.message || 'Không thể cập nhật hồ sơ.',
      });
    }
  }

  // AUTH-UC-03: Đổi mật khẩu trực tiếp
  @Put('auth/change-password')
  @UseGuards(SingleSessionGuard)
  async changePassword(@Body() body: any, @Req() req: any) {
    const { currentPassword, newPassword } = body || {};
    if (!currentPassword || !newPassword) {
      throw new BadRequestException({
        message: 'Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.',
      });
    }

    const profileRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
      [req.user.ma_nguoi_dung]
    );
    const username = profileRows?.[0]?.ten_dang_nhap;
    const authRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_xac_thuc_dang_nhap @ten_dang_nhap = @0`,
      [username]
    );
    const currentHash = authRows?.[0]?.mat_khau_ma_hoa || '';

    const match = await bcrypt.compare(String(currentPassword), String(currentHash));
    if (!match) {
      throw new BadRequestException({
        message: 'Mật khẩu hiện tại không chính xác!',
      });
    }

    const newHash = await bcrypt.hash(String(newPassword), 12);
    await this.spExecutor.executeSp(
      `EXEC dbo.sp_doi_mat_khau @ma_nguoi_dung = @0, @mat_khau_moi_ma_hoa = @1`,
      [req.user.ma_nguoi_dung, newHash]
    );

    await this.spExecutor.writeAuditLog({
      userId: req.user.ma_nguoi_dung,
      action: 'DOI_MAT_KHAU_TRUC_TIEP',
      target: `nguoi_dung:${username}`,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: 'Đổi mật khẩu trực tiếp tại mục Cài đặt bảo mật',
    });

    return {
      success: true,
      message: 'Đổi mật khẩu thành công!',
    };
  }

  // Lấy cấu hình Public Google OAuth Client ID & trạng thái Google SMTP
  @Get('auth/google/config')
  async getGoogleConfig() {
    return {
      success: true,
      data: {
        googleClientId: this.googleOAuth.getGoogleClientId(),
        smtpConfigured: this.googleMail.isConfigured(),
      },
    };
  }

  // Tra cứu danh sách tài khoản theo Email (chỉ dành cho Quản trị viên — chống User Enumeration công khai)
  @Post('auth/accounts-by-email')
  @UseGuards(SingleSessionGuard, AdminRoleGuard)
  @HttpCode(HttpStatus.OK)
  async getAccountsByEmail(@Body() body: any, @Req() req: any) {
    const ip = req.ip || '127.0.0.1';
    this.securityService.checkRateLimit(`lookup_email:${ip}`, 15, 60);

    const { email } = body || {};
    if (!email) {
      throw new BadRequestException({ message: 'Vui lòng nhập địa chỉ Email!' });
    }

    const accounts = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_tai_khoan_theo_email @email = @0`,
      [String(email).trim()]
    );

    return {
      success: true,
      data: {
        email: String(email).trim(),
        accounts: accounts || [],
      },
    };
  }

  // AUTH-UC-06: Xác thực Google ID Token & Lấy danh sách tài khoản độc lập trên Email Google đó
  @Post('auth/google/verify')
  @HttpCode(HttpStatus.OK)
  async verifyGoogleOAuth(@Body() body: any, @Req() req: any) {
    const ip = req.ip || '127.0.0.1';
    this.securityService.checkRateLimit(`google_verify:${ip}`, 15, 60);

    const { credential } = body || {};
    if (!credential) {
      throw new BadRequestException({
        message: 'Không tìm thấy Google ID Token (credential) từ phía Client!',
      });
    }

    const googleProfile = await this.googleOAuth.verifyGoogleIdToken(String(credential));
    const accounts = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_tai_khoan_theo_email @email = @0`,
      [googleProfile.email]
    );

    const googleToken = this.googleOAuth.createSignedGoogleSession(googleProfile);

    await this.spExecutor.writeAuditLog({
      action: 'XAC_THUC_GOOGLE_OAUTH',
      target: `email:${googleProfile.email}`,
      ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Xác thực Google OAuth thành công (${accounts?.length || 0}/1 tài khoản)`,
    });

    return {
      success: true,
      data: {
        googleToken,
        email: googleProfile.email,
        googleId: googleProfile.googleId,
        fullName: googleProfile.fullName,
        avatar: googleProfile.avatar,
        accounts: accounts || [],
      },
    };
  }

  // AUTH-UC-06: Đăng nhập vào 1 trong các tài khoản độc lập thuộc Email Google (Single Active Session)
  @Post('auth/google/login')
  @HttpCode(HttpStatus.OK)
  async loginGoogleIndependentAccount(@Body() body: any, @Req() req: any) {
    const ip = req.ip || '127.0.0.1';
    this.securityService.checkRateLimit(`google_login:${ip}`, 10, 60);

    const { googleToken, username, password, requirePasswordCheck, deviceInfo } = body || {};
    if (!googleToken || !username) {
      throw new BadRequestException({
        message: 'Vui lòng chọn tài khoản độc lập (Username) để đăng nhập!',
      });
    }

    const googleProfile = this.googleOAuth.verifySignedGoogleSession(String(googleToken));
    const cleanUsername = String(username).trim();

    // Nếu người dùng bật tùy chọn kiểm tra mật khẩu riêng của tài khoản độc lập đó
    if (requirePasswordCheck || (password && String(password).trim() !== '')) {
      const authRows = await this.spExecutor.executeSp(
        `EXEC dbo.sp_xac_thuc_dang_nhap @ten_dang_nhap = @0`,
        [cleanUsername]
      );
      const userRecord = authRows?.[0];
      if (!userRecord || String(userRecord.email).toLowerCase() !== googleProfile.email) {
        throw new UnauthorizedException({
          message: 'Tài khoản độc lập không khớp với Email Google đã xác thực!',
        });
      }
      const isMatch = await bcrypt.compare(
        String(password || ''),
        String(userRecord.mat_khau_ma_hoa || '')
      );
      if (!isMatch) {
        throw new UnauthorizedException({
          message: `Mật khẩu riêng của tài khoản @${cleanUsername} không chính xác!`,
        });
      }
    }

    // Lấy thông tin ma_nguoi_dung để tạo Session Token CSPRNG mới
    const authRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_xac_thuc_dang_nhap @ten_dang_nhap = @0`,
      [cleanUsername]
    );
    const targetUser = authRows?.[0];
    if (!targetUser || String(targetUser.email).toLowerCase() !== googleProfile.email) {
      throw new UnauthorizedException({
        message: 'Không tìm thấy tài khoản độc lập tương ứng với Email Google này!',
      });
    }

    // RBAC Nghiêm ngặt: Chặn Admin vào cổng Khách hàng / Desktop App, chặn Khách hàng vào cổng Admin
    await this.assertPortalRoleAccess(targetUser, body, req, ip);

    const randomHex = crypto.randomBytes(24).toString('hex');
    const sessionToken = `${targetUser.ma_nguoi_dung}:sess_${randomHex}`;

    const profileRows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_dang_nhap_tai_khoan_google
        @email = @0,
        @ten_dang_nhap = @1,
        @ma_google_id = @2,
        @anh_dai_dien = @3,
        @token_phien_moi = @4,
        @thiet_bi = @5`,
      [
        googleProfile.email,
        cleanUsername,
        googleProfile.googleId,
        googleProfile.avatar,
        sessionToken,
        (deviceInfo || req.headers['user-agent'] || 'Google OAuth Client').slice(0, 450),
      ]
    );

    const fullProfile = profileRows?.[0] || targetUser;

    await this.spExecutor.writeAuditLog({
      userId: targetUser.ma_nguoi_dung,
      action: 'DANG_NHAP_GOOGLE_THANH_CONG',
      target: `username:${cleanUsername}`,
      ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Đăng nhập Google OAuth vào tài khoản độc lập @${cleanUsername} (${googleProfile.email})`,
    });

    return {
      success: true,
      message: `Đăng nhập thành công vào tài khoản độc lập @${cleanUsername}`,
      data: {
        sessionToken,
        user: fullProfile,
        redirectTo:
          fullProfile.vai_tro === 'quan_tri_vien' ? '/admin/users' : '/dashboard',
      },
    };
  }

  // AUTH-UC-06: Đăng ký tài khoản độc lập mới từ Email Google (Kiểm tra Trigger <= 2 TK/Email)
  @Post('auth/google/register')
  async registerGoogleIndependentAccount(@Body() body: any, @Req() req: any) {
    const ip = req.ip || '127.0.0.1';
    this.securityService.checkRateLimit(`google_register:${ip}`, 10, 60);

    const { googleToken, username, password, fullName, deviceInfo } = body || {};
    if (!googleToken || !username || !password) {
      throw new BadRequestException({
        message: 'Vui lòng nhập đầy đủ Tên đăng nhập và Mật khẩu riêng cho tài khoản mới!',
      });
    }

    const googleProfile = this.googleOAuth.verifySignedGoogleSession(String(googleToken));
    const cleanUsername = String(username).trim();
    const passwordHash = await bcrypt.hash(String(password), 12);
    const tempSession = `pending_${crypto.randomBytes(16).toString('hex')}`;

    try {
      const rows = await this.spExecutor.executeSp(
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
          cleanUsername,
          googleProfile.email,
          passwordHash,
          (fullName || googleProfile.fullName || cleanUsername).trim(),
          googleProfile.googleId,
          googleProfile.avatar,
          tempSession,
          (deviceInfo || req.headers['user-agent'] || 'Google OAuth Client').slice(0, 450),
        ]
      );

      const createdUser = rows?.[0];
      const userId = createdUser?.ma_nguoi_dung;
      const randomHex = crypto.randomBytes(24).toString('hex');
      const sessionToken = `${userId}:sess_${randomHex}`;

      await this.spExecutor.executeSp(
        `EXEC dbo.sp_cap_nhat_phien_don
          @ma_nguoi_dung = @0,
          @token_phien_moi = @1,
          @thiet_bi = @2`,
        [
          userId,
          sessionToken,
          (deviceInfo || req.headers['user-agent'] || 'Google OAuth Client').slice(0, 450),
        ]
      );

      const profileRows = await this.spExecutor.executeSp(
        `EXEC dbo.sp_lay_thong_tin_ho_so_nguoi_dung @ma_nguoi_dung = @0`,
        [userId]
      );
      const fullProfile = profileRows?.[0] || createdUser;

      await this.spExecutor.writeAuditLog({
        userId,
        action: 'DANG_KY_TAI_KHOAN_GOOGLE',
        target: `username:${cleanUsername}`,
        ip,
        userAgent: req.headers['user-agent'],
        result: 'THANH_CONG',
        detail: `Tạo tài khoản độc lập mới @${cleanUsername} liên kết Google (${googleProfile.email})`,
      });

      return {
        success: true,
        message: 'Khởi tạo tài khoản độc lập từ Google thành công!',
        data: {
          sessionToken,
          user: fullProfile,
          redirectTo: '/dashboard',
        },
      };
    } catch (err: any) {
      const sqlMsg = String(err?.message || '');
      await this.spExecutor.writeAuditLog({
        action: 'DANG_KY_GOOGLE_THAT_BAI',
        target: `email:${googleProfile.email}`,
        ip,
        userAgent: req.headers['user-agent'],
        result: 'THAT_BAI',
        detail: sqlMsg,
      });

      if (
        sqlMsg.includes('1 tài khoản') ||
        sqlMsg.includes('2 tài khoản') ||
        sqlMsg.includes('ROLLBACK')
      ) {
        throw new BadRequestException({
          errorCode: 'MAX_ACCOUNTS_EXCEEDED',
          message:
            'Địa chỉ Gmail này đã được liên kết với 1 tài khoản trên hệ thống. Mỗi Gmail chỉ được tạo duy nhất 1 tài khoản!',
        });
      }

      if (sqlMsg.includes('uq_nguoi_dung_ten_dang_nhap') || sqlMsg.includes('UNIQUE')) {
        throw new BadRequestException({
          errorCode: 'USERNAME_EXISTS',
          message: 'Tên đăng nhập (Username) này đã tồn tại trên hệ thống. Vui lòng chọn tên khác!',
        });
      }

      throw new BadRequestException({
        errorCode: 'GOOGLE_REGISTER_FAILED',
        message: sqlMsg || 'Không thể khởi tạo tài khoản từ Google.',
      });
    }
  }

  // AUTH-UC-04: Quên mật khẩu & Sinh mã OTP hiệu lực 5 phút trên SSMS + Gửi qua Google Gmail SMTP
  @Post('auth/forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() body: any, @Req() req: any) {
    const ip = req.ip || '127.0.0.1';
    // SKILL 12: Giới hạn tần suất gửi OTP
    this.securityService.checkRateLimit(`otp:${ip}`, 5, 300);

    const { email, username } = body || {};
    if (!email) {
      throw new BadRequestException({ message: 'Vui lòng nhập địa chỉ Email!' });
    }

    const cleanEmail = String(email).trim();
    const cleanUsername = username ? String(username).trim() : null;
    // Sinh mã OTP 6 chữ số bằng CSPRNG (crypto.randomInt) chống đoán trước
    const otpCode = String(crypto.randomInt(100000, 1000000));

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_tao_ma_otp_khoi_phuc
        @email = @0,
        @ma_so_otp = @1,
        @ten_dang_nhap = @2,
        @loai_otp = @3,
        @kenh_gui = @4`,
      [cleanEmail, otpCode, cleanUsername, 'KHOI_PHUC_MAT_KHAU', 'GOOGLE_GMAIL_SMTP']
    );

    const resRow = rows?.[0];
    const status = Number(resRow?.trang_thai ?? 0);

    // Trường hợp Email có 2 tài khoản độc lập và cần người dùng chọn rõ Username
    // Không tiết lộ vai_tro, so_phut_con_lai hay ma_nguoi_dung cho yêu cầu chưa xác thực
    if (status === 2) {
      const accounts = await this.spExecutor.executeSp(
        `EXEC dbo.sp_lay_tai_khoan_theo_email @email = @0`,
        [cleanEmail]
      );
      const safeAccounts = (accounts || []).map((acc: any) => ({
        ten_dang_nhap: acc.ten_dang_nhap,
        ho_ten: acc.ho_ten,
      }));
      return {
        success: false,
        requireAccountSelection: true,
        message: resRow.thong_diep,
        data: {
          email: cleanEmail,
          accounts: safeAccounts,
        },
      };
    }

    if (status === -1) {
      throw new BadRequestException({
        errorCode: 'OTP_LOCKED_15M',
        message: resRow?.thong_diep || 'Tài khoản đang bị tạm khóa xác thực OTP trong 15 phút!',
      });
    }

    if (status !== 1) {
      throw new BadRequestException({
        message: resRow?.thong_diep || 'Địa chỉ email không tồn tại trong hệ thống.',
      });
    }

    const targetUsername = resRow.ten_dang_nhap || cleanUsername || '';
    const mailResult = await this.googleMail.sendGoogleOtpEmail({
      toEmail: cleanEmail,
      username: targetUsername,
      fullName: resRow.ho_ten,
      otpCode,
    });

    if (!mailResult.sent) {
      await this.spExecutor.writeAuditLog({
        userId: resRow.ma_nguoi_dung || null,
        action: 'GUI_EMAIL_OTP_THAT_BAI',
        target: `username:${targetUsername} (${cleanEmail})`,
        ip,
        userAgent: req.headers['user-agent'],
        result: 'THAT_BAI',
        detail: `Không thể gửi email OTP qua SMTP (từ chối trả mã OTP ra API để đảm bảo bảo mật): ${mailResult.error || 'SMTP_UNAVAILABLE'}`,
      });
      throw new ServiceUnavailableException({
        errorCode: 'OTP_DELIVERY_FAILED',
        message:
          'Hệ thống gửi Email OTP đang tạm gián đoạn. Vui lòng thử lại sau ít phút hoặc liên hệ quản trị viên.',
      });
    }

    await this.spExecutor.writeAuditLog({
      userId: resRow.ma_nguoi_dung || null,
      action: 'TAO_MA_OTP_GOOGLE_SSMS',
      target: `username:${targetUsername} (${cleanEmail})`,
      ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Đã lưu OTP trên SSMS & gửi qua Google Gmail SMTP tới ${cleanEmail}`,
    });

    return {
      success: true,
      message: `Đã gửi mã OTP 6 chữ số qua Google Gmail tới ${cleanEmail} cho tài khoản @${targetUsername} (hiệu lực 5 phút).`,
      data: {
        email: cleanEmail,
        username: targetUsername,
        smtpSent: true,
      },
    };
  }

  // AUTH-UC-04: Xác thực OTP (5 phút, chống Brute-force 5 lần) và Đặt lại mật khẩu của đúng tài khoản độc lập trong Transaction
  @Post('auth/reset-password-otp')
  @HttpCode(HttpStatus.OK)
  async resetPasswordWithOtp(@Body() body: any, @Req() req: any) {
    const ip = req.ip || '127.0.0.1';
    this.securityService.checkRateLimit(`reset_otp:${ip}`, 10, 300);

    const { email, username, otpCode, newPassword } = body || {};
    if (!email || !otpCode || !newPassword) {
      throw new BadRequestException({
        message: 'Vui lòng cung cấp Email, Mã OTP và Mật khẩu mới.',
      });
    }

    const cleanEmail = String(email).trim();
    const cleanUsername = username ? String(username).trim() : null;
    const newHash = await bcrypt.hash(String(newPassword), 12);

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_xac_thuc_otp_va_dat_lai_mat_khau
        @email = @0,
        @ma_so_otp = @1,
        @mat_khau_moi_ma_hoa = @2,
        @ten_dang_nhap = @3`,
      [cleanEmail, String(otpCode).trim(), newHash, cleanUsername]
    );

    const resRow = rows?.[0];
    const status = Number(resRow?.trang_thai ?? 0);

    if (status !== 1) {
      await this.spExecutor.writeAuditLog({
        action: 'XAC_THUC_OTP_GOOGLE_THAT_BAI',
        target: `email:${cleanEmail}${cleanUsername ? ` (@${cleanUsername})` : ''}`,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        result: 'THAT_BAI',
        detail: resRow?.thong_diep || 'Sai mã OTP hoặc hết hạn',
      });

      throw new BadRequestException({
        errorCode: status === -1 ? 'OTP_LOCKED_15M' : 'OTP_INVALID_OR_EXPIRED',
        remainingAttempts: resRow?.so_lan_con_lai,
        message:
          resRow?.thong_diep || 'Mã OTP không chính xác hoặc đã hết thời hạn hiệu lực 5 phút!',
      });
    }

    await this.spExecutor.writeAuditLog({
      userId: resRow.ma_nguoi_dung || null,
      action: 'KHOI_PHUC_MAT_KHAU_OTP_GOOGLE',
      target: `username:${resRow.ten_dang_nhap || cleanUsername || cleanEmail}`,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Đặt lại mật khẩu thành công qua OTP Google 5 phút cho tài khoản độc lập @${resRow.ten_dang_nhap || cleanUsername}`,
    });

    return {
      success: true,
      message: resRow.thong_diep,
      data: {
        username: resRow.ten_dang_nhap,
      },
    };
  }

  // AUTH-UC-05 (SKILL 5): Quản trị viên lấy danh sách người dùng (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
  @Get('admin/users')
  @UseGuards(SingleSessionGuard, AdminRoleGuard)
  async adminGetUsers(@Query() query: any) {
    const page = Number(query.page) || 1;
    const limit = query.limit !== undefined ? Number(query.limit) : 20;
    const search = query.search || null;
    const role = query.role || null;
    const status =
      query.status === '1' || query.status === '0' ? Number(query.status) : null;
    const sortBy = query.sortBy || 'ngay_tao';
    const sortOrder = query.sortOrder === 'ASC' ? 'ASC' : 'DESC';

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_quan_tri_lay_danh_sach_nguoi_dung
        @tu_khoa_tim_kiem = @0,
        @so_trang = @1,
        @so_dong_moi_trang = @2,
        @loc_vai_tro = @3,
        @loc_trang_thai = @4,
        @cot_sap_xep = @5,
        @thu_tu_sap_xep = @6`,
      [search, page, limit, role, status, sortBy, sortOrder]
    );

    const totalRecords = rows?.[0]?.tong_so_ban_ghi ? Number(rows[0].tong_so_ban_ghi) : 0;
    return {
      success: true,
      data: {
        totalRecords,
        page,
        limit,
        items: rows,
      },
    };
  }

  // Quản trị viên: Thêm tài khoản thủ công
  @Post('admin/users')
  @UseGuards(SingleSessionGuard, AdminRoleGuard)
  async adminCreateUser(@Body() body: any, @Req() req: any) {
    const { username, email, fullName, password, role, initialQuotaMinutes } = body || {};
    const passwordHash = await bcrypt.hash(String(password || '123456aA@'), 12);

    try {
      const rows = await this.spExecutor.executeSp(
        `DECLARE @new_uid UNIQUEIDENTIFIER;
         EXEC dbo.sp_quan_tri_them_nguoi_dung
           @ten_dang_nhap = @0,
           @email = @1,
           @mat_khau_ma_hoa = @2,
           @ho_ten = @3,
           @vai_tro = @4,
           @so_phut_khoi_tao = @5,
           @ma_nguoi_dung_moi = @new_uid OUTPUT;`,
        [
          String(username).trim(),
          String(email).trim(),
          passwordHash,
          fullName || username,
          role === 'quan_tri_vien' ? 'quan_tri_vien' : 'khach_hang',
          Number(initialQuotaMinutes) || 0,
        ]
      );

      await this.spExecutor.writeAuditLog({
        userId: req.user.ma_nguoi_dung,
        action: 'ADMIN_THEM_NGUOI_DUNG',
        target: `username:${username}`,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        result: 'THANH_CONG',
        detail: `Admin tạo tài khoản ${username} (${email}) với vai trò ${role}`,
      });

      return {
        success: true,
        message: 'Đã thêm mới người dùng thành công!',
        data: rows?.[0],
      };
    } catch (err: any) {
      throw new BadRequestException({
        message: err?.message || 'Lỗi tạo tài khoản.',
      });
    }
  }

  // Quản trị viên: Cập nhật vai trò / Trạng thái / Quota
  @Put('admin/users/:userId')
  @UseGuards(SingleSessionGuard, AdminRoleGuard)
  async adminUpdateUser(
    @Param('userId') userId: string,
    @Body() body: any,
    @Req() req: any
  ) {
    const { role, isActive, fullName, quotaMinutes } = body || {};
    await this.spExecutor.executeSp(
      `EXEC dbo.sp_quan_tri_cap_nhat_vai_tro_nguoi_dung
        @ma_nguoi_dung = @0,
        @vai_tro_moi = @1,
        @trang_thai_hoat_dong = @2,
        @ho_ten_moi = @3,
        @so_phut_cap_nhat = @4`,
      [
        userId,
        role === 'quan_tri_vien' ? 'quan_tri_vien' : 'khach_hang',
        isActive ? 1 : 0,
        fullName || null,
        quotaMinutes !== undefined ? Number(quotaMinutes) : null,
      ]
    );

    await this.spExecutor.writeAuditLog({
      userId: req.user.ma_nguoi_dung,
      action: 'ADMIN_CAP_NHAT_VAI_TRO',
      target: `ma_nguoi_dung:${userId}`,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Cập nhật role=${role}, active=${isActive}`,
    });

    return {
      success: true,
      message: 'Cập nhật thông tin và phân quyền người dùng thành công!',
    };
  }

  // Quản trị viên: Xóa tài khoản
  @Delete('admin/users/:userId')
  @UseGuards(SingleSessionGuard, AdminRoleGuard)
  async adminDeleteUser(@Param('userId') userId: string, @Req() req: any) {
    await this.spExecutor.executeSp(
      `EXEC dbo.sp_quan_tri_xoa_nguoi_dung @ma_nguoi_dung = @0`,
      [userId]
    );

    await this.spExecutor.writeAuditLog({
      userId: req.user.ma_nguoi_dung,
      action: 'ADMIN_XOA_TAI_KHOAN',
      target: `ma_nguoi_dung:${userId}`,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Admin đã xóa vĩnh viễn tài khoản ${userId}`,
    });

    return {
      success: true,
      message: 'Đã xóa vĩnh viễn tài khoản người dùng khỏi cơ sở dữ liệu.',
    };
  }
}
