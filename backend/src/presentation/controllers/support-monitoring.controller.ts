import {
  Controller,
  ForbiddenException,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SpExecutorService } from '../../infrastructure/database/sp-executor.service';
import {
  SingleSessionGuard,
  AdminRoleGuard,
} from '../../infrastructure/security/security.guard';

@Controller()
@UseGuards(SingleSessionGuard)
export class SupportAndMonitoringController {
  constructor(private readonly spExecutor: SpExecutorService) {}

  private async assertTicketOwnership(ticketId: string, req: any): Promise<void> {
    if (req?.user?.vai_tro === 'quan_tri_vien') return;
    const rows = await this.spExecutor.executeSp(
      `SELECT TOP 1 ma_nguoi_dung FROM dbo.yeu_cau_ho_tro WHERE ma_ticket = @0`,
      [ticketId]
    );
    const ownerId = rows?.[0]?.ma_nguoi_dung;
    if (!ownerId || String(ownerId).toLowerCase() !== String(req.user.ma_nguoi_dung).toLowerCase()) {
      throw new ForbiddenException({
        errorCode: 'TICKET_ACCESS_DENIED',
        message: 'Bạn không có quyền truy cập hoặc gửi tin nhắn vào yêu cầu hỗ trợ này.',
      });
    }
  }

  // SUPP-UC-01: Khách hàng gửi Ticket hỗ trợ mới (sp_tao_yeu_cau_ho_tro)
  @Post('support/tickets')
  async createTicket(@Body() body: any, @Req() req: any) {
    if (req?.user?.vai_tro === 'quan_tri_vien') {
      throw new ForbiddenException({
        errorCode: 'ADMIN_MANAGEMENT_ONLY',
        message: 'Tài khoản Quản trị viên chỉ dùng để xử lý yêu cầu hỗ trợ, không tạo ticket khách hàng.',
      });
    }
    const { category, priority, subject, description, referenceId } = body || {};

    const rows = await this.spExecutor.executeSp(
      `DECLARE @new_tk_id UNIQUEIDENTIFIER;
       DECLARE @new_tk_code NVARCHAR(30);
       EXEC dbo.sp_tao_yeu_cau_ho_tro
         @ma_nguoi_dung = @0,
         @danh_muc_su_co = @1,
         @muc_do_uu_tien = @2,
         @tieu_de = @3,
         @noi_dung_chi_tiet = @4,
         @ma_tham_chieu = @5,
         @ma_ticket_moi = @new_tk_id OUTPUT,
         @ma_hien_thi_moi = @new_tk_code OUTPUT;`,
      [
        req.user.ma_nguoi_dung,
        category || 'XU_LY_VIDEO',
        priority || 'TRUNG_BINH',
        subject || 'Yêu cầu hỗ trợ kỹ thuật',
        description || '',
        referenceId || null,
      ]
    );

    const created = rows?.[0];
    if (created?.ma_ticket && description) {
      await this.spExecutor.executeSp(
        `EXEC dbo.sp_gui_tin_nhan_phan_hoi_ho_tro
          @ma_ticket = @0,
          @ma_nguoi_gui = @1,
          @vai_tro_nguoi_gui = @2,
          @noi_dung_tin_nhan = @3`,
        [created.ma_ticket, req.user.ma_nguoi_dung, req.user.vai_tro, description]
      );
    }

    return {
      success: true,
      message: 'Đã gửi yêu cầu hỗ trợ thành công!',
      data: created,
    };
  }

  // Khách hàng lấy danh sách Ticket của mình (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
  @Get('support/tickets')
  async listCustomerTickets(@Query() query: any, @Req() req: any) {
    const page = Number(query.page) || 1;
    const limit = query.limit !== undefined ? Number(query.limit) : 20;
    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_ticket_ho_tro
        @ma_nguoi_dung = @0,
        @trang_thai = @1,
        @danh_muc = @2,
        @muc_do_uu_tien = @3,
        @tu_khoa_tim_kiem = @4,
        @cot_sap_xep = @5,
        @thu_tu_sap_xep = @6,
        @so_trang = @7,
        @so_dong_moi_trang = @8`,
      [
        req.user.ma_nguoi_dung,
        query.status || null,
        query.category || null,
        query.priority || null,
        query.search || null,
        query.sortBy || 'ngay_tao',
        query.sortOrder === 'ASC' ? 'ASC' : 'DESC',
        page,
        limit,
      ]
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

  // Lấy tin nhắn hội thoại của một Ticket (kiểm tra chặt quyền sở hữu chống IDOR)
  @Get('support/tickets/:ticketId/messages')
  async getTicketMessages(@Param('ticketId') ticketId: string, @Req() req: any) {
    await this.assertTicketOwnership(ticketId, req);
    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_tin_nhan_ticket @ma_ticket = @0`,
      [ticketId]
    );
    return {
      success: true,
      data: rows,
    };
  }

  // Gửi tin nhắn phản hồi trong Ticket (kiểm tra chặt quyền sở hữu chống IDOR)
  @Post('support/tickets/:ticketId/messages')
  async sendTicketMessage(
    @Param('ticketId') ticketId: string,
    @Body() body: any,
    @Req() req: any
  ) {
    await this.assertTicketOwnership(ticketId, req);
    await this.spExecutor.executeSp(
      `EXEC dbo.sp_gui_tin_nhan_phan_hoi_ho_tro
        @ma_ticket = @0,
        @ma_nguoi_gui = @1,
        @vai_tro_nguoi_gui = @2,
        @noi_dung_tin_nhan = @3,
        @duong_dan_dinh_kem = @4`,
      [
        ticketId,
        req.user.ma_nguoi_dung,
        req.user.vai_tro,
        body?.messageContent || '',
        body?.attachmentUrl || null,
      ]
    );

    return {
      success: true,
      message: 'Đã gửi tin nhắn phản hồi thành công!',
    };
  }

  // Quản trị viên: Lấy toàn bộ Ticket (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
  @Get('admin/support/tickets')
  @UseGuards(AdminRoleGuard)
  async adminListTickets(@Query() query: any) {
    const page = Number(query.page) || 1;
    const limit = query.limit !== undefined ? Number(query.limit) : 20;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_ticket_ho_tro
        @ma_nguoi_dung = NULL,
        @trang_thai = @0,
        @danh_muc = @1,
        @muc_do_uu_tien = @2,
        @tu_khoa_tim_kiem = @3,
        @cot_sap_xep = @4,
        @thu_tu_sap_xep = @5,
        @so_trang = @6,
        @so_dong_moi_trang = @7`,
      [
        query.status || null,
        query.category || null,
        query.priority || null,
        query.search || null,
        query.sortBy || 'ngay_tao',
        query.sortOrder === 'ASC' ? 'ASC' : 'DESC',
        page,
        limit,
      ]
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

  // Quản trị viên: Cập nhật trạng thái giải quyết Ticket
  @Put('admin/support/tickets/:ticketId/status')
  @UseGuards(AdminRoleGuard)
  async adminUpdateTicketStatus(
    @Param('ticketId') ticketId: string,
    @Body() body: any,
    @Req() req: any
  ) {
    const { status, resolutionNote } = body || {};
    await this.spExecutor.executeSp(
      `EXEC dbo.sp_quan_tri_cap_nhat_trang_thai_ho_tro
        @ma_ticket = @0,
        @ma_quan_tri_vien = @1,
        @trang_thai_moi = @2,
        @ghi_chu_giai_quyet = @3`,
      [ticketId, req.user.ma_nguoi_dung, status || 'DA_GIAI_QUYET', resolutionNote || null]
    );

    await this.spExecutor.writeAuditLog({
      userId: req.user.ma_nguoi_dung,
      action: 'ADMIN_GIAI_QUYET_TICKET',
      target: `ticket:${ticketId}`,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      result: 'THANH_CONG',
      detail: `Cập nhật trạng thái Ticket sang ${status}`,
    });

    return {
      success: true,
      message: 'Đã cập nhật trạng thái yêu cầu hỗ trợ thành công!',
    };
  }

  // SKILL 13: Quản trị viên tra cứu Audit Logs (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
  @Get('admin/logs/audit')
  @UseGuards(AdminRoleGuard)
  async adminGetAuditLogs(@Query() query: any) {
    const page = Number(query.page) || 1;
    const limit = query.limit !== undefined ? Number(query.limit) : 20;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_nhat_ky_kiem_toan
        @tu_khoa_tim_kiem = @0,
        @loc_hanh_dong = NULL,
        @loc_ket_qua = @1,
        @cot_sap_xep = @2,
        @thu_tu_sap_xep = @3,
        @so_trang = @4,
        @so_dong_moi_trang = @5`,
      [
        query.search || null,
        query.filter || null,
        query.sortBy || 'ngay_tao',
        query.sortOrder === 'ASC' ? 'ASC' : 'DESC',
        page,
        limit,
      ]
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

  // SKILL 9: Quản trị viên tra cứu System Error Logs (Phân trang Tất cả/50/20/10, Sort, Filter, Search)
  @Get('admin/logs/system')
  @UseGuards(AdminRoleGuard)
  async adminGetSystemLogs(@Query() query: any) {
    const page = Number(query.page) || 1;
    const limit = query.limit !== undefined ? Number(query.limit) : 20;

    const rows = await this.spExecutor.executeSp(
      `EXEC dbo.sp_lay_danh_sach_nhat_ky_he_thong
        @tu_khoa_tim_kiem = @0,
        @loc_muc_do = @1,
        @cot_sap_xep = @2,
        @thu_tu_sap_xep = @3,
        @so_trang = @4,
        @so_dong_moi_trang = @5`,
      [
        query.search || null,
        query.filter || null,
        query.sortBy || 'ngay_tao',
        query.sortOrder === 'ASC' ? 'ASC' : 'DESC',
        page,
        limit,
      ]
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
