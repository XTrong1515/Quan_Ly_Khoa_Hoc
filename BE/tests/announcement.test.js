/**
 * Thông báo từ khóa học: giảng viên gửi tin, hệ thống tự báo bài mới.
 */
const request = require('supertest');
const app = require('../src/app');
const { announceNewLessons } = require('../src/jobs/announceLessons');
const { pool, resetDb, createUser, authHeader: H, createCourse, createLesson, enroll } = require('./helpers');

let teacher, other, learner, outsider, course;

const notes = async (user) =>
  (await pool.query('SELECT type, title, body, link FROM notifications WHERE user_id = ? ORDER BY id', [user.id]))[0];
const url = (id = course.id) => `/api/instructor/courses/${id}/announcements`;
const send = (user, body, id) => request(app).post(url(id)).set(H(user)).send({ title: 'Lịch học', content: 'Tuần này **nghỉ**', ...body });
const mine = (user, query = {}) => request(app).get('/api/announcements').query(query).set(H(user));

beforeEach(async () => {
  await resetDb();
  teacher  = await createUser({ role: 'INSTRUCTOR' });
  other    = await createUser({ role: 'INSTRUCTOR' });
  learner  = await createUser();
  outsider = await createUser();
  course   = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  await enroll(learner, course.id);
});
afterAll(() => pool.end());

describe('Giảng viên gửi thông báo', () => {
  test('học viên của khóa nhận được, người ngoài và tài khoản bị khóa thì không', async () => {
    const locked = await createUser({ status: 'LOCKED' });
    await enroll(locked, course.id);
    const res = await send(teacher);
    expect(res.status).toBe(201);
    expect(res.body.recipients).toBe(1);
    const [n] = await notes(learner);
    expect(n).toMatchObject({ type: 'course_announcement', title: 'Lịch học', link: `/me/announcements?id=${res.body.id}` });
    expect(n.body).toMatch(/Tuần này nghỉ$/);
    expect(await notes(outsider)).toHaveLength(0);
    expect(await notes(locked)).toHaveLength(0);

    expect((await mine(learner)).body.announcements).toEqual([expect.objectContaining({ title: 'Lịch học', courseId: course.id })]);
    expect((await mine(outsider, { id: res.body.id })).body.announcements).toEqual([]);
  });

  test('chỉ chủ khóa gửi / xem / xóa được; học viên bị chặn', async () => {
    const { id } = (await send(teacher)).body;
    expect((await send(other)).status).toBe(404);
    expect((await request(app).get(url()).set(H(other))).status).toBe(404);
    expect((await request(app).delete(`${url()}/${id}`).set(H(other))).status).toBe(404);
    expect((await send(learner)).status).toBe(403);
    // id thông báo của khóa khác đi qua khóa của mình
    const otherCourse = await createCourse({ instructor: other, status: 'PUBLISHED' });
    expect((await request(app).delete(`${url(otherCourse.id)}/${id}`).set(H(other))).status).toBe(404);
  });

  test('khóa chưa xuất bản, khóa chưa có học viên, nội dung trống → từ chối và không lưu gì', async () => {
    const draft = await createCourse({ instructor: teacher });
    const empty = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    expect((await send(teacher, {}, draft.id)).status).toBe(409);
    expect((await send(teacher, {}, empty.id)).status).toBe(409);
    expect((await send(teacher, { title: ' ' })).status).toBe(400);
    expect((await send(teacher, { content: ['x'] })).status).toBe(400);
    expect((await send(teacher, { content: 'x'.repeat(5001) })).status).toBe(400);
    expect((await pool.query('SELECT COUNT(*) AS n FROM course_announcements'))[0][0].n).toBe(0);
  });

  test('tối đa 3 tin / 24 giờ / khóa, xóa rồi gửi lại cũng không lách được', async () => {
    const first = await send(teacher);
    expect((await request(app).delete(`${url()}/${first.body.id}`).set(H(teacher))).status).toBe(200);
    expect((await send(teacher)).status).toBe(201);
    expect((await send(teacher)).status).toBe(201);
    expect((await send(teacher)).status).toBe(429);
    await pool.query('UPDATE course_announcements SET created_at = DATE_SUB(NOW(), INTERVAL 25 HOUR)');
    expect((await send(teacher)).status).toBe(201);
  });

  test('xóa thông báo → biến mất ở danh sách và ở chuông của học viên', async () => {
    const { id } = (await send(teacher)).body;
    await request(app).delete(`${url()}/${id}`).set(H(teacher));
    expect(await notes(learner)).toHaveLength(0);
    expect((await mine(learner)).body.total).toBe(0);
    expect((await request(app).get(url()).set(H(teacher))).body.announcements).toEqual([]);
  });
});

describe('Tự báo bài mới', () => {
  // Bài tạo cách đây `minutes` phút; học viên ghi danh từ hôm trước
  const addLesson = async (minutes, set = {}, courseId = course.id) => {
    const lesson = await createLesson(courseId, { content: 'Nội dung bài' });
    await pool.query('UPDATE lessons SET created_at = DATE_SUB(NOW(), INTERVAL ? MINUTE) WHERE id = ?', [minutes, lesson.id]);
    if (Object.keys(set).length) await pool.query('UPDATE lessons SET ? WHERE id = ?', [set, lesson.id]);
    return lesson;
  };
  beforeEach(() => pool.query('UPDATE enrollments SET enrolled_at = DATE_SUB(NOW(), INTERVAL 1 DAY)'));

  test('gộp các bài mới thành một tin, chỉ báo một lần', async () => {
    const a = await addLesson(40);
    await addLesson(35);
    await announceNewLessons();
    await announceNewLessons();
    expect(await notes(learner)).toEqual([expect.objectContaining({
      type: 'course_new_lesson', title: 'Khóa học của bạn có 2 bài mới', link: `/learn/${course.id}/${a.id}`,
    })]);
  });

  test('chưa báo khi bài vừa tạo, còn trống, đang mã hóa video, đang ẩn hoặc khóa chưa xuất bản', async () => {
    const draft = await createCourse({ instructor: teacher });
    await enroll(learner, draft.id);
    await pool.query('UPDATE enrollments SET enrolled_at = DATE_SUB(NOW(), INTERVAL 1 DAY)');
    await addLesson(5);
    await addLesson(60, { content: null });
    const video = await addLesson(60, { video_key: 'v', hls_status: 'PROCESSING' });
    const hidden = await addLesson(60, { hidden_at: new Date() });
    await addLesson(60, {}, draft.id);
    await announceNewLessons();
    expect(await notes(learner)).toHaveLength(0);

    // Mã hóa xong / hiện lại → lượt quét sau báo
    await pool.query("UPDATE lessons SET hls_status = 'READY' WHERE id = ?", [video.id]);
    await pool.query('UPDATE lessons SET hidden_at = NULL WHERE id = ?', [hidden.id]);
    await announceNewLessons();
    expect((await notes(learner)).map((n) => n.title)).toEqual(['Khóa học của bạn có 2 bài mới']);
  });

  test('người mua sau khi bài được đăng không bị báo "bài mới"', async () => {
    await addLesson(60);
    const late = await createUser();
    await enroll(late, course.id);
    await announceNewLessons();
    expect(await notes(late)).toHaveLength(0);
    expect(await notes(learner)).toHaveLength(1);
  });
});
