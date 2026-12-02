// Ngăn chặn ngắt kết nối do đóng console trên Windows (SIGHUP)
if (process.platform === 'win32') {
  process.on('SIGHUP', () => {
    // Giữ cho máy chủ sống vĩnh viễn khi chạy ngầm trên Windows
  });
}

import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import * as express from 'express';
import { AppModule } from './app.module';
import { CentralizedExceptionFilter } from './infrastructure/security/security.guard';
import { SpExecutorService } from './infrastructure/database/sp-executor.service';

async function bootstrap() {
  const logger = new Logger('ZOREN-SaaS-Bootstrap');
  const app = await NestFactory.create(AppModule);

  // SKILL 14: Kích hoạt Graceful Shutdown hooks cho SIGINT và SIGTERM (loại trừ SIGHUP để tránh sập ngầm trên Windows)
  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);

  // Tắt ETag, ẩn X-Powered-By (chống lộ framework) và gắn OWASP Security Headers + Cache-Control: no-store
  const isProd = (process.env.NODE_ENV || '').toLowerCase() === 'production';
  const expressApp = app.getHttpAdapter().getInstance();
  if (expressApp && typeof expressApp.set === 'function') {
    expressApp.set('etag', false);
    expressApp.disable('x-powered-by');
    expressApp.use(express.json({ limit: '35mb' }));
    expressApp.use(express.urlencoded({ extended: true, limit: '35mb' }));
  }
  app.use((_req: any, res: any, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
    );
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Cấu hình CORS nghiêm ngặt theo danh sách domain FRONTEND_ORIGIN + hỗ trợ Electron Desktop App
  const configuredOrigins = (process.env.FRONTEND_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowedOrigins = isProd
    ? configuredOrigins
    : Array.from(
        new Set([
          ...configuredOrigins,
          'http://localhost:3000',
          'http://127.0.0.1:3000',
          'http://localhost:5173',
          'http://127.0.0.1:5173',
        ])
      );

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      // Cho phép Electron Desktop App (file:// hoặc Origin: null), healthcheck/server-to-server (không có Origin)
      if (!origin || origin === 'null' || origin.startsWith('file://')) {
        return callback(null, true);
      }
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.length === 0 || allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin không được phép bởi CORS: ${origin}`), false);
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders:
      'Content-Type, Accept, Authorization, Idempotency-Key, x-payos-signature, Range, Cache-Control, Pragma, Expires',
    exposedHeaders: 'Content-Range, Accept-Ranges, Content-Length, Content-Disposition',
    credentials: true,
  });

  // Thiết lập tiền tố API toàn cục
  app.setGlobalPrefix('api/v1');

  // SKILL 9: Đăng ký Global Centralized Exception Filter
  const spExecutor = app.get(SpExecutorService);
  app.useGlobalFilters(new CentralizedExceptionFilter(spExecutor));

  const port = Number(process.env.PORT || 4000);
  await app.listen(port);
  logger.log(
    `🚀 Hệ thống ZOREN AI Video Localization Backend đang chạy tại: http://localhost:${port}/api/v1`
  );
  logger.log(
    `🗄️ Kết nối Database Microsoft SSMS SQL Server 2022: ${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 1433} / ${process.env.DB_DATABASE || 'CSDL_SAAS_AI_DICH_THUAT_LONG_TIENG'}`
  );
}

bootstrap();
