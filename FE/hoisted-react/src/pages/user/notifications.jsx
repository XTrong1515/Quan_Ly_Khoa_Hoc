import { AccountShell } from '@/components/layout/account-shell.jsx';
import { NotificationCenter } from '@/components/notifications/notification-center.jsx';
import { Seo } from '@/components/seo.jsx';

export default function NotificationsPage() {
  return (
    <AccountShell title="Thông báo" desc="Đơn hàng, khóa học và câu trả lời dành cho bạn">
      <Seo title="Thông báo — LearningJS" />
      <NotificationCenter />
    </AccountShell>
  );
}
