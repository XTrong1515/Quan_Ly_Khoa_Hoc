/*
 * Tạo khóa học từ file PDF (chỉ giảng viên), hai bước:
 *   1. POST /api/instructor/ai/course-draft  (multipart `pdf`) → bản nháp, KHÔNG lưu gì, file đọc xong là bỏ.
 *   2. Giảng viên xem / sửa trên trình duyệt rồi POST /api/instructor/courses/import → khóa Nháp kèm chương và bài học.
 */
const pool = require('../config/db');
const llm = require('../services/llm');
const { readPdf, PdfError } = require('../services/pdf/reader');
const { planCourse, MAX_SECTIONS, MAX_LESSONS } = require('../services/ai/course-planner');
const lessonIndex = require('../services/ai/lesson-index');
const { isPdf, cleanFileName } = require('./applicationController');
const { courseInputError } = require('./adminController');
const { importError: quizImportError, QUIZ_MAX_QUESTIONS } = require('./quizController');

const PDF_MAX_BYTES = 20 * 1024 * 1024;

async function draftFromPdf(req, res) {
  if (!req.file) return res.status(400).json({ message: 'Chọn một file PDF' });
  if (!isPdf(req.file.buffer)) return res.status(400).json({ message: 'File không phải PDF. Nếu là Word hoặc PowerPoint, hãy xuất sang PDF trước.' });
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableFinished) abort.abort(); });
  try {
    const doc = await readPdf(req.file.buffer, { signal: abort.signal });
    const draft = await planCourse(doc, { fileName: cleanFileName(req.file.originalname).replace(/\.pdf$/, ''), signal: abort.signal });
    return res.json({ ...draft, pages: doc.pages.length });
  } catch (err) {
    if (abort.signal.aborted) return undefined;
    if (err instanceof PdfError) return res.status(422).json({ message: err.message });
    if (err instanceof llm.LlmError) return res.status(llm.httpStatusOf(err)).json({ message: err.message });
    console.error('[instructor/course-draft]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

const slugify = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 200).replace(/-+$/, '') || 'khoa-hoc';

/** Thời gian đọc ước tính (180 từ / phút) — giảng viên sửa được trong form bài học. */
const readingMinutes = (content) => Math.max(1, Math.round(content.split(/\s+/).length / 180));

/** Chương / bài do trình duyệt gửi. Trả { sections } đã làm sạch hoặc { error }. */
function parseSections(raw) {
  if (!Array.isArray(raw) || !raw.length) return { error: 'Khóa học cần ít nhất 1 bài học' };
  const sections = [];
  let total = 0;
  for (const s of raw) {
    const title = typeof s?.title === 'string' ? s.title.trim() : '';
    if (!title || title.length > 255) return { error: 'Tên chương: 1–255 ký tự' };
    const lessons = [];
    for (const l of Array.isArray(s.lessons) ? s.lessons : []) {
      const name = typeof l?.title === 'string' ? l.title.trim() : '';
      const content = typeof l?.content === 'string' ? l.content.trim() : '';
      if (!name || name.length > 255) return { error: `Tên bài học trong chương "${title}": 1–255 ký tự` };
      if (!content) return { error: `Bài "${name}" chưa có nội dung` };
      // Quiz đọc từ file mẫu khóa học (tùy chọn): cùng luật với nhập quiz từ file
      let quiz = null;
      if (l.quiz) {
        const passScore = l.quiz.passScore ?? 70;
        if (!Number.isInteger(passScore) || passScore < 1 || passScore > 100) return { error: `Bài "${name}": điểm đạt quiz phải từ 1 đến 100` };
        if (Array.isArray(l.quiz.questions) && l.quiz.questions.length > QUIZ_MAX_QUESTIONS) return { error: `Bài "${name}": quiz tối đa ${QUIZ_MAX_QUESTIONS} câu` };
        const bad = quizImportError(l.quiz.questions);
        if (bad) return { error: `Quiz của bài "${name}" — ${bad.message}` };
        quiz = { passScore, questions: l.quiz.questions };
      }
      lessons.push({ title: name, content, quiz });
    }
    if (lessons.length) sections.push({ title, lessons });
    total += lessons.length;
  }
  if (!total) return { error: 'Khóa học cần ít nhất 1 bài học' };
  if (sections.length > MAX_SECTIONS || total > MAX_LESSONS) return { error: `Tối đa ${MAX_SECTIONS} chương và ${MAX_LESSONS} bài học` };
  return { sections, total };
}

async function insertQuiz(conn, lessonId, { passScore, questions }) {
  const [quiz] = await conn.query('INSERT INTO quizzes (lesson_id, title, pass_score) VALUES (?, NULL, ?)', [lessonId, passScore]);
  for (const [i, q] of questions.entries()) {
    const [row] = await conn.query('INSERT INTO quiz_questions (quiz_id, question, type, position) VALUES (?, ?, ?, ?)', [quiz.insertId, q.question.trim(), q.type, i]);
    await conn.query('INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES ?', [q.options.map((o) => [row.insertId, o.text.trim(), o.isCorrect ? 1 : 0])]);
  }
}

async function importCourse(req, res) {
  const { title, shortDescription = '', description = '', level = 'BEGINNER', price = 0, categoryId } = req.body ?? {};
  const fields = { title, shortDescription, description, level, price };
  const invalid = title === undefined ? 'Tên khóa học không được để trống' : courseInputError(fields);
  if (invalid) return res.status(400).json({ message: invalid });
  if (description && description.length > 20_000) return res.status(400).json({ message: 'Mô tả tối đa 20.000 ký tự' });
  const { sections, total, error } = parseSections(req.body.sections);
  if (error) return res.status(400).json({ message: error });

  const conn = await pool.getConnection();
  try {
    const [[category]] = await conn.query('SELECT id FROM categories WHERE id = ?', [parseInt(categoryId, 10) || 0]);
    if (!category) return res.status(400).json({ message: 'Chọn danh mục cho khóa học' });
    const [[user]] = await conn.query('SELECT full_name FROM users WHERE id = ?', [req.user.id]);

    // Một transaction: lỗi giữa chừng thì không để lại khóa học dở dang
    await conn.beginTransaction();
    const base = slugify(title);
    const insert = (slug) => conn.query(
      `INSERT INTO courses (title, slug, short_description, description, price, level, category_id, instructor_name, instructor_id, thumb,
                            total_lessons, total_duration_minutes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'yellow', ?, ?, 'DRAFT')`,
      [title.trim(), slug, shortDescription?.trim() || null, description?.trim() || null, price, level, category.id, user.full_name, req.user.id,
        total, sections.flatMap((s) => s.lessons).reduce((n, l) => n + readingMinutes(l.content), 0)],
    );
    const [course] = await insert(base).catch((err) => {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
      return insert(`${base}-${Date.now().toString(36)}`);
    });

    const lessonIds = [];
    for (const [i, s] of sections.entries()) {
      const [section] = await conn.query('INSERT INTO course_sections (course_id, title, order_index) VALUES (?, ?, ?)', [course.insertId, s.title, i + 1]);
      for (const l of s.lessons) {
        const [lesson] = await conn.query(
          'INSERT INTO lessons (course_id, section_id, title, content, duration_minutes, order_index) VALUES (?, ?, ?, ?, ?, ?)',
          [course.insertId, section.insertId, l.title, l.content, readingMinutes(l.content), lessonIds.length + 1],
        );
        lessonIds.push(lesson.insertId);
        if (l.quiz) await insertQuiz(conn, lesson.insertId, l.quiz);
      }
    }
    await conn.commit();
    lessonIds.forEach((id) => lessonIndex.scheduleIndex(id));
    return res.status(201).json({ id: course.insertId, lessons: lessonIds.length, quizzes: sections.flatMap((s) => s.lessons).filter((l) => l.quiz).length });
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error('[instructor/courses/import]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally {
    conn.release();
  }
}

module.exports = { PDF_MAX_BYTES, draftFromPdf, importCourse, slugify };
