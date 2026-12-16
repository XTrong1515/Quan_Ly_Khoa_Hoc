import { StatusBadge } from './status-badge.jsx';

/** Phần tiền giảng viên của một khóa đã bán: chưa chi trả → chờ chuyển khoản → đã chuyển. */
export function PayoutBadge({ status }) {
  const key = { PAID: 'payout_paid', PENDING: 'payout_pending' }[status] ?? 'payout_none';
  return <StatusBadge status={key} />;
}
