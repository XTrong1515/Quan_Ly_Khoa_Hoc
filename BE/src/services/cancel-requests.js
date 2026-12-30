/**
 * Yêu cầu hủy đơn của học viên. Học viên không tự hủy: gửi yêu cầu kèm lý do, admin duyệt (services/order-cancel.js) hoặc từ chối.
 * Yêu cầu chỉ còn hiệu lực khi đơn còn PENDING / PAID — đơn tự hết hạn trước thì yêu cầu được đóng lại (closeStale).
 */
const pool = require('../config/db');
const { createNotification } = require('../controllers/notificationController');
const { clip } = require('./notify');

const REASONS = {
  MISTAKE:      'Mua nhầm khóa học',
  DUPLICATE:    'Đặt trùng đơn',
  CHANGED_MIND: 'Không còn nhu cầu học',
  PAYMENT:      'Gặp trục trặc khi thanh toán',
  CONTENT:      'Nội dung không như mong đợi',
  OTHER:        'Lý do khác',
};
const reasonLabel = (code) => REASONS[code] ?? REASONS.OTHER;

/** Gửi rồi thu hồi / bị từ chối quá số lần này thì phải liên hệ trực tiếp — không để một đơn làm phiền admin mãi. */
const MAX_PER_ORDER = 3;

const TYPE = 'order_cancel_request';
const linkOf = (id) => `/admin/orders?tab=cancel-requests&request=${id}`;

/** SQL: yêu cầu còn chờ admin. Luôn đi kèm bảng orders o, yêu cầu r. */
const OPEN = "r.status = 'PENDING' AND o.status IN ('PENDING','PAID')";

async function notifyAdmins({ id, userName, orderCode, paid, reason, note }) {
  const [admins] = await pool.query("SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'");
  await Promise.all(admins.map((a) => createNotification(a.id, {
    type: TYPE,
    title: `${clip(userName, 80) || 'Học viên'} yêu cầu hủy đơn ${paid ? 'đã thanh toán' : 'chưa thanh toán'}`,
    body: `Đơn #${orderCode} · ${reasonLabel(reason)}${note ? `: ${clip(note, 160)}` : ''}`,
    link: linkOf(id),
  })));
}

/** Yêu cầu đã xong: admin khác không còn thấy chấm "chưa đọc" cho việc không cần làm nữa. */
async function clearAdminNotice(ids) {
  if (!ids.length) return;
  await pool.query('UPDATE notifications SET is_read = TRUE WHERE type = ? AND link IN (?)', [TYPE, ids.map(linkOf)])
    .catch((err) => console.error('[cancel-requests/notice]', err));
}

/** Đơn đã tự kết thúc (quá hạn, thanh toán thất bại) → không còn gì để duyệt. */
async function closeStale() {
  const [rows] = await pool.query(
    `SELECT r.id FROM order_cancel_requests r JOIN orders o ON o.id = r.order_id
     WHERE r.status = 'PENDING' AND o.status NOT IN ('PENDING','PAID')`,
  );
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.id);
  await pool.query("UPDATE order_cancel_requests SET status = 'CLOSED', handled_at = NOW() WHERE id IN (?) AND status = 'PENDING'", [ids]);
  await clearAdminNotice(ids);
  return ids.length;
}

/** Yêu cầu mới nhất của từng đơn, cho trang của học viên. Không trả tên admin đã xử lý. */
async function latestOf(orderIds) {
  if (!orderIds.length) return new Map();
  const [rows] = await pool.query(
    `SELECT r.id, r.order_id AS orderId, r.reason, r.note, r.admin_note AS adminNote, r.created_at AS createdAt, r.handled_at AS handledAt,
            IF(r.status = 'PENDING' AND o.status NOT IN ('PENDING','PAID'), 'CLOSED', r.status) AS status,
            (SELECT COUNT(*) FROM order_cancel_requests x WHERE x.order_id = r.order_id) AS sent
     FROM order_cancel_requests r JOIN orders o ON o.id = r.order_id
     WHERE r.id IN (SELECT MAX(id) FROM order_cancel_requests WHERE order_id IN (?) GROUP BY order_id)`,
    [orderIds],
  );
  return new Map(rows.map(({ orderId, sent, ...r }) => [orderId, {
    ...r, reasonLabel: reasonLabel(r.reason), canResend: sent < MAX_PER_ORDER,
  }]));
}

async function hasOpenRequest(orderId) {
  const [[row]] = await pool.query(
    `SELECT r.id FROM order_cancel_requests r JOIN orders o ON o.id = r.order_id WHERE r.order_id = ? AND ${OPEN} LIMIT 1`, [orderId],
  );
  return Boolean(row);
}

module.exports = {
  REASONS, reasonLabel, MAX_PER_ORDER, OPEN, TYPE, linkOf, notifyAdmins, clearAdminNotice, closeStale, latestOf, hasOpenRequest,
};
