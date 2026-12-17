/**
 * Giảng viên trả lời đánh giá: quyền, thông báo hai chiều, hiển thị công khai.
 */
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser, authHeader: H, createCourse, enroll } = require('./helpers');

let teacher, other, learner, course;

const rate = (body = {}) => request(app).post(`/api/courses/${course.id}/reviews`).set(H(learner)).send({ rating: 4, comment: 'Dễ hiểu', ...body });
const reviewId = async () => (await pool.query('SELECT id FROM reviews'))[0][0].id;
const reply = (user, id, text = 'Cảm ơn em') => request(app).put(`/api/instructor/reviews/${id}/reply`).set(H(user)).send({ reply: text });
const list = (user, query = {}) => request(app).get('/api/instructor/reviews').query(query).set(H(user));
const notes = async (user) =>
  (await pool.query('SELECT type, title, body, link FROM notifications WHERE user_id = ? ORDER BY id', [user.id]))[0];

beforeEach(async () => {
  await resetDb();
  teacher = await createUser({ role: 'INSTRUCTOR' });
  other   = await createUser({ role: 'INSTRUCTOR' });
  learner = await createUser({ name: 'An' });
  course  = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  await enroll(learner, course.id);
});
afterAll(() => pool.end());

test('đánh giá mới và đánh giá sửa → báo giảng viên (gộp tin chưa đọc); lưu lại y nguyên thì không báo', async () => {
  expect((await rate()).status).toBe(200);
  const id = await reviewId();
  expect(await notes(teacher)).toEqual([expect.objectContaining({
    type: 'review_received', title: 'An đánh giá 4 sao', link: `/instructor/reviews?review=${id}`,
  })]);
  await pool.query('DELETE FROM notifications');
  await rate();
  expect(await notes(teacher)).toHaveLength(0);
  await rate({ rating: 5 });
  await rate({ rating: 3 });
  expect((await notes(teacher)).map((n) => n.title)).toEqual(['An sửa đánh giá thành 3 sao']);
});

test('trả lời → hiện công khai, học viên được báo một lần; sửa không báo lại; xóa thì mất', async () => {
  await rate();
  const id = await reviewId();
  expect((await list(teacher, { status: 'unreplied' })).body).toMatchObject({ counts: { unreplied: 1, replied: 0 }, reviews: [{ id }] });

  expect((await reply(teacher, id)).status).toBe(200);
  expect((await reply(teacher, id, 'Cảm ơn em nhiều')).status).toBe(200);
  expect(await notes(learner)).toEqual([expect.objectContaining({
    type: 'review_reply', link: `/courses/${course.slug}?tab=reviews`,
  })]);
  const detail = await request(app).get(`/api/courses/${course.slug}`);
  expect(detail.body.reviews[0]).toMatchObject({ comment: 'Dễ hiểu', reply: 'Cảm ơn em nhiều' });
  const mine = await request(app).get(`/api/courses/${course.id}/reviews/me`).set(H(learner));
  expect(mine.body.review.reply).toBe('Cảm ơn em nhiều');
  expect((await list(teacher, { status: 'replied' })).body.reviews).toHaveLength(1);

  expect((await request(app).delete(`/api/instructor/reviews/${id}/reply`).set(H(teacher))).status).toBe(200);
  expect((await request(app).get(`/api/courses/${course.slug}`)).body.reviews[0].reply).toBeNull();
});

test('không phải chủ khóa thì không thấy, không trả lời, không xóa được', async () => {
  await rate();
  const id = await reviewId();
  await reply(teacher, id);
  expect((await list(other)).body.reviews).toEqual([]);
  expect((await list(other, { review: id })).body.reviews).toEqual([]);
  expect((await reply(other, id)).status).toBe(404);
  expect((await request(app).delete(`/api/instructor/reviews/${id}/reply`).set(H(other))).status).toBe(404);
  expect((await reply(learner, id)).status).toBe(403);
});

test('đánh giá bị admin ẩn không trả lời được; nội dung trống / quá dài bị từ chối', async () => {
  await rate();
  const id = await reviewId();
  expect((await reply(teacher, id, '  ')).status).toBe(400);
  expect((await reply(teacher, id, 'x'.repeat(1001))).status).toBe(400);
  await pool.query("UPDATE reviews SET status = 'HIDDEN'");
  expect((await reply(teacher, id)).status).toBe(404);
  expect((await list(teacher)).body.reviews).toEqual([]);
});

test('khóa đã ngừng bán: học viên vẫn được báo nhưng không kèm link tới trang đã gỡ', async () => {
  await rate();
  await pool.query("UPDATE courses SET status = 'ARCHIVED' WHERE id = ?", [course.id]);
  expect((await reply(teacher, await reviewId())).status).toBe(200);
  expect((await notes(learner))[0].link).toBeNull();
});

test('người viết biết đánh giá của mình đang bị ẩn', async () => {
  const mine = async () => (await request(app).get(`/api/courses/${course.id}/reviews/me`).set(H(learner))).body.review;
  await rate();
  expect((await mine()).status).toBe('VISIBLE');
  await pool.query("UPDATE reviews SET status = 'HIDDEN'");
  expect((await mine()).status).toBe('HIDDEN');
});
