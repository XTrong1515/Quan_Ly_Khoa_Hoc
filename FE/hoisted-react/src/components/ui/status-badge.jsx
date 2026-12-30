import { cn } from '@/lib/utils';

const MAP = {
  paid:      { color: 'text-success bg-success/10 border-success/25',  label: 'Đã thanh toán' },
  // Nhãn nền nhạt + chữ màu trạng thái (đạt AA ở cả hai giao diện); trạng thái chờ dùng warn
  pending:   { color: 'text-warn bg-warn/10 border-warn/25',    label: 'Chờ thanh toán' },
  failed:    { color: 'text-danger bg-danger/10 border-danger/25',    label: 'Thất bại' },
  cancelled: { color: 'text-ink-2 bg-bg-2 border-edge',          label: 'Đã hủy' },
  cancel_requested: { color: 'text-warn bg-warn/10 border-warn/25', label: 'Chờ duyệt hủy' },
  refund:    { color: 'text-ink-2 bg-bg-2 border-edge',          label: 'Hoàn tiền' },
  active:    { color: 'text-success bg-success/10 border-success/25',  label: 'Hoạt động' },
  locked:    { color: 'text-danger bg-danger/10 border-danger/25',    label: 'Khóa' },
  published: { color: 'text-success bg-success/10 border-success/25',  label: 'Đã xuất bản' },
  draft:     { color: 'text-ink-2 bg-bg-2 border-edge',          label: 'Nháp' },
  archived:  { color: 'text-ink-2 bg-bg-2 border-edge',          label: 'Lưu trữ' },
  visible:   { color: 'text-success bg-success/10 border-success/25',  label: 'Hiển thị' },
  hidden:    { color: 'text-ink-2 bg-bg-2 border-edge',          label: 'Đã ẩn' },
  review:    { color: 'text-warn bg-warn/10 border-warn/25',    label: 'Đang duyệt' },
  pending_review: { color: 'text-warn bg-warn/10 border-warn/25', label: 'Chờ duyệt' },
  payout_none:    { color: 'text-warn bg-warn/10 border-warn/25',          label: 'Chưa chi trả' },
  payout_pending: { color: 'text-accent bg-accent/10 border-accent/25',    label: 'Chờ chuyển khoản' },
  payout_paid:    { color: 'text-success bg-success/10 border-success/25', label: 'Đã chuyển' },
  approved:  { color: 'text-success bg-success/10 border-success/25',  label: 'Đã duyệt' },
  withdrawn: { color: 'text-ink-2 bg-bg-2 border-edge',          label: 'Đã thu hồi' },
  rejected:  { color: 'text-danger bg-danger/10 border-danger/25',    label: 'Bị từ chối' },
};

export function StatusBadge({ status, className }) {
  const key = (status ?? '').toLowerCase();
  const cfg = MAP[key] || { color: 'text-ink-2 bg-bg-2 border-edge', label: status ?? '—' };
  return (
    <span className={cn(
      'inline-flex items-center gap-1.5 text-[12px] font-medium px-2 py-0.5 rounded-full border whitespace-nowrap before:w-1.5 before:h-1.5 before:rounded-full before:bg-current',
      cfg.color, className,
    )}>
      {cfg.label}
    </span>
  );
}
