import { Link } from 'react-router-dom';
import { timeAgo } from '@/lib/format';
import { notificationLook } from '@/lib/notifications';
import { markRead } from '@/lib/use-notifications';
import { cn } from '@/lib/utils';

/** Một thông báo — chung cho bảng ở chuông (compact) và trang thông báo. */
export function NotificationItem({ notification: n, compact = false, onOpen }) {
  const { icon: Icon, toneClass } = notificationLook(n.type);
  const open = () => { markRead(n); onOpen?.(); };
  const className = cn(
    'flex w-full items-start gap-3 text-left transition-colors hover:bg-bg-2 focus-visible:-outline-offset-2',
    compact ? 'px-4 py-3' : 'px-4 py-4 sm:px-5',
  );
  const body = (
    <>
      <span className={cn('mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full', toneClass)}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-[14px] leading-snug [overflow-wrap:anywhere]', n.isRead ? 'text-ink-2' : 'font-semibold text-ink', compact && 'line-clamp-2')}>
          {n.title}
        </span>
        {n.body && (
          <span className={cn('mt-0.5 block text-[13px] leading-snug text-ink-2 [overflow-wrap:anywhere]', compact ? 'line-clamp-2' : 'max-w-[72ch]')}>{n.body}</span>
        )}
        <time dateTime={n.createdAt} title={new Date(n.createdAt).toLocaleString('vi-VN')} className="mt-1 block text-[12px] text-ink-3">
          {timeAgo(n.createdAt)}
        </time>
      </span>
      {/* Giữ chỗ cho chấm → đọc xong chữ không bị xô */}
      <span className={cn('mt-2 h-2 w-2 shrink-0 rounded-full', !n.isRead && 'bg-accent')}>{!n.isRead && <span className="sr-only">Chưa đọc</span>}</span>
    </>
  );
  // Tin không dẫn tới trang nào thì bấm chỉ để đánh dấu đã đọc
  return n.link
    ? <Link to={n.link} onClick={open} className={className}>{body}</Link>
    : <button type="button" onClick={open} className={className}>{body}</button>;
}

export function NotificationSkeleton({ rows = 4 }) {
  return (
    <div aria-hidden="true" className="divide-y divide-line">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex animate-pulse gap-3 px-4 py-4 motion-reduce:animate-none">
          <span className="h-8 w-8 shrink-0 rounded-full bg-bg-2" />
          <span className="flex-1 space-y-2 pt-1"><span className="block h-3 w-3/5 rounded bg-bg-2" /><span className="block h-3 w-4/5 rounded bg-bg-2" /></span>
        </div>
      ))}
    </div>
  );
}

/** Nút lọc Tất cả / Chưa đọc. */
export function UnreadFilter({ unread, count, onChange }) {
  return (
    <div className="flex gap-1" role="group" aria-label="Lọc thông báo">
      {[[false, 'Tất cả'], [true, 'Chưa đọc']].map(([value, label]) => (
        <button key={label} type="button" aria-pressed={unread === value} onClick={() => onChange(value)}
          className={cn('h-8 rounded-md px-3 text-[13px] font-medium transition-colors', unread === value ? 'bg-bg-2 text-ink' : 'text-ink-3 hover:bg-bg-2 hover:text-ink')}>
          {label}{value && count > 0 && <span className="ml-1.5 font-mono text-[12px] tabular-nums text-accent">{count}</span>}
        </button>
      ))}
    </div>
  );
}
