import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Clock, CreditCard, ShoppingBag, AlertTriangle, ChevronLeft, CheckCircle2, Check, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Seo } from '@/components/seo.jsx';
import { Button } from '@/components/ui/button.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { api, apiMessage } from '@/lib/api';
import { formatVND } from '@/lib/format';
import { useCart } from '@/store/cart';
import { PaymentIssueNotes } from '@/components/payment-issue-note.jsx';
import { cn } from '@/lib/utils';
import { askConfirm } from '@/lib/confirm';

/* ── Real-time countdown (1s tick) ──────────────────────────────── */
function useCountdown(expiresAt) {
  // Tính ngay lúc render: nếu giữ số ms trong state thì khung hình đầu sau khi tải đơn còn null
  // → bị coi là hết hạn và chớp màn "Đơn hàng đã hủy".
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!expiresAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  return expiresAt ? new Date(expiresAt).getTime() - now : null;
}

function splitTime(ms) {
  if (ms == null || ms <= 0) return { h: '00', m: '00', s: '00', expired: true };
  const total = Math.floor(ms / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    h: pad(Math.floor(total / 3600)),
    m: pad(Math.floor((total % 3600) / 60)),
    s: pad(total % 60),
    expired: false,
  };
}

/* ── Checkout stepper: Giỏ hàng → Thanh toán → Hoàn tất ─────────── */
function Stepper({ current }) {
  const steps = ['Giỏ hàng', 'Thanh toán', 'Hoàn tất'];
  return (
    <ol className="flex items-center gap-2 mb-8" aria-label="Tiến trình thanh toán">
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={s} className="flex items-center gap-2">
            {i > 0 && <span className={cn('w-8 h-px', done || active ? 'bg-accent' : 'bg-line')} aria-hidden="true" />}
            <span className={cn(
              'flex items-center gap-2 font-mono text-[12px]',
              active ? 'text-accent font-semibold' : done ? 'text-ink-2' : 'text-ink-3',
            )}>
              <span className={cn(
                'w-5 h-5 rounded-full grid place-items-center text-[11px] font-semibold',
                done ? 'bg-success/10 text-success ring-1 ring-inset ring-success/30' : active ? 'bg-accent text-accent-ink' : 'border border-edge',
              )} aria-hidden="true">
                {done ? <Check className="w-3 h-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className="hidden sm:inline">{s}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/* Centered status screen shared by paid / expired states */
function StatusScreen({ tone, icon: Icon, title, children, actions }) {
  return (
    <div className="relative overflow-hidden">
      <div className="relative max-w-xl mx-auto px-6 py-24 text-center">
        <div className={cn(
          'w-20 h-20 rounded-sm border border-edge grid place-items-center mx-auto mb-6 shadow-lg',
          tone === 'success' ? 'bg-success text-success-ink'
            : 'bg-danger text-danger-ink',
        )}>
          <Icon className="w-9 h-9" aria-hidden="true" />
        </div>
        <h1 className="display text-[28px] mb-3">{title}</h1>
        <div className="text-ink-2 text-[14px] leading-relaxed mb-8">{children}</div>
        <div className="flex flex-wrap gap-3 justify-center">{actions}</div>
      </div>
    </div>
  );
}

/* ── Page ────────────────────────────────────────────────────────── */
export default function PaymentPendingPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => api.get(`/api/orders/${orderId}`).then((r) => r.data.order),
    // Cổng thanh toán báo về máy chủ, hoặc học viên trả ở tab / điện thoại khác → trang tự chuyển sang đã thanh toán
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 5_000 : false),
  });

  // Đơn có thể được chốt bởi callback / job chứ không qua trang kết quả → bỏ khóa đã mua khỏi giỏ ở đây nữa
  const removeFromCart = useCart((s) => s.remove);
  useEffect(() => {
    if (data?.status === 'PAID') (data.items ?? []).forEach((i) => removeFromCart(i.course_id));
  }, [data, removeFromCart]);

  const refreshOrder = () => {
    qc.invalidateQueries({ queryKey: ['order', orderId] });
    qc.invalidateQueries({ queryKey: ['my-orders'] });
  };

  // Đã trả ở app / tab ZaloPay nhưng trang không quay về → tự hỏi lại, không bắt trả lần nữa
  const checkMutation = useMutation({
    mutationFn: () => api.post(`/api/orders/${orderId}/check`).then((r) => r.data),
    onSuccess: ({ status }) => {
      if (status === 'PENDING') toast.info('ZaloPay chưa ghi nhận thanh toán cho đơn này. Nếu vừa trả xong, đợi một phút rồi kiểm tra lại.');
      refreshOrder();
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa kiểm tra được giao dịch. Thử lại sau giây lát.')),
  });

  const payMutation = useMutation({
    mutationFn: () => api.post(`/api/orders/${orderId}/pay`).then((r) => r.data),
    onSuccess: ({ paymentUrl }) => {
      if (paymentUrl.startsWith('http')) window.location.href = paymentUrl;
      else navigate(paymentUrl);
    },
    onError: (err) => {
      if (err.response?.data?.code === 'ORDER_ALREADY_PAID') toast.success(err.response.data.message);
      else toast.error(apiMessage(err, 'Không mở được cổng ZaloPay. Thử lại sau giây lát.'));
      refreshOrder();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.post(`/api/orders/${orderId}/cancel`).then((r) => r.data),
    onSuccess: () => { toast.success('Đã hủy đơn hàng'); refreshOrder(); },
    onError: (err) => {
      if (err.response?.data?.code === 'ORDER_ALREADY_PAID') toast.success(err.response.data.message);
      else toast.error(apiMessage(err, 'Chưa hủy được đơn hàng. Thử lại sau giây lát.'));
      refreshOrder();
    },
  });

  const remainingMs = useCountdown(data?.expires_at ?? null);
  const time = splitTime(remainingMs);

  /* ── Loading ── */
  if (isLoading) {
    return (
      <div className="max-w-xl mx-auto px-6 py-20 animate-pulse motion-reduce:animate-none space-y-4" aria-hidden="true">
        <div className="h-4 bg-bg-3 rounded w-1/4" />
        <div className="h-8 bg-bg-3 rounded w-1/2" />
        <div className="h-48 bg-bg-3 rounded-2xl" />
        <div className="h-12 bg-bg-3 rounded-xl" />
      </div>
    );
  }

  if (!data) {
    const status = error?.response?.status;
    const missing = !isError || status === 404 || status === 403;
    return (
      <StatusScreen
        tone="danger"
        icon={AlertTriangle}
        title={missing ? 'Không tìm thấy đơn hàng' : 'Không tải được đơn hàng'}
        actions={
          <>
            {!missing && <Button onClick={() => refetch()}>Thử lại</Button>}
            <Link to="/me/orders"><Button variant="ghost">← Đơn hàng của tôi</Button></Link>
          </>
        }
      >
        {missing
          ? 'Đơn hàng không tồn tại hoặc thuộc tài khoản khác. Kiểm tra lại trong "Đơn hàng của tôi".'
          : 'Có thể do mất kết nối hoặc máy chủ đang bận. Thử lại sau giây lát, đơn hàng của bạn không bị ảnh hưởng.'}
      </StatusScreen>
    );
  }

  const isPaid = data.status === 'PAID';
  const isCancelled = data.status === 'CANCELLED' || data.status === 'FAILED';
  const isExpired = data.status === 'PENDING' && time.expired;

  /* ── Paid state ── */
  if (isPaid) {
    return (
      <>
        <Seo title="Thanh toán thành công — LearningJS" />
        <StatusScreen
          tone="success"
          icon={CheckCircle2}
          title="Thanh toán thành công"
          actions={
            <>
              <Link to="/me"><Button size="lg">Vào học →</Button></Link>
              <Link to="/me/orders"><Button size="lg" variant="ghost">Xem đơn hàng</Button></Link>
            </>
          }
        >
          Đơn hàng <span className="font-mono font-semibold text-ink">{data.order_code}</span> đã được xác nhận.
          Khóa học đã mở trong mục "Khóa học của tôi".
        </StatusScreen>
      </>
    );
  }

  /* ── Cancelled / expired state ── */
  if (isCancelled || isExpired) {
    const failed = data.status === 'FAILED';
    // Tiền đã về cho đơn đã hủy → không mời "đặt đơn mới" khi khoản đó còn đang xử lý
    const moneyPending = (data.issues ?? []).some((i) => i.status === 'OPEN');
    return (
      <>
        <Seo title={failed ? 'Thanh toán không thành công — LearningJS' : 'Đơn hàng đã hủy — LearningJS'} />
        <StatusScreen
          tone="danger"
          icon={AlertTriangle}
          title={failed ? 'Thanh toán không thành công' : 'Đơn hàng đã hủy'}
          actions={
            <>
              {!moneyPending && <Link to="/cart"><Button size="lg">Về giỏ hàng</Button></Link>}
              <Link to="/me/orders"><Button size="lg" variant="ghost">← Đơn hàng của tôi</Button></Link>
            </>
          }
        >
          {failed ? (
            <>
              Cổng thanh toán báo giao dịch cho đơn <span className="font-mono font-semibold text-ink">{data.order_code}</span> không
              thành công. Đặt đơn mới từ giỏ hàng; nếu tài khoản vẫn bị trừ tiền, giữ lại mã đơn này để đối soát.
            </>
          ) : (
            <>
              Đơn hàng <span className="font-mono font-semibold text-ink">{data.order_code}</span> không thanh toán được nữa.
              {data.cancel_reason && <> Lý do: {data.cancel_reason}.</>}
              {!moneyPending && ' Đặt đơn mới từ giỏ hàng nếu bạn vẫn muốn mua.'}
            </>
          )}
          <PaymentIssueNotes issues={data.issues} className="mx-auto mt-4 max-w-[46ch] text-left" />
        </StatusScreen>
      </>
    );
  }

  /* ── Pending state (main) ── */
  const expiryLabel = data.expires_at
    ? new Date(data.expires_at).toLocaleString('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    })
    : null;

  const urgency = remainingMs != null && remainingMs < 3_600_000; // < 1h

  return (
    <div className="relative overflow-hidden">
      <Seo title={`Thanh toán đơn ${data.order_code} — LearningJS`} />
      <div className="absolute inset-x-0 top-0 h-[320px] pointer-events-none" aria-hidden="true">
        <div className="absolute inset-0 bg-grid mask-fade-y" />
      </div>

      <div className="relative max-w-xl mx-auto px-5 sm:px-6 py-10">
        {/* Back */}
        <Link
          to="/me/orders"
          className="inline-flex items-center gap-1 font-mono text-[12px] text-ink-3 hover:text-ink mb-6 transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /> Đơn hàng của tôi
        </Link>

        <Stepper current={1} />

        <h1 className="display text-[28px] sm:text-[32px] mb-2">Hoàn tất thanh toán</h1>
        <div className="flex items-center gap-2.5 mb-8">
          <span className="font-mono text-[13px] text-ink-2">{data.order_code}</span>
          <StatusBadge status={data.status} />
        </div>

        {/* ── Countdown board ── */}
        <div className={cn(
          'card p-6 sm:p-7 mb-5 text-center border transition-colors relative overflow-hidden',
          urgency ? 'border-danger/40' : 'border-accent/30',
        )}>
          <div className="relative">
            <div className="flex items-center justify-center gap-1.5 mb-5">
              <Clock className={cn('w-4 h-4', urgency ? 'text-danger' : 'text-accent')} aria-hidden="true" />
              <p className={cn(
                'font-mono text-[12px] font-semibold uppercase tracking-[0.08em]',
                urgency ? 'text-danger' : 'text-accent',
              )}>
                Thời gian còn lại để thanh toán
              </p>
            </div>

            {/* HH : MM : SS flight-board cells */}
            <div className="flex items-center justify-center gap-2 sm:gap-3 mb-4" role="timer" aria-label={`Còn ${time.h} giờ ${time.m} phút ${time.s} giây`}>
              {[
                { val: time.h, label: 'giờ' },
                { val: time.m, label: 'phút' },
                { val: time.s, label: 'giây' },
              ].map(({ val, label }, i) => (
                <div key={label} className="flex items-center gap-2 sm:gap-3">
                  {i > 0 && (
                    <span className={cn(
                      'text-[28px] font-mono font-semibold leading-none pb-6',
                      urgency ? 'text-danger/60' : 'text-ink-3',
                    )} aria-hidden="true">:</span>
                  )}
                  <div className="flex flex-col items-center gap-2">
                    <div className={cn(
                      'soft w-[72px] sm:w-[84px] py-3.5 rounded-xl border',
                      urgency ? 'border-danger/25' : 'border-edge',
                    )}>
                      <span className={cn(
                        'font-mono font-semibold tracking-tight text-[40px] sm:text-[46px] leading-none tabular-nums',
                        urgency ? 'text-danger' : 'text-ink',
                      )}>{val}</span>
                    </div>
                    <span className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{label}</span>
                  </div>
                </div>
              ))}
            </div>

            {expiryLabel && (
              <p className="font-mono text-[12px] text-ink-3">
                Hết hạn vào <span className="text-ink-2 font-semibold">{expiryLabel}</span>
              </p>
            )}
          </div>
        </div>

        {/* ── Order items ── */}
        <div className="card p-5 sm:p-6 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <ShoppingBag className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="font-display font-semibold text-[14px]">Nội dung đơn hàng</h2>
          </div>
          <div className="space-y-2.5">
            {(data.items ?? []).map((item) => (
              <div key={item.course_id} className="flex items-center justify-between gap-3 text-[14px]">
                <div className="flex-1 leading-snug">
                  <p className="text-ink">{item.course_title}</p>
                  {item.instructor_name && <p className="text-[12px] text-ink-3 mt-0.5">Giảng viên: {item.instructor_name}</p>}
                </div>
                <span className="font-mono font-semibold text-ink shrink-0 tabular-nums">{formatVND(item.price)}</span>
              </div>
            ))}
          </div>
          <div className="border-t border-line mt-4 pt-4 flex justify-between items-end">
            <span className="font-semibold text-[14px]">Tổng cộng</span>
            <span className="font-mono font-semibold tracking-tight text-[26px] text-ink leading-none tabular-nums">
              {formatVND(data.total_amount)}
            </span>
          </div>
        </div>

        {/* ── Actions ── */}
        <Button
          size="lg"
          className="w-full justify-center mb-4 shadow"
          disabled={payMutation.isPending}
          onClick={() => payMutation.mutate()}
        >
          <CreditCard className="w-4 h-4" aria-hidden="true" />
          {payMutation.isPending ? 'Đang chuyển đến ZaloPay…' : 'Thanh toán qua ZaloPay'}
        </Button>

        {data.payment_method === 'ZALOPAY' && (
          <Button size="lg" variant="ghost" className="w-full justify-center mb-4"
            disabled={checkMutation.isPending} onClick={() => checkMutation.mutate()}>
            {checkMutation.isPending ? 'Đang hỏi ZaloPay…' : 'Tôi đã thanh toán, kiểm tra lại'}
          </Button>
        )}

        <Button
          size="sm"
          variant="quiet"
          className="w-full justify-center mb-4"
          disabled={cancelMutation.isPending}
          onClick={async () => {
            if (await askConfirm({
              title: 'Hủy đơn hàng này?',
              body: `Đơn ${data.order_code} sẽ không thanh toán được nữa. Bạn cần đặt đơn mới nếu vẫn muốn mua.`,
              confirmLabel: 'Hủy đơn hàng', cancelLabel: 'Giữ đơn',
            })) cancelMutation.mutate();
          }}
        >
          {cancelMutation.isPending ? 'Đang hủy…' : 'Hủy đơn hàng'}
        </Button>

        <p className="flex items-center justify-center gap-1.5 font-mono text-[11px] text-ink-3 text-center">
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          Đơn hàng tự động hủy nếu chưa thanh toán sau 24 giờ
        </p>
      </div>
    </div>
  );
}
