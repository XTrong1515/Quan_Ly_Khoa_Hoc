/**
 * Áp kết quả thanh toán lên đơn — MỘT cửa cho mọi nguồn: trang quay về, callback ZaloPay, IPN VNPay và job hỏi lại cổng.
 *
 * Nguyên tắc: tiền đã về thì không bao giờ im lặng bỏ qua. Không mở được khóa học (đơn đã hủy, đơn đã trả bằng
 * giao dịch khác) → ghi payment_issues, báo admin + học viên đúng 1 lần; admin hoàn tiền hoặc mở lại khóa học.
 */
const pool = require('../../config/db');
const zalopay = require('./zalopay');
const { createNotification } = require('../../controllers/notificationController');
const { notifyLatest } = require('../notify');
const { markOrderPaid, paymentFeePercent } = require('../orders');

const PROVIDER_NAME = { ZALOPAY: 'ZaloPay', VNPAY: 'VNPay', MOCK: 'Cổng giả lập', MANUAL: 'Admin xác nhận' };
const providerName = (p) => PROVIDER_NAME[p] ?? p ?? 'Cổng thanh toán';
const vnd = (n) => `${Math.round(Number(n)).toLocaleString('vi-VN')}đ`;

const ORDER_COLS = 'id, user_id, order_code, status, total_amount, transaction_id, payment_method';

/** Ghi lại một lần mở cổng (sau khi cổng đã trả link) để còn hỏi lại được kết quả. */
async function recordAttempt({ orderId, provider, ref, amount }) {
  await pool.query(
    'INSERT IGNORE INTO payment_attempts (order_id, provider, provider_ref, amount) VALUES (?, ?, ?, ?)',
    [orderId, provider, ref, amount],
  );
}

async function saveAttemptResult({ order, provider, ref, status, transactionId }) {
  await pool.query(
    `INSERT INTO payment_attempts (order_id, provider, provider_ref, amount, status, transaction_id, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE transaction_id = COALESCE(VALUES(transaction_id), transaction_id), checked_at = NOW(),
       status = IF(status = 'PAID', 'PAID', VALUES(status))`, // đã thu tiền thì không hạ xuống FAILED
    [order.id, provider, ref, order.total_amount, status, transactionId ?? null],
  );
}

/* ── Khoản tiền cần admin xử lý ───────────────────────────────── */
const ISSUE_TEXT = {
  AFTER_CANCEL: {
    type: 'payment_after_cancel',
    admin: (p) => `Cần xử lý: đơn đã hủy nhưng ${p} báo đã thu tiền`,
    learner: 'Đã nhận tiền cho đơn bị hủy',
    learnerBody: (o, amount) => `Chúng tôi đã nhận ${amount} cho đơn #${o.order_code} sau khi đơn bị hủy. Đừng thanh toán lại — quản trị viên sẽ mở khóa học hoặc hoàn tiền cho bạn.`,
  },
  DUPLICATE: {
    type: 'payment_duplicate',
    admin: (p) => `Cần hoàn tiền: ${p} thu trùng một đơn`,
    learner: 'Đơn hàng bị thu tiền 2 lần',
    learnerBody: (o, amount) => `Đơn #${o.order_code} được thanh toán thêm một lần ${amount}. Khóa học của bạn vẫn mở, quản trị viên sẽ hoàn lại khoản thừa.`,
  },
};

/** Ghi vấn đề + báo admin và học viên. Cổng gọi lại nhiều lần vẫn chỉ 1 dòng, 1 lần báo. */
async function openIssue(order, { kind, provider, transactionId }) {
  const [r] = await pool.query(
    'INSERT IGNORE INTO payment_issues (order_id, kind, amount, provider, transaction_id) VALUES (?, ?, ?, ?, ?)',
    [order.id, kind, order.total_amount, provider, transactionId],
  );
  if (!r.affectedRows) return;
  const text = ISSUE_TEXT[kind];
  console.error(`[payments] ${kind} — đơn ${order.order_code}, ${provider} GD ${transactionId}`);
  const [admins] = await pool.query("SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'");
  await Promise.all([
    ...admins.map(({ id }) => createNotification(id, {
      type: text.type,
      title: text.admin(providerName(provider)),
      body: `Đơn #${order.order_code} — ${vnd(order.total_amount)}, mã GD ${transactionId}.`,
      link: '/admin/orders?tab=issues',
    })),
    createNotification(order.user_id, {
      type: 'payment_issue', title: text.learner, body: text.learnerBody(order, vnd(order.total_amount)), link: '/me/orders',
    }),
  ]);
}

/* ── Báo giảng viên ───────────────────────────────────────────── */
/** Gộp theo ngày: nhiều lượt bán liên tiếp chỉ để lại 1 thông báo chưa đọc. Không bao giờ lộ người mua. */
async function notifyInstructorsOfSale(orderId) {
  try {
    const [rows] = await pool.query(
      `SELECT oi.instructor_id AS id, COUNT(*) AS n, SUM(oi.instructor_earning) AS earned
       FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'PAID' AND DATE(o.paid_at) = CURDATE()
       WHERE oi.price > 0 AND oi.instructor_id IN (SELECT instructor_id FROM order_items WHERE order_id = ? AND price > 0)
       GROUP BY oi.instructor_id`,
      [orderId],
    );
    await Promise.all(rows.map((r) => notifyLatest(r.id, {
      type: 'course_sold',
      title: 'Khóa học của bạn vừa có người mua',
      body: `Hôm nay có ${r.n} lượt mua, phần của bạn là ${vnd(r.earned)}.`,
      link: '/instructor/revenue',
    })));
  } catch (err) {
    console.error('[payments/notify-sale]', err);
  }
}

/** Đơn vừa chuyển sang PAID → báo người mua và giảng viên. Không chặn luồng thanh toán. */
function announcePaid(order, body = `Đơn hàng #${order.order_code} đã được xác nhận. Bắt đầu học ngay!`) {
  setImmediate(() => {
    createNotification(order.user_id, { type: 'order_paid', title: 'Thanh toán thành công', body, link: '/me' });
    notifyInstructorsOfSale(order.id);
  });
}

/* ── Áp kết quả ───────────────────────────────────────────────── */
/**
 * order: dòng orders đã đọc trước đó (trạng thái có thể đã cũ — luôn quyết định bằng UPDATE có điều kiện / đọc lại).
 * ref: mã định danh lần trả của cổng. Trả 'PAID' | 'ALREADY' | 'ISSUE' | 'FAILED' | 'IGNORED'.
 */
async function applyPaymentResult(order, { success, transactionId, provider, ref }) {
  const tx = String(transactionId || ref);
  await saveAttemptResult({ order, provider, ref, status: success ? 'PAID' : 'FAILED', transactionId: transactionId ? tx : null });

  if (!success) {
    const [r] = await pool.query(
      "UPDATE orders SET status = 'FAILED', transaction_id = ? WHERE id = ? AND status = 'PENDING'",
      [transactionId ?? null, order.id],
    );
    return r.affectedRows ? 'FAILED' : 'IGNORED';
  }

  // Chỉ chuyển đơn còn PENDING → hai nguồn báo cùng lúc không xử lý trùng.
  // Tiền đi qua cổng thanh toán → trừ phí cổng trước khi chia cho giảng viên.
  const { changed } = await markOrderPaid(order.id, {
    transactionId: tx,
    paymentFeeRate: paymentFeePercent(),
    paymentMethod: provider === 'MOCK' ? null : provider,
  });
  if (changed) { announcePaid(order); return 'PAID'; }

  // Đọc lại: đơn có thể vừa bị hủy / vừa được trả bằng giao dịch khác giữa lúc đọc và lúc ghi
  const [[current]] = await pool.query(`SELECT ${ORDER_COLS} FROM orders WHERE id = ?`, [order.id]);
  if (!current || current.transaction_id === tx) return 'ALREADY'; // cổng báo lại đúng giao dịch đã ghi nhận
  await openIssue(current, { kind: current.status === 'PAID' ? 'DUPLICATE' : 'AFTER_CANCEL', provider, transactionId: tx });
  return 'ISSUE';
}

/* ── Chủ động hỏi lại cổng ────────────────────────────────────── */
/**
 * Hỏi ZaloPay về mọi giao dịch còn mở của đơn, áp kết quả nếu đã có.
 * Trả { unreachable } = true khi không liên lạc được cổng → nơi gọi không được kết luận "chưa thanh toán".
 */
async function checkOpenAttempts(order) {
  if (!zalopay.isConfigured()) return { unreachable: false };
  const [attempts] = await pool.query(
    "SELECT id, provider_ref AS ref FROM payment_attempts WHERE order_id = ? AND provider = 'ZALOPAY' AND status = 'OPEN' ORDER BY id DESC LIMIT 5",
    [order.id],
  );
  if (!attempts.length) return { unreachable: false };

  const results = await Promise.all(attempts.map(async (a) => {
    try { return { ...a, result: await zalopay.queryOrder(a.ref) }; }
    catch (err) { console.error('[payments/query]', order.order_code, err.message); return { ...a, result: null }; }
  }));

  for (const { id, ref, result } of results) {
    if (!result) continue;
    if (result.state === 'PAID') {
      if (result.amount !== Math.round(Number(order.total_amount))) {
        console.error(`[payments/query] Đơn ${order.order_code}: ZaloPay báo ${result.amount}, đơn ${order.total_amount} — không tự mở khóa`);
      } else {
        await applyPaymentResult(order, { success: true, transactionId: result.zpTransId, provider: 'ZALOPAY', ref });
        continue;
      }
    }
    // Một lần mở cổng thất bại không đánh FAILED cả đơn: học viên còn mở lại cổng được
    await pool.query(
      "UPDATE payment_attempts SET status = ?, checked_at = NOW() WHERE id = ? AND status = 'OPEN'",
      [result.state === 'FAILED' ? 'FAILED' : 'OPEN', id],
    );
  }
  return { unreachable: results.some((r) => !r.result) };
}

/** Job: hỏi lại các giao dịch còn mở của mọi đơn (kể cả đơn đã hủy — tiền có thể về muộn). */
async function reconcileOpenAttempts() {
  await pool.query("UPDATE payment_attempts SET status = 'EXPIRED' WHERE status = 'OPEN' AND created_at < NOW() - INTERVAL 2 DAY");
  if (!zalopay.isConfigured()) return 0;
  const [orders] = await pool.query(
    `SELECT ${ORDER_COLS} FROM orders WHERE id IN (
       SELECT order_id FROM payment_attempts
       WHERE status = 'OPEN' AND provider = 'ZALOPAY' AND created_at < NOW() - INTERVAL 2 MINUTE
         AND (checked_at IS NULL OR checked_at < NOW() - INTERVAL 4 MINUTE))
     ORDER BY id DESC LIMIT 30`,
  );
  for (const o of orders) {
    const { unreachable } = await checkOpenAttempts(o);
    if (unreachable) break; // cổng đang lỗi → đợi lượt sau, không gọi dồn
  }
  return orders.length;
}

module.exports = {
  recordAttempt, applyPaymentResult, checkOpenAttempts, reconcileOpenAttempts, announcePaid, providerName, vnd, ORDER_COLS,
};
