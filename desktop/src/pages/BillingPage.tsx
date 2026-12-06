import React, { useEffect, useRef, useState } from 'react';
import {
  App as AntdApp,
  Button,
  Card,
  Col,
  Modal,
  Result,
  Row,
  Spin,
  Statistic,
  Tag,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  CopyOutlined,
  LoadingOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { apiClient } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';

const { Title, Text } = Typography;

interface PricingPackage {
  ma_goi: number;
  ten_goi: string;
  so_phut_cong_them?: number;
  so_phut_quy_doi?: number;
  gia_tien_vnd: number;
  mo_ta?: string;
}

const FALLBACK_PACKAGES: PricingPackage[] = [
  {
    ma_goi: 4,
    ten_goi: 'Gói Trải Nghiệm',
    so_phut_quy_doi: 5,
    gia_tien_vnd: 10000,
    mo_ta: '5 phút trải nghiệm đầy đủ dịch thuật, lồng tiếng và phụ đề AI.',
  },
  {
    ma_goi: 1,
    ten_goi: 'Gói Khởi Nghiệp AI',
    so_phut_quy_doi: 30,
    gia_tien_vnd: 99000,
    mo_ta: 'Phù hợp cho video ngắn TikTok, Reels, Shorts.',
  },
  {
    ma_goi: 2,
    ten_goi: 'Gói Nhà Sáng Tạo',
    so_phut_quy_doi: 120,
    gia_tien_vnd: 299000,
    mo_ta: 'Tiết kiệm nhất cho YouTuber và nhà sáng tạo nội dung.',
  },
  {
    ma_goi: 3,
    ten_goi: 'Gói Studio Chuyên Nghiệp',
    so_phut_quy_doi: 500,
    gia_tien_vnd: 999000,
    mo_ta: 'Dành cho đội nhóm sản xuất video số lượng lớn.',
  },
];

export const BillingPage: React.FC = () => {
  const { message } = AntdApp.useApp();
  const { user, refreshProfile, updateRemainingMinutes } = useAuthStore();

  const [packages, setPackages] = useState<PricingPackage[]>(FALLBACK_PACKAGES);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const buyingLockRef = useRef(false);
  const [qrModal, setQrModal] = useState<{
    open: boolean;
    paid?: boolean;
    qrUrl?: string;
    checkoutToken?: string;
    orderCode?: string | number;
    amount?: number;
    quotaMinutes?: number;
    packageName?: string;
    bankName?: string;
    accountName?: string;
    accountNumber?: string;
    description?: string;
  }>({ open: false });

  const handleCopyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      message.success(`Đã sao chép ${label}`);
    } catch {
      message.warning('Không thể sao chép vào bộ nhớ tạm.');
    }
  };

  useEffect(() => {
    apiClient
      .get('/payments/packages')
      .then((res) => {
        const list = res.data?.data;
        if (Array.isArray(list) && list.length > 0) {
          setPackages(list);
        }
      })
      .catch(() => {});
  }, []);

  // Tự động đối soát trạng thái thanh toán với PayOS mỗi 3.5 giây khi hộp thoại QR đang mở
  useEffect(() => {
    if (!qrModal.open || qrModal.paid || !qrModal.orderCode || !qrModal.checkoutToken) {
      return;
    }

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await apiClient.get(
          `/payments/order-status/${qrModal.orderCode}`,
          { params: { s: qrModal.checkoutToken } }
        );
        const st = res.data?.data;
        const isPaid =
          Boolean(st?.isPaid) ||
          Boolean(st?.settled) ||
          st?.status === 'PAID' ||
          st?.status === 'DA_THANH_TOAN';
        if (!cancelled && isPaid) {
          setQrModal((prev) => ({ ...prev, paid: true }));
          if (typeof st?.newRemainingMinutes === 'number') {
            await updateRemainingMinutes(st.newRemainingMinutes).catch(() => {});
          }
          await refreshProfile().catch(() => {});
          message.success('Thanh toán thành công! Số dư phút đã được cộng tự động.');
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời trong lúc chờ chuyển khoản
      }
    };

    const timer = window.setInterval(poll, 3500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [qrModal.open, qrModal.paid, qrModal.orderCode, qrModal.checkoutToken, refreshProfile, updateRemainingMinutes, message]);

  const handleBuyPackage = async (pkg: PricingPackage) => {
    if (buyingLockRef.current) return;
    buyingLockRef.current = true;
    setLoadingOrder(true);
    try {
      const res = await apiClient.post('/payments/create-checkout', {
        packageId: Number(pkg.ma_goi),
      });
      const data = res.data?.data;
      if (res.data?.success && data) {
        setQrModal({
          open: true,
          paid: false,
          qrUrl: data.qrImageUrl || data.qrCodeUrl,
          checkoutToken: data.checkoutToken,
          orderCode: data.orderCode,
          amount: data.amount || pkg.gia_tien_vnd,
          quotaMinutes: data.quotaMinutes || pkg.so_phut_quy_doi || pkg.so_phut_cong_them,
          packageName: data.packageName || pkg.ten_goi,
          bankName: data.bankName,
          accountName: data.accountName,
          accountNumber: data.accountNumber,
          description: data.description || `ZOREN ${data.orderCode || ''}`.trim(),
        });
      } else {
        message.error(res.data?.message || 'Không thể khởi tạo đơn thanh toán.');
      }
    } catch (err: any) {
      message.error(
        err?.response?.data?.message ||
          'Máy chủ thanh toán chưa sẵn sàng. Vui lòng thử lại sau.'
      );
    } finally {
      buyingLockRef.current = false;
      setLoadingOrder(false);
    }
  };

  const handleRefreshBalance = async () => {
    try {
      await refreshProfile();
      message.success('Đã cập nhật số dư phút mới nhất từ máy chủ.');
    } catch {
      message.error('Không thể làm mới số dư.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <Title level={4} className="!text-white !mb-0.5">
            Nạp phút &amp; Gói cước
          </Title>
          <Text type="secondary" className="text-xs">
            Thanh toán tự động qua VietQR — số dư phút được cộng ngay lập tức vào tài khoản.
          </Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={handleRefreshBalance}>
          Làm mới số dư
        </Button>
      </div>

      <Card className="zoren-card">
        <Statistic
          title="Số dư phút hiện có"
          value={user?.so_phut_con_lai ?? 0}
          suffix="phút"
          prefix={<ThunderboltOutlined className="text-emerald-400" />}
          valueStyle={{ color: '#34d399', fontWeight: 700 }}
        />
      </Card>

      <Spin spinning={loadingOrder}>
        <Row gutter={[16, 16]}>
          {packages.map((pkg, idx) => (
            <Col xs={24} md={8} key={pkg.ma_goi}>
              <Card
                className="zoren-card h-full flex flex-col justify-between"
                title={
                  <div className="flex items-center justify-between">
                    <span>{pkg.ten_goi}</span>
                    {idx === 1 && <Tag color="cyan">Phổ biến</Tag>}
                  </div>
                }
              >
                <div className="space-y-4">
                  <div>
                    <div className="text-3xl font-extrabold text-white">
                      {pkg.gia_tien_vnd.toLocaleString('vi-VN')}₫
                    </div>
                    <Text className="text-cyan-400 font-semibold">
                      +{pkg.so_phut_quy_doi ?? pkg.so_phut_cong_them ?? 0} phút xử lý video
                    </Text>
                  </div>
                  <Text type="secondary" className="block text-xs min-h-[36px]">
                    {pkg.mo_ta || 'Số dư phút không giới hạn thời gian sử dụng.'}
                  </Text>
                  <div className="space-y-1.5 text-xs text-slate-300">
                    <div>
                      <CheckCircleOutlined className="text-emerald-400 mr-2" />
                      Xuất video MP4 &amp; phụ đề .SRT
                    </div>
                    <div>
                      <CheckCircleOutlined className="text-emerald-400 mr-2" />
                      Số dư không hết hạn theo tháng
                    </div>
                  </div>
                  <Button
                    type={idx === 1 ? 'primary' : 'default'}
                    block
                    size="large"
                    icon={<QrcodeOutlined />}
                    onClick={() => handleBuyPackage(pkg)}
                  >
                    Thanh toán VietQR
                  </Button>
                </div>
              </Card>
            </Col>
          ))}
        </Row>
      </Spin>

      <Modal
        open={qrModal.open}
        title={`Thanh toán ${qrModal.packageName || ''}`}
        footer={[
          <Button
            key="close"
            onClick={() => {
              setQrModal({ open: false });
              refreshProfile().catch(() => {});
            }}
          >
            Đóng
          </Button>,
        ]}
        onCancel={() => {
          setQrModal({ open: false });
          refreshProfile().catch(() => {});
        }}
        centered
      >
        {qrModal.paid ? (
          <Result
            status="success"
            title="Thanh toán thành công!"
            subTitle={`Hệ thống đã tự động xác nhận từ ngân hàng và cộng +${qrModal.quotaMinutes || 0} phút vào tài khoản của bạn.`}
          />
        ) : (
          <div className="space-y-4 py-1">
            {qrModal.qrUrl && (
              <div className="text-center">
                <img
                  src={qrModal.qrUrl}
                  alt="Mã VietQR thanh toán"
                  className="w-56 h-56 mx-auto rounded-2xl bg-white p-2 shadow-lg"
                />
              </div>
            )}

            {/* Bảng thông tin chuyển khoản kèm nút sao chép nhanh */}
            <div className="rounded-2xl bg-[#0c111f] border border-slate-800 divide-y divide-slate-800/80 text-xs">
              {qrModal.bankName && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-slate-400">Ngân hàng</span>
                  <span className="font-semibold text-white text-right">{qrModal.bankName}</span>
                </div>
              )}
              {qrModal.accountName && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-slate-400">Chủ tài khoản</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-white">{qrModal.accountName}</span>
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => handleCopyText('chủ tài khoản', qrModal.accountName!)}
                    />
                  </div>
                </div>
              )}
              {qrModal.accountNumber && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-slate-400">Số tài khoản</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-cyan-300">{qrModal.accountNumber}</span>
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => handleCopyText('số tài khoản', qrModal.accountNumber!)}
                    />
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <span className="text-slate-400">Số tiền</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-emerald-400 text-sm">
                    {(qrModal.amount || 0).toLocaleString('vi-VN')}₫
                  </span>
                  <Button
                    type="text"
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => handleCopyText('số tiền', String(qrModal.amount || 0))}
                  />
                </div>
              </div>
              {qrModal.description && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-slate-400">Nội dung CK</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-amber-300">
                      {qrModal.description}
                    </span>
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => handleCopyText('nội dung chuyển khoản', qrModal.description!)}
                    />
                  </div>
                </div>
              )}
              {qrModal.orderCode && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-slate-400">Mã đơn hàng</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-slate-300">#{qrModal.orderCode}</span>
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => handleCopyText('mã đơn hàng', String(qrModal.orderCode))}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="text-center">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-300">
                <LoadingOutlined spin />
                <span>Hệ thống tự động xác nhận ngay khi bạn thanh toán xong</span>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
