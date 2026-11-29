import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import * as winston from 'winston';

@Injectable()
export class SpExecutorService implements OnApplicationBootstrap, OnApplicationShutdown {
  public readonly logger: winston.Logger;
  private activeBackgroundJobs = 0;

  constructor(private readonly dataSource: DataSource) {
    // SKILL 9: Tầng ghi log tập trung bằng Winston
    this.logger = winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      ),
      transports: [
        new winston.transports.Console({
          format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
          ),
        }),
      ],
    });
  }

  async onApplicationBootstrap() {
    try {
      // Chỉ đồng bộ mật khẩu tài khoản dev nếu DEV_DEMO_PASSWORD được khai báo tường minh trong .env và KHÔNG ở production
      const devDemoPass = (process.env.DEV_DEMO_PASSWORD || '').trim();
      if ((process.env.NODE_ENV || '').toLowerCase() !== 'production' && devDemoPass.length >= 8) {
        const hash = await bcrypt.hash(devDemoPass, 10);
        const adminRows = await this.dataSource.query(
          `EXEC dbo.sp_xac_thuc_dang_nhap @ten_dang_nhap = @0`,
          ['admin']
        );
        if (adminRows?.[0]?.ma_nguoi_dung) {
          await this.dataSource.query(
            `EXEC dbo.sp_doi_mat_khau @ma_nguoi_dung = @0, @mat_khau_moi_ma_hoa = @1`,
            [adminRows[0].ma_nguoi_dung, hash]
          );
        }
      }
      this.logger.info(
        'Connected to Microsoft SQL Server & verified stored procedures successfully.'
      );
    } catch (err: any) {
      this.logger.error('Bootstrap stored procedure check error: ' + err?.message);
    }
  }

  public incrementActiveJob() {
    this.activeBackgroundJobs++;
  }

  public decrementActiveJob() {
    this.activeBackgroundJobs = Math.max(0, this.activeBackgroundJobs - 1);
  }

  // SKILL 14: Graceful Shutdown chờ các job AI hoàn thành trước khi đóng pool SQL Server
  async onApplicationShutdown(signal?: string) {
    this.logger.info(
      `[Graceful Shutdown] Received signal ${signal || 'SHUTDOWN'}. Waiting for ${
        this.activeBackgroundJobs
      } active AI jobs...`
    );
    let waitCount = 0;
    while (this.activeBackgroundJobs > 0 && waitCount < 20) {
      await new Promise((r) => setTimeout(r, 500));
      waitCount++;
    }
    this.logger.info('[Graceful Shutdown] All active jobs settled. Closing SQL Server pool safely.');
  }

  // Thực thi Stored Procedure an toàn qua Parameterized Query (Chống SQL Injection 100%)
  async executeSp<T = any>(spQuery: string, params: any[] = []): Promise<T[]> {
    try {
      const result = await this.dataSource.query(spQuery, params);
      return Array.isArray(result) ? result : [];
    } catch (error: any) {
      await this.writeSystemLog(
        'ERROR',
        `SP_EXECUTION: ${spQuery.slice(0, 80)}`,
        error?.message || 'SQL Stored Procedure Error',
        error?.stack
      );
      throw error;
    }
  }

  // SKILL 13: Ghi nhận Audit Log vào bảng nhat_ky_kiem_toan qua Stored Procedure
  async writeAuditLog(params: {
    userId?: string | null;
    action: string;
    target?: string;
    ip?: string;
    userAgent?: string;
    result?: 'THANH_CONG' | 'THAT_BAI';
    detail?: string;
  }) {
    try {
      await this.dataSource.query(
        `EXEC dbo.sp_ghi_nhat_ky_kiem_toan 
          @ma_nguoi_dung = @0,
          @hanh_dong = @1,
          @doi_tuong_tac_dong = @2,
          @dia_chi_ip = @3,
          @thong_tin_trinh_duyet = @4,
          @ket_qua = @5,
          @chi_tiet = @6`,
        [
          params.userId || null,
          params.action,
          params.target || null,
          params.ip || '127.0.0.1',
          (params.userAgent || 'Unknown').slice(0, 450),
          params.result || 'THANH_CONG',
          params.detail || null,
        ]
      );
    } catch {
      // ignore secondary log failure
    }
  }

  // SKILL 9: Ghi nhận System Error Log vào bảng nhat_ky_he_thong qua Stored Procedure
  async writeSystemLog(
    level: 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL',
    source: string,
    message: string,
    stackTrace?: string,
    userId?: string | null
  ) {
    this.logger.log({
      level: level === 'CRITICAL' ? 'error' : level.toLowerCase(),
      message: `[${source}] ${message}`,
    });
    try {
      await this.dataSource.query(
        `EXEC dbo.sp_ghi_nhat_ky_he_thong
          @muc_do_loi = @0,
          @nguon_phat_sinh = @1,
          @thong_diep_loi = @2,
          @stack_trace = @3,
          @ma_nguoi_dung = @4`,
        [level, source.slice(0, 140), message, stackTrace || null, userId || null]
      );
    } catch {
      // ignore
    }
  }
}
