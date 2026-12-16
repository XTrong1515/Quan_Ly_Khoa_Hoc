const pool = require('../config/db');
const { createNotification } = require('../controllers/notificationController');
const { notifyLatest } = require('../services/notify');

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 phút
const ESCALATE_AFTER_HOURS = 24;

async function cancelExpiredOrders() {
  try {
    // Học viên đã báo chuyển khoản → không tự hủy: tiền có thể đã nằm trong tài khoản giảng viên
    const [expired] = await pool.query(
      `SELECT id, user_id, order_code, payee_id FROM orders
       WHERE status = 'PENDING' AND expires_at IS NOT NULL AND expires_at <= NOW() AND transfer_reported_at IS NULL`,
    );
    let cancelled = 0;
    for (const o of expired) {
      // Giữ điều kiện PENDING: đơn vừa được thanh toán giữa SELECT và UPDATE thì không được ghi đè thành CANCELLED
      const [r] = await pool.query(
        "UPDATE orders SET status = 'CANCELLED', cancelled_by = 'EXPIRED' WHERE id = ? AND status = 'PENDING' AND transfer_reported_at IS NULL",
        [o.id],
      );
      if (!r.affectedRows) continue;
      cancelled += 1;
      createNotification(o.user_id, {
        type:  'order_expired',
        title: 'Đơn hàng đã bị hủy',
        body:  `Đơn hàng #${o.order_code} đã quá 24h chưa thanh toán nên đã bị tự động hủy.${
          o.payee_id ? ' Nếu bạn đã chuyển khoản, mở đơn và bấm "Tôi đã chuyển khoản".' : ''}`,
        link:  o.payee_id ? `/payment/pending/${o.id}` : '/me/orders',
      });
    }

    if (cancelled) console.log(`[orders/expire] Cancelled ${cancelled} expired pending order(s)`);
  } catch (err) {
    console.error('[orders/expire]', err);
  }
}

/** Học viên báo chuyển khoản quá 24h mà giảng viên chưa xác nhận → nhắc lại giảng viên và báo admin (mỗi đơn một lần). */
async function escalateStaleTransfers() {
  try {
    const [stale] = await pool.query(
      `SELECT o.id, o.order_code, o.payee_id, u.full_name AS payeeName
       FROM orders o JOIN users u ON u.id = o.payee_id
       WHERE o.status = 'PENDING' AND o.transfer_escalated_at IS NULL
         AND o.transfer_reported_at <= DATE_SUB(NOW(), INTERVAL ${ESCALATE_AFTER_HOURS} HOUR)`,
    );
    if (!stale.length) return;
    const [admins] = await pool.query("SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'");
    for (const o of stale) {
      const [r] = await pool.query(
        'UPDATE orders SET transfer_escalated_at = NOW() WHERE id = ? AND transfer_escalated_at IS NULL', [o.id],
      );
      if (!r.affectedRows) continue;
      await notifyLatest(o.payee_id, {
        type: 'transfer_reported',
        title: 'Học viên đang chờ bạn xác nhận tiền',
        body: `Đơn #${o.order_code} đã được báo chuyển khoản hơn ${ESCALATE_AFTER_HOURS} giờ. Kiểm tra tài khoản rồi xác nhận.`,
        link: `/instructor/payments?order=${o.id}`,
      });
      await Promise.all(admins.map(({ id }) => createNotification(id, {
        type: 'transfer_stale',
        title: 'Giảng viên chưa xác nhận chuyển khoản',
        body: `Đơn #${o.order_code}: học viên báo đã chuyển hơn ${ESCALATE_AFTER_HOURS} giờ, ${o.payeeName} chưa xác nhận.`,
        link: '/admin/orders',
      })));
    }
  } catch (err) {
    console.error('[orders/escalate]', err);
  }
}

function startExpireOrdersJob() {
  const tick = () => { cancelExpiredOrders(); escalateStaleTransfers(); };
  tick();
  const timer = setInterval(tick, CHECK_INTERVAL_MS);
  timer.unref?.();
}

module.exports = { startExpireOrdersJob, cancelExpiredOrders, escalateStaleTransfers };
