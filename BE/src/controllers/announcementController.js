const pool = require('../config/db');
const { clip } = require('../services/notify');
const { delayMinutes } = require('../jobs/announceLessons');

const MAX_TITLE   = 150;
const MAX_CONTENT = 5000;
const MAX_PER_DAY = 3;   // mỗi khóa — học viên đã trả tiền, không nên bị dội tin
const PAGE_SIZE   = 20;

const linkOf = (id) => `/me/announcements?id=${id}`;

/* ── POST /api/instructor/courses/:id/announcements ───────────── */
async function createAnnouncement(req, res) {
  const { courseId, status } = req.course; // requireOwnership('course')
  const title   = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
  if (!title)   return res.status(400).json({ message: 'Vui lòng nhập tiêu đề' });
  if (!content) return res.status(400).json({ message: 'Vui lòng nhập nội dung' });
  if (title.length > MAX_TITLE)     return res.status(400).json({ message: `Tiêu đề tối đa ${MAX_TITLE} ký tự` });
  if (content.length > MAX_CONTENT) return res.status(400).json({ message: `Nội dung tối đa ${MAX_CONTENT} ký tự` });
  if (!['PUBLISHED', 'ARCHIVED'].includes(status)) {
    return res.status(409).json({ message: 'Khóa học chưa được xuất bản nên chưa gửi thông báo được' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Khóa dòng khóa học: bấm gửi 2 lần cùng lúc không vượt được giới hạn
    const [[course]] = await conn.query('SELECT title FROM courses WHERE id = ? FOR UPDATE', [courseId]);
    const [[{ recent }]] = await conn.query(
      'SELECT COUNT(*) AS recent FROM course_announcements WHERE course_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)',
      [courseId],
    );
    if (recent >= MAX_PER_DAY) {
      await conn.rollback();
      return res.status(429).json({ message: `Mỗi khóa gửi tối đa ${MAX_PER_DAY} thông báo trong 24 giờ` });
    }

    const [created] = await conn.query(
      'INSERT INTO course_announcements (course_id, author_id, title, content) VALUES (?, ?, ?, ?)',
      [courseId, req.user.id, title, content],
    );
    const [sent] = await conn.query(
      `INSERT INTO notifications (user_id, type, title, body, link)
       SELECT e.user_id, 'course_announcement', ?, ?, ?
       FROM enrollments e JOIN users u ON u.id = e.user_id AND u.status = 'ACTIVE'
       WHERE e.course_id = ? AND e.user_id <> ?`,
      [title, `${clip(course.title, 120)} · ${clip(content, 200)}`, linkOf(created.insertId), courseId, req.user.id],
    );
    if (!sent.affectedRows) {
      await conn.rollback();
      return res.status(409).json({ message: 'Khóa học chưa có học viên nào để gửi' });
    }
    await conn.query('UPDATE course_announcements SET recipient_count = ? WHERE id = ?', [sent.affectedRows, created.insertId]);
    await conn.commit();
    return res.status(201).json({ id: created.insertId, recipients: sent.affectedRows });
  } catch (err) {
    await conn.rollback();
    console.error('[announcements/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally {
    conn.release();
  }
}

/* ── GET /api/instructor/courses/:id/announcements ────────────── */
async function listCourseAnnouncements(req, res) {
  try {
    const [announcements] = await pool.query(
      `SELECT id, title, content, recipient_count AS recipients, created_at AS createdAt
       FROM course_announcements WHERE course_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 50`,
      [req.course.courseId],
    );
    return res.json({ announcements, maxPerDay: MAX_PER_DAY, newLessonDelayMinutes: delayMinutes() });
  } catch (err) {
    console.error('[announcements/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── DELETE /api/instructor/courses/:id/announcements/:announcementId ── */
async function deleteAnnouncement(req, res) {
  const id = parseInt(req.params.announcementId, 10);
  try {
    const [r] = await pool.query(
      'UPDATE course_announcements SET deleted_at = NOW() WHERE id = ? AND course_id = ? AND deleted_at IS NULL',
      [id || 0, req.course.courseId],
    );
    if (!r.affectedRows) return res.status(404).json({ message: 'Không tìm thấy thông báo' });
    // Gỡ luôn ở chuông của học viên: link đã không còn nội dung
    await pool.query("DELETE FROM notifications WHERE type = 'course_announcement' AND link = ?", [linkOf(id)]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[announcements/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/announcements?page=&id= ─────────────────────────── */
// Học viên: tin của các khóa đã ghi danh (mới nhất trước). `id`: chỉ tin đó (mở từ thông báo).
async function myAnnouncements(req, res) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const id   = parseInt(req.query.id, 10) || null;
  const from = `FROM course_announcements a
    JOIN enrollments e ON e.course_id = a.course_id AND e.user_id = ?
    JOIN courses c ON c.id = a.course_id
    LEFT JOIN users u ON u.id = a.author_id
    WHERE a.deleted_at IS NULL ${id ? 'AND a.id = ?' : ''}`;
  const params = id ? [req.user.id, id] : [req.user.id];
  try {
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from}`, params);
    const [announcements] = await pool.query(
      `SELECT a.id, a.title, a.content, a.created_at AS createdAt, c.id AS courseId, c.title AS courseTitle, u.full_name AS authorName
       ${from} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
      [...params, PAGE_SIZE, id ? 0 : (page - 1) * PAGE_SIZE],
    );
    return res.json({ announcements, total: Number(total), page, totalPages: Math.max(1, Math.ceil(Number(total) / PAGE_SIZE)) });
  } catch (err) {
    console.error('[announcements/mine]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { createAnnouncement, listCourseAnnouncements, deleteAnnouncement, myAnnouncements };
