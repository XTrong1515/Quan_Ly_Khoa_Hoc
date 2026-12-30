import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { Notice } from '@/components/ui/notice.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { api, apiMessage } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { formatVND, paymentLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

const KIND = {
  AFTER_CANCEL:   { label: 'Trả tiền sau khi đơn đã hủy', hint: 'Học viên đã trả tiền nhưng chưa có khóa học.' },
  DUPLICATE:      { label: 'Thu trùng một đơn',           hint: 'Khóa học đã mở, khoản này là lần trả thừa.' },
  CANCELLED_PAID: { label: 'Hủy đơn đã thanh toán',       hint: 'Khóa học đã gỡ khỏi tài khoản học viên.' },
};
const RESOLUTION = { REFUNDED: 'Đã hoàn tiền', REOPENED: 'Đã mở lại khóa học', NO_REFUND: 'Không cần hoàn' };
const fmt = (d) => new Date(d).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

/** Làm mới mọi nơi hiện đơn hàng / việc cần xử lý. */
export function invalidateOrders(qc) {
  for (const key of ['admin-orders', 'admin-order', 'payment-issues', 'cancel-requests', 'admin-work-queue', 'admin-payout-summary']) {
    qc.invalidateQueries({ queryKey: [key] });
  }
}

export function PaymentIssues() {
  const [status, setStatus] = useState('open');
  const [resolving, setResolving] = useState(null);
  const { data, isLoading, isLoadingError: isError, refetch } = useQuery({
    queryKey: ['payment-issues', status],
    queryFn: () => api.get('/api/admin/payment-issues', { params: { status } }).then((r) => r.data.issues),
    ...LIVE,
  });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[60ch] text-[14px] text-ink-2">
          Tiền đã về nhưng không gắn với khóa học nào đang mở. Hoàn tiền trên cổng thanh toán hoặc ngân hàng trước, rồi ghi mã giao dịch ở đây.
        </p>
        <div className="flex gap-1" role="group" aria-label="Lọc theo tình trạng">
          {[['open', 'Chờ xử lý'], ['resolved', 'Đã xử lý']].map(([v, l]) => (
            <button key={v} type="button" aria-pressed={status === v} onClick={() => setStatus(v)}
              className={cn('px-3 py-1.5 rounded-lg text-[12px] font-medium', status === v ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:bg-bg-2')}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {isLoading && <p className="card p-8 text-center text-[13px] text-ink-3">Đang tải…</p>}
      {isError && <QueryError message="Không tải được các khoản cần xử lý." onRetry={refetch} />}
      {data?.length === 0 && (
        <p className="card p-8 text-center text-[13px] text-ink-3">{status === 'open' ? 'Không có khoản tiền nào đang chờ xử lý.' : 'Chưa xử lý khoản nào.'}</p>
      )}
      <ul className="space-y-3">
        {(data ?? []).map((i) => (
          <li key={i.id} className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1 text-[13px]">
              <p className="text-[14px] font-semibold text-ink">{KIND[i.kind].label}</p>
              <p className="mt-0.5 text-ink-2">{KIND[i.kind].hint}</p>
              <p className="mt-2 text-ink">{i.courses}</p>
              <p className="mt-0.5 text-ink-2">{i.userName} · <span className="font-mono text-[12px]">{i.email}</span></p>
              <p className="mt-1 break-all font-mono text-[12px] text-ink-3">
                {i.orderCode} · {paymentLabel(i.provider)} · mã GD {i.transactionId} · {fmt(i.createdAt)}
              </p>
              {i.note && <p className="mt-1 text-[12px] text-ink-2">Ghi chú: {i.note}</p>}
              {i.status === 'RESOLVED' && (
                <p className="mt-2 text-[12px] font-medium text-success">
                  {RESOLUTION[i.resolution]}{i.refundRef && ` · mã GD ${i.refundRef}`} · {i.resolvedBy ?? 'admin'} · {fmt(i.resolvedAt)}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center justify-between gap-4 sm:flex-col sm:items-end">
              <span className="font-mono text-[17px] font-semibold tabular-nums text-ink">{formatVND(i.amount)}</span>
              {i.status === 'OPEN' && <Button size="sm" onClick={() => setResolving(i)}>Xử lý</Button>}
            </div>
          </li>
        ))}
      </ul>
      {resolving && <ResolveDialog issue={resolving} onClose={() => setResolving(null)} />}
    </>
  );
}

const ALL_KINDS = ['AFTER_CANCEL', 'DUPLICATE', 'CANCELLED_PAID'];
const OPTIONS = {
  REOPENED:  { label: 'Mở khóa học cho học viên', desc: 'Giữ khoản tiền đã nhận, đơn chuyển sang "Đã thanh toán".', kinds: ['AFTER_CANCEL'], action: 'Mở khóa học' },
  REFUNDED:  { label: 'Đã hoàn tiền',             desc: 'Bạn đã chuyển lại tiền cho học viên.',                     kinds: ALL_KINDS,        action: 'Lưu hoàn tiền' },
  NO_REFUND: { label: 'Không cần hoàn',           desc: 'Ví dụ: xác nhận nhầm đơn chưa từng nhận tiền.',            kinds: ALL_KINDS,        action: 'Đóng khoản này' },
};

function ResolveDialog({ issue, onClose }) {
  const qc = useQueryClient();
  const titleId = useId();
  const options = Object.entries(OPTIONS).filter(([, o]) => o.kinds.includes(issue.kind));
  const [resolution, setResolution] = useState(options[0][0]);
  const [refundRef, setRefundRef] = useState('');
  const [note, setNote] = useState('');
  const missing = (resolution === 'REFUNDED' && !refundRef.trim()) || (resolution === 'NO_REFUND' && !note.trim());

  const save = useMutation({
    mutationFn: () => api.put(`/api/admin/payment-issues/${issue.id}/resolve`, { resolution, refundRef, note }),
    onSuccess: () => { toast.success(RESOLUTION[resolution]); invalidateOrders(qc); onClose(); },
    onError: () => invalidateOrders(qc),
  });

  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className="max-w-[460px] p-5">
      <h2 id={titleId} className="font-display text-[20px] font-semibold text-ink">Xử lý {formatVND(issue.amount)} của {issue.userName}</h2>
      <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); if (!missing) save.mutate(); }}>
        <fieldset className="space-y-2">
          <legend className="sr-only">Cách xử lý</legend>
          {options.map(([value, o]) => (
            <label key={value} className={cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3', resolution === value ? 'border-accent bg-accent/5' : 'border-edge')}>
              <input type="radio" name="resolution" value={value} checked={resolution === value} onChange={() => setResolution(value)} className="mt-1 accent-accent" />
              <span>
                <span className="block text-[14px] font-medium text-ink">{o.label}</span>
                <span className="text-[12px] text-ink-2">{o.desc}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {resolution === 'REFUNDED' && (
          <div>
            <label htmlFor="refund-ref" className="field-label">Mã giao dịch hoàn tiền *</label>
            <input id="refund-ref" value={refundRef} onChange={(e) => setRefundRef(e.target.value)} maxLength={100} className="field px-3" />
          </div>
        )}
        <div>
          <label htmlFor="issue-note" className="field-label">Ghi chú{resolution === 'NO_REFUND' ? ' *' : ''}</label>
          <input id="issue-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="field px-3" />
        </div>
        {save.isError && <Notice tone="danger" live="alert">{apiMessage(save.error, 'Chưa lưu được. Thử lại sau giây lát.')}</Notice>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>Hủy</Button>
          <Button type="submit" disabled={save.isPending || missing}>{save.isPending ? 'Đang lưu…' : OPTIONS[resolution].action}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Hủy đơn: đơn đã trả tiền phải có lý do, và nói rõ học viên / giảng viên mất gì. */
export function CancelOrderDialog({ order, onClose }) {
  const qc = useQueryClient();
  const titleId = useId();
  const paid = order.status === 'PAID';
  const hasMoney = paid && Number(order.total_amount) > 0;
  const [reason, setReason] = useState('');
  const [refundRef, setRefundRef] = useState('');
  const missing = paid && !reason.trim();

  const cancel = useMutation({
    mutationFn: () => api.put(`/api/admin/orders/${order.id}/cancel`, { reason, refundRef, orderStatus: order.status }).then((r) => r.data),
    onSuccess: ({ refundPending }) => {
      toast.success(refundPending ? 'Đã hủy đơn. Khoản cần hoàn nằm ở tab "Cần xử lý".' : 'Đã hủy đơn hàng');
      invalidateOrders(qc);
      onClose();
    },
    onError: () => invalidateOrders(qc),
  });

  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className="max-w-[460px] p-5">
      <h2 id={titleId} className="font-display text-[20px] font-semibold text-ink">{paid ? 'Hủy đơn đã thanh toán?' : 'Hủy đơn chờ thanh toán?'}</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
        {paid ? (
          <>
            <b className="text-ink">{order.userName}</b> mất quyền vào các khóa học trong đơn{' '}
            <span className="font-mono">{order.order_code}</span>, kèm tiến độ và đánh giá. Phần của giảng viên bị trừ khỏi số dư.
          </>
        ) : (
          <>Học viên không thanh toán đơn <span className="font-mono">{order.order_code}</span> được nữa và phải đặt đơn mới.</>
        )}
      </p>
      <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); if (!missing) cancel.mutate(); }}>
        <div>
          <label htmlFor="cancel-reason" className="field-label">Lý do (học viên sẽ thấy){paid ? ' *' : ''}</label>
          <input id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} className="field px-3" />
        </div>
        {hasMoney && (
          <div>
            <label htmlFor="cancel-refund" className="field-label">Mã giao dịch hoàn {formatVND(order.total_amount)}</label>
            <input id="cancel-refund" value={refundRef} onChange={(e) => setRefundRef(e.target.value)} maxLength={100}
              className="field px-3" aria-describedby="cancel-refund-hint" />
            <p id="cancel-refund-hint" className="mt-1 text-[12px] text-ink-3">Chưa hoàn thì để trống, khoản này sẽ nằm ở tab &quot;Cần xử lý&quot;.</p>
          </div>
        )}
        {cancel.isError && <Notice tone="danger" live="alert">{apiMessage(cancel.error, 'Chưa hủy được đơn hàng. Thử lại sau giây lát.')}</Notice>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={cancel.isPending}>Giữ đơn</Button>
          <Button type="submit" disabled={cancel.isPending || missing} className="bg-danger text-danger-ink">
            {cancel.isPending ? 'Đang hủy…' : paid ? 'Hủy đơn và gỡ khóa học' : 'Hủy đơn'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
