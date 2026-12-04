// Phân tích học tập cho giảng viên: tỷ lệ hoàn thành, bài bị bỏ dở, câu quiz hay sai, quyền truy cập.
const request = require('supertest');
const app = require('../src/app');
const {
  pool, resetDb, createUser, authHeader, createCourse, createLesson, enroll,
} = require('./helpers');

let teacher; let otherTeacher; let admin; let s1; let s2; let s3; let course; let l1; let l2; let l3; let hiddenLesson;
let q; let wrongOpt;

async function progress(user, lessonId, { done = false, daysAgo = 0 } = {}) {
  const [[e]] = await pool.query('SELECT id FROM enrollments WHERE user_id = ? AND course_id = ?', [user.id, course.id]);
  await pool.query(
    `INSERT INTO lesson_progress (enrollment_id, lesson_id, is_completed, completed_at, updated_at)
     VALUES (?, ?, ?, ?, NOW() - INTERVAL ? DAY)`,
    [e.id, lessonId, done ? 1 : 0, done ? new Date() : null, daysAgo],
  );
}

beforeAll(async () => {
  await resetDb();
  teacher = await createUser({ role: 'INSTRUCTOR' });
  otherTeacher = await createUser({ role: 'INSTRUCTOR' });
  admin = await createUser({ role: 'ADMIN' });
  [s1, s2, s3] = [await createUser(), await createUser(), await createUser()];
  course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  l1 = await createLesson(course.id);
  l2 = await createLesson(course.id);
  l3 = await createLesson(course.id);
  hiddenLesson = await createLesson(course.id);
  await pool.query('UPDATE lessons SET hidden_at = NOW() WHERE id = ?', [hiddenLesson.id]);
  for (const s of [s1, s2, s3]) await enroll(s, course.id);
  await pool.query('UPDATE enrollments SET progress_percent = 100 WHERE user_id = ?', [s1.id]);

  // l1: 3 người xong; l2: 1 xong, 2 bỏ dở (10 ngày); l3: 1 xong
  for (const s of [s1, s2, s3]) await progress(s, l1.id, { done: true });
  await progress(s1, l2.id, { done: true });
  await progress(s2, l2.id, { daysAgo: 10 });
  await progress(s3, l2.id, { daysAgo: 10 });
  await progress(s1, l3.id, { done: true });

  // Quiz l2: 1 câu; s2, s3 chọn sai cùng phương án; s1 đúng; giảng viên làm thử (không được tính)
  const [qz] = await pool.query('INSERT INTO quizzes (lesson_id, pass_score) VALUES (?, 70)', [l2.id]);
  const [qq] = await pool.query("INSERT INTO quiz_questions (quiz_id, question) VALUES (?, 'typeof null là gì?')", [qz.insertId]);
  q = qq.insertId;
  const [right] = await pool.query("INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES (?, 'object', 1)", [q]);
  const [wrong] = await pool.query("INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES (?, 'null', 0)", [q]);
  wrongOpt = wrong.insertId;
  const attempt = async (user, optionId, score) => {
    const [a] = await pool.query('INSERT INTO quiz_attempts (quiz_id, user_id, score, passed) VALUES (?, ?, ?, ?)', [qz.insertId, user.id, score, score >= 70 ? 1 : 0]);
    await pool.query('INSERT INTO quiz_attempt_answers (attempt_id, question_id, option_id) VALUES (?, ?, ?)', [a.insertId, q, optionId]);
  };
  await attempt(s1, right.insertId, 100);
  await attempt(s2, wrongOpt, 0);
  await attempt(s3, wrongOpt, 0);
  await attempt(teacher, wrongOpt, 0);
});
afterAll(() => pool.end());

describe('GET /api/instructor/courses/:id/analytics', () => {
  let body;
  beforeAll(async () => {
    const res = await request(app).get(`/api/instructor/courses/${course.id}/analytics`).set(authHeader(teacher));
    expect(res.status).toBe(200);
    body = res.body;
  });

  it('tổng quan: số học viên, tiến độ, hoàn thành khóa', () => {
    expect(body.overview).toMatchObject({ students: 3, completed: 1, active7d: 3 }); // cả 3 hoàn thành bài 1 hôm nay
    expect(body.overview.completionRate).toBeCloseTo(1 / 3, 2);
  });

  it('theo bài: tỷ lệ hoàn thành, bỏ dở; không có bài đã ẩn', () => {
    expect(body.lessons.map((l) => l.lessonId)).toEqual([l1.id, l2.id, l3.id]);
    const b2 = body.lessons.find((l) => l.lessonId === l2.id);
    expect(b2).toMatchObject({ started: 3, completed: 1, abandoned: 2 });
    expect(b2.completionRate).toBeCloseTo(1 / 3, 2);
    expect(b2.quiz).toMatchObject({ takers: 3, attempts: 3 }); // lượt của giảng viên không tính
    expect(b2.quiz.passRate).toBeCloseTo(1 / 3, 2);
  });

  it('điểm rơi rụng và bài bị bỏ dở', () => {
    expect(body.dropOff).toMatchObject({ lessonId: l2.id, drop: 2 });
    expect(body.abandoned[0]).toMatchObject({ lessonId: l2.id, abandoned: 2 });
  });

  it('câu quiz hay sai + phương án sai phổ biến (chỉ tính học viên)', () => {
    expect(body.hardQuestions[0]).toMatchObject({ questionId: q, answered: 3, wrong: 2, commonWrongAnswer: { text: 'null', count: 2 } });
  });
});

describe('Quyền truy cập', () => {
  it('giảng viên khác → 404; học viên → 403; admin xem được', async () => {
    expect((await request(app).get(`/api/instructor/courses/${course.id}/analytics`).set(authHeader(otherTeacher))).status).toBe(404);
    expect((await request(app).get(`/api/instructor/courses/${course.id}/analytics`).set(authHeader(s1))).status).toBe(403);
    const res = await request(app).get(`/api/admin/courses/${course.id}/analytics`).set(authHeader(admin));
    expect(res.status).toBe(200);
    expect(res.body.overview.students).toBe(3);
  });

  it('khóa chưa có học viên → số 0, không lỗi', async () => {
    const empty = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    await createLesson(empty.id);
    const res = await request(app).get(`/api/instructor/courses/${empty.id}/analytics`).set(authHeader(teacher));
    expect(res.status).toBe(200);
    expect(res.body.overview).toMatchObject({ students: 0, completionRate: null });
    expect(res.body.hardQuestions).toEqual([]);
  });
});
