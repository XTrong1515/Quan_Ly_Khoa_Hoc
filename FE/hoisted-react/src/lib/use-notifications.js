import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, apiMessage } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { useAuth } from '@/store/auth';

/** Thông báo của tài khoản đang đăng nhập. Ghi xong không cần tự tải lại: lib/query-client.js làm mới mọi query LIVE. */
export function useNotifications({ page = 1, limit = 15, unread = false } = {}) {
  const role = useAuth((s) => s.role);
  return useQuery({
    queryKey: ['notifications', { page, limit, unread }],
    queryFn: () => api.get('/api/notifications', { params: { page, limit, unread: unread ? 1 : undefined } }).then((r) => r.data),
    enabled: role !== 'guest',
    placeholderData: keepPreviousData,
    ...LIVE,
  });
}

export function useMarkAllRead() {
  return useMutation({
    mutationFn: () => api.put('/api/notifications/read-all'),
    onError: (err) => toast.error(apiMessage(err, 'Không đánh dấu được thông báo. Thử lại sau giây lát.')),
  });
}

/** Đánh dấu một tin khi mở. Lỗi thì tin vẫn chưa đọc, không cản người dùng mở trang. */
export const markRead = (n) => { if (!n.isRead) api.put(`/api/notifications/${n.id}/read`).catch(() => {}); };
