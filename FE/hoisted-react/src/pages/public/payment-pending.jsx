import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Clock, CreditCard, ShoppingBag, AlertTriangle, ChevronLeft, CheckCircle2, Check, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Seo } from '@/components/seo.jsx';
import { Button } from '@/components/ui/button.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { BankTransferPanel } from '@/components/payment/bank-transfer-panel.jsx';
import { useCart } from '@/store/cart';
import { api, apiMessage } from '@/lib/api';
import { formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';

/* ── Real-time countdown (1s tick) ──────────────────────────────── */
function useCountdown(expiresAt) {
  const [ms, setMs] = useState(() =>
    expiresAt ? new Date(expiresAt).getTime() - Date.now() : null,
  );

  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => setMs(new Date(expiresAt).getTime() - Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  return ms;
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

/** Đơn khác cũng đang chờ trả (giỏ nhiều giảng viên tách thành nhiều đơn). */
function OtherPendingOrders({ currentId }) {
  const { data } = useQuery({
    queryKey: ['my-orders', 'PENDING', 'others'],
    queryFn: () => api.get('/api/orders/me', { params: { status: 'PENDING', limit: 20 } }).then((r) => r.data.orders),
  });
  const others = (data ?? []).filter((o) => String(o.id) !== String(currentId) && !o.transfer_reported_at
    && new Date(o.expires_at).getTime() > Date.now());
  if (!others.length) return null;
  return (
    <section className="card mb-6 p-5 text-left sm:p-6">
      <h2 className="font-display text-[14px] font-semibold text-ink">Bạn còn {others.length} đơn chờ thanh toán</h2>
      <ul className="mt-2 divide-y divide-line">
        {others.map((o) => (
          <li key={o.id}>
            <Link to={`/payment/pending/${o.id}`} className="group flex items-center gap-3 py-2.5 text-[14px]">
              <span className="min-w-0 flex-1 text-ink-2 group-hover:text-accent">{(o.items ?? []).map((i) => i.course_title).join(', ')}</span>
              <span className="shrink-0 font-mono font-semibold tabular-nums text-ink">{formatVND(o.total_amount)}</span>
              <ArrowRight className="h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Page ────────────────────────────────────────────────────────── */
export default function PaymentPendingPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => api.get(`/api/orders/${orderId}`).then((r) => r.data.order),
    staleTime: 0,
    refetchOnWindowFocus: false,
    // Đơn chuyển khoản mở khi giảng viên xác nhận → tự kiểm tra để học viên không phải tải lại trang
    refetchInterval: ({ state }) => (state.data?.status === 'PENDING' && state.data.payee_id ? 15_000 : false),
  });

  // Đã trả tiền (hoặc báo đã chuyển) → bỏ các khóa của đơn này khỏi giỏ, giữ lại khóa của đơn khác
  const removeFromCart = useCart((s) => s.remove);
  const settled = Boolean(data && (data.status === 'PAID' || (data.status === 'PENDING' && data.transfer_reported_at)));
  useEffect(() => {
    if (settled) data.items?.forEach((i) => removeFromCart(i.course_id));
  }, [settled, data, removeFromCart]);

  const transferMutation = useMutation({
    mutationFn: (reported) => api.put(`/api/orders/${orderId}/transfer`, { reported }),
    onSuccess: (_r, reported) => toast.success(reported ? 'Đã báo giảng viên kiểm tra tài khoản' : 'Đã bỏ báo chuyển khoản'),
    onError: (err) => toast.error(apiMessage(err, 'Chưa gửi được báo chuyển khoản. Thử lại sau giây lát.')),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['order', orderId] });
      qc.invalidateQueries({ queryKey: ['my-orders'] });
    },
  });

  const payMutation = useMutation({
    mutationFn: () => api.post(`/api/orders/${orderId}/pay`).then((r) => r.data),
    onSuccess: ({ paymentUrl }) => {
      if (paymentUrl.startsWith('http')) window.location.href = paymentUrl;
      else navigate(paymentUrl);
    },
    onError: (err) => {
      toast.error(apiMessage(err, 'Không mở được cổng ZaloPay. Thử lại sau giây lát.'));
      qc.invalidateQueries({ queryKey: ['order', orderId] });
      qc.invalidateQueries({ queryKey: ['my-orders'] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.post(`/api/orders/${orderId}/cancel`).then((r) => r.data),
    onSuccess: () => {
      toast.success('Đã hủy đơn hàng');
      qc.invalidateQueries({ queryKey: ['order', orderId] });
      qc.invalidateQueries({ queryKey: ['my-orders'] });
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa hủy được đơn hàng. Thử lại sau giây lát.')),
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

  if (isError || !data) {
    const status = error?.response?.status;
    const missing = !isError || status === 404 || status === 403;
    return (
      <StatusScreen
        tone="danger"
        icon={AlertTriangle}
        title={missing ? 'Không tìm thấy đơn hàng' : 'Không tải được đơn hàng'}
        actions={<Link to="/me/orders"><Button variant="ghost">← Đơn hàng của tôi</Button></Link>}
      >
        {missing
          ? 'Đơn hàng không tồn tại hoặc thuộc tài khoản khác. Kiểm tra lại trong "Đơn hàng của tôi".'
          : 'Có thể do mất kết nối hoặc máy chủ đang bận. Tải lại trang sau giây lát — đơn hàng của bạn không bị ảnh hưởng.'}
      </StatusScreen>
    );
  }

  const isPaid = data.status === 'PAID';
  const isCancelled = data.status === 'CANCELLED' || data.status === 'FAILED';
  const isDirect = Boolean(data.payee_id);
  const isReported = data.status === 'PENDING' && Boolean(data.transfer_reported_at);
  const isExpired = data.status === 'PENDING' && !isReported && time.expired;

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
        <div className="mx-auto max-w-xl px-5 pb-16 sm:px-6"><OtherPendingOrders currentId={orderId} /></div>
      </>
    );
  }

  /* ── Cancelled / expired state ── */
  if (isCancelled || isExpired) {
    const failed = data.status === 'FAILED';
    // Đơn cũ không lưu ai hủy (cancelled_by NULL): hạn chưa tới thì chắc chắn không phải do hết hạn
    const cancelledEarly = data.status === 'CANCELLED' && (data.cancelled_by
      ? data.cancelled_by !== 'EXPIRED'
      : data.expires_at && new Date(data.expires_at).getTime() > Date.now());
    return (
      <>
        <Seo title={failed ? 'Thanh toán không thành công — LearningJS' : 'Đơn hàng đã hủy — LearningJS'} />
        <StatusScreen
          tone="danger"
          icon={AlertTriangle}
          title={failed ? 'Thanh toán không thành công' : 'Đơn hàng đã hủy'}
          actions={
            <>
              <Link to="/cart"><Button size="lg">Về giỏ hàng</Button></Link>
              <Link to="/me/orders"><Button size="lg" variant="ghost">← Đơn hàng của tôi</Button></Link>
            </>
          }
        >
          {failed ? (
            <>
              Cổng thanh toán báo giao dịch cho đơn <span className="font-mono font-semibold text-ink">{data.order_code}</span> không
              thành công. Đặt đơn mới từ giỏ hàng; nếu tài khoản vẫn bị trừ tiền, giữ lại mã đơn này để đối soát.
            </>
          ) : cancelledEarly ? (
            <>
              Đơn hàng <span className="font-mono font-semibold text-ink">{data.order_code}</span> đã được hủy trước khi thanh toán.
              Đặt đơn mới từ giỏ hàng nếu bạn vẫn muốn mua.
            </>
          ) : (
            <>
              Đơn hàng <span className="font-mono font-semibold text-ink">{data.order_code}</span> đã bị hủy và không thanh toán
              được nữa (đơn chưa thanh toán sau 24 giờ sẽ tự động hủy). Thêm khóa học vào giỏ để đặt đơn mới.
            </>
          )}
          {data.canReportTransfer && (
            <div className="mt-6 rounded-sm border border-edge bg-bg-1 p-4">
              <p className="text-ink">Bạn đã chuyển khoản cho {data.payee_name} trước khi đơn bị hủy?</p>
              <Button size="sm" variant="ghost" className="mt-3" disabled={transferMutation.isPending}
                onClick={() => {
                  if (window.confirm(`Bạn đã chuyển ${formatVND(data.total_amount)} cho ${data.payee_name}?\n\nĐơn sẽ được mở lại để giảng viên kiểm tra tài khoản.`)) transferMutation.mutate(true);
                }}>
                Tôi đã chuyển khoản cho đơn này
              </Button>
            </div>
          )}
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

        {isReported && (
          <div className="card mb-5 p-5 sm:p-6" role="status">
            <h2 className="font-display text-[16px] font-semibold text-ink">Đang chờ {data.payee_name} xác nhận</h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">
              Bạn báo đã chuyển khoản lúc {new Date(data.transfer_reported_at).toLocaleString('vi-VN')}. Khi giảng viên thấy tiền trong tài khoản,
              khóa học sẽ mở và bạn nhận được thông báo. Nếu sau 24 giờ chưa có xác nhận, quản trị viên sẽ được báo để xử lý.
            </p>
            <p className="mt-2 text-[13px] text-ink-3">Giữ lại ảnh biên lai chuyển khoản để đối chiếu khi cần.</p>
          </div>
        )}

        {!isReported && isDirect && (
          <BankTransferPanel transfer={data.transfer} payeeName={data.payee_name} orderCode={data.order_code} />
        )}
        {!isReported && isDirect && expiryLabel && (
          <p className={cn('mb-5 flex items-center gap-1.5 text-[13px]', urgency ? 'text-danger' : 'text-ink-2')}>
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" /> Chuyển khoản và báo lại trước {expiryLabel}
          </p>
        )}

        {/* ── Countdown board ── */}
        {!isDirect && <div className={cn(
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
        </div>}

        {/* ── Order items ── */}
        <div className="card p-5 sm:p-6 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <ShoppingBag className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="font-display font-semibold text-[14px]">Nội dung đơn hàng</h2>
          </div>
          <div className="space-y-2.5">
            {(data.items ?? []).map((item) => (
              <div key={item.course_id} className="flex items-center justify-between gap-3 text-[14px]">
                <span className="text-ink-2 flex-1 leading-snug">{item.course_title}</span>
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
        {isDirect && (
          <Button
            size="lg"
            variant={isReported ? 'ghost' : 'primary'}
            className="w-full justify-center mb-4"
            disabled={transferMutation.isPending}
            onClick={() => transferMutation.mutate(!isReported)}
          >
            {isReported ? 'Tôi báo nhầm, chưa chuyển khoản' : <><Check className="w-4 h-4" aria-hidden="true" /> Tôi đã chuyển khoản</>}
          </Button>
        )}
        {!isDirect && <Button
          size="lg"
          className="w-full justify-center mb-4 shadow"
          disabled={payMutation.isPending}
          onClick={() => payMutation.mutate()}
        >
          <CreditCard className="w-4 h-4" aria-hidden="true" />
          {payMutation.isPending ? 'Đang chuyển đến ZaloPay…' : 'Thanh toán qua ZaloPay'}
        </Button>}

        {!isReported && <Button
          size="sm"
          variant="quiet"
          className="w-full justify-center mb-4"
          disabled={cancelMutation.isPending}
          onClick={() => {
            if (window.confirm(`Hủy đơn ${data.order_code}?\n\nĐơn này sẽ không thanh toán được nữa, bạn cần đặt đơn mới nếu vẫn muốn mua.`)) cancelMutation.mutate();
          }}
        >
          {cancelMutation.isPending ? 'Đang hủy…' : 'Hủy đơn hàng'}
        </Button>}

        <OtherPendingOrders currentId={orderId} />

        {!isDirect && <p className="flex items-center justify-center gap-1.5 font-mono text-[11px] text-ink-3 text-center">
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          Đơn hàng tự động hủy nếu chưa thanh toán sau 24 giờ
        </p>}
      </div>
    </div>
  );
}
