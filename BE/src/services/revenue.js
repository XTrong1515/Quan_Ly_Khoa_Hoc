/**
 * Số liệu doanh thu giảng viên — dùng chung cho trang giảng viên và trang đối soát của admin,
 * nên hai bên luôn khớp nhau. Chỉ tính đơn PAID; số liệu lấy từ order_items đã chụp lúc thanh toán.
 *
 *   gross    = Σ giá bán   fees = Σ phí cổng thanh toán (trừ trước khi chia)
 *   earned   = Σ instructor_earning (đơn PAID) = (gross − fees) × (100 − hoa hồng)%
 *   paidOut  = Σ payout PAID       pending = Σ payout PENDING
 *   balance  = earned − paidOut − pending   (số còn có thể chi trả)
 */
const pool = require('../config/db');

const money = (v) => Math.round(Number(v ?? 0));

async function balances(instructorIds, conn = pool) {
  if (!instructorIds.length) return new Map();
  const [earned] = await conn.query(
    `SELECT oi.instructor_id AS id, SUM(oi.price) AS gross, SUM(oi.payment_fee) AS fees,
            SUM(oi.instructor_earning) AS earned, COUNT(*) AS sales
     FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'PAID'
     WHERE oi.instructor_id IN (?) GROUP BY oi.instructor_id`,
    [instructorIds],
  );
  const [payouts] = await conn.query(
    `SELECT instructor_id AS id,
            SUM(CASE WHEN status = 'PAID' THEN amount ELSE 0 END)    AS paidOut,
            SUM(CASE WHEN status = 'PENDING' THEN amount ELSE 0 END) AS pending
     FROM instructor_payouts WHERE instructor_id IN (?) GROUP BY instructor_id`,
    [instructorIds],
  );
  const e = new Map(earned.map((r) => [r.id, r]));
  const p = new Map(payouts.map((r) => [r.id, r]));
  return new Map(instructorIds.map((id) => {
    const row = {
      gross: money(e.get(id)?.gross), fees: money(e.get(id)?.fees), earned: money(e.get(id)?.earned),
      sales: Number(e.get(id)?.sales ?? 0),
      paidOut: money(p.get(id)?.paidOut), pending: money(p.get(id)?.pending),
    };
    row.balance = row.earned - row.paidOut - row.pending;
    return [id, row];
  }));
}

const balanceOf = async (instructorId, conn) => (await balances([instructorId], conn)).get(instructorId);

/**
 * Từng khóa đã bán của giảng viên (một dòng = một order_item), kèm khoản chi trả chứa nó.
 *  - unpaid: chỉ các khóa CÒN PHẢI trả (đơn PAID, có phần giảng viên, chưa nằm trong khoản chi trả nào)
 *  - payoutId: các khóa trong một khoản chi trả — gồm cả đơn bị hủy sau khi đã chi trả
 */
async function sales({ instructorId = null, payoutId = null, unpaid = false, limit = 200 } = {}) {
  const wheres = ['oi.instructor_id IS NOT NULL']; const params = [];
  if (instructorId) { wheres.push('oi.instructor_id = ?'); params.push(instructorId); }
  if (payoutId) { wheres.push('oi.payout_id = ?'); params.push(payoutId); }
  else wheres.push("o.status = 'PAID'");
  if (unpaid) wheres.push('oi.payout_id IS NULL AND oi.instructor_earning > 0');
  const [rows] = await pool.query(
    `SELECT oi.id, oi.order_id AS orderId, o.order_code AS orderCode, o.status AS orderStatus, o.paid_at AS paidAt,
            oi.course_id AS courseId, oi.course_title AS courseTitle, b.full_name AS buyerName,
            oi.instructor_id AS instructorId, i.full_name AS instructorName,
            oi.price, oi.payment_fee AS fee, oi.commission_rate AS commissionRate, oi.instructor_earning AS earning,
            p.id AS payoutId, p.status AS payoutStatus, p.paid_at AS payoutPaidAt, p.bank_ref AS payoutBankRef
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN users b  ON b.id = o.user_id
     LEFT JOIN users i ON i.id = oi.instructor_id
     LEFT JOIN instructor_payouts p ON p.id = oi.payout_id
     WHERE ${wheres.join(' AND ')}
     ORDER BY o.paid_at DESC, oi.id DESC LIMIT ?`,
    [...params, limit],
  );
  return rows.map((r) => ({
    ...r, price: money(r.price), fee: money(r.fee), earning: money(r.earning), commissionRate: Number(r.commissionRate),
    platformShare: money(r.price) - money(r.fee) - money(r.earning),
  }));
}

/** Tổng phần giảng viên của các khóa chưa chi trả: Map<instructorId, { unpaid, unpaidSales }>. */
async function unpaidTotals(instructorIds, conn = pool) {
  if (!instructorIds.length) return new Map();
  const [rows] = await conn.query(
    `SELECT oi.instructor_id AS id, SUM(oi.instructor_earning) AS unpaid, COUNT(*) AS n
     FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'PAID'
     WHERE oi.instructor_id IN (?) AND oi.payout_id IS NULL AND oi.instructor_earning > 0
     GROUP BY oi.instructor_id`,
    [instructorIds],
  );
  const m = new Map(rows.map((r) => [r.id, r]));
  return new Map(instructorIds.map((id) => [id, { unpaid: money(m.get(id)?.unpaid), unpaidSales: Number(m.get(id)?.n ?? 0) }]));
}

/**
 * Khoản phải khấu trừ ở lần chi trả sau = tiền các khóa chưa trả − số dư thật.
 * > 0 khi đơn bị hủy sau khi đã chi trả, hoặc khi khoản chi trả cũ không gắn được với đơn nào.
 */
const debtOf = (unpaid, balance) => Math.max(0, unpaid - balance);

/** Doanh thu theo ngày trong khoảng [from, to] (YYYY-MM-DD), có điền các ngày không bán được = 0. */
async function dailySeries(instructorId, from, to) {
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(o.paid_at, '%Y-%m-%d') AS day, SUM(oi.price) AS gross, SUM(oi.instructor_earning) AS earned, COUNT(*) AS sales
     FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'PAID'
     WHERE oi.instructor_id = ? AND o.paid_at >= ? AND o.paid_at < DATE_ADD(?, INTERVAL 1 DAY)
     GROUP BY day ORDER BY day`,
    [instructorId, from, to],
  );
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    const r = byDay.get(day);
    out.push({ day, gross: money(r?.gross), earned: money(r?.earned), sales: Number(r?.sales ?? 0) });
  }
  return out;
}

async function byCourse(instructorId, from, to) {
  const [rows] = await pool.query(
    `SELECT c.id, c.title, c.slug, COUNT(*) AS sales, SUM(oi.price) AS gross, SUM(oi.payment_fee) AS fees,
            SUM(oi.instructor_earning) AS earned
     FROM order_items oi
     JOIN orders o  ON o.id = oi.order_id AND o.status = 'PAID'
     JOIN courses c ON c.id = oi.course_id
     WHERE oi.instructor_id = ? AND o.paid_at >= ? AND o.paid_at < DATE_ADD(?, INTERVAL 1 DAY)
     GROUP BY c.id ORDER BY earned DESC`,
    [instructorId, from, to],
  );
  return rows.map((r) => ({ ...r, sales: Number(r.sales), gross: money(r.gross), fees: money(r.fees), earned: money(r.earned) }));
}

/**
 * "Hôm nay" theo đồng hồ của MySQL — cùng múi giờ với paid_at (ghi bằng NOW()).
 * Trước đây lấy new Date().toISOString() (UTC): từ 0h–7h giờ Việt Nam ngày UTC vẫn là hôm qua
 * → doanh thu của hôm nay rơi khỏi khoảng mặc định / biểu đồ.
 */
async function dbToday() {
  const [[{ today }]] = await pool.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today");
  return today;
}

/** Khoảng ngày hợp lệ từ query (?from=&to=), mặc định 30 ngày tính đến `today`, tối đa 366 ngày. */
function parseRange(query, today) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const to = iso.test(query.to ?? '') ? query.to : today;
  const defFrom = new Date(`${to}T00:00:00Z`); defFrom.setUTCDate(defFrom.getUTCDate() - 29);
  let from = iso.test(query.from ?? '') ? query.from : defFrom.toISOString().slice(0, 10);
  if (from > to) from = to;
  const maxFrom = new Date(`${to}T00:00:00Z`); maxFrom.setUTCDate(maxFrom.getUTCDate() - 365);
  if (from < maxFrom.toISOString().slice(0, 10)) from = maxFrom.toISOString().slice(0, 10);
  return { from, to };
}

module.exports = { balances, balanceOf, sales, unpaidTotals, debtOf, dailySeries, byCourse, parseRange, dbToday, money };
