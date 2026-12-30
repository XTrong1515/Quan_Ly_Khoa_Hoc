import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog, confirmDiscard } from '@/components/ui/dialog.jsx';
import { Notice } from '@/components/ui/notice.jsx';
import { api, apiMessage } from '@/lib/api';
import { askConfirm } from '@/lib/confirm';
import { formatVND, timeAgo } from '@/lib/format';
import { CANCEL_REASONS, isCancelPending } from '@/lib/order-cancel';
import { cn } from '@/lib/utils';

/** Học viên gửi yêu cầu hủy đơn cho quản trị viên. onDone: đơn đã đổi, tải lại. */
export function CancelRequestDialog({ order, onClose, onDone }) {
  const titleId = useId();
  const paid = order.status === 'PAID';
  const reasons = CANCEL_REASONS.filter((r) => r.paid === undefined || r.paid === paid);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const problem = !reason ? 'Chọn lý do hủy đơn.' : reason === 'OTHER' && !note.trim() ? 'Viết rõ lý do để quản trị viên xem xét.' : null;

  const send = useMutation({
    mutationFn: () => api.post(`/api/orders/${order.id}/cancel-request`, { reason, note }),
    onSuccess: () => { toast.success('Đã gửi yêu cầu hủy đơn. Bạn sẽ nhận thông báo khi có kết quả.'); onDone?.(); onClose(); },
    onError: () => onDone?.(), // vd đơn vừa được thanh toán: trang phía sau phải hiện đúng trạng thái mới
  });

  return (
    <Dialog onClose={onClose} onCancel={confirmDiscard(Boolean(reason || note.trim()) && !send.isPending)} aria-labelledby={titleId} className="max-w-[480px] p-5 sm:p-6">
      <h2 id={titleId} className="font-display text-[20px] font-semibold text-ink">Yêu cầu hủy đơn</h2>
      <p className="mt-1 font-mono text-[13px] text-ink-3">{order.order_code} · {formatVND(order.total_amount)}</p>
      <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
        {paid
          ? <>Quản trị viên sẽ xem yêu cầu trước khi hủy. Trong lúc chờ, bạn vẫn vào học bình thường. Nếu được duyệt, khóa học bị gỡ khỏi tài khoản cùng tiến độ và đánh giá, và <b className="font-semibold text-ink">{formatVND(order.total_amount)}</b> được hoàn lại cho bạn.</>
          : 'Quản trị viên sẽ xem yêu cầu trước khi hủy. Trong lúc chờ, đơn tạm khóa thanh toán; bạn có thể thu hồi yêu cầu để thanh toán tiếp.'}
      </p>
      <form className="mt-5 space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); setTried(true); if (!problem && !send.isPending) send.mutate(); }}>
        <fieldset>
          <legend className="mb-2 text-[14px] font-medium text-ink">Vì sao bạn muốn hủy?</legend>
          <div className="space-y-1.5">
            {reasons.map((r) => (
              <label key={r.code} className={cn('flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-[14px] text-ink', reason === r.code ? 'border-accent bg-accent/5' : 'border-edge hover:bg-bg-2')}>
                <input type="radio" name="cancel-reason" value={r.code} checked={reason === r.code} onChange={() => setReason(r.code)} className="accent-accent" />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="cancel-note" className="mb-1.5 block text-[14px] font-medium text-ink">
            Nói rõ hơn {reason !== 'OTHER' && <span className="font-normal text-ink-3">(không bắt buộc)</span>}
          </label>
          <textarea id="cancel-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} className="field resize-y py-2.5 text-[14px]" />
        </div>
        {tried && problem && <Notice tone="danger" live="alert">{problem}</Notice>}
        {send.isError && <Notice tone="danger" live="alert">{apiMessage(send.error, 'Chưa gửi được yêu cầu. Thử lại sau giây lát.')}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={send.isPending}>Giữ đơn</Button>
          <Button type="submit" disabled={send.isPending}>{send.isPending ? 'Đang gửi…' : 'Gửi yêu cầu hủy'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Yêu cầu hủy gần nhất của đơn đang ở đâu: chờ duyệt (thu hồi được) hoặc bị từ chối kèm lý do. */
export function CancelRequestNotice({ order, onDone, className }) {
  const request = order.cancelRequest;
  const withdraw = useMutation({
    mutationFn: () => api.delete(`/api/orders/${order.id}/cancel-request`),
    onSuccess: () => toast.success('Đã thu hồi yêu cầu hủy. Đơn hàng được giữ nguyên.'),
    onError: (err) => toast.error(apiMessage(err, 'Chưa thu hồi được yêu cầu. Thử lại sau giây lát.')),
    onSettled: () => onDone?.(),
  });

  if (isCancelPending(order)) {
    return (
      <Notice tone="warn" className={className} title="Yêu cầu hủy đang chờ quản trị viên duyệt"
        action={(
          <Button size="sm" variant="ghost" disabled={withdraw.isPending} onClick={async () => {
            if (await askConfirm({
              title: 'Thu hồi yêu cầu hủy?', body: `Đơn ${order.order_code} được giữ nguyên${order.status === 'PENDING' ? ' và bạn thanh toán tiếp được' : ''}.`,
              confirmLabel: 'Thu hồi yêu cầu', cancelLabel: 'Để nguyên', destructive: false,
            })) withdraw.mutate();
          }}>
            {withdraw.isPending ? 'Đang thu hồi…' : 'Thu hồi yêu cầu'}
          </Button>
        )}>
        Gửi {timeAgo(request.createdAt)} · {request.reasonLabel}{request.note && `: ${request.note}`}
      </Notice>
    );
  }
  if (request?.status === 'REJECTED' && ['PENDING', 'PAID'].includes(order.status)) {
    return (
      <Notice tone="danger" className={className} title="Yêu cầu hủy chưa được chấp nhận">
        Quản trị viên trả lời: {request.adminNote}
        {!request.canResend && <span className="block text-ink-3">Đơn này đã hết lượt gửi yêu cầu hủy.</span>}
      </Notice>
    );
  }
  if (request?.status === 'APPROVED' && order.status === 'CANCELLED' && request.adminNote) {
    return <Notice tone="info" className={className} title="Quản trị viên nhắn">{request.adminNote}</Notice>;
  }
  return null;
}
