/**
 * Id sai dạng trên đường dẫn (vd /api/orders/abc) phải là 404, không phải lỗi máy chủ 500.
 */
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser, authHeader } = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

test.each([
  ['USER', 'get', '/api/orders/abc'],
  ['USER', 'post', '/api/orders/NaN/cancel-request'],
  ['USER', 'post', '/api/lesson-progress/undefined/complete'],
  ['USER', 'get', '/api/lessons/1abc/preview'],
  ['USER', 'post', '/api/quizzes/abc/attempt'],
  ['USER', 'post', '/api/courses/abc/reviews'],
  ['USER', 'get', '/api/ai/conversations/99999999999'],
  ['INSTRUCTOR', 'get', '/api/instructor/courses/abc'],
  ['ADMIN', 'get', '/api/admin/courses/abc'],
  ['ADMIN', 'put', '/api/admin/users/abc/status'],
])('%s %s %s → 404', async (role, method, url) => {
  const user = await createUser({ role });
  const res = await request(app)[method](url).set(authHeader(user)).send(method === 'get' ? undefined : { rating: 5, status: 'ACTIVE' });
  expect(res.status).toBe(404);
});

test('đường dẫn cố định và slug không bị chặn', async () => {
  const user = await createUser();
  expect((await request(app).get('/api/orders/me').set(authHeader(user))).status).toBe(200);
  expect((await request(app).get('/api/courses/khong-co')).body.message).toMatch(/khóa học/i);
});
