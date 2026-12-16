/** GET /api/instructors — danh sách giảng viên công khai (trang /instructors và trang chủ). */
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser, createCourse } = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

test('chỉ người có khóa xuất bản, không lộ email / tài khoản ngân hàng', async () => {
  const an = await createUser({ role: 'INSTRUCTOR', name: 'An' });
  const draftOnly = await createUser({ role: 'INSTRUCTOR', name: 'Chi' });
  await pool.query("UPDATE users SET bank_account_number = '0011002233' WHERE id = ?", [an.id]);
  await createCourse({ instructor: an, status: 'PUBLISHED', price: 500000 });
  await createCourse({ instructor: an, status: 'PUBLISHED', price: 0 });
  await createCourse({ instructor: draftOnly, status: 'DRAFT' });

  const res = await request(app).get('/api/instructors');
  expect(res.status).toBe(200);
  expect(res.body.instructors).toHaveLength(1);
  expect(res.body.instructors[0]).toMatchObject({ id: an.id, name: 'An', courses: 2 });
  expect(res.body.instructors[0].topCourses).toHaveLength(2);
  expect(res.text).not.toMatch(/0011002233|@/);
  expect((await request(app).get('/api/home')).body.instructors[0].id).toBe(an.id);
});
