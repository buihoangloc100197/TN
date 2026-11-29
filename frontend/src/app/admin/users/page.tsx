'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import { maskEmail } from '@/lib/formatters';
import { useAppStore } from '@/store/useAppStore';
import { UserPlus, Edit3, Trash2, ShieldAlert, X, Loader2 } from 'lucide-react';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { Badge, Button } from '@/components/ui/shadcn';

interface AdminUserRow {
  ma_nguoi_dung: string;
  ten_dang_nhap: string;
  email: string;
  ho_ten: string;
  vai_tro: 'khach_hang' | 'quan_tri_vien';
  trang_thai_hoat_dong: boolean;
  dang_co_phien_hoat_dong: number;
  so_phut_quota_hien_co: number;
  ngay_tao: string;
  tong_so_ban_ghi: number;
}

export default function AdminUsersPage() {
  const { addToast } = useAppStore();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('ngay_tao');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'khach_hang' | 'quan_tri_vien'>('khach_hang');
  const [newQuota, setNewQuota] = useState(30);

  const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null);
  const [editRole, setEditRole] = useState<'khach_hang' | 'quan_tri_vien'>('khach_hang');
  const [editActive, setEditActive] = useState(true);
  const [editFullName, setEditFullName] = useState('');
  const [editQuota, setEditQuota] = useState(0);

  const [deletingUser, setDeletingUser] = useState<AdminUserRow | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/admin/users', {
        params: {
          search,
          role: roleFilter,
          status: statusFilter,
          sortBy,
          sortOrder,
          page,
          limit: pageSize,
        },
      });
      if (res.data?.success && res.data?.data) {
        setUsers(res.data.data.items || []);
        setTotalRecords(res.data.data.totalRecords || 0);
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể tải danh sách người dùng',
        description: err?.response?.data?.message || 'Vui lòng kiểm tra kết nối hệ thống.',
      });
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter, sortBy, sortOrder, page, pageSize, addToast]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiClient.post('/admin/users', {
        username: newUsername.trim(),
        email: newEmail.trim(),
        fullName: newFullName.trim(),
        password: newPassword,
        role: newRole,
        initialQuotaMinutes: Number(newQuota) || 0,
      });
      if (res.data?.success) {
        addToast({
          type: 'success',
          title: 'Đã tạo tài khoản mới',
          description: res.data.message,
        });
        setShowCreateModal(false);
        setNewUsername('');
        setNewEmail('');
        setNewFullName('');
        setNewPassword('');
        fetchUsers();
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể tạo tài khoản',
        description: err?.response?.data?.message || 'Vui lòng kiểm tra lại thông tin.',
      });
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    try {
      const res = await apiClient.put(`/admin/users/${editingUser.ma_nguoi_dung}`, {
        role: editRole,
        isActive: editActive,
        fullName: editFullName,
        quotaMinutes: Number(editQuota),
      });
      if (res.data?.success) {
        addToast({
          type: 'success',
          title: 'Đã cập nhật thông tin người dùng',
          description: res.data.message,
        });
        setEditingUser(null);
        fetchUsers();
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể cập nhật',
        description: err?.response?.data?.message,
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    try {
      const res = await apiClient.delete(`/admin/users/${deletingUser.ma_nguoi_dung}`);
      if (res.data?.success) {
        addToast({
          type: 'info',
          title: 'Đã xóa tài khoản',
          description: res.data.message,
        });
        setDeletingUser(null);
        fetchUsers();
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể xóa tài khoản',
        description: err?.response?.data?.message,
      });
    }
  };

  return (
    <StudioLayout requireAdmin={true}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Quản lý người dùng
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Quản trị tài khoản thành viên, phân quyền hệ thống và điều chỉnh thời lượng sử dụng.
            </p>
          </div>

          <ShimmerButton
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="px-5 py-2.5"
          >
            <UserPlus className="w-4 h-4" />
            <span>Thêm người dùng</span>
          </ShimmerButton>
        </div>

        <DataTableControls
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Tìm theo tên đăng nhập, Email hoặc họ tên..."
          filters={[
            {
              label: 'Vai trò',
              value: roleFilter,
              onChange: setRoleFilter,
              options: [
                { label: 'Khách hàng', value: 'khach_hang' },
                { label: 'Quản trị viên', value: 'quan_tri_vien' },
              ],
            },
            {
              label: 'Trạng thái',
              value: statusFilter,
              onChange: setStatusFilter,
              options: [
                { label: 'Đang hoạt động', value: '1' },
                { label: 'Đã khóa', value: '0' },
              ],
            },
          ]}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortOptions={[
            { label: 'Ngày đăng ký', value: 'ngay_tao' },
            { label: 'Tên đăng nhập', value: 'ten_dang_nhap' },
            { label: 'Địa chỉ Email', value: 'email' },
            { label: 'Thời lượng hiện có', value: 'so_phut_quota_hien_co' },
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
                  <th className="py-3.5 px-4">Người dùng</th>
                  <th className="py-3.5 px-4">Địa chỉ Email</th>
                  <th className="py-3.5 px-4">Vai trò</th>
                  <th className="py-3.5 px-4">Trạng thái phiên</th>
                  <th className="py-3.5 px-4">Thời lượng</th>
                  <th className="py-3.5 px-4">Ngày tham gia</th>
                  <th className="py-3.5 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm text-zinc-400">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-violet-400" />
                      Đang tải danh sách người dùng...
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm text-zinc-500">
                      Không tìm thấy người dùng phù hợp.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.ma_nguoi_dung} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-white">{u.ten_dang_nhap}</p>
                        <p className="text-xs text-zinc-400 mt-0.5">{u.ho_ten || '—'}</p>
                      </td>
                      <td className="py-3.5 px-4 text-zinc-300">{maskEmail(u.email)}</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                            u.vai_tro === 'quan_tri_vien'
                              ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                              : 'bg-violet-500/10 text-violet-300 border-violet-500/25'
                          }`}
                        >
                          {u.vai_tro === 'quan_tri_vien' ? 'Quản trị viên' : 'Khách hàng'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              !u.trang_thai_hoat_dong
                                ? 'bg-rose-400'
                                : u.dang_co_phien_hoat_dong
                                ? 'bg-emerald-400'
                                : 'bg-zinc-600'
                            }`}
                          />
                          <span className="text-xs text-zinc-300">
                            {u.trang_thai_hoat_dong
                              ? u.dang_co_phien_hoat_dong
                                ? 'Đang trực tuyến'
                                : 'Ngoại tuyến'
                              : 'Đã khóa'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-emerald-400">
                        {u.so_phut_quota_hien_co} phút
                      </td>
                      <td className="py-3.5 px-4 text-xs text-zinc-400">
                        {u.ngay_tao ? new Date(u.ngay_tao).toLocaleDateString('vi-VN') : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUser(u);
                              setEditRole(u.vai_tro);
                              setEditActive(Boolean(u.trang_thai_hoat_dong));
                              setEditFullName(u.ho_ten || '');
                              setEditQuota(u.so_phut_quota_hien_co || 0);
                            }}
                            className="p-2 rounded-lg bg-[#171a29] hover:bg-violet-500/20 text-zinc-300 hover:text-violet-300 transition-colors"
                            title="Chỉnh sửa thông tin"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingUser(u)}
                            className="p-2 rounded-lg bg-[#171a29] hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300 transition-colors"
                            title="Xóa tài khoản"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Hộp thoại thêm người dùng */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
            <div className="glass-surface border border-white/15 rounded-3xl max-w-md w-full p-6 space-y-5 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">Thêm người dùng mới</h3>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="text-zinc-400 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleCreateUser} className="space-y-4 text-sm">
                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Tên đăng nhập <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="input-glass px-4 py-2.5 text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Địa chỉ Email <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="input-glass px-4 py-2.5 text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Họ và tên
                  </label>
                  <input
                    type="text"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    className="input-glass px-4 py-2.5 text-white outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                      Mật khẩu <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="input-glass px-4 py-2.5 text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                      Số phút khởi tạo
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={newQuota}
                      onChange={(e) => setNewQuota(Number(e.target.value))}
                      className="input-glass px-4 py-2.5 text-white outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Phân quyền vai trò
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as any)}
                    className="input-glass px-4 py-2.5 text-white outline-none"
                  >
                    <option value="khach_hang">Khách hàng</option>
                    <option value="quan_tri_vien">Quản trị viên</option>
                  </select>
                </div>
                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 text-sm font-medium transition-colors"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white text-sm font-semibold transition-all shadow-md shadow-violet-950/50"
                  >
                    Tạo tài khoản
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Hộp thoại chỉnh sửa */}
        {editingUser && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
            <div className="glass-surface border border-white/15 rounded-3xl max-w-md w-full p-6 space-y-5 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">
                  Chỉnh sửa: {editingUser.ten_dang_nhap}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="text-zinc-400 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleUpdateUser} className="space-y-4 text-sm">
                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Họ và tên
                  </label>
                  <input
                    type="text"
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="input-glass px-4 py-2.5 text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Vai trò
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as any)}
                    className="input-glass px-4 py-2.5 text-white outline-none"
                  >
                    <option value="khach_hang">Khách hàng</option>
                    <option value="quan_tri_vien">Quản trị viên</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Thời lượng khả dụng (phút)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editQuota}
                    onChange={(e) => setEditQuota(Number(e.target.value))}
                    className="input-glass px-4 py-2.5 text-white outline-none"
                  />
                </div>
                <div className="flex items-start gap-2.5 pt-1">
                  <input
                    type="checkbox"
                    id="activeCheck"
                    checked={editActive}
                    onChange={(e) => setEditActive(e.target.checked)}
                    className="rounded mt-1"
                  />
                  <label htmlFor="activeCheck" className="text-xs text-zinc-300 leading-relaxed cursor-pointer">
                    Cho phép tài khoản hoạt động (bỏ chọn sẽ khóa tài khoản và đăng xuất ngay lập tức)
                  </label>
                </div>
                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-medium transition-colors"
                  >
                    Đóng
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors"
                  >
                    Lưu thay đổi
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Hộp thoại xác nhận xóa */}
        {deletingUser && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#121420] border border-rose-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3 text-rose-400">
                <ShieldAlert className="w-6 h-6 shrink-0" />
                <h3 className="text-lg font-bold text-white">
                  Xác nhận xóa tài khoản?
                </h3>
              </div>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Bạn có chắc chắn muốn xóa vĩnh viễn tài khoản{' '}
                <strong className="text-white">{deletingUser.ten_dang_nhap}</strong> ({maskEmail(deletingUser.email)})? Toàn bộ dữ liệu liên quan sẽ bị xóa và không thể khôi phục.
              </p>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingUser(null)}
                  className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-medium transition-colors"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors"
                >
                  Xóa vĩnh viễn
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </StudioLayout>
  );
}
