'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { StudioLayout } from '@/components/layout/StudioLayout';
import {
  BorderBeam,
  StaggerItem,
  StaggerList,
} from '@/components/ui/motion-primitives';
import { apiClient } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import { Check, Zap, History, Sparkles, Loader2 } from 'lucide-react';
import { MagicCard } from '@/components/ui/magic-card';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { Badge, Button, Card, Separator } from '@/components/ui/shadcn';

interface ServicePackage {
  ma_goi: number;
  ma_dinh_danh_goi: string;
  ten_goi: string;
  gia_tien_vnd: number;
  so_phut_quy_doi: number;
  mo_ta_chi_tiet: string;
}

const DEFAULT_PACKAGES: ServicePackage[] = [
  {
    ma_goi: 4,
    ma_dinh_danh_goi: 'GOI_TRAI_NGHIEM',
    ten_goi: 'Gói Trải Nghiệm',
    gia_tien_vnd: 10000,
    so_phut_quy_doi: 5,
    mo_ta_chi_tiet: '5 phút trải nghiệm đầy đủ dịch thuật, lồng tiếng và phụ đề AI.',
  },
  {
    ma_goi: 1,
    ma_dinh_danh_goi: 'GOI_KHOI_NGHIEP',
    ten_goi: 'Gói Khởi Đầu',
    gia_tien_vnd: 99000,
    so_phut_quy_doi: 30,
    mo_ta_chi_tiet: 'Phù hợp cho cá nhân trải nghiệm chuyển ngữ các video ngắn.',
  },
  {
    ma_goi: 2,
    ma_dinh_danh_goi: 'GOI_SANG_TAO',
    ten_goi: 'Gói Nhà Sáng Tạo',
    gia_tien_vnd: 299000,
    so_phut_quy_doi: 120,
    mo_ta_chi_tiet: 'Tối ưu cho kênh nội dung đa ngôn ngữ xuất bản đều đặn hàng tuần.',
  },
  {
    ma_goi: 3,
    ma_dinh_danh_goi: 'GOI_CHUYEN_NGHIEP',
    ten_goi: 'Gói Chuyên Nghiệp',
    gia_tien_vnd: 999000,
    so_phut_quy_doi: 500,
    mo_ta_chi_tiet: 'Dành cho đội ngũ sản xuất nội dung lớn cần ưu tiên tốc độ xử lý.',
  },
];

export default function PricingPage() {
  const router = useRouter();
  const { user, addToast } = useAppStore();
  const [packages, setPackages] = useState<ServicePackage[]>(DEFAULT_PACKAGES);
  const [creatingPkgId, setCreatingPkgId] = useState<number | null>(null);

  useEffect(() => {
    apiClient
      .get('/payments/packages')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data.data) && res.data.data.length > 0) {
          setPackages(res.data.data);
        }
      })
      .catch(() => {});
  }, []);

  const handleSelectPackage = async (packageId: number) => {
    if (creatingPkgId !== null) return;
    setCreatingPkgId(packageId);
    try {
      const res = await apiClient.post('/payments/create-checkout', { packageId });
      const checkoutToken = res.data?.data?.checkoutToken;
      if (res.data?.success && checkoutToken) {
        router.push(`/checkout?s=${encodeURIComponent(checkoutToken)}`);
        return;
      }
      addToast({
        type: 'error',
        title: 'Không thể khởi tạo thanh toán',
        description: 'Phản hồi phiên thanh toán không hợp lệ. Vui lòng thử lại.',
      });
      setCreatingPkgId(null);
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể khởi tạo thanh toán',
        description:
          err?.response?.data?.message ||
          'Hiện không thể kết nối tới cổng thanh toán. Vui lòng thử lại sau.',
      });
      setCreatingPkgId(null);
    }
  };

  return (
    <StudioLayout>
      <div className="max-w-5xl mx-auto space-y-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Gói cước & Nạp thời lượng
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Thanh toán nhanh chóng qua mã QR ngân hàng, cộng dồn thời lượng tự động vào tài khoản.
            </p>
          </div>

          <Link href="/billing/history">
            <Button variant="outline" className="rounded-xl bg-[#121420] border-[#23283d] hover:border-violet-500/40">
              <History className="w-4 h-4 text-violet-400" />
              <span>Lịch sử giao dịch</span>
            </Button>
          </Link>
        </div>

        {/* Số dư hiện tại */}
        <MagicCard gradientColor="#7c3aed" gradientOpacity={0.14}>
          <Card className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 border-0 bg-transparent shadow-none">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-500/20 to-cyan-400/15 border border-violet-400/30 flex items-center justify-center shrink-0">
                <Zap className="w-5 h-5 text-violet-300" />
              </div>
              <div>
                <p className="text-xs text-zinc-400 font-medium">Số dư hiện tại của bạn</p>
                <p className="text-xl font-bold text-white mt-0.5 tracking-tight">
                  {user?.so_phut_con_lai ?? 0} phút khả dụng{' '}
                  <span className="text-sm font-normal text-zinc-400">
                    (Tổng đã nạp: {user?.tong_so_phut_da_mua ?? 0} phút)
                  </span>
                </p>
              </div>
            </div>
            <Badge variant="success" className="px-3.5 py-1.5">
              Thời lượng không giới hạn hạn sử dụng
            </Badge>
          </Card>
        </MagicCard>

        {/* 3 gói dịch vụ */}
        <StaggerList className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {packages.map((pkg, idx) => {
            const isPopular = idx === 1;
            return (
              <StaggerItem key={pkg.ma_goi}>
                <MagicCard
                  gradientColor={isPopular ? '#8b5cf6' : '#38bdf8'}
                  gradientOpacity={isPopular ? 0.2 : 0.12}
                  className={`h-full relative p-6 sm:p-7 flex flex-col justify-between ${
                    isPopular ? 'border-violet-400/45 shadow-[0_24px_60px_-24px_rgba(124,58,237,0.45)]' : ''
                  }`}
                >
                  {isPopular && (
                    <>
                      <BorderBeam />
                      <Badge
                        variant="violet"
                        className="absolute top-4 right-5 bg-gradient-to-r from-violet-600 to-indigo-600 text-white border-0 shadow-lg shadow-violet-950/50 px-3 py-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        Được chọn nhiều
                      </Badge>
                    </>
                  )}

                  <div className="space-y-5">
                    <div>
                      <h2 className="text-lg font-bold text-white">{pkg.ten_goi}</h2>
                      <p className="text-sm text-zinc-400 mt-1 leading-relaxed">
                        {pkg.mo_ta_chi_tiet}
                      </p>
                    </div>

                    <Separator />

                    <div>
                      <p className="text-3xl font-bold text-white">
                        {Number(pkg.gia_tien_vnd).toLocaleString('vi-VN')}{' '}
                        <span className="text-base font-medium text-zinc-400">₫</span>
                      </p>
                      <p className="text-sm text-emerald-400 font-medium mt-1">
                        + {pkg.so_phut_quy_doi} phút xử lý video
                      </p>
                    </div>

                    <ul className="space-y-2.5 text-sm text-zinc-300">
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Nhận diện giọng nói tự động</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Dịch thuật ngữ cảnh hơn 40 ngôn ngữ</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Nhân bản giọng nói tự nhiên</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Đồng bộ khẩu hình sắc nét</span>
                      </li>
                    </ul>
                  </div>

                  {isPopular ? (
                    <ShimmerButton
                      type="button"
                      disabled={creatingPkgId !== null}
                      onClick={() => handleSelectPackage(pkg.ma_goi)}
                      className="mt-7 w-full py-3 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {creatingPkgId === pkg.ma_goi ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Đang tạo phiên bảo mật...</span>
                        </>
                      ) : (
                        <span>Chọn gói cước này</span>
                      )}
                    </ShimmerButton>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={creatingPkgId !== null}
                      onClick={() => handleSelectPackage(pkg.ma_goi)}
                      className="mt-7 w-full h-11 rounded-full bg-white/[0.06] hover:bg-violet-500/20 text-zinc-100 border-white/15 hover:border-violet-400/50"
                    >
                      {creatingPkgId === pkg.ma_goi ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Đang tạo phiên bảo mật...</span>
                        </>
                      ) : (
                        <span>Chọn gói cước này</span>
                      )}
                    </Button>
                  )}
                </MagicCard>
              </StaggerItem>
            );
          })}
        </StaggerList>
      </div>
    </StudioLayout>
  );
}
