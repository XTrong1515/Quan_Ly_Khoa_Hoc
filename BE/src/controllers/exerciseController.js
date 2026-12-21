const pool = require('../config/db');
const { getRunner, LANGUAGES } = require('../services/code-runner');
const { FUNCTION_NAME_RE, COMPARE_MODES, display } = require('../services/code-runner/compare');
const { completeLesson, unmetRequirement } = require('./lessonProgressController');
const llm = require('../services/llm');
const { reviewCode } = require('../services/ai/code-review');

/*
 * Bài tập lập trình JS (1 bài tập / bài học).
 * Học viên: route /api/lessons/:id/exercise* đã qua requireEnrollment → req.enrollmentId, req.staffView.
 * Soạn bài: route {apiBase}/lessons/:id/exercise* đã qua requireOwnership('lesson').
 * Test ẩn KHÔNG BAO GIỜ gửi xuống phía học viên (chỉ tên trường hợp, nếu người soạn đặt).
 * Lời giải mẫu chỉ gửi cho học viên ĐÃ giải đúng bài (để so cách làm, như Editorial của LeetCode).
 */
const MAX_CODE = 20_000;
const MAX_TESTS = 50;
const MAX_HINTS = 5;
const MAX_CUSTOM = 5;

async function loadExercise(lessonId) {
  const [[exercise]] = await pool.query(
    `SELECT id, lesson_id AS lessonId, title, description_md AS descriptionMd, starter_code AS starterCode,
            solution_code AS solutionCode, function_name AS functionName, language, time_limit_ms AS timeLimitMs,
            compare_mode AS compareMode, hints
     FROM coding_exercises WHERE lesson_id = ?`,
    [lessonId],
  );
  if (!exercise) return null;
  exercise.hints = Array.isArray(exercise.hints) ? exercise.hints : [];
  const [rows] = await pool.query(
    `SELECT id, input_json, expected_json, name, is_hidden FROM exercise_test_cases
     WHERE exercise_id = ? ORDER BY order_index ASC, id ASC`,
    [exercise.id],
  );
  exercise.tests = rows.map((r) => ({
    id: r.id, input: JSON.parse(r.input_json), expected: JSON.parse(r.expected_json), hidden: !!r.is_hidden, name: r.name || null,
  }));
  return exercise;
}

function checkCode(code) {
  if (typeof code !== 'string' || !code.trim()) return 'Chưa có code';
  if (code.length > MAX_CODE) return `Code tối đa ${MAX_CODE.toLocaleString('vi-VN')} ký tự`;
  return null;
}

/** Điểm theo số test đúng (0–100) — như HackerRank: làm đúng 7/10 trường hợp vẫn thấy mình tiến tới đâu. */
const scoreOf = (passed, total) => (total ? Math.round((Number(passed) * 100) / Number(total)) : 0);

/**
 * Kết quả gửi cho học viên: test ẩn chỉ cho biết đạt / không và TÊN trường hợp (vd "mảng rỗng") — không lộ input / expected.
 * Test học viên tự nhập (custom) có expected lấy từ lời giải mẫu, hoặc không có (noCheck) khi bài chưa có lời giải.
 */
function shapeForLearner(run, tests) {
  return {
    status: run.status, passed: run.passed, total: run.total, score: scoreOf(run.passed, run.total),
    timeMs: run.timeMs, error: run.error ?? null, errorLine: run.errorLine ?? null,
    results: run.results.map((r, i) => {
      const t = tests[i];
      const base = { index: i + 1, name: t.name ?? null, passed: r.passed, status: r.status, timeMs: r.timeMs };
      // Test ẩn: số dòng lỗi trong code CỦA HỌC VIÊN là an toàn (không lộ input / expected)
      if (t.hidden) return { ...base, hidden: true, line: r.line ?? null };
      return {
        ...base, hidden: false, custom: !!t.custom,
        input: t.input.map(display).join(', '), expected: t.noCheck ? null : display(t.expected),
        actual: ['WRONG_ANSWER', 'PASSED', 'RAN'].includes(r.status) ? display(r.actual) : null,
        error: r.error, line: r.line ?? null, logs: r.logs,
      };
    }),
  };
}

/** Kết quả cho người soạn bài: thấy hết. */
function shapeForAuthor(run, tests) {
  return {
    status: run.status, passed: run.passed, total: run.total, timeMs: run.timeMs, error: run.error ?? null,
    results: run.results.map((r, i) => ({
      index: i + 1, hidden: tests[i].hidden, name: tests[i].name ?? null, passed: r.passed, status: r.status, timeMs: r.timeMs,
      input: tests[i].input.map(display).join(', '), expected: display(tests[i].expected),
      actual: r.actual === undefined && r.status !== 'PASSED' && r.status !== 'WRONG_ANSWER' ? null : display(r.actual),
      error: r.error, logs: r.logs,
    })),
  };
}

/** Lỗi khi chấm: hàng chờ đầy → 503 kèm lời nhắn thử lại; còn lại → 500. */
function runnerFailure(res, err, tag, fallback) {
  if (err?.code === 'RUNNER_BUSY') return res.status(503).json({ message: 'Hệ thống chấm bài đang bận — thử lại sau ít phút' });
  console.error(tag, err);
  return res.status(500).json({ message: fallback });
}

const runJob = (exercise, code, tests) => getRunner().runTests({
  code, functionName: exercise.functionName, tests, timeLimitMs: exercise.timeLimitMs, language: exercise.language,
  compareMode: exercise.compareMode ?? 'exact',
});

/* ══════════════════════ Phía học viên ══════════════════════ */

/* GET /api/lessons/:id/exercise */
async function getForLearner(req, res) {
  try {
    const exercise = await loadExercise(parseInt(req.params.id, 10));
    if (!exercise) return res.json({ exercise: null });

    const [[best]] = await pool.query(
      `SELECT COUNT(*) AS attempts, MAX(status = 'ACCEPTED') AS solved, MAX(passed / NULLIF(total, 0)) AS best
       FROM code_submissions WHERE user_id = ? AND exercise_id = ?`,
      [req.user.id, exercise.id],
    );
    const solved = !!Number(best.solved);
    const [[last]] = await pool.query(
      'SELECT source_code AS code, status, created_at AS createdAt FROM code_submissions WHERE user_id = ? AND exercise_id = ? ORDER BY id DESC LIMIT 1',
      [req.user.id, exercise.id],
    );

    return res.json({
      exercise: {
        id: exercise.id, title: exercise.title, descriptionMd: exercise.descriptionMd,
        starterCode: exercise.starterCode, functionName: exercise.functionName, timeLimitMs: exercise.timeLimitMs,
        language: exercise.language,
        compareMode: exercise.compareMode,
        publicTests: exercise.tests.filter((t) => !t.hidden).map((t, i) => ({
          index: i + 1, name: t.name, input: t.input.map(display).join(', '), expected: display(t.expected),
        })),
        hiddenCount: exercise.tests.filter((t) => t.hidden).length,
        hiddenNames: exercise.tests.filter((t) => t.hidden && t.name).map((t) => t.name),
        hints: exercise.hints,
        attempts: Number(best.attempts), solved,
        bestScore: best.best === null ? null : Math.round(Number(best.best) * 100),
        // Lời giải mẫu: chỉ sau khi đã giải đúng (hoặc người soạn / admin xem thử)
        solutionCode: (solved || req.staffView) && exercise.solutionCode?.trim() ? exercise.solutionCode : null,
        lastSubmission: last ?? null,
      },
    });
  } catch (err) {
    console.error('[exercise/get]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/** "[1, 2], 3" (cách ví dụ hiển thị) hoặc "[[1, 2], 3]" → mảng tham số; null nếu không phải JSON. */
function parseArgs(text, arity) {
  const raw = String(text ?? '').trim();
  if (!raw || raw.length > 2000) return null;
  for (const candidate of [`[${raw}]`, raw]) {
    try {
      const v = JSON.parse(candidate);
      if (Array.isArray(v) && (!arity || v.length === arity)) return v;
    } catch { /* thử cách viết còn lại */ }
  }
  return null;
}

/**
 * Input học viên tự nhập (như "Custom testcase" của LeetCode): kết quả đúng lấy bằng cách chạy lời giải mẫu
 * trên server — học viên chỉ thấy output, không thấy code lời giải. Bài chưa có lời giải → chỉ chạy, không chấm.
 * Trả { tests } hoặc { error }.
 */
async function customTests(exercise, inputs) {
  if (inputs === undefined) return { tests: [] };
  if (!Array.isArray(inputs) || inputs.length > MAX_CUSTOM) return { error: `Tối đa ${MAX_CUSTOM} input tự nhập` };
  const arity = exercise.tests[0]?.input.length;
  const parsed = [];
  for (const [i, text] of inputs.entries()) {
    const input = parseArgs(text, arity);
    if (!input) {
      return { error: `Input tự nhập #${i + 1} chưa đúng: ghi các tham số cách nhau bằng dấu phẩy, dạng JSON như ví dụ${arity ? ` (${arity} tham số)` : ''}` };
    }
    parsed.push(input);
  }
  if (!parsed.length) return { tests: [] };
  if (!exercise.solutionCode?.trim()) return { tests: parsed.map((input) => ({ input, noCheck: true, custom: true })) };

  const reference = await runJob(exercise, exercise.solutionCode, parsed.map((input) => ({ input, noCheck: true })));
  const bad = reference.results.findIndex((r) => r.status !== 'RAN');
  if (bad >= 0) {
    return { error: `Input tự nhập #${bad + 1} không hợp lệ với đề này (lời giải mẫu cũng không chạy được với input đó)` };
  }
  return { tests: parsed.map((input, i) => ({ input, expected: reference.results[i].actual, custom: true })) };
}

/* POST /api/lessons/:id/exercise/run  { code, customInputs?: string[] } — chạy test công khai (+ input tự nhập), không lưu */
async function runForLearner(req, res) {
  const codeError = checkCode(req.body?.code);
  if (codeError) return res.status(400).json({ message: codeError });
  try {
    const exercise = await loadExercise(parseInt(req.params.id, 10));
    if (!exercise) return res.status(404).json({ message: 'Bài học không có bài tập' });
    const custom = await customTests(exercise, req.body.customInputs);
    if (custom.error) return res.status(400).json({ message: custom.error });
    const tests = [...exercise.tests.filter((t) => !t.hidden), ...custom.tests];
    if (!tests.length) return res.status(400).json({ message: 'Bài tập không có test công khai — hãy nộp bài' });
    const run = await runJob(exercise, req.body.code, tests);
    return res.json(shapeForLearner(run, tests));
  } catch (err) {
    return runnerFailure(res, err, '[exercise/run]', 'Không chấm được bài lúc này');
  }
}

/* POST /api/lessons/:id/exercise/submit  { code } — chạy toàn bộ test, lưu bài nộp */
async function submitForLearner(req, res) {
  const codeError = checkCode(req.body?.code);
  if (codeError) return res.status(400).json({ message: codeError });
  const lessonId = parseInt(req.params.id, 10);
  try {
    const exercise = await loadExercise(lessonId);
    if (!exercise) return res.status(404).json({ message: 'Bài học không có bài tập' });

    const run = await runJob(exercise, req.body.code, exercise.tests);
    await pool.query(
      `INSERT INTO code_submissions (user_id, exercise_id, source_code, status, passed, total, exec_time_ms, runner)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, exercise.id, req.body.code, run.status, run.passed, run.total, run.timeMs, getRunner().name],
    );

    // Đạt 100% → hoàn thành bài học (chỉ khi là học viên đã đăng ký và bài học không còn quiz chưa đạt)
    let progress = null;
    if (run.status === 'ACCEPTED' && req.enrollmentId && !(await unmetRequirement(req.user.id, lessonId))) {
      progress = await completeLesson(req.user.id, lessonId);
    }

    return res.json({
      ...shapeForLearner(run, exercise.tests),
      lessonCompleted: !!progress, progressPercent: progress?.progressPercent ?? null,
      solutionCode: run.status === 'ACCEPTED' && exercise.solutionCode?.trim() ? exercise.solutionCode : null,
    });
  } catch (err) {
    return runnerFailure(res, err, '[exercise/submit]', 'Không chấm được bài lúc này');
  }
}

/**
 * POST /api/lessons/:id/exercise/review  { code } — AI nhận xét code (không tính là một lần nộp).
 * Chạy toàn bộ test để có dữ kiện thật, rồi AI giải thích lỗi theo dòng — không viết lời giải (services/ai/code-review).
 */
async function reviewForLearner(req, res) {
  const codeError = checkCode(req.body?.code);
  if (codeError) return res.status(400).json({ message: codeError });
  if (!llm.isConfigured()) return res.status(503).json({ message: 'Trợ lý AI chưa được cấu hình' });
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableFinished) abort.abort(); });
  try {
    const exercise = await loadExercise(parseInt(req.params.id, 10));
    if (!exercise) return res.status(404).json({ message: 'Bài học không có bài tập' });
    const run = await runJob(exercise, req.body.code, exercise.tests);
    const out = await reviewCode({ exercise, code: req.body.code, run, tests: exercise.tests, signal: abort.signal });
    const [saved] = await pool.query(
      `INSERT INTO ai_code_reviews (user_id, exercise_id, status, passed, total, feedback, model, latency_ms, blocked)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, exercise.id, run.status, run.passed, run.total, JSON.stringify(out.review), out.model, out.latencyMs, out.blocked],
    );
    return res.json({
      reviewId: saved.insertId,
      verdict: out.verdict,
      blocked: out.blocked,
      review: out.review,
      result: shapeForLearner(run, exercise.tests),
    });
  } catch (err) {
    if (err instanceof llm.LlmError) return res.status(llm.httpStatusOf(err)).json({ message: err.message });
    return runnerFailure(res, err, '[exercise/review]', 'Không nhận xét được code lúc này');
  }
}

/* PUT /api/lessons/:id/exercise/reviews/:reviewId/feedback  { value: 1 | -1 | null } */
async function reviewFeedback(req, res) {
  const value = req.body?.value;
  if (![1, -1, null].includes(value)) return res.status(400).json({ message: 'Đánh giá không hợp lệ' });
  try {
    const [r] = await pool.query(
      `UPDATE ai_code_reviews r JOIN coding_exercises e ON e.id = r.exercise_id
       SET r.helpful = ? WHERE r.id = ? AND r.user_id = ? AND e.lesson_id = ?`,
      [value, parseInt(req.params.reviewId, 10), req.user.id, parseInt(req.params.id, 10)],
    );
    if (!r.affectedRows) return res.status(404).json({ message: 'Không tìm thấy nhận xét' });
    return res.json({ ok: true, helpful: value });
  } catch (err) {
    console.error('[exercise/review:feedback]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* GET /api/lessons/:id/exercise/submissions */
async function mySubmissions(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT s.id, s.status, s.passed, s.total, s.exec_time_ms AS timeMs, s.created_at AS createdAt, s.source_code AS code
       FROM code_submissions s JOIN coding_exercises e ON e.id = s.exercise_id
       WHERE e.lesson_id = ? AND s.user_id = ?
       ORDER BY s.id DESC LIMIT 20`,
      [parseInt(req.params.id, 10), req.user.id],
    );
    return res.json({ submissions: rows.map((r) => ({ ...r, score: scoreOf(r.passed, r.total) })) });
  } catch (err) {
    console.error('[exercise/submissions]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ══════════════════════ Phía soạn bài (admin / giảng viên) ══════════════════════ */

/** Chuẩn hóa + kiểm tra payload soạn bài. Trả { data } hoặc { error }. */
function parseExercisePayload(body = {}) {
  const title = String(body.title ?? '').trim();
  const descriptionMd = String(body.descriptionMd ?? '').trim();
  const functionName = String(body.functionName ?? '').trim();
  const timeLimitMs = Number(body.timeLimitMs ?? 1000);
  const starterCode = body.starterCode ?? '';
  const solutionCode = body.solutionCode ?? '';
  const language = body.language ?? 'javascript';
  const compareMode = body.compareMode ?? 'exact';
  const hints = Array.isArray(body.hints) ? body.hints.map((h) => String(h ?? '').trim()).filter(Boolean) : [];

  if (!title || title.length > 255) return { error: 'Tiêu đề bắt buộc (tối đa 255 ký tự)' };
  if (!descriptionMd) return { error: 'Đề bài bắt buộc' };
  if (!FUNCTION_NAME_RE.test(functionName)) return { error: 'Tên hàm không hợp lệ (vd: sum, findMax)' };
  if (!LANGUAGES.includes(language)) return { error: 'Ngôn ngữ không hợp lệ (javascript hoặc typescript)' };
  if (!Number.isInteger(timeLimitMs) || timeLimitMs < 100 || timeLimitMs > 5000) return { error: 'Giới hạn thời gian 100–5000 ms' };
  if (String(starterCode).length > MAX_CODE || String(solutionCode).length > MAX_CODE) return { error: 'Code mẫu / lời giải quá dài' };
  if (!COMPARE_MODES.includes(compareMode)) return { error: 'Cách so kết quả không hợp lệ' };
  if (hints.length > MAX_HINTS || hints.some((h) => h.length > 500)) return { error: `Tối đa ${MAX_HINTS} gợi ý, mỗi gợi ý tối đa 500 ký tự` };

  const raw = Array.isArray(body.testCases) ? body.testCases : [];
  if (!raw.length || raw.length > MAX_TESTS) return { error: `Cần 1–${MAX_TESTS} test case` };

  const tests = [];
  for (const [i, t] of raw.entries()) {
    let input; let expected;
    try {
      input = typeof t.input === 'string' ? JSON.parse(t.input) : t.input;
      expected = typeof t.expected === 'string' ? JSON.parse(t.expected) : t.expected;
    } catch {
      return { error: `Test #${i + 1}: input / expected phải là JSON hợp lệ` };
    }
    if (!Array.isArray(input)) return { error: `Test #${i + 1}: input phải là mảng tham số, vd [1, 2]` };
    if (expected === undefined) return { error: `Test #${i + 1}: thiếu expected` };
    const name = String(t.name ?? '').trim();
    if (name.length > 100) return { error: `Test #${i + 1}: tên trường hợp tối đa 100 ký tự` };
    tests.push({ input, expected, hidden: !!t.hidden, name: name || null });
  }
  if (!tests.some((t) => !t.hidden)) return { error: 'Cần ít nhất 1 test công khai để học viên chạy thử' };

  return { data: { title, descriptionMd, functionName, language, timeLimitMs, compareMode, hints, starterCode: String(starterCode), solutionCode: String(solutionCode), tests } };
}

/* GET {apiBase}/lessons/:id/exercise */
async function getForAuthor(req, res) {
  try {
    const exercise = await loadExercise(parseInt(req.params.id, 10));
    return res.json({
      exercise: exercise && {
        ...exercise,
        tests: exercise.tests.map((t) => ({ input: JSON.stringify(t.input), expected: JSON.stringify(t.expected), hidden: t.hidden, name: t.name ?? '' })),
      },
    });
  } catch (err) {
    console.error('[exercise/author-get]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/** Vì sao lời giải mẫu không qua được đề — nêu test sai đầu tiên để người soạn sửa đúng chỗ. */
function solutionProblem(run, tests) {
  const i = run.results.findIndex((r) => !r.passed);
  if (i < 0) return `Lời giải mẫu chưa chạy được: ${run.error ?? run.status}`;
  const r = run.results[i];
  const why = r.status === 'WRONG_ANSWER' ? `cần ${display(tests[i].expected)}, lời giải trả về ${display(r.actual)}` : (r.error ?? r.status);
  return `Lời giải mẫu không qua Test #${i + 1}: ${why}`;
}

/* PUT {apiBase}/lessons/:id/exercise — tạo / cập nhật (thay toàn bộ test case) */
async function saveForAuthor(req, res) {
  const { data, error } = parseExercisePayload(req.body);
  if (error) return res.status(400).json({ message: error });
  const lessonId = parseInt(req.params.id, 10);

  // Đề mà chính lời giải mẫu không qua được thì học viên kẹt vĩnh viễn ở bài này (bài sau bị khóa)
  if (data.solutionCode.trim()) {
    try {
      const run = await runJob(data, data.solutionCode, data.tests);
      if (run.status !== 'ACCEPTED') {
        return res.status(422).json({ message: `${solutionProblem(run, data.tests)} — chưa lưu bài tập`, result: shapeForAuthor(run, data.tests) });
      }
    } catch (err) {
      return runnerFailure(res, err, '[exercise/save:solution]', 'Chưa chạy được lời giải mẫu nên chưa lưu bài tập');
    }
  } else if (['PUBLISHED', 'PENDING_REVIEW'].includes(req.course?.status)) {
    return res.status(422).json({ message: 'Khóa học đang bán hoặc chờ duyệt: cần lời giải mẫu để kiểm tra đề trước khi lưu' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO coding_exercises (lesson_id, title, description_md, starter_code, solution_code, function_name, language, time_limit_ms, compare_mode, hints)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), description_md = VALUES(description_md),
         starter_code = VALUES(starter_code), solution_code = VALUES(solution_code),
         function_name = VALUES(function_name), language = VALUES(language), time_limit_ms = VALUES(time_limit_ms),
         compare_mode = VALUES(compare_mode), hints = VALUES(hints)`,
      [lessonId, data.title, data.descriptionMd, data.starterCode, data.solutionCode, data.functionName, data.language, data.timeLimitMs,
        data.compareMode, data.hints.length ? JSON.stringify(data.hints) : null],
    );
    const [[{ id }]] = await conn.query('SELECT id FROM coding_exercises WHERE lesson_id = ?', [lessonId]);
    await conn.query('DELETE FROM exercise_test_cases WHERE exercise_id = ?', [id]);
    await conn.query(
      'INSERT INTO exercise_test_cases (exercise_id, input_json, expected_json, name, is_hidden, order_index) VALUES ?',
      [data.tests.map((t, i) => [id, JSON.stringify(t.input), JSON.stringify(t.expected), t.name, t.hidden, i])],
    );
    await conn.commit();
    return res.json({ ok: true, id });
  } catch (err) {
    await conn.rollback();
    console.error('[exercise/save]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally {
    conn.release();
  }
}

/* DELETE {apiBase}/lessons/:id/exercise */
async function deleteForAuthor(req, res) {
  try {
    await pool.query('DELETE FROM coding_exercises WHERE lesson_id = ?', [parseInt(req.params.id, 10)]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[exercise/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* POST {apiBase}/lessons/:id/exercise/validate — chạy lời giải qua toàn bộ test (đề đúng chưa?) */
async function validateForAuthor(req, res) {
  // Kiểm tra bản nháp đang soạn nếu có gửi lên, không thì dùng bản đã lưu
  let exercise;
  if (req.body?.testCases) {
    const { data, error } = parseExercisePayload(req.body);
    if (error) return res.status(400).json({ message: error });
    exercise = data;
  } else {
    exercise = await loadExercise(parseInt(req.params.id, 10));
    if (!exercise) return res.status(404).json({ message: 'Bài học chưa có bài tập' });
  }
  const codeError = checkCode(exercise.solutionCode);
  if (codeError) return res.status(400).json({ message: 'Chưa có lời giải để kiểm tra' });

  try {
    const run = await runJob(exercise, exercise.solutionCode, exercise.tests);
    return res.json(shapeForAuthor(run, exercise.tests));
  } catch (err) {
    return runnerFailure(res, err, '[exercise/validate]', 'Không chấm được lúc này');
  }
}

module.exports = {
  getForLearner, runForLearner, submitForLearner, mySubmissions, reviewForLearner, reviewFeedback,
  getForAuthor, saveForAuthor, deleteForAuthor, validateForAuthor,
};
