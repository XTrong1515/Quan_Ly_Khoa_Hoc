/**
 * Tiền đã về thì không được im lặng bỏ qua: học viên trả rồi đóng trình duyệt, trả sau khi đơn đã hủy, trả 2 lần,
 * admin hủy đơn đã trả. fetch tới ZaloPay được giả lập theo app_trans_id — không gọi sandbox thật.
 */
const request = require('supertest');
const app     = require('../src/app');
const zalopay = require('../src/services/payments/zalopay');
const { reconcileOpenAttempts } = require('../src/services/payments/settlement');
const { cancelExpiredOrders } = require('../src/jobs/expireOrders');
const { pool, resetDb, createUser, authHeader, createCourse, createOrder } = require('./helpers');

const PRICE = 300000;
const realFetch = global.fetch;
let gateway = {}; // app_trans_id → 'PAID' | 'FAILED' | 'DOWN' (mặc định: đang xử lý)
let txSeq = 900000;
const txOf = {};

beforeAll(async () => {
  await resetDb();
  Object.assign(process.env, { ZALOPAY_APP_ID: '2554', ZALOPAY_KEY1: 'k1', ZALOPAY_KEY2: 'k2', ZALOPAY_CALLBACK_URL: '' });
  global.fetch = jest.fn(async (url, init) => {
    const body = Object.fromEntries(new URLSearchParams(init.body));
    const json = (data) => ({ ok: true, json: async () => data });
    if (url.endsWith('/create')) return json({ return_code: 1, order_url: `https://zlp.test/${body.app_trans_id}` });
    const state = gateway[body.app_trans_id];
    if (state === 'DOWN') throw new Error('timeout');
    if (state === 'PAID') { txOf[body.app_trans_id] ??= ++txSeq; return json({ return_code: 1, amount: PRICE, zp_trans_id: txOf[body.app_trans_id] }); }
    return json({ return_code: state === 'FAILED' ? 2 : 3, amount: 0, zp_trans_id: 0 });
  });
});
afterAll(async () => {
  global.fetch = realFetch;
  Object.assign(process.env, { ZALOPAY_APP_ID: '', ZALOPAY_KEY1: '', ZALOPAY_KEY2: '' });
  await pool.end();
});

let admin; let teacher; let course;
beforeAll(async () => {
  admin = await createUser({ role: 'ADMIN' });
  teacher = await createUser({ role: 'INSTRUCTOR' });
  course = await createCourse({ status: 'PUBLISHED', price: PRICE, instructor: teacher });
});
beforeEach(() => { gateway = {}; jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

const one = async (sql, params) => (await pool.query(sql, params))[0][0];
const orderRow = (id) => one('SELECT * FROM orders WHERE id = ?', [id]);
const enrolled = async (user) => (await one('SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ? AND course_id = ?', [user.id, course.id])).n;
const issuesOf = async (id) => (await pool.query('SELECT * FROM payment_issues WHERE order_id = ? ORDER BY id', [id]))[0];
const as = (user) => ({
  post: (url, body = {}) => request(app).post(url).set(authHeader(user)).send(body),
  put: (url, body = {}) => request(app).put(url).set(authHeader(user)).send(body),
  get: (url) => request(app).get(url).set(authHeader(user)),
});
/** Mở cổng, trả về app_trans_id của giao dịch vừa tạo. */
const openGateway = async (user, order) => {
  const res = await as(user).post(`/api/orders/${order.id}/pay`);
  expect(res.status).toBe(200);
  return res.body.paymentUrl.split('/').pop();
};
const tick = () => new Promise((r) => { setTimeout(r, 60); }); // thông báo gửi sau khi trả response

describe('Trả tiền rồi đóng trình duyệt, không có callback', () => {
  it('job hỏi lại cổng → đơn PAID, mở khóa; chạy lại không xử lý trùng', async () => {
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id]);
    gateway[await openGateway(buyer, order)] = 'PAID';
    await pool.query('UPDATE payment_attempts SET created_at = NOW() - INTERVAL 5 MINUTE WHERE order_id = ?', [order.id]);

    await reconcileOpenAttempts();
    await reconcileOpenAttempts();
    expect(await orderRow(order.id)).toMatchObject({ status: 'PAID', payment_method: 'ZALOPAY' });
    expect(await enrolled(buyer)).toBe(1);
    expect(await issuesOf(order.id)).toHaveLength(0);
  });

  it('đơn quá 24h nhưng đã trả → mở khóa thay vì tự hủy; chưa trả → hủy kèm lý do', async () => {
    const [paid, unpaid] = [await createUser(), await createUser()];
    const a = await createOrder(paid, [course.id]);
    const b = await createOrder(unpaid, [course.id]);
    gateway[await openGateway(paid, a)] = 'PAID';
    await openGateway(unpaid, b);
    await pool.query('UPDATE orders SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE id IN (?)', [[a.id, b.id]]);

    await cancelExpiredOrders();
    expect((await orderRow(a.id)).status).toBe('PAID');
    expect(await enrolled(paid)).toBe(1);
    expect(await orderRow(b.id)).toMatchObject({ status: 'CANCELLED', cancel_reason: 'Quá 24h chưa thanh toán' });
  });

  it('cổng không phản hồi → chưa kết luận, không hủy; quá hạn thêm 1 ngày thì hủy', async () => {
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id]);
    gateway[await openGateway(buyer, order)] = 'DOWN';
    await pool.query('UPDATE orders SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [order.id]);
    await cancelExpiredOrders();
    expect((await orderRow(order.id)).status).toBe('PENDING');
    await pool.query('UPDATE orders SET expires_at = NOW() - INTERVAL 25 HOUR WHERE id = ?', [order.id]);
    await cancelExpiredOrders();
    expect((await orderRow(order.id)).status).toBe('CANCELLED');
  });

  it('học viên bấm "kiểm tra lại" / "thanh toán" / "hủy" khi đã trả → nhận đúng là đã trả, không mở giao dịch mới', async () => {
    for (const action of ['check', 'pay', 'cancel-request']) {
      const buyer = await createUser();
      const order = await createOrder(buyer, [course.id]);
      gateway[await openGateway(buyer, order)] = 'PAID';
      const res = await as(buyer).post(`/api/orders/${order.id}/${action}`, { reason: 'MISTAKE' });
      if (action === 'check') expect(res.body).toEqual({ status: 'PAID' });
      else expect([res.status, res.body.code]).toEqual([409, 'ORDER_ALREADY_PAID']);
      expect(await enrolled(buyer)).toBe(1);
      expect((await one('SELECT COUNT(*) AS n FROM payment_attempts WHERE order_id = ?', [order.id])).n).toBe(1);
    }
  });

  it('không kiểm tra được đơn của người khác', async () => {
    const order = await createOrder(await createUser(), [course.id]);
    expect((await as(await createUser()).post(`/api/orders/${order.id}/check`)).status).toBe(404);
  });
});

describe('Trả tiền sau khi đơn đã hủy', () => {
  const payAfterCancel = async () => {
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id]);
    const ref = await openGateway(buyer, order);
    expect((await as(admin).put(`/api/admin/orders/${order.id}/cancel`)).status).toBe(200);
    gateway[ref] = 'PAID';
    const verify = await as(buyer).post('/api/orders/verify', { apptransid: ref });
    return { buyer, order, ref, verify };
  };

  it('không báo "thất bại, trả lại đi": PAID_AFTER_CANCEL, ghi 1 khoản cần xử lý, báo admin + học viên đúng 1 lần', async () => {
    const { buyer, order, ref, verify } = await payAfterCancel();
    expect(verify.body).toMatchObject({ success: false, status: 'PAID_AFTER_CANCEL', courseIds: [course.id] });
    await as(buyer).post('/api/orders/verify', { apptransid: ref });
    expect(await issuesOf(order.id)).toEqual([expect.objectContaining({ kind: 'AFTER_CANCEL', status: 'OPEN', provider: 'ZALOPAY' })]);
    expect(await enrolled(buyer)).toBe(0);
    const count = async (u, type) => (await one('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = ?', [u.id, type])).n;
    expect(await count(buyer, 'payment_issue')).toBe(1);
    const note = await one("SELECT title, body FROM notifications WHERE user_id = ? AND type = 'payment_after_cancel' ORDER BY id DESC LIMIT 1", [admin.id]);
    expect(note.title).toContain('ZaloPay');
    expect(note.title).not.toContain('VNPay');
  });

  it('admin mở lại khóa học → PAID đúng giao dịch, giảng viên được ghi nhận phần của mình, xử lý lần 2 → 409', async () => {
    const { buyer, order, ref } = await payAfterCancel();
    const [issue] = await issuesOf(order.id);
    expect((await as(admin).put(`/api/admin/payment-issues/${issue.id}/resolve`, { resolution: 'REOPENED' })).status).toBe(200);
    expect(await orderRow(order.id)).toMatchObject({ status: 'PAID', transaction_id: String(txOf[ref]), cancel_reason: null });
    expect(await enrolled(buyer)).toBe(1);
    expect(Number((await one('SELECT instructor_earning AS e FROM order_items WHERE order_id = ?', [order.id])).e)).toBeGreaterThan(0);
    expect((await as(admin).put(`/api/admin/payment-issues/${issue.id}/resolve`, { resolution: 'REOPENED' })).status).toBe(409);
    // Cổng gọi lại giao dịch này → không sinh thêm khoản nào
    await as(buyer).post('/api/orders/verify', { apptransid: ref });
    expect(await issuesOf(order.id)).toHaveLength(1);
  });

  it('học viên đã mua lại bằng đơn khác → không mở lại được, khoản vẫn mở để hoàn tiền', async () => {
    const { buyer, order } = await payAfterCancel();
    const again = await createOrder(buyer, [course.id]);
    await as(admin).put(`/api/admin/orders/${again.id}/confirm`);
    const [issue] = await issuesOf(order.id);
    const res = await as(admin).put(`/api/admin/payment-issues/${issue.id}/resolve`, { resolution: 'REOPENED' });
    expect([res.status, res.body.message]).toEqual([409, expect.stringContaining('hoàn tiền')]);
    expect((await issuesOf(order.id))[0].status).toBe('OPEN');

    expect((await as(admin).put(`/api/admin/payment-issues/${issue.id}/resolve`, { resolution: 'REFUNDED' })).status).toBe(400);
    expect((await as(admin).put(`/api/admin/payment-issues/${issue.id}/resolve`, { resolution: 'REFUNDED', refundRef: 'FT123' })).status).toBe(200);
    const tx = (await as(buyer).get('/api/transactions/me')).body.transactions;
    expect(tx.find((t) => t.id === order.id).issues[0]).toMatchObject({ resolution: 'REFUNDED', refundRef: 'FT123' });
  });

  it('chỉ admin xem / xử lý được', async () => {
    expect((await as(teacher).get('/api/admin/payment-issues')).status).toBe(403);
    expect((await as(teacher).get('/api/admin/work-queue')).status).toBe(403);
  });
});

describe('Trả hai lần cho một đơn', () => {
  it('lần 2 → khóa học vẫn mở, ghi khoản DUPLICATE cần hoàn', async () => {
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id]);
    const [first, second] = [await openGateway(buyer, order), await openGateway(buyer, order)];
    gateway[first] = 'PAID';
    expect((await as(buyer).post('/api/orders/verify', { apptransid: first })).body).toMatchObject({ success: true, duplicate: false });
    gateway[second] = 'PAID';
    expect((await as(buyer).post('/api/orders/verify', { apptransid: second })).body).toMatchObject({ success: true, duplicate: true });
    expect(await issuesOf(order.id)).toEqual([expect.objectContaining({ kind: 'DUPLICATE', transaction_id: String(txOf[second]) })]);
    expect(await enrolled(buyer)).toBe(1);
    const [issue] = await issuesOf(order.id);
    expect((await as(admin).put(`/api/admin/payment-issues/${issue.id}/resolve`, { resolution: 'REOPENED' })).status).toBe(400);
  });

  it('admin xác nhận tay khi học viên đã trả qua cổng → ghi nhận giao dịch thật, không thành 2 lần thu', async () => {
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id]);
    const ref = await openGateway(buyer, order);
    gateway[ref] = 'PAID';
    expect((await as(admin).put(`/api/admin/orders/${order.id}/confirm`)).body).toEqual({ ok: true, paidByGateway: true });
    expect((await orderRow(order.id)).transaction_id).toBe(String(txOf[ref]));
    expect(await issuesOf(order.id)).toHaveLength(0);
  });
});

describe('Admin hủy đơn đã thanh toán', () => {
  const paidOrder = async () => {
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id]);
    await as(admin).put(`/api/admin/orders/${order.id}/confirm`);
    expect((await orderRow(order.id)).payment_method).toBe('MANUAL');
    return { buyer, order };
  };

  it('thiếu lý do → 400; có lý do → gỡ khóa, ghi khoản cần hoàn, giao dịch không biến mất khỏi lịch sử', async () => {
    const { buyer, order } = await paidOrder();
    expect((await as(admin).put(`/api/admin/orders/${order.id}/cancel`)).status).toBe(400);
    expect(await enrolled(buyer)).toBe(1);
    const res = await as(admin).put(`/api/admin/orders/${order.id}/cancel`, { reason: 'Học viên mua nhầm' });
    expect(res.body).toEqual({ ok: true, refundPending: true });
    expect(await enrolled(buyer)).toBe(0);
    expect(await issuesOf(order.id)).toEqual([expect.objectContaining({ kind: 'CANCELLED_PAID', status: 'OPEN', note: 'Học viên mua nhầm' })]);
    const mine = (await as(buyer).get(`/api/orders/${order.id}`)).body.order;
    expect(mine).toMatchObject({ status: 'CANCELLED', cancel_reason: 'Học viên mua nhầm' });
    expect(mine.issues[0]).toMatchObject({ kind: 'CANCELLED_PAID', status: 'OPEN', amount: PRICE });
    await tick();
    expect((await one("SELECT body FROM notifications WHERE user_id = ? AND type = 'order_cancelled'", [buyer.id])).body).toContain('đang chờ hoàn lại');
    expect((await one("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'sale_cancelled'", [teacher.id])).n).toBeGreaterThan(0);
  });

  it('kèm mã hoàn tiền → khoản đã xử lý ngay', async () => {
    const { order } = await paidOrder();
    const res = await as(admin).put(`/api/admin/orders/${order.id}/cancel`, { reason: 'Trùng', refundRef: 'FT999' });
    expect(res.body.refundPending).toBe(false);
    expect((await issuesOf(order.id))[0]).toMatchObject({ status: 'RESOLVED', resolution: 'REFUNDED', refund_ref: 'FT999' });
  });

  it('xác nhận nhầm, chưa từng nhận tiền → đóng khoản bằng "không cần hoàn" kèm lý do', async () => {
    const { order } = await paidOrder();
    await as(admin).put(`/api/admin/orders/${order.id}/cancel`, { reason: 'Bấm nhầm xác nhận' });
    const [issue] = await issuesOf(order.id);
    const url = `/api/admin/payment-issues/${issue.id}/resolve`;
    expect((await as(admin).put(url, { resolution: 'NO_REFUND' })).status).toBe(400);
    expect((await as(admin).put(url, { resolution: 'NO_REFUND', note: 'Chưa nhận tiền' })).status).toBe(200);
  });
});

describe('Hàng đợi việc của admin & công nợ giảng viên', () => {
  it('đếm khoản tiền đang mở, khóa chờ duyệt và giảng viên chưa được trả', async () => {
    await createCourse({ status: 'PENDING_REVIEW', instructor: teacher });
    const q = (await as(admin).get('/api/admin/work-queue')).body;
    const open = (await one("SELECT COUNT(*) AS n FROM payment_issues WHERE status = 'OPEN'")).n;
    expect(q).toMatchObject({ paymentIssues: open, courseReviews: 1, applications: 0, instructorsUnpaid: 1 });
  });

  it('thu hồi công nợ: không vượt quá số nợ, thu đủ thì số dư về 0', async () => {
    const gv = await createUser({ role: 'INSTRUCTOR' });
    await pool.query("UPDATE users SET bank_name='VCB', bank_account_number='0123456789', bank_account_name='GV' WHERE id = ?", [gv.id]);
    const c = await createCourse({ status: 'PUBLISHED', price: PRICE, instructor: gv });
    const buyer = await createUser();
    const order = await createOrder(buyer, [c.id]);
    await as(admin).put(`/api/admin/orders/${order.id}/confirm`);
    const item = await one('SELECT id, instructor_earning AS e FROM order_items WHERE order_id = ?', [order.id]);
    const p = (await as(admin).post('/api/admin/payouts', { instructorId: gv.id, itemIds: [item.id] })).body;
    await as(admin).put(`/api/admin/payouts/${p.id}/paid`, { bankRef: 'CK1' });
    await as(admin).put(`/api/admin/orders/${order.id}/cancel`, { reason: 'Hoàn tiền', refundRef: 'R1' });

    const debt = Number(item.e);
    const row = async () => (await as(admin).get('/api/admin/payouts/summary')).body.instructors.find((i) => i.id === gv.id);
    expect(await row()).toMatchObject({ balance: -debt, debt });
    const recover = (amount, bankRef = 'TH1') => as(admin).post('/api/admin/payouts/recover', { instructorId: gv.id, amount, bankRef });
    expect((await recover(debt + 1)).status).toBe(409);
    expect((await recover(debt, '')).status).toBe(400);
    expect((await recover(debt)).status).toBe(201);
    expect(await row()).toMatchObject({ balance: 0, debt: 0 });
  });
});
