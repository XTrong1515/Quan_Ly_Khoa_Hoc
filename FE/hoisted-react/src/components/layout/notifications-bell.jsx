import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, Check } from 'lucide-react';
import { toast } from 'sonner';
import { IconButton } from '@/components/ui/icon-button.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { api, apiMessage } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { returnState } from '@/lib/return-to';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth';

/**
 * Chuông thông báo — thanh menu công khai và console giảng viên / admin.
 * align: mép của bảng thông báo so với nút ('left' khi chuông nằm ở sidebar bên trái).
 */
export function NotificationsBell({ align = 'right' }) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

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

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get('/api/notifications').then(r => r.data),
    enabled: role !== 'guest',
    refetchInterval: 30_000,
    staleTime: 15_000,
  });

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  const markRead = async (id, link) => {
    try {
      await api.put(`/api/notifications/${id}/read`);
      refetch();
      if (link) navigate(link);
      setOpen(false);
    } catch (err) {
      toast.error(apiMessage(err, 'Không mở được thông báo. Thử lại sau giây lát.'));
    }
  };

  const markAllRead = async () => {
    try {
      await api.put('/api/notifications/read-all');
      refetch();
    } catch (err) {
      toast.error(apiMessage(err, 'Không đánh dấu được thông báo. Thử lại sau giây lát.'));
    }
  };

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <IconButton
          title={role === 'guest' ? 'Đăng nhập để xem thông báo' : 'Thông báo'}
          aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
          aria-expanded={open}
          onClick={() => (role === 'guest' ? navigate('/login', { state: returnState(location) }) : setOpen(v => !v))}>
          <Bell className="w-4 h-4" />
        </IconButton>
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-sm bg-danger text-danger-ink font-mono font-semibold text-[11px] grid place-items-center border border-edge pointer-events-none">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </div>

      {open && (
        <div className={cn('fixed inset-x-3 top-[68px] sm:absolute sm:inset-x-auto sm:top-11 sm:w-80 rounded-xl border border-edge bg-bg shadow-2xl z-50 overflow-hidden',
          align === 'left' ? 'sm:left-0' : 'sm:right-0')}>
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-line">
            <p className="font-semibold text-[13px] text-ink">Thông báo</p>
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                className="font-mono text-[11px] text-accent hover:underline flex items-center gap-1"
              >
                <Check className="w-3 h-3" /> Đánh dấu tất cả đã đọc
              </button>
            )}
          </div>

          {/* List */}
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 && isError ? (
              <QueryError className="border-0 rounded-none shadow-none" message="Không tải được thông báo." onRetry={refetch} />
            ) : isLoading ? (
              <p className="px-4 py-6 text-center text-[12px] text-ink-3">Đang tải…</p>
            ) : notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-[12px] text-ink-3">
                Chưa có thông báo nào. Câu trả lời thảo luận, đơn hàng… sẽ hiện ở đây.
              </p>
            ) : (
              notifications.map(n => (
                <button
                  key={n.id}
                  onClick={() => markRead(n.id, n.link)}
                  className={cn(
                    'w-full text-left px-4 py-3 border-b border-line last:border-0 hover:bg-bg-2 transition-colors',
                    !n.isRead && 'bg-accent/5',
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {!n.isRead && (
                      <span className="mt-1.5 w-2 h-2 bg-accent shrink-0"><span className="sr-only">Chưa đọc</span></span>
                    )}
                    <div className={cn('flex-1 min-w-0', n.isRead && 'pl-4')}>
                      <p className="text-[13px] font-medium text-ink leading-snug line-clamp-1">
                        {n.title}
                      </p>
                      {n.body && (
                        <p className="text-[12px] text-ink-2 mt-0.5 line-clamp-2 leading-snug">
                          {n.body}
                        </p>
                      )}
                      <p className="font-mono text-[11px] text-ink-3 mt-1">
                        {timeAgo(n.createdAt)}
                      </p>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
