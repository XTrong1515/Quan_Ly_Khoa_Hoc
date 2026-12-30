/**
 * Khoản tiền cần admin xử lý (payment_issues): tiền về sau khi đơn đã hủy, thu trùng, hủy đơn đã trả.
 * Mỗi khoản phải kết thúc bằng một trong ba cách: đã hoàn tiền / mở lại khóa học / không cần hoàn.
 */
const pool = require('../config/db');
const { createNotification } = require('./notificationController');
const { markOrderPaid, paymentFeePercent } = require('../services/orders');
const { OPEN: OPEN_REQUEST } = require('../services/cancel-requests');
const { announcePaid, vnd } = require('../services/payments/settlement');

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* GET /api/admin/payment-issues?status=open|resolved */
async function listIssues(req, res) {
  const status = req.query.status === 'resolved' ? 'RESOLVED' : 'OPEN';
  try {
    const [rows] = await pool.query(
      `SELECT pi.id, pi.kind, pi.amount, pi.provider, pi.transaction_id AS transactionId, pi.status, pi.resolution,
              pi.refund_ref AS refundRef, pi.note, pi.created_at AS createdAt, pi.resolved_at AS resolvedAt,
              a.full_name AS resolvedBy, o.id AS orderId, o.order_code AS orderCode, o.status AS orderStatus,
              u.full_name AS userName, u.email,
              (SELECT GROUP_CONCAT(oi.course_title ORDER BY oi.id SEPARATOR ', ') FROM order_items oi WHERE oi.order_id = o.id) AS courses
       FROM payment_issues pi
       JOIN orders o ON o.id = pi.order_id
       JOIN users u ON u.id = o.user_id
       LEFT JOIN users a ON a.id = pi.resolved_by
       WHERE pi.status = ? ORDER BY pi.id DESC LIMIT 200`,
      [status],
    );
    return res.json({ issues: rows.map((r) => ({ ...r, amount: Number(r.amount) })) });
  } catch (err) {
    console.error('[admin/payment-issues/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/** Mở khóa học cho đơn đã hủy mà tiền đã về. Trả thông báo lỗi, hoặc null nếu xong. */
async function reopenOrder(issue) {
  const [owned] = await pool.query(
    `SELECT c.title FROM order_items oi JOIN enrollments e ON e.course_id = oi.course_id AND e.user_id = ?
     JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = ?`, [issue.user_id, issue.order_id],
  );
  if (owned.length) return `Học viên đã sở hữu "${owned[0].title}" qua đơn khác. Hãy hoàn tiền cho đơn này.`;
  const { changed } = await markOrderPaid(issue.order_id, {
    transactionId: issue.transaction_id, paymentFeeRate: paymentFeePercent(),
    paymentMethod: issue.provider === 'MOCK' ? null : issue.provider, fromStatuses: ['CANCELLED', 'FAILED'],
  });
  return changed ? null : 'Đơn hàng không còn ở trạng thái đã hủy. Tải lại trang để xem trạng thái mới.';
}

/* PUT /api/admin/payment-issues/:id/resolve  { resolution, refundRef?, note? } */
async function resolveIssue(req, res) {
  const id = parseInt(req.params.id, 10);
  const { resolution } = req.body ?? {};
  const refundRef = text(req.body?.refundRef, 100);
  const note = text(req.body?.note, 500);
  if (!['REFUNDED', 'REOPENED', 'NO_REFUND'].includes(resolution)) return res.status(400).json({ message: 'Chọn cách xử lý' });
  if (resolution === 'REFUNDED' && !refundRef) return res.status(400).json({ message: 'Nhập mã giao dịch hoàn tiền' });
  if (resolution === 'NO_REFUND' && !note) return res.status(400).json({ message: 'Ghi lý do không hoàn tiền' });

  try {
    const [[issue]] = await pool.query(
      `SELECT pi.*, o.user_id, o.order_code FROM payment_issues pi JOIN orders o ON o.id = pi.order_id WHERE pi.id = ?`, [id],
    );
    if (!issue) return res.status(404).json({ message: 'Không tìm thấy khoản cần xử lý' });
    if (resolution === 'REOPENED' && issue.kind !== 'AFTER_CANCEL') {
      return res.status(400).json({ message: 'Chỉ mở lại khóa học được cho đơn trả tiền sau khi đã hủy' });
    }

    // Giữ chỗ bằng UPDATE có điều kiện → 2 admin bấm cùng lúc chỉ 1 người xử lý
    const [r] = await pool.query(
      `UPDATE payment_issues SET status = 'RESOLVED', resolution = ?, refund_ref = ?, note = COALESCE(?, note),
              resolved_by = ?, resolved_at = NOW() WHERE id = ? AND status = 'OPEN'`,
      [resolution, resolution === 'REFUNDED' ? refundRef : null, note || null, req.user.id, id],
    );
    if (!r.affectedRows) return res.status(409).json({ message: 'Khoản này đã được xử lý' });

    if (resolution === 'REOPENED') {
      let problem;
      try { problem = await reopenOrder(issue); }
      catch (err) { console.error('[admin/payment-issues/reopen]', err); problem = 'Chưa mở lại được khóa học. Thử lại sau giây lát.'; }
      if (problem) {
        await pool.query(
          "UPDATE payment_issues SET status = 'OPEN', resolution = NULL, note = ?, resolved_by = NULL, resolved_at = NULL WHERE id = ?",
          [issue.note, id],
        );
        return res.status(409).json({ message: problem });
      }
      announcePaid({ id: issue.order_id, user_id: issue.user_id, order_code: issue.order_code },
        `Đơn hàng #${issue.order_code} đã được mở lại vì chúng tôi đã nhận được tiền. Bắt đầu học ngay!`);
    } else if (resolution === 'REFUNDED') {
      createNotification(issue.user_id, {
        type: 'order_refunded', title: 'Đã hoàn tiền',
        body: `Đã hoàn ${vnd(issue.amount)} cho đơn #${issue.order_code} (mã GD ${refundRef}).`, link: '/me/transactions',
      });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/payment-issues/resolve]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* GET /api/admin/work-queue — những việc đang CHỜ ADMIN, cho huy hiệu ở menu và đầu trang tổng quan */
async function workQueue(_req, res) {
  try {
    const [[q]] = await pool.query(
      `SELECT
         (SELECT COUNT(*) FROM instructor_applications WHERE status = 'PENDING') AS applications,
         (SELECT COUNT(*) FROM courses WHERE status = 'PENDING_REVIEW')          AS courseReviews,
         (SELECT COUNT(*) FROM payment_issues WHERE status = 'OPEN')             AS paymentIssues,
         (SELECT COUNT(*) FROM order_cancel_requests r JOIN orders o ON o.id = r.order_id WHERE ${OPEN_REQUEST}) AS cancelRequests,
         (SELECT COUNT(*) FROM instructor_payouts WHERE status = 'PENDING')      AS payoutsToTransfer,
         (SELECT COUNT(DISTINCT oi.instructor_id) FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'PAID'
          WHERE oi.payout_id IS NULL AND oi.instructor_earning > 0)              AS instructorsUnpaid`,
    );
    return res.json(q);
  } catch (err) {
    console.error('[admin/work-queue]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { listIssues, resolveIssue, workQueue };
