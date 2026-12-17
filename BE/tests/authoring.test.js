/**
 * Soạn khóa học & duyệt: phần học, bài mới của khóa đang bán, luật nội dung chung, duyệt đúng bản đã xem,
 * đổi trạng thái bởi admin, báo admin khi khóa đang bán bị sửa, quyền quản trị.
 */
const request = require('supertest');
const app     = require('../src/app');
const {
  pool, resetDb, createUser, authHeader: H, createCourse, createLesson, enroll, createOrder,
} = require('./helpers');
const { markOrderPaid } = require('../src/services/orders');
const { announceNewLessons } = require('../src/jobs/announceLessons');

let admin; let teacher; let other; let student;
beforeEach(async () => {
  await resetDb();
  admin   = await createUser({ role: 'ADMIN', name: 'Quản Trị' });
  teacher = await createUser({ role: 'INSTRUCTOR', name: 'Cô Lan' });
  other   = await createUser({ role: 'INSTRUCTOR', name: 'Thầy Minh' });
  student = await createUser();
});
afterAll(() => pool.end());

const row = async (sql, params) => (await pool.query(sql, params))[0][0];
const statusOf = async (id) => (await row('SELECT status FROM courses WHERE id = ?', [id])).status;
const notes = async (user, type) =>
  (await pool.query('SELECT title, body, link, is_read FROM notifications WHERE user_id = ? AND type = ? ORDER BY id', [user.id, type]))[0];
/** Thông báo cho admin được gửi sau khi đã trả response → chờ tới khi đủ điều kiện (tối đa ~2s). */
async function waitFor(fn, ok) {
  let value;
  for (let i = 0; i < 40; i += 1) {
    value = await fn();
    if (ok(value)) return value;
    await new Promise((r) => { setTimeout(r, 50); });
  }
  return value;
}

describe.each([['/api/instructor', () => teacher], ['/api/admin', () => admin]])('Phần học qua %s', (base, who) => {
  const add = (courseId, title, user = who()) =>
    request(app).post(`${base}/courses/${courseId}/sections`).set(H(user)).send({ title });

  it('thêm, đổi tên, sắp xếp; danh sách bài học trả đúng thứ tự phần', async () => {
    const course = await createCourse({ instructor: teacher });
    const a = await add(course.id, '  Mở đầu ');
    expect(a.status).toBe(201);
    const b = await add(course.id, 'Nâng cao');
    expect((await request(app).put(`${base}/sections/${a.body.id}`).set(H(who())).send({ title: 'Khởi động' })).status).toBe(200);
    const order = await request(app).put(`${base}/courses/${course.id}/sections/reorder`).set(H(who())).send({ ids: [b.body.id, a.body.id] });
    expect(order.status).toBe(200);
    const list = await request(app).get(`${base}/courses/${course.id}/lessons`).set(H(who()));
    expect(list.body.sections.map((s) => s.title)).toEqual(['Nâng cao', 'Khởi động']);
  });

  it('xóa phần: bài học còn nguyên, chuyển về không thuộc phần nào', async () => {
    const course = await createCourse({ instructor: teacher });
    const { body: { id } } = await add(course.id, 'Phần 1');
    const lesson = await createLesson(course.id, { sectionId: id, content: 'x' });
    expect((await request(app).delete(`${base}/sections/${id}`).set(H(who()))).status).toBe(200);
    expect(await row('SELECT section_id FROM lessons WHERE id = ?', [lesson.id])).toEqual({ section_id: null });
  });

  it('dữ liệu sai → 400: tên trống / quá dài, danh sách sắp xếp thiếu phần hoặc lẫn phần của khóa khác', async () => {
    const course = await createCourse({ instructor: teacher });
    const elsewhere = await createCourse({ instructor: teacher });
    expect((await add(course.id, '   ')).status).toBe(400);
    expect((await add(course.id, 'a'.repeat(256))).status).toBe(400);
    const a = (await add(course.id, 'A')).body.id; const b = (await add(course.id, 'B')).body.id;
    const foreign = (await add(elsewhere.id, 'C')).body.id;
    const reorder = (ids) => request(app).put(`${base}/courses/${course.id}/sections/reorder`).set(H(who())).send({ ids });
    expect((await reorder([a])).status).toBe(400);
    expect((await reorder([a, a])).status).toBe(400);
    expect((await reorder([a, foreign])).status).toBe(400);
    expect((await reorder('x')).status).toBe(400);
    expect((await reorder([b, a])).status).toBe(200);
  });
});

describe('Phần học — quyền', () => {
  it('giảng viên khác → 404, khóa chờ duyệt → 409, học viên → 403', async () => {
    const course = await createCourse({ instructor: teacher });
    const [{ insertId: id }] = await pool.query('INSERT INTO course_sections (course_id, title, order_index) VALUES (?, ?, 1)', [course.id, 'A']);
    const calls = (u) => [
      request(app).post(`/api/instructor/courses/${course.id}/sections`).set(H(u)).send({ title: 'x' }),
      request(app).put(`/api/instructor/courses/${course.id}/sections/reorder`).set(H(u)).send({ ids: [id] }),
      request(app).put(`/api/instructor/sections/${id}`).set(H(u)).send({ title: 'x' }),
      request(app).delete(`/api/instructor/sections/${id}`).set(H(u)),
    ];
    for (const r of await Promise.all(calls(other))) expect(r.status).toBe(404);
    for (const r of await Promise.all(calls(student))) expect(r.status).toBe(403);
    await pool.query("UPDATE courses SET status = 'PENDING_REVIEW' WHERE id = ?", [course.id]);
    for (const r of await Promise.all(calls(teacher))) expect(r.status).toBe(409);
    expect((await row('SELECT title FROM course_sections WHERE id = ?', [id])).title).toBe('A');
  });

  it('admin gán bài vào phần của khóa khác → 400', async () => {
    const course = await createCourse({ instructor: teacher });
    const elsewhere = await createCourse({ instructor: other });
    const [{ insertId: id }] = await pool.query('INSERT INTO course_sections (course_id, title, order_index) VALUES (?, ?, 1)', [elsewhere.id, 'A']);
    const lesson = await createLesson(course.id);
    expect((await request(app).post(`/api/admin/courses/${course.id}/lessons`).set(H(admin)).send({ title: 'x', sectionId: id })).status).toBe(400);
    expect((await request(app).put(`/api/admin/lessons/${lesson.id}`).set(H(admin)).send({ sectionId: id })).status).toBe(400);
  });
});

describe('Bài mới của khóa đang bán', () => {
  const create = (course, body = {}) =>
    request(app).post(`/api/instructor/courses/${course.id}/lessons`).set(H(teacher)).send({ title: 'Bài mới', ...body });
  const show = (id, user = teacher, base = '/api/instructor') =>
    request(app).put(`${base}/lessons/${id}/visibility`).set(H(user)).send({ hidden: false });

  it('tạo ra ở trạng thái ẩn, không làm tụt tiến độ; khóa nháp thì hiện ngay như trước', async () => {
    const live = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    const done = await createLesson(live.id, { content: 'x' });
    await enroll(student, live.id);
    await request(app).post(`/api/lesson-progress/${done.id}/complete`).set(H(student));
    const res = await create(live, { content: 'Nội dung' });
    expect(res.status).toBe(201);
    expect(res.body.hidden).toBe(true);
    expect((await row('SELECT hidden_at FROM lessons WHERE id = ?', [res.body.id])).hidden_at).toBeTruthy();
    expect(Number((await row('SELECT progress_percent FROM enrollments WHERE course_id = ?', [live.id])).progress_percent)).toBe(100);

    const draft = await createCourse({ instructor: teacher });
    const second = await create(draft);
    expect(second.body.hidden).toBe(false);
    expect((await row('SELECT hidden_at FROM lessons WHERE id = ?', [second.body.id])).hidden_at).toBeNull();
  });

  it('hiện bài: trống hoặc video chưa sẵn sàng → 409; có nội dung → được và ghi shown_at', async () => {
    const course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    const { body: { id } } = await create(course);
    for (const [user, base] of [[teacher, '/api/instructor'], [admin, '/api/admin']]) {
      const empty = await show(id, user, base);
      expect(empty.status).toBe(409);
      expect(empty.body.code).toBe('LESSON_EMPTY');
    }
    await pool.query("UPDATE lessons SET content = 'Có chữ', video_key = 'v', hls_status = 'FAILED' WHERE id = ?", [id]);
    const failed = await show(id);
    expect(failed.status).toBe(409);
    expect(failed.body.code).toBe('LESSON_VIDEO_NOT_READY');

    await pool.query("UPDATE lessons SET hls_status = 'READY' WHERE id = ?", [id]);
    expect((await show(id)).status).toBe(200);
    expect(await row('SELECT hidden_at, shown_at IS NOT NULL AS shown FROM lessons WHERE id = ?', [id])).toEqual({ hidden_at: null, shown: 1 });
  });

  it.each([
    ['tài liệu PDF', (id) => pool.query("UPDATE lessons SET attachment_key = 'k' WHERE id = ?", [id])],
    ['quiz có câu hỏi', async (id) => {
      const [q] = await pool.query("INSERT INTO quizzes (lesson_id, title, pass_score) VALUES (?, 'Q', 70)", [id]);
      await pool.query("INSERT INTO quiz_questions (quiz_id, question, type, position) VALUES (?, 'x', 'single', 0)", [q.insertId]);
    }],
    ['bài tập', (id) => pool.query(
      `INSERT INTO coding_exercises (lesson_id, title, description_md, starter_code, solution_code, function_name, time_limit_ms)
       VALUES (?, 'B', 'Đề', '', 'x', 'f', 1000)`, [id])],
  ])('chỉ có %s cũng tính là có nội dung: hiện được và gửi duyệt được', async (_name, fill) => {
    const live = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    const { body: { id } } = await create(live);
    await fill(id);
    expect((await show(id)).status).toBe(200);

    const draft = await createCourse({ instructor: teacher });
    const lesson = await createLesson(draft.id);
    await fill(lesson.id);
    expect((await request(app).post(`/api/instructor/courses/${draft.id}/submit`).set(H(teacher))).status).toBe(200);
  });

  it('báo bài mới tính từ lúc hiện: chờ đủ thời gian, và báo cả người ghi danh sau khi bài được tạo', async () => {
    const course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    await enroll(student, course.id);
    const { body: { id } } = await create(course, { content: 'Nội dung' });
    // Tạo 3 giờ trước, học viên ghi danh 2 giờ trước, vừa mới hiện
    await pool.query('UPDATE lessons SET created_at = DATE_SUB(NOW(), INTERVAL 3 HOUR) WHERE id = ?', [id]);
    await pool.query('UPDATE enrollments SET enrolled_at = DATE_SUB(NOW(), INTERVAL 2 HOUR)');
    expect((await show(id)).status).toBe(200);
    await announceNewLessons();
    expect(await notes(student, 'course_new_lesson')).toHaveLength(0);

    await pool.query('UPDATE lessons SET shown_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE id = ?', [id]);
    await announceNewLessons();
    expect(await notes(student, 'course_new_lesson')).toHaveLength(1);

    // Ẩn rồi hiện lại bài đã báo: không báo lần nữa
    await createLesson(course.id, { content: 'x' });
    await request(app).put(`/api/instructor/lessons/${id}/visibility`).set(H(teacher)).send({ hidden: true });
    await show(id);
    await pool.query('UPDATE lessons SET shown_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE id = ?', [id]);
    await announceNewLessons();
    expect(await notes(student, 'course_new_lesson')).toHaveLength(1);
  });
});

describe('Gửi duyệt / duyệt: video phải sẵn sàng', () => {
  it.each(['PROCESSING', 'FAILED'])('bài có video %s → không gửi duyệt và không duyệt được, nêu tên bài', async (hls) => {
    const course = await createCourse({ instructor: teacher });
    const lesson = await createLesson(course.id, { content: 'Có chữ' });
    await pool.query("UPDATE lessons SET title = 'Bài Closure', video_key = 'v', hls_status = ? WHERE id = ?", [hls, lesson.id]);
    const res = await request(app).post(`/api/instructor/courses/${course.id}/submit`).set(H(teacher));
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('"Bài Closure"');
    expect(await statusOf(course.id)).toBe('DRAFT');

    await pool.query("UPDATE courses SET status = 'PENDING_REVIEW', submitted_at = NOW() WHERE id = ?", [course.id]);
    const approve = await request(app).put(`/api/admin/courses/${course.id}/approve`).set(H(admin));
    expect(approve.status).toBe(409);
    expect(approve.body.message).toContain('"Bài Closure"');
    expect(await statusOf(course.id)).toBe('PENDING_REVIEW');
  });

  it('bài ẩn không chặn việc gửi duyệt', async () => {
    const course = await createCourse({ instructor: teacher });
    await createLesson(course.id, { content: 'x' });
    const hidden = await createLesson(course.id);
    await pool.query("UPDATE lessons SET hidden_at = NOW(), video_key = 'v', hls_status = 'FAILED' WHERE id = ?", [hidden.id]);
    expect((await request(app).post(`/api/instructor/courses/${course.id}/submit`).set(H(teacher))).status).toBe(200);
  });
});

describe('Admin duyệt đúng bản đã xem', () => {
  it('khóa được rút lại, sửa rồi gửi lại trong lúc admin đang xem → 409 cho cả duyệt lẫn từ chối', async () => {
    const course = await createCourse({ instructor: teacher, status: 'PENDING_REVIEW' });
    await createLesson(course.id, { content: 'x' });
    await pool.query("UPDATE courses SET submitted_at = '2026-01-02 03:04:05' WHERE id = ?", [course.id]);
    const list = await request(app).get('/api/admin/courses?status=PENDING_REVIEW').set(H(admin));
    const seen = list.body.courses[0].submitted_at;
    await pool.query("UPDATE courses SET submitted_at = '2026-01-02 04:00:00' WHERE id = ?", [course.id]);

    const act = (action, body) => request(app).put(`/api/admin/courses/${course.id}/${action}`).set(H(admin)).send(body);
    const stale = await act('approve', { submittedAt: seen });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('COURSE_RESUBMITTED');
    expect((await act('reject', { submittedAt: seen, reason: 'x' })).status).toBe(409);
    expect((await act('approve', { submittedAt: 'linh tinh' })).status).toBe(409);
    expect(await statusOf(course.id)).toBe('PENDING_REVIEW');

    const again = await request(app).get('/api/admin/courses?status=PENDING_REVIEW').set(H(admin));
    expect((await act('approve', { submittedAt: again.body.courses[0].submitted_at })).status).toBe(200);
    expect(await statusOf(course.id)).toBe('PUBLISHED');
  });
});

describe('Admin đổi trạng thái khóa học', () => {
  const put = (id, status) => request(app).put(`/api/admin/courses/${id}`).set(H(admin)).send({ status });

  it('khóa đang chờ duyệt chỉ qua duyệt / từ chối; không đặt tay trạng thái Chờ duyệt / Bị từ chối', async () => {
    const course = await createCourse({ instructor: teacher, status: 'PENDING_REVIEW' });
    await createLesson(course.id, { content: 'x' });
    for (const s of ['PUBLISHED', 'DRAFT', 'ARCHIVED']) expect((await put(course.id, s)).status).toBe(409);
    expect((await request(app).delete(`/api/admin/courses/${course.id}`).set(H(admin))).status).toBe(409);
    expect(await statusOf(course.id)).toBe('PENDING_REVIEW');

    const draft = await createCourse({ instructor: teacher });
    for (const s of ['PENDING_REVIEW', 'REJECTED']) expect((await put(draft.id, s)).status).toBe(409);
    expect(await statusOf(draft.id)).toBe('DRAFT');
  });

  it('giảng viên sở hữu được báo mỗi lần trạng thái thật sự đổi', async () => {
    const course = await createCourse({ instructor: teacher });
    await createLesson(course.id, { content: 'x' });
    await put(course.id, 'PUBLISHED');
    await put(course.id, 'PUBLISHED'); // không đổi → không báo
    await request(app).delete(`/api/admin/courses/${course.id}`).set(H(admin));
    await put(course.id, 'DRAFT');
    const list = await notes(teacher, 'course_status_changed');
    expect(list.map((n) => n.title)).toEqual([
      'Quản trị viên đã xuất bản khóa học của bạn',
      'Quản trị viên đã ngừng bán khóa học của bạn',
      'Quản trị viên đã chuyển khóa học của bạn về Nháp',
    ]);
  });

  it('xuất bản tay cũng theo luật nội dung; sửa thông tin khóa đang bán thì không bị chặn', async () => {
    const course = await createCourse({ instructor: teacher });
    const lesson = await createLesson(course.id);
    expect((await put(course.id, 'PUBLISHED')).status).toBe(400);
    await pool.query("UPDATE lessons SET content = 'x' WHERE id = ?", [lesson.id]);
    expect((await put(course.id, 'PUBLISHED')).status).toBe(200);
    const edit = await request(app).put(`/api/admin/courses/${course.id}`).set(H(admin)).send({ status: 'PUBLISHED', description: '## Mới' });
    expect(edit.status).toBe(200);
  });

  it('khóa không tồn tại → 404', async () => {
    expect((await put(99999, 'DRAFT')).status).toBe(404);
    expect((await request(app).delete('/api/admin/courses/99999').set(H(admin))).status).toBe(404);
  });
});

describe('Báo admin khi giảng viên sửa khóa đang bán', () => {
  const type = 'published_course_changed';
  const edit = (id, body, user = teacher, base = '/api/instructor') => request(app).put(`${base}/lessons/${id}`).set(H(user)).send(body);

  it('nhiều lần sửa chỉ còn một thông báo chưa đọc, dẫn tới đúng khóa', async () => {
    const course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    const lesson = await createLesson(course.id, { content: 'x' });
    await pool.query("UPDATE lessons SET title = 'Bài Closure' WHERE id = ?", [lesson.id]);
    expect((await edit(lesson.id, { isPreview: true })).status).toBe(200);
    await waitFor(() => notes(admin, type), (l) => l.length === 1);
    expect((await request(app).post(`/api/instructor/lessons/${lesson.id}/quiz`).set(H(teacher)).send({ title: 'Quiz', passScore: 70 })).status).toBeLessThan(300);
    const list = await waitFor(() => notes(admin, type), (l) => l.length === 1 && /quiz/.test(l[0].body));
    expect(list).toHaveLength(1);
    expect(list[0].link).toBe(`/admin/courses?course=${course.id}`);
    expect(list[0].body).toContain('Bài Closure');
    const found = await request(app).get(`/api/admin/courses?courseId=${course.id}`).set(H(admin));
    expect(found.body.courses.map((c) => c.id)).toEqual([course.id]);
  });

  it('không báo: khóa nháp, admin tự sửa, yêu cầu lỗi, bài đang ẩn; hiện bài ẩn thì báo', async () => {
    const draft = await createCourse({ instructor: teacher });
    const draftLesson = await createLesson(draft.id, { content: 'x' });
    await edit(draftLesson.id, { title: 'a' });
    const live = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    const lesson = await createLesson(live.id, { content: 'x' });
    await edit(lesson.id, { title: 'b' }, admin, '/api/admin');
    await edit(lesson.id, {});
    const { body: { id } } = await request(app).post(`/api/instructor/courses/${live.id}/lessons`).set(H(teacher)).send({ title: 'Mới', content: 'x' });
    await edit(id, { title: 'Mới hơn' });
    await new Promise((r) => { setTimeout(r, 300); });
    expect(await notes(admin, type)).toHaveLength(0);

    await request(app).put(`/api/instructor/lessons/${id}/visibility`).set(H(teacher)).send({ hidden: false });
    expect(await waitFor(() => notes(admin, type), (l) => l.length === 1)).toHaveLength(1);
  });
});

describe('Giảng viên trên khóa học & tài khoản', () => {
  it('đổi tên trong hồ sơ → tên trên mọi khóa của người đó đổi theo, khóa người khác giữ nguyên', async () => {
    const mine = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    const theirs = await createCourse({ instructor: other });
    expect((await request(app).put('/api/user/profile').set(H(teacher)).send({ name: 'Cô Lan Anh' })).status).toBe(200);
    const name = async (id) => (await row('SELECT instructor_name FROM courses WHERE id = ?', [id])).instructor_name;
    expect(await name(mine.id)).toBe('Cô Lan Anh');
    expect(await name(theirs.id)).not.toBe('Cô Lan Anh');
  });

  it('danh sách giảng viên để gán khóa: chỉ INSTRUCTOR, chỉ admin đọc được', async () => {
    const res = await request(app).get('/api/admin/instructors').set(H(admin));
    expect(res.status).toBe(200);
    expect(res.body.instructors.map((i) => i.id).sort()).toEqual([teacher.id, other.id].sort());
    expect((await request(app).get('/api/admin/instructors').set(H(teacher))).status).toBe(403);
  });

  it('ảnh hưởng khi khóa tài khoản: số khóa đang bán và số dư chưa chi trả', async () => {
    const course = await createCourse({ instructor: teacher, status: 'PUBLISHED', price: 200000 });
    await createCourse({ instructor: teacher, status: 'DRAFT' });
    const order = await createOrder(student, [course.id]);
    await markOrderPaid(order.id);
    const res = await request(app).get(`/api/admin/users/impact?ids=${teacher.id},${student.id}`).set(H(admin));
    expect(res.status).toBe(200);
    const of = (u) => res.body.users.find((x) => x.id === u.id);
    expect(of(teacher)).toMatchObject({ name: 'Cô Lan', role: 'INSTRUCTOR', activeCourses: 1 });
    expect(of(teacher).unpaid).toBeGreaterThan(0);
    expect(of(student)).toMatchObject({ activeCourses: 0, unpaid: 0 });
    expect((await request(app).get('/api/admin/users/impact?ids=abc').set(H(admin))).status).toBe(400);
  });

  it('hạ quyền admin khác được, tự hạ mình thì không; người bị hạ mất quyền ngay', async () => {
    const second = await createUser({ role: 'ADMIN' });
    const setRole = (id, role, by = admin) => request(app).put(`/api/admin/users/${id}/role`).set(H(by)).send({ role });
    expect((await setRole(admin.id, 'USER')).status).toBe(400);
    expect((await setRole(second.id, 'USER')).status).toBe(200);
    expect((await request(app).get('/api/admin/users').set(H(second))).status).toBe(403);
  });
});
