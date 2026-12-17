// AI giai đoạn 2: tìm kiếm ngữ nghĩa + RAG, lộ trình học theo kết quả, AI nhận xét code.
// Mock SDK Gemini (chat, JSON, embedding) → không tốn quota; embedding giả = túi từ khóa để cosine có nghĩa.
const mockStream = jest.fn();
const mockGenerate = jest.fn();
const mockEmbed = jest.fn();
jest.mock('@google/genai', () => ({
  ...jest.requireActual('@google/genai'),
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: { generateContentStream: mockStream, generateContent: mockGenerate, embedContent: mockEmbed },
  })),
}));

process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_MODEL = 'model-a';
process.env.GEMINI_FALLBACK_MODELS = 'model-b';
process.env.LLM_BACKOFF_MS = '0';
process.env.EMBED_PROVIDER = 'gemini';

const request = require('supertest');
const app = require('../src/app');
const llm = require('../src/services/llm');
const assistant = require('../src/services/ai/assistant-prompt');
const lessonIndex = require('../src/services/ai/lesson-index');
const { solutionLeak } = require('../src/services/ai/code-review');
const { planValidator } = require('../src/services/ai/learning-path');
const {
  pool, resetDb, createUser, authHeader, createCourse, createLesson, enroll,
} = require('./helpers');

/* Embedding giả: mỗi chiều = số lần xuất hiện một từ khóa (+ hằng số nhỏ) */
const VOCAB = ['closure', 'promise', 'mảng', 'react', 'scope'];
const fakeVector = (text) => {
  const t = String(text).toLowerCase();
  return [...VOCAB.map((w) => t.split(w).length - 1), 0.05];
};
const embedImpl = async ({ contents }) => ({ embeddings: contents.map((c) => ({ values: fakeVector(c) })) });

function fakeStream(pieces) {
  return (async function* gen() {
    for (const text of pieces) yield { text };
  }());
}
const parseSse = (text) => text.trim().split('\n\n').map((block) => ({
  event: block.match(/^event: (.+)$/m)?.[1],
  data: JSON.parse(block.match(/^data: (.+)$/m)?.[1] ?? 'null'),
}));

let learner; let other; let paid; let free; let lClosure; let lPromise; let lHidden; let lLocked; let draftLesson;

beforeAll(async () => {
  await resetDb();
  assistant.resetCatalogCache();
  mockEmbed.mockImplementation(embedImpl);
  learner = await createUser();
  other = await createUser();
  paid = await createCourse({ status: 'PUBLISHED', price: 200000 });
  free = await createCourse({ status: 'PUBLISHED', price: 300000 });
  const draft = await createCourse({ status: 'DRAFT' });
  lClosure = await createLesson(paid.id, { content: '### Closure\nClosure là hàm nhớ scope bên ngoài. closure closure' });
  lPromise = await createLesson(paid.id, { content: 'Promise đại diện cho kết quả bất đồng bộ. promise promise' });
  lHidden = await createLesson(paid.id, { content: 'closure bí mật bị ẩn closure closure' });
  await pool.query('UPDATE lessons SET hidden_at = NOW() WHERE id = ?', [lHidden.id]);
  lLocked = await createLesson(free.id, { content: 'Nội dung trả phí về closure. closure closure' });
  draftLesson = await createLesson(draft.id, { content: 'closure trong khóa nháp closure closure' });
  await enroll(learner, paid.id);
  for (const l of [lClosure, lPromise, lHidden, lLocked, draftLesson]) await lessonIndex.indexLesson(l.id);
});
afterAll(() => pool.end());
beforeEach(() => {
  mockStream.mockReset(); mockGenerate.mockReset(); llm.resetCooldowns();
  mockEmbed.mockReset(); mockEmbed.mockImplementation(embedImpl);
});

/* ══════════════════════ Chỉ mục & tìm kiếm ══════════════════════ */

describe('Đánh chỉ mục nội dung bài học', () => {
  it('cắt đoạn theo tiêu đề mục, giữ nguyên khối code', () => {
    const chunks = lessonIndex.chunkLesson('Mở đầu.\n\n## Phần A\nNội dung A\n\n```js\nconst a = 1;\n\nconst b = 2;\n```\n\n## Phần B\nNội dung B');
    expect(chunks.map((c) => c.heading)).toEqual([null, 'Phần A', 'Phần B']);
    expect(chunks[1].text).toContain('const a = 1;\n\nconst b = 2;');
  });

  it('HTML cũ → văn bản; tách từ bỏ dấu tiếng Việt', () => {
    expect(lessonIndex.toText('<h2>Mảng</h2><p>map &amp; filter</p>')).toContain('## Mảng');
    expect(lessonIndex.tokenize('Hàm bất đồng bộ === đúng')).toEqual(['ham', 'bat', 'dong', 'bo', '===', 'dung']);
  });

  it('Markdown có thẻ HTML trong code không bị coi là HTML cũ', () => {
    const md = 'Danh sách:\n\n```jsx\nfor (let i = 0; i < 3; i++) {}\nreturn <li>{x}</li>;\n```';
    expect(lessonIndex.toText(md)).toBe(md);
  });

  it('đoạn cắt bằng phiên bản cũ của bộ cắt → cần đánh chỉ mục lại', async () => {
    const [[l]] = await pool.query('SELECT l.title, l.content, c.title AS courseTitle FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?', [lClosure.id]);
    const old = require('crypto').createHash('sha1').update(`${l.courseTitle}\n${l.title}\n${l.content}`).digest('hex');
    await pool.query('UPDATE lesson_chunks SET content_hash = ? WHERE lesson_id = ?', [old, lClosure.id]);
    expect((await lessonIndex.staleLessonIds()).stale).toContain(lClosure.id);
    await lessonIndex.indexLesson(lClosure.id);
    expect((await lessonIndex.staleLessonIds()).stale).not.toContain(lClosure.id);
  });

  it('lưu vector kèm nhãn model; nội dung không đổi thì không embed lại', async () => {
    const [[row]] = await pool.query(
      `SELECT v.model AS embedding_model, LENGTH(v.embedding) AS bytes FROM lesson_chunk_vectors v
       JOIN lesson_chunks c ON c.id = v.chunk_id WHERE c.lesson_id = ?`, [lClosure.id],
    );
    expect(row.embedding_model).toBe('gemini/gemini-embedding-001@768');
    expect(row.bytes).toBe(VOCAB.length * 4 + 4);
    const r = await lessonIndex.indexLesson(lClosure.id);
    expect(r.skipped).toBe(true);
    expect(mockEmbed).not.toHaveBeenCalled();
  });

  it('embedding lỗi → vẫn lưu đoạn (chưa có vector) để tìm theo từ khóa', async () => {
    const extra = await createLesson(paid.id, { content: 'Ghi chú về react hooks' });
    mockEmbed.mockRejectedValue(Object.assign(new Error('503 UNAVAILABLE'), { status: 503 }));
    const r = await lessonIndex.indexLesson(extra.id);
    expect(r).toMatchObject({ embedded: false, chunks: 1 });
    const { stale } = await lessonIndex.staleLessonIds();
    expect(stale).toContain(extra.id); // lần sau sẽ embed bù
    await pool.query('DELETE FROM lessons WHERE id = ?', [extra.id]);
  });
});

describe('Đánh chỉ mục nền: embedding lỗi thì tự thử lại', () => {
  it('lưu bài lúc Gemini hết quota → hẹn chạy lại, có vector mà không cần lưu lại bài', async () => {
    const extra = await createLesson(paid.id, { content: 'Ghi chú về react hooks' });
    // Bắt các hẹn giờ của hàng đợi (3 giây / 1 phút / 5 phút) để chạy ngay; hẹn giờ khác giữ nguyên
    const real = global.setTimeout;
    const timers = [];
    const spy = jest.spyOn(global, 'setTimeout').mockImplementation((fn, ms, ...args) => {
      if (![3000, 60_000, 300_000].includes(ms)) return real(fn, ms, ...args);
      timers.push({ fn, ms });
      return { unref() {} };
    });
    const until = async (check) => {
      for (let i = 0; i < 100; i += 1) { if (await check()) return true; await new Promise((r) => { real(r, 20); }); }
      return false;
    };
    process.env.AI_INDEX_AUTO = 'true';
    try {
      mockEmbed.mockRejectedValue(Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 }));
      lessonIndex.scheduleIndex(extra.id);
      timers.shift().fn();
      expect(await until(() => timers.length === 1)).toBe(true);
      expect(timers[0].ms).toBe(60_000);
      timers.shift().fn(); // vẫn lỗi → lần sau chờ lâu hơn
      expect(await until(() => timers.length === 1)).toBe(true);
      expect(timers[0].ms).toBe(300_000);

      mockEmbed.mockImplementation(embedImpl);
      timers.shift().fn();
      expect(await until(async () => !(await lessonIndex.staleLessonIds()).stale.length)).toBe(true);
      expect(timers).toHaveLength(0); // đủ vector rồi thì không hẹn nữa
    } finally {
      process.env.AI_INDEX_AUTO = 'false';
      spy.mockRestore();
      await pool.query('DELETE FROM lessons WHERE id = ?', [extra.id]);
    }
  });
});

describe('Vector theo từng model: Gemini + AI local (Ollama)', () => {
  const saved = { llm: process.env.LLM_PROVIDER, embed: process.env.EMBED_PROVIDER };
  let fetchSpy;
  beforeAll(() => {
    process.env.LLM_PROVIDER = 'auto';
    process.env.EMBED_PROVIDER = 'auto';
    // Ollama /api/embed giả: cùng kiểu túi từ khóa nhưng là model khác (vector khác nhãn)
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      const { input } = JSON.parse(init.body);
      return new Response(JSON.stringify({ embeddings: input.map((t) => fakeVector(t)) }), { status: 200 });
    });
  });
  afterAll(() => {
    fetchSpy.mockRestore();
    process.env.LLM_PROVIDER = saved.llm;
    process.env.EMBED_PROVIDER = saved.embed;
  });

  it('mỗi đoạn có vector của cả hai model; chỉ embed bù model còn thiếu', async () => {
    const r = await lessonIndex.indexLesson(lClosure.id);
    expect(r.models).toEqual(['gemini/gemini-embedding-001@768', 'ollama/embeddinggemma']);
    expect(mockEmbed).not.toHaveBeenCalled(); // vector Gemini đã có từ trước
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [rows] = await pool.query(
      `SELECT v.model FROM lesson_chunk_vectors v JOIN lesson_chunks c ON c.id = v.chunk_id WHERE c.lesson_id = ? ORDER BY v.model`,
      [lClosure.id],
    );
    expect(rows.map((x) => x.model)).toEqual(['gemini/gemini-embedding-001@768', 'ollama/embeddinggemma']);
  });

  it('Gemini sập → câu hỏi được embed bằng model local, RAG vẫn có đoạn trích', async () => {
    for (const l of [lPromise, lLocked]) await lessonIndex.indexLesson(l.id);
    mockEmbed.mockRejectedValue(Object.assign(new Error('503 UNAVAILABLE'), { status: 503 }));
    const r = await lessonIndex.searchLessons({ query: 'closure là gì', userId: learner.id, accessibleOnly: true, purpose: 'rag' });
    expect(r).toMatchObject({ mode: 'semantic', model: 'ollama/embeddinggemma' });
    expect(r.results[0].lessonId).toBe(lClosure.id);
    const chat = await lessonIndex.retrieveForChat({ message: 'closure là gì', userId: learner.id });
    expect(chat.map((x) => x.lessonId)).toEqual([lClosure.id]);
  });

  it('ngưỡng điểm riêng cho từng model', () => {
    expect(lessonIndex.thresholdsFor('ollama/embeddinggemma')).toEqual({ search: 0.3, rag: 0.35 });
    expect(lessonIndex.thresholdsFor('gemini/gemini-embedding-001@768')).toEqual({ search: 0.53, rag: 0.57 });
  });
});

describe('GET /api/ai/search — tìm kiếm ngữ nghĩa', () => {
  it('đúng bài theo nghĩa; bài đã mua có đoạn trích, khóa chưa mua chỉ có tên; bỏ bài ẩn và khóa nháp', async () => {
    const res = await request(app).get('/api/ai/search').query({ q: 'closure là gì' }).set(authHeader(learner));
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('semantic');
    const ids = res.body.results.map((r) => r.lessonId);
    expect(ids.slice(0, 2).sort()).toEqual([lClosure.id, lLocked.id].sort());
    expect(ids).toContain(lLocked.id);
    expect(ids).not.toContain(lHidden.id);
    expect(ids).not.toContain(draftLesson.id);
    expect(ids).not.toContain(lPromise.id); // không liên quan → dưới ngưỡng
    const locked = res.body.results.find((r) => r.lessonId === lLocked.id);
    expect(locked).toMatchObject({ accessible: false, snippet: null });
    expect(res.body.results.find((r) => r.lessonId === lClosure.id).snippet).toContain('Closure');
    expect(res.body.results[0]).not.toHaveProperty('text');
  });

  it('khóa ngừng bán (ARCHIVED): người đã mua vẫn tìm được, người chưa mua không thấy', async () => {
    await pool.query("UPDATE courses SET status = 'ARCHIVED' WHERE id = ?", [paid.id]);
    try {
      const search = async (u) => (await request(app).get('/api/ai/search').query({ q: 'closure là gì' }).set(authHeader(u))).body.results.map((r) => r.lessonId);
      expect(await search(learner)).toContain(lClosure.id);
      expect(await search(other)).not.toContain(lClosure.id);
    } finally {
      await pool.query("UPDATE courses SET status = 'PUBLISHED' WHERE id = ?", [paid.id]);
    }
  });

  it('không embed được câu truy vấn → tìm theo từ khóa', async () => {
    mockEmbed.mockRejectedValue(new TypeError('fetch failed'));
    const res = await request(app).get('/api/ai/search').query({ q: 'promise bất đồng bộ' }).set(authHeader(learner));
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('keyword');
    expect(res.body.results[0].lessonId).toBe(lPromise.id);
  });

  it('kiểm tra đầu vào và yêu cầu đăng nhập', async () => {
    expect((await request(app).get('/api/ai/search').query({ q: 'a' }).set(authHeader(learner))).status).toBe(400);
    expect((await request(app).get('/api/ai/search').query({ q: 'closure' })).status).toBe(401);
  });
});

describe('RAG trong trợ lý học viên', () => {
  it('đưa đoạn bài học viên được xem vào prompt và trả "bài học liên quan"', async () => {
    mockStream.mockResolvedValue(fakeStream(['Closure là hàm nhớ scope — xem lại bài **closure**.']));
    const res = await request(app).post('/api/ai/chat').set(authHeader(learner)).send({ message: 'closure hoạt động thế nào?' });
    const done = parseSse(res.text).find((e) => e.event === 'done').data;
    expect(done.sources.map((s) => s.lessonId)).toEqual([lClosure.id]);
    expect(done.sources[0]).not.toHaveProperty('text');
    const system = mockStream.mock.calls[0][0].config.systemInstruction;
    expect(system).toContain('<sources>');
    expect(system).toContain('hàm nhớ scope');
    expect(system).not.toContain('Nội dung trả phí'); // khóa chưa mua không vào prompt
    expect(system).not.toContain('bí mật bị ẩn');
    const [[saved]] = await pool.query("SELECT sources FROM ai_messages WHERE role = 'assistant' ORDER BY id DESC LIMIT 1");
    expect(JSON.stringify(saved.sources)).toContain(String(lClosure.id));
  });

  it('người chưa mua khóa: không có đoạn trích nào', async () => {
    mockStream.mockResolvedValue(fakeStream(['ok']));
    const res = await request(app).post('/api/ai/chat').set(authHeader(other)).send({ message: 'closure là gì?' });
    const done = parseSse(res.text).find((e) => e.event === 'done').data;
    expect(done.sources).toEqual([]);
    expect(mockStream.mock.calls[0][0].config.systemInstruction).not.toContain('<sources>');
  });

  it('câu bị chặn lạc đề → không gọi embedding', async () => {
    const res = await request(app).post('/api/ai/chat').set(authHeader(learner)).send({ message: 'giải phương trình x^2 - 4 = 0' });
    expect(parseSse(res.text).find((e) => e.event === 'done').data.sources).toEqual([]);
    expect(mockEmbed).not.toHaveBeenCalled();
  });
});

describe('Chuỗi model: model bị ngừng (404) → chuyển model kế tiếp', () => {
  it('404 "no longer available" không làm hỏng cả chuỗi', async () => {
    mockStream
      .mockRejectedValueOnce(Object.assign(new Error('{"error":{"code":404,"message":"This model is no longer available to new users","status":"NOT_FOUND"}}'), { status: 404 }))
      .mockResolvedValueOnce(fakeStream(['ok']));
    const r = await llm.streamChat({ system: 's', message: 'hi' });
    expect(r.model).toBe('model-b');
  });
  it('luồng trả lời bị đứt ("Incomplete JSON segment") trước khi có chữ → đổi model', async () => {
    mockStream.mockRejectedValueOnce(new Error('Incomplete JSON segment at the end')).mockResolvedValueOnce(fakeStream(['ok']));
    const r = await llm.streamChat({ system: 's', message: 'hi' });
    expect(r.model).toBe('model-b');
  });
});

describe('Gemini 3.x: giới hạn phần "suy nghĩ" ngầm', () => {
  it('gửi thinkingLevel MINIMAL (token suy nghĩ không ăn mất câu trả lời)', async () => {
    mockStream.mockResolvedValue(fakeStream(['ok']));
    await llm.streamChat({ system: 's', message: 'hi' });
    expect(mockStream.mock.calls[0][0].config.thinkingConfig).toEqual({ thinkingLevel: 'MINIMAL' });
  });

  it('model từ chối tham số (400) → gọi lại không kèm, lần sau không gửi nữa', async () => {
    mockGenerate
      .mockRejectedValueOnce(Object.assign(new Error('{"error":{"code":400,"status":"INVALID_ARGUMENT"}}'), { status: 400 }))
      .mockResolvedValue({ text: '{"ok":true}' });
    const validate = (d) => ({ ok: true, value: d });
    expect(await llm.generateJson({ system: 's', prompt: 'p', schema: {}, validate })).toEqual({ ok: true });
    await llm.generateJson({ system: 's', prompt: 'p', schema: {}, validate });
    const configs = mockGenerate.mock.calls.map((c) => c[0].config.thinkingConfig);
    expect(configs).toEqual([{ thinkingLevel: 'MINIMAL' }, undefined, undefined]);
    expect(mockGenerate.mock.calls.map((c) => c[0].model)).toEqual(['model-a', 'model-a', 'model-a']);
  });
});

/* ══════════════════════ Lộ trình học ══════════════════════ */

async function quizWithFailedAttempt(user, lessonId) {
  const [q] = await pool.query('INSERT INTO quizzes (lesson_id, title, pass_score) VALUES (?, ?, 70)', [lessonId, 'Quiz']);
  const [qq] = await pool.query("INSERT INTO quiz_questions (quiz_id, question, type) VALUES (?, 'Closure giữ lại biến nào?', 'single')", [q.insertId]);
  const [right] = await pool.query('INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES (?, ?, 1)', [qq.insertId, 'ĐÁP-ÁN-ĐÚNG-BÍ-MẬT']);
  const [wrong] = await pool.query('INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES (?, ?, 0)', [qq.insertId, 'Sai']);
  const [a] = await pool.query('INSERT INTO quiz_attempts (quiz_id, user_id, score, passed) VALUES (?, ?, 0, 0)', [q.insertId, user.id]);
  await pool.query('INSERT INTO quiz_attempt_answers (attempt_id, question_id, option_id) VALUES (?, ?, ?)', [a.insertId, qq.insertId, wrong.insertId]);
  return { quizId: q.insertId, questionId: qq.insertId, rightId: right.insertId };
}

describe('Lộ trình học theo kết quả quiz / bài tập', () => {
  let quiz;
  beforeAll(async () => { quiz = await quizWithFailedAttempt(learner, lClosure.id); });

  it('GET: lộ trình theo luật — quiz chưa đạt lên đầu, không lộ đáp án', async () => {
    const res = await request(app).get('/api/ai/learning-path').set(authHeader(learner));
    expect(res.status).toBe(200);
    expect(res.body.generatedBy).toBe('RULES');
    expect(res.body.steps[0]).toMatchObject({ id: `quiz:${lClosure.id}`, kind: 'review', link: `/learn/${paid.id}/${lClosure.id}` });
    expect(res.body.overview.weakQuizzes).toBe(1);
    expect(JSON.stringify(res.body)).not.toContain('ĐÁP-ÁN-ĐÚNG');
  });

  it('validator chỉ nhận id có trong danh sách ứng viên; AI chọn quá ít bước thì bù bằng bước theo luật', () => {
    const cands = [{ id: 'quiz:1', kind: 'review', reason: 'r1' }, { id: 'course:a', kind: 'course', reason: 'r2' }, { id: 'continue:2', kind: 'continue', reason: 'r3' }];
    const v = planValidator(cands);
    expect(v({ summary: 'Nhận xét đủ dài', steps: [{ id: 'bịa:9', reason: 'lý do cụ thể' }] }).ok).toBe(false);
    const few = v({ summary: 'Nhận xét đủ dài', steps: [{ id: 'quiz: 1', reason: 'lý do cụ thể' }, { id: 'bịa:9', reason: 'lý do cụ thể' }] });
    expect(few.ok).toBe(true);
    expect(few.value.steps.map((s) => s.id)).toEqual(['quiz:1', 'continue:2', 'course:a']); // thứ tự luật: ôn → học tiếp → khóa mới
    expect(few.value.steps[1].reason).toBe('r3');
    const ok = v({ summary: 'Nhận xét đủ dài', steps: ['quiz:1', 'quiz:1', 'course:a', 'continue:2'].map((id) => ({ id, reason: 'lý do cụ thể' })) });
    expect(ok.ok).toBe(true);
    expect(ok.value.steps.map((s) => s.id)).toEqual(['quiz:1', 'course:a', 'continue:2']);
  });

  it('POST: AI sắp xếp lộ trình (bỏ id bịa), lưu lại; GET trả bản AI khi dữ liệu chưa đổi', async () => {
    mockGenerate.mockImplementation(async ({ contents }) => {
      const ids = [...contents.matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]);
      return { text: JSON.stringify({
        summary: 'Bạn cần củng cố closure trước khi học tiếp.',
        steps: [{ id: 'course:khong-ton-tai', reason: 'bịa ra cho vui' }, ...ids.map((id) => ({ id, reason: `Lý do cho ${id}` }))],
      }) };
    });
    const res = await request(app).post('/api/ai/learning-path').set(authHeader(learner));
    expect(res.status).toBe(200);
    expect(res.body.generatedBy).toBe('AI');
    expect(res.body.steps.map((s) => s.id)).not.toContain('course:khong-ton-tai');
    expect(res.body.steps[0].link).toMatch(/^\/(learn|courses)\//);
    const prompt = mockGenerate.mock.calls[0][0].contents;
    expect(prompt).toContain('Closure giữ lại biến nào?'); // câu đã sai: được dùng làm tín hiệu
    expect(prompt).not.toContain('ĐÁP-ÁN-ĐÚNG');           // đáp án thì không

    const again = await request(app).get('/api/ai/learning-path').set(authHeader(learner));
    expect(again.body).toMatchObject({ generatedBy: 'AI', stale: false, summary: 'Bạn cần củng cố closure trước khi học tiếp.' });
  });

  it('chỉ có thời gian trôi qua → lộ trình AI vẫn còn; nghỉ từ 7 ngày mới coi là thay đổi', async () => {
    const [[e]] = await pool.query('SELECT id FROM enrollments WHERE user_id = ? AND course_id = ?', [learner.id, paid.id]);
    const studied = (days) => pool.query(
      `INSERT INTO lesson_progress (enrollment_id, lesson_id, is_completed, updated_at) VALUES (?, ?, 0, NOW() - INTERVAL ? DAY)
       ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at)`, [e.id, lPromise.id, days],
    );
    const path = async () => (await request(app).get('/api/ai/learning-path').set(authHeader(learner))).body;
    mockGenerate.mockImplementation(async ({ contents }) => ({ text: JSON.stringify({
      summary: 'Bạn cần củng cố closure trước khi học tiếp.',
      steps: [...contents.matchAll(/"id":"([^"]+)"/g)].map((m) => ({ id: m[1], reason: `Lý do cho ${m[1]}` })),
    }) }));
    await studied(0);
    await request(app).post('/api/ai/learning-path').set(authHeader(learner));
    await studied(2);
    expect(await path()).toMatchObject({ generatedBy: 'AI', stale: false });
    await studied(8);
    expect(await path()).toMatchObject({ generatedBy: 'RULES', stale: true });
  });

  it('làm lại quiz đạt → dữ liệu đổi → lộ trình AI cũ bị đánh dấu stale', async () => {
    await pool.query('INSERT INTO quiz_attempts (quiz_id, user_id, score, passed) VALUES (?, ?, 100, 1)', [quiz.quizId, learner.id]);
    const res = await request(app).get('/api/ai/learning-path').set(authHeader(learner));
    expect(res.body).toMatchObject({ generatedBy: 'RULES', stale: true });
    expect(res.body.steps.map((s) => s.id)).not.toContain(`quiz:${lClosure.id}`);
  });

  it('trợ lý chat biết điểm yếu của học viên (weakSpots)', async () => {
    await quizWithFailedAttempt(learner, lPromise.id);
    mockStream.mockResolvedValue(fakeStream(['ok']));
    await request(app).post('/api/ai/chat').set(authHeader(learner)).send({ message: 'mình nên ôn gì tiếp?' });
    const system = mockStream.mock.calls[0][0].config.systemInstruction;
    expect(system).toContain('"weakSpots"');
    expect(system).not.toContain('ĐÁP-ÁN-ĐÚNG');
  });
});

/* ══════════════════════ AI nhận xét code ══════════════════════ */

const SOLUTION = 'function sumEven(arr) {\n  return arr.filter((n) => n % 2 === 0).reduce((s, n) => s + n, 0);\n}';

describe('Chốt chặn lộ lời giải', () => {
  const guard = { solutionCode: SOLUTION, learnerCode: 'function sumEven(arr) {\n  return 0;\n}', functionName: 'sumEven' };
  it('chặn định nghĩa hàm cần cài đặt và đoạn trùng lời giải mẫu', () => {
    expect(solutionLeak('Viết: const sumEven = (arr) => 1', guard)).toBe('function definition');
    expect(solutionLeak('Dùng arr.filter((n) => n % 2 === 0).reduce((s, n) => s + n, 0)', guard)).toBe('solution overlap');
    expect(solutionLeak('```js\na\nb\nc\nd\n```', guard)).toBe('code block');
  });
  it('cho phép gợi ý bằng lời và trích lại code của chính học viên', () => {
    expect(solutionLeak('Dòng 2 luôn trả về 0 — hãy lọc số chẵn rồi cộng dồn.', guard)).toBeNull();
    expect(solutionLeak('Ở `function sumEven(arr) {` bạn chưa kiểm tra mảng rỗng.', guard)).toBeNull();
  });
});

describe('POST /api/lessons/:id/exercise/review', () => {
  let exLesson;
  beforeAll(async () => {
    exLesson = await createLesson(paid.id, { content: 'Bài tập' });
    const [ex] = await pool.query(
      `INSERT INTO coding_exercises (lesson_id, title, description_md, starter_code, solution_code, function_name)
       VALUES (?, 'Tổng số chẵn', 'Tính tổng các số chẵn', '', ?, 'sumEven')`,
      [exLesson.id, SOLUTION],
    );
    await pool.query(
      'INSERT INTO exercise_test_cases (exercise_id, input_json, expected_json, is_hidden, order_index) VALUES ?',
      [[[ex.insertId, '[[1,2,3,4]]', '6', 0, 0], [ex.insertId, '[[98764,1]]', '98764', 1, 1]]],
    );
  });

  const review = {
    summary: 'Hàm đang luôn trả về 0.',
    strengths: ['Đặt tên hàm đúng yêu cầu'],
    issues: [{ line: 2, severity: 'error', message: 'Dòng này trả về hằng số 0 — cần cộng dồn các số chẵn.' }, { line: 99, severity: 'style', message: 'Số dòng không tồn tại' }],
    nextStep: 'Duyệt mảng và kiểm tra số chẵn bằng phép chia lấy dư.',
  };

  it('chạy toàn bộ test, AI nhận xét theo dòng; prompt không có lời giải / test ẩn; lưu lại', async () => {
    mockGenerate.mockResolvedValue({ text: JSON.stringify(review) });
    const res = await request(app).post(`/api/lessons/${exLesson.id}/exercise/review`).set(authHeader(learner))
      .send({ code: 'function sumEven(arr) {\n  return 0;\n}' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ verdict: 'incorrect', blocked: false });
    expect(res.body.review.issues.map((i) => i.line)).toEqual([2, null]); // dòng 99 không tồn tại → null
    expect(res.body.result.results[1]).toMatchObject({ hidden: true });
    expect(res.body.result.results[1]).not.toHaveProperty('expected');
    const prompt = mockGenerate.mock.calls[0][0].contents;
    expect(prompt).not.toContain('reduce((s, n)'); // không có lời giải mẫu
    expect(prompt).not.toContain('98764');         // không có nội dung test ẩn
    expect(prompt).toContain('"hiddenFailed":1');
    const [[row]] = await pool.query('SELECT status, blocked FROM ai_code_reviews WHERE id = ?', [res.body.reviewId]);
    expect(row).toMatchObject({ status: 'WRONG_ANSWER', blocked: 0 });
    // không tính là một lần nộp
    const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM code_submissions WHERE user_id = ?', [learner.id]);
    expect(Number(n.n)).toBe(0);
  });

  it('AI cố viết lời giải cả 2 lần → nhận xét dựng từ kết quả test (blocked)', async () => {
    mockGenerate.mockResolvedValue({ text: JSON.stringify({ ...review, nextStep: `Sửa thành: ${SOLUTION.replace(/\n/g, ' ')}` }) });
    const res = await request(app).post(`/api/lessons/${exLesson.id}/exercise/review`).set(authHeader(learner))
      .send({ code: 'function sumEven(arr) {\n  return 0;\n}' });
    expect(res.status).toBe(200);
    expect(res.body.blocked).toBe(true);
    expect(mockGenerate).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(res.body.review)).not.toContain('reduce');
    expect(res.body.review.issues[0].message).toContain('6');
  });

  it('học viên đánh giá nhận xét; người khác không sửa được', async () => {
    mockGenerate.mockResolvedValue({ text: JSON.stringify(review) });
    const res = await request(app).post(`/api/lessons/${exLesson.id}/exercise/review`).set(authHeader(learner))
      .send({ code: 'function sumEven(arr) { return 6; }' });
    expect(res.body.verdict).toBe('partial');
    const url = `/api/lessons/${exLesson.id}/exercise/reviews/${res.body.reviewId}/feedback`;
    expect((await request(app).put(url).set(authHeader(learner)).send({ value: 1 })).status).toBe(200);
    await enroll(other, paid.id);
    expect((await request(app).put(url).set(authHeader(other)).send({ value: -1 })).status).toBe(404);
  });

  it('chưa ghi danh → 403', async () => {
    const stranger = await createUser();
    const res = await request(app).post(`/api/lessons/${exLesson.id}/exercise/review`).set(authHeader(stranger)).send({ code: 'x' });
    expect(res.status).toBe(403);
  });
});
