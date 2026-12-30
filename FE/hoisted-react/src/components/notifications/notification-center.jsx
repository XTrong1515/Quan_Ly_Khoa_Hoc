import { useState } from 'react';
import { BellOff, CheckCheck } from 'lucide-react';
import { Button } from '@/components/ui/button.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { NotificationItem, NotificationSkeleton, UnreadFilter } from '@/components/notifications/notification-item.jsx';
import { groupByDay } from '@/lib/notifications';
import { useMarkAllRead, useNotifications } from '@/lib/use-notifications';
import { cn } from '@/lib/utils';

/** Toàn bộ thông báo của tài khoản: /me/notifications, /admin/notifications, /instructor/notifications. */
export function NotificationCenter() {
  const [unread, setUnread] = useState(false);
  const [page, setPage] = useState(1);
  const { data, isLoading, isLoadingError, refetch, isPlaceholderData } = useNotifications({ page, limit: 20, unread });
  const markAll = useMarkAllRead();
  const totalPages = data?.totalPages ?? 1;
  // Đang lọc "Chưa đọc" mà đọc gần hết thì trang cuối biến mất → lùi về trang còn dữ liệu
  if (data && !isPlaceholderData && page > Math.max(1, totalPages)) setPage(Math.max(1, totalPages));

  return (
    <div className="max-w-[820px]">
      <div className="mb-4 flex min-h-[38px] flex-wrap items-center justify-between gap-2">
        <UnreadFilter unread={unread} count={data?.unreadCount ?? 0} onChange={(v) => { setUnread(v); setPage(1); }} />
        {data?.unreadCount > 0 && (
          <Button size="sm" variant="ghost" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" /> Đánh dấu tất cả đã đọc
          </Button>
        )}
      </div>

      {isLoading && <div className="card overflow-hidden"><NotificationSkeleton rows={6} /></div>}
      {isLoadingError && <QueryError message="Không tải được thông báo. Kiểm tra kết nối rồi thử lại." onRetry={refetch} />}

      {data?.notifications.length === 0 && (
        <div className="card px-6 py-16 text-center">
          <BellOff className="mx-auto mb-4 h-8 w-8 text-ink-3" aria-hidden="true" />
          <p className="text-[15px] font-semibold text-ink">{unread ? 'Bạn đã đọc hết thông báo' : 'Chưa có thông báo nào'}</p>
          <p className="mx-auto mt-1 max-w-[46ch] text-[14px] text-ink-2">
            {unread ? 'Tin mới sẽ hiện ở đây và trên biểu tượng chuông.' : 'Khi đơn hàng, khóa học hoặc câu hỏi của bạn có cập nhật, tin sẽ hiện ở đây.'}
          </p>
        </div>
      )}

      <div className={cn('space-y-6', isPlaceholderData && 'opacity-60')}>
        {groupByDay(data?.notifications ?? []).map(([label, items]) => (
          <section key={label} aria-label={label}>
            <h2 className="mb-2 text-[14px] font-semibold text-ink">{label}</h2>
            <ul className="card divide-y divide-line overflow-hidden">
              {items.map((n) => <li key={n.id}><NotificationItem notification={n} /></li>)}
            </ul>
          </section>
        ))}
      </div>

      {totalPages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-2" aria-label="Phân trang">
          <Button size="sm" variant="ghost" disabled={page <= 1} aria-label="Trang trước" onClick={() => setPage((p) => p - 1)}>←</Button>
          <span className="font-mono text-[13px] tabular-nums text-ink-2">{page} / {totalPages}</span>
          <Button size="sm" variant="ghost" disabled={page >= totalPages} aria-label="Trang sau" onClick={() => setPage((p) => p + 1)}>→</Button>
        </nav>
      )}
    </div>
  );
}
