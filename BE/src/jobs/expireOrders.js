const pool = require('../config/db');
const { createNotification } = require('../controllers/notificationController');
const { closeStale } = require('../services/cancel-requests');
const { checkOpenAttempts, reconcileOpenAttempts, ORDER_COLS } = require('../services/payments/settlement');

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 phút

async function cancelExpiredOrders() {
  try {
    const [expired] = await pool.query(
      `SELECT ${ORDER_COLS}, expires_at <= NOW() - INTERVAL 1 DAY AS overdue FROM orders
       WHERE status = 'PENDING' AND expires_at IS NOT NULL AND expires_at <= NOW()`,
    );
    let cancelled = 0;
    for (const o of expired) {
      // Hỏi lại cổng trước khi kết luận "chưa thanh toán": học viên có thể đã trả rồi đóng trình duyệt.
      // Cổng không phản hồi → để lượt sau (tối đa 1 ngày; sau đó tiền về muộn vẫn được ghi vào payment_issues).
      const { unreachable } = await checkOpenAttempts(o);
      if (unreachable && !o.overdue) continue;
      // Giữ điều kiện PENDING: đơn vừa được thanh toán giữa SELECT và UPDATE thì không được ghi đè thành CANCELLED
      const [r] = await pool.query(
        "UPDATE orders SET status = 'CANCELLED', cancel_reason = 'Quá 24h chưa thanh toán' WHERE id = ? AND status = 'PENDING'", [o.id],
      );
      if (!r.affectedRows) continue;
      cancelled += 1;
      createNotification(o.user_id, {
        type:  'order_expired',
        title: 'Đơn hàng đã bị hủy',
        body:  `Đơn hàng #${o.order_code} đã quá 24h chưa thanh toán nên đã bị tự động hủy.`,
        link:  '/me/orders',
      });
    }

    if (cancelled) console.log(`[orders/expire] Cancelled ${cancelled} expired pending order(s)`);
  } catch (err) {
    console.error('[orders/expire]', err);
  }
}

/** Mỗi lượt: hỏi lại cổng các giao dịch còn mở rồi mới hủy đơn quá hạn. */
async function tick() {
  try { await reconcileOpenAttempts(); } catch (err) { console.error('[orders/reconcile]', err); }
  await cancelExpiredOrders();
  try { await closeStale(); } catch (err) { console.error('[orders/close-requests]', err); }
}

function startExpireOrdersJob() {
  tick();
  const timer = setInterval(tick, CHECK_INTERVAL_MS);
  timer.unref?.();
}

module.exports = { startExpireOrdersJob, cancelExpiredOrders };
