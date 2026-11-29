'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import {
  formatTicketCategory,
  formatTicketPriority,
  formatTicketStatus,
  getBadgeClasses,
} from '@/lib/formatters';
import { Send, MessageSquare, PlusCircle, Loader2 } from 'lucide-react';
import { Button, Input, Label, Select } from '@/components/ui/shadcn';
import { MagicCard } from '@/components/ui/magic-card';
import { ShimmerButton } from '@/components/ui/shimmer-button';

function SupportContent() {
  const searchParams = useSearchParams();
  const initialRef = searchParams.get('ref') || '';
  const { addToast } = useAppStore();

  const [tickets, setTickets] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sortBy, setSortBy] = useState('ngay_tao');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [category, setCategory] = useState('XU_LY_VIDEO');
  const [priority, setPriority] = useState('CAO');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [referenceId, setReferenceId] = useState(initialRef);
  const [submitting, setSubmitting] = useState(false);

  const [selectedTicket, setSelectedTicket] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [replyText, setReplyText] = useState('');

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/support/tickets', {
        params: {
          search,
          status: statusFilter,
          category: categoryFilter,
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
  }, [search, statusFilter, categoryFilter, sortBy, sortOrder, page, pageSize]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  const loadMessages = async (tk: any) => {
    setSelectedTicket(tk);
    try {
      const res = await apiClient.get(`/support/tickets/${tk.ma_ticket}/messages`);
      if (res.data?.success) {
        setMessages(res.data.data || []);
      }
    } catch {
      setMessages([]);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiClient.post('/support/tickets', {
        category,
        priority,
        subject: subject.trim(),
        description: description.trim(),
        referenceId: referenceId.trim() || undefined,
      });
      if (res.data?.success) {
        addToast({
          type: 'success',
          title: `Đã gửi yêu cầu ${res.data.data?.ma_hien_thi_ticket || ''}`,
          description: res.data.message,
        });
        setSubject('');
        setDescription('');
        fetchTickets();
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể gửi yêu cầu hỗ trợ',
        description: err?.response?.data?.message || 'Vui lòng kiểm tra lại thông tin.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    try {
      const res = await apiClient.post(
        `/support/tickets/${selectedTicket.ma_ticket}/messages`,
        {
          messageContent: replyText.trim(),
        }
      );
      if (res.data?.success) {
        setReplyText('');
        loadMessages(selectedTicket);
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể gửi tin nhắn',
        description: err?.response?.data?.message,
      });
    }
  };

  return (
    <StudioLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Trung tâm hỗ trợ kỹ thuật
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Gửi yêu cầu hỗ trợ về chất lượng chuyển ngữ, thanh toán hoặc bảo mật tài khoản.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Cột trái: Biểu mẫu gửi yêu cầu */}
          <form
            onSubmit={handleCreateTicket}
            className="lg:col-span-5 glass-surface rounded-3xl p-6 space-y-4 h-fit"
          >
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <PlusCircle className="w-4 h-4 text-violet-400" />
              Tạo yêu cầu hỗ trợ mới
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="support-cat">Danh mục vấn đề</Label>
                <Select
                  id="support-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="XU_LY_VIDEO">Chất lượng xử lý video</option>
                  <option value="THANH_TOAN_HAN_MUC">Thanh toán & Thời lượng</option>
                  <option value="BAO_MAT_TAI_KHOAN">Tài khoản & Bảo mật</option>
                  <option value="KHAC">Góp ý & Khác</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="support-prio">Mức độ ưu tiên</Label>
                <Select
                  id="support-prio"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="THAP">Thấp</option>
                  <option value="TRUNG_BINH">Trung bình</option>
                  <option value="CAO">Cao</option>
                  <option value="KHAN_CAP">Khẩn cấp</option>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="support-subject">
                Tiêu đề <span className="text-rose-400">*</span>
              </Label>
              <Input
                id="support-subject"
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="VD: Cần kiểm tra lại khẩu hình ở phút thứ 2"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="support-ref">
                Mã tham chiếu dự án hoặc đơn hàng (nếu có)
              </Label>
              <Input
                id="support-ref"
                type="text"
                value={referenceId}
                onChange={(e) => setReferenceId(e.target.value)}
                placeholder="Nhập mã dự án video hoặc mã đơn hàng"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="support-desc">
                Mô tả chi tiết <span className="text-rose-400">*</span>
              </Label>
              <textarea
                id="support-desc"
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả rõ tình trạng gặp phải để đội ngũ kỹ thuật hỗ trợ nhanh nhất..."
                className="flex w-full rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:border-violet-500/50 focus-visible:ring-2 focus-visible:ring-violet-500/20 transition-all backdrop-blur-sm"
              />
            </div>

            <ShimmerButton
              type="submit"
              disabled={submitting}
              className="w-full py-3 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Đang gửi yêu cầu...' : 'Gửi yêu cầu hỗ trợ'}</span>
            </ShimmerButton>
          </form>

          {/* Cột phải: Danh sách yêu cầu & Hội thoại */}
          <div className="lg:col-span-7 space-y-4">
            <DataTableControls
              search={search}
              onSearchChange={setSearch}
              searchPlaceholder="Tìm theo mã yêu cầu hoặc tiêu đề..."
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
                  label: 'Danh mục',
                  value: categoryFilter,
                  onChange: setCategoryFilter,
                  options: [
                    { label: 'Chất lượng video', value: 'XU_LY_VIDEO' },
                    { label: 'Thanh toán & Hạn mức', value: 'THANH_TOAN_HAN_MUC' },
                    { label: 'Tài khoản & Bảo mật', value: 'BAO_MAT_TAI_KHOAN' },
                  ],
                },
              ]}
              sortBy={sortBy}
              onSortByChange={setSortBy}
              sortOptions={[
                { label: 'Ngày gửi', value: 'ngay_tao' },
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
                      <th className="py-3 px-4">Mã số</th>
                      <th className="py-3 px-4">Tiêu đề & Danh mục</th>
                      <th className="py-3 px-4">Ưu tiên</th>
                      <th className="py-3 px-4">Trạng thái</th>
                      <th className="py-3 px-4 text-right">Trao đổi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {loading ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-sm text-zinc-400">
                          <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-violet-400" />
                          Đang tải danh sách yêu cầu...
                        </td>
                      </tr>
                    ) : tickets.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-sm text-zinc-500">
                          Bạn chưa gửi yêu cầu hỗ trợ nào.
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
                              <p className="font-medium text-white">{tk.tieu_de}</p>
                              <p className="text-xs text-zinc-400 mt-0.5">
                                {formatTicketCategory(tk.danh_muc_su_co)}
                              </p>
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs font-medium ${getBadgeClasses(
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
                                onClick={() => loadMessages(tk)}
                                className="px-3.5 py-1.5 rounded-full glass-panel-soft hover:border-white/25 text-xs font-medium text-zinc-200 transition-all"
                              >
                                Chi tiết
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
              <div className="glass-surface border border-violet-400/35 rounded-3xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-violet-400" />
                    Trao đổi: {selectedTicket.ma_hien_thi_ticket} — {selectedTicket.tieu_de}
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getBadgeClasses(
                      formatTicketStatus(selectedTicket.trang_thai_ticket).tone
                    )}`}
                  >
                    {formatTicketStatus(selectedTicket.trang_thai_ticket).label}
                  </span>
                </div>

                {selectedTicket.ghi_chu_giai_quyet && (
                  <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-sm text-emerald-200">
                    <strong>Phản hồi giải quyết:</strong> {selectedTicket.ghi_chu_giai_quyet}
                  </div>
                )}

                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {messages.map((m) => (
                    <div
                      key={m.ma_tin_nhan}
                      className={`p-3.5 rounded-2xl text-sm ${
                        m.vai_tro_nguoi_gui === 'quan_tri_vien'
                          ? 'bg-amber-500/10 border border-amber-400/30 text-amber-100 ml-6'
                          : 'glass-panel-soft text-zinc-200 mr-6'
                      }`}
                    >
                      <div className="flex justify-between items-center text-xs mb-1">
                        <span className="font-semibold">
                          {m.ten_nguoi_gui} (
                          {m.vai_tro_nguoi_gui === 'quan_tri_vien' ? 'Quản trị viên' : 'Bạn'})
                        </span>
                        <span className="text-zinc-500">
                          {new Date(m.ngay_tao).toLocaleTimeString('vi-VN')}
                        </span>
                      </div>
                      <p className="leading-relaxed">{m.noi_dung_tin_nhan}</p>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleSendReply} className="flex gap-2.5">
                  <Input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Nhập nội dung phản hồi thêm..."
                    className="flex-1"
                  />
                  <Button type="submit" variant="violet" className="px-5">
                    Gửi
                  </Button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </StudioLayout>
  );
}

export default function SupportPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#06070d]" />}>
      <SupportContent />
    </Suspense>
  );
}
