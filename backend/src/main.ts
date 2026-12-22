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
  // Global Zero-Trust Input Guard: Chống SQLi (1=1, OR "", UNION SELECT, ;--) và kiểm tra định dạng ID chống IDOR
  const SQLI_PATTERNS = [
    /(?:'|"|`)?\s*\b(?:or|and)\b\s+(?:'[^']*'\s*=\s*'[^']*'|"[^"]*"\s*=\s*"[^"]*"|\d+\s*=\s*\d+|true\b)/i,
    /\bunion\s+(?:all\s+)?select\b/i,
    /;\s*(?:drop|delete|truncate|alter|exec|execute|xp_cmdshell|shutdown)\b/i,
    /--(?:\s|$)|\/\*/,
  ];
  const SKIP_SCAN_KEYS = new Set([
    'audioBase64',
    'credential',
    'googleToken',
    'password',
    'newPassword',
    'currentPassword',
    'confirmPassword',
    'du_lieu_webhook_goc',
  ]);
  const hasSqlInjection = (val: unknown, depth = 0): boolean => {
    if (depth > 5 || val === null || val === undefined) return false;
    if (typeof val === 'string') {
      if (val.length > 4000) return false;
      return SQLI_PATTERNS.some((re) => re.test(val));
    }
    if (Array.isArray(val)) {
      return val.some((item) => hasSqlInjection(item, depth + 1));
    }
    if (typeof val === 'object') {
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (SKIP_SCAN_KEYS.has(k)) continue;
        if (hasSqlInjection(v, depth + 1)) return true;
      }
    }
    return false;
  };
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  app.use((req: any, res: any, next: () => void) => {
    const reqPath = String(req.path || '');
    // Kiểm tra chặt UUID cho các đường dẫn chứa ID tài nguyên (chống IDOR / SQLi qua path param)
    const idMatch = reqPath.match(
      /^\/api\/v1\/(?:videos|admin\/users|admin\/videos|support\/tickets)\/([^/]+)(?:\/|$)/
    );
    if (
      idMatch &&
      !['presigned-upload-url', 'ai-capabilities'].includes(idMatch[1]) &&
      !UUID_RE.test(idMatch[1])
    ) {
      return res.status(400).json({
        success: false,
        errorCode: 'INVALID_RESOURCE_ID',
        message: 'Mã định danh tài nguyên không hợp lệ.',
      });
    }

    // Chặn các chuỗi tấn công SQL Injection (1=1, OR "", UNION SELECT...) từ query/body
    if (hasSqlInjection(req.query) || hasSqlInjection(req.body)) {
      return res.status(400).json({
        success: false,
        errorCode: 'SECURITY_INPUT_REJECTED',
        message: 'Dữ liệu đầu vào chứa ký tự hoặc cú pháp không được phép.',
      });
    }

    // Không tin tưởng các trường quyền/số dư do client tự gửi lên ở route người dùng thường
    if (
      req.body &&
      typeof req.body === 'object' &&
      !reqPath.startsWith('/api/v1/admin/') &&
      !reqPath.startsWith('/api/v1/payments/webhook')
    ) {
      delete req.body.vai_tro;
      delete req.body.so_phut_con_lai;
      delete req.body.tong_so_phut_da_mua;
      delete req.body.ma_nguoi_dung;
    }

    return next();
  });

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

  // Cấu hình CORS nghiêm ngặt (Fail-Closed): chỉ chấp nhận domain chính thức & Electron Desktop App
  const defaultProdOrigins = [
    'https://zoren.lhutech.click',
    'https://adzoren.lhutech.click',
  ];
  const configuredOrigins = (process.env.FRONTEND_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowedOrigins = Array.from(
    new Set(
      isProd
        ? [...defaultProdOrigins, ...configuredOrigins]
        : [
            ...defaultProdOrigins,
            ...configuredOrigins,
            'http://localhost:3000',
            'http://127.0.0.1:3000',
            'http://localhost:5173',
            'http://127.0.0.1:5173',
          ]
    )
  );

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      // Cho phép Electron Desktop App (file:// hoặc Origin: null), healthcheck/server-to-server (không có Origin)
      if (!origin || origin === 'null' || origin.startsWith('file://')) {
        return callback(null, true);
      }
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(new Error('Origin không được phép bởi chính sách CORS.'), false);
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders:
      'Content-Type, Accept, Authorization, Idempotency-Key, X-Zoren-Client, x-payos-signature, Range, Cache-Control, Pragma, Expires',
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
