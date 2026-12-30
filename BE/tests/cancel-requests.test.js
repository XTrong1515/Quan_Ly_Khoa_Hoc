/**
 * Học viên gửi yêu cầu hủy đơn → admin được báo, duyệt (hủy + hoàn tiền) hoặc từ chối (giữ đơn, có lý do).
 */
const request = require('supertest');
const app = require('../src/app');
const { markOrderPaid } = require('../src/services/orders');
const { closeStale } = require('../src/services/cancel-requests');
const { pool, resetDb, createUser, authHeader, createCourse, createOrder } = require('./helpers');

const PRICE = 200000;
let admin; let teacher; let course;
beforeAll(async () => {
  await resetDb();
  admin = await createUser({ role: 'ADMIN' });
  teacher = await createUser({ role: 'INSTRUCTOR' });
  course = await createCourse({ status: 'PUBLISHED', price: PRICE, instructor: teacher });
});
afterAll(() => pool.end());

const as = (user) => ({
  get: (url) => request(app).get(url).set(authHeader(user)),
  post: (url, body = {}) => request(app).post(url).set(authHeader(user)).send(body),
  put: (url, body = {}) => request(app).put(url).set(authHeader(user)).send(body),
  del: (url) => request(app).delete(url).set(authHeader(user)),
});
const one = async (sql, params) => (await pool.query(sql, params))[0][0];
const tick = () => new Promise((r) => { setTimeout(r, 60); }); // thông báo gửi sau khi trả response
const notes = async (user, type) => (await pool.query('SELECT title, body, link, is_read FROM notifications WHERE user_id = ? AND type = ? ORDER BY id', [user.id, type]))[0];
const enrolled = async (user) => (await one('SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ? AND course_id = ?', [user.id, course.id])).n;

/** Đơn của một học viên mới, paid = đã trả tiền. */
async function newOrder({ paid = false } = {}) {
  const buyer = await createUser();
  const order = await createOrder(buyer, [course.id]);
  if (paid) await markOrderPaid(order.id, { transactionId: `TX${order.id}`, paymentMethod: 'ZALOPAY' });
  return { buyer, order };
}
const ask = (buyer, order, body = { reason: 'MISTAKE', note: 'Chọn nhầm khóa' }) => as(buyer).post(`/api/orders/${order.id}/cancel-request`, body);
const statusOf = async (order) => (await one('SELECT status FROM orders WHERE id = ?', [order.id])).status;

describe('Học viên gửi yêu cầu', () => {
  it('gửi → admin nhận thông báo mở đúng yêu cầu, việc cần xử lý tăng, đơn chưa đổi', async () => {
    const { buyer, order } = await newOrder({ paid: true });
    const before = (await as(admin).get('/api/admin/work-queue')).body.cancelRequests;
    const res = await ask(buyer, order);
    expect(res.status).toBe(201);
    expect(await statusOf(order)).toBe('PAID');
    expect(await enrolled(buyer)).toBe(1);
    expect((await as(admin).get('/api/admin/work-queue')).body.cancelRequests).toBe(before + 1);

    const note = (await notes(admin, 'order_cancel_request')).at(-1);
    expect(note.link).toBe(`/admin/orders?tab=cancel-requests&request=${res.body.id}`);
    expect(note.title).toContain('đã thanh toán');
    expect(note.body).toContain('Mua nhầm khóa học: Chọn nhầm khóa');

    const mine = (await as(buyer).get('/api/orders/me')).body.orders[0];
    expect(mine.cancelRequest).toMatchObject({ status: 'PENDING', reasonLabel: 'Mua nhầm khóa học', canResend: true });
  });

  it.each([
    ['lý do lạ', { reason: 'xyz' }],
    ['lý do là thuộc tính có sẵn của object', { reason: 'constructor' }],
    ['"Lý do khác" mà không viết gì', { reason: 'OTHER', note: '  ' }],
    ['không có lý do', {}],
  ])('%s → 400', async (_l, body) => {
    const { buyer, order } = await newOrder();
    expect((await ask(buyer, order, body)).status).toBe(400);
  });

  it('bấm gửi 2 lần cùng lúc → đúng 1 yêu cầu', async () => {
    const { buyer, order } = await newOrder();
    const codes = (await Promise.all([ask(buyer, order), ask(buyer, order)])).map((r) => r.status).sort();
    expect(codes).toEqual([201, 409]);
  });

  it('đơn đã hủy hoặc đơn miễn phí → 409', async () => {
    const { buyer, order } = await newOrder();
    await pool.query("UPDATE orders SET status = 'CANCELLED' WHERE id = ?", [order.id]);
    expect((await ask(buyer, order)).status).toBe(409);

    const free = await newOrder();
    await pool.query("UPDATE orders SET total_amount = 0, status = 'PAID' WHERE id = ?", [free.order.id]);
    expect((await ask(free.buyer, free.order)).status).toBe(409);
  });

  it('đang xin hủy thì không mở cổng thanh toán; thu hồi xong trả được, admin không còn thấy thông báo', async () => {
    const { buyer, order } = await newOrder();
    const { body } = await ask(buyer, order);
    const pay = await as(buyer).post(`/api/orders/${order.id}/pay`);
    expect(pay).toMatchObject({ status: 409, body: { code: 'CANCEL_REQUESTED' } });

    expect((await as(await createUser()).del(`/api/orders/${order.id}/cancel-request`)).status).toBe(409);
    expect((await as(buyer).del(`/api/orders/${order.id}/cancel-request`)).status).toBe(200);
    expect((await as(buyer).del(`/api/orders/${order.id}/cancel-request`)).status).toBe(409);
    expect((await notes(admin, 'order_cancel_request')).some((n) => n.link.endsWith(`request=${body.id}`))).toBe(false);
    expect((await as(buyer).post(`/api/orders/${order.id}/pay`)).status).toBe(200);
  });

  it('gửi tối đa 3 lần cho một đơn', async () => {
    const { buyer, order } = await newOrder({ paid: true });
    for (let i = 0; i < 3; i += 1) {
      expect((await ask(buyer, order)).status).toBe(201);
      await as(buyer).del(`/api/orders/${order.id}/cancel-request`);
    }
    expect((await ask(buyer, order)).status).toBe(409);
    expect((await as(buyer).get(`/api/orders/${order.id}`)).body.order.cancelRequest).toMatchObject({ status: 'WITHDRAWN', canResend: false });
  });
});

describe('Admin xử lý', () => {
  const approve = (id, body) => as(admin).put(`/api/admin/cancel-requests/${id}/approve`, body);

  it('danh sách có đủ thông tin để quyết định; học viên không xem được', async () => {
    const { buyer, order } = await newOrder({ paid: true });
    await pool.query('UPDATE enrollments SET progress_percent = 40 WHERE order_id = ?', [order.id]);
    const { body: { id } } = await ask(buyer, order);
    const res = await as(admin).get(`/api/admin/cancel-requests?id=${id}`);
    expect(res.body.requests).toEqual([expect.objectContaining({
      id, status: 'PENDING', orderStatus: 'PAID', statusWhenSent: 'PAID', amount: PRICE, email: buyer.email,
      items: [expect.objectContaining({ price: PRICE, progress: 40, hasCertificate: false, payoutStatus: null })],
    })]);
    expect((await as(admin).get('/api/admin/cancel-requests?status=open')).body.requests.map((r) => r.id)).toContain(id);
    expect((await as(buyer).get('/api/admin/cancel-requests')).status).toBe(403);
  });

  it('duyệt đơn đã trả → hủy, gỡ khóa, ghi khoản cần hoàn, báo học viên + giảng viên; duyệt lại → 409', async () => {
    const { buyer, order } = await newOrder({ paid: true });
    const { body: { id } } = await ask(buyer, order);
    const res = await approve(id, { orderStatus: 'PAID', note: 'Tiền về trong 3 ngày' });
    expect(res).toMatchObject({ status: 200, body: { ok: true, refundPending: true } });
    expect(await one('SELECT status, cancel_reason FROM orders WHERE id = ?', [order.id]))
      .toEqual({ status: 'CANCELLED', cancel_reason: 'Theo yêu cầu của học viên (Mua nhầm khóa học)' });
    expect(await enrolled(buyer)).toBe(0);
    expect(await one('SELECT kind, status, amount FROM payment_issues WHERE order_id = ?', [order.id]))
      .toMatchObject({ kind: 'CANCELLED_PAID', status: 'OPEN' });
    await tick();
    const [note] = await notes(buyer, 'order_cancelled');
    expect(note.title).toBe('Yêu cầu hủy đơn đã được duyệt');
    expect(note.body).toContain('đang chờ hoàn lại');
    expect(note.body).toContain('Tiền về trong 3 ngày');
    expect((await notes(teacher, 'sale_cancelled')).length).toBeGreaterThan(0);
    expect((await notes(admin, 'order_cancel_request')).at(-1).is_read).toBe(1);
    expect(await approve(id, { orderStatus: 'PAID' })).toMatchObject({ status: 409, body: { code: 'REQUEST_CLOSED' } });
    expect((await as(admin).get('/api/admin/cancel-requests?status=done')).body.requests[0]).toMatchObject({ id, status: 'APPROVED' });
  });

  it('đơn chưa trả → hủy, không có khoản cần hoàn', async () => {
    const { buyer, order } = await newOrder();
    const { body: { id } } = await ask(buyer, order, { reason: 'CHANGED_MIND' });
    expect((await approve(id, { orderStatus: 'PENDING' })).body).toEqual({ ok: true, refundPending: false });
    expect(await statusOf(order)).toBe('CANCELLED');
    expect((await one('SELECT COUNT(*) AS n FROM payment_issues WHERE order_id = ?', [order.id])).n).toBe(0);
  });

  it('học viên trả tiền trong lúc admin đang xem → 409, không hủy mù', async () => {
    const { buyer, order } = await newOrder();
    const { body: { id } } = await ask(buyer, order);
    await markOrderPaid(order.id, { transactionId: 'LATE', paymentMethod: 'ZALOPAY' });
    expect(await approve(id, { orderStatus: 'PENDING' })).toMatchObject({ status: 409, body: { code: 'ORDER_CHANGED' } });
    expect(await statusOf(order)).toBe('PAID');
    expect((await as(admin).get(`/api/admin/cancel-requests?id=${id}`)).body.requests[0]).toMatchObject({ statusWhenSent: 'PENDING', orderStatus: 'PAID' });
  });

  it('học viên vừa thu hồi → duyệt bị từ chối, đơn còn nguyên', async () => {
    const { buyer, order } = await newOrder({ paid: true });
    const { body: { id } } = await ask(buyer, order);
    await as(buyer).del(`/api/orders/${order.id}/cancel-request`);
    expect(await approve(id, { orderStatus: 'PAID' })).toMatchObject({ status: 409, body: { code: 'REQUEST_CLOSED' } });
    expect((await as(admin).put(`/api/admin/cancel-requests/${id}/reject`, { note: 'x' })).status).toBe(409);
    expect(await statusOf(order)).toBe('PAID');
  });

  it('từ chối bắt buộc có lý do; đơn giữ nguyên, học viên thấy lý do và gửi lại được', async () => {
    const { buyer, order } = await newOrder({ paid: true });
    const { body: { id } } = await ask(buyer, order);
    const reject = (note) => as(admin).put(`/api/admin/cancel-requests/${id}/reject`, { note });
    expect((await reject('')).status).toBe(400);
    expect((await reject('Bạn đã học xong khóa')).status).toBe(200);
    expect((await reject('lần 2')).status).toBe(409);
    expect(await enrolled(buyer)).toBe(1);
    await tick();
    expect((await notes(buyer, 'cancel_request_rejected'))[0].body).toContain('Bạn đã học xong khóa');
    expect((await as(buyer).get(`/api/orders/${order.id}`)).body.order.cancelRequest)
      .toMatchObject({ status: 'REJECTED', adminNote: 'Bạn đã học xong khóa', canResend: true });
    expect((await ask(buyer, order)).status).toBe(201);
  });

  it('admin hủy thẳng đơn đang có yêu cầu → yêu cầu được tính là đã duyệt', async () => {
    const { buyer, order } = await newOrder();
    const { body: { id } } = await ask(buyer, order);
    expect((await as(admin).put(`/api/admin/orders/${order.id}/cancel`)).status).toBe(200);
    expect((await one('SELECT status FROM order_cancel_requests WHERE id = ?', [id])).status).toBe('APPROVED');
  });

  it('đơn tự hết hạn khi yêu cầu còn chờ → yêu cầu đóng lại, không còn trong việc cần xử lý', async () => {
    const { buyer, order } = await newOrder();
    const { body: { id } } = await ask(buyer, order);
    await pool.query("UPDATE orders SET status = 'CANCELLED' WHERE id = ?", [order.id]);
    expect((await as(admin).get('/api/admin/cancel-requests?status=open')).body.requests.map((r) => r.id)).not.toContain(id);
    await closeStale();
    expect((await one('SELECT status FROM order_cancel_requests WHERE id = ?', [id])).status).toBe('CLOSED');
  });
});

describe('Danh sách thông báo', () => {
  it('phân trang và lọc chưa đọc', async () => {
    const user = await createUser();
    await pool.query('INSERT INTO notifications (user_id, type, title, is_read) VALUES ?', [Array.from({ length: 5 }, (_, i) => [user.id, 'order_paid', `T${i}`, i < 2])]);
    const all = (await as(user).get('/api/notifications?limit=2&page=3')).body;
    expect(all).toMatchObject({ unreadCount: 3, page: 3, totalPages: 3 });
    expect(all.notifications.map((n) => n.title)).toEqual(['T0']);
    const unread = (await as(user).get('/api/notifications?limit=2&unread=1')).body;
    expect(unread.totalPages).toBe(2);
    expect(unread.notifications.map((n) => n.title)).toEqual(['T4', 'T3']);
  });
});
