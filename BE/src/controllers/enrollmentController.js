const pool = require('../config/db');
const { LESSON_ORDER, SECTION_JOIN } = require('../services/lesson-access');
const { issueCertificates } = require('../services/certificates');

/* ── GET /api/enrollments/me ─────────────────────────────────── */
async function myEnrollments(req, res) {
  const userId = req.user.id;
  const { status } = req.query; // 'in_progress' | 'completed'

  let condition = '';
  if (status === 'completed')  condition = 'AND e.progress_percent = 100';
  else if (status === 'in_progress') condition = 'AND e.progress_percent < 100';

  try {
    // Khóa vừa học xong → cấp chứng nhận ngay khi học viên mở danh sách (lỗi cấp không chặn danh sách)
    await issueCertificates(userId).catch((err) => console.error('[enrollments/me:certificates]', err));
    const [rows] = await pool.query(
      `SELECT
         e.id, e.progress_percent, e.enrolled_at, e.completed_at,
         (SELECT ce.code FROM certificates ce WHERE ce.user_id = e.user_id AND ce.course_id = e.course_id) AS certificateCode,
         c.id AS courseId, c.title, c.slug, c.status, c.thumbnail_url, c.glyph, c.thumb,
         c.instructor_name, c.total_lessons, c.total_duration_minutes,
         (SELECT l.id
          FROM lessons l ${SECTION_JOIN}
          LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.enrollment_id = e.id
          WHERE l.course_id = c.id AND l.hidden_at IS NULL
            AND (lp.is_completed IS NULL OR lp.is_completed = 0)
          ORDER BY ${LESSON_ORDER}
          LIMIT 1
         ) AS nextLessonId,
         -- Khóa đã lưu trữ không còn trang công khai, khóa học xong không còn nextLessonId → mở lại từ bài đầu
         (SELECT l.id
          FROM lessons l ${SECTION_JOIN}
          WHERE l.course_id = c.id AND l.hidden_at IS NULL
          ORDER BY ${LESSON_ORDER}
          LIMIT 1
         ) AS firstLessonId
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       WHERE e.user_id = ? ${condition}
         -- Khóa đã lưu trữ mà không còn bài học nào thì không còn gì để học → ẩn (khóa lưu trữ còn nội dung vẫn hiện cho người đã mua)
         AND NOT (c.status = 'ARCHIVED' AND NOT EXISTS (SELECT 1 FROM lessons l2 WHERE l2.course_id = c.id AND l2.hidden_at IS NULL))
       ORDER BY e.enrolled_at DESC`,
      [userId],
    );

    return res.json({ enrollments: rows });
  } catch (err) {
    console.error('[enrollments/me]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/enrollments/me/course-ids ──────────────────────── */
// Lightweight endpoint used by the cart page to check owned courses
async function myEnrolledCourseIds(req, res) {
  const userId = req.user.id;
  try {
    const [rows] = await pool.query(
      'SELECT course_id AS courseId FROM enrollments WHERE user_id = ?',
      [userId],
    );
    return res.json({ courseIds: rows.map((r) => r.courseId) });
  } catch (err) {
    console.error('[enrollments/me/course-ids]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── POST /api/enrollments ───────────────────────────────────── */
// Direct enrollment for free courses (price = 0) — skips the order/payment flow
async function enrollFree(req, res) {
  const userId   = req.user.id;
  const courseId = parseInt(req.body.courseId, 10);

  if (!courseId || courseId <= 0) {
    return res.status(400).json({ message: 'courseId không hợp lệ' });
  }

  try {
    const [courseRows] = await pool.query(
      "SELECT id, price, instructor_id FROM courses WHERE id = ? AND status = 'PUBLISHED'",
      [courseId],
    );
    if (!courseRows.length) {
      return res.status(404).json({ message: 'Không tìm thấy khóa học' });
    }
    if (parseFloat(courseRows[0].price) > 0) {
      return res.status(400).json({ message: 'Khóa học này không miễn phí. Vui lòng thanh toán để đăng ký.' });
    }
    if (courseRows[0].instructor_id === userId) {
      return res.status(400).json({ message: 'Bạn là giảng viên của khóa học này' });
    }

    // INSERT IGNORE: bấm đúp / 2 request đồng thời không gây lỗi và không tăng số học viên 2 lần
    const [result] = await pool.query(
      'INSERT IGNORE INTO enrollments (user_id, course_id) VALUES (?, ?)',
      [userId, courseId],
    );
    if (!result.affectedRows) {
      const [[existing]] = await pool.query(
        'SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? LIMIT 1',
        [userId, courseId],
      );
      return res.json({ enrollmentId: existing.id, alreadyEnrolled: true });
    }
    await pool.query('UPDATE courses SET student_count = student_count + 1 WHERE id = ?', [courseId]);

    return res.status(201).json({ enrollmentId: result.insertId });
  } catch (err) {
    console.error('[enrollments/enrollFree]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { myEnrollments, myEnrolledCourseIds, enrollFree };
