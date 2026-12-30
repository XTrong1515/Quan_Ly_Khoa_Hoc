import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { Notice } from '@/components/ui/notice.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { invalidateOrders } from '@/components/admin/payment-issues.jsx';
import { api, apiMessage } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { clampPct, formatVND, paymentLabel, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';

const fmt = (d) => new Date(d).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

const RESULT = {
  APPROVED:  ['Đã duyệt, đơn đã hủy', 'text-success'],
  REJECTED:  ['Đã từ chối, đơn giữ nguyên', 'text-danger'],
  WITHDRAWN: ['Học viên đã thu hồi yêu cầu', 'text-ink-2'],
  CLOSED:    ['Đơn đã tự kết thúc trước khi xử lý', 'text-ink-2'],
};

/** Yêu cầu hủy đơn của học viên. requestId: mở từ thông báo → chỉ hiện đúng yêu cầu đó, kể cả khi đã xử lý. */
export function CancelRequests({ requestId, onShowAll }) {
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const [acting, setActing] = useState(null); // { request, action: 'approve' | 'reject' }
  const params = requestId ? { id: requestId } : { status, page };
  const { data, isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ['cancel-requests', params],
    queryFn: () => api.get('/api/admin/cancel-requests', { params }).then((r) => r.data),
    ...LIVE,
  });
  const requests = data?.requests ?? [];
  if (data && !requestId && page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {requestId ? (
          <button type="button" onClick={onShowAll} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-accent">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Xem tất cả yêu cầu hủy
          </button>
        ) : (
          <>
            <p className="max-w-[60ch] text-[14px] text-ink-2">Học viên xin hủy đơn. Đơn chỉ bị hủy khi bạn duyệt; từ chối thì đơn giữ nguyên.</p>
            <div className="flex gap-1" role="group" aria-label="Lọc theo tình trạng">
              {[['open', 'Chờ duyệt'], ['done', 'Đã xử lý']].map(([v, l]) => (
                <button key={v} type="button" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}
                  className={cn('rounded-lg px-3 py-1.5 text-[12px] font-medium', status === v ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:bg-bg-2')}>
                  {l}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {isLoading && <div className="card h-40 animate-pulse motion-reduce:animate-none" aria-hidden="true" />}
      {isLoadingError && <QueryError message="Không tải được yêu cầu hủy đơn." onRetry={refetch} />}
      {data && requests.length === 0 && (
        <p className="card p-8 text-center text-[14px] text-ink-2">
          {requestId ? 'Không tìm thấy yêu cầu này.' : status === 'open' ? 'Không có yêu cầu hủy nào đang chờ duyệt.' : 'Chưa xử lý yêu cầu hủy nào.'}
        </p>
      )}

      <ul className="space-y-3">
        {requests.map((r) => (
          <li key={r.id}><RequestCard request={r} onAct={(action) => setActing({ request: r, action })} /></li>
        ))}
      </ul>

      {!requestId && data?.totalPages > 1 && (
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button size="sm" variant="ghost" disabled={page <= 1} aria-label="Trang trước" onClick={() => setPage((p) => p - 1)}>←</Button>
          <span className="font-mono text-[13px] text-ink-2">{page} / {data.totalPages}</span>
          <Button size="sm" variant="ghost" disabled={page >= data.totalPages} aria-label="Trang sau" onClick={() => setPage((p) => p + 1)}>→</Button>
        </div>
      )}

      {acting && <ActDialog {...acting} onClose={() => setActing(null)} />}
    </>
  );
}

function RequestCard({ request: r, onAct }) {
  const open = r.status === 'PENDING';
  const paid = r.orderStatus === 'PAID';
  return (
    <article className="card overflow-hidden">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{r.userName}</h3>
          <p className="font-mono text-[12px] text-ink-3 [overflow-wrap:anywhere]">{r.email}</p>
          <p className="mt-3 text-[14px] text-ink [overflow-wrap:anywhere]">
            <span className="font-medium">{r.reasonLabel}</span>{r.note && <span className="text-ink-2">: {r.note}</span>}
          </p>
          <p className="mt-1 text-[12px] text-ink-3">Gửi {timeAgo(r.createdAt)} · {fmt(r.createdAt)}</p>
        </div>
        <div className="shrink-0 sm:text-right">
          <p className="font-mono text-[17px] font-semibold tabular-nums text-ink">{formatVND(r.amount)}</p>
          <p className="mb-1.5 font-mono text-[12px] text-ink-3">{r.orderCode}</p>
          <StatusBadge status={r.orderStatus} />
        </div>
      </div>

      <div className="border-t border-line bg-bg-2 px-5 py-3 text-[13px]">
        <ul className="space-y-1.5">
          {r.items.map((i) => (
            <li key={i.title} className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="min-w-0 text-ink">{i.title}{i.instructorName && <span className="text-ink-3"> · {i.instructorName}</span>}</span>
              {i.progress !== null && (
                <span className="text-ink-2">Đã học <b className="font-mono font-semibold text-ink">{clampPct(i.progress)}%</b>{i.hasCertificate && ', đã có chứng nhận'}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12px] text-ink-3">
          {r.paidAt ? `Thanh toán ${fmt(r.paidAt)}${r.paymentMethod ? ` qua ${paymentLabel(r.paymentMethod, r.transactionId)}` : ''}` : `Đặt lúc ${fmt(r.orderedAt)}, chưa thanh toán`}
          {r.transactionId && <span className="font-mono"> · mã GD {r.transactionId}</span>}
        </p>
        {open && <Warnings request={r} />}
      </div>

      {open ? (
        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">
          <Button size="sm" variant="ghost" onClick={() => onAct('reject')}>Từ chối</Button>
          <Button size="sm" onClick={() => onAct('approve')}>{paid ? 'Duyệt và hoàn tiền' : 'Duyệt hủy đơn'}</Button>
        </div>
      ) : (
        <div className="border-t border-line px-5 py-3 text-[13px]">
          <p className={cn('font-medium', RESULT[r.status][1])}>
            {RESULT[r.status][0]}{r.handledAt && <span className="font-normal text-ink-3"> · {r.handledBy && `${r.handledBy} · `}{fmt(r.handledAt)}</span>}
          </p>
          {r.adminNote && <p className="mt-0.5 text-ink-2 [overflow-wrap:anywhere]">Trả lời học viên: {r.adminNote}</p>}
        </div>
      )}
    </article>
  );
}

/** Điều admin dễ bỏ sót trước khi bấm duyệt. */
function Warnings({ request: r }) {
  const list = [
    r.statusWhenSent === 'PENDING' && r.orderStatus === 'PAID' && 'Học viên đã thanh toán sau khi gửi yêu cầu. Hủy đơn này sẽ phải hoàn tiền.',
    r.items.some((i) => i.payoutStatus === 'PENDING') && 'Đơn nằm trong khoản chi trả đang chờ chuyển. Hủy khoản chi trả đó trước khi duyệt.',
    r.items.some((i) => i.payoutStatus === 'PAID') && 'Đã chi trả cho giảng viên. Khoản này được trừ vào lần chi trả sau.',
  ].filter(Boolean);
  if (!list.length) return null;
  return <div className="mt-3 space-y-2">{list.map((t) => <Notice key={t} tone="warn" className="bg-bg-1">{t}</Notice>)}</div>;
}

function ActDialog({ request: r, action, onClose }) {
  const qc = useQueryClient();
  const titleId = useId();
  const approve = action === 'approve';
  const paid = r.orderStatus === 'PAID';
  const [refundRef, setRefundRef] = useState('');
  const [note, setNote] = useState('');
  const missing = !approve && !note.trim();

  const save = useMutation({
    mutationFn: () => api.put(`/api/admin/cancel-requests/${r.id}/${action}`, approve ? { orderStatus: r.orderStatus, refundRef, note } : { note }).then((res) => res.data),
    onSuccess: ({ refundPending }) => {
      toast.success(!approve ? 'Đã từ chối yêu cầu, đơn được giữ nguyên' : refundPending ? 'Đã hủy đơn. Khoản cần hoàn nằm ở tab "Cần xử lý".' : 'Đã duyệt yêu cầu và hủy đơn');
      onClose();
    },
    onSettled: () => invalidateOrders(qc),
  });
  // Đơn / yêu cầu đã đổi trong lúc hộp thoại mở: số liệu ở đây không còn đúng → phải đóng, xem lại rồi mới quyết định
  const outdated = ['ORDER_CHANGED', 'REQUEST_CLOSED'].includes(save.error?.response?.data?.code);

  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className="max-w-[480px] p-5 sm:p-6">
      <h2 id={titleId} className="font-display text-[20px] font-semibold text-ink">{approve ? 'Duyệt hủy đơn?' : 'Từ chối yêu cầu hủy?'}</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
        {!approve
          ? <>Đơn <span className="font-mono">{r.orderCode}</span> của <b className="text-ink">{r.userName}</b> được giữ nguyên. Học viên nhận được lý do bạn ghi.</>
          : paid
            ? <><b className="text-ink">{r.userName}</b> mất quyền vào các khóa học trong đơn <span className="font-mono">{r.orderCode}</span>, kèm tiến độ và đánh giá. Phần của giảng viên bị trừ khỏi số dư.</>
            : <>Đơn <span className="font-mono">{r.orderCode}</span> của <b className="text-ink">{r.userName}</b> chưa thanh toán nên không có khoản nào cần hoàn.</>}
      </p>
      <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); if (!missing && !outdated && !save.isPending) save.mutate(); }}>
        {approve && paid && (
          <div>
            <label htmlFor="approve-refund" className="field-label">Mã giao dịch hoàn {formatVND(r.amount)}</label>
            <input id="approve-refund" value={refundRef} onChange={(e) => setRefundRef(e.target.value)} maxLength={100} className="field px-3" aria-describedby="approve-refund-hint" />
            <p id="approve-refund-hint" className="mt-1 text-[12px] text-ink-3">Chưa hoàn thì để trống, khoản này sẽ nằm ở tab &quot;Cần xử lý&quot;.</p>
          </div>
        )}
        <div>
          <label htmlFor="act-note" className="field-label">{approve ? 'Lời nhắn cho học viên' : 'Lý do từ chối *'}</label>
          <textarea id="act-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} className="field resize-y px-3" />
        </div>
        {save.isError && (
          <Notice tone={outdated ? 'warn' : 'danger'} live="alert">{apiMessage(save.error, 'Chưa lưu được. Thử lại sau giây lát.')}</Notice>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>{outdated ? 'Đóng và xem lại' : 'Quay lại'}</Button>
          {!outdated && (
            <Button type="submit" disabled={save.isPending || missing} className={cn(approve && 'bg-danger text-danger-ink hover:bg-danger/90')}>
              {save.isPending ? 'Đang lưu…' : !approve ? 'Từ chối yêu cầu' : paid ? 'Hủy đơn và gỡ khóa học' : 'Hủy đơn'}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
