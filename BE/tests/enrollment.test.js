const request = require('supertest');
const app     = require('../src/app');
const {
  pool, resetDb, createUser, authHeader, createCourse, createLesson, enroll,
} = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

describe('GET /api/enrollments/me — khóa đã lưu trữ', () => {
  it('ẩn khóa lưu trữ không còn bài học, vẫn hiện khóa lưu trữ còn nội dung', async () => {
    const student = await createUser();
    const emptyArchived = await createCourse({ status: 'ARCHIVED' });
    const archivedWithContent = await createCourse({ status: 'ARCHIVED' });
    await createLesson(archivedWithContent.id);
    const published = await createCourse({ status: 'PUBLISHED' });
    await createLesson(published.id);
    for (const c of [emptyArchived, archivedWithContent, published]) await enroll(student, c.id);

    const res = await request(app).get('/api/enrollments/me').set(authHeader(student));
    expect(res.status).toBe(200);
    const ids = res.body.enrollments.map((e) => e.courseId).sort();
    expect(ids).toEqual([archivedWithContent.id, published.id].sort());
  });

  it('trả trạng thái khóa và bài đầu tiên để mở khóa đã lưu trữ / đã học xong mà không qua trang công khai', async () => {
    const student = await createUser();
    const course = await createCourse({ status: 'ARCHIVED' });
    const hidden = await createLesson(course.id);
    const first = await createLesson(course.id);
    const second = await createLesson(course.id);
    await pool.query('UPDATE lessons SET hidden_at = NOW() WHERE id = ?', [hidden.id]);
    await enroll(student, course.id);
    const mine = async () => (await request(app).get('/api/enrollments/me').set(authHeader(student))).body.enrollments[0];
    expect(await mine()).toMatchObject({ status: 'ARCHIVED', firstLessonId: first.id, nextLessonId: first.id });
    for (const l of [first, second]) await request(app).post(`/api/lesson-progress/${l.id}/complete`).set(authHeader(student));
    expect(await mine()).toMatchObject({ progress_percent: '100.00', firstLessonId: first.id, nextLessonId: null });

    const lesson = await request(app).get(`/api/lessons/${first.id}`).set(authHeader(student));
    expect(lesson.body.lesson.courseStatus).toBe('ARCHIVED');
    expect((await request(app).get(`/api/courses/${course.slug}`)).status).toBe(404);
  });
});
