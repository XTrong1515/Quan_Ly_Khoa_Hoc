import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BookOpenCheck, CheckCircle2, CircleDollarSign, Send, Undo2, UserPlus, Wallet } from 'lucide-react';
import { QueryError } from '@/components/ui/query-error.jsx';
import { api } from '@/lib/api';
import { LIVE } from '@/lib/live';

/** Việc đang chờ admin — cùng một nguồn cho huy hiệu ở menu và đầu trang tổng quan. */
export function useWorkQueue() {
  return useQuery({
    queryKey: ['admin-work-queue'],
    queryFn: () => api.get('/api/admin/work-queue').then((r) => r.data),
    ...LIVE,
  });
}

// Tiền của học viên đứng trước: để lâu là mất niềm tin
const JOBS = [
  { key: 'paymentIssues',     icon: CircleDollarSign, label: 'khoản tiền cần hoàn hoặc mở lại khóa học', to: '/admin/orders?tab=issues' },
  { key: 'cancelRequests',    icon: Undo2,            label: 'yêu cầu hủy đơn chờ duyệt',                to: '/admin/orders?tab=cancel-requests' },
  { key: 'applications',      icon: UserPlus,         label: 'đơn đăng ký giảng viên chờ duyệt',         to: '/admin/instructor-applications' },
  { key: 'courseReviews',     icon: BookOpenCheck,    label: 'khóa học chờ duyệt',                       to: '/admin/courses?status=PENDING_REVIEW' },
  { key: 'payoutsToTransfer', icon: Send,             label: 'khoản chi trả chờ chuyển khoản',           to: '/admin/payouts' },
  { key: 'instructorsUnpaid', icon: Wallet,           label: 'giảng viên có doanh thu chưa chi trả',     to: '/admin/payouts' },
];

export function WorkQueue() {
  const { data, isError, refetch } = useWorkQueue();
  if (isError && !data) return <QueryError className="mb-8" message="Không tải được danh sách việc cần xử lý." onRetry={refetch} />;
  if (!data) return <div className="card mb-8 h-24 animate-pulse motion-reduce:animate-none" aria-hidden="true" />;
  const jobs = JOBS.filter((j) => data[j.key] > 0);

  return (
    <section className="card mb-8 overflow-hidden" aria-labelledby="work-queue-title">
      <h2 id="work-queue-title" className="px-5 pt-4 pb-3 font-display font-semibold text-[17px] text-ink">Cần xử lý</h2>
      {jobs.length === 0 ? (
        <p className="flex items-center gap-2 px-5 pb-5 text-[14px] text-ink-2">
          <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" /> Không có việc nào đang chờ bạn.
        </p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {jobs.map(({ key, icon: Icon, label, to }) => (
            <li key={key}>
              <Link to={to} className="group flex items-center gap-3 px-5 py-3 text-[14px] text-ink-2 hover:bg-bg-2 transition-colors">
                <Icon className="w-4 h-4 shrink-0 text-accent" aria-hidden="true" />
                <span className="min-w-0 flex-1"><b className="font-mono text-ink tabular-nums">{data[key]}</b> {label}</span>
                <ArrowRight className="w-4 h-4 shrink-0 text-ink-3 group-hover:text-accent" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
