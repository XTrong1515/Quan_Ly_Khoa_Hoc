import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, BellOff, CheckCheck } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { NotificationItem, NotificationSkeleton, UnreadFilter } from '@/components/notifications/notification-item.jsx';
import { returnState } from '@/lib/return-to';
import { useMarkAllRead, useNotifications } from '@/lib/use-notifications';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth';

/**
 * Chuông thông báo — thanh menu công khai, trang bài học và console giảng viên / admin.
 * align: mép của bảng thông báo so với nút ('left' khi chuông nằm ở sidebar bên trái).
 * allHref: trang thông báo đầy đủ của khu đang đứng (không đẩy admin ra khỏi khu quản trị).
 */
export function NotificationsBell({ align = 'right', allHref = '/me/notifications', className }) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      ref.current?.querySelector('button')?.focus(); // trả focus về nút chuông
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const { data, isLoading, isLoadingError, refetch } = useNotifications({ unread });
  const markAll = useMarkAllRead();
  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;
  const close = () => setOpen(false);

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <IconButton
          className={className}
          title={role === 'guest' ? 'Đăng nhập để xem thông báo' : 'Thông báo'}
          aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
          aria-expanded={open}
          onClick={() => (role === 'guest' ? navigate('/login', { state: returnState(location) }) : setOpen((v) => !v))}>
          <Bell className="w-4 h-4" aria-hidden="true" />
        </IconButton>
        {unreadCount > 0 && (
          <span className="pointer-events-none absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 font-mono text-[11px] font-medium tabular-nums text-danger-ink ring-2 ring-bg-1">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </div>

      {open && (
        <section aria-labelledby={titleId}
          className={cn('animate-panel-in fixed inset-x-3 top-[68px] z-50 flex max-h-[min(600px,calc(100dvh-84px))] flex-col overflow-hidden rounded-xl border border-edge bg-bg-1 shadow-lg sm:absolute sm:inset-x-auto sm:top-11 sm:w-[400px]',
            align === 'left' ? 'sm:left-0' : 'sm:right-0')}>
          <div className="flex items-center justify-between gap-2 pb-1 pl-4 pr-2 pt-3">
            <h2 id={titleId} className="font-display text-[17px] font-semibold text-ink">Thông báo</h2>
            {unreadCount > 0 && (
              <button type="button" onClick={() => markAll.mutate()} disabled={markAll.isPending}
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-accent hover:bg-accent/10 disabled:opacity-60">
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" /> Đọc tất cả
              </button>
            )}
          </div>
          <div className="border-b border-line px-2 pb-2"><UnreadFilter unread={unread} count={unreadCount} onChange={setUnread} /></div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {isLoadingError ? (
              <QueryError className="rounded-none border-0 shadow-none" message="Không tải được thông báo." onRetry={refetch} />
            ) : isLoading ? (
              <NotificationSkeleton />
            ) : notifications.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <BellOff className="mx-auto mb-3 h-7 w-7 text-ink-3" aria-hidden="true" />
                <p className="text-[14px] font-medium text-ink">{unread ? 'Bạn đã đọc hết thông báo' : 'Chưa có thông báo nào'}</p>
                {!unread && <p className="mt-1 text-[13px] text-ink-3">Cập nhật về đơn hàng, khóa học và câu hỏi của bạn sẽ hiện ở đây.</p>}
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {notifications.map((n) => <li key={n.id}><NotificationItem notification={n} compact onOpen={close} /></li>)}
              </ul>
            )}
          </div>

          <Link to={allHref} onClick={close}
            className="border-t border-line py-2.5 text-center text-[13px] font-medium text-accent hover:bg-bg-2 focus-visible:-outline-offset-2">
            Xem tất cả thông báo
          </Link>
        </section>
      )}
    </div>
  );
}
