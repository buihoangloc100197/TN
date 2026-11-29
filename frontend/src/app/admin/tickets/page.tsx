'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import {
  formatTicketCategory,
  formatTicketPriority,
  formatTicketStatus,
  getBadgeClasses,
  maskEmail,
} from '@/lib/formatters';
import { MessageSquare, CheckCircle2, Loader2, X } from 'lucide-react';

export default function AdminTicketsPage() {
  const { addToast } = useAppStore();
  const [tickets, setTickets] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [sortBy, setSortBy] = useState('ngay_tao');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [selectedTicket, setSelectedTicket] = useState<any>(null);
  const [newStatus, setNewStatus] = useState('DANG_XU_LY');
  const [resolutionNote, setResolutionNote] = useState('');
  const [replyText, setReplyText] = useState('');
  const [messages, setMessages] = useState<any[]>([]);

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/admin/support/tickets', {
        params: {
          search,
          status: statusFilter,
          priority: priorityFilter,
          sortBy,
          sortOrder,
          page,
          limit: pageSize,
        },
      });
      if (res.data?.success && res.data?.data) {
        setTickets(res.data.data.items || []);
        setTotalRecords(res.data.data.totalRecords || 0);
      }
    } catch {
      // Đã xử lý toàn cục
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, priorityFilter, sortBy, sortOrder, page, pageSize]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  const openTicketModal = async (tk: any) => {
    setSelectedTicket(tk);
    setNewStatus(tk.trang_thai_ticket || 'DANG_XU_LY');
    setResolutionNote(tk.ghi_chu_giai_quyet || '');
    try {
      const res = await apiClient.get(`/support/tickets/${tk.ma_ticket}/messages`);
      setMessages(res.data?.data || []);
    } catch {
      setMessages([]);
    }
  };

  const handleUpdateStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    try {
      const res = await apiClient.put(
        `/admin/support/tickets/${selectedTicket.ma_ticket}/status`,
        {
          status: newStatus,
          resolutionNote,
        }
      );
      if (res.data?.success) {
        if (replyText.trim()) {
          await apiClient.post(
            `/support/tickets/${selectedTicket.ma_ticket}/messages`,
            {
              messageContent: replyText.trim(),
            }
          );
          setReplyText('');
        }
        addToast({
          type: 'success',
          title: 'Đã cập nhật yêu cầu hỗ trợ',
          description: res.data.message,
        });
        setSelectedTicket(null);
        fetchTickets();
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể cập nhật yêu cầu',
        description: err?.response?.data?.message,
      });
    }
  };

  return (
    <StudioLayout requireAdmin={true}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Xử lý yêu cầu hỗ trợ khách hàng
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Tiếp nhận, trao đổi trực tiếp và cập nhật kết quả giải quyết cho từng yêu cầu hỗ trợ.
          </p>
        </div>

        <DataTableControls
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Tìm theo mã yêu cầu, tiêu đề hoặc tên người gửi..."
          filters={[
            {
              label: 'Trạng thái',
              value: statusFilter,
              onChange: setStatusFilter,
              options: [
                { label: 'Mới tiếp nhận', value: 'MO' },
                { label: 'Đang hỗ trợ', value: 'DANG_XU_LY' },
                { label: 'Đã giải quyết', value: 'DA_GIAI_QUYET' },
                { label: 'Đã đóng', value: 'DA_DONG' },
              ],
            },
            {
              label: 'Độ ưu tiên',
              value: priorityFilter,
              onChange: setPriorityFilter,
              options: [
                { label: 'Khẩn cấp', value: 'KHAN_CAP' },
                { label: 'Cao', value: 'CAO' },
                { label: 'Trung bình', value: 'TRUNG_BINH' },
                { label: 'Thấp', value: 'THAP' },
              ],
            },
          ]}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortOptions={[
            { label: 'Thời gian gửi', value: 'ngay_tao' },
            { label: 'Mã yêu cầu', value: 'ma_hien_thi_ticket' },
            { label: 'Mức độ ưu tiên', value: 'muc_do_uu_tien' },
          ]}
          sortOrder={sortOrder}
          onSortOrderChange={setSortOrder}
          page={page}
          pageSize={pageSize}
          totalRecords={totalRecords}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />

        <div className="glass-surface rounded-3xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-white/[0.08] bg-white/[0.03] text-xs font-semibold text-zinc-400">
                  <th className="py-3.5 px-4">Mã số</th>
                  <th className="py-3.5 px-4">Khách hàng</th>
                  <th className="py-3.5 px-4">Tiêu đề & Danh mục</th>
                  <th className="py-3.5 px-4">Ưu tiên</th>
                  <th className="py-3.5 px-4">Trạng thái</th>
                  <th className="py-3.5 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-sm text-zinc-400">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-violet-400" />
                      Đang tải danh sách yêu cầu hỗ trợ...
                    </td>
                  </tr>
                ) : tickets.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-sm text-zinc-500">
                      Không có yêu cầu hỗ trợ nào phù hợp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  tickets.map((tk) => {
                    const st = formatTicketStatus(tk.trang_thai_ticket);
                    const pr = formatTicketPriority(tk.muc_do_uu_tien);
                    return (
                      <tr key={tk.ma_ticket} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3.5 px-4 font-semibold text-violet-300 text-xs">
                          {tk.ma_hien_thi_ticket}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-white">{tk.ten_dang_nhap_nguoi_tao}</p>
                          <p className="text-xs text-zinc-400 mt-0.5">{maskEmail(tk.email_nguoi_tao)}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-white">{tk.tieu_de}</p>
                          <p className="text-xs text-zinc-400 mt-0.5">
                            {formatTicketCategory(tk.danh_muc_su_co)}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getBadgeClasses(
                              pr.tone
                            )}`}
                          >
                            {pr.label}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getBadgeClasses(
                              st.tone
                            )}`}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openTicketModal(tk)}
                            className="px-3.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-xs font-semibold transition-colors"
                          >
                            Phản hồi & Xử lý
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {selectedTicket && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
            <div className="glass-surface border border-white/15 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-amber-400" />
                  Xử lý yêu cầu: {selectedTicket.ma_hien_thi_ticket}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedTicket(null)}
                  className="text-zinc-400 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="text-sm text-zinc-300 glass-panel-soft p-3.5 rounded-2xl leading-relaxed">
                <strong className="text-zinc-100">Mô tả từ khách hàng:</strong>{' '}
                {selectedTicket.noi_dung_chi_tiet}
              </div>

              {messages.length > 0 && (
                <div className="max-h-36 overflow-y-auto space-y-2 pr-1">
                  {messages.map((m) => (
                    <div
                      key={m.ma_tin_nhan}
                      className="p-2.5 rounded-xl glass-panel-soft text-xs text-zinc-300"
                    >
                      <strong className="text-white">{m.ten_nguoi_gui}:</strong>{' '}
                      {m.noi_dung_tin_nhan}
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleUpdateStatus} className="space-y-4 text-sm">
                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Cập nhật trạng thái
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                    className="input-glass px-4 py-2.5 text-white outline-none"
                  >
                    <option value="MO">Mới tiếp nhận</option>
                    <option value="DANG_XU_LY">Đang hỗ trợ</option>
                    <option value="DA_GIAI_QUYET">Đã giải quyết</option>
                    <option value="DA_DONG">Đã đóng</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Kết luận giải quyết
                  </label>
                  <textarea
                    rows={2}
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="VD: Đã kiểm tra và hoàn lại thời lượng cho dự án..."
                    className="input-glass px-4 py-2.5 text-white placeholder-zinc-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Tin nhắn gửi khách hàng
                  </label>
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Nhập tin nhắn trao đổi..."
                    className="input-glass px-4 py-2.5 text-white placeholder-zinc-500 outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedTicket(null)}
                    className="px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 text-sm font-medium transition-colors"
                  >
                    Đóng
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-white text-sm font-semibold transition-all shadow-md shadow-emerald-950/50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Lưu & Gửi phản hồi</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </StudioLayout>
  );
}
