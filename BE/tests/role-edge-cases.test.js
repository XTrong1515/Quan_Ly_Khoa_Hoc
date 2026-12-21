/** Tình huống biên theo vai trò (học viên / giảng viên / admin): dữ liệu sai kiểu, sửa trường không được phép, IDOR. */
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser, authHeader: H, createCourse, createLesson, enroll } = require('./helpers');
beforeAll(resetDb);
afterAll(() => pool.end());
let admin, t1, t2, s1, s2, draft, pub, lessonPub;
beforeAll(async () => {
  admin = await createUser({ role: 'ADMIN' }); t1 = await createUser({ role: 'INSTRUCTOR' }); t2 = await createUser({ role: 'INSTRUCTOR' });
  s1 = await createUser(); s2 = await createUser();
  draft = await createCourse({ instructor: t1, status: 'DRAFT' });
  pub = await createCourse({ instructor: t1, status: 'PUBLISHED' });
  lessonPub = await createLesson(pub.id, { content: 'Nội dung bài học đầy đủ' });
  await enroll(s1, pub.id);
});
const probe = (name, fn) => it(name, fn);
probe('review comment không phải chuỗi → 400', async () => {
  const r = await request(app).post(`/api/courses/${pub.id}/reviews`).set(H(s1)).send({ rating: 5, comment: { a: 1 } });
  expect(r.status).toBe(400);
});
probe('review rating "5abc"', async () => {
  const r = await request(app).post(`/api/courses/${pub.id}/reviews`).set(H(s1)).send({ rating: '4.5' });
  expect(r.status).toBe(400);
});
probe('GV sửa status qua PUT bị bỏ qua', async () => {
  await request(app).put(`/api/instructor/courses/${draft.id}`).set(H(t1)).send({ status: 'PUBLISHED', instructorId: t2.id, commissionRate: 0 });
  const [[c]] = await pool.query('SELECT status, instructor_id FROM courses WHERE id=?', [draft.id]);
  expect(c).toEqual({ status: 'DRAFT', instructor_id: t1.id });
});
probe('GV khác trả lời review → 404', async () => {
  await request(app).post(`/api/courses/${pub.id}/reviews`).set(H(s1)).send({ rating: 4, comment: 'ok' });
  const [[rv]] = await pool.query('SELECT id FROM reviews WHERE course_id=?', [pub.id]);
  const r = await request(app).put(`/api/instructor/reviews/${rv.id}/reply`).set(H(t2)).send({ reply: 'hi' });
  expect(r.status).toBe(404);
});
probe('thông báo khóa DRAFT bị chặn', async () => {
  const r = await request(app).post(`/api/instructor/courses/${draft.id}/announcements`).set(H(t1)).send({ title: 'Xin chào các bạn', body: 'Nội dung thông báo đủ dài' });
  expect(r.status).toBeGreaterThanOrEqual(400);
});
probe('nộp duyệt khóa không có bài → bị chặn', async () => {
  const r = await request(app).post(`/api/instructor/courses/${draft.id}/submit`).set(H(t1)).send({});
  expect(r.status).toBeGreaterThanOrEqual(400);
});
probe('thảo luận khi chưa mua → 403', async () => {
  const r = await request(app).post(`/api/lessons/${lessonPub.id}/discussions`).set(H(s2)).send({ content: 'hỏi' });
  expect(r.status).toBe(403);
});
probe('sửa thảo luận của người khác → bị chặn', async () => {
  const c = await request(app).post(`/api/lessons/${lessonPub.id}/discussions`).set(H(s1)).send({ content: 'câu hỏi của tôi' });
  await enroll(s2, pub.id);
  const r = await request(app).put(`/api/discussions/${c.body.id ?? c.body.discussion?.id}`).set(H(s2)).send({ content: 'sửa' });
  expect([403, 404]).toContain(r.status);
});
probe('tạo danh mục trùng → 409 (không 500)', async () => {
  await request(app).post('/api/admin/categories').set(H(admin)).send({ name: 'Trùng', slug: 'trung' });
  const r = await request(app).post('/api/admin/categories').set(H(admin)).send({ name: 'Trùng', slug: 'trung' });
  expect(r.status).toBe(409);
});
probe('đổi slug danh mục trùng → 409', async () => {
  const a = await request(app).post('/api/admin/categories').set(H(admin)).send({ name: 'A1', slug: 'a1' });
  const b = await request(app).post('/api/admin/categories').set(H(admin)).send({ name: 'B1', slug: 'b1' });
  const r = await request(app).put(`/api/admin/categories/${b.body.id}`).set(H(admin)).send({ name: 'A1', slug: 'a1' });
  expect(r.status).toBe(409);
});
probe('admin tạo user trùng email → 409', async () => {
  const r = await request(app).post('/api/admin/users').set(H(admin)).send({ email: s1.email, full_name: 'X Y', password: 'Abcdef@123', role: 'USER' });
  expect(r.status).toBe(409);
});
probe('profile không đổi được role / email', async () => {
  await request(app).put('/api/user/profile').set(H(s1)).send({ fullName: 'Tên mới', role: 'ADMIN', email: 'hack@x.y' });
  const [[u]] = await pool.query('SELECT role, email FROM users WHERE id=?', [s1.id]);
  expect(u).toEqual({ role: 'USER', email: s1.email });
});
probe('profile tên quá dài → 400', async () => {
  const r = await request(app).put('/api/user/profile').set(H(s1)).send({ fullName: 'x'.repeat(300) });
  expect(r.status).toBe(400);
});
probe('chi tiết khóa DRAFT công khai → 404', async () => {
  const [[c]] = await pool.query('SELECT slug FROM courses WHERE id=?', [draft.id]);
  expect((await request(app).get(`/api/courses/${c.slug}`)).status).toBe(404);
});
probe('cart-items không trả khóa DRAFT', async () => {
  const r = await request(app).get(`/api/courses/cart-items?ids=${draft.id},${pub.id}`);
  expect(JSON.stringify(r.body)).not.toContain(`"id":${draft.id},`);
});
probe('admin sửa giá âm → 400', async () => {
  const r = await request(app).put(`/api/admin/courses/${pub.id}`).set(H(admin)).send({ price: -5 });
  expect(r.status).toBe(400);
});
probe('đơn của người khác → 404', async () => {
  const o = await request(app).post('/api/orders').set(H(s2)).send({ courseIds: [pub.id] });
  const p2 = await createCourse({ instructor: t1, status: 'PUBLISHED' });
  const o2 = await request(app).post('/api/orders').set(H(s2)).send({ courseIds: [p2.id] });
  const r = await request(app).get(`/api/orders/${o2.body.orderId}`).set(H(s1));
  expect([403, 404]).toContain(r.status);
  expect(o.status).toBe(400);
});
probe('ghi danh miễn phí khóa có phí → 400', async () => {
  const r = await request(app).post('/api/enrollments').set(H(s2)).send({ courseId: pub.id });
  expect(r.status).toBe(400);
});
probe('đơn giỏ rỗng/id rác', async () => {
  expect((await request(app).post('/api/orders').set(H(s1)).send({ courseIds: ['abc'] })).status).toBe(400);
});
probe('thông báo người khác không đánh dấu đọc được', async () => {
  await pool.query("INSERT INTO notifications (user_id, type, title) VALUES (?, 'x', 'y')", [s1.id]);
  const [[n]] = await pool.query('SELECT id FROM notifications WHERE user_id=?', [s1.id]);
  await request(app).put(`/api/notifications/${n.id}/read`).set(H(s2));
  const [[after]] = await pool.query('SELECT is_read FROM notifications WHERE id=?', [n.id]);
  expect(Number(after.is_read)).toBe(0);
});
probe('đăng ký GV khi đã là GV → bị chặn', async () => {
  const r = await request(app).post('/api/applications').set(H(t1)).send({});
  expect(r.status).toBeGreaterThanOrEqual(400);
  expect(r.status).not.toBe(500);
});
probe('đăng ký tên > 100 ký tự / email > 150 → 400 (không 500)', async () => {
  expect((await request(app).post('/api/auth/register').send({ name: 'x'.repeat(101), email: 'long@test.local', password: 'Passw0rd!' })).status).toBe(400);
  expect((await request(app).post('/api/auth/register').send({ name: 'Ok', email: `${'a'.repeat(150)}@t.vn`, password: 'Passw0rd!' })).status).toBe(400);
});
probe('admin tạo user: email sai / role không phải chuỗi → 400', async () => {
  expect((await request(app).post('/api/admin/users').set(H(admin)).send({ full_name: 'A B', email: 'sai', password: 'Abcdef@123' })).status).toBe(400);
  expect((await request(app).post('/api/admin/users').set(H(admin)).send({ full_name: 'A B', email: 'ok@t.vn', password: 'Abcdef@123', role: 5 })).status).toBe(400);
});
