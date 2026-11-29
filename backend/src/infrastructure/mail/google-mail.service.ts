import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { SpExecutorService } from '../database/sp-executor.service';

@Injectable()
export class GoogleMailService {
  constructor(
    private readonly configService: ConfigService,
    private readonly spExecutor: SpExecutorService
  ) {}

  public isConfigured(): boolean {
    const user = (this.configService.get<string>('GOOGLE_SMTP_USER') || '').trim();
    const pass = (this.configService.get<string>('GOOGLE_SMTP_PASS') || '').trim();
    return Boolean(user && pass);
  }

  public async sendGoogleOtpEmail(params: {
    toEmail: string;
    username: string;
    fullName?: string;
    otpCode: string;
  }): Promise<{ sent: boolean; messageId?: string; error?: string }> {
    const host = this.configService.get<string>('GOOGLE_SMTP_HOST', 'smtp.gmail.com');
    const port = Number(this.configService.get<number>('GOOGLE_SMTP_PORT', 465));
    const user = (this.configService.get<string>('GOOGLE_SMTP_USER') || '').trim();
    const pass = (this.configService.get<string>('GOOGLE_SMTP_PASS') || '').trim().replace(/\s+/g, '');

    if (!user || !pass) {
      return {
        sent: false,
        error: 'Chưa cấu hình GOOGLE_SMTP_USER và GOOGLE_SMTP_PASS trong file .env',
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: {
          user,
          pass,
        },
      });

      const htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; background-color: #0d0d17; color: #f4f4f5; padding: 32px; border-radius: 20px; border: 1px solid #27273f;">
          <h2 style="color: #a855f7; margin-top: 0;">ZOREN — Xác thực Mã OTP bảo mật</h2>
          <p style="font-size: 14px; color: #d4d4d8; line-height: 1.6;">
            Xin chào <strong>${params.fullName || params.username}</strong>,
          </p>
          <p style="font-size: 14px; color: #d4d4d8; line-height: 1.6;">
            Hệ thống nhận được yêu cầu khôi phục mật khẩu cho tài khoản độc lập:
            <strong style="color: #c084fc;">@${params.username}</strong> (Email liên kết: ${params.toEmail}).
          </p>
          <div style="background-color: #16162a; border: 2px dashed #a855f7; border-radius: 16px; padding: 20px; text-align: center; margin: 24px 0;">
            <p style="margin: 0 0 8px 0; font-size: 12px; color: #a1a1aa; text-transform: uppercase; letter-spacing: 1px;">
              Mã xác thực OTP 6 chữ số của bạn
            </p>
            <div style="font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #ffffff;">
              ${params.otpCode}
            </div>
          </div>
          <ul style="font-size: 12px; color: #a1a1aa; line-height: 1.7; padding-left: 18px;">
            <li>Mã OTP này được lưu trên <strong>Microsoft SSMS SQL Server 2022</strong> và có hiệu lực chính xác trong <strong>5 phút</strong>.</li>
            <li>Mã chỉ áp dụng riêng cho tài khoản độc lập <strong>@${params.username}</strong>, hoàn toàn không ảnh hưởng đến tài khoản thứ 2 (nếu có) dùng chung địa chỉ Email này.</li>
            <li>Nếu nhập sai quá 5 lần liên tiếp, tính năng xác thực OTP sẽ tự động khóa tạm thời 15 phút để bảo vệ tài khoản.</li>
          </ul>
          <hr style="border: none; border-top: 1px solid #27273f; margin: 24px 0;" />
          <p style="font-size: 11px; color: #71717a; margin: 0;">
            Email tự động từ nền tảng Chuyển ngữ & Khớp khẩu hình Video bằng AI — ZOREN.
          </p>
        </div>
      `;

      const info = await transporter.sendMail({
        from: `"ZOREN Security" <${user}>`,
        to: params.toEmail,
        subject: `[ZOREN] Mã xác thực OTP (${params.otpCode}) cho tài khoản @${params.username}`,
        html: htmlContent,
      });

      return {
        sent: true,
        messageId: info.messageId,
      };
    } catch (err: any) {
      await this.spExecutor.writeSystemLog(
        'ERROR',
        'GOOGLE_SMTP_OTP',
        err?.message || 'Lỗi gửi email OTP qua Google Gmail SMTP',
        err?.stack
      );
      return {
        sent: false,
        error: err?.message || 'Không thể gửi email qua Google SMTP',
      };
    }
  }
}
