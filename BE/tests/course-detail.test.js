/**
 * Trang khóa học công khai: khối "Khóa học có gì" đếm từ nội dung thật.
 */
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser, createCourse, createLesson } = require('./helpers');

beforeEach(resetDb);
afterAll(() => pool.end());

const includes = async (slug) => (await request(app).get(`/api/courses/${slug}`)).body.includes;

test('đếm video, tài liệu, quiz có câu hỏi, bài tập; bỏ qua bài ẩn và quiz rỗng', async () => {
  const course = await createCourse({ instructor: await createUser({ role: 'INSTRUCTOR' }), status: 'PUBLISHED' });
  const full   = await createLesson(course.id, { content: 'Nội dung' });
  const blank  = await createLesson(course.id, { content: '   ' });
  const hidden = await createLesson(course.id, { content: 'Ẩn' });
  await pool.query("UPDATE lessons SET video_key = 'v', attachment_key = 'a' WHERE id IN (?)", [[full.id, hidden.id]]);
  await pool.query('UPDATE lessons SET hidden_at = NOW() WHERE id = ?', [hidden.id]);
  const [quiz] = await pool.query('INSERT INTO quizzes (lesson_id, title) VALUES (?, ?)', [full.id, 'Quiz']);
  await pool.query('INSERT INTO quiz_questions (quiz_id, question) VALUES (?, ?), (?, ?)', [quiz.insertId, 'A?', quiz.insertId, 'B?']);
  await pool.query('INSERT INTO quizzes (lesson_id, title) VALUES (?, ?)', [blank.id, 'Chưa có câu hỏi']);
  await pool.query(
    `INSERT INTO coding_exercises (lesson_id, title, description_md, starter_code, solution_code, function_name)
     VALUES (?, 'BT', 'Đề', '', 'x', 'f')`, [blank.id],
  );

  expect(await includes(course.slug)).toEqual({ lessons: 2, videos: 1, documents: 1, attachments: 1, quizzes: 1, exercises: 1 });
});

test('khóa chưa có bài nào → toàn số 0, không lỗi', async () => {
  const course = await createCourse({ status: 'PUBLISHED' });
  expect(await includes(course.slug)).toEqual({ lessons: 0, videos: 0, documents: 0, attachments: 0, quizzes: 0, exercises: 0 });
});
