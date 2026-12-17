const pool = require('../config/db');
const revenue = require('../services/revenue');
const { defaultCommission, paymentFeePercent } = require('../services/orders');
const { createNotification } = require('./notificationController');
const { notifyLatest } = require('../services/notify');

const MAX_PAYOUT_ITEMS = 500;

/* ══════════════════════ Giảng viên ══════════════════════ */

/* GET /api/instructor/revenue?from=YYYY-MM-DD&to=YYYY-MM-DD */
async function myRevenue(req, res) {
  try {
    const { from, to } = revenue.parseRange(req.query, await revenue.dbToday());
    const [[me]] = await pool.query('SELECT commission_rate, bank_name, bank_account_number, bank_account_name FROM users WHERE id = ?', [req.user.id]);
    const [summary, totals, sales, series, courses, [payouts]] = await Promise.all([
      revenue.balanceOf(req.user.id),
      revenue.unpaidTotals([req.user.id]),
      revenue.sales({ instructorId: req.user.id, limit: 50 }),
      revenue.dailySeries(req.user.id, from, to),
      revenue.byCourse(req.user.id, from, to),
      pool.query(
        `SELECT id, amount, status, period_from AS periodFrom, period_to AS periodTo, bank_ref AS bankRef, note,
                paid_at AS paidAt, created_at AS createdAt
         FROM instructor_payouts WHERE instructor_id = ? ORDER BY id DESC LIMIT 50`,
        [req.user.id],
      ),
    ]);
    return res.json({
      range: { from, to },
      commissionRate: me.commission_rate === null ? defaultCommission() : Number(me.commission_rate),
      paymentFeePercent: paymentFeePercent(), // tỷ lệ hiện hành cho đơn MỚI; đơn cũ đã chụp tỷ lệ lúc bán
      summary,
      debt: revenue.debtOf(totals.get(req.user.id).unpaid, summary.balance), // sẽ trừ vào lần chi trả sau
      // Không gửi danh tính người mua: giảng viên chỉ cần biết khóa nào bán, được bao nhiêu, đã nhận chưa
      sales: sales.map(({ buyerName, instructorName, ...row }) => row),
      series,
      courses,
      payouts: payouts.map((p) => ({ ...p, amount: revenue.money(p.amount) })),
      bankReady: Boolean(me.bank_name && me.bank_account_number && me.bank_account_name),
    });
  } catch (err) {
    console.error('[instructor/revenue]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* GET /api/instructor/profile */
async function getProfile(req, res) {
  try {
    const [[u]] = await pool.query(
      `SELECT full_name AS name, email, headline, bio, bank_name AS bankName,
              bank_account_number AS bankAccountNumber, bank_account_name AS bankAccountName
       FROM users WHERE id = ?`,
      [req.user.id],
    );
    return res.json({ profile: u });
  } catch (err) {
    console.error('[instructor/profile]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT /api/instructor/profile  { headline, bio, bankName, bankAccountNumber, bankAccountName } */
async function updateProfile(req, res) {
  const b = req.body ?? {};
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
  const headline = str(b.headline, 255);
  const bio = str(b.bio, 3000);
  const bankName = str(b.bankName, 100);
  const bankAccountNumber = typeof b.bankAccountNumber === 'string' ? b.bankAccountNumber.replace(/\s+/g, '') : null;
  const bankAccountName = str(b.bankAccountName, 100);

  if (bankAccountNumber && !/^\d{6,20}$/.test(bankAccountNumber)) {
    return res.status(400).json({ message: 'Số tài khoản chỉ gồm 6–20 chữ số' });
  }
  try {
    await pool.query(
      `UPDATE users SET headline = ?, bio = ?, bank_name = ?, bank_account_number = ?, bank_account_name = ? WHERE id = ?`,
      [headline || null, bio || null, bankName || null, bankAccountNumber || null, bankAccountName ? bankAccountName.toUpperCase() : null, req.user.id],
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error('[instructor/profile:update]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ══════════════════════ Admin — đối soát & chi trả ══════════════════════ */

const bankLine = (u) => (u.bank_name && u.bank_account_number && u.bank_account_name
  ? `${u.bank_name} · ${u.bank_account_number} · ${u.bank_account_name}` : null);

/* GET /api/admin/payouts/summary — số dư từng giảng viên */
async function payoutSummary(req, res) {
  try {
    const [instructors] = await pool.query(
      `SELECT id, full_name AS name, email, commission_rate, bank_name, bank_account_number, bank_account_name
       FROM users WHERE role = 'INSTRUCTOR' ORDER BY full_name`,
    );
    const ids = instructors.map((i) => i.id);
    const [map, unpaid] = await Promise.all([revenue.balances(ids), revenue.unpaidTotals(ids)]);
    const rows = instructors.map((i) => ({
      id: i.id, name: i.name, email: i.email,
      commissionRate: i.commission_rate === null ? defaultCommission() : Number(i.commission_rate),
      customRate: i.commission_rate !== null,
      bank: bankLine(i),
      ...map.get(i.id),
      unpaidSales: unpaid.get(i.id).unpaidSales,
      debt: revenue.debtOf(unpaid.get(i.id).unpaid, map.get(i.id).balance),
    })).sort((a, b) => b.balance - a.balance);

    const totals = rows.reduce((t, r) => ({
      gross: t.gross + r.gross, fees: t.fees + r.fees, earned: t.earned + r.earned, paidOut: t.paidOut + r.paidOut,
      pending: t.pending + r.pending, balance: t.balance + r.balance,
    }), { gross: 0, fees: 0, earned: 0, paidOut: 0, pending: 0, balance: 0 });
    // Phần nền tảng thực giữ = giá bán − phí cổng − phần giảng viên
    totals.platformShare = totals.gross - totals.fees - totals.earned;

    return res.json({
      defaultCommission: defaultCommission(), paymentFeePercent: paymentFeePercent(), totals, instructors: rows,
    });
  } catch (err) {
    console.error('[admin/payouts/summary]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* GET /api/admin/payouts?status=PENDING|PAID */
async function listPayouts(req, res) {
  const status = ['PENDING', 'PAID'].includes(req.query.status) ? req.query.status : null;
  try {
    const [rows] = await pool.query(
      `SELECT p.id, p.instructor_id AS instructorId, u.full_name AS instructorName, u.email,
              p.amount, p.status, p.period_from AS periodFrom, p.period_to AS periodTo,
              p.bank_snapshot AS bank, p.bank_ref AS bankRef, p.note, p.paid_at AS paidAt, p.created_at AS createdAt,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.payout_id = p.id) AS itemCount
       FROM instructor_payouts p JOIN users u ON u.id = p.instructor_id
       ${status ? 'WHERE p.status = ?' : ''}
       ORDER BY p.status = 'PENDING' DESC, p.id DESC LIMIT 200`,
      status ? [status] : [],
    );
    return res.json({ payouts: rows.map((r) => ({ ...r, amount: revenue.money(r.amount) })) });
  } catch (err) {
    console.error('[admin/payouts/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* GET /api/admin/payouts/sales?unpaid=1 | ?instructorId= | ?payoutId= — từng khóa đã bán đứng sau các con số */
async function listSales(req, res) {
  const int = (v) => { const n = parseInt(v, 10); return Number.isInteger(n) && n > 0 ? n : null; };
  try {
    const rows = await revenue.sales({
      instructorId: int(req.query.instructorId), payoutId: int(req.query.payoutId),
      unpaid: req.query.unpaid === '1', limit: MAX_PAYOUT_ITEMS,
    });
    return res.json({ sales: rows });
  } catch (err) {
    console.error('[admin/payouts/sales]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* POST /api/admin/payouts/remind-bank  { instructorId } — giảng viên chưa có tài khoản thì không chi trả được */
async function remindBank(req, res) {
  const id = parseInt(req.body?.instructorId, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ message: 'Thiếu giảng viên' });
  try {
    const [[u]] = await pool.query(
      "SELECT id, bank_name, bank_account_number, bank_account_name FROM users WHERE id = ? AND role = 'INSTRUCTOR'", [id],
    );
    if (!u) return res.status(404).json({ message: 'Không tìm thấy giảng viên' });
    if (bankLine(u)) return res.status(409).json({ message: 'Giảng viên đã có tài khoản ngân hàng' });
    const { balance } = await revenue.balanceOf(id);
    await notifyLatest(id, {
      type: 'bank_missing',
      title: 'Cần tài khoản ngân hàng để nhận tiền',
      body: `Bạn có ${Math.max(0, balance).toLocaleString('vi-VN')}đ chờ chi trả nhưng chưa khai báo tài khoản ngân hàng. Cập nhật để nhận tiền.`,
      link: '/instructor/profile',
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/payouts/remind-bank]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * POST /api/admin/payouts  { instructorId, itemIds: [order_items.id], expectedAmount?, note? }
 * Số tiền do server tính = Σ phần giảng viên của các khóa được chọn − khoản phải khấu trừ.
 * expectedAmount là số admin đang nhìn thấy: lệch (đơn vừa bị hủy / vừa được trả) → 409, không tạo.
 */
async function createPayout(req, res) {
  const instructorId = parseInt(req.body?.instructorId, 10);
  const itemIds = Array.isArray(req.body?.itemIds)
    ? [...new Set(req.body.itemIds.map(Number))].filter((n) => Number.isInteger(n) && n > 0) : [];
  const expected = req.body?.expectedAmount === undefined ? null : Math.round(Number(req.body.expectedAmount));
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : null;
  if (!Number.isInteger(instructorId)) return res.status(400).json({ message: 'Thiếu giảng viên' });
  if (!itemIds.length) return res.status(400).json({ message: 'Chọn ít nhất một đơn để chi trả' });
  if (itemIds.length > MAX_PAYOUT_ITEMS) return res.status(400).json({ message: `Mỗi lần chi trả tối đa ${MAX_PAYOUT_ITEMS} đơn` });

  const conn = await pool.getConnection();
  const fail = async (status, body) => { await conn.rollback(); return res.status(status).json(body); };
  try {
    await conn.beginTransaction();
    // Khóa dòng giảng viên → 2 admin tạo chi trả cùng lúc không trả trùng một đơn
    const [[u]] = await conn.query(
      "SELECT id, full_name, bank_name, bank_account_number, bank_account_name FROM users WHERE id = ? AND role = 'INSTRUCTOR' FOR UPDATE",
      [instructorId],
    );
    if (!u) return await fail(404, { message: 'Không tìm thấy giảng viên' });
    const bank = bankLine(u);
    if (!bank) return await fail(400, { message: 'Giảng viên chưa cập nhật tài khoản ngân hàng' });

    // Khóa luôn các đơn → admin khác không hủy đơn giữa chừng
    const [items] = await conn.query(
      `SELECT oi.id, oi.instructor_earning AS earning, DATE_FORMAT(o.paid_at, '%Y-%m-%d') AS day
       FROM orders o JOIN order_items oi ON oi.order_id = o.id
       WHERE oi.id IN (?) AND oi.instructor_id = ? AND oi.payout_id IS NULL AND oi.instructor_earning > 0 AND o.status = 'PAID'
       FOR UPDATE`,
      [itemIds, instructorId],
    );
    if (items.length !== itemIds.length) {
      return await fail(409, { message: 'Có đơn vừa được chi trả hoặc vừa bị hủy. Tải lại danh sách rồi thử lại.' });
    }

    const { balance } = await revenue.balanceOf(instructorId, conn);
    const { unpaid } = (await revenue.unpaidTotals([instructorId], conn)).get(instructorId);
    const debt = revenue.debtOf(unpaid, balance);
    const amount = items.reduce((t, i) => t + revenue.money(i.earning), 0) - debt;
    if (amount <= 0) {
      return await fail(400, { message: `Các đơn đã chọn chưa đủ bù khoản cần khấu trừ ${debt.toLocaleString('vi-VN')}đ. Chọn thêm đơn.` });
    }
    if (expected !== null && expected !== amount) {
      return await fail(409, { message: `Số tiền đã thay đổi, hiện là ${amount.toLocaleString('vi-VN')}đ. Tải lại rồi thử lại.`, amount });
    }

    const days = items.map((i) => i.day).filter(Boolean).sort();
    const [r] = await conn.query(
      `INSERT INTO instructor_payouts (instructor_id, amount, period_from, period_to, bank_snapshot, note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [instructorId, amount, days[0] ?? null, days.at(-1) ?? null, bank, note, req.user.id],
    );
    await conn.query('UPDATE order_items SET payout_id = ? WHERE id IN (?)', [r.insertId, itemIds]);
    await conn.commit();
    return res.status(201).json({ id: r.insertId, amount });
  } catch (err) {
    await conn.rollback();
    console.error('[admin/payouts/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally {
    conn.release();
  }
}


/**
 * POST /api/admin/payouts/recover  { instructorId, amount, bankRef, note? }
 * Giảng viên chuyển lại phần đã nhận của đơn bị hủy. Ghi thành khoản chi trả ÂM đã hoàn tất → số dư và khoản
 * khấu trừ tự về đúng. Không có đường này thì giảng viên ngừng bán sẽ nợ mãi và không đổi được vai trò.
 */
async function recoverDebt(req, res) {
  const instructorId = parseInt(req.body?.instructorId, 10);
  const amount  = Math.round(Number(req.body?.amount));
  const bankRef = typeof req.body?.bankRef === 'string' ? req.body.bankRef.trim().slice(0, 100) : '';
  const note    = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
  if (!Number.isInteger(instructorId)) return res.status(400).json({ message: 'Thiếu giảng viên' });
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ message: 'Số tiền thu hồi phải lớn hơn 0' });
  if (!bankRef) return res.status(400).json({ message: 'Nhập mã giao dịch giảng viên chuyển lại' });

  const conn = await pool.getConnection();
  const fail = async (status, message) => { await conn.rollback(); return res.status(status).json({ message }); };
  try {
    await conn.beginTransaction();
    const [[u]] = await conn.query("SELECT id FROM users WHERE id = ? AND role = 'INSTRUCTOR' FOR UPDATE", [instructorId]);
    if (!u) return await fail(404, 'Không tìm thấy giảng viên');
    const { balance } = await revenue.balanceOf(instructorId, conn);
    const { unpaid } = (await revenue.unpaidTotals([instructorId], conn)).get(instructorId);
    const debt = revenue.debtOf(unpaid, balance);
    if (amount > debt) return await fail(409, `Giảng viên chỉ còn nợ ${debt.toLocaleString('vi-VN')}đ. Tải lại rồi thử lại.`);
    const [r] = await conn.query(
      `INSERT INTO instructor_payouts (instructor_id, amount, status, bank_ref, note, created_by, paid_by, paid_at)
       VALUES (?, ?, 'PAID', ?, ?, ?, ?, NOW())`,
      [instructorId, -amount, bankRef, note || 'Giảng viên chuyển lại phần đã nhận của đơn bị hủy', req.user.id, req.user.id],
    );
    await conn.commit();
    await createNotification(instructorId, {
      type: 'debt_recovered',
      title: 'Đã ghi nhận khoản bạn chuyển lại',
      body: `LearningJS đã nhận lại ${amount.toLocaleString('vi-VN')}đ (mã GD ${bankRef}). Khoản này không còn bị khấu trừ vào lần chi trả sau.`,
      link: '/instructor/revenue',
    });
    return res.status(201).json({ id: r.insertId });
  } catch (err) {
    await conn.rollback();
    console.error('[admin/payouts/recover]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally {
    conn.release();
  }
}

/* PUT /api/admin/payouts/:id/paid  { bankRef } */
async function markPayoutPaid(req, res) {
  const id = parseInt(req.params.id, 10);
  const bankRef = typeof req.body?.bankRef === 'string' ? req.body.bankRef.trim().slice(0, 100) : '';
  if (!bankRef) return res.status(400).json({ message: 'Nhập mã giao dịch chuyển khoản' });
  try {
    const [r] = await pool.query(
      "UPDATE instructor_payouts SET status = 'PAID', bank_ref = ?, paid_at = NOW(), paid_by = ? WHERE id = ? AND status = 'PENDING'",
      [bankRef, req.user.id, id],
    );
    if (!r.affectedRows) return res.status(409).json({ message: 'Khoản chi trả không ở trạng thái chờ' });
    const [[p]] = await pool.query('SELECT instructor_id, amount FROM instructor_payouts WHERE id = ?', [id]);
    await createNotification(p.instructor_id, {
      type: 'payout_paid',
      title: 'Đã chi trả doanh thu',
      body: `LearningJS đã chuyển ${revenue.money(p.amount).toLocaleString('vi-VN')}đ vào tài khoản của bạn (mã GD ${bankRef}).`,
      link: '/instructor/revenue',
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/payouts/paid]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* DELETE /api/admin/payouts/:id — hủy khoản chưa chi */
async function cancelPayout(req, res) {
  try {
    const [r] = await pool.query("DELETE FROM instructor_payouts WHERE id = ? AND status = 'PENDING'", [parseInt(req.params.id, 10)]);
    if (!r.affectedRows) return res.status(409).json({ message: 'Chỉ hủy được khoản đang chờ' });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/payouts/cancel]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT /api/admin/users/:id/commission  { rate: 0–100 | null } — tỷ lệ riêng cho 1 giảng viên */
async function setCommission(req, res) {
  const id = parseInt(req.params.id, 10);
  const raw = req.body?.rate;
  const rate = raw === null || raw === '' ? null : Number(raw);
  if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
    return res.status(400).json({ message: 'Tỷ lệ hoa hồng từ 0 đến 100 (%)' });
  }
  try {
    const [r] = await pool.query("UPDATE users SET commission_rate = ? WHERE id = ? AND role = 'INSTRUCTOR'", [rate, id]);
    if (!r.affectedRows) return res.status(404).json({ message: 'Không tìm thấy giảng viên' });
    return res.json({ ok: true, rate });
  } catch (err) {
    console.error('[admin/users/commission]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = {
  myRevenue, getProfile, updateProfile,
  payoutSummary, listPayouts, listSales, remindBank, createPayout, recoverDebt, markPayoutPaid, cancelPayout, setCommission,
};
