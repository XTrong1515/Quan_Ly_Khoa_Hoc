/*
 * Lý do hủy đơn — mã khớp BE services/cancel-requests.js.
 * paid: chỉ hỏi khi đơn đã trả / chưa trả; không ghi = cả hai.
 */
export const CANCEL_REASONS = [
  { code: 'MISTAKE',      label: 'Mua nhầm khóa học' },
  { code: 'DUPLICATE',    label: 'Đặt trùng đơn' },
  { code: 'CHANGED_MIND', label: 'Không còn nhu cầu học' },
  { code: 'PAYMENT',      label: 'Gặp trục trặc khi thanh toán', paid: false },
  { code: 'CONTENT',      label: 'Nội dung không như mong đợi',  paid: true },
  { code: 'OTHER',        label: 'Lý do khác' },
];

const LIVE_STATUS = ['PENDING', 'PAID'];

/** Đơn này học viên có gửi yêu cầu hủy được không (máy chủ kiểm tra lại). */
export function canRequestCancel(order) {
  if (!LIVE_STATUS.includes(order.status)) return false;
  if (order.status === 'PAID' && Number(order.total_amount) === 0) return false;
  return order.cancelRequest?.status !== 'PENDING' && order.cancelRequest?.canResend !== false;
}

export const isCancelPending = (order) => LIVE_STATUS.includes(order.status) && order.cancelRequest?.status === 'PENDING';
