import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '@/components/admin/page-header.jsx';
import { Button } from '@/components/ui/button.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { api, apiMessage } from '@/lib/api';
import { formatVND, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';

const TABS = [
  { v: 'reported', l: 'Cần xác nhận', empty: 'Không có khoản chuyển nào chờ bạn xác nhận.' },
  { v: 'waiting', l: 'Chờ chuyển khoản', empty: 'Không có học viên nào đang đặt mua mà chưa báo chuyển khoản.' },
  { v: 'paid', l: 'Đã nhận', empty: 'Chưa có khoản nào được xác nhận.' },
];

/** Giảng viên đối chiếu tiền học viên chuyển thẳng vào tài khoản mình rồi mở khóa học. */
export default function InstructorPaymentsPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const orderId = Number(params.get('order')) || null; // mở từ thông báo: chỉ hiện đúng đơn đó
  const [status, setStatus] = useState('reported');
  const [page, setPage] = useState(1);

  const query = orderId ? { order: orderId } : { status, page };
  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: ['instructor-payments', query],
    queryFn: () => api.get('/api/instructor/payments', { params: query }).then((r) => r.data),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const { data: profile } = useQuery({
    queryKey: ['instructor-profile'],
    queryFn: () => api.get('/api/instructor/profile').then((r) => r.data),
  });

  const act = useMutation({
    mutationFn: ({ id, action }) => api.put(`/api/instructor/payments/${id}/${action}`),
    onSuccess: (_r, { action }) => toast.success(action === 'confirm' ? 'Đã xác nhận. Khóa học đã mở cho học viên.' : 'Đã báo học viên kiểm tra lại giao dịch'),
    onError: (err) => toast.error(apiMessage(err, 'Chưa lưu được xác nhận. Thử lại sau giây lát.')),
    onSettled: () => {
      for (const key of ['instructor-payments', 'instructor-payment-summary', 'instructor-revenue']) qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const confirm = (p) => {
    if (window.confirm(`Bạn đã nhận đủ ${formatVND(p.amount)} từ ${p.buyer}?\n\nKhóa học sẽ mở ngay cho học viên và không hoàn tác được.`)) act.mutate({ id: p.id, action: 'confirm' });
  };
  const reject = (p) => {
    if (window.confirm(`Báo ${p.buyer} rằng bạn chưa nhận được tiền?\n\nHọc viên có 24 giờ để kiểm tra và báo lại. Hãy xem kỹ sao kê trước khi bấm.`)) act.mutate({ id: p.id, action: 'not-received' });
  };

  const payments = data?.payments ?? [];
  const totalPages = data?.totalPages ?? 1;
  // Xác nhận hết trang cuối → lùi về trang cuối còn lại
  if (data && !isPlaceholderData && !orderId && page > totalPages) setPage(totalPages);

  const timeRow = (p) => {
    if (p.status === 'PAID') return ['Xác nhận', new Date(p.paidAt).toLocaleString('vi-VN')];
    return p.reportedAt ? ['Báo đã chuyển', timeAgo(p.reportedAt)] : ['Đặt đơn', timeAgo(p.createdAt)];
  };

  return (
    <div className="p-5 sm:p-8">
      <AdminPageHeader title="Xác nhận thanh toán" />

      {profile && !profile.receiving && (
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-sm border border-warn bg-bg-1 px-4 py-3 text-[13px] text-ink-2">
          <span className="flex-1">Bạn chưa khai báo đủ tài khoản ngân hàng, nên học viên chưa chuyển khoản thẳng cho bạn được.</span>
          <Link to="/instructor/profile" className="font-semibold text-accent hover:underline">Khai báo tài khoản</Link>
        </div>
      )}

      {orderId ? (
        <button type="button" onClick={() => setParams({})} className="mb-5 inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Tất cả khoản thanh toán
        </button>
      ) : (
        <div className="mb-5 inline-flex flex-wrap gap-1 rounded-sm border border-edge bg-bg-1 p-1">
          {TABS.map((t) => (
            <button key={t.v} type="button" aria-pressed={status === t.v} onClick={() => { setStatus(t.v); setPage(1); }}
              className={cn('flex cursor-pointer items-center gap-2 rounded-sm px-3 py-1 text-[13px] font-semibold transition-colors',
                status === t.v ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:bg-bg-2 hover:text-ink')}>
              {t.l}
              {data?.counts[t.v] > 0 && <span className="font-mono text-[11px] tabular-nums">{data.counts[t.v]}</span>}
            </button>
          ))}
        </div>
      )}

      {isLoading && <p className="text-[13px] text-ink-3">Đang tải…</p>}
      {isError && (
        <div className="card p-8 text-center">
          <p className="mb-4 text-sm text-ink-2">Không tải được danh sách thanh toán. Kiểm tra kết nối rồi thử lại.</p>
          <Button variant="ghost" onClick={() => refetch()}>Thử lại</Button>
        </div>
      )}
      {!isLoading && !isError && payments.length === 0 && (
        <p className="py-6 text-[14px] text-ink-2">{orderId ? 'Không tìm thấy đơn này.' : TABS.find((t) => t.v === status).empty}</p>
      )}

      <ul className="max-w-4xl space-y-3">
        {payments.map((p) => (
          <li key={p.id} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
              <div className="min-w-0 flex-1 basis-[260px]">
                <p className="font-mono text-[22px] font-semibold tabular-nums text-ink">{formatVND(p.amount)}</p>
                <p className="mt-1 text-[13px] text-ink-2">Từ <b className="font-semibold text-ink">{p.buyer}</b></p>
                <ul className="mt-2 text-[13px] text-ink-2">
                  {p.items.map((i) => <li key={i.title}>{i.title}</li>)}
                </ul>
              </div>
              <dl className="grid shrink-0 grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
                <dt className="text-ink-3">Nội dung</dt><dd className="font-mono font-semibold text-ink">{p.content}</dd>
                <dt className="text-ink-3">Vào tài khoản</dt><dd className="text-ink">{p.bankName} · <span className="font-mono">{p.accountNumber}</span></dd>
                <dt className="text-ink-3">{timeRow(p)[0]}</dt><dd className="text-ink">{timeRow(p)[1]}</dd>
              </dl>
            </div>
            {p.status === 'PENDING' ? (
              <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-4">
                {p.reportedAt && <Button size="sm" variant="ghost" disabled={act.isPending} onClick={() => reject(p)}>Chưa nhận được</Button>}
                <Button size="sm" disabled={act.isPending} onClick={() => confirm(p)}><Check className="h-3.5 w-3.5" aria-hidden="true" /> Đã nhận tiền</Button>
              </div>
            ) : orderId && <StatusBadge status={p.status} className="mt-3" />}
          </li>
        ))}
      </ul>

      {!orderId && totalPages > 1 && (
        <div className="mt-6 flex items-center gap-2">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</Button>
          <span className="font-mono text-[13px] text-ink-2">{page} / {totalPages}</span>
          <Button size="sm" variant="ghost" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Sau</Button>
        </div>
      )}
    </div>
  );
}
