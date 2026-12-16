/**
 * Giảng viên xác nhận tiền học viên chuyển thẳng vào tài khoản mình.
 * Nền tảng không thấy sao kê của giảng viên nên người nhận tiền là người xác nhận; admin xử lý khi có tranh chấp.
 */
const pool = require('../config/db');
const { createNotification } = require('./notificationController');
const { notifyLatest } = require('../services/notify');
const { markOrderPaid } = require('../services/orders');
const { transferContent } = require('../services/payments/bank-transfer');

const FILTERS = {
  reported: "o.status = 'PENDING' AND o.transfer_reported_at IS NOT NULL",
  waiting:  "o.status = 'PENDING' AND o.transfer_reported_at IS NULL",
  paid:     "o.status = 'PAID'",
};

async function countByFilter(instructorId) {
  const [[row]] = await pool.query(
    `SELECT COALESCE(SUM(${FILTERS.reported}), 0) AS reported, COALESCE(SUM(${FILTERS.waiting}), 0) AS waiting,
            COALESCE(SUM(${FILTERS.paid}), 0) AS paid
     FROM orders o WHERE o.payee_id = ?`,
    [instructorId],
  );
  return { reported: Number(row.reported), waiting: Number(row.waiting), paid: Number(row.paid) };
}

/* GET /api/instructor/payments?status=reported|waiting|paid&page=  hoặc ?order=<id> (mở từ thông báo) */
async function listPayments(req, res) {
  const status = Object.hasOwn(FILTERS, req.query.status ?? '') ? req.query.status : 'reported';
  const limit = 20;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const orderId = parseInt(req.query.order, 10) || null;
  try {
    const [rows] = await pool.query(
      `SELECT o.id, o.order_code AS orderCode, o.total_amount AS amount, o.status, o.created_at AS createdAt,
              o.expires_at AS expiresAt, o.transfer_reported_at AS reportedAt, o.paid_at AS paidAt,
              o.payee_bank_name AS bankName, o.payee_account_number AS accountNumber, u.full_name AS buyer
       FROM orders o JOIN users u ON u.id = o.user_id
       WHERE o.payee_id = ? AND ${orderId ? 'o.id = ?' : FILTERS[status]}
       ORDER BY ${status === 'paid' ? 'o.paid_at DESC' : status === 'reported' ? 'o.transfer_reported_at ASC' : 'o.created_at DESC'}, o.id DESC
       LIMIT ? OFFSET ?`,
      orderId ? [req.user.id, orderId, 1, 0] : [req.user.id, limit, (page - 1) * limit],
    );
    const [items] = rows.length ? await pool.query(
      'SELECT order_id, course_title AS title, price FROM order_items WHERE order_id IN (?) ORDER BY id', [rows.map((r) => r.id)],
    ) : [[]];
    const counts = await countByFilter(req.user.id);
    return res.json({
      payments: rows.map((r) => ({
        ...r,
        amount: Math.round(Number(r.amount)),
        content: transferContent(r.orderCode),
        items: items.filter((i) => i.order_id === r.id).map(({ title, price }) => ({ title, price: Number(price) })),
      })),
      counts, page, totalPages: Math.max(1, Math.ceil(counts[status] / limit)),
    });
  } catch (err) {
    console.error('[instructor/payments]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* GET /api/instructor/payments/summary — số đơn cần xác nhận (huy hiệu ở menu) */
async function paymentSummary(req, res) {
  try {
    return res.json(await countByFilter(req.user.id));
  } catch (err) {
    console.error('[instructor/payments/summary]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

const ownOrder = async (req) => {
  const [[order]] = await pool.query(
    'SELECT id, user_id, order_code, status FROM orders WHERE id = ? AND payee_id = ?',
    [parseInt(req.params.id, 10) || 0, req.user.id],
  );
  return order;
};

/* PUT /api/instructor/payments/:id/confirm — đã nhận đủ tiền → mở khóa học cho học viên */
async function confirmPayment(req, res) {
  try {
    const order = await ownOrder(req);
    if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    const { changed } = await markOrderPaid(order.id, { transactionId: `GV-${req.user.id}` });
    if (!changed) return res.status(409).json({ message: 'Đơn hàng không còn chờ thanh toán' });

    await createNotification(order.user_id, {
      type:  'order_paid',
      title: 'Thanh toán thành công',
      body:  `Giảng viên đã nhận được tiền của đơn #${order.order_code}. Bắt đầu học ngay!`,
      link:  '/me',
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[instructor/payments/confirm]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT /api/instructor/payments/:id/not-received — chưa thấy tiền → trả đơn về chờ chuyển khoản, báo học viên */
async function rejectPayment(req, res) {
  try {
    const order = await ownOrder(req);
    if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    const [upd] = await pool.query(
      `UPDATE orders SET transfer_reported_at = NULL, transfer_escalated_at = NULL, expires_at = DATE_ADD(NOW(), INTERVAL 24 HOUR)
       WHERE id = ? AND status = 'PENDING' AND transfer_reported_at IS NOT NULL`,
      [order.id],
    );
    if (!upd.affectedRows) return res.status(409).json({ message: 'Học viên chưa báo chuyển khoản cho đơn này' });

    await notifyLatest(order.user_id, {
      type:  'transfer_not_received',
      title: 'Giảng viên chưa nhận được tiền',
      body:  `Đơn #${order.order_code}: kiểm tra lại số tài khoản, số tiền và nội dung chuyển khoản, rồi báo lại trong 24 giờ.`,
      link:  `/payment/pending/${order.id}`,
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[instructor/payments/not-received]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { listPayments, paymentSummary, confirmPayment, rejectPayment };
