import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SpExecutorService } from './infrastructure/database/sp-executor.service';
import { MediaStorageService } from './infrastructure/storage/media-storage.service';
import { GoogleMailService } from './infrastructure/mail/google-mail.service';
import { GoogleOAuthService } from './infrastructure/security/google-oauth.service';
import {
  SecurityResiliencyService,
  SingleSessionGuard,
  AdminRoleGuard,
  CentralizedExceptionFilter,
} from './infrastructure/security/security.guard';
import { AiPipelineWorkerService } from './infrastructure/queue/ai-pipeline.worker';
import { PayOSPaymentService } from './infrastructure/payment/payos-payment.service';
import { ProgressGateway } from './presentation/gateways/progress.gateway';
import { AuthAndUsersController } from './presentation/controllers/auth.controller';
import { VideosController } from './presentation/controllers/videos.controller';
import { StorageController } from './presentation/controllers/storage.controller';
import { PaymentsController } from './presentation/controllers/payments.controller';
import { SupportAndMonitoringController } from './presentation/controllers/support-monitoring.controller';
import { DesktopController } from './presentation/controllers/desktop.controller';
import { AdminManagementController } from './presentation/controllers/admin-management.controller';
import { TiktokController } from './presentation/controllers/tiktok.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
    }),
    // SKILL 7: Connection Pool tối ưu kết nối Microsoft SSMS SQL Server 2022
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const dbHost = configService.get<string>('DB_HOST', 'localhost');
        const dbUsername = (configService.get<string>('DB_USERNAME') || '').trim();
        const dbPassword = (configService.get<string>('DB_PASSWORD') || '').trim();
        if (!dbUsername || !dbPassword) {
          throw new Error(
            'Thiếu cấu hình DB_USERNAME hoặc DB_PASSWORD trong biến môi trường (.env).'
          );
        }
        return {
          type: 'mssql',
          host: dbHost,
          port: Number(configService.get<number>('DB_PORT', 1433)),
          username: dbUsername,
          password: dbPassword,
          database: configService.get<string>(
            'DB_DATABASE',
            'CSDL_SAAS_AI_DICH_THUAT_LONG_TIENG'
          ),
          synchronize: false,
          logging: false,
          options: {
            encrypt: configService.get<string>('DB_ENCRYPT', 'false') === 'true',
            trustServerCertificate: configService.get<string>('DB_TRUST_CERT', 'true') !== 'false',
            enableArithAbort: true,
          },
          extra: {
            pool: {
              max: Number(configService.get<number>('DB_POOL_MAX', 20)),
              min: Number(configService.get<number>('DB_POOL_MIN', 2)),
              idleTimeoutMillis: 30000,
            },
          },
        };
      },
    }),
  ],
  controllers: [
    AuthAndUsersController,
    VideosController,
    StorageController,
    PaymentsController,
    SupportAndMonitoringController,
    DesktopController,
    AdminManagementController,
    TiktokController,
  ],
  providers: [
    SpExecutorService,
    MediaStorageService,
    GoogleMailService,
    GoogleOAuthService,
    SecurityResiliencyService,
    SingleSessionGuard,
    AdminRoleGuard,
    CentralizedExceptionFilter,
    ProgressGateway,
    PayOSPaymentService,
    AiPipelineWorkerService,
  ],
})
export class AppModule {}
