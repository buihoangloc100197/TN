import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  BadRequestException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { SpExecutorService } from '../../infrastructure/database/sp-executor.service';
import {
  SingleSessionGuard,
  SecurityResiliencyService,
} from '../../infrastructure/security/security.guard';
import {
  PayOSPaymentService,
  PendingCheckoutSession,
} from '../../infrastructure/payment/payos-payment.service';

@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly spExecutor: SpExecutorService,
    private readonly securityService: SecurityResiliencyService,
    private readonly payosService: PayOSPaymentService
  ) {}

  private toCheckoutDto(session: PendingCheckoutSession) {
    return {
      orderCode: session.orderCode,
      checkoutToken: session.checkoutToken,
      amount: session.amount,
      packageId: session.packageId,
      packageName: session.packageName,
      quotaMinutes: session.quotaMinutes,
      description: session.description,
      checkoutUrl: session.checkoutUrl,
      qrCodeString: session.qrCode,
      qrImageUrl: session.qrImageUrl,
      bankName: session.bankName,
      accountNumber: session.accountNumber,
      accountName: session.accountName,
      expiresAt: session.expiresAt,
      settled: session.settled,
      newRemainingMinutes: session.newRemainingMinutes,
    };
  }

  // Kiểm tra trạng thái kết nối thực tế tới cổng thanh toán PayOS (api-merchant.payos.vn)
  @Get('connection-status')
  @UseGuards(SingleSessionGuard)
  async getPayOSConnectionStatus(@Req() req: any) {
    this.securityService.checkRateLimit(`payos_conn:${req.user.ma_nguoi_dung}`, 15, 60);
    const diagnostic = await this.payosService.checkConnection();
    return {
      success: true,
      data: diagnostic,
    };
  }

  // Lấy danh sách gói cước dịch vụ từ bảng goi_dich_vu
  @Get('packages')
  async getServicePackages() {
    const rows = await this.spExecutor.executeSp(`EXEC dbo.sp_lay_danh_sach_goi_dich_vu`);
    return {
      success: true,
      data: rows,
    };
  }

  // PAY-UC-01: Khởi tạo phiên thanh toán có chữ ký HMAC-SHA256 chống chỉnh sửa URL (?packageId=...)
  @Post('create-checkout')
  @UseGuards(SingleSessionGuard)
  async createCheckout(@Body() body: any, @Req() req: any) {
    this.securityService.checkRateLimit(
      `payos_create:${req.user.ma_nguoi_dung}`,
      12,
      60
    );

    await this.payosService.assertNoClientParameterTampering(
      body,
      req.user.ma_nguoi_dung,
      req.ip,
      req.headers['user-agent']
    );

    const forceNew = Boolean(body?.forceNew);
    const idempotencyKey = forceNew
      ? undefined
      : (req.headers['idempotency-key'] as string | undefined);
    const cached = this.securityService.getIdempotentResponse(idempotencyKey);
    if (cached) return cached;

    const rawPackageId = body?.packageId;
    if (rawPackageId === undefined || rawPackageId === null || rawPackageId === '') {
      throw new BadRequestException({
        errorCode: 'MISSING_PACKAGE_ID',
        message: 'Vui lòng chọn gói cước hợp lệ từ trang Bảng giá.',
      });
    }

    const packageId = Number(rawPackageId);
    const session = await this.payosService.createOrReuseCheckoutSession({
      userId: req.user.ma_nguoi_dung,
      packageId,
      forceNew,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    const responsePayload = {
      success: true,
      data: this.toCheckoutDto(session),
    };

    this.securityService.saveIdempotentResponse(idempotencyKey, responsePayload);
    return responsePayload;
  }

  // Tải thông tin phiên thanh toán đã khóa cứng bằng chữ ký số HMAC-SHA256 (?s=...)
  @Get('checkout-session')
  @UseGuards(SingleSessionGuard)
  async getCheckoutSession(@Query() query: any, @Req() req: any) {
    this.securityService.checkRateLimit(
      `payos_session:${req.user.ma_nguoi_dung}`,
      30,
      60
    );

    await this.payosService.assertNoUrlQueryTampering(
      query,
      req.user.ma_nguoi_dung,
      req.ip,
      req.headers['user-agent']
    );

    const session = await this.payosService.getCheckoutSessionByToken({
      token: query?.s,
      userId: req.user.ma_nguoi_dung,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return {
      success: true,
      data: this.toCheckoutDto(session),
    };
  }

  // Đổi mã QR mới an toàn (giữ nguyên gói cước đã khóa trong chữ ký số, không nhận packageId từ client)
  @Post('renew-checkout')
  @UseGuards(SingleSessionGuard)
  async renewCheckout(@Body() body: any, @Req() req: any) {
    this.securityService.checkRateLimit(
      `payos_renew:${req.user.ma_nguoi_dung}`,
      6,
      60
    );

    await this.payosService.assertNoClientParameterTampering(
      body,
      req.user.ma_nguoi_dung,
      req.ip,
      req.headers['user-agent']
    );

    const session = await this.payosService.renewCheckoutByToken({
      token: body?.checkoutToken,
      userId: req.user.ma_nguoi_dung,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return {
      success: true,
      data: this.toCheckoutDto(session),
    };
  }

  // Đối soát trực tiếp trạng thái đơn hàng với máy chủ PayOS (Yêu cầu khớp cả orderCode & chữ ký Token)
  @Get('order-status/:orderCode')
  @UseGuards(SingleSessionGuard)
  async verifyOrderStatus(
    @Param('orderCode') orderCodeParam: string,
    @Query('s') token: string,
    @Req() req: any
  ) {
    this.securityService.checkRateLimit(
      `payos_status:${req.user.ma_nguoi_dung}`,
      45,
      60
    );

    const orderCode = Number(orderCodeParam);
    if (!orderCode || Number.isNaN(orderCode)) {
      throw new BadRequestException({
        errorCode: 'INVALID_ORDER_CODE',
        message: 'Mã đơn hàng không hợp lệ.',
      });
    }

    const statusResult = await this.payosService.verifyOrderStatusFromPayOS({
      orderCode,
      token,
      userId: req.user.ma_nguoi_dung,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return {
      success: true,
      data: statusResult,
    };
  }

  // Hủy liên kết thanh toán PayOS khi chưa chuyển khoản (Yêu cầu khớp chữ ký Token)
  @Post('cancel-order/:orderCode')
  @UseGuards(SingleSessionGuard)
  async cancelOrder(
    @Param('orderCode') orderCodeParam: string,
    @Body() body: any,
    @Query('s') queryToken: string,
    @Req() req: any
  ) {
    this.securityService.checkRateLimit(
      `payos_cancel:${req.user.ma_nguoi_dung}`,
      10,
      60
    );

    const orderCode = Number(orderCodeParam);
    if (!orderCode || Number.isNaN(orderCode)) {
      throw new BadRequestException({
        errorCode: 'INVALID_ORDER_CODE',
        message: 'Mã đơn hàng không hợp lệ.',
      });
    }

    const result = await this.payosService.cancelUnpaidOrder({
      orderCode,
      token: body?.checkoutToken || queryToken,
      userId: req.user.ma_nguoi_dung,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return {
      success: true,
      data: result,
    };
  }

  // PAY-UC-01 (SKILL 5): Xử lý Webhook chính thức từ PayOS — Xác thực chữ ký HMAC-SHA256 & Đảm bảo Idempotency tuyệt đối
  @Post('payos-webhook')
  @HttpCode(HttpStatus.OK)
  async handlePayOSWebhook(@Body() body: any, @Req() req: any) {
    return this.payosService.handleOfficialWebhook(
      body,
      req.ip,
      req.headers['user-agent']
    );
  }

  // Lịch sử giao dịch thanh toán (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
  @Get('transactions')
  @UseGuards(SingleSessionGuard)
  async listTransactions(@Query() query: any, @Req() req: any) {
    const page = Number(query.page) || 1;
    const limit = query.limit !== undefined ? Number(query.limit) : 20;
    const search = query.search || null;
    const status = query.status || null;
    const sortBy = query.sortBy || 'ngay_tao';
    const sortOrder = query.sortOrder === 'ASC' ? 'ASC' : 'DESC';

    const userId =
      req.user.vai_tro === 'quan_tri_vien' && query.all === '1'
        ? null
        : req.user.ma_nguoi_dung;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_giao_dich_thanh_toan
        @ma_nguoi_dung = @0,
        @tu_khoa_tim_kiem = @1,
        @loc_trang_thai = @2,
        @cot_sap_xep = @3,
        @thu_tu_sap_xep = @4,
        @so_trang = @5,
        @so_dong_moi_trang = @6`,
      [userId, search, status, sortBy, sortOrder, page, limit]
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

  // Lịch sử biến động hạn mức Quota (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
  @Get('quota-logs')
  @UseGuards(SingleSessionGuard)
  async listQuotaLogs(@Query() query: any, @Req() req: any) {
    const page = Number(query.page) || 1;
    const limit = query.limit !== undefined ? Number(query.limit) : 20;
    const search = query.search || null;
    const reason = query.reason || null;
    const sortBy = query.sortBy || 'ngay_tao';
    const sortOrder = query.sortOrder === 'ASC' ? 'ASC' : 'DESC';

    const userId =
      req.user.vai_tro === 'quan_tri_vien' && query.all === '1'
        ? null
        : req.user.ma_nguoi_dung;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_bien_dong_han_muc
        @ma_nguoi_dung = @0,
        @tu_khoa_tim_kiem = @1,
        @loc_ly_do = @2,
        @cot_sap_xep = @3,
        @thu_tu_sap_xep = @4,
        @so_trang = @5,
        @so_dong_moi_trang = @6`,
      [userId, search, reason, sortBy, sortOrder, page, limit]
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
}
