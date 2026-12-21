const pool = require('../config/db');
const { clip, notifyLatest } = require('../services/notify');

const MAX_REPLY = 1000;
const PAGE_SIZE = 20;

const validRating = (rating) => Number.isInteger(Number(rating)) && Number(rating) >= 1 && Number(rating) <= 5;

/* ── POST /api/courses/:id/reviews ──────────────────────────── */
async function upsertCourseReview(req, res) {
  const userId  = req.user.id;
  const courseId = parseInt(req.params.id, 10);
  const { rating, comment } = req.body;

  if (!validRating(rating)) {
    return res.status(400).json({ message: 'Rating phải từ 1 đến 5 sao' });
  }
  // Chỉ nhận chuỗi: object gửi lên sẽ bị mysql2 diễn giải thành "cột = giá trị" thay vì nội dung nhận xét
  if (comment !== undefined && comment !== null && typeof comment !== 'string') {
    return res.status(400).json({ message: 'Nhận xét phải là văn bản' });
  }
  if (comment && comment.length > 1000) {
    return res.status(400).json({ message: 'Nhận xét tối đa 1000 ký tự' });
  }

  try {
    const [enrollRows] = await pool.query(
      `SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? LIMIT 1`,
      [userId, courseId],
    );
    if (!enrollRows.length) {
      return res.status(403).json({ message: 'Chỉ học viên đã đăng ký mới có thể đánh giá' });
    }

    const [[before]] = await pool.query('SELECT rating, comment FROM reviews WHERE user_id = ? AND course_id = ?', [userId, courseId]);

    await pool.query(
      `INSERT INTO reviews (user_id, course_id, rating, comment)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         rating  = VALUES(rating),
         comment = VALUES(comment)`,
      [userId, courseId, rating, comment ?? null],
    );

    // Recalculate course rating
    await pool.query(
      `UPDATE courses
       SET rating       = COALESCE((SELECT ROUND(AVG(rating), 2) FROM reviews WHERE course_id = ? AND status = 'VISIBLE'), 0),
           review_count = (SELECT COUNT(*)             FROM reviews WHERE course_id = ? AND status = 'VISIBLE')
       WHERE id = ?`,
      [courseId, courseId, courseId],
    );

    // Bấm lưu lại mà không đổi gì thì không làm phiền giảng viên
    const changed = !before || Number(before.rating) !== Number(rating) || (before.comment ?? '') !== (comment ?? '');
    if (changed) await notifyInstructor(userId, courseId, !before);

    return res.json({ ok: true });
  } catch (err) {
    console.error('[reviews/upsert]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/** Báo giảng viên có đánh giá mới / vừa sửa. Không ném lỗi: đánh giá đã lưu rồi. */
async function notifyInstructor(userId, courseId, isNew) {
  try {
    const [[r]] = await pool.query(
      `SELECT r.id, r.rating, r.comment, r.status, u.full_name AS userName, c.title, c.instructor_id, owner.role AS ownerRole
       FROM reviews r JOIN users u ON u.id = r.user_id JOIN courses c ON c.id = r.course_id
       LEFT JOIN users owner ON owner.id = c.instructor_id
       WHERE r.user_id = ? AND r.course_id = ?`,
      [userId, courseId],
    );
    if (!r || r.ownerRole !== 'INSTRUCTOR' || r.status !== 'VISIBLE') return;
    await notifyLatest(r.instructor_id, {
      type:  'review_received',
      title: `${clip(r.userName, 80) || 'Một học viên'} ${isNew ? 'đánh giá' : 'sửa đánh giá thành'} ${r.rating} sao`,
      body:  [clip(r.title, 120), clip(r.comment, 160)].filter(Boolean).join(' · '),
      link:  `/instructor/reviews?review=${r.id}`,
    });
  } catch (err) {
    console.error('[reviews/notify]', err);
  }
}

/* ── DELETE /api/courses/:id/reviews/me ─────────────────────── */
async function deleteCourseReview(req, res) {
  const userId  = req.user.id;
  const courseId = parseInt(req.params.id, 10);

  try {
    // Đánh giá đã bị ẩn không tự xóa được: nếu không, xóa rồi đăng lại là lách được kiểm duyệt
    const [[existing]] = await pool.query('SELECT status FROM reviews WHERE user_id = ? AND course_id = ?', [userId, courseId]);
    if (existing?.status === 'HIDDEN') {
      return res.status(409).json({ message: 'Đánh giá này đã bị quản trị viên ẩn nên không thể xóa' });
    }

    await pool.query(
      `DELETE FROM reviews WHERE user_id = ? AND course_id = ?`,
      [userId, courseId],
    );

    await pool.query(
      `UPDATE courses
       SET rating       = COALESCE((SELECT ROUND(AVG(rating), 2) FROM reviews WHERE course_id = ? AND status = 'VISIBLE'), 0),
           review_count = (SELECT COUNT(*) FROM reviews WHERE course_id = ? AND status = 'VISIBLE')
       WHERE id = ?`,
      [courseId, courseId, courseId],
    );

    return res.json({ ok: true });
  } catch (err) {
    console.error('[reviews/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/courses/:id/reviews/me ─────────────────────────── */
async function myReview(req, res) {
  const userId  = req.user.id;
  const courseId = parseInt(req.params.id, 10);

  try {
    const [rows] = await pool.query(
      // status: người viết cần biết đánh giá của mình đang bị ẩn (người khác không thấy)
      `SELECT id, rating, comment, status, created_at, instructor_reply AS reply, replied_at AS repliedAt
       FROM reviews WHERE user_id = ? AND course_id = ? LIMIT 1`,
      [userId, courseId],
    );
    return res.json({ review: rows[0] ?? null });
  } catch (err) {
    console.error('[reviews/me]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── POST /api/site-reviews ──────────────────────────────────── */
async function createSiteReview(req, res) {
  const userId = req.user.id;
  const { rating, comment } = req.body;

  if (!validRating(rating)) {
    return res.status(400).json({ message: 'Rating phải từ 1 đến 5 sao' });
  }
  if (comment && String(comment).length > 1000) {
    return res.status(400).json({ message: 'Nhận xét tối đa 1000 ký tự' });
  }

  try {
    await pool.query(
      `INSERT INTO site_reviews (user_id, rating, comment) VALUES (?, ?, ?)`,
      [userId, rating, comment ?? null],
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error('[site-reviews/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/instructor/reviews?status=unreplied|replied&courseId=&review=&page= ── */
// Chỉ đánh giá đang hiển thị của các khóa mình sở hữu (đánh giá bị admin ẩn thì không trả lời công khai được).
async function instructorReviews(req, res) {
  const status   = ['unreplied', 'replied'].includes(req.query.status) ? req.query.status : 'all';
  const courseId = parseInt(req.query.courseId, 10) || null;
  const reviewId = parseInt(req.query.review, 10) || null;
  const page     = Math.max(1, parseInt(req.query.page, 10) || 1);
  const from = `FROM reviews r JOIN courses c ON c.id = r.course_id JOIN users u ON u.id = r.user_id
    WHERE c.instructor_id = ? AND r.status = 'VISIBLE' ${courseId ? 'AND c.id = ?' : ''}`;
  const params = courseId ? [req.user.id, courseId] : [req.user.id];
  const filter = reviewId ? 'AND r.id = ?' : { unreplied: 'AND r.instructor_reply IS NULL', replied: 'AND r.instructor_reply IS NOT NULL', all: '' }[status];
  try {
    const [[c]] = await pool.query(
      `SELECT COUNT(*) AS total, COALESCE(SUM(r.instructor_reply IS NULL), 0) AS unreplied ${from}`, params,
    );
    const counts = { unreplied: Number(c.unreplied), replied: Number(c.total) - Number(c.unreplied) };
    const [reviews] = await pool.query(
      `SELECT r.id, r.rating, r.comment, r.created_at AS createdAt, r.instructor_reply AS reply, r.replied_at AS repliedAt,
              u.full_name AS userName, u.avatar_url AS userAvatar, c.id AS courseId, c.title AS courseTitle
       ${from} ${filter} ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
      [...params, ...(reviewId ? [reviewId] : []), PAGE_SIZE, reviewId ? 0 : (page - 1) * PAGE_SIZE],
    );
    const total = reviewId ? reviews.length : status === 'all' ? Number(c.total) : counts[status];
    return res.json({ reviews, counts, page, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) });
  } catch (err) {
    console.error('[instructor/reviews]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

const OWN_REVIEW = `SELECT r.id, r.user_id, r.instructor_reply, c.title, c.slug, c.status AS courseStatus
  FROM reviews r JOIN courses c ON c.id = r.course_id
  WHERE r.id = ? AND r.status = 'VISIBLE' AND c.instructor_id = ?`;

/* ── PUT /api/instructor/reviews/:id/reply { reply } ──────────── */
async function replyReview(req, res) {
  const id = parseInt(req.params.id, 10) || 0;
  const reply = typeof req.body.reply === 'string' ? req.body.reply.trim() : '';
  if (!reply) return res.status(400).json({ message: 'Vui lòng nhập câu trả lời' });
  if (reply.length > MAX_REPLY) return res.status(400).json({ message: `Câu trả lời tối đa ${MAX_REPLY} ký tự` });
  try {
    const [[review]] = await pool.query(OWN_REVIEW, [id, req.user.id]);
    if (!review) return res.status(404).json({ message: 'Không tìm thấy đánh giá' });
    await pool.query(
      'UPDATE reviews SET instructor_reply = ?, replied_at = COALESCE(replied_at, NOW()) WHERE id = ?', [reply, id],
    );
    // Sửa câu trả lời thì không báo lại; khóa ngừng bán không còn trang công khai để mở
    if (!review.instructor_reply) {
      await notifyLatest(review.user_id, {
        type:  'review_reply',
        title: 'Giảng viên đã trả lời đánh giá của bạn',
        body:  `${clip(review.title, 120)} · ${clip(reply, 160)}`,
        link:  review.courseStatus === 'PUBLISHED' ? `/courses/${review.slug}?tab=reviews` : null,
      });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('[reviews/reply]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── DELETE /api/instructor/reviews/:id/reply ─────────────────── */
async function deleteReply(req, res) {
  const id = parseInt(req.params.id, 10) || 0;
  try {
    const [[review]] = await pool.query(OWN_REVIEW, [id, req.user.id]);
    if (!review?.instructor_reply) return res.status(404).json({ message: 'Không tìm thấy câu trả lời' });
    await pool.query('UPDATE reviews SET instructor_reply = NULL, replied_at = NULL WHERE id = ?', [id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[reviews/reply-delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = {
  upsertCourseReview, deleteCourseReview, myReview, createSiteReview, instructorReviews, replyReview, deleteReply,
};
