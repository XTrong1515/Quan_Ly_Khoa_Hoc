const pool = require('../config/db');
const { clip, notifyLatest } = require('../services/notify');

/**
 * Khóa đang bán sửa được mà không phải duyệt lại → báo admin để hậu kiểm. Gắn sau requireOwnership.
 * Chạy khi response đã trả xong và thành công, nên không làm chậm và không làm hỏng thao tác của giảng viên.
 * Mỗi khóa chỉ giữ một thông báo chưa đọc (notifyLatest thay tin cũ cùng link).
 * Bài đang ẩn thì chưa ai thấy: chưa báo, tới lúc hiện mới báo (`always`).
 */
function notifyPublishedChange(what, { always = false } = {}) {
  return (req, res, next) => {
    const { courseId, status, lessonTitle, lessonHidden } = req.course;
    if (status !== 'PUBLISHED' || req.user.role === 'ADMIN' || (lessonHidden && !always)) return next();
    res.on('finish', async () => {
      if (res.statusCode < 200 || res.statusCode >= 300) return;
      try {
        const [[course]] = await pool.query('SELECT title FROM courses WHERE id = ?', [courseId]);
        if (!course) return;
        const [admins] = await pool.query("SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'");
        await Promise.all(admins.map(({ id }) => notifyLatest(id, {
          type: 'published_course_changed',
          title: 'Giảng viên vừa sửa khóa đang bán',
          body: `${clip(course.title, 120)} — ${req.user.email}. Mới nhất: ${what} bài "${clip(lessonTitle, 120)}"`,
          link: `/admin/courses?course=${courseId}`,
        })));
      } catch (err) {
        console.error('[published-change]', err);
      }
    });
    return next();
  };
}

module.exports = { notifyPublishedChange };
