'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import { motion } from 'framer-motion';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { BorderBeam, SpotlightGlassCard } from '@/components/ui/motion-primitives';
import { apiClient, WS_BASE_URL } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import {
  Clock,
  CheckCircle2,
  ArrowLeft,
  Loader2,
  Copy,
  Check,
  AlertCircle,
} from 'lucide-react';

const FORBIDDEN_CHECKOUT_QUERY_KEYS = [
  'packageId',
  'ma_goi',
  'amount',
  'price',
  'gia_tien_vnd',
  'quotaMinutes',
  'so_phut_cong_them',
  'so_phut_quy_doi',
];

const REDIRECT_TO_PRICING_ERROR_CODES = new Set([
  'INVALID_CHECKOUT_TOKEN',
  'TAMPERED_CHECKOUT_TOKEN',
  'CORRUPTED_CHECKOUT_TOKEN',
  'ORDER_FORBIDDEN_IDOR',
  'FORBIDDEN_CHECKOUT_URL_PARAM',
  'CHECKOUT_SESSION_EXPIRED',
  'CHECKOUT_SESSION_NOT_FOUND',
  'ORDER_TOKEN_MISMATCH',
]);

interface RealPayOSOrderData {
  orderCode: number;
  checkoutToken: string;
  amount: number;
  packageId: number;
  packageName: string;
  quotaMinutes: number;
  description: string;
  checkoutUrl: string;
  qrCodeString: string;
  qrImageUrl: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  expiresAt: string;
  settled?: boolean;
  newRemainingMinutes?: number;
}

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionTokenParam = (searchParams.get('s') || '').trim();
  const hasForbiddenUrlParam = FORBIDDEN_CHECKOUT_QUERY_KEYS.some((key) =>
    searchParams.has(key)
  );
  const returnOrderCode = Number(
    searchParams.get('orderCode') || searchParams.get('targetOrder') || 0
  );
  const isPayOSReturn =
    searchParams.get('payosReturn') === '1' || searchParams.get('status') === 'PAID';
  const isCancelledReturn =
    searchParams.get('cancelled') === '1' ||
    searchParams.get('cancel') === 'true' ||
    searchParams.get('status') === 'CANCELLED';

  const { refreshProfile, addToast } = useAppStore();

  const [activeToken, setActiveToken] = useState<string>(sessionTokenParam);
  const [orderData, setOrderData] = useState<RealPayOSOrderData | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [paymentCompleted, setPaymentCompleted] = useState(false);
  const [completedInfo, setCompletedInfo] = useState<{
    quotaAdded: number;
    newRemainingMinutes?: number;
    message: string;
  } | null>(null);
  const [redirectCountdown, setRedirectCountdown] = useState(3);
  const [countdown, setCountdown] = useState(900);

  const handledSuccessRef = useRef(false);
  const redirectedPricingRef = useRef(false);
  const renewingRef = useRef(false);
  const socketRef = useRef<Socket | null>(null);

  const redirectToPricingWithAlert = useCallback(
    (title: string, description: string) => {
      if (redirectedPricingRef.current) return;
      redirectedPricingRef.current = true;
      addToast({
        type: 'error',
        title,
        description,
      });
      router.replace('/pricing');
    },
    [addToast, router]
  );

  const handlePaymentSuccess = useCallback(
    async (info: { quotaAdded: number; newRemainingMinutes?: number; message?: string }) => {
      if (handledSuccessRef.current) return;
      handledSuccessRef.current = true;

      setPaymentCompleted(true);
      setCompletedInfo({
        quotaAdded: info.quotaAdded,
        newRemainingMinutes: info.newRemainingMinutes,
        message:
          info.message ||
          `Giao dịch đã được xác nhận và cộng thêm +${info.quotaAdded} phút vào tài khoản của bạn.`,
      });

      await refreshProfile();

      addToast({
        type: 'success',
        title: `Thanh toán thành công (+${info.quotaAdded} phút)`,
        description: 'Thời lượng xử lý video đã được cập nhật vào tài khoản.',
      });
    },
    [addToast, refreshProfile]
  );

  // Sau khi hiển thị kết quả thanh toán thành công -> tự động chuyển về trang chủ
  useEffect(() => {
    if (!paymentCompleted) return;
    setRedirectCountdown(3);

    const timer = setInterval(() => {
      setRedirectCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          router.replace('/');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [paymentCompleted, router]);

  // Tải phiên thanh toán đã khóa cứng bằng chữ ký số HMAC-SHA256 từ máy chủ
  const loadSignedCheckoutSession = useCallback(
    async (tokenToVerify: string) => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await apiClient.get('/payments/checkout-session', {
          params: { s: tokenToVerify },
        });
        if (res.data?.success && res.data?.data) {
          const data: RealPayOSOrderData = res.data.data;
          setOrderData(data);
          setActiveToken(data.checkoutToken);
          if (data.settled) {
            await handlePaymentSuccess({
              quotaAdded: data.quotaMinutes,
              newRemainingMinutes: data.newRemainingMinutes,
            });
          }
        }
      } catch (err: any) {
        setOrderData(null);
        const status = err?.response?.status;
        const errCode = err?.response?.data?.errorCode;
        const serverMsg =
          err?.response?.data?.message ||
          'Phiên thanh toán không hợp lệ hoặc đã hết hạn. Vui lòng chọn lại gói cước.';

        if (
          status === 403 ||
          status === 404 ||
          REDIRECT_TO_PRICING_ERROR_CODES.has(errCode)
        ) {
          redirectToPricingWithAlert('Từ chối phiên thanh toán', serverMsg);
          return;
        }

        setErrorMessage(serverMsg);
      } finally {
        setLoading(false);
      }
    },
    [handlePaymentSuccess, redirectToPricingWithAlert]
  );

  // Tự động cấp mới mã QR khi hết hạn 15 phút (giữ nguyên gói cước đã khóa trong chữ ký Token)
  const renewSignedCheckoutOrder = useCallback(async () => {
    const tokenToRenew = orderData?.checkoutToken || activeToken;
    if (!tokenToRenew || renewingRef.current || handledSuccessRef.current) return;

    renewingRef.current = true;
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.post('/payments/renew-checkout', {
        checkoutToken: tokenToRenew,
      });
      if (res.data?.success && res.data?.data) {
        const newData: RealPayOSOrderData = res.data.data;
        setOrderData(newData);
        setActiveToken(newData.checkoutToken);
        if (newData.settled) {
          await handlePaymentSuccess({
            quotaAdded: newData.quotaMinutes,
            newRemainingMinutes: newData.newRemainingMinutes,
          });
        } else {
          router.replace(`/checkout?s=${encodeURIComponent(newData.checkoutToken)}`);
        }
      }
    } catch (err: any) {
      const errCode = err?.response?.data?.errorCode;
      const serverMsg =
        err?.response?.data?.message ||
        'Phiên thanh toán đã hết hạn. Vui lòng chọn lại gói cước từ Bảng giá.';
      if (err?.response?.status === 403 || REDIRECT_TO_PRICING_ERROR_CODES.has(errCode)) {
        redirectToPricingWithAlert('Phiên thanh toán không hợp lệ', serverMsg);
        return;
      }
      setErrorMessage(serverMsg);
    } finally {
      renewingRef.current = false;
      setLoading(false);
    }
  }, [
    orderData?.checkoutToken,
    activeToken,
    handlePaymentSuccess,
    redirectToPricingWithAlert,
    router,
  ]);

  // Đồng hồ đếm ngược hiệu lực mã QR & tự động tạo mã mới nếu hết hạn 15 phút
  useEffect(() => {
    if (!orderData?.expiresAt || paymentCompleted) return;

    const updateRemaining = () => {
      const diffSec = Math.max(
        0,
        Math.floor((new Date(orderData.expiresAt).getTime() - Date.now()) / 1000)
      );
      setCountdown(diffSec);
      if (diffSec === 0 && !handledSuccessRef.current && !renewingRef.current) {
        renewSignedCheckoutOrder();
      }
    };

    updateRemaining();
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
  }, [orderData?.expiresAt, paymentCompleted, renewSignedCheckoutOrder]);

  // Chặn đứng hành vi sửa URL (?packageId=...) hoặc khởi tạo phiên thanh toán hợp lệ
  useEffect(() => {
    let active = true;

    const initFlow = async () => {
      if (hasForbiddenUrlParam || !sessionTokenParam) {
        // Ghi nhận cảnh báo bảo mật vào Nhật ký kiểm toán (Audit Log) ở Backend
        apiClient
          .get('/payments/checkout-session', {
            params: Object.fromEntries(searchParams.entries()),
          })
          .catch(() => {});

        if (hasForbiddenUrlParam) {
          redirectToPricingWithAlert(
            'Chặn can thiệp tham số URL',
            'Không cho phép truyền hoặc chỉnh sửa tham số gói cước/giá tiền trên URL! Vui lòng chọn gói trực tiếp tại Bảng giá.'
          );
        } else {
          redirectToPricingWithAlert(
            'Liên kết thanh toán không hợp lệ',
            'Vui lòng chọn gói cước cần nạp trực tiếp từ trang Bảng giá.'
          );
        }
        return;
      }

      if (isCancelledReturn) {
        if (returnOrderCode) {
          try {
            await apiClient.post(`/payments/cancel-order/${returnOrderCode}`, {
              checkoutToken: sessionTokenParam,
            });
          } catch {
            // Ignore cancel error
          }
        }
        if (!active) return;
        if (!redirectedPricingRef.current) {
          redirectedPricingRef.current = true;
          addToast({
            type: 'info',
            title: 'Đã hủy phiên thanh toán',
            description: 'Bạn có thể chọn lại gói cước bất kỳ lúc nào tại Bảng giá.',
          });
          router.replace('/pricing');
        }
        return;
      }

      if (isPayOSReturn && returnOrderCode) {
        setLoading(true);
        try {
          const verifyRes = await apiClient.get(
            `/payments/order-status/${returnOrderCode}`,
            { params: { s: sessionTokenParam } }
          );
          const statusData = verifyRes.data?.data;
          if (statusData?.isPaid) {
            await handlePaymentSuccess({
              quotaAdded: statusData.quotaMinutes || 0,
              newRemainingMinutes: statusData.newRemainingMinutes,
              message: statusData.message,
            });
            setLoading(false);
            return;
          }
        } catch {
          // Fallback to loading signed session below
        }
      }

      if (active) {
        await loadSignedCheckoutSession(sessionTokenParam);
      }
    };

    initFlow();
    return () => {
      active = false;
    };
  }, [
    sessionTokenParam,
    hasForbiddenUrlParam,
    searchParams,
    isPayOSReturn,
    isCancelledReturn,
    returnOrderCode,
    loadSignedCheckoutSession,
    handlePaymentSuccess,
    redirectToPricingWithAlert,
    addToast,
    router,
  ]);

  // Nhận kết quả tức thì qua WebSocket (Room riêng biệt bảo vệ bằng Checkout Token)
  useEffect(() => {
    if (!orderData?.orderCode || !orderData?.checkoutToken || paymentCompleted) return;

    const socket = io(WS_BASE_URL, {
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('joinPaymentRoom', { checkoutToken: orderData.checkoutToken });
    });

    socket.on('PAYMENT_STATUS_UPDATE', (payload: any) => {
      if (
        Number(payload?.orderCode) === Number(orderData.orderCode) &&
        payload?.status === 'PAID'
      ) {
        handlePaymentSuccess({
          quotaAdded: payload.quotaAdded || orderData.quotaMinutes,
          newRemainingMinutes: payload.newRemainingMinutes,
          message: payload.message,
        });
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [
    orderData?.orderCode,
    orderData?.checkoutToken,
    orderData?.quotaMinutes,
    paymentCompleted,
    handlePaymentSuccess,
  ]);

  // Đối soát tự động ngầm mỗi 3 giây với API PayOS kèm chữ ký Checkout Token
  useEffect(() => {
    if (
      !orderData?.orderCode ||
      !orderData?.checkoutToken ||
      paymentCompleted ||
      countdown <= 0
    ) {
      return;
    }

    const pollInterval = setInterval(async () => {
      if (handledSuccessRef.current) return;
      try {
        const res = await apiClient.get(`/payments/order-status/${orderData.orderCode}`, {
          params: { s: orderData.checkoutToken },
        });
        const data = res.data?.data;
        if (data?.isPaid) {
          await handlePaymentSuccess({
            quotaAdded: data.quotaMinutes || orderData.quotaMinutes,
            newRemainingMinutes: data.newRemainingMinutes,
            message: data.message,
          });
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời trong lúc chờ chuyển khoản
      }
    }, 3000);

    return () => clearInterval(pollInterval);
  }, [
    orderData?.orderCode,
    orderData?.checkoutToken,
    orderData?.quotaMinutes,
    paymentCompleted,
    countdown,
    handlePaymentSuccess,
  ]);

  const copyToClipboard = (value: string, fieldKey: string) => {
    navigator.clipboard.writeText(value);
    setCopiedField(fieldKey);
    setTimeout(() => setCopiedField(null), 1800);
  };

  return (
    <StudioLayout>
      <div className="max-w-3xl mx-auto space-y-5 py-2">
        {/* Thanh điều hướng phụ tối giản */}
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại bảng giá</span>
          </Link>

          {orderData && !paymentCompleted && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 bg-amber-500/10 border border-amber-500/20 px-3 py-1 rounded-full">
              <Clock className="w-3.5 h-3.5" />
              <span>
                Còn hiệu lực: {String(Math.floor(countdown / 60)).padStart(2, '0')}:
                {String(countdown % 60).padStart(2, '0')}
              </span>
            </span>
          )}
        </div>

        {/* Trạng thái 1: Khi người dùng thanh toán xong, API PayOS trả về -> Hiển thị xác nhận thành công */}
        {paymentCompleted && completedInfo ? (
          <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 280, damping: 24 }}
          className="relative overflow-hidden glass-surface border border-emerald-400/35 rounded-3xl p-8 sm:p-10 text-center space-y-4 shadow-[0_24px_80px_-24px_rgba(16,185,129,0.45)]"
        >
          <BorderBeam />
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-emerald-400" />
            </div>

            <div className="space-y-1.5 max-w-md mx-auto">
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                Thanh toán thành công
              </h1>
              <p className="text-sm text-zinc-300 leading-relaxed">
                {completedInfo.message}
              </p>
              {completedInfo.newRemainingMinutes !== undefined && (
                <p className="text-sm font-semibold text-emerald-400 pt-1">
                  Số dư khả dụng mới: {completedInfo.newRemainingMinutes} phút
                </p>
              )}
            </div>

            <div className="pt-2">
              <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-[#1f2336] text-xs text-zinc-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
                <span>Tự động chuyển trang sau {redirectCountdown} giây...</span>
              </span>
            </div>
          </motion.div>
        ) : errorMessage ? (
          /* Trạng thái lỗi kết nối (gọn gàng, không lộ thông tin kỹ thuật nội bộ) */
          <div className="glass-surface border border-amber-400/30 rounded-3xl p-6 sm:p-8 flex items-start gap-4">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h1 className="text-base font-semibold text-white">
                Chưa thể khởi tạo phiên thanh toán
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">{errorMessage}</p>
            </div>
          </div>
        ) : (
          /* Trạng thái 2: Giao diện quét mã QR & Thông tin chuyển khoản cơ bản (Đã lược bỏ toàn bộ nút rườm rà) */
          <SpotlightGlassCard
            hoverLift={false}
            className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-center"
          >
            <BorderBeam />
            {/* Cột trái: Ảnh mã VietQR */}
            <div className="relative z-10 md:col-span-5 flex flex-col items-center justify-center glass-panel-soft rounded-3xl p-6 space-y-4">
              {loading || !orderData ? (
                <div className="w-52 h-52 flex flex-col items-center justify-center gap-2.5 text-xs text-zinc-400">
                  <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
                  <span>Đang tạo mã QR...</span>
                </div>
              ) : (
                <div className="bg-white p-3.5 rounded-2xl shadow-md shrink-0">
                  <img
                    src={orderData.qrImageUrl}
                    alt="Mã QR thanh toán"
                    className="w-52 h-52 min-w-[13rem] min-h-[13rem] object-contain block select-none"
                  />
                </div>
              )}

              <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Tự động xác nhận khi nhận tiền</span>
              </div>

              <p className="text-xs text-center text-zinc-400 leading-relaxed">
                Mở ứng dụng Ngân hàng bất kỳ và quét mã QR để thanh toán.
              </p>
            </div>

            {/* Cột phải: Thông tin thanh toán cơ bản */}
            <div className="relative z-10 md:col-span-7 space-y-4 min-w-0">
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  Thông tin chuyển khoản
                </h1>
                <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
                  Thời lượng được cộng tự động ngay sau khi giao dịch hoàn tất.
                </p>
              </div>

              {loading || !orderData ? (
                <div className="bg-[#090a0f] border border-[#1f2336] rounded-xl p-5 space-y-3 animate-pulse">
                  <div className="h-4 bg-[#171a29] rounded w-1/2" />
                  <div className="h-4 bg-[#171a29] rounded w-3/4" />
                  <div className="h-4 bg-[#171a29] rounded w-2/3" />
                  <div className="h-4 bg-[#171a29] rounded w-3/5" />
                  <div className="h-6 bg-[#171a29] rounded w-1/2 mt-2" />
                </div>
              ) : (
                <div className="glass-panel-soft rounded-2xl px-4 py-3.5 divide-y divide-white/[0.06] text-sm">
                  <div className="py-2 flex justify-between items-center gap-3">
                    <span className="text-zinc-400">Gói dịch vụ</span>
                    <strong className="text-violet-300 font-semibold text-right">
                      {orderData.packageName} (+{orderData.quotaMinutes} phút)
                    </strong>
                  </div>

                  <div className="py-2 flex justify-between items-center gap-3">
                    <span className="text-zinc-400">Mã đơn hàng</span>
                    <strong className="text-zinc-200 font-medium">#{orderData.orderCode}</strong>
                  </div>

                  <div className="py-2 flex justify-between items-center gap-3">
                    <span className="text-zinc-400">Ngân hàng nhận</span>
                    <strong className="text-zinc-100 font-medium text-right">
                      {orderData.bankName}
                    </strong>
                  </div>

                  <div className="py-2 flex justify-between items-center gap-3">
                    <span className="text-zinc-400">Chủ tài khoản</span>
                    <strong className="text-zinc-100 font-semibold text-right">
                      {orderData.accountName}
                    </strong>
                  </div>

                  <div className="py-2 flex justify-between items-center gap-3">
                    <span className="text-zinc-400">Số tài khoản</span>
                    <div className="inline-flex items-center gap-2">
                      <strong className="text-emerald-300 font-semibold tracking-wide">
                        {orderData.accountNumber}
                      </strong>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(orderData.accountNumber, 'acc')}
                        className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
                        title="Sao chép số tài khoản"
                        aria-label="Sao chép số tài khoản"
                      >
                        {copiedField === 'acc' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="py-2 flex justify-between items-center gap-3">
                    <span className="text-zinc-400">Nội dung CK</span>
                    <div className="inline-flex items-center gap-2">
                      <strong className="text-amber-300 font-semibold tracking-wide">
                        {orderData.description}
                      </strong>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(orderData.description, 'desc')}
                        className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
                        title="Sao chép nội dung chuyển khoản"
                        aria-label="Sao chép nội dung chuyển khoản"
                      >
                        {copiedField === 'desc' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="pt-3 pb-1 flex justify-between items-baseline gap-3">
                    <span className="text-zinc-300 font-medium">Tổng thanh toán</span>
                    <strong className="text-2xl font-bold text-white">
                      {Number(orderData.amount).toLocaleString('vi-VN')} ₫
                    </strong>
                  </div>
                </div>
              )}

              <p className="text-xs text-zinc-500 leading-relaxed">
                Vui lòng giữ nguyên nội dung chuyển khoản để hệ thống tự động đối soát chính xác.
              </p>
            </div>
          </SpotlightGlassCard>
        )}
      </div>
    </StudioLayout>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#06070d]" />}>
      <CheckoutContent />
    </Suspense>
  );
}
