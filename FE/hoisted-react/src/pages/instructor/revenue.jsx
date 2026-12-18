import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Wallet, TrendingUp, BadgeCheck, Hourglass, AlertTriangle } from 'lucide-react';
import { RevenueAreaChart, useChartColors } from '@/components/charts/revenue-area-chart.jsx';
import { PayoutBadge } from '@/components/ui/payout-badge.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { api } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';

const RANGES = [[7, '7 ngày'], [30, '30 ngày'], [90, '90 ngày'], [365, '12 tháng']];

function rangeParams(days) {
  const to = new Date();
  const from = new Date(); from.setDate(to.getDate() - (days - 1));
  // Ngày theo giờ máy người dùng (toISOString là UTC → 0h–7h giờ VN gửi nhầm "hôm qua")
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: iso(from), to: iso(to) };
}

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('vi-VN') : '—');

export default function InstructorRevenuePage() {
  const [days, setDays] = useState(30);
  const chart = useChartColors();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['instructor-revenue', days],
    queryFn: () => api.get('/api/instructor/revenue', { params: rangeParams(days) }).then((r) => r.data),
    placeholderData: keepPreviousData,
    ...LIVE,
  });

  const s = data?.summary;
  const rangeEarned = (data?.series ?? []).reduce((t, d) => t + d.earned, 0);
  const cards = [
    { label: 'Tổng bán (đã thanh toán)', value: s?.gross, icon: TrendingUp,
      hint: s && `${s.sales ?? 0} lượt mua${s.fees ? ` · phí cổng ${formatVND(s.fees)}` : ''}` },
    { label: 'Thu nhập của bạn',          value: s?.earned, icon: Wallet,
      hint: `sau phí cổng & hoa hồng ${data?.commissionRate ?? '—'}%` },
    { label: 'Đã nhận',                   value: s?.paidOut, icon: BadgeCheck },
    { label: 'Số dư chờ chi trả',          value: s ? s.balance + s.pending : undefined, icon: Hourglass,
      hint: data?.debt ? `đã trừ ${formatVND(data.debt)} của đơn bị hủy sau khi chi trả`
        : s?.pending ? `${formatVND(s.pending)} đang được xử lý` : 'chuyển khoản khi quản trị viên đối soát' },
  ];

  // Không có số liệu nào để hiện → chỉ báo lỗi, không vẽ bảng 0đ / "chưa có lượt bán"
  if (isError && !data) {
    return (
      <div className="p-5 sm:p-8">
        <h1 className="display text-[32px] mb-6">Doanh thu</h1>
        <QueryError message="Không tải được doanh thu." onRetry={refetch} />
      </div>
    );
  }

  return (
    <div className="p-5 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="display text-[32px]">Doanh thu</h1>
        </div>
      </div>

      {isError && <QueryError className="mb-5" message="Không cập nhật được doanh thu — số liệu bên dưới có thể đã cũ." onRetry={refetch} />}

      {data && !data.bankReady && (
        <div className="flex items-center gap-2 mb-5 px-4 py-3 rounded-lg bg-accent/10 text-accent font-medium shadow-sm text-[13px]">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1">Bạn chưa cập nhật tài khoản ngân hàng — LearningJS chưa thể chi trả doanh thu.</span>
          <Link to="/instructor/profile" className="font-semibold underline">Cập nhật ngay</Link>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {cards.map(({ label, value, icon: Icon, hint }) => (
          <div key={label} className="card p-5">
            <div className="flex items-center gap-2 mb-2">
              <Icon className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
              <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{label}</p>
            </div>
            <p className="font-mono font-semibold tracking-tight text-[22px] text-ink leading-none tabular-nums">
              {isLoading || value === undefined ? '…' : formatVND(value)}
            </p>
            {hint && <p className="mt-1.5 font-mono text-[11px] text-ink-3">{hint}</p>}
          </div>
        ))}
      </div>

      <div className="card p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Thu nhập theo ngày</p>
            <p className="font-mono font-semibold text-[18px] text-ink mt-1">{data ? formatVND(rangeEarned) : '…'}</p>
          </div>
          <div className="flex gap-1">
            {RANGES.map(([v, l]) => (
              <button key={v} onClick={() => setDays(v)} aria-pressed={days === v}
                className={cn('px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors',
                  days === v ? 'bg-accent text-accent-ink ring-1 ring-inset ring-accent/30' : 'text-ink-3 hover:text-ink hover:bg-bg-2')}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <RevenueAreaChart
          data={(data?.series ?? []).map((d) => ({ date: d.day, revenue: d.earned }))}
          chart={chart} range={days} label="Thu nhập"
        />
      </div>

      <div className="card overflow-x-auto mb-4">
        <p className="px-5 pt-4 pb-3 font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Lượt bán gần nhất</p>
        <table className="w-full min-w-[860px] text-[13px]">
          <thead>
            <tr className="border-y border-line bg-bg-2">
              {['Thanh toán lúc', 'Mã đơn', 'Khóa học', 'Giá bán', 'Phí cổng', 'Hoa hồng', 'Bạn nhận', 'Chi trả'].map((h) => (
                <th key={h} className="px-4 py-2 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(data?.sales ?? []).length === 0 && (
              <tr><td colSpan={8} className="px-4 py-6 text-center text-[12px] text-ink-3">{isLoading ? 'Đang tải…' : 'Chưa có lượt bán nào'}</td></tr>
            )}
            {(data?.sales ?? []).map((x) => (
              <tr key={x.id}>
                <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2 whitespace-nowrap">{new Date(x.paidAt).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td className="px-4 py-2.5 font-mono text-[12px] text-ink-3 whitespace-nowrap">{x.orderCode}</td>
                <td className="px-4 py-2.5 text-ink">{x.courseTitle}</td>
                <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2">{formatVND(x.price)}</td>
                <td className="px-4 py-2.5 font-mono text-[12px] text-ink-3">{x.fee ? `−${formatVND(x.fee)}` : '—'}</td>
                <td className="px-4 py-2.5 font-mono text-[12px] text-ink-3 whitespace-nowrap">−{formatVND(x.platformShare)} ({x.commissionRate}%)</td>
                <td className="px-4 py-2.5 font-mono text-[12px] font-semibold text-success">{formatVND(x.earning)}</td>
                <td className="px-4 py-2.5">{x.earning > 0 ? <PayoutBadge status={x.payoutStatus} /> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card overflow-x-auto">
          <p className="px-5 pt-4 pb-3 font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Theo khóa học ({RANGES.find(([v]) => v === days)?.[1]})</p>
          <table className="w-full min-w-[540px] text-[13px]">
            <thead>
              <tr className="border-y border-line bg-bg-2">
                {['Khóa học', 'Lượt mua', 'Doanh số', 'Phí cổng', 'Thu nhập'].map((h) => (
                  <th key={h} className="px-4 py-2 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(data?.courses ?? []).length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-[12px] text-ink-3">{isLoading ? 'Đang tải…' : 'Chưa có lượt mua trong khoảng này'}</td></tr>
              )}
              {(data?.courses ?? []).map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2.5"><Link to={`/courses/${c.slug}`} className="text-ink hover:text-accent line-clamp-1">{c.title}</Link></td>
                  <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2">{c.sales}</td>
                  <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2">{formatVND(c.gross)}</td>
                  <td className="px-4 py-2.5 font-mono text-[12px] text-ink-3">{c.fees ? `−${formatVND(c.fees)}` : '—'}</td>
                  <td className="px-4 py-2.5 font-mono text-[12px] text-success">{formatVND(c.earned)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card overflow-x-auto">
          <p className="px-5 pt-4 pb-3 font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Lịch sử chi trả</p>
          <table className="w-full min-w-[480px] text-[13px]">
            <thead>
              <tr className="border-y border-line bg-bg-2">
                {['Ngày tạo', 'Số tiền', 'Trạng thái', 'Mã GD'].map((h) => (
                  <th key={h} className="px-4 py-2 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(data?.payouts ?? []).length === 0 && (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-[12px] text-ink-3">{isLoading ? 'Đang tải…' : 'Chưa có khoản chi trả'}</td></tr>
              )}
              {(data?.payouts ?? []).map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2">{fmtDate(p.createdAt)}</td>
                  <td className="px-4 py-2.5 font-mono text-[12px] text-ink">
                    {p.amount < 0 ? <>−{formatVND(-p.amount)} <span className="font-sans text-ink-3">bạn chuyển lại</span></> : formatVND(p.amount)}
                  </td>
                  <td className="px-4 py-2.5"><PayoutBadge status={p.status} /></td>
                  <td className="px-4 py-2.5 font-mono text-[12px] text-ink-3">{p.bankRef ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="mt-5 text-[12px] leading-relaxed text-ink-3 max-w-[80ch]">
        Doanh thu chỉ tính đơn đã thanh toán. Đơn trả qua cổng bị trừ phí cổng (hiện {data?.paymentFeePercent ?? '—'}%) trước khi chia hoa hồng;
        phí và tỷ lệ hoa hồng được chốt tại thời điểm bán — thay đổi sau này không ảnh hưởng đơn cũ.
      </p>
    </div>
  );
}
