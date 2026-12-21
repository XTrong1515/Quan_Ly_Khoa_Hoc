const pool = require('../config/db');
const { completeLesson, unmetRequirement } = require('./lessonProgressController');
const { lessonLock } = require('../services/lesson-access');

/* ── helpers ─────────────────────────────────────────────────────── */
const quizRetrySeconds = () => Number(process.env.QUIZ_RETRY_SECONDS ?? 30);

/** Số giây còn phải chờ sau lần làm chưa đạt gần nhất (điểm số cho biết thử đúng hay sai → cần giãn cách để không dò được). */
async function retryWaitSeconds(quizId, userId) {
  const cooldown = quizRetrySeconds();
  if (cooldown <= 0) return 0;
  const [[last]] = await pool.query(
    `SELECT passed, TIMESTAMPDIFF(SECOND, submitted_at, NOW()) AS age
     FROM quiz_attempts WHERE quiz_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1`,
    [quizId, userId],
  );
  return !last || last.passed ? 0 : Math.max(0, cooldown - Number(last.age));
}

/** Câu một đáp án: đúng 1 đáp án đúng. Câu nhiều đáp án: ít nhất 1. Trả chuỗi lỗi hoặc null. */
function optionsError(type, options) {
  if (!Array.isArray(options) || options.length < 2) return 'Phải có ít nhất 2 đáp án';
  const correct = options.filter((o) => o.isCorrect).length;
  if (correct === 0) return 'Phải có ít nhất 1 đáp án đúng';
  if (type === 'single' && correct > 1) return 'Câu hỏi một đáp án chỉ được có 1 đáp án đúng';
  return null;
}

/** Điểm đạt 0 thì nộp trống cũng qua, trên 100 thì không ai qua được. */
const PASS_SCORE_ERROR = 'Điểm đạt phải là số nguyên từ 1 đến 100';
const validPassScore = (score) => Number.isInteger(score) && score >= 1 && score <= 100;

async function loadQuestionsWithOptions(quizId, includeCorrect = false) {
  const [rows] = await pool.query(
    `SELECT q.id AS qid, q.question, q.type, q.position,
            o.id AS oid, o.option_text${includeCorrect ? ', o.is_correct' : ''}
     FROM quiz_questions q
     LEFT JOIN quiz_options o ON o.question_id = q.id
     WHERE q.quiz_id = ?
     ORDER BY q.position ASC, o.id ASC`,
    [quizId],
  );
  const map = {};
  for (const r of rows) {
    if (!map[r.qid]) {
      map[r.qid] = { id: r.qid, question: r.question, type: r.type, position: r.position, options: [] };
    }
    if (r.oid) {
      const opt = { id: r.oid, text: r.option_text };
      if (includeCorrect) opt.isCorrect = !!r.is_correct;
      map[r.qid].options.push(opt);
    }
  }
  return Object.values(map);
}

/* ── ADMIN: GET /api/admin/lessons/:lessonId/quiz ───────────────── */
async function getQuizAdmin(req, res) {
  const lessonId = parseInt(req.params.lessonId, 10);
  try {
    const [[quiz]] = await pool.query(
      'SELECT id, lesson_id, title, pass_score FROM quizzes WHERE lesson_id = ? LIMIT 1',
      [lessonId],
    );
    if (!quiz) return res.json({ quiz: null });
    const questions = await loadQuestionsWithOptions(quiz.id, true);
    return res.json({ quiz: { id: quiz.id, lessonId: quiz.lesson_id, title: quiz.title, passScore: quiz.pass_score, questions } });
  } catch (err) {
    console.error('[quiz/getAdmin]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── ADMIN: POST /api/admin/lessons/:lessonId/quiz ──────────────── */
async function createQuiz(req, res) {
  const lessonId = parseInt(req.params.lessonId, 10);
  const { title = '', passScore = 70 } = req.body;
  if (!validPassScore(passScore)) return res.status(400).json({ message: PASS_SCORE_ERROR });
  try {
    const [[lesson]] = await pool.query('SELECT id FROM lessons WHERE id = ? LIMIT 1', [lessonId]);
    if (!lesson) return res.status(404).json({ message: 'Không tìm thấy bài học' });

    const [[existing]] = await pool.query('SELECT id FROM quizzes WHERE lesson_id = ? LIMIT 1', [lessonId]);
    if (existing) return res.status(400).json({ message: 'Bài học này đã có quiz' });

    const [result] = await pool.query(
      'INSERT INTO quizzes (lesson_id, title, pass_score) VALUES (?, ?, ?)',
      [lessonId, title || null, passScore],
    );
    return res.status(201).json({ quizId: result.insertId });
  } catch (err) {
    console.error('[quiz/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── ADMIN: PUT /api/admin/quizzes/:id ──────────────────────────── */
async function updateQuiz(req, res) {
  const quizId = parseInt(req.params.id, 10);
  const { title, passScore = 70 } = req.body;
  if (!validPassScore(passScore)) return res.status(400).json({ message: PASS_SCORE_ERROR });
  try {
    await pool.query('UPDATE quizzes SET title = ?, pass_score = ? WHERE id = ?', [title || null, passScore, quizId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[quiz/update]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── ADMIN: DELETE /api/admin/quizzes/:id ───────────────────────── */
async function deleteQuiz(req, res) {
  const quizId = parseInt(req.params.id, 10);
  try {
    // quiz_attempts không cascade (giữ lịch sử làm bài) → chặn với 409 thay vì để FK nổ thành 500
    const [attempts] = await pool.query('SELECT id FROM quiz_attempts WHERE quiz_id = ? LIMIT 1', [quizId]);
    if (attempts.length) {
      return res.status(409).json({ message: 'Không thể xóa: đã có học viên làm quiz này, cần giữ lại lịch sử làm bài của họ.' });
    }
    await pool.query('DELETE FROM quizzes WHERE id = ?', [quizId]);
    return res.json({ ok: true });
  } catch (err) {
    // Có lượt làm bài chen vào giữa SELECT và DELETE → vẫn trả 409, không để thành 500
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({ message: 'Không thể xóa: đã có học viên làm quiz này, cần giữ lại lịch sử làm bài của họ.' });
    }
    console.error('[quiz/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── ADMIN: POST /api/admin/quizzes/:id/questions ───────────────── */
// body: { question, type, options: [{text, isCorrect}] }
async function addQuestion(req, res) {
  const quizId = parseInt(req.params.id, 10);
  const { question, type = 'single', options = [] } = req.body;
  if (!question?.trim()) return res.status(400).json({ message: 'Câu hỏi không được để trống' });
  const invalidOptions = optionsError(type, options);
  if (invalidOptions) return res.status(400).json({ message: invalidOptions });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[{ maxPos }]] = await conn.query(
      'SELECT COALESCE(MAX(position), -1) AS maxPos FROM quiz_questions WHERE quiz_id = ?',
      [quizId],
    );
    const [qRes] = await conn.query(
      'INSERT INTO quiz_questions (quiz_id, question, type, position) VALUES (?, ?, ?, ?)',
      [quizId, question.trim(), type, maxPos + 1],
    );
    for (const opt of options) {
      await conn.query(
        'INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES (?, ?, ?)',
        [qRes.insertId, opt.text, opt.isCorrect ? 1 : 0],
      );
    }
    await conn.commit();
    return res.status(201).json({ questionId: qRes.insertId });
  } catch (err) {
    await conn.rollback();
    console.error('[quiz/addQuestion]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally { conn.release(); }
}

/**
 * Ghép đáp án gửi lên với đáp án đang lưu để giữ nguyên id: học viên đang mở quiz vẫn nộp được, và lịch sử
 * làm bài (thống kê, lộ trình học) vẫn trỏ đúng đáp án. Theo id nếu client có gửi; không thì theo nội dung
 * rồi mới tới vị trí (chỉ theo vị trí thì bỏ một đáp án là các đáp án sau lệch id hết).
 * Trả mảng song song với `options`: id đang lưu, hoặc null = đáp án mới.
 */
function matchOptionIds(options, current) {
  const free = new Map(current.map((o) => [o.id, o]));
  const claim = (id) => (free.delete(id) ? id : null);
  const ids = options.map((o) => claim(Number(o.id)));
  if (ids.some(Boolean)) return ids; // client có gửi id → đáp án không kèm id là đáp án mới
  options.forEach((o, i) => { ids[i] = claim([...free.values()].find((c) => c.text === o.text)?.id); });
  return ids.map((id, i) => id ?? claim(current[i]?.id));
}

/* ── ADMIN: PUT /api/admin/quiz-questions/:id ───────────────────── */
// body: { question, type, options: [{id?, text, isCorrect}] }
async function updateQuestion(req, res) {
  const questionId = parseInt(req.params.id, 10);
  const { question, type = 'single', options = [] } = req.body;
  if (!question?.trim()) return res.status(400).json({ message: 'Câu hỏi không được để trống' });
  const invalidOptions = optionsError(type, options);
  if (invalidOptions) return res.status(400).json({ message: invalidOptions });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE quiz_questions SET question = ?, type = ? WHERE id = ?', [question.trim(), type, questionId]);
    const [current] = await conn.query(
      'SELECT id, option_text AS text FROM quiz_options WHERE question_id = ? ORDER BY id FOR UPDATE', [questionId],
    );
    const ids = matchOptionIds(options, current);
    const removed = current.map((o) => o.id).filter((id) => !ids.includes(id));
    if (removed.length) await conn.query('DELETE FROM quiz_options WHERE id IN (?)', [removed]);
    for (const [i, opt] of options.entries()) {
      if (ids[i]) {
        await conn.query('UPDATE quiz_options SET option_text = ?, is_correct = ? WHERE id = ?', [opt.text, opt.isCorrect ? 1 : 0, ids[i]]);
      } else {
        await conn.query(
          'INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES (?, ?, ?)',
          [questionId, opt.text, opt.isCorrect ? 1 : 0],
        );
      }
    }
    await conn.commit();
    return res.json({ ok: true });
  } catch (err) {
    await conn.rollback();
    console.error('[quiz/updateQuestion]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally { conn.release(); }
}

/* ── ADMIN: POST /api/admin/lessons/:lessonId/quiz/import ───────── */
// body: { questions: [{ question, type, options: [{text, isCorrect}] }], mode: 'append' | 'replace', passScore? }
// Nhập cả bộ câu hỏi từ file (FE đọc Word / Excel / CSV / văn bản và cho giảng viên xem trước).
// Một câu sai là không lưu câu nào; bài chưa có quiz thì tạo quiz trong cùng giao dịch.
const QUIZ_MAX_QUESTIONS = 100; // quiz_questions.position là TINYINT
const OPTION_MAX = 10;

function importError(questions) {
  if (!Array.isArray(questions) || !questions.length) return { message: 'Không có câu hỏi nào để nhập' };
  for (const [i, q] of questions.entries()) {
    const at = `Câu ${i + 1}: `;
    if (typeof q?.question !== 'string' || !q.question.trim()) return { index: i, message: `${at}chưa có nội dung câu hỏi` };
    if (!['single', 'multiple'].includes(q.type)) return { index: i, message: `${at}loại câu hỏi không hợp lệ` };
    if (Array.isArray(q.options) && q.options.length > OPTION_MAX) return { index: i, message: `${at}tối đa ${OPTION_MAX} đáp án` };
    if (Array.isArray(q.options) && q.options.some((o) => typeof o?.text !== 'string' || !o.text.trim())) {
      return { index: i, message: `${at}có đáp án để trống` };
    }
    const bad = optionsError(q.type, q.options);
    if (bad) return { index: i, message: `${at}${bad.charAt(0).toLowerCase()}${bad.slice(1)}` };
  }
  return null;
}

async function importQuestions(req, res) {
  const lessonId = parseInt(req.params.lessonId, 10);
  const { questions, mode = 'append', passScore = 70 } = req.body;
  if (!['append', 'replace'].includes(mode)) return res.status(400).json({ message: 'Chế độ nhập không hợp lệ' });
  const invalid = importError(questions);
  if (invalid) return res.status(400).json({ code: 'QUIZ_IMPORT_INVALID', ...invalid });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[lesson]] = await conn.query('SELECT id FROM lessons WHERE id = ? FOR UPDATE', [lessonId]);
    if (!lesson) { await conn.rollback(); return res.status(404).json({ message: 'Không tìm thấy bài học' }); }

    let [[quiz]] = await conn.query('SELECT id FROM quizzes WHERE lesson_id = ? LIMIT 1', [lessonId]);
    let created = false;
    if (!quiz) {
      if (!validPassScore(passScore)) { await conn.rollback(); return res.status(400).json({ message: PASS_SCORE_ERROR }); }
      const [r] = await conn.query('INSERT INTO quizzes (lesson_id, title, pass_score) VALUES (?, NULL, ?)', [lessonId, passScore]);
      quiz = { id: r.insertId };
      created = true;
    }

    if (mode === 'replace') {
      // Xóa câu cũ thì lịch sử làm bài của học viên trỏ vào câu không còn nữa
      const [[attempt]] = await conn.query('SELECT id FROM quiz_attempts WHERE quiz_id = ? LIMIT 1', [quiz.id]);
      if (attempt) {
        await conn.rollback();
        return res.status(409).json({
          code: 'QUIZ_HAS_ATTEMPTS',
          message: 'Đã có học viên làm quiz này nên không thay toàn bộ được. Hãy chọn "Thêm vào cuối", rồi xóa từng câu cũ nếu cần.',
        });
      }
      await conn.query('DELETE FROM quiz_questions WHERE quiz_id = ?', [quiz.id]);
    }

    const [[{ total, maxPos }]] = await conn.query(
      'SELECT COUNT(*) AS total, COALESCE(MAX(position), -1) AS maxPos FROM quiz_questions WHERE quiz_id = ?', [quiz.id],
    );
    if (Number(total) + questions.length > QUIZ_MAX_QUESTIONS) {
      await conn.rollback();
      return res.status(400).json({
        code: 'QUIZ_TOO_MANY',
        message: `Một quiz có tối đa ${QUIZ_MAX_QUESTIONS} câu. Quiz đang có ${total} câu, file có ${questions.length} câu.`,
      });
    }

    let pos = Number(maxPos);
    for (const q of questions) {
      pos += 1;
      const [qRes] = await conn.query(
        'INSERT INTO quiz_questions (quiz_id, question, type, position) VALUES (?, ?, ?, ?)',
        [quiz.id, q.question.trim(), q.type, pos],
      );
      await conn.query(
        'INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES ?',
        [q.options.map((o) => [qRes.insertId, o.text.trim(), o.isCorrect ? 1 : 0])],
      );
    }
    await conn.commit();
    return res.status(201).json({ quizId: quiz.id, created, added: questions.length });
  } catch (err) {
    await conn.rollback();
    console.error('[quiz/import]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally { conn.release(); }
}

/* ── ADMIN: DELETE /api/admin/quiz-questions/:id ────────────────── */
async function deleteQuestion(req, res) {
  const questionId = parseInt(req.params.id, 10);
  try {
    await pool.query('DELETE FROM quiz_questions WHERE id = ?', [questionId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[quiz/deleteQuestion]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── USER: GET /api/lessons/:id/quiz ────────────────────────────── */
async function getQuizForUser(req, res) {
  const lessonId = parseInt(req.params.id, 10);
  const userId   = req.user.id;
  try {
    const [[quiz]] = await pool.query(
      'SELECT id, title, pass_score FROM quizzes WHERE lesson_id = ? LIMIT 1',
      [lessonId],
    );
    if (!quiz) return res.json({ quiz: null });

    const questions = await loadQuestionsWithOptions(quiz.id, false);

    const [[latestAttempt]] = await pool.query(
      `SELECT id, score, passed, submitted_at FROM quiz_attempts
       WHERE quiz_id = ? AND user_id = ?
       ORDER BY submitted_at DESC, id DESC LIMIT 1`,
      [quiz.id, userId],
    );
    // Đạt một lần là đủ (như unmetRequirement): làm lại trượt không biến quiz thành "chưa đạt"
    const [[{ everPassed }]] = await pool.query(
      'SELECT COALESCE(MAX(passed), 0) AS everPassed FROM quiz_attempts WHERE quiz_id = ? AND user_id = ?',
      [quiz.id, userId],
    );

    return res.json({
      quiz: {
        id: quiz.id,
        title: quiz.title,
        passScore: quiz.pass_score,
        questions,
        latestAttempt: latestAttempt ?? null,
        everPassed: !!Number(everPassed),
        retryAfterSeconds: await retryWaitSeconds(quiz.id, userId),
      },
    });
  } catch (err) {
    console.error('[quiz/getForUser]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── USER: POST /api/quizzes/:id/attempt ────────────────────────── */
// body: { answers: [{ questionId, optionIds: [..] }] } — optionId (một số) vẫn được nhận
async function submitAttempt(req, res) {
  const quizId = parseInt(req.params.id, 10);
  const userId = req.user.id;
  const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];

  try {
    const [[quizRow]] = await pool.query(
      'SELECT pass_score, lesson_id FROM quizzes WHERE id = ? LIMIT 1',
      [quizId],
    );
    if (!quizRow) return res.status(404).json({ message: 'Quiz không tồn tại' });

    // Kết quả trả về chứa đáp án đúng, và lượt làm chặn việc xóa bài học → chỉ học viên của khóa mới được nộp.
    // Admin / giảng viên sở hữu được chấm thử nhưng không lưu lượt làm.
    const [[access]] = await pool.query(
      `SELECT c.id AS courseId, c.instructor_id AS ownerId, l.hidden_at AS hiddenAt,
              (SELECT e.id FROM enrollments e WHERE e.course_id = c.id AND e.user_id = ? LIMIT 1) AS enrollmentId
       FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?`,
      [userId, quizRow.lesson_id],
    );
    const isStaff = req.user.role === 'ADMIN' || (req.user.role === 'INSTRUCTOR' && access.ownerId === userId);
    if (access.hiddenAt && !isStaff) return res.status(404).json({ message: 'Quiz không tồn tại' });
    if (!access.enrollmentId && !isStaff) {
      return res.status(403).json({ message: 'Bạn chưa đăng ký khóa học này' });
    }

    if (access.enrollmentId) {
      const lock = isStaff ? null
        : await lessonLock({ enrollmentId: access.enrollmentId, courseId: access.courseId, lessonId: quizRow.lesson_id });
      if (lock) return res.status(403).json(lock);
      const wait = await retryWaitSeconds(quizId, userId);
      if (wait > 0) {
        return res.status(429).json({ message: `Vui lòng đợi ${wait} giây trước khi làm lại`, retryAfterSeconds: wait });
      }
    }

    const [allRows] = await pool.query(
      `SELECT q.id AS questionId, o.id AS optionId, o.is_correct
       FROM quiz_questions q
       JOIN quiz_options o ON o.question_id = q.id
       WHERE q.quiz_id = ?`,
      [quizId],
    );
    if (!allRows.length) return res.status(400).json({ message: 'Quiz chưa có câu hỏi' });

    // Build correct-answer map
    const correctMap = {};
    const validOptions = {};
    for (const r of allRows) {
      if (!correctMap[r.questionId]) { correctMap[r.questionId] = new Set(); validOptions[r.questionId] = new Set(); }
      validOptions[r.questionId].add(r.optionId);
      if (r.is_correct) correctMap[r.questionId].add(r.optionId);
    }

    // Giảng viên vừa sửa quiz trong lúc học viên đang làm: chấm tiếp là tính sai oan → bắt tải lại, không lưu lượt làm
    const pickedIds = (a) => (Array.isArray(a?.optionIds) ? a.optionIds : [a?.optionId]).filter((id) => id != null);
    const outdated = answers.some((a) => pickedIds(a).some((id) => !validOptions[a.questionId]?.has(id)));
    if (outdated) {
      return res.status(409).json({ code: 'QUIZ_CHANGED', message: 'Quiz vừa được giảng viên cập nhật — vui lòng xem lại câu hỏi và làm lại' });
    }

    const questionIds = Object.keys(correctMap).map(Number);
    let correctCount = 0;
    const results = [];
    const picks = []; // { questionId, optionId } đã kiểm tra thuộc đúng câu hỏi

    for (const qId of questionIds) {
      const chosen = new Set(pickedIds(answers.find((a) => a?.questionId === qId)));
      chosen.forEach((optionId) => picks.push({ questionId: qId, optionId }));

      // Đúng khi chọn ĐÚNG VÀ ĐỦ tập đáp án đúng (câu nhiều đáp án không được tính khi mới chọn trúng 1)
      const expected  = correctMap[qId];
      const isCorrect = chosen.size > 0 && chosen.size === expected.size && [...chosen].every((id) => expected.has(id));
      if (isCorrect) correctCount++;
      results.push({ questionId: qId, isCorrect, correctOptionIds: [...expected] });
    }

    const total   = questionIds.length;
    const score   = Math.round((correctCount / total) * 100);
    const passed  = score >= quizRow.pass_score;

    if (!access.enrollmentId) {
      return res.json({ score, passed, total, correct: correctCount, results, staffPreview: true });
    }

    // Persist attempt
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [aRes] = await conn.query(
        'INSERT INTO quiz_attempts (quiz_id, user_id, score, passed) VALUES (?, ?, ?, ?)',
        [quizId, userId, score, passed ? 1 : 0],
      );
      for (const { questionId, optionId } of picks) {
        await conn.query(
          'INSERT INTO quiz_attempt_answers (attempt_id, question_id, option_id) VALUES (?, ?, ?)',
          [aRes.insertId, questionId, optionId],
        );
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback(); throw e;
    } finally { conn.release(); }

    // If passed → mark lesson complete + recalculate enrollment progress
    if (passed) {
      try {
        if (!(await unmetRequirement(userId, quizRow.lesson_id))) await completeLesson(userId, quizRow.lesson_id);
      } catch (markErr) {
        console.error('[quiz/submitAttempt markComplete]', markErr);
      }
    }

    // Chưa đạt thì không trả đúng/sai từng câu: quiz làm lại không giới hạn, lộ ra là dò được đáp án
    return res.json({
      score, passed, total, correct: correctCount,
      ...(passed ? { results } : { retryAfterSeconds: quizRetrySeconds() }),
    });
  } catch (err) {
    console.error('[quiz/submitAttempt]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = {
  getQuizAdmin, createQuiz, updateQuiz, deleteQuiz,
  addQuestion, updateQuestion, deleteQuestion, importQuestions, importError, QUIZ_MAX_QUESTIONS,
  getQuizForUser, submitAttempt,
};
