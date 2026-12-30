import {
  BadgeCheck, Banknote, BookOpenCheck, BookX, CircleDollarSign, FilePlus2, GraduationCap, Landmark, Megaphone,
  MessageCircle, MessageCircleQuestion, PackageX, PencilLine, ReceiptText, ShoppingBag, Star, TimerOff, Undo2, UserPlus,
} from 'lucide-react';

/*
 * Icon + sắc thái theo loại thông báo (notifications.type ở BE). Sắc thái nói việc đó là gì với người nhận:
 *   success = tin tốt · warn = cần bạn làm gì đó · danger = bị mất / bị từ chối · info = để biết
 */
const TYPES = {
  // Đơn hàng
  order_paid:            [ShoppingBag, 'success'],
  order_cancelled:       [PackageX, 'danger'],
  order_expired:         [TimerOff, 'danger'],
  order_refunded:        [Banknote, 'success'],
  order_cancel_request:  [Undo2, 'warn'],
  cancel_request_rejected: [Undo2, 'danger'],
  payment_issue:         [CircleDollarSign, 'warn'],
  payment_after_cancel:  [CircleDollarSign, 'warn'],
  payment_duplicate:     [CircleDollarSign, 'warn'],
  // Khóa học
  course_announcement:   [Megaphone, 'info'],
  course_new_lesson:     [FilePlus2, 'info'],
  course_submitted:      [BookOpenCheck, 'warn'],
  course_approved:       [BadgeCheck, 'success'],
  course_rejected:       [BookX, 'danger'],
  course_status_changed: [BookOpenCheck, 'info'],
  course_archived_by_instructor: [BookX, 'info'],
  published_course_changed: [PencilLine, 'info'],
  // Hỏi đáp, đánh giá
  discussion_question:   [MessageCircleQuestion, 'warn'],
  discussion_reply:      [MessageCircle, 'info'],
  review_received:       [Star, 'info'],
  review_reply:          [Star, 'info'],
  // Giảng viên
  instructor_application: [UserPlus, 'warn'],
  application_approved:  [GraduationCap, 'success'],
  application_rejected:  [GraduationCap, 'danger'],
  course_sold:           [CircleDollarSign, 'success'],
  sale_cancelled:        [ReceiptText, 'danger'],
  payout_paid:           [Banknote, 'success'],
  debt_recovered:        [Banknote, 'info'],
  bank_missing:          [Landmark, 'warn'],
};

const TONE_CLASS = {
  success: 'bg-success/10 text-success',
  warn:    'bg-warn/10 text-warn',
  danger:  'bg-danger/10 text-danger',
  info:    'bg-accent/10 text-accent',
};

export function notificationLook(type) {
  const [icon, tone] = TYPES[type] ?? [Megaphone, 'info'];
  return { icon, toneClass: TONE_CLASS[tone] };
}

const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Chia danh sách (mới nhất trước) thành "Hôm nay" / "Hôm qua" / "Trước đó". */
export function groupByDay(notifications, now = new Date()) {
  const today = dayStart(now);
  const yesterday = dayStart(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups = [['Hôm nay', []], ['Hôm qua', []], ['Trước đó', []]];
  for (const n of notifications) {
    const at = new Date(n.createdAt).getTime();
    groups[at >= today ? 0 : at >= yesterday ? 1 : 2][1].push(n);
  }
  return groups.filter(([, items]) => items.length);
}
