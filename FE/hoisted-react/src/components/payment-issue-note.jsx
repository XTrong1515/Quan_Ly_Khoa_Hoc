import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Học viên cần biết tiền của mình đang ở đâu khi đơn bị hủy / thu trùng — không chỉ thấy chữ "Đã hủy". */
function describe({ kind, amount, status, resolution, refundRef }) {
  const money = formatVND(amount);
  if (status === 'RESOLVED') {
    if (resolution === 'REFUNDED') return `Đã hoàn ${money}${refundRef ? ` · mã giao dịch ${refundRef}` : ''}`;
    return null; // mở lại khóa học / không có tiền để hoàn → trạng thái đơn đã nói đủ
  }
  if (kind === 'DUPLICATE') return `Đơn bị thu thêm một lần ${money}. Khoản thừa đang chờ hoàn lại.`;
  if (kind === 'AFTER_CANCEL') return `Đã nhận ${money} sau khi đơn bị hủy. Đừng thanh toán lại, quản trị viên sẽ mở khóa học hoặc hoàn tiền.`;
  return `${money} đang chờ hoàn lại.`;
}

export function PaymentIssueNotes({ issues, className }) {
  const notes = (issues ?? []).map((i) => ({ text: describe(i), done: i.status === 'RESOLVED' })).filter((n) => n.text);
  if (!notes.length) return null;
  return (
    <ul className={cn('space-y-1', className)}>
      {notes.map(({ text, done }) => (
        <li key={text} className={cn('flex items-start gap-1.5 text-[12px] leading-snug', done ? 'text-success' : 'text-warn')}>
          {done
            ? <CheckCircle2 className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" />
            : <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" />}
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}
