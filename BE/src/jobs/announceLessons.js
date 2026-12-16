const pool = require('../config/db');
const { clip } = require('../services/notify');

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 phút

/** Chờ bao lâu từ lúc tạo bài mới báo: giảng viên kịp soạn nốt, và nhiều bài đăng liền nhau gộp thành một tin. */
const delayMinutes = () => {
  const n = Number(process.env.NEW_LESSON_NOTIFY_MINUTES);
  return process.env.NEW_LESSON_NOTIFY_MINUTES && Number.isFinite(n) && n >= 0 ? n : 30;
};

// Bài "mở ra học được": video (nếu có) đã mã hóa xong, và có ít nhất một phần nội dung
const READY = `
  c.status = 'PUBLISHED' AND l.hidden_at IS NULL AND l.announced_at IS NULL
  AND l.created_at <= DATE_SUB(NOW(), INTERVAL ? MINUTE)
  AND (l.video_key IS NULL OR l.hls_status = 'READY')
  AND (l.video_key IS NOT NULL OR TRIM(COALESCE(l.content, '')) <> ''
       OR l.attachment_key IS NOT NULL OR l.attachment_url IS NOT NULL
       OR EXISTS (SELECT 1 FROM quizzes q JOIN quiz_questions qq ON qq.quiz_id = q.id WHERE q.lesson_id = l.id)
       OR EXISTS (SELECT 1 FROM coding_exercises e WHERE e.lesson_id = l.id))`;

/** Báo các bài mới của một khóa. Đánh dấu + tạo thông báo trong cùng transaction nên không báo trùng, không sót. */
async function announceCourse(courseId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [lessons] = await conn.query(
      `SELECT l.id, l.title, c.title AS courseTitle
       FROM lessons l JOIN courses c ON c.id = l.course_id
       WHERE l.course_id = ? AND ${READY}
       ORDER BY l.order_index, l.id FOR UPDATE OF l SKIP LOCKED`,
      [courseId, delayMinutes()],
    );
    if (!lessons.length) { await conn.rollback(); return 0; }
    const ids = lessons.map((l) => l.id);
    await conn.query('UPDATE lessons SET announced_at = NOW() WHERE id IN (?)', [ids]);

    // Chỉ người ghi danh TRƯỚC khi bài được tạo: ai mua sau thì bài đó không phải là "mới" với họ
    const [pairs] = await conn.query(
      `SELECT e.user_id AS userId, l.id AS lessonId
       FROM lessons l
       JOIN enrollments e ON e.course_id = l.course_id AND e.enrolled_at < l.created_at
       JOIN users u ON u.id = e.user_id AND u.status = 'ACTIVE'
       WHERE l.id IN (?)`,
      [ids],
    );
    const perUser = new Map();
    for (const { userId, lessonId } of pairs) {
      if (!perUser.has(userId)) perUser.set(userId, new Set());
      perUser.get(userId).add(lessonId);
    }
    const courseTitle = clip(lessons[0].courseTitle, 120);
    const rows = [...perUser].map(([userId, set]) => {
      const mine = lessons.filter((l) => set.has(l.id));
      return [
        userId, 'course_new_lesson',
        mine.length === 1 ? 'Khóa học của bạn có bài mới' : `Khóa học của bạn có ${mine.length} bài mới`,
        `${courseTitle} · ${clip(mine.map((l) => l.title).join(', '), 200)}`,
        `/learn/${courseId}/${mine[0].id}`,
      ];
    });
    if (rows.length) await conn.query('INSERT INTO notifications (user_id, type, title, body, link) VALUES ?', [rows]);
    await conn.commit();
    return rows.length;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function announceNewLessons() {
  try {
    const [courses] = await pool.query(
      `SELECT DISTINCT l.course_id AS id FROM lessons l JOIN courses c ON c.id = l.course_id WHERE ${READY}`,
      [delayMinutes()],
    );
    for (const { id } of courses) {
      const sent = await announceCourse(id);
      if (sent) console.log(`[lessons/announce] course ${id}: notified ${sent} learner(s)`);
    }
  } catch (err) {
    console.error('[lessons/announce]', err);
  }
}

function startAnnounceLessonsJob() {
  announceNewLessons();
  const timer = setInterval(announceNewLessons, CHECK_INTERVAL_MS);
  timer.unref?.();
}

module.exports = { startAnnounceLessonsJob, announceNewLessons, delayMinutes };
