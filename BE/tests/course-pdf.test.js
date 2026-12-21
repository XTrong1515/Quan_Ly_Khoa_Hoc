// Tạo khóa học từ PDF: đọc file thật (pdf.js trong tiến trình con), AI giả ở tầng SDK
const mockGenerate = jest.fn();
jest.mock('@google/genai', () => ({
  ...jest.requireActual('@google/genai'),
  GoogleGenAI: jest.fn().mockImplementation(() => ({ models: { generateContent: mockGenerate } })),
}));
process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_MODEL = 'model-a';
process.env.GEMINI_FALLBACK_MODELS = '';
process.env.LLM_BACKOFF_MS = '0';

const request = require('supertest');
const app = require('../src/app');
const llm = require('../src/services/llm');
const { toBlocks, toUnits, unitsToMarkdown, looksLikeCode } = require('../src/services/pdf/structure');
const { groupUnits, planValidator } = require('../src/services/ai/course-planner');
const { pool, resetDb, createUser, authHeader, createCategory } = require('./helpers');

/** PDF tối thiểu: mỗi trang là các dòng [x, y, cỡ, font, chữ]; font F1 = Helvetica, F2 = đậm, F3 = Courier. */
function makePdf(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null,
    ...['Helvetica', 'Helvetica-Bold', 'Courier'].map((f) => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`)];
  const kids = pages.map((lines) => {
    const stream = lines.map(([x, y, size, font, text]) => `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${text.replace(/([\\()])/g, '\\$1')}) Tj ET`).join('\n');
    objects.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${objects.length} 0 R >>`);
    return `${objects.length} 0 R`;
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`, 'latin1');
}

const PROSE = 'JavaScript runs in the browser and on the server, so one language covers both sides of a web app.';
const prose = (y, n) => Array.from({ length: n }, (_, i) => [50, y - i * 15, 10, 'F1', PROSE]);
const footer = (n) => [50, 30, 8, 'F1', `Course book - page ${n}`];
const BOOK = makePdf([
  [[50, 700, 30, 'F2', 'JavaScript Basics'], [50, 640, 10, 'F1', 'A short book for beginners'], footer(1)],
  [[50, 780, 20, 'F2', '1. Variables'], ...prose(740, 8), [60, 600, 10, 'F3', 'const a = 1;'], [60, 588, 10, 'F3', 'if (a) {'],
    [72, 576, 10, 'F3', 'console.log(a);'], [60, 564, 10, 'F3', '}'], footer(2)],
  [[50, 780, 20, 'F2', '2. Functions'], ...prose(740, 9), footer(3)],
  [[50, 780, 20, 'F2', '3. Arrays'], ...prose(740, 9), footer(4)],
]);
const PLAN = {
  title: 'JavaScript cơ bản', shortDescription: 'Nhập môn JavaScript.', description: 'Giới thiệu.', level: 'BEGINNER', skip: [],
  lessons: ['1: Khai báo biến', '2: Viết hàm', '3: Làm việc với mảng'],
};
const answer = (plan) => mockGenerate.mockResolvedValue({ text: JSON.stringify(plan) });

let instructor; let category;
const upload = (buffer, user = instructor, name = 'giao-trinh.pdf') => request(app).post('/api/instructor/ai/course-draft').set(authHeader(user)).attach('pdf', buffer, name);

beforeAll(async () => { await resetDb(); instructor = await createUser({ role: 'INSTRUCTOR', name: 'Cô Lan' }); category = await createCategory(); });
afterAll(() => pool.end());
beforeEach(() => { mockGenerate.mockReset(); llm.resetCooldowns(); });

describe('Dựng cấu trúc từ dòng chữ', () => {
  const line = (y, text, { x = 50, size = 10, bold = false, mono = false, page = 1, cells } = {}) => ({
    page, x, y, end: x + text.length * 5, size, bold, mono, raw: text, cells: cells ?? [{ x, text }],
  });
  const markdown = (lines) => unitsToMarkdown(toUnits(toBlocks([{ bottom: 0, height: 842, lines }])));

  it('câu văn tiếng Việt mở đầu bằng từ khóa không bị coi là code', () => {
    expect(looksLikeCode('return như ví dụ multiply.')).toBe(false);
    expect(looksLikeCode('const tong = a + b; // cộng hai số')).toBe(true);
    expect(looksLikeCode('console.log("Xin chào");')).toBe(true);
  });

  it('code giữ thụt lề và dòng trống; đoạn văn nhiều dòng nối lại', () => {
    const md = markdown([
      line(700, 'Đoạn văn này dài nên bị ngắt thành hai dòng ở trong file'), line(686, 'nhưng vẫn là một đoạn.'),
      line(660, 'function chao() {', { mono: true, size: 8 }), line(650, 'return "chào";', { mono: true, size: 8, x: 59.6 }), line(640, '}', { mono: true, size: 8 }),
      line(620, 'chao();', { mono: true, size: 8 }),
    ]);
    expect(md).toContain('hai dòng ở trong file nhưng vẫn là một đoạn.');
    expect(md).toContain('```js\nfunction chao() {\n  return "chào";\n}\n\nchao();\n```');
  });

  it('bảng → bảng Markdown, ô xuống dòng được nối; ký tự Markdown trong chữ được thoát', () => {
    const row = (y, ...cells) => line(y, cells.map((c) => c[1]).join(' '), { cells: cells.map(([x, text]) => ({ x, text })) });
    const md = markdown([
      row(700, [50, 'Kiểu'], [200, 'Ý nghĩa']), row(680, [50, 'String'], [200, 'Văn bản a | b']), row(660, [50, 'Null'], [200, 'Chủ động']),
      { ...line(648, 'không có giá trị', { x: 200 }) },
      line(600, 'Phép nhân 2 * 3 và thẻ <script> nằm trong câu văn bình thường.'),
    ]);
    expect(md).toContain('| Kiểu | Ý nghĩa |\n| --- | --- |\n| String | Văn bản a \\| b |\n| Null | Chủ động không có giá trị |');
    expect(md).toContain('2 \\* 3 và thẻ `<script>`');
  });
});

describe('Chia bài', () => {
  const unit = (title, level, chars) => ({ title, level, page: 1, chars, snippet: 'x', blocks: chars ? [{ type: 'p', page: 1, text: 'x'.repeat(chars) }] : [] });

  it('gom mục ngắn trong cùng chương, bỏ mục lục, không vắt qua hai chương', () => {
    const { groups, dropped, chaptered } = groupUnits([
      unit('Tên sách', 1, 0), unit('Mục lục', 3, 300),
      unit('1. Mảng', 2, 0), unit('1.1 Khai báo', 3, 400), unit('1.2 Duyệt', 3, 400), unit('Bài tập', 3, 100),
      unit('2. Hàm', 2, 0), unit('2.1 Tham số', 3, 900), unit('2.2 Closure', 3, 900),
    ]);
    expect(chaptered).toBe(true);
    expect(groups.map((g) => [g.chapter, g.names])).toEqual([
      ['Mảng', ['Khai báo', 'Duyệt', 'Bài tập']], ['Hàm', ['Tham số']], ['Hàm', ['Closure']],
    ]);
    expect(dropped.map((g) => g.names[0])).toEqual(['Mục lục']);
  });

  it('kế hoạch của AI: sai thứ tự / số không có thật → từ chối; quên đầu chương → chương vẫn có bài riêng', () => {
    const { groups } = groupUnits([unit('A', 1, 900), unit('B', 1, 900), unit('C', 1, 900)]);
    const check = (lessons, skip = []) => planValidator(groups, true)({ ...PLAN, lessons, skip });
    expect(check(['2: Hai', '1: Một']).ok).toBe(false);
    expect(check(['1: Một', '9: Chín']).ok).toBe(false);
    expect(check(['1: Một', '3: Ba']).value.sections).toEqual([
      { title: 'A', lessons: [{ start: 1, title: 'Một' }] }, { title: 'B', lessons: [{ start: 2, title: 'B' }] }, { title: 'C', lessons: [{ start: 3, title: 'Ba' }] },
    ]);
    expect(check(['1: Một', '2: Hai', '3: Ba'], [2]).value.skip).toEqual([]); // vừa bỏ vừa dùng → giữ
  });
});

describe('POST /api/instructor/ai/course-draft', () => {
  it('AI đặt tên, nội dung lấy nguyên từ PDF, không lưu gì vào DB', async () => {
    answer(PLAN);
    const res = await upload(BOOK);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ai: true, notice: null, pages: 4, title: 'JavaScript cơ bản' });
    expect(res.body.sections.map((s) => [s.title, s.lessons.map((l) => l.title)])).toEqual([
      ['Variables', ['Khai báo biến']], ['Functions', ['Viết hàm']], ['Arrays', ['Làm việc với mảng']],
    ]);
    const [lesson] = res.body.sections[0].lessons;
    expect(lesson.content).toContain(PROSE);
    expect(lesson.content).toContain('```js\nconst a = 1;\nif (a) {\n  console.log(a);\n}\n```');
    expect(JSON.stringify(res.body)).not.toContain('Course book - page'); // chân trang lặp lại bị bỏ
    expect(res.body.skipped).toHaveLength(1); // trang bìa
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM courses');
    expect(n).toBe(0);
  });

  it('AI lỗi → chia theo tiêu đề trong file kèm thông báo', async () => {
    mockGenerate.mockRejectedValue(Object.assign(new Error('503 UNAVAILABLE'), { status: 503 }));
    const res = await upload(BOOK);
    expect(res.status).toBe(200);
    expect(res.body.ai).toBe(false);
    expect(res.body.notice).toMatch(/chia theo tiêu đề/);
    expect(res.body.title).toBe('JavaScript Basics');
    expect(res.body.sections.flatMap((s) => s.lessons).map((l) => l.title)).toEqual(['Variables', 'Functions', 'Arrays']);
  });

  it('từ chối: không phải PDF, PDF hỏng, PDF không có chữ, thiếu file', async () => {
    expect((await upload(Buffer.from('không phải pdf'))).status).toBe(400);
    const broken = await upload(Buffer.from('%PDF-1.4\nhỏng'));
    expect(broken.status).toBe(422);
    expect(broken.body.message).toMatch(/Không đọc được file PDF/);
    const scanned = await upload(makePdf([[]]));
    expect(scanned.status).toBe(422);
    expect(scanned.body.message).toMatch(/scan/);
    expect((await request(app).post('/api/instructor/ai/course-draft').set(authHeader(instructor))).status).toBe(400);
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('học viên không dùng được', async () => {
    expect((await upload(BOOK, await createUser())).status).toBe(403);
  });
});

describe('POST /api/instructor/courses/import', () => {
  const body = () => ({
    title: 'Đối tượng trong JavaScript', level: 'BEGINNER', price: 0, categoryId: category.id, description: 'Mô tả',
    sections: [
      { title: 'Chương A', lessons: [{ title: 'Bài 1', content: 'Nội dung 1' }, { title: 'Bài 2', content: 'Nội dung 2' }] },
      { title: 'Chương B', lessons: [{ title: 'Bài 3', content: 'Nội dung 3' }] },
    ],
  });
  const send = (data, user = instructor) => request(app).post('/api/instructor/courses/import').set(authHeader(user)).send(data);

  it('tạo khóa Nháp của chính giảng viên, đúng chương và thứ tự; trùng tên vẫn tạo được', async () => {
    const res = await send({ ...body(), status: 'PUBLISHED', instructorId: 999 });
    expect(res.status).toBe(201);
    const [[course]] = await pool.query('SELECT * FROM courses WHERE id = ?', [res.body.id]);
    expect(course).toMatchObject({ status: 'DRAFT', instructor_id: instructor.id, instructor_name: 'Cô Lan', slug: 'doi-tuong-trong-javascript', total_lessons: 3 });
    const [lessons] = await pool.query(
      'SELECT s.title AS section, l.title, l.content, l.order_index AS pos FROM lessons l JOIN course_sections s ON s.id = l.section_id WHERE l.course_id = ? ORDER BY l.order_index', [res.body.id],
    );
    expect(lessons).toEqual([
      { section: 'Chương A', title: 'Bài 1', content: 'Nội dung 1', pos: 1 }, { section: 'Chương A', title: 'Bài 2', content: 'Nội dung 2', pos: 2 },
      { section: 'Chương B', title: 'Bài 3', content: 'Nội dung 3', pos: 3 },
    ]);
    const again = await send(body());
    expect(again.status).toBe(201);
    expect(again.body.id).not.toBe(res.body.id);
  });

  it('bài có quiz (file mẫu khóa học) → tạo quiz cùng câu hỏi trong cùng giao dịch', async () => {
    const data = body();
    data.sections[0].lessons[0].quiz = {
      passScore: 80,
      questions: [
        { question: 'let khác var?', type: 'single', options: [{ text: 'Không', isCorrect: false }, { text: 'Block scope', isCorrect: true }] },
        { question: 'Falsy?', type: 'multiple', options: [{ text: '0', isCorrect: true }, { text: '""', isCorrect: true }, { text: '"0"', isCorrect: false }] },
      ],
    };
    const res = await send(data);
    expect(res.status).toBe(201);
    expect(res.body.quizzes).toBe(1);
    const [rows] = await pool.query(
      `SELECT l.title, z.pass_score, q.question, q.type, q.position, SUM(o.is_correct) AS correct
       FROM quizzes z JOIN lessons l ON l.id = z.lesson_id JOIN quiz_questions q ON q.quiz_id = z.id JOIN quiz_options o ON o.question_id = q.id
       WHERE l.course_id = ? GROUP BY q.id ORDER BY q.position`, [res.body.id],
    );
    expect(rows.map((r) => ({ ...r, correct: Number(r.correct) }))).toEqual([
      { title: 'Bài 1', pass_score: 80, question: 'let khác var?', type: 'single', position: 0, correct: 1 },
      { title: 'Bài 1', pass_score: 80, question: 'Falsy?', type: 'multiple', position: 1, correct: 2 },
    ]);
  });

  it('quiz sai trong file mẫu → 400 nêu tên bài và số câu, không tạo khóa', async () => {
    const [[before]] = await pool.query('SELECT COUNT(*) AS n FROM courses');
    const data = body();
    data.sections[1].lessons[0].quiz = { questions: [{ question: 'Q', type: 'single', options: [{ text: 'a', isCorrect: false }, { text: 'b', isCorrect: false }] }] };
    const res = await send(data);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Bài 3.*Câu 1/);
    const [[after]] = await pool.query('SELECT COUNT(*) AS n FROM courses');
    expect(after.n).toBe(before.n);
  });

  it('dữ liệu sai → 400 và không để lại khóa dở dang', async () => {
    const [[before]] = await pool.query('SELECT COUNT(*) AS n FROM courses');
    const bad = [
      { title: '' }, { title: undefined }, { categoryId: 999999 }, { price: 1000 }, { level: 'X' }, { sections: [] }, { sections: 'x' },
      { sections: [{ title: 'A', lessons: [{ title: 'Trống', content: ' ' }] }] }, { sections: [{ title: '', lessons: [{ title: 'a', content: 'b' }] }] },
    ];
    for (const patch of bad) expect([patch, (await send({ ...body(), ...patch })).status]).toEqual([patch, 400]);
    const [[after]] = await pool.query('SELECT COUNT(*) AS n FROM courses');
    expect(after.n).toBe(before.n);
    expect((await send(body(), await createUser())).status).toBe(403);
  });
});
