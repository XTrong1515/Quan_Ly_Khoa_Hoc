const request = require('supertest');
const app     = require('../src/app');
const {
  pool, resetDb, createUser, authHeader, createCourse, createLesson,
} = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

let teacher; let other; let student;
beforeAll(async () => {
  teacher = await createUser({ role: 'INSTRUCTOR' });
  other = await createUser({ role: 'INSTRUCTOR' });
  student = await createUser({ role: 'USER' });
});

const q = (n, extra = {}) => ({
  question: `Câu hỏi số ${n}?`,
  type: 'single',
  options: [{ text: 'Đúng', isCorrect: true }, { text: 'Sai', isCorrect: false }],
  ...extra,
});

async function draftLesson() {
  const course = await createCourse({ instructor: teacher, status: 'DRAFT' });
  return createLesson(course.id);
}

const importTo = (lessonId, body, user = teacher) => request(app)
  .post(`/api/instructor/lessons/${lessonId}/quiz/import`).set(authHeader(user)).send(body);

const countQuestions = async (quizId) => (await pool.query('SELECT COUNT(*) AS n FROM quiz_questions WHERE quiz_id = ?', [quizId]))[0][0].n;

describe('Nhập câu hỏi quiz từ file', () => {
  it('bài chưa có quiz → tạo quiz và lưu cả bộ câu theo đúng thứ tự', async () => {
    const lesson = await draftLesson();
    const questions = Array.from({ length: 50 }, (_, i) => q(i + 1));
    questions[3] = q(4, { type: 'multiple', options: [{ text: 'A', isCorrect: true }, { text: 'B', isCorrect: true }, { text: 'C', isCorrect: false }] });
    const res = await importTo(lesson.id, { questions, passScore: 80 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ created: true, added: 50 });

    const [[quiz]] = await pool.query('SELECT pass_score FROM quizzes WHERE id = ?', [res.body.quizId]);
    expect(quiz.pass_score).toBe(80);
    const [rows] = await pool.query('SELECT question, type, position FROM quiz_questions WHERE quiz_id = ? ORDER BY position', [res.body.quizId]);
    expect(rows).toHaveLength(50);
    expect(rows[0]).toMatchObject({ question: 'Câu hỏi số 1?', position: 0 });
    expect(rows[3].type).toBe('multiple');
    expect(rows[49].position).toBe(49);
  });

  it('append nối tiếp câu đang có; replace thay toàn bộ', async () => {
    const lesson = await draftLesson();
    const { body } = await importTo(lesson.id, { questions: [q(1), q(2)] });
    const added = await importTo(lesson.id, { questions: [q(3)], mode: 'append' });
    expect(added.body).toMatchObject({ quizId: body.quizId, created: false });
    expect(await countQuestions(body.quizId)).toBe(3);

    const replaced = await importTo(lesson.id, { questions: [q(9)], mode: 'replace' });
    expect(replaced.status).toBe(201);
    const [rows] = await pool.query('SELECT question, position FROM quiz_questions WHERE quiz_id = ?', [body.quizId]);
    expect(rows).toEqual([expect.objectContaining({ question: 'Câu hỏi số 9?', position: 0 })]);
  });

  it('một câu sai → 400 chỉ rõ câu nào, không lưu câu nào', async () => {
    const lesson = await draftLesson();
    const bad = q(2, { options: [{ text: 'A', isCorrect: false }, { text: 'B', isCorrect: false }] });
    const res = await importTo(lesson.id, { questions: [q(1), bad, q(3)] });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'QUIZ_IMPORT_INVALID', index: 1 });
    expect(res.body.message).toMatch(/^Câu 2: .*đáp án đúng/);
    const [quizzes] = await pool.query('SELECT id FROM quizzes WHERE lesson_id = ?', [lesson.id]);
    expect(quizzes).toHaveLength(0);
  });

  it.each([
    ['câu một đáp án có 2 đáp án đúng', q(1, { options: [{ text: 'A', isCorrect: true }, { text: 'B', isCorrect: true }] })],
    ['chỉ có 1 đáp án', q(1, { options: [{ text: 'A', isCorrect: true }] })],
    ['đáp án để trống', q(1, { options: [{ text: 'A', isCorrect: true }, { text: '  ', isCorrect: false }] })],
    ['thiếu câu hỏi', q(1, { question: '' })],
    ['loại lạ', q(1, { type: 'essay' })],
  ])('từ chối: %s', async (_, question) => {
    const lesson = await draftLesson();
    const res = await importTo(lesson.id, { questions: [question] });
    expect(res.status).toBe(400);
  });

  it('vượt 100 câu một quiz → 400', async () => {
    const lesson = await draftLesson();
    await importTo(lesson.id, { questions: Array.from({ length: 60 }, (_, i) => q(i)) });
    const res = await importTo(lesson.id, { questions: Array.from({ length: 41 }, (_, i) => q(i)) });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('QUIZ_TOO_MANY');
  });

  it('quiz đã có học viên làm → không cho thay toàn bộ (409), vẫn cho thêm vào cuối', async () => {
    const lesson = await draftLesson();
    const { body } = await importTo(lesson.id, { questions: [q(1)] });
    await pool.query('INSERT INTO quiz_attempts (quiz_id, user_id, score, passed) VALUES (?, ?, 100, 1)', [body.quizId, student.id]);
    const replace = await importTo(lesson.id, { questions: [q(2)], mode: 'replace' });
    expect(replace.status).toBe(409);
    expect(replace.body.code).toBe('QUIZ_HAS_ATTEMPTS');
    expect(await countQuestions(body.quizId)).toBe(1);
    expect((await importTo(lesson.id, { questions: [q(2)] })).status).toBe(201);
  });

  it('giảng viên khác không nhập được vào bài không phải của mình (404)', async () => {
    const lesson = await draftLesson();
    const res = await importTo(lesson.id, { questions: [q(1)] }, other);
    expect(res.status).toBe(404);
  });
});
