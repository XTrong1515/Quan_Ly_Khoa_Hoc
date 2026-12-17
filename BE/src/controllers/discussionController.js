const pool = require('../config/db');
const {
  COMMENT_COLUMNS, COMMENT_FROM, INBOX_STATUS, formatComment, withReplies, notifyNewComment, countInbox, listInbox,
} = require('../services/discussions');

const MAX_CONTENT = 2000;
const PAGE_SIZE   = 20;

/* ── GET /api/lessons/:id/discussions?page=&focus= ─────────────── */
// Bình luận gốc mới nhất trước, kèm câu trả lời. `focus` (mở từ thông báo): chuỗi đó luôn nằm đầu trang 1.
async function listDiscussions(req, res) {
  const lessonId = parseInt(req.params.id, 10);
  const page     = Math.max(1, parseInt(req.query.page, 10) || 1);
  const focusId  = parseInt(req.query.focus, 10) || null;
  const offset   = (page - 1) * PAGE_SIZE;

  try {
    const [tops] = await pool.query(
      `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM}
       WHERE d.lesson_id = ? AND d.parent_id IS NULL
       ORDER BY d.created_at DESC, d.id DESC
       LIMIT ? OFFSET ?`,
      [lessonId, PAGE_SIZE, offset],
    );
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM lesson_discussions WHERE lesson_id = ? AND parent_id IS NULL',
      [lessonId],
    );
    const hasMore = offset + tops.length < Number(total);

    if (focusId && page === 1) {
      const at = tops.findIndex((t) => t.id === focusId);
      if (at >= 0) {
        tops.unshift(...tops.splice(at, 1));
      } else {
        const [[focused]] = await pool.query(
          `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} WHERE d.id = ? AND d.lesson_id = ? AND d.parent_id IS NULL`,
          [focusId, lessonId],
        );
        if (focused) tops.unshift(focused);
      }
    }

    return res.json({ discussions: await withReplies(tops), total: Number(total), page, hasMore });
  } catch (err) {
    console.error('[discussions/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── POST /api/lessons/:id/discussions ────────────────────────── */
async function createDiscussion(req, res) {
  const lessonId = parseInt(req.params.id, 10);
  const userId   = req.user.id;
  const { content, parentId = null } = req.body;

  if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ message: 'Nội dung không được để trống' });
  if (content.length > MAX_CONTENT) return res.status(400).json({ message: `Bình luận tối đa ${MAX_CONTENT} ký tự` });

  try {
    // Validate parentId belongs to the same lesson
    let reopen = false;
    if (parentId) {
      const [[parent]] = await pool.query(
        'SELECT id, user_id, resolved_at FROM lesson_discussions WHERE id = ? AND lesson_id = ? AND parent_id IS NULL LIMIT 1',
        [parentId, lessonId],
      );
      if (!parent) return res.status(400).json({ message: 'Comment cha không hợp lệ' });
      reopen = !!parent.resolved_at && parent.user_id === userId;
    }

    const [result] = await pool.query(
      'INSERT INTO lesson_discussions (lesson_id, user_id, parent_id, content) VALUES (?, ?, ?, ?)',
      [lessonId, userId, parentId || null, content.trim()],
    );

    // Người hỏi nhắn thêm sau khi đã đánh dấu giải đáp = vẫn còn vướng → đưa lại vào hộp thư của giảng viên
    if (reopen) {
      await pool.query('UPDATE lesson_discussions SET resolved_at = NULL, updated_at = updated_at WHERE id = ?', [parentId]);
    }

    const [[row]] = await pool.query(
      `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} WHERE d.id = ?`,
      [result.insertId],
    );
    await notifyNewComment({ commentId: result.insertId, threadId: parentId ? Number(parentId) : result.insertId });

    return res.status(201).json({ discussion: { ...formatComment(row), replies: [] } });
  } catch (err) {
    console.error('[discussions/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── PUT /api/discussions/:id ─────────────────────────────────── */
async function updateDiscussion(req, res) {
  const discussionId = parseInt(req.params.id, 10);
  const userId       = req.user.id;
  const { content }  = req.body;

  if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ message: 'Nội dung không được để trống' });
  if (content.length > MAX_CONTENT) return res.status(400).json({ message: `Bình luận tối đa ${MAX_CONTENT} ký tự` });

  try {
    const [[row]] = await pool.query(
      'SELECT user_id FROM lesson_discussions WHERE id = ? LIMIT 1',
      [discussionId],
    );
    if (!row) return res.status(404).json({ message: 'Không tìm thấy bình luận' });
    if (row.user_id !== userId) return res.status(403).json({ message: 'Không có quyền sửa bình luận này' });

    await pool.query('UPDATE lesson_discussions SET content = ? WHERE id = ?', [content.trim(), discussionId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[discussions/update]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── DELETE /api/discussions/:id ─────────────────────────────── */
async function deleteDiscussion(req, res) {
  const discussionId = parseInt(req.params.id, 10);
  const userId       = req.user.id;
  const isAdmin      = req.user.role === 'ADMIN';

  try {
    const [[row]] = await pool.query(
      `SELECT d.user_id, c.instructor_id
       FROM lesson_discussions d
       JOIN lessons l ON l.id = d.lesson_id
       JOIN courses c ON c.id = l.course_id
       WHERE d.id = ? LIMIT 1`,
      [discussionId],
    );
    if (!row) return res.status(404).json({ message: 'Không tìm thấy bình luận' });
    // Giảng viên sở hữu khóa được gỡ bình luận trong khóa của mình
    const isCourseOwner = req.user.role === 'INSTRUCTOR' && row.instructor_id === userId;
    if (!isAdmin && !isCourseOwner && row.user_id !== userId) {
      return res.status(403).json({ message: 'Không có quyền xóa bình luận này' });
    }

    await pool.query('DELETE FROM lesson_discussions WHERE id = ?', [discussionId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[discussions/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── PUT /api/discussions/:id/resolved { resolved } ───────────── */
// Người hỏi, giảng viên của khóa hoặc admin chốt / mở lại câu hỏi. Chỉ áp dụng cho bình luận gốc.
async function setResolved(req, res) {
  const id = parseInt(req.params.id, 10);
  const { resolved } = req.body;
  if (typeof resolved !== 'boolean') return res.status(400).json({ message: 'Thiếu trạng thái giải đáp' });

  try {
    const [[row]] = await pool.query(
      `SELECT d.user_id, c.instructor_id
       FROM lesson_discussions d
       JOIN lessons l ON l.id = d.lesson_id
       JOIN courses c ON c.id = l.course_id
       WHERE d.id = ? AND d.parent_id IS NULL LIMIT 1`,
      [id],
    );
    if (!row) return res.status(404).json({ message: 'Không tìm thấy câu hỏi' });
    const isCourseOwner = req.user.role === 'INSTRUCTOR' && row.instructor_id === req.user.id;
    if (req.user.role !== 'ADMIN' && !isCourseOwner && row.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Chỉ người hỏi hoặc giảng viên mới đánh dấu được câu hỏi này' });
    }

    // Giữ updated_at: đánh dấu giải đáp không phải là sửa nội dung
    await pool.query(
      `UPDATE lesson_discussions SET resolved_at = ${resolved ? 'COALESCE(resolved_at, NOW())' : 'NULL'}, updated_at = updated_at WHERE id = ?`,
      [id],
    );
    return res.json({ ok: true, resolved });
  } catch (err) {
    console.error('[discussions/resolved]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/instructor/questions?status=&courseId=&thread=&page= ── */
async function instructorQuestions(req, res) {
  const status   = INBOX_STATUS[req.query.status] ? req.query.status : 'all';
  const courseId = parseInt(req.query.courseId, 10) || null;
  const threadId = parseInt(req.query.thread, 10) || null;
  const page     = Math.max(1, parseInt(req.query.page, 10) || 1);

  try {
    const [counts, questions] = await Promise.all([
      countInbox(req.user.id, courseId),
      listInbox(req.user.id, { status, courseId, threadId, limit: PAGE_SIZE, offset: threadId ? 0 : (page - 1) * PAGE_SIZE }),
    ]);
    const total = threadId ? questions.length
      : status === 'all' ? counts.open + counts.answered + counts.resolved : counts[status];
    return res.json({ questions, counts, page, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) });
  } catch (err) {
    console.error('[instructor/questions]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/instructor/questions/summary ────────────────────── */
async function instructorQuestionSummary(req, res) {
  try {
    return res.json(await countInbox(req.user.id));
  } catch (err) {
    console.error('[instructor/questions/summary]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = {
  listDiscussions, createDiscussion, updateDiscussion, deleteDiscussion, setResolved,
  instructorQuestions, instructorQuestionSummary,
};
