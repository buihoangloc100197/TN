import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SpExecutorService } from '../../infrastructure/database/sp-executor.service';
import {
  AdminRoleGuard,
  SingleSessionGuard,
} from '../../infrastructure/security/security.guard';

@Controller('admin')
@UseGuards(SingleSessionGuard, AdminRoleGuard)
export class AdminManagementController {
  constructor(private readonly spExecutor: SpExecutorService) {}

  // ============================================================================
  // 1. QUẢN LÝ VIDEO ĐÃ TẠO CỦA TẤT CẢ NGƯỜI DÙNG
  // ============================================================================
  @Get('videos')
  async listAllVideos(@Query() query: any) {
    const search = String(query?.search || '').trim();
    const status = String(query?.status || '').trim();
    const page = Math.max(1, Number(query?.page || 1));
    const limit = Number(query?.limit ?? 10);
    const offset = limit > 0 ? (page - 1) * limit : 0;

    const searchLike = search ? `%${search}%` : '';

    const countRows = await this.spExecutor.executeSp(
      `SELECT COUNT(*) AS total
       FROM dbo.du_an_video v
       INNER JOIN dbo.nguoi_dung u ON u.ma_nguoi_dung = v.ma_nguoi_dung
       WHERE (@0 = N'' OR v.tieu_de_video LIKE @0 OR u.ten_dang_nhap LIKE @0 OR u.email LIKE @0)
         AND (@1 = N'' OR v.trang_thai_xu_ly = @1)`,
      [searchLike, status]
    );
    const totalRecords = Number(countRows?.[0]?.total ?? 0);

    const paginationSql =
      limit > 0
        ? `OFFSET @2 ROWS FETCH NEXT @3 ROWS ONLY`
        : ``;

    const items = await this.spExecutor.executeSp(
      `SELECT
         v.ma_video,
         v.tieu_de_video,
         v.thoi_luong_giay,
         v.dinh_dang_tep,
         v.ngon_ngu_nguon,
         v.ngon_ngu_dich,
         v.trang_thai_xu_ly,
         v.phan_tram_tien_do,
         v.thong_bao_loi,
         v.ngay_tao,
         u.ma_nguoi_dung,
         u.ten_dang_nhap,
         u.ho_ten,
         u.email
       FROM dbo.du_an_video v
       INNER JOIN dbo.nguoi_dung u ON u.ma_nguoi_dung = v.ma_nguoi_dung
       WHERE (@0 = N'' OR v.tieu_de_video LIKE @0 OR u.ten_dang_nhap LIKE @0 OR u.email LIKE @0)
         AND (@1 = N'' OR v.trang_thai_xu_ly = @1)
       ORDER BY v.ngay_tao DESC
       ${paginationSql}`,
      limit > 0 ? [searchLike, status, offset, limit] : [searchLike, status]
    );

    const statsRows = await this.spExecutor.executeSp(
      `SELECT
         COUNT(*) AS totalVideos,
         SUM(CASE WHEN trang_thai_xu_ly = N'HOAN_THANH' THEN 1 ELSE 0 END) AS completedVideos,
         SUM(CASE WHEN trang_thai_xu_ly IN (N'THAT_BAI', N'LOI') THEN 1 ELSE 0 END) AS failedVideos,
         ISNULL(SUM(thoi_luong_giay), 0) AS totalDurationSec
       FROM dbo.du_an_video`
    );

    return {
      success: true,
      data: {
        items: items || [],
        totalRecords,
        summary: {
          totalVideos: Number(statsRows?.[0]?.totalVideos ?? 0),
          completedVideos: Number(statsRows?.[0]?.completedVideos ?? 0),
          failedVideos: Number(statsRows?.[0]?.failedVideos ?? 0),
          totalDurationSec: Number(statsRows?.[0]?.totalDurationSec ?? 0),
        },
      },
    };
  }

  @Delete('videos/:videoId')
  async deleteVideoByAdmin(@Param('videoId') videoId: string, @Req() req: any) {
    if (!videoId) {
      throw new BadRequestException({ message: 'Thiếu mã video cần xóa.' });
    }
    await this.spExecutor.executeSp(
      `DELETE FROM dbo.du_an_video WHERE ma_video = @0`,
      [videoId]
    );
    await this.spExecutor.writeAuditLog({
      userId: req.user.ma_nguoi_dung,
      action: 'ADMIN_XOA_VIDEO',
      target: `video:${videoId}`,
      ip: req.ip || '127.0.0.1',
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Quản trị viên đã xóa dự án video ${videoId}`,
    });
    return { success: true, message: 'Đã xóa video khỏi hệ thống.' };
  }

  // ============================================================================
  // 2. QUẢN LÝ DOANH THU / SỐ TIỀN ĐÃ NẠP THEO NGÀY - QUÝ - NĂM
  // ============================================================================
  @Get('revenue')
  async getRevenueReport(@Query() query: any) {
    const period = ['day', 'quarter', 'year'].includes(String(query?.period))
      ? String(query.period)
      : 'day';
    const year = Number(query?.year || new Date().getFullYear());
    const quarter = Math.min(4, Math.max(1, Number(query?.quarter || Math.ceil((new Date().getMonth() + 1) / 3))));
    const dateStr = String(query?.date || '').trim(); // YYYY-MM-DD (optional)
    const search = String(query?.search || '').trim();
    const page = Math.max(1, Number(query?.page || 1));
    const limit = Number(query?.limit ?? 10);
    const offset = limit > 0 ? (page - 1) * limit : 0;
    const searchLike = search ? `%${search}%` : '';

    let timeFilterSql = `YEAR(ISNULL(gd.thoi_gian_thanh_toan, gd.ngay_tao)) = @1`;
    const baseParams: any[] = [searchLike, year];

    if (period === 'day' && dateStr) {
      timeFilterSql = `CONVERT(VARCHAR(10), ISNULL(gd.thoi_gian_thanh_toan, gd.ngay_tao), 23) = @1`;
      baseParams[1] = dateStr;
    } else if (period === 'quarter') {
      timeFilterSql = `YEAR(ISNULL(gd.thoi_gian_thanh_toan, gd.ngay_tao)) = @1 AND DATEPART(QUARTER, ISNULL(gd.thoi_gian_thanh_toan, gd.ngay_tao)) = @2`;
      baseParams.push(quarter);
    }

    const summaryRows = await this.spExecutor.executeSp(
      `SELECT
         ISNULL(SUM(CASE WHEN gd.trang_thai_thanh_toan IN (N'DA_THANH_TOAN', N'THANH_CONG', N'PAID') THEN gd.so_tien ELSE 0 END), 0) AS totalRevenueVnd,
         SUM(CASE WHEN gd.trang_thai_thanh_toan IN (N'DA_THANH_TOAN', N'THANH_CONG', N'PAID') THEN 1 ELSE 0 END) AS totalOrders,
         ISNULL(SUM(CASE WHEN gd.trang_thai_thanh_toan IN (N'DA_THANH_TOAN', N'THANH_CONG', N'PAID') THEN gd.so_phut_cong_them ELSE 0 END), 0) AS totalMinutesSold,
         COUNT(*) AS allRecords
       FROM dbo.giao_dich_thanh_toan gd
       INNER JOIN dbo.nguoi_dung u ON u.ma_nguoi_dung = gd.ma_nguoi_dung
       WHERE (${timeFilterSql})
         AND (@0 = N'' OR u.ten_dang_nhap LIKE @0 OR u.email LIKE @0 OR CAST(gd.ma_don_hang AS NVARCHAR(100)) LIKE @0)`,
      baseParams
    );

    const totalRevenueVnd = Number(summaryRows?.[0]?.totalRevenueVnd ?? 0);
    const totalOrders = Number(summaryRows?.[0]?.totalOrders ?? 0);
    const totalMinutesSold = Number(summaryRows?.[0]?.totalMinutesSold ?? 0);
    const totalRecords = Number(summaryRows?.[0]?.allRecords ?? 0);
    const avgOrderVnd = totalOrders > 0 ? Math.round(totalRevenueVnd / totalOrders) : 0;

    // Biểu đồ tổng hợp theo Ngày / Quý / Năm
    let chartRows: any[] = [];
    if (period === 'year') {
      chartRows = await this.spExecutor.executeSp(
        `SELECT
           CAST(YEAR(ISNULL(thoi_gian_thanh_toan, ngay_tao)) AS NVARCHAR(10)) AS label,
           ISNULL(SUM(so_tien), 0) AS amount,
           COUNT(*) AS orders
         FROM dbo.giao_dich_thanh_toan
         WHERE trang_thai_thanh_toan IN (N'DA_THANH_TOAN', N'THANH_CONG', N'PAID')
         GROUP BY YEAR(ISNULL(thoi_gian_thanh_toan, ngay_tao))
         ORDER BY label ASC`
      );
    } else if (period === 'quarter') {
      chartRows = await this.spExecutor.executeSp(
        `SELECT
           CONCAT(N'Q', DATEPART(QUARTER, ISNULL(thoi_gian_thanh_toan, ngay_tao)), N'/', YEAR(ISNULL(thoi_gian_thanh_toan, ngay_tao))) AS label,
           DATEPART(QUARTER, ISNULL(thoi_gian_thanh_toan, ngay_tao)) AS sortKey,
           ISNULL(SUM(so_tien), 0) AS amount,
           COUNT(*) AS orders
         FROM dbo.giao_dich_thanh_toan
         WHERE trang_thai_thanh_toan IN (N'DA_THANH_TOAN', N'THANH_CONG', N'PAID')
           AND YEAR(ISNULL(thoi_gian_thanh_toan, ngay_tao)) = @0
         GROUP BY DATEPART(QUARTER, ISNULL(thoi_gian_thanh_toan, ngay_tao)), YEAR(ISNULL(thoi_gian_thanh_toan, ngay_tao))
         ORDER BY sortKey ASC`,
        [year]
      );
    } else {
      chartRows = await this.spExecutor.executeSp(
        `SELECT TOP 14
           CONVERT(VARCHAR(10), ISNULL(thoi_gian_thanh_toan, ngay_tao), 23) AS label,
           ISNULL(SUM(so_tien), 0) AS amount,
           COUNT(*) AS orders
         FROM dbo.giao_dich_thanh_toan
         WHERE trang_thai_thanh_toan IN (N'DA_THANH_TOAN', N'THANH_CONG', N'PAID')
         GROUP BY CONVERT(VARCHAR(10), ISNULL(thoi_gian_thanh_toan, ngay_tao), 23)
         ORDER BY label DESC`
      );
      chartRows = (chartRows || []).reverse();
    }

    const offsetIdx = baseParams.length;
    const paginationSql =
      limit > 0
        ? `OFFSET @${offsetIdx} ROWS FETCH NEXT @${offsetIdx + 1} ROWS ONLY`
        : '';
    const itemParams = limit > 0 ? [...baseParams, offset, limit] : baseParams;

    const items = await this.spExecutor.executeSp(
      `SELECT
         gd.ma_giao_dich,
         gd.ma_don_hang,
         gd.so_tien,
         gd.so_phut_cong_them,
         gd.phuong_thuc_thanh_toan,
         gd.trang_thai_thanh_toan,
         ISNULL(gd.thoi_gian_thanh_toan, gd.ngay_tao) AS thoi_gian_giao_dich,
         u.ten_dang_nhap,
         u.ho_ten,
         u.email,
         ISNULL(g.ten_goi, N'Nạp gói phút') AS ten_goi
       FROM dbo.giao_dich_thanh_toan gd
       INNER JOIN dbo.nguoi_dung u ON u.ma_nguoi_dung = gd.ma_nguoi_dung
       LEFT JOIN dbo.goi_dich_vu g ON g.ma_goi = gd.ma_goi
       WHERE (${timeFilterSql})
         AND (@0 = N'' OR u.ten_dang_nhap LIKE @0 OR u.email LIKE @0 OR CAST(gd.ma_don_hang AS NVARCHAR(100)) LIKE @0)
       ORDER BY ISNULL(gd.thoi_gian_thanh_toan, gd.ngay_tao) DESC
       ${paginationSql}`,
      itemParams
    );

    return {
      success: true,
      data: {
        period,
        year,
        quarter,
        date: dateStr,
        summary: {
          totalRevenueVnd,
          totalOrders,
          totalMinutesSold,
          avgOrderVnd,
        },
        chartSeries: (chartRows || []).map((c: any) => ({
          label: String(c.label),
          amount: Number(c.amount ?? 0),
          orders: Number(c.orders ?? 0),
        })),
        items: items || [],
        totalRecords,
      },
    };
  }

  // ============================================================================
  // 3. QUẢN LÝ HOÀN TRẢ CREDIT (PHÚT) DO SỰ CỐ
  // ============================================================================
  @Get('refunds')
  async listCreditRefunds(@Query() query: any) {
    const search = String(query?.search || '').trim();
    const page = Math.max(1, Number(query?.page || 1));
    const limit = Number(query?.limit ?? 10);
    const offset = limit > 0 ? (page - 1) * limit : 0;
    const searchLike = search ? `%${search}%` : '';

    const refundCondition = `
      nb.so_phut_thay_doi > 0
      AND (
        nb.ly_do_thay_doi LIKE N'%HOAN_TRA%'
        OR nb.ly_do_thay_doi LIKE N'%hoàn%'
        OR nb.ly_do_thay_doi LIKE N'%sự cố%'
        OR nb.ly_do_thay_doi LIKE N'%REFUND%'
      )
    `;

    const summaryRows = await this.spExecutor.executeSp(
      `SELECT
         COUNT(*) AS totalRefundCount,
         ISNULL(SUM(nb.so_phut_thay_doi), 0) AS totalMinutesRefunded,
         SUM(CASE WHEN MONTH(nb.ngay_tao) = MONTH(GETDATE()) AND YEAR(nb.ngay_tao) = YEAR(GETDATE()) THEN 1 ELSE 0 END) AS refundsThisMonth
       FROM dbo.nhat_ky_bien_dong_han_muc nb
       INNER JOIN dbo.nguoi_dung u ON u.ma_nguoi_dung = nb.ma_nguoi_dung
       WHERE ${refundCondition}
         AND (@0 = N'' OR u.ten_dang_nhap LIKE @0 OR u.email LIKE @0 OR nb.ly_do_thay_doi LIKE @0)`,
      [searchLike]
    );

    const totalRecords = Number(summaryRows?.[0]?.totalRefundCount ?? 0);
    const paginationSql =
      limit > 0 ? `OFFSET @1 ROWS FETCH NEXT @2 ROWS ONLY` : '';

    const items = await this.spExecutor.executeSp(
      `SELECT
         nb.ma_nhat_ky,
         nb.ma_nguoi_dung,
         nb.so_phut_thay_doi,
         nb.so_du_truoc_khi_doi,
         nb.so_du_sau_khi_doi,
         nb.ly_do_thay_doi,
         nb.ma_tham_chieu,
         nb.ngay_tao,
         u.ten_dang_nhap,
         u.ho_ten,
         u.email
       FROM dbo.nhat_ky_bien_dong_han_muc nb
       INNER JOIN dbo.nguoi_dung u ON u.ma_nguoi_dung = nb.ma_nguoi_dung
       WHERE ${refundCondition}
         AND (@0 = N'' OR u.ten_dang_nhap LIKE @0 OR u.email LIKE @0 OR nb.ly_do_thay_doi LIKE @0)
       ORDER BY nb.ngay_tao DESC
       ${paginationSql}`,
      limit > 0 ? [searchLike, offset, limit] : [searchLike]
    );

    return {
      success: true,
      data: {
        summary: {
          totalRefundCount: totalRecords,
          totalMinutesRefunded: Number(summaryRows?.[0]?.totalMinutesRefunded ?? 0),
          refundsThisMonth: Number(summaryRows?.[0]?.refundsThisMonth ?? 0),
        },
        items: items || [],
        totalRecords,
      },
    };
  }

  @Post('refunds')
  @HttpCode(HttpStatus.OK)
  async createCreditRefund(@Body() body: any, @Req() req: any) {
    const userId = String(body?.userId || '').trim();
    const minutes = Math.round(Number(body?.minutes || 0));
    const reason = String(body?.reason || '').trim();
    const referenceCode = String(body?.referenceCode || '').trim() || `INCIDENT_${Date.now()}`;

    if (!userId || minutes <= 0 || minutes > 10000) {
      throw new BadRequestException({
        message: 'Vui lòng chọn tài khoản và nhập số credit (phút) hoàn trả hợp lệ (1 – 10.000).',
      });
    }
    if (!reason) {
      throw new BadRequestException({
        message: 'Vui lòng nhập lý do hoàn trả credit do sự cố.',
      });
    }

    const quotaRows = await this.spExecutor.executeSp(
      `SELECT so_phut_con_lai FROM dbo.han_muc_nguoi_dung WHERE ma_nguoi_dung = @0`,
      [userId]
    );
    if (!quotaRows || quotaRows.length === 0) {
      throw new BadRequestException({ message: 'Không tìm thấy ví hạn mức của tài khoản này.' });
    }

    const beforeBalance = Number(quotaRows[0].so_phut_con_lai ?? 0);
    const afterBalance = beforeBalance + minutes;
    const fullReason = `HOAN_TRA_SU_CO: ${reason}`;

    await this.spExecutor.executeSp(
      `UPDATE dbo.han_muc_nguoi_dung
       SET so_phut_con_lai = @0, ngay_cap_nhat = GETDATE()
       WHERE ma_nguoi_dung = @1`,
      [afterBalance, userId]
    );

    await this.spExecutor.executeSp(
      `INSERT INTO dbo.nhat_ky_bien_dong_han_muc
         (ma_nguoi_dung, so_phut_thay_doi, so_du_truoc_khi_doi, so_du_sau_khi_doi, ly_do_thay_doi, ma_tham_chieu)
       VALUES (@0, @1, @2, @3, @4, @5)`,
      [userId, minutes, beforeBalance, afterBalance, fullReason, referenceCode]
    );

    await this.spExecutor.writeAuditLog({
      userId: req.user.ma_nguoi_dung,
      action: 'HOAN_TRA_CREDIT_SU_CO',
      target: `user:${userId}`,
      ip: req.ip || '127.0.0.1',
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Hoàn trả +${minutes} phút (${beforeBalance} -> ${afterBalance}). Lý do: ${reason}`,
    });

    return {
      success: true,
      message: `Đã hoàn trả +${minutes} phút vào tài khoản thành công.`,
      data: { beforeBalance, afterBalance, minutes },
    };
  }
}
