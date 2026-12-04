// Bài tập TypeScript: kiểm tra kiểu (strict) + biên dịch rồi chạy trong sandbox như JavaScript.
const request = require('supertest');
const app = require('../src/app');
const { compileTypeScript, closeCompiler } = require('../src/services/code-runner/typescript');
const {
  pool, resetDb, createUser, authHeader, createCourse, createLesson, enroll,
} = require('./helpers');

const SOLUTION = 'function total(items: { price: number; qty: number }[]): number {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}';
const body = (extra = {}) => ({
  title: 'Tổng tiền giỏ hàng', descriptionMd: 'Viết `total(items)`', functionName: 'total', language: 'typescript',
  starterCode: 'function total(items: { price: number; qty: number }[]): number {\n  return 0;\n}',
  solutionCode: SOLUTION,
  testCases: [
    { input: '[[{"price":10,"qty":2}]]', expected: '20' },
    { input: '[[]]', expected: '0', hidden: true },
  ],
  ...extra,
});

let teacher; let student; let lesson;
beforeAll(async () => {
  await resetDb();
  teacher = await createUser({ role: 'INSTRUCTOR' });
  student = await createUser();
  const course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  lesson = await createLesson(course.id);
  await enroll(student, course.id);
});
afterAll(async () => { await closeCompiler(); await pool.end(); });

describe('Trình biên dịch TypeScript', () => {
  it('code đúng kiểu → JS không còn chú thích kiểu', async () => {
    const r = await compileTypeScript(SOLUTION);
    expect(r.errors).toEqual([]);
    expect(r.js).toContain('function total(items)');
  });

  it('lỗi kiểu có số dòng; console được phép, DOM / require thì không', async () => {
    const r = await compileTypeScript('const n: number = 1;\nconsole.log(n);\nconst s: string = n;\ndocument.title = "x";');
    expect(r.errors.map((e) => [e.line, e.code])).toEqual([[3, 2322], [4, 2584]]);
  });
});

describe('Soạn và chấm bài TypeScript', () => {
  it('giảng viên lưu bài TypeScript; lời giải qua toàn bộ test', async () => {
    const save = await request(app).put(`/api/instructor/lessons/${lesson.id}/exercise`).set(authHeader(teacher)).send(body());
    expect(save.status).toBe(200);
    const v = await request(app).post(`/api/instructor/lessons/${lesson.id}/exercise/validate`).set(authHeader(teacher)).send({});
    expect(v.body).toMatchObject({ status: 'ACCEPTED', passed: 2, total: 2 });
    const got = await request(app).get(`/api/lessons/${lesson.id}/exercise`).set(authHeader(student));
    expect(got.body.exercise.language).toBe('typescript');
  });

  it('ngôn ngữ không hợp lệ → 400', async () => {
    const res = await request(app).put(`/api/instructor/lessons/${lesson.id}/exercise`).set(authHeader(teacher)).send(body({ language: 'python' }));
    expect(res.status).toBe(400);
  });

  it('học viên nộp code sai kiểu → COMPILE_ERROR kèm dòng, không chạy test, vẫn lưu bài nộp', async () => {
    const code = 'function total(items: { price: number; qty: number }[]): number {\n  return "0";\n}';
    const res = await request(app).post(`/api/lessons/${lesson.id}/exercise/submit`).set(authHeader(student)).send({ code });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'COMPILE_ERROR', passed: 0, total: 2 });
    expect(res.body.error).toMatch(/^Dòng 2: Type 'string' is not assignable to type 'number'/);
    const [[s]] = await pool.query('SELECT status FROM code_submissions WHERE user_id = ? ORDER BY id DESC LIMIT 1', [student.id]);
    expect(s.status).toBe('COMPILE_ERROR');
  });

  it('học viên nộp code đúng → ACCEPTED (cả test ẩn)', async () => {
    const res = await request(app).post(`/api/lessons/${lesson.id}/exercise/submit`).set(authHeader(student)).send({ code: SOLUTION });
    expect(res.body).toMatchObject({ status: 'ACCEPTED', passed: 2, total: 2 });
  });

  it('kiểu đúng nhưng logic sai → WRONG_ANSWER như bài JavaScript', async () => {
    const code = 'function total(items: { price: number; qty: number }[]): number {\n  return items.length;\n}';
    const res = await request(app).post(`/api/lessons/${lesson.id}/exercise/run`).set(authHeader(student)).send({ code });
    expect(res.body).toMatchObject({ status: 'WRONG_ANSWER', passed: 0, total: 1 });
    expect(res.body.results[0]).toMatchObject({ expected: '20', actual: '1' });
  });
});
