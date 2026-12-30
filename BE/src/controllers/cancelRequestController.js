/**
 * Yêu cầu hủy đơn: học viên gửi / thu hồi (/api/orders/:id/cancel-request), admin duyệt / từ chối (/api/admin/cancel-requests).
 */
const pool = require('../config/db');
const { createNotification } = require('./notificationController');
const { cancelOrder } = require('../services/order-cancel');
const { checkOpenAttempts, ORDER_COLS } = require('../services/payments/settlement');
const {
  REASONS, MAX_PER_ORDER, OPEN, TYPE, linkOf, reasonLabel, notifyAdmins, clearAdminNotice,
} = require('../services/cancel-requests');

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ── Học viên ─────────────────────────────────────────────────── */

/* POST /api/orders/:id/cancel-request  { reason, note? } */
async function createRequest(req, res) {
  const orderId = parseInt(req.params.id, 10);
  const reason = String(req.body?.reason ?? '');
  const note = text(req.body?.note, 500);
  if (!Object.hasOwn(REASONS, reason)) return res.status(400).json({ message: 'Chọn lý do hủy đơn' });
  if (reason === 'OTHER' && !note) return res.status(400).json({ message: 'Viết rõ lý do hủy đơn' });

  let conn;
  try {
    const [[seen]] = await pool.query(`SELECT ${ORDER_COLS} FROM orders WHERE id = ? AND user_id = ?`, [orderId, req.user.id]);
    if (!seen) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    // Có thể vừa trả tiền ở tab ZaloPay → hỏi lại cổng để học viên biết đơn đã được trả trước khi xin hủy
    if (seen.status === 'PENDING') {
      await checkOpenAttempts(seen);
      const [[now]] = await pool.query('SELECT status FROM orders WHERE id = ?', [orderId]);
      if (now.status === 'PAID') {
        return res.status(409).json({
          message: 'Cổng thanh toán xác nhận đơn này đã được trả tiền và khóa học đã mở. Nếu vẫn muốn hủy, gửi yêu cầu từ trang Đơn hàng.',
          code: 'ORDER_ALREADY_PAID',
        });
      }
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();
    const stop = async (status, message) => { await conn.rollback(); return res.status(status).json({ message }); };
    // Khóa dòng đơn → bấm gửi 2 lần chỉ tạo 1 yêu cầu
    const [[order]] = await conn.query('SELECT id, order_code, status, total_amount FROM orders WHERE id = ? FOR UPDATE', [orderId]);
    if (!['PENDING', 'PAID'].includes(order.status)) return await stop(409, 'Đơn này đã kết thúc, không cần hủy nữa');
    if (order.status === 'PAID' && Number(order.total_amount) === 0) return await stop(409, 'Đơn miễn phí không có khoản nào cần hoàn, không cần hủy');
    const [past] = await conn.query('SELECT status FROM order_cancel_requests WHERE order_id = ?', [orderId]);
    if (past.some((r) => r.status === 'PENDING')) return await stop(409, 'Đơn này đã có yêu cầu hủy đang chờ duyệt');
    if (past.length >= MAX_PER_ORDER) return await stop(409, `Đơn này đã gửi yêu cầu hủy ${MAX_PER_ORDER} lần nên không gửi thêm được nữa`);

    const [created] = await conn.query(
      'INSERT INTO order_cancel_requests (order_id, user_id, order_status, reason, note) VALUES (?, ?, ?, ?, ?)',
      [orderId, req.user.id, order.status, reason, note || null],
    );
    await conn.commit();

    const [[user]] = await pool.query('SELECT full_name AS name FROM users WHERE id = ?', [req.user.id]);
    await notifyAdmins({ id: created.insertId, userName: user.name, orderCode: order.order_code, paid: order.status === 'PAID', reason, note })
      .catch((err) => console.error('[cancel-requests/notify]', err));
    return res.status(201).json({ id: created.insertId });
  } catch (err) {
    await conn?.rollback().catch(() => {});
    console.error('[cancel-requests/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally {
    conn?.release();
  }
}

/* DELETE /api/orders/:id/cancel-request — học viên đổi ý, giữ lại đơn */
async function withdrawRequest(req, res) {
  const orderId = parseInt(req.params.id, 10);
  try {
    const [[request]] = await pool.query(
      "SELECT id FROM order_cancel_requests WHERE order_id = ? AND user_id = ? AND status = 'PENDING'", [orderId, req.user.id],
    );
    // UPDATE có điều kiện: admin vừa duyệt thì không ghi đè thành "đã thu hồi"
    const [r] = request
      ? await pool.query("UPDATE order_cancel_requests SET status = 'WITHDRAWN', handled_at = NOW() WHERE id = ? AND status = 'PENDING'", [request.id])
      : [{ affectedRows: 0 }];
    if (!r.affectedRows) return res.status(409).json({ message: 'Yêu cầu hủy không còn chờ duyệt. Xem lại trạng thái đơn hàng.' });
    await pool.query('DELETE FROM notifications WHERE type = ? AND link = ?', [TYPE, linkOf(request.id)]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[cancel-requests/withdraw]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── Admin ────────────────────────────────────────────────────── */

const PAGE_SIZE = 20;

/* GET /api/admin/cancel-requests?status=open|done&page | ?id=   (id: mở từ thông báo, bất kể trạng thái) */
async function listRequests(req, res) {
  const id = Number(req.query.id) || null;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const done = req.query.status === 'done';
  // Yêu cầu học viên tự thu hồi không phải việc admin đã xử lý → không hiện trong "Đã xử lý"
  const [where, params] = id ? ['r.id = ?', [id]] : [done ? "r.status IN ('APPROVED','REJECTED')" : OPEN, []];
  try {
    const [[{ total }]] = await pool.query(
      `SELECT COUNT(*) AS total FROM order_cancel_requests r JOIN orders o ON o.id = r.order_id WHERE ${where}`, params,
    );
    const [requests] = await pool.query(
      `SELECT r.id, r.order_id AS orderId, r.reason, r.note, r.order_status AS statusWhenSent, r.admin_note AS adminNote,
              r.created_at AS createdAt, r.handled_at AS handledAt, a.full_name AS handledBy,
              IF(r.status = 'PENDING' AND o.status NOT IN ('PENDING','PAID'), 'CLOSED', r.status) AS status,
              o.order_code AS orderCode, o.status AS orderStatus, o.total_amount AS amount, o.payment_method AS paymentMethod,
              o.transaction_id AS transactionId, o.paid_at AS paidAt, o.created_at AS orderedAt,
              u.full_name AS userName, u.email
       FROM order_cancel_requests r
       JOIN orders o ON o.id = r.order_id
       JOIN users u ON u.id = r.user_id
       LEFT JOIN users a ON a.id = r.handled_by
       WHERE ${where}
       ORDER BY ${done ? 'r.handled_at DESC, r.id DESC' : 'r.created_at, r.id'} LIMIT ? OFFSET ?`, // chờ lâu nhất đứng đầu
      [...params, PAGE_SIZE, (page - 1) * PAGE_SIZE],
    );
    // Thông tin để quyết định: đã học tới đâu, đã nhận chứng nhận chưa, tiền đã chi cho giảng viên chưa
    const [items] = requests.length ? await pool.query(
      `SELECT oi.order_id AS orderId, oi.course_title AS title, oi.price, i.full_name AS instructorName,
              e.progress_percent AS progress, cert.id IS NOT NULL AS hasCertificate, p.status AS payoutStatus
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN users i ON i.id = oi.instructor_id
       LEFT JOIN enrollments e ON e.user_id = o.user_id AND e.course_id = oi.course_id AND e.order_id = o.id
       LEFT JOIN certificates cert ON cert.user_id = o.user_id AND cert.course_id = oi.course_id
       LEFT JOIN instructor_payouts p ON p.id = oi.payout_id
       WHERE oi.order_id IN (?) ORDER BY oi.id`, [requests.map((r) => r.orderId)],
    ) : [[]];
    return res.json({
      requests: requests.map((r) => ({
        ...r, amount: Number(r.amount), reasonLabel: reasonLabel(r.reason),
        items: items.filter((i) => i.orderId === r.orderId).map(({ orderId: _o, ...i }) => ({
          ...i, price: Number(i.price), progress: i.progress === null ? null : Number(i.progress), hasCertificate: Boolean(i.hasCertificate),
        })),
      })),
      total, page, totalPages: Math.ceil(total / PAGE_SIZE),
    });
  } catch (err) {
    console.error('[admin/cancel-requests/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT /api/admin/cancel-requests/:id/approve  { orderStatus, refundRef?, note? } */
async function approveRequest(req, res) {
  const id = parseInt(req.params.id, 10);
  const { orderStatus } = req.body ?? {};
  if (!['PENDING', 'PAID'].includes(orderStatus)) return res.status(400).json({ message: 'Thiếu trạng thái đơn đang xem' });
  try {
    const [[request]] = await pool.query('SELECT order_id FROM order_cancel_requests WHERE id = ?', [id]);
    if (!request) return res.status(404).json({ message: 'Không tìm thấy yêu cầu hủy' });
    const result = await cancelOrder({
      orderId: request.order_id, requestId: id, adminId: req.user.id, expectedStatus: orderStatus,
      refundRef: req.body.refundRef, adminNote: req.body.note,
    });
    if (result.error) return res.status(result.error.status).json({ message: result.error.message, code: result.error.code });
    return res.json({ ok: true, refundPending: result.refundPending });
  } catch (err) {
    console.error('[admin/cancel-requests/approve]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT /api/admin/cancel-requests/:id/reject  { note } — đơn giữ nguyên */
async function rejectRequest(req, res) {
  const id = parseInt(req.params.id, 10);
  const note = text(req.body?.note, 500);
  if (!note) return res.status(400).json({ message: 'Ghi lý do từ chối — học viên sẽ nhận được lý do này' });
  try {
    const [[request]] = await pool.query(
      'SELECT r.user_id, o.order_code FROM order_cancel_requests r JOIN orders o ON o.id = r.order_id WHERE r.id = ?', [id],
    );
    if (!request) return res.status(404).json({ message: 'Không tìm thấy yêu cầu hủy' });
    const [r] = await pool.query(
      `UPDATE order_cancel_requests r JOIN orders o ON o.id = r.order_id
       SET r.status = 'REJECTED', r.admin_note = ?, r.handled_by = ?, r.handled_at = NOW() WHERE r.id = ? AND ${OPEN}`,
      [note, req.user.id, id],
    );
    if (!r.affectedRows) {
      return res.status(409).json({ message: 'Yêu cầu này không còn chờ duyệt: học viên đã thu hồi hoặc admin khác đã xử lý.', code: 'REQUEST_CLOSED' });
    }
    clearAdminNotice([id]);
    createNotification(request.user_id, {
      type: 'cancel_request_rejected', title: 'Yêu cầu hủy đơn chưa được chấp nhận',
      body: `Đơn hàng #${request.order_code} được giữ nguyên. Lý do: ${note}`, link: '/me/orders',
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/cancel-requests/reject]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { createRequest, withdrawRequest, listRequests, approveRequest, rejectRequest };
