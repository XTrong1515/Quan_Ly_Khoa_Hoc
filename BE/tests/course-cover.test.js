/** Đổi ảnh bìa → mọi nơi liệt kê khóa học đều trả ảnh mới, không chỉ trang chi tiết. */
const request = require('supertest');
const app = require('../src/app');
const { findCourses, loadCatalog } = require('../src/services/ai/assistant-prompt');
const { pool, resetDb, createUser, createCourse, authHeader } = require('./helpers');

const COVER = 'https://example.com/anh-moi.png';
let admin; let teacher; let learner; let course;

beforeAll(async () => {
  await resetDb();
  admin = await createUser({ role: 'ADMIN' });
  teacher = await createUser({ role: 'INSTRUCTOR' });
  learner = await createUser();
  course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  await pool.query('INSERT INTO enrollments (user_id, course_id) VALUES (?, ?)', [learner.id, course.id]);
  await pool.query('INSERT INTO wishlists (user_id, course_id) VALUES (?, ?)', [learner.id, course.id]);
  const res = await request(app).put(`/api/instructor/courses/${course.id}`).set(authHeader(teacher)).send({ thumbnailUrl: COVER });
  expect(res.status).toBe(200);
});
afterAll(() => pool.end());

test.each([
  ['danh sách khóa học', () => '/api/courses', null],
  ['trang chủ', () => '/api/home', null],
  ['chi tiết', () => `/api/courses/${course.slug}`, null],
  ['giỏ hàng', () => `/api/courses/cart-items?ids=${course.id}`, null],
  ['trang giảng viên', () => `/api/instructors/${teacher.id}`, null],
  ['khóa của tôi', () => '/api/enrollments/me', () => learner],
  ['yêu thích', () => '/api/wishlists/me', () => learner],
  ['quản trị', () => '/api/admin/courses', () => admin],
  ['giảng viên', () => '/api/instructor/courses', () => teacher],
])('%s có ảnh bìa mới', async (_name, url, as) => {
  const res = await request(app).get(url()).set(as ? authHeader(as()) : {});
  expect(res.status).toBe(200);
  expect(JSON.stringify(res.body)).toContain(`"thumbnail_url":"${COVER}"`);
});

test('thẻ khóa học của trợ lý AI có ảnh bìa mới', async () => {
  const [card] = findCourses(`[[course:${course.slug}]]`, await loadCatalog({ fresh: true }));
  expect(card.thumbnail_url).toBe(COVER);
});
