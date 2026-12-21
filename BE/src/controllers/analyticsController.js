const pool = require('../config/db');

/*
 * Phân tích học tập của một khóa cho giảng viên (và admin) — GET {apiBase}/courses/:id/analytics
 * (đã qua requireOwnership('course')). Chỉ số liệu thật từ lesson_progress / quiz_attempts / code_submissions
 * của HỌC VIÊN ĐÃ GHI DANH (bỏ lượt làm thử của giảng viên / admin), chỉ các bài đang hiển thị.
 *
 * - overview      : học viên, đang hoạt động 7 ngày, tiến độ trung bình, đã hoàn thành khóa
 * - lessons       : theo thứ tự khóa — đã bắt đầu / hoàn thành / tỷ lệ hoàn thành / bỏ dở (bắt đầu mà ≥ 7 ngày
 *                   không hoàn thành), quiz (lượt, tỷ lệ đạt, điểm TB), bài tập (người làm, người giải được)
 * - dropOff       : bài có mức rơi rụng lớn nhất so với bài liền trước (phễu hoàn thành)
 * - hardQuestions : câu quiz sai nhiều nhất + phương án sai được chọn nhiều nhất (gợi ý hiểu lầm phổ biến)
 * - abandoned     : bài bị bỏ dở nhiều nhất
 */
const STALE_DAYS = 7;
const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);

async function courseAnalytics(req, res) {
  const courseId = parseInt(req.params.id, 10);
  try {
    const [[course]] = await pool.query('SELECT id, title, slug, status FROM courses WHERE id = ?', [courseId]);
    if (!course) return res.status(404).json({ message: 'Không tìm thấy khóa học' });

    const [[ov]] = await pool.query(
      `SELECT COUNT(*) AS students,
              COALESCE(AVG(e.progress_percent), 0) AS avgProgress,
              COALESCE(SUM(e.progress_percent >= 100), 0) AS completed,
              COALESCE(SUM(EXISTS (SELECT 1 FROM lesson_progress lp WHERE lp.enrollment_id = e.id
                                   AND lp.updated_at >= NOW() - INTERVAL ${STALE_DAYS} DAY)), 0) AS active7d
       FROM enrollments e WHERE e.course_id = ?`,
      [courseId],
    );
    const students = Number(ov.students);

    const [lessons] = await pool.query(
      `SELECT l.id, l.title, l.order_index, s.title AS section, s.order_index AS sectionOrder,
              COUNT(lp.id) AS started,
              COALESCE(SUM(lp.is_completed = 1), 0) AS completed,
              COALESCE(SUM(lp.is_completed = 0 AND lp.updated_at < NOW() - INTERVAL ${STALE_DAYS} DAY), 0) AS abandoned
       FROM lessons l
       LEFT JOIN course_sections s ON s.id = l.section_id
       LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id
         AND lp.enrollment_id IN (SELECT id FROM enrollments WHERE course_id = l.course_id)
       WHERE l.course_id = ? AND l.hidden_at IS NULL
       GROUP BY l.id
       ORDER BY COALESCE(s.order_index, 0), l.order_index, l.id`,
      [courseId],
    );

    // Quiz: chỉ lượt của học viên đã ghi danh
    const [quizRows] = await pool.query(
      `SELECT q.lesson_id AS lessonId, q.pass_score AS passScore, COUNT(a.id) AS attempts,
              COUNT(DISTINCT a.user_id) AS takers,
              COUNT(DISTINCT CASE WHEN a.passed = 1 THEN a.user_id END) AS passers,
              AVG(a.score) AS avgScore
       FROM quizzes q
       JOIN lessons l ON l.id = q.lesson_id
       LEFT JOIN quiz_attempts a ON a.quiz_id = q.id
         AND a.user_id IN (SELECT user_id FROM enrollments WHERE course_id = l.course_id)
       WHERE l.course_id = ?
       GROUP BY q.id`,
      [courseId],
    );
    const [exRows] = await pool.query(
      `SELECT e.lesson_id AS lessonId, COUNT(s.id) AS submissions,
              COUNT(DISTINCT s.user_id) AS tried,
              COUNT(DISTINCT CASE WHEN s.status = 'ACCEPTED' THEN s.user_id END) AS solved,
              (SELECT AVG(b.best) FROM (
                 SELECT MAX(s2.passed / NULLIF(s2.total, 0)) AS best FROM code_submissions s2
                 WHERE s2.exercise_id = e.id AND s2.user_id IN (SELECT user_id FROM enrollments WHERE course_id = l.course_id)
                 GROUP BY s2.user_id) b) AS avgBest
       FROM coding_exercises e
       JOIN lessons l ON l.id = e.lesson_id
       LEFT JOIN code_submissions s ON s.exercise_id = e.id
         AND s.user_id IN (SELECT user_id FROM enrollments WHERE course_id = l.course_id)
       WHERE l.course_id = ?
       GROUP BY e.id`,
      [courseId],
    );
    const quizBy = new Map(quizRows.map((q) => [q.lessonId, q]));
    const exBy = new Map(exRows.map((x) => [x.lessonId, x]));

    const lessonStats = lessons.map((l) => {
      const q = quizBy.get(l.id);
      const x = exBy.get(l.id);
      const completed = Number(l.completed);
      return {
        lessonId: l.id,
        title: l.title,
        section: l.section,
        started: Number(l.started),
        completed,
        completionRate: rate(completed, students),
        abandoned: Number(l.abandoned),
        quiz: q ? {
          attempts: Number(q.attempts),
          takers: Number(q.takers),
          passRate: rate(Number(q.passers), Number(q.takers)),
          avgScore: q.avgScore === null ? null : Math.round(Number(q.avgScore)),
          passScore: Number(q.passScore),
        } : null,
        exercise: x ? {
          submissions: Number(x.submissions),
          tried: Number(x.tried),
          solveRate: rate(Number(x.solved), Number(x.tried)),
          // Điểm trung bình (theo số test đúng) — lấy bài tốt nhất của mỗi người
          avgScore: x.avgBest === null ? null : Math.round(Number(x.avgBest) * 100),
        } : null,
      };
    });

    // Phễu: mức giảm số người hoàn thành so với bài liền trước
    let dropOff = null;
    for (let i = 1; i < lessonStats.length; i += 1) {
      const drop = lessonStats[i - 1].completed - lessonStats[i].completed;
      if (drop > 0 && (!dropOff || drop > dropOff.drop)) {
        dropOff = { lessonId: lessonStats[i].lessonId, title: lessonStats[i].title, previousTitle: lessonStats[i - 1].title, drop };
      }
    }

    // Câu quiz hay sai: tập đáp án chọn ≠ tập đáp án đúng (bỏ trống = sai)
    const [answers] = await pool.query(
      `SELECT qq.id AS questionId, qq.question, l.id AS lessonId, l.title AS lessonTitle,
              COALESCE((SELECT GROUP_CONCAT(x.option_id ORDER BY x.option_id) FROM quiz_attempt_answers x
                        WHERE x.attempt_id = a.id AND x.question_id = qq.id), '') AS chosen,
              COALESCE((SELECT GROUP_CONCAT(o.id ORDER BY o.id) FROM quiz_options o
                        WHERE o.question_id = qq.id AND o.is_correct = 1), '') AS correct
       FROM quiz_attempts a
       JOIN quizzes q ON q.id = a.quiz_id
       JOIN lessons l ON l.id = q.lesson_id AND l.hidden_at IS NULL
       JOIN quiz_questions qq ON qq.quiz_id = q.id
       WHERE l.course_id = ? AND a.user_id IN (SELECT user_id FROM enrollments WHERE course_id = ?)`,
      [courseId, courseId],
    );
    const byQuestion = new Map();
    for (const a of answers) {
      const s = byQuestion.get(a.questionId) ?? { questionId: a.questionId, question: a.question, lessonId: a.lessonId, lessonTitle: a.lessonTitle, answered: 0, wrong: 0 };
      s.answered += 1;
      if (a.chosen !== a.correct) s.wrong += 1;
      byQuestion.set(a.questionId, s);
    }
    const hard = [...byQuestion.values()].filter((q) => q.wrong > 0)
      .map((q) => ({ ...q, wrongRate: rate(q.wrong, q.answered) }))
      .sort((a, b) => b.wrongRate - a.wrongRate || b.wrong - a.wrong)
      .slice(0, 8);
    if (hard.length) {
      // Phương án SAI được chọn nhiều nhất cho từng câu → hiểu lầm phổ biến
      const [opts] = await pool.query(
        `SELECT x.question_id AS questionId, o.option_text AS text, COUNT(*) AS n
         FROM quiz_attempt_answers x
         JOIN quiz_options o ON o.id = x.option_id AND o.is_correct = 0
         JOIN quiz_attempts a ON a.id = x.attempt_id
         WHERE x.question_id IN (?) AND a.user_id IN (SELECT user_id FROM enrollments WHERE course_id = ?)
         GROUP BY x.question_id, o.id
         ORDER BY n DESC`,
        [hard.map((h) => h.questionId), courseId],
      );
      for (const h of hard) {
        const top = opts.find((o) => o.questionId === h.questionId);
        h.commonWrongAnswer = top ? { text: top.text, count: Number(top.n) } : null;
      }
    }

    const abandoned = lessonStats.filter((l) => l.abandoned > 0)
      .sort((a, b) => b.abandoned - a.abandoned).slice(0, 5)
      .map(({ lessonId, title, abandoned: n, started }) => ({ lessonId, title, abandoned: n, started }));

    return res.json({
      course,
      staleDays: STALE_DAYS,
      overview: {
        students,
        active7d: Number(ov.active7d),
        avgProgress: Math.round(Number(ov.avgProgress)),
        completed: Number(ov.completed),
        completionRate: rate(Number(ov.completed), students),
      },
      lessons: lessonStats,
      dropOff,
      hardQuestions: hard,
      abandoned,
    });
  } catch (err) {
    console.error('[analytics/course]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { courseAnalytics };
