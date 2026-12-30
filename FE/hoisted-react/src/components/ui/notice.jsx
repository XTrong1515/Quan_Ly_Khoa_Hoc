import { AlertTriangle, CheckCircle2, CircleX, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

const TONES = {
  info:    { icon: Info,          box: 'border-accent/25 bg-accent/5',   mark: 'text-accent' },
  success: { icon: CheckCircle2,  box: 'border-success/25 bg-success/5', mark: 'text-success' },
  warn:    { icon: AlertTriangle, box: 'border-warn/30 bg-warn/5',       mark: 'text-warn' },
  danger:  { icon: CircleX,       box: 'border-danger/30 bg-danger/5',   mark: 'text-danger' },
};

/**
 * Khung thông báo nằm trong trang (lỗi gửi form, cảnh báo, trạng thái chờ) — dùng thay cho khung tự tô màu ở từng trang.
 * Màu chỉ ở icon và viền, chữ luôn là màu mực để đọc rõ ở cả hai giao diện.
 * live: 'alert' (lỗi vừa xảy ra) | 'status' (cập nhật nhẹ) — chỉ đặt khi khung xuất hiện sau thao tác của người dùng.
 */
export function Notice({ tone = 'info', title, action, live, className, children }) {
  const { icon: Icon, box, mark } = TONES[tone];
  return (
    <div role={live} className={cn('flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg border px-3.5 py-3 text-[13px] leading-relaxed text-ink-2', box, className)}>
      <Icon className={cn('mt-[3px] h-4 w-4 shrink-0', mark)} aria-hidden="true" />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {title && <p className="font-semibold text-ink">{title}</p>}
        {children}
      </div>
      {action && <div className="shrink-0 max-sm:w-full max-sm:pl-7">{action}</div>}
    </div>
  );
}
