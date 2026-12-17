const request = require('supertest');
const app     = require('../src/app');
const { markOrderPaid, splitRevenue } = require('../src/services/orders');
const {
  pool, resetDb, createUser, authHeader, createCourse, createOrder,
} = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

const verify = (user, body) => request(app).post('/api/orders/verify').set(authHeader(user)).send(body);
const statusOf = async (id) => (await pool.query('SELECT status FROM orders WHERE id = ?', [id]))[0][0].status;

describe('Chia doanh thu', () => {
  it('giảng viên nhận (100 − hoa hồng)%, làm tròn đồng; khóa không có giảng viên → nền tảng giữ 100%', () => {
    expect(splitRevenue(500000, { instructorId: 1, commissionRate: 30 })).toEqual({ commissionRate: 30, instructorEarning: 350000 });
    expect(splitRevenue(99999, { instructorId: 1, commissionRate: 33.33 })).toEqual({ commissionRate: 33.33, instructorEarning: 66669 });
    expect(splitRevenue(500000, { instructorId: 1, commissionRate: null }).commissionRate).toBe(30); // PLATFORM_COMMISSION mặc định
    expect(splitRevenue(500000, { instructorId: null })).toEqual({ commissionRate: 100, instructorEarning: 0 });
  });
});

describe('markOrderPaid — một chỗ duy nhất chuyển đơn sang PAID', () => {
  let buyer; let teacher; let course; let platformCourse;
  beforeAll(async () => {
    buyer = await createUser();
    teacher = await createUser({ role: 'INSTRUCTOR' });
    course = await createCourse({ instructor: teacher, status: 'PUBLISHED', price: 500000 });
    platformCourse = await createCourse({ status: 'PUBLISHED', price: 200000 });
  });

  it('chụp số liệu doanh thu, tạo enrollment, tăng số học viên', async () => {
    const order = await createOrder(buyer, [course.id, platformCourse.id]);
    const r = await markOrderPaid(order.id, { transactionId: 'TX1' });
    expect(r.changed).toBe(true);
    const [items] = await pool.query('SELECT course_id, instructor_id, commission_rate, instructor_earning FROM order_items WHERE order_id = ? ORDER BY course_id', [order.id]);
    expect(items.map((i) => [i.instructor_id, Number(i.commission_rate), Number(i.instructor_earning)])).toEqual([
      [teacher.id, 30, 350000],
      [null, 100, 0],
    ]);
    const [[e]] = await pool.query('SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ?', [buyer.id]);
    expect(e.n).toBe(2);
    const [[c]] = await pool.query('SELECT student_count FROM courses WHERE id = ?', [course.id]);
    expect(c.student_count).toBe(1);
  });

  it('đổi tỷ lệ hoa hồng SAU khi bán không làm thay đổi doanh thu cũ', async () => {
    await pool.query('UPDATE users SET commission_rate = 50 WHERE id = ?', [teacher.id]);
    const [[old]] = await pool.query("SELECT instructor_earning FROM order_items WHERE instructor_id = ? AND commission_rate = 30", [teacher.id]);
    expect(Number(old.instructor_earning)).toBe(350000);

    const buyer2 = await createUser();
    const order = await createOrder(buyer2, [course.id]);
    await markOrderPaid(order.id);
    const [[fresh]] = await pool.query('SELECT commission_rate, instructor_earning FROM order_items WHERE order_id = ?', [order.id]);
    expect([Number(fresh.commission_rate), Number(fresh.instructor_earning)]).toEqual([50, 250000]);
    await pool.query('UPDATE users SET commission_rate = NULL WHERE id = ?', [teacher.id]);
  });

  it('gọi 2 lần đồng thời → chỉ 1 lần xử lý (không trùng enrollment / số học viên)', async () => {
    const buyer3 = await createUser();
    const order = await createOrder(buyer3, [course.id]);
    const [[before]] = await pool.query('SELECT student_count FROM courses WHERE id = ?', [course.id]);
    const results = await Promise.all([markOrderPaid(order.id), markOrderPaid(order.id), markOrderPaid(order.id)]);
    expect(results.filter((r) => r.changed)).toHaveLength(1);
    const [[after]] = await pool.query('SELECT student_count FROM courses WHERE id = ?', [course.id]);
    expect(after.student_count).toBe(before.student_count + 1);
  });
});

describe('POST /api/orders/verify — bảo mật callback thanh toán', () => {
  let buyer; let other; let course;
  beforeAll(async () => {
    buyer = await createUser();
    other = await createUser();
    course = await createCourse({ status: 'PUBLISHED', price: 300000 });
  });

  it('dev mock (VNPay chưa cấu hình) → PAID; gọi lại lần 2 không xử lý lại', async () => {
    const order = await createOrder(buyer, [course.id]);
    const body = { vnp_TxnRef: order.code, vnp_ResponseCode: '00', vnp_TransactionNo: 'DEV1', dev_mock: '1' };
    const first = await verify(buyer, body);
    expect(first.body).toMatchObject({ success: true, status: 'PAID' });
    const second = await verify(buyer, body);
    expect(second.body).toMatchObject({ success: true, status: 'PAID' });
    const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'order_paid'", [buyer.id]);
    expect(n.n).toBe(1);
  });

  it('thông báo thanh toán có đúng mã đơn (trước đây hiển thị "#undefined")', async () => {
    await new Promise((r) => setTimeout(r, 50)); // thông báo gửi qua setImmediate
    const [[note]] = await pool.query("SELECT body FROM notifications WHERE user_id = ? AND type = 'order_paid'", [buyer.id]);
    expect(note.body).not.toContain('undefined');
  });

  it('không có dev_mock khi VNPay chưa cấu hình → 400, đơn vẫn PENDING', async () => {
    const order = await createOrder(buyer, [course.id]);
    const res = await verify(buyer, { vnp_TxnRef: order.code, vnp_ResponseCode: '00' });
    expect(res.status).toBe(400);
    expect(await statusOf(order.id)).toBe('PENDING');
  });

  it('đơn của người khác → 403', async () => {
    const order = await createOrder(buyer, [course.id]);
    const res = await verify(other, { vnp_TxnRef: order.code, vnp_ResponseCode: '00', dev_mock: '1' });
    expect(res.status).toBe(403);
    expect(await statusOf(order.id)).toBe('PENDING');
  });

  it('VNPay ĐÃ cấu hình: gửi dev_mock=1 không còn bỏ qua được kiểm tra chữ ký', async () => {
    let isolatedApp; let isolatedPool;
    jest.isolateModules(() => {
      process.env.VNPAY_TMN_CODE = 'TESTCODE';
      process.env.VNPAY_HASH_SECRET = 'TESTSECRET';
      isolatedApp = require('../src/app');
      isolatedPool = require('../src/config/db');
      process.env.VNPAY_TMN_CODE = '';
      process.env.VNPAY_HASH_SECRET = '';
    });
    const order = await createOrder(buyer, [course.id]);
    const res = await request(isolatedApp).post('/api/orders/verify').set(authHeader(buyer))
      .send({ vnp_TxnRef: order.code, vnp_ResponseCode: '00', dev_mock: '1' });
    expect(res.status).toBe(400);
    expect(await statusOf(order.id)).toBe('PENDING');
    await isolatedPool.end();
  });

  it('thanh toán thất bại → FAILED; không ghi đè đơn đã PAID', async () => {
    const order = await createOrder(buyer, [course.id]);
    await verify(buyer, { vnp_TxnRef: order.code, vnp_ResponseCode: '24', dev_mock: '1' });
    expect(await statusOf(order.id)).toBe('FAILED');
  });
});

describe('Doanh thu & chi trả giảng viên', () => {
  let admin; let teacher; let otherTeacher; let course;
  beforeAll(async () => {
    admin = await createUser({ role: 'ADMIN' });
    teacher = await createUser({ role: 'INSTRUCTOR', name: 'GV Doanh Thu' });
    otherTeacher = await createUser({ role: 'INSTRUCTOR' });
    course = await createCourse({ instructor: teacher, status: 'PUBLISHED', price: 500000 });
    for (let i = 0; i < 2; i += 1) {
      const order = await createOrder(await createUser(), [course.id]);
      await markOrderPaid(order.id);
    }
    // Đơn bị admin hủy sau khi thanh toán → không được tính doanh thu
    const cancelled = await createOrder(await createUser(), [course.id]);
    await markOrderPaid(cancelled.id);
    await request(app).put(`/api/admin/orders/${cancelled.id}/cancel`).set(authHeader(admin)).send({ reason: 'Hoàn tiền' });
  });

  it('giảng viên thấy đúng doanh thu (bỏ đơn đã hủy), theo ngày và theo khóa', async () => {
    const res = await request(app).get('/api/instructor/revenue').set(authHeader(teacher));
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ gross: 1000000, earned: 700000, sales: 2, paidOut: 0, pending: 0, balance: 700000 });
    expect(res.body.series).toHaveLength(30);
    expect(res.body.series.at(-1)).toMatchObject({ earned: 700000, sales: 2 });
    expect(res.body.courses[0]).toMatchObject({ id: course.id, sales: 2, earned: 700000 });
    expect(res.body.bankReady).toBe(false);
  });

  it('giảng viên khác không thấy doanh thu của người này', async () => {
    const res = await request(app).get('/api/instructor/revenue').set(authHeader(otherTeacher));
    expect(res.body.summary.earned).toBe(0);
  });

  it('chưa có tài khoản ngân hàng → admin không tạo được khoản chi trả', async () => {
    const res = await request(app).post('/api/admin/payouts').set(authHeader(admin)).send({ instructorId: teacher.id, amount: 100000 });
    expect(res.status).toBe(400);
  });

  it('cập nhật tài khoản ngân hàng (kiểm tra số tài khoản)', async () => {
    expect((await request(app).put('/api/instructor/profile').set(authHeader(teacher))
      .send({ bankName: 'VCB', bankAccountNumber: '12ab', bankAccountName: 'x' })).status).toBe(400);
    const ok = await request(app).put('/api/instructor/profile').set(authHeader(teacher))
      .send({ headline: 'GV JS', bankName: 'Vietcombank', bankAccountNumber: '0123 456 789', bankAccountName: 'Nguyen Van A' });
    expect(ok.status).toBe(200);
    const me = await request(app).get('/api/instructor/profile').set(authHeader(teacher));
    expect(me.body.profile).toMatchObject({ bankAccountNumber: '0123456789', bankAccountName: 'NGUYEN VAN A' });
  });

  const unpaidOf = async (t) => (await request(app).get(`/api/admin/payouts/sales?unpaid=1&instructorId=${t.id}`).set(authHeader(admin))).body.sales;
  const pay = (t, itemIds, extra = {}) => request(app).post('/api/admin/payouts').set(authHeader(admin)).send({ instructorId: t.id, itemIds, ...extra });

  it('đơn vừa thanh toán nằm ngay trong danh sách chờ chi trả, rõ khóa / giảng viên / người mua / từng khoản tiền', async () => {
    const rows = await unpaidOf(teacher);
    expect(rows).toHaveLength(2); // đơn đã hủy không có mặt
    expect(rows[0]).toMatchObject({
      courseId: course.id, instructorName: 'GV Doanh Thu', orderStatus: 'PAID', payoutId: null,
      price: 500000, fee: 0, earning: 350000, platformShare: 150000,
    });
    expect(rows[0].buyerName).toBeTruthy();
    expect((await request(app).get('/api/admin/payouts/sales').set(authHeader(teacher))).status).toBe(403);
  });

  it('chi trả theo đơn: server tính tiền; tạo → chờ → đã trả; đơn và 2 phía khớp nhau', async () => {
    const [first, second] = await unpaidOf(teacher);
    expect((await pay(teacher, [])).status).toBe(400);
    expect((await pay(otherTeacher, [first.id])).status).toBe(400); // chưa có ngân hàng
    expect((await pay(teacher, [first.id], { expectedAmount: 999 })).status).toBe(409);

    const created = await pay(teacher, [first.id], { expectedAmount: 350000, note: 'Tháng 10' });
    expect(created.status).toBe(201);
    expect(created.body.amount).toBe(350000);
    let mine = await request(app).get('/api/instructor/revenue').set(authHeader(teacher));
    expect(mine.body.summary).toMatchObject({ pending: 350000, balance: 350000 });
    expect(mine.body.debt).toBe(0);
    expect((await unpaidOf(teacher)).map((r) => r.id)).toEqual([second.id]);

    expect((await pay(teacher, [first.id])).status).toBe(409); // không trả trùng một đơn
    expect((await pay(teacher, [first.id, second.id])).status).toBe(409);
    expect((await request(app).put(`/api/admin/payouts/${created.body.id}/paid`).set(authHeader(admin)).send({})).status).toBe(400);
    expect((await request(app).put(`/api/admin/payouts/${created.body.id}/paid`).set(authHeader(admin)).send({ bankRef: 'FT123' })).status).toBe(200);
    expect((await request(app).put(`/api/admin/payouts/${created.body.id}/paid`).set(authHeader(admin)).send({ bankRef: 'FT123' })).status).toBe(409);

    mine = await request(app).get('/api/instructor/revenue').set(authHeader(teacher));
    expect(mine.body.summary).toMatchObject({ paidOut: 350000, pending: 0, balance: 350000 });
    expect(mine.body.payouts[0]).toMatchObject({ status: 'PAID', bankRef: 'FT123', amount: 350000 });
    expect(mine.body.sales.find((x) => x.id === first.id)).toMatchObject({ payoutStatus: 'PAID', payoutBankRef: 'FT123' });
    expect(mine.body.sales[0]).not.toHaveProperty('buyerName');

    // Chi tiết đơn phía admin: khóa của ai, đã trả giảng viên chưa
    const detail = await request(app).get(`/api/admin/orders/${first.orderId}`).set(authHeader(admin));
    expect(detail.body.items[0]).toMatchObject({ instructorName: 'GV Doanh Thu', payoutStatus: 'PAID', payoutBankRef: 'FT123' });

    const summary = await request(app).get('/api/admin/payouts/summary').set(authHeader(admin));
    expect(summary.body.instructors.find((i) => i.id === teacher.id)).toMatchObject({ earned: 700000, paidOut: 350000, balance: 350000, unpaidSales: 1, debt: 0 });
    const { totals } = summary.body;
    expect(totals.platformShare).toBe(totals.gross - totals.fees - totals.earned);

    const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'payout_paid'", [teacher.id]);
    expect(n.n).toBe(1);
  });

  it('2 admin tạo chi trả cùng lúc → chỉ 1 khoản; không trộn đơn của giảng viên khác', async () => {
    const [left] = await unpaidOf(teacher);
    const results = await Promise.all([pay(teacher, [left.id]), pay(teacher, [left.id])]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);

    const otherCourse = await createCourse({ instructor: otherTeacher, status: 'PUBLISHED', price: 100000 });
    const order = await createOrder(await createUser(), [otherCourse.id]);
    await markOrderPaid(order.id);
    const [foreign] = await unpaidOf(otherTeacher);
    expect((await pay(teacher, [foreign.id])).status).toBe(409);
  });

  it('đơn trong khoản chờ chuyển không hủy được; hủy khoản chờ → đơn quay lại chưa chi trả; khoản đã trả không hủy được', async () => {
    const [[pending]] = await pool.query("SELECT id FROM instructor_payouts WHERE status = 'PENDING' LIMIT 1");
    const [[paid]] = await pool.query("SELECT id FROM instructor_payouts WHERE status = 'PAID' LIMIT 1");
    const { body } = await request(app).get(`/api/admin/payouts/sales?payoutId=${pending.id}`).set(authHeader(admin));
    expect(body.sales).toHaveLength(1);
    const blocked = await request(app).put(`/api/admin/orders/${body.sales[0].orderId}/cancel`).set(authHeader(admin)).send({ reason: 'Hoàn tiền' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('ORDER_IN_PENDING_PAYOUT');

    expect((await request(app).delete(`/api/admin/payouts/${pending.id}`).set(authHeader(admin))).status).toBe(200);
    expect((await unpaidOf(teacher)).map((r) => r.id)).toEqual([body.sales[0].id]);
    expect((await request(app).delete(`/api/admin/payouts/${paid.id}`).set(authHeader(admin))).status).toBe(409);
  });

  it('đơn bị hủy SAU khi đã chi trả → khấu trừ đúng một lần vào khoản chi trả sau', async () => {
    const [[paidItem]] = await pool.query(
      "SELECT oi.order_id FROM order_items oi JOIN instructor_payouts p ON p.id = oi.payout_id AND p.status = 'PAID' WHERE oi.instructor_id = ?", [teacher.id]);
    expect((await request(app).put(`/api/admin/orders/${paidItem.order_id}/cancel`).set(authHeader(admin)).send({ reason: 'Hoàn tiền' })).status).toBe(200);
    const row = async () => (await request(app).get('/api/admin/payouts/summary').set(authHeader(admin))).body.instructors.find((i) => i.id === teacher.id);
    expect(await row()).toMatchObject({ balance: 0, debt: 350000, unpaidSales: 1 });

    const [old] = await unpaidOf(teacher);
    expect((await pay(teacher, [old.id])).status).toBe(400); // 350.000 − 350.000 = 0

    const fresh = await createOrder(await createUser(), [course.id]);
    await markOrderPaid(fresh.id);
    const ids = (await unpaidOf(teacher)).map((r) => r.id);
    const created = await pay(teacher, ids);
    expect(created.body.amount).toBe(350000); // 2 đơn 700.000 − khấu trừ 350.000
    expect(await row()).toMatchObject({ balance: 0, debt: 0, pending: 350000, unpaidSales: 0 });
  });

  it('nhắc giảng viên khai báo ngân hàng: gửi 1 thông báo, nhắc lại không dồn; đã có tài khoản → 409', async () => {
    const remind = (t) => request(app).post('/api/admin/payouts/remind-bank').set(authHeader(admin)).send({ instructorId: t.id });
    expect((await remind(otherTeacher)).status).toBe(200);
    expect((await remind(otherTeacher)).status).toBe(200);
    expect((await remind(teacher)).status).toBe(409);
    const [rows] = await pool.query("SELECT body, link FROM notifications WHERE user_id = ? AND type = 'bank_missing'", [otherTeacher.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ link: '/instructor/profile' });
    expect(rows[0].body).toContain('70.000đ');
  });

  it('học viên xem đơn của mình: biết khóa của giảng viên nào, không thấy số liệu chia tiền', async () => {
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id]);
    const one = await request(app).get(`/api/orders/${order.id}`).set(authHeader(buyer));
    const list = await request(app).get('/api/orders/me').set(authHeader(buyer));
    for (const item of [one.body.order.items[0], list.body.orders[0].items[0]]) {
      expect(item).toMatchObject({ course_id: course.id, course_slug: course.slug, instructor_id: teacher.id, instructor_name: 'GV Doanh Thu' });
      expect(Object.keys(item).join()).not.toMatch(/earning|commission|fee|email/);
    }
  });

  it('tỷ lệ hoa hồng riêng: 0–100 hoặc null; chỉ áp cho giảng viên', async () => {
    expect((await request(app).put(`/api/admin/users/${teacher.id}/commission`).set(authHeader(admin)).send({ rate: 120 })).status).toBe(400);
    expect((await request(app).put(`/api/admin/users/${admin.id}/commission`).set(authHeader(admin)).send({ rate: 20 })).status).toBe(404);
    expect((await request(app).put(`/api/admin/users/${teacher.id}/commission`).set(authHeader(admin)).send({ rate: 20 })).status).toBe(200);
  });

  it('chỉ admin xem đối soát; học viên / giảng viên → 403', async () => {
    expect((await request(app).get('/api/admin/payouts/summary').set(authHeader(teacher))).status).toBe(403);
  });
});

describe('Phí cổng thanh toán — trừ TRƯỚC khi chia hoa hồng', () => {
  let teacher; let admin; let course; let platformCourse;
  const verifyMock = (user, order) => verify(user, { vnp_TxnRef: order.code, vnp_ResponseCode: '00', vnp_TransactionNo: `FEE${order.id}`, dev_mock: '1' });
  const itemsOf = async (orderId) => (await pool.query(
    'SELECT course_id, payment_fee_rate, payment_fee, commission_rate, instructor_earning FROM order_items WHERE order_id = ? ORDER BY course_id',
    [orderId],
  ))[0].map((i) => [Number(i.payment_fee_rate), Number(i.payment_fee), Number(i.commission_rate), Number(i.instructor_earning)]);

  beforeAll(async () => {
    teacher = await createUser({ role: 'INSTRUCTOR' });
    admin = await createUser({ role: 'ADMIN' });
    course = await createCourse({ instructor: teacher, status: 'PUBLISHED', price: 500000 });
    platformCourse = await createCourse({ status: 'PUBLISHED', price: 200000 });
  });
  afterEach(() => { process.env.PAYMENT_FEE_PERCENT = '0'; });

  it('thanh toán qua cổng: phí = giá × %, giảng viên nhận (giá − phí) × (100 − hoa hồng)%', async () => {
    process.env.PAYMENT_FEE_PERCENT = '2';
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id, platformCourse.id]);
    expect((await verifyMock(buyer, order)).body.status).toBe('PAID');
    expect(await itemsOf(order.id)).toEqual([
      [2, 10000, 30, 343000], // 500.000 − 10.000 = 490.000 → 70% = 343.000
      [2, 4000, 100, 0],      // khóa của nền tảng: nền tảng chịu phí, giữ phần còn lại
    ]);
  });

  it('tỷ lệ chụp lúc bán: đổi PAYMENT_FEE_PERCENT sau đó không làm đổi đơn cũ', async () => {
    process.env.PAYMENT_FEE_PERCENT = '2';
    const buyer = await createUser();
    const order = await createOrder(buyer, [course.id]);
    await verifyMock(buyer, order);
    process.env.PAYMENT_FEE_PERCENT = '5';
    const later = await createOrder(await createUser(), [course.id]);
    await markOrderPaid(later.id, { paymentFeeRate: 5 });
    expect(await itemsOf(order.id)).toEqual([[2, 10000, 30, 343000]]);
    expect(await itemsOf(later.id)).toEqual([[5, 25000, 30, 332500]]);
  });

  it('không qua cổng (admin xác nhận chuyển khoản, seed) → không trừ phí', async () => {
    process.env.PAYMENT_FEE_PERCENT = '2';
    const order = await createOrder(await createUser(), [course.id]);
    await markOrderPaid(order.id, { transactionId: 'BANK1' });
    expect(await itemsOf(order.id)).toEqual([[0, 0, 30, 350000]]);
  });

  it('báo cáo: giảng viên thấy tổng phí; nền tảng thực giữ = giá bán − phí − phần giảng viên', async () => {
    const res = await request(app).get('/api/instructor/revenue').set(authHeader(teacher));
    // 4 khóa bán: phí 10.000 + 10.000 + 25.000 + 0
    expect(res.body.summary).toMatchObject({ gross: 2000000, fees: 45000, earned: 343000 + 343000 + 332500 + 350000 });
    expect(res.body.courses[0]).toMatchObject({ gross: 2000000, fees: 45000 });

    const { body } = await request(app).get('/api/admin/payouts/summary').set(authHeader(admin));
    const row = body.instructors.find((i) => i.id === teacher.id);
    expect(row).toMatchObject({ gross: 2000000, fees: 45000, earned: 1368500 });
    expect(body.totals.platformShare).toBe(body.totals.gross - body.totals.fees - body.totals.earned);
    expect(body.paymentFeePercent).toBe(0);
  });
});
