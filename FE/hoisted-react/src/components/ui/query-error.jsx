import { Button } from '@/components/ui/button.jsx';
import { cn } from '@/lib/utils';

/**
 * Lỗi tải dữ liệu + nút thử lại — dùng ở mọi nhánh `isError` của useQuery.
 * Không có nhánh này thì trang hiện "chưa có dữ liệu" / 0đ giả khi máy chủ lỗi.
 * colSpan: đặt trong <tbody> của bảng.
 */
export function QueryError({ message = 'Không tải được dữ liệu.', onRetry, colSpan, className }) {
  const body = (
    <>
      <span>{message}</span>
      {onRetry && <Button size="sm" variant="ghost" className="ml-3" onClick={() => onRetry()}>Thử lại</Button>}
    </>
  );
  if (colSpan) {
    return <tr><td colSpan={colSpan} role="alert" className={cn('px-4 py-6 text-center text-[13px] text-ink-2', className)}>{body}</td></tr>;
  }
  return <div role="alert" className={cn('card p-6 text-center text-[13px] text-ink-2', className)}>{body}</div>;
}
