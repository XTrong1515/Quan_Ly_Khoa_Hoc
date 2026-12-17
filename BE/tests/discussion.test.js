/**
 * Hỏi đáp trong bài học: thông báo, nhãn giảng viên, đánh dấu giải đáp, hộp thư câu hỏi.
 */
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser, authHeader: H, createCourse, createLesson, enroll } = require('./helpers');

let teacher, other, asker, friend, stranger, admin, course, lesson;

const ask = (user, content, parentId) =>
  request(app).post(`/api/lessons/${lesson.id}/discussions`).set(H(user)).send({ content, parentId });
const notes = async (user) =>
  (await pool.query('SELECT type, title, body, link, is_read FROM notifications WHERE user_id = ? ORDER BY id', [user.id]))[0];
const inbox = (user, query = {}) => request(app).get('/api/instructor/questions').query(query).set(H(user));

beforeEach(async () => {
  await resetDb();
  teacher  = await createUser({ role: 'INSTRUCTOR', name: 'Cô Lan' });
  other    = await createUser({ role: 'INSTRUCTOR' });
  asker    = await createUser({ name: 'An' });
  friend   = await createUser({ name: 'Bình' });
  stranger = await createUser();
  admin    = await createUser({ role: 'ADMIN' });
  course   = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  lesson   = await createLesson(course.id);
  await enroll(asker, course.id);
  await enroll(friend, course.id);
});
afterAll(() => pool.end());

describe('Thông báo khi có bình luận', () => {
  test('học viên đặt câu hỏi → giảng viên được báo, link mở hộp thư; người hỏi không tự nhận thông báo', async () => {
    const res = await ask(asker, 'Closure là gì ạ?');
    expect(res.status).toBe(201);
    const [n, ...rest] = await notes(teacher);
    expect(rest).toHaveLength(0);
    expect(n).toMatchObject({ type: 'discussion_question', title: 'An đặt câu hỏi', link: `/instructor/questions?thread=${res.body.discussion.id}` });
    expect(n.body).toContain('Closure là gì ạ?');
    expect(await notes(asker)).toHaveLength(0);
    expect(await notes(friend)).toHaveLength(0);
  });

  test('giảng viên trả lời → người hỏi và người từng tham gia được báo, giảng viên thì không', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    await ask(friend, 'Mình cũng thắc mắc', id);
    await pool.query('DELETE FROM notifications');
    const reply = await ask(teacher, 'Trả lời nhé', id);
    expect(reply.body.discussion.author.role).toBe('instructor');

    const link = `/learn/${course.id}/${lesson.id}?discussion=${id}`;
    expect(await notes(asker)).toEqual([expect.objectContaining({ title: 'Giảng viên đã trả lời câu hỏi của bạn', link })]);
    expect(await notes(friend)).toEqual([expect.objectContaining({ title: 'Giảng viên đã trả lời thảo luận bạn tham gia', link })]);
    expect(await notes(teacher)).toHaveLength(0);
  });

  test('học viên trả lời nhau → báo người hỏi + giảng viên, không báo người tham gia khác', async () => {
    const third = await createUser();
    await enroll(third, course.id);
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    await ask(third, 'Hóng', id);
    await pool.query('DELETE FROM notifications');
    await ask(friend, 'Theo mình là…', id);
    expect((await notes(asker)).map((n) => n.title)).toEqual(['Bình đã trả lời câu hỏi của bạn']);
    expect((await notes(teacher)).map((n) => n.type)).toEqual(['discussion_reply']);
    expect(await notes(third)).toHaveLength(0);
  });

  test('nhiều tin trong một chuỗi chưa đọc gộp thành một thông báo (tin mới nhất); đã đọc thì giữ lại', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    await ask(teacher, 'Ý một', id);
    await ask(teacher, 'Ý hai', id);
    let list = await notes(asker);
    expect(list).toHaveLength(1);
    expect(list[0].body).toContain('Ý hai');

    await pool.query('UPDATE notifications SET is_read = TRUE WHERE user_id = ?', [asker.id]);
    await ask(teacher, 'Ý ba', id);
    list = await notes(asker);
    expect(list).toHaveLength(2);
  });

  test('bài đã ẩn: học viên không nhận thông báo dẫn tới trang không mở được', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    await pool.query('UPDATE lessons SET hidden_at = NOW() WHERE id = ?', [lesson.id]);
    expect((await ask(teacher, 'Trả lời', id)).status).toBe(201);
    expect(await notes(asker)).toHaveLength(0);
  });

  test('khóa không có giảng viên vẫn bình luận được', async () => {
    await pool.query('UPDATE courses SET instructor_id = NULL WHERE id = ?', [course.id]);
    expect((await ask(asker, 'Có ai không?')).status).toBe(201);
  });
});

describe('Danh sách thảo luận', () => {
  test('nhãn tác giả: giảng viên của khóa, quản trị viên, học viên', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    await ask(teacher, 'GV', id);
    await ask(admin, 'QTV', id);
    const res = await request(app).get(`/api/lessons/${lesson.id}/discussions`).set(H(asker));
    const [thread] = res.body.discussions;
    expect(thread.author.role).toBeNull();
    expect(thread.replies.map((r) => r.author.role)).toEqual(['instructor', 'admin']);
  });

  test('focus đưa chuỗi cũ lên đầu dù nằm ngoài trang 1; bỏ qua chuỗi của bài khác', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => [lesson.id, asker.id, `Câu ${i}`, new Date(Date.now() - (25 - i) * 60_000)]);
    const [first] = await pool.query('INSERT INTO lesson_discussions (lesson_id, user_id, content, created_at) VALUES ?', [rows]);
    const oldest = first.insertId;
    const get = (query) => request(app).get(`/api/lessons/${lesson.id}/discussions`).query(query).set(H(asker));

    const plain = await get({});
    expect(plain.body).toMatchObject({ total: 25, hasMore: true });
    expect(plain.body.discussions.some((d) => d.id === oldest)).toBe(false);
    expect((await get({ focus: oldest })).body.discussions[0].id).toBe(oldest);
    expect((await get({ page: 2 })).body).toMatchObject({ hasMore: false });

    const lesson2 = await createLesson(course.id);
    const [alien] = await pool.query('INSERT INTO lesson_discussions (lesson_id, user_id, content) VALUES (?, ?, ?)', [lesson2.id, asker.id, 'khác bài']);
    expect((await get({ focus: alien.insertId })).body.discussions.some((d) => d.id === alien.insertId)).toBe(false);
  });
});

describe('Đánh dấu đã giải đáp', () => {
  const mark = (user, id, resolved = true) => request(app).put(`/api/discussions/${id}/resolved`).set(H(user)).send({ resolved });

  test('người hỏi, giảng viên của khóa, admin được; học viên khác và giảng viên khác thì không', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    for (const user of [friend, stranger, other]) expect((await mark(user, id)).status).toBe(403);
    for (const user of [asker, teacher, admin]) {
      expect((await mark(user, id)).status).toBe(200);
      expect((await mark(user, id, false)).status).toBe(200);
    }
    expect((await request(app).put(`/api/discussions/${id}/resolved`).send({ resolved: true })).status).toBe(401);
  });

  test('chỉ bình luận gốc, đúng kiểu dữ liệu', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    const replyId = (await ask(teacher, 'Trả lời', id)).body.discussion.id;
    expect((await mark(teacher, replyId)).status).toBe(404);
    expect((await mark(teacher, id, 'yes')).status).toBe(400);
  });
});

describe('Hộp thư câu hỏi của giảng viên', () => {
  test('câu hỏi đi qua các trạng thái: chờ trả lời → đã trả lời → chờ lại khi học viên hỏi thêm → đã giải đáp', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    const ids = async (status) => (await inbox(teacher, { status })).body.questions.map((q) => q.id);

    const first = await inbox(teacher, { status: 'open' });
    expect(first.body.counts).toEqual({ open: 1, answered: 0, resolved: 0 });
    expect(first.body.questions[0]).toMatchObject({ id, needsAnswer: true, lesson: { id: lesson.id }, course: { id: course.id } });

    await ask(teacher, 'Trả lời', id);
    expect(await ids('open')).toEqual([]);
    expect(await ids('answered')).toEqual([id]);

    await ask(asker, 'Em chưa rõ ạ', id);
    expect(await ids('open')).toEqual([id]);

    await request(app).put(`/api/discussions/${id}/resolved`).set(H(teacher)).send({ resolved: true });
    expect(await ids('open')).toEqual([]);
    expect(await ids('resolved')).toEqual([id]);
    expect((await request(app).get('/api/instructor/questions/summary').set(H(teacher))).body).toEqual({ open: 0, answered: 0, resolved: 1 });
  });

  test('người hỏi nhắn thêm vào câu đã giải đáp → mở lại; người khác nhắn thì vẫn đã giải đáp', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    await ask(teacher, 'Trả lời', id);
    await request(app).put(`/api/discussions/${id}/resolved`).set(H(asker)).send({ resolved: true });
    const counts = async () => (await inbox(teacher)).body.counts;

    await ask(friend, 'Cảm ơn cô', id);
    await ask(teacher, 'Không có gì', id);
    expect(await counts()).toEqual({ open: 0, answered: 0, resolved: 1 });

    await ask(asker, 'Em vẫn bị lỗi ạ', id);
    expect(await counts()).toEqual({ open: 1, answered: 0, resolved: 0 });
    const [[row]] = await pool.query('SELECT updated_at = created_at AS untouched FROM lesson_discussions WHERE id = ?', [id]);
    expect(row.untouched).toBe(1); // mở lại không được hiện thành "đã chỉnh sửa"
  });

  test('chỉ thấy câu hỏi của khóa mình, kể cả khi truyền thẳng thread', async () => {
    const id = (await ask(asker, 'Câu hỏi')).body.discussion.id;
    expect((await inbox(other)).body).toMatchObject({ questions: [], counts: { open: 0 } });
    expect((await inbox(other, { thread: id })).body.questions).toEqual([]);
    expect((await inbox(teacher, { thread: id })).body.questions).toHaveLength(1);
    expect((await inbox(asker)).status).toBe(403);
  });

  test('bỏ qua bài đã ẩn và lời chào của giảng viên chưa ai trả lời; có học viên trả lời thì hiện', async () => {
    const hello = (await ask(teacher, 'Chào cả lớp')).body.discussion.id;
    expect((await inbox(teacher)).body.questions).toEqual([]);
    await ask(asker, 'Dạ em hỏi…', hello);
    expect((await inbox(teacher, { status: 'open' })).body.questions.map((q) => q.id)).toEqual([hello]);
    await pool.query('UPDATE lessons SET hidden_at = NOW() WHERE id = ?', [lesson.id]);
    expect((await inbox(teacher)).body.counts.open).toBe(0);
  });

  test('câu chờ lâu nhất lên đầu, lọc theo khóa', async () => {
    const a = (await ask(asker, 'Một')).body.discussion.id;
    const b = (await ask(friend, 'Hai')).body.discussion.id;
    expect((await inbox(teacher, { status: 'open' })).body.questions.map((q) => q.id)).toEqual([a, b]);
    const course2 = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    expect((await inbox(teacher, { courseId: course2.id })).body).toMatchObject({ questions: [], counts: { open: 0 } });
  });
});

test('gửi bình luận quá nhanh bị chặn theo từng người', async () => {
  const before = process.env.DISCUSSION_RATE_LIMIT;
  process.env.DISCUSSION_RATE_LIMIT = '3';
  try {
    // id riêng: bộ đếm theo user id còn giữ số của các test trước (TRUNCATE làm id lặp lại)
    for (const [user, id] of [[friend, 9001], [asker, 9002]]) {
      await pool.query('DELETE FROM enrollments WHERE user_id = ?', [user.id]);
      await pool.query('UPDATE users SET id = ? WHERE id = ?', [id, user.id]);
      user.id = id;
      await enroll(user, course.id);
    }
    for (let i = 0; i < 3; i++) expect((await ask(friend, `#${i}`)).status).toBe(201);
    expect((await ask(friend, 'nữa')).status).toBe(429);
    expect((await ask(asker, 'Người khác vẫn gửi được')).status).toBe(201);
  } finally {
    process.env.DISCUSSION_RATE_LIMIT = before;
  }
});
