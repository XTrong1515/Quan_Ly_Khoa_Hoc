const pool = require('../config/db');
const { lessonLock } = require('../services/lesson-access');

/**
 * Verifies the requesting user is enrolled in the course that owns the lesson.
 *
 * Sets on req:
 *   req.lessonCourseId  — course_id of the lesson
 *   req.enrollmentId    — enrollment row id (null for staff)
 *
 * Bài xem thử KHÔNG được miễn: người chưa mua chỉ xem thử qua GET /api/lessons/:id/preview (trang khóa học),
 * nên link /learn/... chia sẻ cho người chưa mua không mở được bài nào.
 *
 * Học lần lượt: bài chưa tới lượt trả 403 code LESSON_LOCKED + openLesson (services/lesson-access.js).
 *
 * On 403 the response includes courseSlug so the FE can redirect back to the course page.
 */
function requireEnrollment() {
  return async function (req, res, next) {
    const lessonId = parseInt(req.params.id, 10);
    const userId   = req.user.id;

    if (!lessonId) return res.status(400).json({ message: 'lessonId không hợp lệ' });

    try {
      const [lessonRows] = await pool.query(
        `SELECT l.course_id, l.hidden_at, c.slug AS courseSlug, c.instructor_id
         FROM lessons l
         JOIN courses c ON c.id = l.course_id
         WHERE l.id = ?`,
        [lessonId],
      );

      if (!lessonRows.length) {
        return res.status(404).json({ message: 'Không tìm thấy bài học' });
      }

      const { course_id, hidden_at, courseSlug, instructor_id } = lessonRows[0];

      // Admin và giảng viên sở hữu khóa học được xem nội dung để kiểm tra (không có enrollment)
      const isStaff = req.user.role === 'ADMIN' || (req.user.role === 'INSTRUCTOR' && instructor_id === userId);
      // Bài đã ẩn (xóa mềm): với học viên coi như không còn tồn tại
      if (hidden_at && !isStaff) return res.status(404).json({ message: 'Không tìm thấy bài học' });
      if (isStaff) {
        req.lessonCourseId = course_id;
        req.enrollmentId   = null;
        req.staffView      = isStaff;
        return next();
      }

      const [enrollRows] = await pool.query(
        'SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? LIMIT 1',
        [userId, course_id],
      );

      if (!enrollRows.length) {
        return res.status(403).json({
          message: 'Bạn chưa đăng ký khóa học này',
          courseSlug,
        });
      }

      const lock = await lessonLock({ enrollmentId: enrollRows[0].id, courseId: course_id, lessonId });
      if (lock) return res.status(403).json({ ...lock, courseSlug });

      req.lessonCourseId = course_id;
      req.enrollmentId   = enrollRows[0].id;
      next();
    } catch (err) {
      console.error('[requireEnrollment]', err);
      return res.status(500).json({ message: 'Lỗi máy chủ' });
    }
  };
}

module.exports = { requireEnrollment };
