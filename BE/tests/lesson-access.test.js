// Học lần lượt: bài chưa tới lượt bị khóa ở MỌI đường vào, kể cả trợ lý AI và tìm kiếm.
const mockStream = jest.fn();
const mockEmbed = jest.fn();
jest.mock('@google/genai', () => ({
  ...jest.requireActual('@google/genai'),
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: { generateContentStream: mockStream, generateContent: jest.fn(), embedContent: mockEmbed },
  })),
}));
process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_MODEL = 'model-a';
process.env.GEMINI_FALLBACK_MODELS = '';
process.env.EMBED_PROVIDER = 'gemini';
process.env.SEQUENTIAL_LESSONS = 'true';

const request = require('supertest');
const app = require('../src/app');
const lessonIndex = require('../src/services/ai/lesson-index');
const assistant = require('../src/services/ai/assistant-prompt');
const {
  pool, resetDb, createUser, authHeader, createCourse, createLesson, enroll,
} = require('./helpers');

const VOCAB = ['closure', 'promise', 'mảng'];
const embedImpl = async ({ contents }) => ({
  embeddings: contents.map((c) => ({ values: [...VOCAB.map((w) => String(c).toLowerCase().split(w).length - 1), 0.05] })),
});
const reply = () => (async function* gen() { yield { text: 'Trả lời' }; }());

let teacher; let learner; let course; let a; let b; let c; let quizC;
const as = (user, method, url, body) => {
  const r = request(app)[method](url).set(authHeader(user));
  return body ? r.send(body) : r;
};
const complete = (lesson, user = learner) => as(user, 'post', `/api/lesson-progress/${lesson.id}/complete`);
const section = async (courseId, title, order) => ({
  id: (await pool.query('INSERT INTO course_sections (course_id, title, order_index) VALUES (?, ?, ?)', [courseId, title, order]))[0].insertId,
});

beforeEach(async () => {
  await resetDb();
  mockStream.mockReset().mockImplementation(async () => reply());
  mockEmbed.mockReset().mockImplementation(embedImpl);
  teacher = await createUser({ role: 'INSTRUCTOR', name: 'Cô Lan' });
  learner = await createUser();
  course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  // Phần 2 được tạo trước phần 1: thứ tự học phải theo mục lục, không theo order_index / id của bài
  const s2 = await section(course.id, 'Phần 2', 2);
  const s1 = await section(course.id, 'Phần 1', 1);
  c = await createLesson(course.id, { sectionId: s2.id, content: 'Promise là kết quả bất đồng bộ. promise promise' });
  a = await createLesson(course.id, { sectionId: s1.id, content: 'Closure nhớ scope. closure closure' });
  b = await createLesson(course.id, { sectionId: s1.id, content: 'mảng mảng mảng' });
  await enroll(learner, course.id);
  const [q] = await pool.query('INSERT INTO quizzes (lesson_id, title, pass_score) VALUES (?, ?, 50)', [c.id, 'Q']);
  quizC = q.insertId;
});
afterAll(() => pool.end());

describe('Khóa bài chưa tới lượt', () => {
  test('mới ghi danh: chỉ bài đầu mở; bài sau trả 403 LESSON_LOCKED kèm bài cần học', async () => {
    const res = await as(learner, 'get', `/api/lessons/${a.id}`);
    expect(res.status).toBe(200);
    expect(res.body.sections.flatMap((s) => s.lessons).map((l) => [l.id, l.locked])).toEqual([[a.id, false], [b.id, true], [c.id, true]]);

    const locked = await as(learner, 'get', `/api/lessons/${b.id}`);
    expect(locked.status).toBe(403);
    expect(locked.body).toMatchObject({ code: 'LESSON_LOCKED', courseId: course.id, openLesson: { id: a.id } });
    expect(JSON.stringify(locked.body)).not.toContain('mảng mảng');
  });

  test.each([
    ['get', (l) => `/api/lessons/${l.id}/quiz`],
    ['get', (l) => `/api/lessons/${l.id}/attachment`],
    ['get', (l) => `/api/lessons/${l.id}/hls/index.m3u8`],
    ['get', (l) => `/api/lessons/${l.id}/hls/key`],
    ['get', (l) => `/api/lessons/${l.id}/exercise`],
    ['post', (l) => `/api/lessons/${l.id}/exercise/submit`],
    ['get', (l) => `/api/lessons/${l.id}/discussions`],
    ['put', (l) => `/api/lesson-progress/${l.id}`],
    ['post', (l) => `/api/lesson-progress/${l.id}/complete`],
  ])('%s %p bị chặn', async (method, url) => {
    const res = await as(learner, method, url(c), method === 'get' ? undefined : {});
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('LESSON_LOCKED');
  });

  test('không nộp được quiz của bài đang khóa → không hoàn thành vượt được', async () => {
    const [q] = await pool.query("INSERT INTO quiz_questions (quiz_id, question, type) VALUES (?, 'H', 'single')", [quizC]);
    const [o] = await pool.query("INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES (?, 'Đ', 1)", [q.insertId]);
    const res = await as(learner, 'post', `/api/quizzes/${quizC}/attempt`, { answers: [{ questionId: q.insertId, optionId: o.insertId }] });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('LESSON_LOCKED');
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM quiz_attempts');
    expect(Number(n)).toBe(0);
  });

  test('hoàn thành bài này thì bài kế mở, bài sau nữa vẫn khóa', async () => {
    expect((await complete(a)).status).toBe(200);
    expect((await as(learner, 'get', `/api/lessons/${b.id}`)).status).toBe(200);
    expect((await as(learner, 'get', `/api/lessons/${c.id}`)).status).toBe(403);
    expect((await complete(b)).status).toBe(200);
    expect((await as(learner, 'get', `/api/lessons/${c.id}`)).status).toBe(200);
  });

  test('giảng viên chèn bài mới phía trước: bài đã mở không bị khóa lại', async () => {
    await complete(a); await complete(b);
    const [[s1]] = await pool.query("SELECT id FROM course_sections WHERE title = 'Phần 1'");
    const extra = await createLesson(course.id, { sectionId: s1.id });
    await pool.query('UPDATE lessons SET order_index = 0 WHERE id = ?', [extra.id]);
    expect((await as(learner, 'get', `/api/lessons/${c.id}`)).status).toBe(200);
    expect((await as(learner, 'get', `/api/lessons/${extra.id}`)).status).toBe(200);
  });

  test('bài ẩn không chặn đường', async () => {
    await complete(a);
    await pool.query('UPDATE lessons SET hidden_at = NOW() WHERE id = ?', [b.id]);
    expect((await as(learner, 'get', `/api/lessons/${c.id}`)).status).toBe(200);
  });

  test('giảng viên sở hữu và admin không bị khóa; người chưa mua nhận 403 thường', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    for (const u of [teacher, admin]) {
      const res = await as(u, 'get', `/api/lessons/${c.id}`);
      expect(res.status).toBe(200);
      expect(res.body.sections.flatMap((s) => s.lessons).some((l) => l.locked)).toBe(false);
    }
    const res = await as(await createUser(), 'get', `/api/lessons/${c.id}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBeUndefined();
  });

  test('SEQUENTIAL_LESSONS=false → học tự do', async () => {
    process.env.SEQUENTIAL_LESSONS = 'false';
    try { expect((await as(learner, 'get', `/api/lessons/${c.id}`)).status).toBe(200); } finally { process.env.SEQUENTIAL_LESSONS = 'true'; }
  });

  test('"Học tiếp" và "Vào học" trỏ bài đầu tiên chưa xong theo thứ tự mục lục', async () => {
    const next = async () => [
      (await as(learner, 'get', '/api/enrollments/me')).body.enrollments[0].nextLessonId,
      (await as(learner, 'get', `/api/courses/${course.slug}`)).body.nextLessonId,
    ];
    expect(await next()).toEqual([a.id, a.id]);
    await complete(a);
    expect(await next()).toEqual([b.id, b.id]);
  });
});

describe('Trợ lý AI không dạy trước bài đang khóa', () => {
  const promptOf = () => JSON.stringify(mockStream.mock.calls.at(-1)[0]);

  test('nguồn trích và tìm kiếm không chứa nội dung bài khóa; học tới thì có', async () => {
    for (const l of [a, b, c]) await lessonIndex.indexLesson(l.id);
    expect(await lessonIndex.retrieveForChat({ message: 'promise promise', userId: learner.id })).toEqual([]);
    const hit = (await as(learner, 'get', '/api/ai/search?q=promise')).body.results.find((r) => r.lessonId === c.id);
    expect(hit).toMatchObject({ accessible: false, locked: true, snippet: null });

    await complete(a); await complete(b);
    expect((await lessonIndex.retrieveForChat({ message: 'promise promise', userId: learner.id })).map((r) => r.lessonId)).toEqual([c.id]);
  });

  test('hỏi từ trang học: prompt chỉ có TÊN bài sau, không có nội dung', async () => {
    for (const l of [a, b, c]) await lessonIndex.indexLesson(l.id);
    await as(learner, 'post', '/api/ai/chat', { message: 'promise là gì?', lessonId: a.id });
    const [[{ title }]] = await pool.query('SELECT title FROM lessons WHERE id = ?', [c.id]);
    expect(promptOf()).toContain('upcoming');
    expect(promptOf()).toContain(title);
    expect(promptOf()).not.toContain('kết quả bất đồng bộ');
  });

  test('AI từ chối nhầm câu hỏi về bài sau → máy chủ thay bằng lời chỉ tới bài đó; lạc đề thật thì giữ nguyên', () => {
    const lesson = { upcoming: ['Strategy: thay chuỗi if…else', 'Observer: báo tin mà không cần biết người nhận', 'Singleton và Dependency Injection', 'Tạo, chèn và xóa phần tử'] };
    expect(assistant.fixLessonRefusal(assistant.REFUSAL, 'Singleton dùng thế nào, cho mình code', lesson)).toContain('**Singleton và Dependency Injection**');
    expect(assistant.fixLessonRefusal(assistant.REFUSAL, 'cách tạo món bánh mì', lesson)).toBeNull();
    expect(assistant.fixLessonRefusal(assistant.REFUSAL, 'Observer là gì?', lesson)).toContain('**Observer: báo tin mà không cần biết người nhận**');
    expect(assistant.fixLessonRefusal(assistant.REFUSAL, 'Thời tiết hôm nay?', lesson)).toBeNull();
    expect(assistant.fixLessonRefusal('Observer là…', 'Observer là gì?', lesson)).toBeNull();
  });

  test('AI vẫn viết code dạy trước bài sau → máy chủ cắt, học viên không nhận được code ở bất kỳ sự kiện nào', async () => {
    await pool.query("UPDATE lessons SET title = 'Singleton và Dependency Injection' WHERE id = ?", [c.id]);
    mockStream.mockImplementation(async () => (async function* gen() {
      yield { text: 'Singleton chỉ có một instance.\n\nVí dụ:\n\n```js\nclass BiMat {}\n' };
      yield { text: '```\n\nPhần này học ở bài **Singleton và Dependency Injection**.' };
    }()));
    const res = await as(learner, 'post', '/api/ai/chat', { message: 'Singleton dùng thế nào, cho mình code', lessonId: a.id });
    expect(res.text).toContain('Singleton chỉ có một instance.');
    expect(res.text).toContain('**Singleton và Dependency Injection**');
    expect(res.text).not.toContain('BiMat');
    expect(res.text).not.toContain('Ví dụ:');
    const [[saved]] = await pool.query("SELECT content FROM ai_messages WHERE role = 'assistant'");
    expect(saved.content).not.toContain('BiMat');
    expect(promptOf()).toContain('LƯU Ý CHO CÂU HỎI NÀY');
  });

  test('câu hỏi thường có code thì không bị cắt', async () => {
    mockStream.mockImplementation(async () => (async function* gen() { yield { text: 'Closure:\n```js\nconst x = 1;\n```' }; }()));
    const res = await as(learner, 'post', '/api/ai/chat', { message: 'closure là gì?', lessonId: a.id });
    expect(res.text).toContain('const x = 1;');
  });

  test('không mở được hội thoại gắn với bài đang khóa', async () => {
    const res = await as(learner, 'post', '/api/ai/chat', { message: 'tóm tắt bài này', lessonId: c.id });
    expect(res.status).toBe(403);
    expect(mockStream).not.toHaveBeenCalled();
  });
});

describe('GET /api/instructors/:id', () => {
  test('khách xem được hồ sơ, khóa đã xuất bản, tên bài đang hiển thị; không lộ thông tin riêng', async () => {
    await pool.query("UPDATE users SET headline = 'Kỹ sư JS', bio = 'Dạy 10 năm', phone = '0900000001', bank_account_number = '123456789' WHERE id = ?", [teacher.id]);
    await createCourse({ instructor: teacher, status: 'DRAFT' });
    await pool.query('UPDATE lessons SET hidden_at = NOW() WHERE id = ?', [b.id]);
    await pool.query("INSERT INTO reviews (user_id, course_id, rating, comment, status) VALUES (?, ?, 5, 'Rất hay', 'VISIBLE')", [learner.id, course.id]);

    const res = await request(app).get(`/api/instructors/${teacher.id}`);
    expect(res.status).toBe(200);
    expect(res.body.instructor).toMatchObject({ name: 'Cô Lan', headline: 'Kỹ sư JS', bio: 'Dạy 10 năm' });
    expect(res.body.stats).toEqual({ courses: 1, lessons: 2, students: 1, reviews: 1, rating: 5 });
    expect(res.body.courses[0].curriculum.map((l) => l.id)).toEqual([a.id, c.id]);
    expect(res.body.reviews[0]).toMatchObject({ comment: 'Rất hay' });
    const raw = JSON.stringify(res.body);
    for (const secret of [teacher.email, learner.email, '0900000001', '123456789', 'password', 'bất đồng bộ']) expect(raw).not.toContain(secret);
  });

  test('học viên thường, tài khoản khóa, admin không đứng lớp, id sai → 404', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const blocked = await createUser({ role: 'INSTRUCTOR', status: 'LOCKED' });
    for (const id of [learner.id, admin.id, blocked.id, 999999, 'abc']) {
      expect((await request(app).get(`/api/instructors/${id}`)).status).toBe(404);
    }
  });
});
