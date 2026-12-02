import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  ExceptionFilter,
  Catch,
  ArgumentsHost,
} from '@nestjs/common';
import { SpExecutorService } from '../database/sp-executor.service';

// SKILL 12 & SKILL 15: Quản lý Rate Limiting và Idempotency-Key chống bấm đúp request
@Injectable()
export class SecurityResiliencyService {
  private rateBuckets = new Map<string, { count: number; resetAt: number }>();
  private idempotencyStore = new Map<string, { result: any; expiresAt: number }>();

  private pruneExpired(now: number) {
    if (this.rateBuckets.size > 2000) {
      for (const [k, v] of this.rateBuckets) {
        if (now > v.resetAt) this.rateBuckets.delete(k);
      }
    }
    if (this.idempotencyStore.size > 2000) {
      for (const [k, v] of this.idempotencyStore) {
        if (now > v.expiresAt) this.idempotencyStore.delete(k);
      }
    }
  }

  checkRateLimit(key: string, maxRequests: number, windowSeconds: number) {
    const now = Date.now();
    this.pruneExpired(now);
    const record = this.rateBuckets.get(key);
    if (!record || now > record.resetAt) {
      this.rateBuckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
      return;
    }
    if (record.count >= maxRequests) {
      throw new HttpException(
        {
          success: false,
          errorCode: 'RATE_LIMIT_EXCEEDED',
          message: `Bạn đã gửi quá nhiều yêu cầu (${maxRequests} lần/${windowSeconds}s). Vui lòng thử lại sau ít phút!`,
        },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
    record.count += 1;
  }

  getIdempotentResponse(idempotencyKey?: string): any | null {
    if (!idempotencyKey) return null;
    const hit = this.idempotencyStore.get(idempotencyKey);
    if (hit && Date.now() < hit.expiresAt) {
      return hit.result;
    }
    return null;
  }

  saveIdempotentResponse(idempotencyKey: string | undefined, responsePayload: any) {
    if (!idempotencyKey) return;
    this.idempotencyStore.set(idempotencyKey, {
      result: responsePayload,
      expiresAt: Date.now() + 5 * 60 * 1000, // Lưu tạm 5 phút
    });
  }
}

// SKILL 1 & SKILL 10: Guard kiểm tra Single Active Session trực tiếp qua sp_kiem_tra_phien_dang_nhap
@Injectable()
export class SingleSessionGuard implements CanActivate {
  constructor(private readonly spExecutor: SpExecutorService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader: string = req.headers['authorization'] || '';

    if (!authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        success: false,
        errorCode: 'MISSING_TOKEN',
        message: 'Vui lòng đăng nhập để thực hiện thao tác này.',
      });
    }

    const rawToken = authHeader.replace('Bearer ', '').trim();
    const sepIndex = rawToken.indexOf(':');
    if (sepIndex === -1) {
      throw new UnauthorizedException({
        success: false,
        errorCode: 'INVALID_TOKEN_FORMAT',
        message: 'Định dạng Session Token không hợp lệ.',
      });
    }

    const userId = rawToken.slice(0, sepIndex);
    // Đối chiếu với SQL Server qua Stored Procedure sp_kiem_tra_phien_dang_nhap
    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_kiem_tra_phien_dang_nhap @ma_nguoi_dung = @0, @token_gui_len = @1`,
      [userId, rawToken]
    );

    const validation = rows?.[0];
    if (!validation || Number(validation.hop_le) !== 1) {
      throw new UnauthorizedException({
        success: false,
        errorCode: 'SESSION_TERMINATED_CONCURRENT_LOGIN',
        message:
          'Tài khoản của bạn đã được đăng nhập ở thiết bị khác! Phiên làm việc này đã bị chấm dứt để bảo vệ tài khoản.',
      });
    }

    req.user = {
      ma_nguoi_dung: userId,
      vai_tro: validation.vai_tro,
      sessionToken: rawToken,
    };
    return true;
  }
}

// SKILL 5: Route Protection chỉ cho phép Quản trị viên (quan_tri_vien)
@Injectable()
export class AdminRoleGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    if (!req.user || req.user.vai_tro !== 'quan_tri_vien') {
      throw new ForbiddenException({
        success: false,
        errorCode: 'ADMIN_ONLY_FORBIDDEN',
        message: 'Truy cập bị từ chối: Khu vực này chỉ dành riêng cho Quản trị viên (Admin)!',
      });
    }
    return true;
  }
}

// SKILL 9: Global Exception Filter ghi nhận lỗi tập trung
@Catch()
export class CentralizedExceptionFilter implements ExceptionFilter {
  constructor(private readonly spExecutor: SpExecutorService) {}

  async catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    const message =
      (typeof exceptionResponse === 'object' && (exceptionResponse as any)?.message) ||
      exception?.message ||
      'Lỗi hệ thống nội bộ';

    if (status >= 500) {
      await this.spExecutor.writeSystemLog(
        'ERROR',
        `${request.method} ${request.url}`,
        Array.isArray(message) ? message.join(', ') : String(message),
        exception?.stack,
        request?.user?.ma_nguoi_dung || null
      );
    }

    const isProd = (process.env.NODE_ENV || '').toLowerCase() === 'production';
    const safeClientMessage =
      isProd && status >= 500 && !(exception instanceof HttpException)
        ? 'Lỗi hệ thống nội bộ. Vui lòng thử lại sau.'
        : message;

    response.status(status).json(
      typeof exceptionResponse === 'object' && exceptionResponse !== null
        ? {
            success: false,
            ...exceptionResponse,
          }
        : {
            success: false,
            message: safeClientMessage,
          }
    );
  }
}
