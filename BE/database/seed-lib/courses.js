/**
 * Phần dùng chung của seed_catalog.js (thay toàn bộ khóa demo) và add_courses.js (thêm khóa mới).
 * Cấu trúc khóa học: xem seed-data/catalog.js và seed-lib/course-file.js.
 */
const fs = require('fs');
const crypto = require('crypto');
const pool = require('../../src/config/db');
const storage = require('../../src/utils/storage');
const hls = require('../../src/services/video/hls');
const runner = require('../../src/services/code-runner').getRunner(); // chấm được cả bài TypeScript

const lessonsOf = (course) => course.sections.flatMap((s) => s.lessons);

/** Kiểm tra giảng viên, danh mục, quiz và CHẤM THỬ mọi lời giải mẫu. Có lỗi thì ném, chưa ghi gì vào DB. */
async function validateCourses(courses) {
  const problems = [];
  const [instructors] = await pool.query("SELECT id, email, full_name FROM users WHERE role = 'INSTRUCTOR'");
  const [categories] = await pool.query('SELECT id, slug FROM categories');
  const byEmail = new Map(instructors.map((u) => [u.email, u]));
  const bySlug = new Map(categories.map((c) => [c.slug, c]));
  let exercises = 0;

  for (const course of courses) {
    if (!byEmail.has(course.instructor)) problems.push(`${course.slug}: không có giảng viên ${course.instructor}`);
    if (!bySlug.has(course.category)) problems.push(`${course.slug}: không có danh mục ${course.category}`);
    for (const lesson of lessonsOf(course)) {
      for (const q of lesson.quiz?.questions ?? []) {
        const correct = q.options.filter(([, ok]) => ok).length;
        if (correct === 0 || ((q.type ?? 'single') === 'single' && correct !== 1)) {
          problems.push(`${course.slug} / ${lesson.title}: câu "${q.q}" sai số đáp án đúng`);
        }
      }
      if (lesson.exercise) {
        const ex = lesson.exercise;
        const tests = ex.tests.map(([input, expected, hidden]) => ({ input, expected, hidden: !!hidden }));
        if (!tests.some((t) => !t.hidden)) problems.push(`${ex.title}: cần ít nhất 1 test công khai`);
        const run = await runner.runTests({ code: ex.solution, functionName: ex.functionName, tests, timeLimitMs: 1000, language: ex.language });
        if (run.status !== 'ACCEPTED') {
          const bad = run.results?.findIndex((r) => !r.passed);
          const detail = bad >= 0 ? ` test #${bad + 1}: nhận ${JSON.stringify(run.results[bad].actual)} ${run.results[bad].error ?? ''}` : '';
          problems.push(`${ex.title}: lời giải mẫu không qua test (${run.status} ${run.error ?? ''}${detail})`);
        }
        exercises += 1;
      }
    }
  }
  if (problems.length) throw new Error(`Dữ liệu seed chưa hợp lệ, chưa ghi gì:\n  - ${problems.join('\n  - ')}`);
  console.log(`✔ Kiểm tra xong: ${courses.length} khóa, ${exercises} bài tập — mọi lời giải mẫu đều qua test`);
  return { byEmail, bySlug };
}

function lessonMarkdown(lesson) {
  if (lesson.content) return lesson.content;
  const parts = [lesson.intro, '', '### Ý chính', ...lesson.points.map((p) => `- ${p}`)];
  if (lesson.code) parts.push('', '```js', lesson.code, '```');
  return parts.join('\n');
}

/** Ghi 1 khóa học (phần, bài, quiz, bài tập) bằng kết nối đang mở transaction. Trả về { courseId, title, lessons }. */
async function insertCourse(conn, course, { byEmail, bySlug }, { displayOrder, description, status = 'PUBLISHED' }) {
  const teacher = byEmail.get(course.instructor);
  const [c] = await conn.query(
    `INSERT INTO courses (title, slug, short_description, description, price, original_price, level, category_id,
       instructor_name, instructor_id, glyph, thumb, what_you_learn, requirements, status,
       submitted_at, reviewed_at, display_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW(), ?)`,
    [course.title, course.slug, course.short, description, course.price, course.originalPrice,
      course.level, bySlug.get(course.category).id, teacher.full_name, teacher.id, course.glyph, course.thumb,
      JSON.stringify(course.learn), JSON.stringify(course.requirements), status, displayOrder],
  );
  const entry = { courseId: c.insertId, title: course.title, lessons: [] };
  let order = 0;

  for (const [si, section] of course.sections.entries()) {
    const [s] = await conn.query('INSERT INTO course_sections (course_id, title, order_index) VALUES (?, ?, ?)', [c.insertId, section.title, si + 1]);
    for (const lesson of section.lessons) {
      order += 1;
      const [l] = await conn.query(
        `INSERT INTO lessons (course_id, section_id, title, content, duration_minutes, order_index, is_preview)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
        [c.insertId, s.insertId, lesson.title, lessonMarkdown(lesson), order, lesson.preview ? 1 : 0],
      );
      entry.lessons.push({ id: l.insertId, no: order, lesson });

      if (lesson.quiz) {
        const [q] = await conn.query('INSERT INTO quizzes (lesson_id, title, pass_score) VALUES (?, ?, ?)', [l.insertId, `Quiz: ${lesson.title}`, lesson.quiz.passScore]);
        for (const [qi, question] of lesson.quiz.questions.entries()) {
          const [qq] = await conn.query(
            'INSERT INTO quiz_questions (quiz_id, question, type, position) VALUES (?, ?, ?, ?)',
            [q.insertId, question.q, question.type ?? 'single', qi],
          );
          await conn.query('INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES ?',
            [question.options.map(([text, ok]) => [qq.insertId, text, ok ? 1 : 0])]);
        }
      }

      if (lesson.exercise) {
        const ex = lesson.exercise;
        const [e] = await conn.query(
          `INSERT INTO coding_exercises (lesson_id, title, description_md, starter_code, solution_code, function_name, language, time_limit_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1000)`,
          [l.insertId, ex.title, ex.descriptionMd, ex.starter, ex.solution, ex.functionName, ex.language ?? 'javascript'],
        );
        await conn.query('INSERT INTO exercise_test_cases (exercise_id, input_json, expected_json, is_hidden, order_index) VALUES ?',
          [ex.tests.map(([input, expected, hidden], ti) => [e.insertId, JSON.stringify(input), JSON.stringify(expected), hidden ? 1 : 0, ti])]);
      }
    }
  }
  await updateTotals(conn, c.insertId);
  return entry;
}

async function updateTotals(conn, courseId) {
  await conn.query(
    `UPDATE courses SET total_lessons = (SELECT COUNT(*) FROM lessons WHERE course_id = ?),
       total_duration_minutes = (SELECT COALESCE(SUM(duration_minutes), 0) FROM lessons WHERE course_id = ?)
     WHERE id = ?`,
    [courseId, courseId, courseId],
  );
}

/** Đưa file MP4 lên storage rồi mã hóa HLS bằng đúng pipeline của hệ thống. Trả về true khi bài đã READY. */
async function attachVideo(courseId, lessonId, file) {
  const key = `${storage.lessonPrefix(courseId, lessonId, 'video')}${crypto.randomUUID()}.mp4`;
  await storage.putObject(key, fs.readFileSync(file), 'video/mp4');
  await pool.query("UPDATE lessons SET video_key = ?, hls_status = 'PROCESSING' WHERE id = ?", [key, lessonId]);
  const { log } = console;
  console.log = () => {}; // processLesson log từng video — nơi gọi tự in tiến độ
  try {
    await hls.processLesson(lessonId);
  } finally {
    console.log = log;
  }
  const [[row]] = await pool.query('SELECT hls_status FROM lessons WHERE id = ?', [lessonId]);
  return row.hls_status === 'READY';
}

module.exports = { lessonsOf, validateCourses, insertCourse, updateTotals, attachVideo };
