const pool = require('../config/db');
const { summarize, recordWatch, minPercent } = require('../services/watch-progress');
const { lessonLock } = require('../services/lesson-access');

/* ── PUT /api/lesson-progress/:lessonId ───────────────────────
 * { lastWatchedSeconds, watched: [[từ, đến], …] } — vị trí đang xem + các đoạn vừa phát.
 * Trả `watch`: phần máy chủ đã chấp nhận (FE gửi lại phần chưa được nhận ở lần sau). */
async function updateProgress(req, res) {
  const userId = req.user.id;
  const lessonId = parseInt(req.params.lessonId, 10);
  const { lastWatchedSeconds = 0, watched } = req.body ?? {};

  try {
    const [rows] = await pool.query(
      `SELECT e.id AS enrollmentId, l.id, l.course_id AS courseId, l.video_key, l.hls_status, l.video_seconds FROM enrollments e
       JOIN lessons l ON l.course_id = e.course_id
       WHERE e.user_id = ? AND l.id = ? AND l.hidden_at IS NULL
       LIMIT 1`,
      [userId, lessonId],
    );
    if (!rows.length) return res.status(403).json({ message: 'Chưa đăng ký khóa học' });

    const { enrollmentId, courseId, ...lesson } = rows[0];
    const lock = await lessonLock({ enrollmentId, courseId, lessonId });
    if (lock) return res.status(403).json(lock);
    const watch = await recordWatch({
      enrollmentId, lesson, reported: watched,
      position: Math.max(0, Math.floor(Number(lastWatchedSeconds)) || 0),
    });
    return res.json({ ok: true, watch });
  } catch (err) {
    console.error('[lesson-progress/update]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * Bài học có quiz / bài tập thì phải làm đạt, có video thì phải xem đủ % tối thiểu mới được tính hoàn thành.
 * Trả 'quiz' | 'exercise' | 'video' nếu còn thiếu, null nếu đủ điều kiện. Quiz chưa có câu hỏi không tính là yêu cầu.
 * Bài đã hoàn thành từ trước thì không đòi xem lại video.
 */
async function unmetRequirement(userId, lessonId) {
  const [[row]] = await pool.query(
    `SELECT
       EXISTS(SELECT 1 FROM quizzes q JOIN quiz_questions qq ON qq.quiz_id = q.id WHERE q.lesson_id = ?) AS hasQuiz,
       EXISTS(SELECT 1 FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id
              WHERE q.lesson_id = ? AND a.user_id = ? AND a.passed = 1) AS quizPassed,
       EXISTS(SELECT 1 FROM coding_exercises e WHERE e.lesson_id = ?) AS hasExercise,
       EXISTS(SELECT 1 FROM code_submissions s JOIN coding_exercises e ON e.id = s.exercise_id
              WHERE e.lesson_id = ? AND s.user_id = ? AND s.status = 'ACCEPTED') AS exerciseSolved`,
    [lessonId, lessonId, userId, lessonId, lessonId, userId],
  );
  if (row.hasQuiz && !row.quizPassed) return 'quiz';
  if (row.hasExercise && !row.exerciseSolved) return 'exercise';

  const [[video]] = await pool.query(
    `SELECT l.video_key, l.hls_status, l.video_seconds, lp.watched_ranges, lp.is_completed
     FROM lessons l
     LEFT JOIN enrollments e ON e.course_id = l.course_id AND e.user_id = ?
     LEFT JOIN lesson_progress lp ON lp.enrollment_id = e.id AND lp.lesson_id = l.id
     WHERE l.id = ? LIMIT 1`,
    [userId, lessonId],
  );
  if (video && !video.is_completed && !summarize(video, video.watched_ranges).met) return 'video';
  return null;
}

/**
 * Đánh dấu hoàn thành bài học + tính lại % tiến độ khóa học.
 * Trả { progressPercent } hoặc null nếu user chưa đăng ký khóa học. Dùng chung cho nộp bài tập code.
 */
async function completeLesson(userId, lessonId) {
  const [enrollRows] = await pool.query(
    `SELECT e.id, e.course_id FROM enrollments e
     JOIN lessons l ON l.course_id = e.course_id
     WHERE e.user_id = ? AND l.id = ? AND l.hidden_at IS NULL
     LIMIT 1`,
    [userId, lessonId],
  );
  if (!enrollRows.length) return null;

  const { id: enrollmentId, course_id: courseId } = enrollRows[0];

  await pool.query(
    `INSERT INTO lesson_progress (enrollment_id, lesson_id, is_completed, completed_at)
     VALUES (?, ?, 1, NOW())
     ON DUPLICATE KEY UPDATE
       is_completed = 1,
       completed_at = COALESCE(completed_at, NOW()),
       updated_at   = NOW()`,
    [enrollmentId, lessonId],
  );

  // Recalculate enrollment progress — chỉ tính bài đang hiển thị (bài đã ẩn không vào tử lẫn mẫu)
  const [countRows] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM lessons WHERE course_id = ? AND hidden_at IS NULL) AS total,
       (SELECT COUNT(*) FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id
        WHERE lp.enrollment_id = ? AND lp.is_completed = 1 AND l.hidden_at IS NULL) AS completed`,
    [courseId, enrollmentId],
  );

  const { total, completed } = countRows[0];
  const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

  // COALESCE: làm lại bài cũ không làm đổi ngày hoàn thành khóa học
  await pool.query(
    `UPDATE enrollments
     SET progress_percent = ?, completed_at = IF(? = 100, COALESCE(completed_at, NOW()), NULL)
     WHERE id = ?`,
    [progressPercent, progressPercent, enrollmentId],
  );

  return { progressPercent };
}

const UNMET_MESSAGE = {
  quiz: () => 'Bạn cần đạt quiz để hoàn thành bài học này',
  exercise: () => 'Bạn cần nộp đạt bài tập để hoàn thành bài học này',
  video: () => `Bạn cần xem ít nhất ${minPercent()}% video để hoàn thành bài học này`,
};

/* ── POST /api/lesson-progress/:lessonId/complete ────────────── */
async function markComplete(req, res) {
  try {
    const lessonId = parseInt(req.params.lessonId, 10);
    const [[enrollment]] = await pool.query(
      `SELECT e.id, e.course_id AS courseId FROM enrollments e JOIN lessons l ON l.course_id = e.course_id
       WHERE e.user_id = ? AND l.id = ? AND l.hidden_at IS NULL LIMIT 1`,
      [req.user.id, lessonId],
    );
    if (!enrollment) return res.status(403).json({ message: 'Chưa đăng ký khóa học' });
    const lock = await lessonLock({ enrollmentId: enrollment.id, courseId: enrollment.courseId, lessonId });
    if (lock) return res.status(403).json(lock);
    const unmet = await unmetRequirement(req.user.id, lessonId);
    if (unmet) {
      return res.status(409).json({ message: UNMET_MESSAGE[unmet](), requirement: unmet });
    }
    const result = await completeLesson(req.user.id, lessonId);
    if (!result) return res.status(403).json({ message: 'Chưa đăng ký khóa học' });
    return res.json({ ok: true, progressPercent: result.progressPercent });
  } catch (err) {
    console.error('[lesson-progress/complete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { updateProgress, markComplete, completeLesson, unmetRequirement };
