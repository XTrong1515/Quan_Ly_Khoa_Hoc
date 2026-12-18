import { lazy, Suspense, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Megaphone } from 'lucide-react';
import { AccountShell } from '@/components/layout/account-shell.jsx';
import { Seo } from '@/components/seo.jsx';
import { Button } from '@/components/ui/button.jsx';
import { api } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';

const RichContent = lazy(() => import('@/components/rich-content.jsx').then((m) => ({ default: m.RichContent })));

/** Tin giảng viên gửi cho các khóa đã đăng ký. ?id=<tin>: mở từ thông báo, chỉ hiện đúng tin đó. */
export default function AnnouncementsPage() {
  const [params, setParams] = useSearchParams();
  const id = Number(params.get('id')) || null;
  const [page, setPage] = useState(1);

  const query = id ? { id } : { page };
  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: ['announcements', query],
    queryFn: () => api.get('/api/announcements', { params: query }).then((r) => r.data),
    placeholderData: keepPreviousData,
    ...LIVE,
  });
  const announcements = data?.announcements ?? [];
  const totalPages = data?.totalPages ?? 1;

  return (
    <AccountShell title="Thông báo khóa học" desc="Tin giảng viên gửi cho các khóa bạn đang học">
      <Seo title="Thông báo khóa học — LearningJS" />

      {id && (
        <button type="button" onClick={() => setParams({})}
          className="mb-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-accent">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Xem tất cả thông báo
        </button>
      )}

      {isLoading && (
        <div className="space-y-3" aria-hidden="true">
          {[0, 1, 2].map((i) => <div key={i} className="card h-32 animate-pulse motion-reduce:animate-none" />)}
        </div>
      )}

      {isError && !data && (
        <div className="card p-10 text-center" role="alert">
          <p className="mb-4 text-sm text-ink-2">Không tải được thông báo. Kiểm tra kết nối rồi thử lại.</p>
          <Button variant="ghost" onClick={() => refetch()}>Thử lại</Button>
        </div>
      )}

      {data && announcements.length === 0 && (
        <div className="card px-6 py-16 text-center">
          <Megaphone className="mx-auto mb-4 h-8 w-8 text-ink-3" aria-hidden="true" />
          <p className="text-[14px] text-ink-2">
            {id ? 'Thông báo này đã được giảng viên gỡ.' : 'Giảng viên của các khóa bạn học chưa gửi thông báo nào.'}
          </p>
        </div>
      )}

      <ul className={cn('space-y-3', isPlaceholderData && 'opacity-60')}>
        {announcements.map((a) => (
          <li key={a.id} className="card p-5 sm:p-6">
            <h2 className="font-display text-[18px] font-semibold leading-snug text-ink">{a.title}</h2>
            <p className="mb-4 mt-1 flex flex-wrap gap-x-3 text-[13px] text-ink-3">
              <span>{a.courseTitle}</span>
              {a.authorName && <span>{a.authorName}</span>}
              <time dateTime={a.createdAt} title={new Date(a.createdAt).toLocaleString('vi-VN')}>{timeAgo(a.createdAt)}</time>
            </p>
            <div className="max-w-[720px]">
              <Suspense fallback={<div className="h-10" aria-hidden="true" />}><RichContent content={a.content} /></Suspense>
            </div>
          </li>
        ))}
      </ul>

      {data && !id && announcements.length === 0 && (
        <div className="mt-4 text-center"><Link to="/me" className="text-[13px] font-medium text-accent hover:underline">Về khóa học của tôi</Link></div>
      )}

      {!id && totalPages > 1 && (
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button size="sm" variant="ghost" disabled={page <= 1} aria-label="Trang trước" onClick={() => setPage((p) => p - 1)}>←</Button>
          <span className="font-mono text-[13px] text-ink-2">{page} / {totalPages}</span>
          <Button size="sm" variant="ghost" disabled={page >= totalPages} aria-label="Trang sau" onClick={() => setPage((p) => p + 1)}>→</Button>
        </div>
      )}
    </AccountShell>
  );
}
