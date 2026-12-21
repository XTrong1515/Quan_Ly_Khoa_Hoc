/**
 * Chấm bài tập code như các nền tảng luyện code: cách so kết quả (số thực / không thứ tự), số dòng lỗi,
 * điểm theo số test, tên trường hợp cho test ẩn, gợi ý theo bậc, lời giải mẫu sau khi giải đúng, input tự nhập.
 */
const request = require('supertest');
const app     = require('../src/app');
const { getRunner } = require('../src/services/code-runner');
const { matches } = require('../src/services/code-runner/compare');
const { lineMapOf, closeCompiler } = require('../src/services/code-runner/typescript');
const {
  pool, resetDb, createUser, authHeader, createCourse, createLesson, enroll,
} = require('./helpers');

beforeAll(resetDb);
afterAll(async () => { await closeCompiler(); await pool.end(); });

describe('So kết quả theo cách của đề', () => {
  it.each([
    ['exact: 0.1 + 0.2 ≠ 0.3',             0.1 + 0.2,             0.3,              'exact',     false],
    ['float: 0.1 + 0.2 = 0.3',             0.1 + 0.2,             0.3,              'float',     true],
    ['float: lồng trong object / mảng',    { avg: [0.1 + 0.2] },  { avg: [0.3] },   'float',     true],
    ['float: lệch thật vẫn sai',           0.31,                  0.3,              'float',     false],
    ['float: số lớn so tương đối',         1e12 + 0.5,            1e12,             'float',     true],
    ['float: NaN chỉ bằng NaN',            NaN,                   NaN,              'float',     true],
    ['float: chuỗi vẫn so chính xác',      '0.3',                 0.3,              'float',     false],
    ['unordered: đổi thứ tự',              [3, 1, 2],             [1, 2, 3],        'unordered', true],
    ['unordered: phần tử lặp phải đủ',     [1, 1, 2],             [1, 2, 2],        'unordered', false],
    ['unordered: thiếu phần tử',           [1, 2],                [1, 2, 3],        'unordered', false],
    ['unordered: mảng con giữ thứ tự',     [[2, 1]],              [[1, 2]],         'unordered', false],
    ['unordered: không phải mảng → exact', { a: 1 },              { a: 1 },         'unordered', true],
  ])('%s', (_label, actual, expected, mode, ok) => {
    expect(matches(actual, expected, mode)).toBe(ok);
  });
});

describe('Số dòng lỗi', () => {
  const runner = getRunner();
  const job = (code, language = 'javascript') => runner.runTests({ code, language, functionName: 'f', tests: [{ input: [1], expected: 1 }], timeLimitMs: 500 });

  it('lỗi khi chạy (JS) → "Dòng N:" + line', async () => {
    const r = await job('function f(a) {\n  const x = null;\n  return x.length;\n}');
    expect(r.status).toBe('RUNTIME_ERROR');
    expect(r.results[0]).toMatchObject({ line: 3, error: expect.stringMatching(/^Dòng 3: Cannot read/) });
  });

  it('lỗi cú pháp (JS) → errorLine', async () => {
    const r = await job('function f(a) {\n  return a +;\n}');
    expect(r).toMatchObject({ status: 'COMPILE_ERROR', errorLine: 2, error: expect.stringMatching(/^Dòng 2: /) });
  });

  it('lỗi khi chạy (TypeScript) → dòng trong code TS (qua source map), không phải dòng JS đã biên dịch', async () => {
    const code = 'interface P {\n  x: number;\n}\n\nfunction f(a: number): number {\n  const p = null as unknown as P;\n  return p.x;\n}';
    const r = await job(code, 'typescript');
    expect(r.results[0].line).toBe(7);
  });

  it('lỗi kiểu (TypeScript) → errorLine của lỗi đầu tiên', async () => {
    const r = await job('function f(a: number): number {\n  const s: string = a;\n  return a;\n}', 'typescript');
    expect(r).toMatchObject({ status: 'COMPILE_ERROR', errorLine: 2 });
  });

  it('lineMapOf giải đúng mappings', () => {
    // dòng JS 1 → TS 1, dòng 2 → TS 3 (C = +1 rồi +1), dòng 3 không có ánh xạ
    expect(lineMapOf('AAAA;AAEA;')).toEqual([undefined, 1, 3]);
  });
});

describe('API — điểm, tên trường hợp, gợi ý, lời giải, input tự nhập', () => {
  let teacher; let student; let other; let lesson;
  const H = (u) => authHeader(u);
  const body = (overrides = {}) => ({
    title: 'Trung bình cộng', descriptionMd: 'Viết `avg(arr)`.', functionName: 'avg', timeLimitMs: 500,
    compareMode: 'float',
    hints: ['Cần tổng và số phần tử.', '  ', 'Dùng `reduce` rồi chia cho `arr.length`.'],
    starterCode: 'function avg(arr) {\n}',
    solutionCode: 'function avg(arr) { return arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0 }',
    testCases: [
      { input: '[[1, 2]]', expected: '1.5', name: 'hai số' },
      { input: '[[0.1, 0.2]]', expected: '0.15', name: 'số thực' },
      { input: '[[]]', expected: '0', hidden: true, name: 'mảng rỗng' },
      { input: '[[-3, 3]]', expected: '0', hidden: true },
    ],
    ...overrides,
  });

  beforeAll(async () => {
    teacher = await createUser({ role: 'INSTRUCTOR' });
    student = await createUser();
    other = await createUser();
    const course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    lesson = await createLesson(course.id);
    await createLesson(course.id);
    await enroll(student, course.id);
    await enroll(other, course.id);
  });

  it('soạn bài: lưu cách so, gợi ý (bỏ ô trống), tên test; giá trị lạ → 400', async () => {
    const put = (o) => request(app).put(`/api/instructor/lessons/${lesson.id}/exercise`).set(H(teacher)).send(body(o));
    expect((await put({ compareMode: 'fuzzy' })).status).toBe(400);
    expect((await put({ hints: Array(6).fill('x') })).status).toBe(400);
    expect((await put({ testCases: [{ input: '[[1]]', expected: '1', name: 'x'.repeat(101) }] })).status).toBe(400);
    expect((await put()).status).toBe(200);
    const got = await request(app).get(`/api/instructor/lessons/${lesson.id}/exercise`).set(H(teacher));
    expect(got.body.exercise).toMatchObject({ compareMode: 'float', hints: ['Cần tổng và số phần tử.', 'Dùng `reduce` rồi chia cho `arr.length`.'] });
    expect(got.body.exercise.tests.map((t) => t.name)).toEqual(['hai số', 'số thực', 'mảng rỗng', '']);
  });

  it('học viên: thấy gợi ý + tên trường hợp ẩn, KHÔNG thấy lời giải / dữ liệu test ẩn trước khi giải', async () => {
    const res = await request(app).get(`/api/lessons/${lesson.id}/exercise`).set(H(student));
    expect(res.body.exercise).toMatchObject({
      compareMode: 'float', hints: expect.any(Array), hiddenNames: ['mảng rỗng'], solutionCode: null, bestScore: null,
    });
    expect(JSON.stringify(res.body)).not.toContain('reduce((s');
    expect(JSON.stringify(res.body)).not.toContain('-3');
  });

  it('nộp sai một phần → điểm theo số test + tên trường hợp ẩn bị sai, không lộ input / expected', async () => {
    const code = 'function avg(arr) {\n  return arr.reduce((s, x) => s + x, 0) / arr.length;\n}'; // mảng rỗng → NaN
    const res = await request(app).post(`/api/lessons/${lesson.id}/exercise/submit`).set(H(student)).send({ code });
    expect(res.body).toMatchObject({ status: 'WRONG_ANSWER', passed: 3, total: 4, score: 75, solutionCode: null });
    const hidden = res.body.results.filter((r) => r.hidden);
    expect(hidden[0]).toMatchObject({ name: 'mảng rỗng', passed: false });
    expect(hidden[0]).not.toHaveProperty('input');
    expect(hidden[0]).not.toHaveProperty('expected');
    // số thực: 0.15000000000000002 vẫn đạt nhờ compareMode = float
    expect(res.body.results[1]).toMatchObject({ name: 'số thực', passed: true });

    const again = await request(app).get(`/api/lessons/${lesson.id}/exercise`).set(H(student));
    expect(again.body.exercise).toMatchObject({ bestScore: 75, solved: false, solutionCode: null });
  });

  it('lỗi khi chạy ở test ẩn → có số dòng (code của học viên), không có thông báo lỗi chứa dữ liệu test', async () => {
    const code = 'function avg(arr) {\n  if (!arr.length) return null.x;\n  return arr.reduce((s, x) => s + x, 0) / arr.length;\n}';
    const res = await request(app).post(`/api/lessons/${lesson.id}/exercise/submit`).set(H(student)).send({ code });
    const hidden = res.body.results.find((r) => r.hidden && !r.passed);
    expect(hidden).toMatchObject({ status: 'RUNTIME_ERROR', line: 2 });
    expect(hidden).not.toHaveProperty('error');
  });

  // Input viết giống phần ví dụ: hàm 1 tham số mảng → ví dụ hiện [1,2], học viên nhập [1, 2]
  it('input tự nhập: kết quả đúng tính từ lời giải mẫu, lời giải không xuất hiện', async () => {
    const code = 'function avg(arr) { return arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0 }';
    const res = await request(app).post(`/api/lessons/${lesson.id}/exercise/run`).set(H(student))
      .send({ code, customInputs: ['[2, 4, 9]', '[10]'] });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(4);
    const custom = res.body.results.filter((r) => r.custom);
    expect(custom).toEqual([
      expect.objectContaining({ input: '[2,4,9]', expected: '5', actual: '5', passed: true }),
      expect.objectContaining({ input: '[10]', expected: '10', passed: true }),
    ]);
    expect(JSON.stringify(res.body)).not.toContain('reduce((s, x) => s + x, 0) / arr.length : 0 }"');
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM code_submissions WHERE user_id = ?', [student.id]);
    expect(n).toBe(2); // chạy thử không lưu
  });

  it('input tự nhập sai dạng / quá nhiều / lời giải mẫu cũng lỗi → 400', async () => {
    const run = (customInputs) => request(app).post(`/api/lessons/${lesson.id}/exercise/run`).set(H(student))
      .send({ code: 'function avg() { return 0 }', customInputs });
    expect((await run(['[1, 2'])).status).toBe(400);
    expect((await run(['1, 2'])).status).toBe(400); // 2 tham số, hàm cần 1
    expect((await run(Array(6).fill('[[1]]'))).status).toBe(400);
    expect((await run(['null'])).body.message).toMatch(/lời giải mẫu/);
  });

  it('bài chưa có lời giải mẫu: input tự nhập chỉ chạy, không chấm (RAN)', async () => {
    const draft = await createCourse({ instructor: teacher, status: 'DRAFT' });
    const l = await createLesson(draft.id);
    await enroll(student, draft.id);
    expect((await request(app).put(`/api/instructor/lessons/${l.id}/exercise`).set(H(teacher)).send(body({ solutionCode: '' }))).status).toBe(200);
    const res = await request(app).post(`/api/lessons/${l.id}/exercise/run`).set(H(student))
      .send({ code: 'function avg(arr) { return arr.length }', customInputs: ['[1, 2, 3]'] });
    expect(res.body.results.at(-1)).toMatchObject({ custom: true, status: 'RAN', actual: '3', expected: null, passed: true });
  });

  it('nộp đúng → nhận lời giải mẫu; GET sau đó cũng có; học viên khác chưa giải vẫn không thấy', async () => {
    const code = 'function avg(arr) {\n  let s = 0;\n  for (const x of arr) s += x;\n  return arr.length ? s / arr.length : 0;\n}';
    const res = await request(app).post(`/api/lessons/${lesson.id}/exercise/submit`).set(H(student)).send({ code });
    expect(res.body).toMatchObject({ status: 'ACCEPTED', score: 100, solutionCode: expect.stringContaining('reduce') });
    const mine = await request(app).get(`/api/lessons/${lesson.id}/exercise`).set(H(student));
    expect(mine.body.exercise.solutionCode).toContain('reduce');
    const theirs = await request(app).get(`/api/lessons/${lesson.id}/exercise`).set(H(other));
    expect(theirs.body.exercise.solutionCode).toBeNull();
  });

  it('lịch sử nộp bài có điểm từng lần', async () => {
    const res = await request(app).get(`/api/lessons/${lesson.id}/exercise/submissions`).set(H(student));
    expect(res.body.submissions.map((s) => s.score)).toEqual([100, 75, 75]);
  });

  it('trang phân tích của giảng viên: điểm TB theo bài tốt nhất của mỗi người', async () => {
    await request(app).post(`/api/lessons/${lesson.id}/exercise/submit`).set(H(other)).send({ code: 'function avg() { return 0 }' }); // 2/4
    const course = (await pool.query('SELECT course_id FROM lessons WHERE id = ?', [lesson.id]))[0][0].course_id;
    const res = await request(app).get(`/api/instructor/courses/${course}/analytics`).set(H(teacher));
    const row = res.body.lessons.find((l) => l.lessonId === lesson.id);
    expect(row.exercise).toMatchObject({ tried: 2, avgScore: 75 }); // (100 + 50) / 2
  });
});
