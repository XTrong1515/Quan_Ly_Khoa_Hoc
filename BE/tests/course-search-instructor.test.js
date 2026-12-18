/** GET /api/courses?search= — tìm khóa học theo tên giảng viên (cùng với tiêu đề / mô tả ngắn). */
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser, createCourse } = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

test('tìm theo tên giảng viên trả về khóa của họ, chỉ khóa đã xuất bản', async () => {
  const teacher = await createUser({ role: 'INSTRUCTOR', name: 'Nguyen' });
  const mine = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  await pool.query("UPDATE courses SET instructor_name = 'Trần Thị Hương' WHERE id = ?", [mine.id]);
  const draft = await createCourse({ instructor: teacher, status: 'DRAFT' });
  await pool.query("UPDATE courses SET instructor_name = 'Trần Thị Hương' WHERE id = ?", [draft.id]);
  const other = await createCourse({ status: 'PUBLISHED' });
  await pool.query("UPDATE courses SET instructor_name = 'Lê Văn Nam' WHERE id = ?", [other.id]);

  const res = await request(app).get('/api/courses?search=' + encodeURIComponent('hương'));
  expect(res.status).toBe(200);
  expect(res.body.courses.map((c) => c.id)).toEqual([mine.id]);
});
