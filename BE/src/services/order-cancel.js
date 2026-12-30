/**
 * Hủy đơn — MỘT cửa cho admin chủ động hủy và admin duyệt yêu cầu hủy của học viên.
 * Đơn đã trả tiền: gỡ khóa học và ghi một khoản cần hoàn (payment_issues) — có refundRef nghĩa là đã hoàn xong.
 * Không có bước này thì học viên mất khóa học mà không ai biết tiền đã trả lại hay chưa.
 */
const pool = require('../config/db');
const { createNotification } = require('../controllers/notificationController');
const { checkOpenAttempts, vnd, ORDER_COLS } = require('./payments/settlement');
const { reasonLabel, clearAdminNotice } = require('./cancel-requests');

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const fail = (status, message, code) => ({ error: { status, message, code } });

/**
 * requestId: duyệt yêu cầu này (phải còn PENDING — học viên có thể vừa thu hồi). Không truyền = admin tự hủy;
 *   đơn đang có yêu cầu chờ thì yêu cầu đó cũng được tính là đã duyệt.
 * expectedStatus: trạng thái đơn mà admin đang nhìn thấy. Đơn vừa được trả tiền trong lúc đó → 409, không hủy mù.
 * Trả { error: { status, message, code } } | { refundPending }.
 */
async function cancelOrder({ orderId, adminId, requestId = null, expectedStatus = null, ...input }) {
  const refundRef = text(input.refundRef, 100);
  const adminNote = text(input.adminNote, 500);
  let reason = text(input.reason, 255);

  if (expectedStatus === 'PENDING') {
    // Học viên có thể đã trả tiền ở cổng mà server chưa hay
    const [[seen]] = await pool.query(`SELECT ${ORDER_COLS} FROM orders WHERE id = ?`, [orderId]);
    if (seen?.status === 'PENDING') await checkOpenAttempts(seen);
  }

  const conn = await pool.getConnection();
  let order; let needsRefund; let lostSales = []; let handled = [];
  try {
    await conn.beginTransaction();
    const stop = async (...args) => { await conn.rollback(); return fail(...args); };
    // Khóa dòng đơn → không chen ngang markOrderPaid / thu hồi yêu cầu, 2 lần hủy đồng thời không trừ số học viên 2 lần
    [[order]] = await conn.query(
      'SELECT id, user_id, order_code, status, total_amount, payment_method, transaction_id FROM orders WHERE id = ? FOR UPDATE', [orderId],
    );
    if (!order) return await stop(404, 'Không tìm thấy đơn hàng');

    const [requests] = await conn.query("SELECT id, reason FROM order_cancel_requests WHERE order_id = ? AND status = 'PENDING' FOR UPDATE", [orderId]);
    if (requestId) {
      const request = requests.find((r) => r.id === requestId);
      if (!request) return await stop(409, 'Yêu cầu này không còn chờ duyệt: học viên đã thu hồi hoặc admin khác đã xử lý.', 'REQUEST_CLOSED');
      reason = `Theo yêu cầu của học viên (${reasonLabel(request.reason)})`;
    }
    if (!['PENDING', 'PAID'].includes(order.status)) return await stop(409, 'Đơn hàng này đã kết thúc, không thể hủy');
    if (expectedStatus && expectedStatus !== order.status) {
      return await stop(409, order.status === 'PAID'
        ? 'Học viên vừa thanh toán đơn này. Xem lại trước khi hủy vì sẽ phải hoàn tiền.'
        : 'Trạng thái đơn vừa thay đổi. Xem lại trước khi hủy.', 'ORDER_CHANGED');
    }
    if (order.status === 'PAID' && !reason) return await stop(400, 'Ghi lý do hủy đơn đã thanh toán — học viên sẽ nhận được lý do này');

    // Đơn nằm trong khoản chi trả CHƯA chuyển: hủy ngay sẽ làm admin chuyển thừa tiền → phải hủy khoản đó trước.
    // Đã chuyển rồi thì vẫn hủy được, phần đã trả được khấu trừ vào lần chi trả sau của giảng viên.
    const [[waiting]] = await conn.query(
      `SELECT p.id, u.full_name AS name FROM order_items oi
       JOIN instructor_payouts p ON p.id = oi.payout_id AND p.status = 'PENDING'
       JOIN users u ON u.id = p.instructor_id
       WHERE oi.order_id = ? LIMIT 1`, [orderId],
    );
    if (waiting) {
      return await stop(409, `Đơn đang nằm trong khoản chi trả chờ chuyển cho ${waiting.name}. Hủy khoản chi trả đó trước khi hủy đơn.`, 'ORDER_IN_PENDING_PAYOUT');
    }

    await conn.query("UPDATE orders SET status = 'CANCELLED', cancel_reason = ? WHERE id = ?", [reason || 'Quản trị viên đã hủy đơn', orderId]);
    handled = requests.map((r) => r.id);
    if (handled.length) {
      await conn.query(
        "UPDATE order_cancel_requests SET status = 'APPROVED', admin_note = ?, handled_by = ?, handled_at = NOW() WHERE id IN (?)",
        [adminNote || null, adminId, handled],
      );
    }

    needsRefund = order.status === 'PAID' && Number(order.total_amount) > 0;
    if (needsRefund) {
      await conn.query(
        `INSERT INTO payment_issues (order_id, kind, amount, provider, transaction_id, note, status, resolution, refund_ref, resolved_by, resolved_at)
         VALUES (?, 'CANCELLED_PAID', ?, ?, ?, ?, ?, ?, ?, ?, IF(?, NOW(), NULL))`,
        [orderId, order.total_amount, order.payment_method, order.transaction_id ?? order.order_code, reason,
          refundRef ? 'RESOLVED' : 'OPEN', refundRef ? 'REFUNDED' : null, refundRef || null, refundRef ? adminId : null, Boolean(refundRef)],
      );
      [lostSales] = await conn.query(
        `SELECT instructor_id AS instructorId, SUM(instructor_earning) AS earning, GROUP_CONCAT(course_title SEPARATOR ', ') AS courses
         FROM order_items WHERE order_id = ? AND instructor_id IS NOT NULL AND instructor_earning > 0 GROUP BY instructor_id`, [orderId],
      );
    }
    if (order.status === 'PAID') await removeEnrollments(conn, order);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  clearAdminNotice(handled);
  const byRequest = handled.length > 0;
  createNotification(order.user_id, {
    type:  'order_cancelled',
    title: byRequest ? 'Yêu cầu hủy đơn đã được duyệt' : 'Đơn hàng đã bị hủy',
    body:  [
      byRequest
        ? `Đơn hàng #${order.order_code} đã được hủy theo yêu cầu của bạn${order.status === 'PAID' ? ', khóa học đã được gỡ khỏi tài khoản' : ''}.`
        : `Đơn hàng #${order.order_code} đã bị quản trị viên hủy${order.status === 'PAID' ? ' và khóa học đã được gỡ khỏi tài khoản của bạn' : ''}.`,
      !byRequest && reason && `Lý do: ${reason}.`,
      needsRefund && (refundRef ? `Đã hoàn ${vnd(order.total_amount)} (mã GD ${refundRef}).` : `Khoản ${vnd(order.total_amount)} đang chờ hoàn lại.`),
      byRequest && adminNote && `Quản trị viên nhắn: ${adminNote}`,
    ].filter(Boolean).join(' '),
    link:  '/me/orders',
  });
  for (const s of lostSales) {
    createNotification(s.instructorId, {
      type:  'sale_cancelled',
      title: 'Một lượt mua đã bị hủy',
      body:  `Đơn chứa "${s.courses}" đã bị hủy, phần ${vnd(s.earning)} của bạn được trừ khỏi số dư.`,
      link:  '/instructor/revenue',
    });
  }
  return { refundPending: needsRefund && !refundRef };
}

/** Gỡ các khóa học mà đơn này đã mở, kèm số học viên và đánh giá. */
async function removeEnrollments(conn, order) {
  const [items] = await conn.query('SELECT course_id FROM order_items WHERE order_id = ?', [order.id]);
  for (const item of items) {
    const [removed] = await conn.query(
      'DELETE FROM enrollments WHERE user_id = ? AND course_id = ? AND order_id = ?',
      [order.user_id, item.course_id, order.id],
    );
    if (!removed.affectedRows) continue; // chỉ trừ khi đơn này thật sự tạo ra enrollment
    await conn.query('UPDATE courses SET student_count = GREATEST(0, student_count - 1) WHERE id = ?', [item.course_id]);
    // Không còn là học viên → đánh giá (đang hiển thị) không còn được tính vào điểm khóa học.
    // Đánh giá đã bị ẩn do kiểm duyệt thì giữ lại để không lách được việc ẩn bằng cách mua lại.
    const [dropped] = await conn.query(
      "DELETE FROM reviews WHERE user_id = ? AND course_id = ? AND status = 'VISIBLE'",
      [order.user_id, item.course_id],
    );
    if (dropped.affectedRows) {
      await conn.query(
        `UPDATE courses
         SET rating       = COALESCE((SELECT ROUND(AVG(rating),2) FROM reviews WHERE course_id=? AND status='VISIBLE'), 0),
             review_count = (SELECT COUNT(*) FROM reviews WHERE course_id=? AND status='VISIBLE')
         WHERE id = ?`,
        [item.course_id, item.course_id, item.course_id],
      );
    }
  }
}

module.exports = { cancelOrder };
