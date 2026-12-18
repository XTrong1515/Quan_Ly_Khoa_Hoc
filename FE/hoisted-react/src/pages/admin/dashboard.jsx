import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ResponsiveContainer, LineChart, Line } from 'recharts';
import { Download, Plus, Wallet, Users as UsersIcon, GraduationCap, Hourglass } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { AdminPageHeader } from '@/components/admin/page-header.jsx';
import { WorkQueue } from '@/components/admin/work-queue.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';
import { RevenueAreaChart, useChartColors } from '@/components/charts/revenue-area-chart.jsx';
import { AiStatsCard } from '@/components/ai/ai-stats-card.jsx';

/* ── Bảng màu (mọi số liệu lấy từ API, không dùng dữ liệu mẫu) ─── */

const ORDER_STATUS = [
  { status: 'PAID',      label: 'Đã thanh toán',  cls: 'bg-success' },
  { status: 'PENDING',   label: 'Chờ thanh toán', cls: 'bg-accent' },
  { status: 'FAILED',    label: 'Thất bại',       cls: 'bg-danger' },
  { status: 'CANCELLED', label: 'Đã hủy',         cls: 'bg-ink-3' },
];

/** 1.250.000 → "1,3M"; 450.000 → "450K" — hiển thị gọn trên thanh xếp hạng */
function compactVND(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}M`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}K`;
  return String(v);
}

/* ── Revenue range selector ─────────────────────────────────────── */
const RANGE_TABS = [
  { value: 7,   label: '7 ngày'  },
  { value: 30,  label: '1 tháng' },
  { value: 60,  label: '60 ngày' },
  { value: 365, label: '1 năm'   },
];

/** Chuỗi theo ngày từ API ({date, value}) → mảng số liên tục, ngày trống = 0 */
function fillSeries(rows, days) {
  return fillDays((rows ?? []).map((r) => ({ date: r.date, revenue: r.value })), days).map((r) => r.revenue);
}

/* Fill days without orders with 0 so the line is continuous */
function fillDays(rows, days) {
  const map = new Map((rows ?? []).map((r) => [r.date, Number(r.revenue)]));
  const out = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (days - 1));
  for (let i = 0; i < days; i++) {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push({ date: iso, revenue: map.get(iso) ?? 0 });
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/* ── Query ──────────────────────────────────────────────────────── */
function useDashboard(range) {
  return useQuery({
    queryKey: ['admin-dashboard', range],
    queryFn: () => api.get('/api/admin/dashboard', { params: { range } }).then(r => r.data),
    ...LIVE,
    placeholderData: keepPreviousData,
  });
}

/* ── Compact number formatter ───────────────────────────────────── */
function fmtCompact(n) {
  if (!n) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}Tỷ`;
  if (n >= 1_000_000)     return `${(n / 1_000_000).toFixed(1)}M`;
  return n.toLocaleString('vi-VN');
}

/* ── Page ───────────────────────────────────────────────────────── */
/* ── Theme-aware chart colors ───────────────────────────────────── */

export default function AdminDashboardPage() {
  const [range, setRange] = useState(30);
  const { data, isLoading, isError, refetch } = useDashboard(range);
  const chart = useChartColors();

  if (isLoading) return <Skeleton />;
  // Không có số liệu thì nói là lỗi, đừng vẽ bảng toàn 0đ
  if (isError && !data) return <div className="p-5 sm:p-8"><QueryError message="Không tải được số liệu tổng quan." onRetry={refetch} /></div>;

  const { stats, revenueChart, topCourses, recentOrders, trend, orderStatus } = data ?? {};
  const topList = (topCourses ?? []).map((c) => ({ ...c, revenue: Number(c.revenue) }));
  const topMax = Math.max(1, ...topList.map((c) => c.revenue));
  const trendDays = trend?.days ?? 14;
  const spark = {
    rev: fillSeries(trend?.revenue, trendDays),
    users: fillSeries(trend?.users, trendDays),
    active: fillSeries(trend?.enrollments, trendDays),
    orders: fillSeries(trend?.orders, trendDays),
  };
  const statusRows = ORDER_STATUS.map((st) => ({ ...st, ...(orderStatus ?? []).find((r) => r.status === st.status) }));
  const statusTotal = statusRows.reduce((sum, r) => sum + (r.count ?? 0), 0);

  const filledRevenue = fillDays(revenueChart ?? [], range);
  const rangeTotal = filledRevenue.reduce((s, r) => s + r.revenue, 0);
  const rangeLabel = RANGE_TABS.find((t) => t.value === range)?.label ?? `${range} ngày`;

  const exportCsv = () => {
    try {
      const rows = filledRevenue;
      if (!rows.length) { toast.error('Chưa có dữ liệu doanh thu trong khoảng này để xuất'); return; }
      const csv = '﻿Ngày,Doanh thu (VND)\n' + rows.map(r => `${r.date},${r.revenue}`).join('\n');
      const url  = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: `revenue_${Date.now()}.csv` });
      document.body.appendChild(link); link.click(); document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success('Đã xuất file CSV');
    } catch { toast.error('Chưa xuất được file CSV. Thử lại sau giây lát.'); }
  };

  return (
    <div className="p-5 sm:p-8">
      <AdminPageHeader
        title="Tổng quan"
        desc="Toàn cảnh doanh thu, học viên và đơn hàng"
        actions={
          <>
            <button
              onClick={exportCsv}
              className="flex items-center gap-1.5 h-9 px-3 rounded-lg border border-edge text-[13px] text-ink-2 hover:bg-bg-2 hover:border-accent transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> Xuất CSV
            </button>
            <Link
              to="/admin/courses"
              className="flex items-center gap-1.5 h-9 px-3.5 rounded-sm bg-accent text-accent-ink text-[13px] font-semibold press border border-edge"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Tạo khóa học
            </Link>
          </>
        }
      />

      <WorkQueue />

      {/* Stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
        <StatCard
          icon={Wallet}
          label="Doanh thu"
          value={`${fmtCompact(stats?.totalRevenue ?? 0)}đ`}
          delta={stats?.revenuePrevMonth > 0
            ? `${(((stats.revenueThisMonth - stats.revenuePrevMonth) / stats.revenuePrevMonth) * 100).toFixed(1)}% vs tháng trước`
            : 'tháng này'}
          positive={(stats?.revenueThisMonth ?? 0) >= (stats?.revenuePrevMonth ?? 0)}
          sparkData={spark.rev} color={chart.accent}
        />
        <StatCard
          icon={UsersIcon}
          label="Tổng học viên"
          value={(stats?.totalUsers ?? 0).toLocaleString()}
          delta={`+${(stats?.newUsersThisWeek ?? 0)} tuần này`}
          positive
          sparkData={spark.users} color={chart.accent}
        />
        <StatCard
          icon={GraduationCap}
          label="Đã đăng ký khóa"
          value={(stats?.activeStudents ?? 0).toLocaleString()}
          delta={`/ ${(stats?.totalUsers ?? 0).toLocaleString()} học viên`}
          sparkData={spark.active} color={chart.accent}
        />
        <StatCard
          icon={Hourglass}
          label="Đơn chờ thanh toán"
          value={(stats?.pendingOrders ?? 0).toLocaleString()}
          delta={`/ ${(stats?.totalOrders ?? 0).toLocaleString()} tổng đơn`}
          sparkData={spark.orders} color={chart.accent}
        />
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        {/* Revenue area chart */}
        <div className="card p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">
              Doanh thu · {rangeLabel}
            </p>
            <div className="flex gap-0.5 border border-edge rounded-sm bg-bg-1 p-0.5" role="group" aria-label="Khoảng thời gian">
              {RANGE_TABS.map((t) => (
                <button
                  key={t.value}
                  onClick={() => setRange(t.value)}
                  aria-pressed={range === t.value}
                  className={cn(
                    'px-2.5 py-1 rounded-sm font-mono text-[12px] transition-colors cursor-pointer',
                    range === t.value ? 'bg-accent text-accent-ink font-semibold' : 'text-ink-2 hover:text-ink hover:bg-bg-2',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-end gap-3 mb-4">
            <p className="font-mono font-semibold tracking-tight text-[26px] leading-none tabular-nums">
              {fmtCompact(rangeTotal)}đ
            </p>
            <span className="font-mono text-[11px] text-ink-3 pb-0.5">
              trong {rangeLabel.toLowerCase()} qua
            </span>
          </div>
          <RevenueAreaChart data={filledRevenue} chart={chart} range={range} />
        </div>

        {/* Top courses */}
        <div className="card p-5">
          <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-5">
            Khóa học doanh thu cao nhất
          </p>
          <div className="space-y-5">
            {topList.map(c => (
              <TopCourseRow key={c.title} course={c} max={topMax} />
            ))}
            {!topList.length && <p className="text-[12px] text-ink-3">Chưa có khóa học xuất bản</p>}
          </div>
        </div>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent orders */}
        <div className="card overflow-hidden lg:col-span-2">
          <div className="px-5 py-3 border-b border-line flex items-center justify-between">
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">
              10 đơn hàng gần nhất
            </p>
            <Link to="/admin/orders" className="inline-flex items-center min-h-6 font-mono text-[11px] text-accent hover:underline">
              Xem tất cả →
            </Link>
          </div>
          <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead>
              <tr className="border-b border-line bg-bg-2">
                {['Mã đơn', 'Khách hàng', 'Khóa', 'Tổng', 'Trạng thái'].map(h => (
                  <th key={h} className="px-4 py-2 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(recentOrders ?? []).map(o => (
                <tr key={o.id} className="hover:bg-bg-2 transition-colors">
                  <td className="px-4 py-2.5 font-mono text-[12px] text-accent">{o.order_code}</td>
                  <td className="px-4 py-2.5 text-ink text-[13px]">{o.userName}</td>
                  <td className="px-4 py-2.5 font-mono text-ink-3 text-[12px]">{o.itemCount} khóa</td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[12px]">{formatVND(o.total_amount)}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={o.status?.toLowerCase()} /></td>
                </tr>
              ))}
              {!(recentOrders?.length) && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[12px] text-ink-3">
                    Chưa có đơn hàng
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </div>

        {/* Funnel */}
        <div className="card p-5">
          <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-5">
            Đơn hàng · 30 ngày
          </p>
          <div className="space-y-4">
            {statusRows.map(row => (
              <OrderStatusRow key={row.status} row={row} total={statusTotal} />
            ))}
            {!statusTotal && <p className="font-mono text-[12px] text-ink-3">Chưa có đơn trong 30 ngày</p>}
          </div>
        </div>
      </div>

      {/* Trợ lý AI — câu hỏi, đánh giá, thời gian trả lời */}
      <div className="mt-6">
        <AiStatsCard />
      </div>
    </div>
  );
}

/* ── Sub-components ─────────────────────────────────────────────── */


function StatCard({ icon: Icon, label, value, delta, positive, sparkData, color }) {
  return (
    <div className="card p-5 transition-colors">
      <div className="flex items-center justify-between mb-3">
        <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{label}</p>
        <div className="w-8 h-8 rounded-lg bg-accent/10 text-accent grid place-items-center" aria-hidden="true">
          <Icon className="w-4 h-4" />
        </div>
      </div>
      <p className="font-mono font-semibold tracking-tight text-[26px] text-ink leading-none mb-1.5 tabular-nums">{value}</p>
      {/* positive bỏ trống = số trung tính, không phải tăng / giảm */}
      <p className={cn('font-mono text-[11px] mb-3', positive === undefined ? 'text-ink-3' : positive ? 'text-success' : 'text-danger')}>
        {positive === undefined ? '' : positive ? '▲ ' : '▼ '}{delta}
      </p>
      <ResponsiveContainer width="100%" height={36}>
        <LineChart data={sparkData.map((v, i) => ({ v, i }))}>
          <Line type="linear" dataKey="v" stroke={color} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function TopCourseRow({ course, max }) {
  const pct = Math.round((course.revenue / max) * 100);
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[13px] text-ink truncate flex-1 mr-2">{course.title}</span>
        <span className="font-mono text-[11px] text-ink-3 shrink-0" title={formatVND(course.revenue)}>
          {compactVND(course.revenue)}
        </span>
      </div>
      {/* Một màu cho mọi hạng: độ dài thanh là thông tin, màu khác nhau chỉ là trang trí */}
      <div className="h-3 bg-bg-1 border border-edge rounded-sm overflow-hidden">
        <div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function OrderStatusRow({ row, total }) {
  const count = row.count ?? 0;
  const pct = total ? Math.round((count / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[13px] text-ink">{row.label}</span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[12px] font-semibold text-ink" title={row.amount ? formatVND(row.amount) : undefined}>
            {count.toLocaleString()}
          </span>
          <span className="font-mono text-[11px] text-ink-3">{pct}%</span>
        </div>
      </div>
      <div className="h-3 bg-bg-1 border border-edge rounded-sm overflow-hidden">
        <div className={cn('h-full', row.cls)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="p-8 animate-pulse space-y-6">
      <div className="h-8 bg-bg-3 rounded w-40" />
      <div className="grid grid-cols-4 gap-4">
        {[1,2,3,4].map(i => <div key={i} className="h-28 bg-bg-3 rounded-xl" />)}
      </div>
      <div className="grid grid-cols-3 gap-6">
        <div className="h-72 bg-bg-3 rounded-xl col-span-2" />
        <div className="h-72 bg-bg-3 rounded-xl" />
      </div>
      <div className="grid grid-cols-3 gap-6">
        <div className="h-52 bg-bg-3 rounded-xl col-span-2" />
        <div className="h-52 bg-bg-3 rounded-xl" />
      </div>
    </div>
  );
}
