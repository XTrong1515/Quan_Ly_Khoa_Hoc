import { NotificationCenter } from '@/components/notifications/notification-center.jsx';
import { Seo } from '@/components/seo.jsx';

/** Trang thông báo trong khu quản trị và khu giảng viên (giữ nguyên sidebar của khu đó). */
export default function ConsoleNotificationsPage() {
  return (
    <div className="p-5 sm:p-8">
      <Seo title="Thông báo — LearningJS" />
      <h1 className="display mb-6 text-[32px]">Thông báo</h1>
      <NotificationCenter />
    </div>
  );
}
