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

test('đánh giá: phân bố sao tính trên mọi đánh giá đang hiển thị, xem tiếp từng trang', async () => {
  const course = await createCourse({ status: 'PUBLISHED' });
  for (let i = 0; i < 13; i += 1) {
    const user = await createUser();
    await pool.query(
      "INSERT INTO reviews (user_id, course_id, rating, comment, status, created_at) VALUES (?, ?, ?, ?, ?, '2026-01-01')",
      [user.id, course.id, i < 9 ? 5 : 3, `Nhận xét ${i}`, i === 12 ? 'HIDDEN' : 'VISIBLE'],
    );
  }
  const get = (query) => request(app).get(`/api/courses/${course.slug}`).query(query);
  const first = (await get({})).body;
  expect(first.reviews).toHaveLength(10);
  expect(first.ratingCounts).toEqual({ 5: 9, 4: 0, 3: 3, 2: 0, 1: 0 });
  expect(first.sequential).toBe(false); // tests tắt SEQUENTIAL_LESSONS → trang không được hứa "mở lần lượt"

  const second = (await get({ reviewsPage: 2 })).body;
  expect(second.reviews).toHaveLength(2);
  const seen = [...first.reviews, ...second.reviews].map((r) => r.comment);
  expect(new Set(seen).size).toBe(12);
  expect(seen).not.toContain('Nhận xét 12');
  expect((await get({ reviewsPage: 3 })).body.reviews).toEqual([]);

  await pool.query("UPDATE courses SET status = 'ARCHIVED' WHERE id = ?", [course.id]);
  expect((await get({ reviewsPage: 2 })).status).toBe(404);
});

test('giảng viên bị khóa: vẫn hiện tên nhưng không dẫn tới trang giảng viên (trang đó trả 404)', async () => {
  const teacher = await createUser({ role: 'INSTRUCTOR' });
  const course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  expect((await request(app).get(`/api/courses/${course.slug}`)).body.instructor?.id).toBe(teacher.id);

  await pool.query("UPDATE users SET status = 'LOCKED' WHERE id = ?", [teacher.id]);
  const res = await request(app).get(`/api/courses/${course.slug}`);
  expect(res.body.instructor).toBeNull();
  expect((await request(app).get(`/api/instructors/${teacher.id}`)).status).toBe(404);
});
