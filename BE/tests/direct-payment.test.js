/** Học viên chuyển khoản thẳng cho giảng viên: tách đơn, VietQR, xác nhận, hết hạn, số dư không trả trùng. */
process.env.DIRECT_PAYMENT = 'true';
const request = require('supertest');
const app = require('../src/app');
const { cancelExpiredOrders, escalateStaleTransfers } = require('../src/jobs/expireOrders');
const { crc16, vietQrPayload, findBank } = require('../src/services/payments/bank-transfer');
const { pool, resetDb, createUser, createCourse, authHeader } = require('./helpers');

const as = (u, method, url, body) => {
  const r = request(app)[method](url).set(authHeader(u));
  return body === undefined ? r : r.send(body);
};
const buy = (u, ...courses) => as(u, 'post', '/api/orders', { courseIds: courses.map((c) => c.id) });
const orderOf = async (id) => (await pool.query('SELECT * FROM orders WHERE id = ?', [id]))[0][0];
const enrolled = async (u, c) => (await pool.query('SELECT 1 FROM enrollments WHERE user_id = ? AND course_id = ?', [u.id, c.id]))[0].length === 1;
const notes = async (u, type) => (await pool.query('SELECT body, link FROM notifications WHERE user_id = ? AND type = ?', [u.id, type]))[0];

async function teacherWithBank(name, number) {
  const t = await createUser({ role: 'INSTRUCTOR', name });
  await pool.query("UPDATE users SET bank_name = 'Vietcombank', bank_account_number = ?, bank_account_name = 'NGUYEN VAN A' WHERE id = ?", [number, t.id]);
  return t;
}

let admin; let an; let binh; let noBank; let cAn; let cBinh; let cNoBank; let cFree; let learner;
beforeAll(async () => {
  await resetDb();
  admin = await createUser({ role: 'ADMIN' });
  an = await teacherWithBank('An', '0011002233');
  binh = await teacherWithBank('Bình', '9988776655');
  noBank = await createUser({ role: 'INSTRUCTOR', name: 'Chi' });
  cAn = await createCourse({ instructor: an, status: 'PUBLISHED', price: 500000 });
  cBinh = await createCourse({ instructor: binh, status: 'PUBLISHED', price: 300000 });
  cNoBank = await createCourse({ instructor: noBank, status: 'PUBLISHED', price: 200000 });
  cFree = await createCourse({ instructor: an, status: 'PUBLISHED', price: 0 });
});
beforeEach(async () => { learner = await createUser(); });
afterAll(() => pool.end());

describe('Mã VietQR', () => {
  test('CRC-16/CCITT-FALSE đúng giá trị chuẩn', () => expect(crc16('123456789')).toBe('29B1'));

  test('đúng cấu trúc: ngân hàng, số tài khoản, số tiền, nội dung', () => {
    const qr = vietQrPayload({ bin: '970436', accountNumber: '0011002233', amount: 500000, content: 'ORD1' });
    expect(qr).toBe(`00020101021238540010A00000072701240006970436011000110022330208QRIBFTTA530370454065000005802VN62080804ORD16304${qr.slice(-4)}`);
    expect(crc16(qr.slice(0, -4))).toBe(qr.slice(-4));
  });

  test('tìm ngân hàng không phân biệt hoa thường, dấu cách', () => {
    expect(findBank(' vietcom bank ')?.bin).toBe('970436');
    expect(findBank('Ngân hàng lạ')).toBeNull();
  });
});

describe('Đặt đơn', () => {
  test('khóa của giảng viên có tài khoản → đơn chuyển khoản thẳng, kèm thông tin và QR', async () => {
    const res = await buy(learner, cAn);
    expect(res.status).toBe(201);
    expect(res.body.paymentUrl).toBeNull();
    expect(res.body.orders).toEqual([expect.objectContaining({ payeeName: 'An', amount: 500000, free: false })]);

    const { order } = (await as(learner, 'get', `/api/orders/${res.body.orderId}`)).body;
    expect(order).toMatchObject({ payment_method: 'BANK_DIRECT', payee_name: 'An', canReportTransfer: true });
    expect(order.transfer).toMatchObject({ bankName: 'Vietcombank', accountNumber: '0011002233', accountName: 'NGUYEN VAN A', amount: 500000 });
    expect(order.transfer.content).toBe(order.order_code.replace(/-/g, ''));
    expect(order.transfer.qr).toContain('0011002233');
    expect(await enrolled(learner, cAn)).toBe(false);
  });

  test('giỏ nhiều giảng viên → mỗi người nhận một đơn; người chưa có tài khoản + khóa 0đ vào đơn nền tảng', async () => {
    const res = await buy(learner, cAn, cBinh, cNoBank, cFree);
    expect(res.status).toBe(201);
    const byPayee = Object.fromEntries(res.body.orders.map((o) => [o.payeeName, o]));
    expect(byPayee.An.courseIds).toEqual([cAn.id]);
    expect(byPayee['Bình'].courseIds).toEqual([cBinh.id]);
    expect([...byPayee.null.courseIds].sort()).toEqual([cNoBank.id, cFree.id].sort());
    expect(byPayee.null.amount).toBe(200000);

    const again = await buy(learner, cAn, cBinh, cNoBank, cFree);
    expect(again.status).toBe(200);
    expect(again.body.reused).toBe(true);
    expect(again.body.orders.map((o) => o.orderId).sort()).toEqual(res.body.orders.map((o) => o.orderId).sort());
  });

  test('khóa 0đ đi kèm đơn chuyển khoản mở ngay, đơn chính vẫn chờ tiền', async () => {
    const res = await buy(learner, cFree, cAn);
    expect(res.body.free).toBeUndefined();
    expect((await orderOf(res.body.orderId)).payee_id).toBe(an.id);
    expect(await enrolled(learner, cFree)).toBe(true);
    expect(await enrolled(learner, cAn)).toBe(false);
  });

  test('đơn chuyển khoản không mở được qua cổng hoặc thanh toán giả lập', async () => {
    const { orderId, orderCode } = (await buy(learner, cAn)).body;
    expect((await as(learner, 'post', `/api/orders/${orderId}/pay`)).status).toBe(400);
    expect((await as(learner, 'post', '/api/orders/verify', { vnp_TxnRef: orderCode, vnp_ResponseCode: '00', dev_mock: '1' })).status).toBe(400);
    expect((await orderOf(orderId)).status).toBe('PENDING');
  });

  test('giảng viên đổi tài khoản: đơn cũ giữ bản chụp, đặt lại bị yêu cầu hủy đơn cũ', async () => {
    const t = await teacherWithBank('Dũng', '1111111111');
    const c = await createCourse({ instructor: t, status: 'PUBLISHED', price: 100000 });
    const { orderId } = (await buy(learner, c)).body;
    await pool.query("UPDATE users SET bank_account_number = '2222222222' WHERE id = ?", [t.id]);
    expect((await as(learner, 'get', `/api/orders/${orderId}`)).body.order.transfer.accountNumber).toBe('1111111111');
    const again = await buy(learner, c);
    expect(again.status).toBe(409);
    expect(again.body.pendingOrderId).toBe(orderId);
  });
});

describe('Báo chuyển khoản → giảng viên xác nhận', () => {
  let orderId;
  beforeEach(async () => { orderId = (await buy(learner, cAn)).body.orderId; });
  const report = (reported = true) => as(learner, 'put', `/api/orders/${orderId}/transfer`, { reported });

  test('giảng viên nhận trọn 100%, khóa mở, số dư chờ chi trả KHÔNG tăng (không trả trùng)', async () => {
    const before = (await as(an, 'get', '/api/instructor/revenue')).body.summary;
    expect((await report()).status).toBe(200);
    expect((await notes(an, 'transfer_reported')).some((n) => n.link.endsWith(`order=${orderId}`))).toBe(true);
    const list = (await as(an, 'get', '/api/instructor/payments?status=reported')).body;
    expect(list.payments.find((p) => p.id === orderId)).toMatchObject({ amount: 500000, items: [{ price: 500000 }] });

    expect((await as(an, 'put', `/api/instructor/payments/${orderId}/confirm`)).status).toBe(200);
    expect(await enrolled(learner, cAn)).toBe(true);
    const [[item]] = await pool.query('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
    expect(item).toMatchObject({ instructor_id: an.id });
    expect([Number(item.commission_rate), Number(item.instructor_earning), Number(item.payment_fee)]).toEqual([0, 500000, 0]);

    const after = (await as(an, 'get', '/api/instructor/revenue')).body.summary;
    expect(after.earned - before.earned).toBe(500000);
    expect(after.direct - before.direct).toBe(500000);
    expect(after.balance).toBe(0);
    expect((await as(admin, 'post', '/api/admin/payouts', { instructorId: an.id, amount: 1000 })).status).toBe(400);
    expect((await notes(learner, 'order_paid'))).toHaveLength(1);
    expect((await as(an, 'put', `/api/instructor/payments/${orderId}/confirm`)).status).toBe(409);
    // Đã trả tiền → không còn đưa số tài khoản giảng viên
    expect((await as(learner, 'get', `/api/orders/${orderId}`)).body.order.transfer).toBeUndefined();
  });

  test('không ai khác xác nhận được: giảng viên khác, chính học viên', async () => {
    await report();
    expect((await as(binh, 'put', `/api/instructor/payments/${orderId}/confirm`)).status).toBe(404);
    expect((await as(binh, 'put', `/api/instructor/payments/${orderId}/not-received`)).status).toBe(404);
    expect((await as(learner, 'put', `/api/instructor/payments/${orderId}/confirm`)).status).toBe(403);
    expect((await as(await createUser(), 'put', `/api/orders/${orderId}/transfer`, {})).status).toBe(404);
    expect(await enrolled(learner, cAn)).toBe(false);
  });

  test('chưa nhận được tiền → đơn về chờ chuyển khoản, học viên được báo và báo lại được', async () => {
    expect((await as(an, 'put', `/api/instructor/payments/${orderId}/not-received`)).status).toBe(409);
    await report();
    expect((await as(an, 'put', `/api/instructor/payments/${orderId}/not-received`)).status).toBe(200);
    expect((await orderOf(orderId)).transfer_reported_at).toBeNull();
    expect(await notes(learner, 'transfer_not_received')).toHaveLength(1);
    expect((await report()).status).toBe(200);
  });

  test('đã báo chuyển khoản thì không hủy được, bỏ báo mới hủy được', async () => {
    await report();
    expect((await as(learner, 'post', `/api/orders/${orderId}/cancel`)).status).toBe(409);
    await report(false);
    expect((await as(learner, 'post', `/api/orders/${orderId}/cancel`)).status).toBe(200);
  });

  test('admin xử lý tranh chấp: xác nhận thay, tiền vẫn ghi là giảng viên đã nhận thẳng', async () => {
    await report();
    expect((await as(admin, 'put', `/api/admin/orders/${orderId}/confirm`)).status).toBe(200);
    expect(await enrolled(learner, cAn)).toBe(true);
    expect((await as(an, 'get', '/api/instructor/revenue')).body.summary.balance).toBe(0);
  });
});

describe('Hết hạn 24 giờ', () => {
  const expire = (id) => pool.query('UPDATE orders SET expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE id = ?', [id]);

  test('đã báo chuyển khoản → không bị tự hủy, và vẫn chặn đặt đơn trùng', async () => {
    const { orderId } = (await buy(learner, cAn)).body;
    await as(learner, 'put', `/api/orders/${orderId}/transfer`, {});
    await expire(orderId);
    await cancelExpiredOrders();
    expect((await orderOf(orderId)).status).toBe('PENDING');
    expect((await buy(learner, cAn)).body).toMatchObject({ orderId, reused: true });
  });

  test('chuyển tiền rồi quên báo, đơn bị hủy → báo muộn mở lại được đơn', async () => {
    const { orderId } = (await buy(learner, cAn)).body;
    await expire(orderId);
    await cancelExpiredOrders();
    expect(await orderOf(orderId)).toMatchObject({ status: 'CANCELLED', cancelled_by: 'EXPIRED' });
    expect((await as(learner, 'get', `/api/orders/${orderId}`)).body.order.canReportTransfer).toBe(true);
    expect((await as(learner, 'put', `/api/orders/${orderId}/transfer`, {})).status).toBe(200);
    expect((await as(an, 'put', `/api/instructor/payments/${orderId}/confirm`)).status).toBe(200);
    expect(await enrolled(learner, cAn)).toBe(true);
  });

  test('không mở lại được khi đã có đơn mới cho cùng khóa, hoặc khi admin đã hủy', async () => {
    const first = (await buy(learner, cAn)).body.orderId;
    await as(learner, 'post', `/api/orders/${first}/cancel`);
    const second = (await buy(learner, cAn)).body.orderId;
    expect(second).not.toBe(first);
    expect((await as(learner, 'put', `/api/orders/${first}/transfer`, {})).status).toBe(409);
    await as(admin, 'put', `/api/admin/orders/${second}/cancel`);
    expect(await orderOf(second)).toMatchObject({ status: 'CANCELLED', cancelled_by: 'ADMIN' });
    expect((await as(learner, 'put', `/api/orders/${second}/transfer`, {})).status).toBe(409);
  });

  test('giảng viên để quá 24 giờ → admin được báo đúng một lần', async () => {
    const { orderId } = (await buy(learner, cAn)).body;
    await as(learner, 'put', `/api/orders/${orderId}/transfer`, {});
    await escalateStaleTransfers();
    expect(await notes(admin, 'transfer_stale')).toHaveLength(0);
    await pool.query('UPDATE orders SET transfer_reported_at = DATE_SUB(NOW(), INTERVAL 25 HOUR) WHERE id = ?', [orderId]);
    await escalateStaleTransfers();
    await escalateStaleTransfers();
    expect(await notes(admin, 'transfer_stale')).toHaveLength(1);
  });
});

describe('Tài khoản nhận tiền & dữ liệu công khai', () => {
  test.each([
    ['ngân hàng lạ', { bankName: 'Bank XYZ', bankAccountNumber: '123456', bankAccountName: 'A' }],
    ['thiếu tên chủ tài khoản', { bankName: 'Vietcombank', bankAccountNumber: '123456', bankAccountName: '' }],
  ])('%s → 400', async (_l, body) => {
    expect((await as(noBank, 'put', '/api/instructor/profile', body)).status).toBe(400);
  });

  test('giỏ hàng cho biết khóa nào chuyển thẳng, không lộ số tài khoản', async () => {
    const res = await request(app).get(`/api/courses/cart-items?ids=${cAn.id},${cNoBank.id},${cFree.id}`);
    expect(Object.fromEntries(res.body.courses.map((c) => [c.id, c.direct]))).toEqual({ [cAn.id]: true, [cNoBank.id]: false, [cFree.id]: false });
    expect(res.text).not.toContain('0011002233');
  });

  test('danh sách giảng viên: chỉ người có khóa xuất bản, không lộ email / tài khoản', async () => {
    const res = await request(app).get('/api/instructors');
    const me = res.body.instructors.find((i) => i.id === an.id);
    expect(me).toMatchObject({ name: 'An', courses: 2 });
    expect(me.topCourses).toHaveLength(2);
    expect(res.body.instructors.some((i) => i.id === admin.id)).toBe(false);
    expect(res.text).not.toMatch(/0011002233|test\.local/);
    expect((await request(app).get('/api/home')).body.instructors[0]).toHaveProperty('id');
  });
});
