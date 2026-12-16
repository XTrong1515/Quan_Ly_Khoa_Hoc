const pool = require('../config/db');
const { createNotification } = require('../controllers/notificationController');

/*
 * Hỏi đáp trong bài học — phần dùng chung cho trang học và hộp thư câu hỏi của giảng viên.
 * "Staff" của một chuỗi thảo luận = giảng viên sở hữu khóa, hoặc quản trị viên.
 */
const STAFF = (user) => `(${user}.id = c.instructor_id OR ${user}.role = 'ADMIN')`;

const COMMENT_COLUMNS = `
  d.id, d.parent_id, d.content, d.created_at, d.updated_at, d.resolved_at,
  u.id AS userId, u.full_name AS userName, u.avatar_url AS userAvatar,
  CASE WHEN u.id = c.instructor_id THEN 'instructor' WHEN u.role = 'ADMIN' THEN 'admin' END AS authorRole`;

const COMMENT_FROM = `
  FROM lesson_discussions d
  JOIN users u   ON u.id = d.user_id
  JOIN lessons l ON l.id = d.lesson_id
  JOIN courses c ON c.id = l.course_id`;

function formatComment(row) {
  return {
    id:         row.id,
    parentId:   row.parent_id ?? null,
    content:    row.content,
    createdAt:  row.created_at,
    updatedAt:  row.updated_at,
    resolvedAt: row.resolved_at ?? null,
    author: {
      id:     row.userId,
      name:   row.userName,
      avatar: row.userAvatar ?? null,
      role:   row.authorRole ?? null, // 'instructor' | 'admin' | null (học viên)
    },
  };
}

/** Gắn câu trả lời vào từng bình luận gốc (1 truy vấn cho cả trang). */
async function withReplies(tops) {
  if (!tops.length) return [];
  const [replies] = await pool.query(
    `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} WHERE d.parent_id IN (?) ORDER BY d.created_at ASC, d.id ASC`,
    [tops.map((t) => t.id)],
  );
  const byParent = new Map();
  for (const r of replies) {
    if (!byParent.has(r.parent_id)) byParent.set(r.parent_id, []);
    byParent.get(r.parent_id).push(formatComment(r));
  }
  return tops.map((t) => ({ ...formatComment(t), replies: byParent.get(t.id) ?? [] }));
}

/* ── Thông báo ────────────────────────────────────────────────── */

const clip = (text, max) => {
  const flat = String(text ?? '').replace(/```[a-z]*\n?|`/gi, ' ').replace(/\s+/g, ' ').trim(); // bỏ ký hiệu code
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/** Cùng một chuỗi có tin mới khi thông báo cũ chưa đọc → thay bằng tin mới nhất, không dồn cả chục dòng ở chuông. */
async function notifyThread(userId, { type, title, body, link }) {
  try {
    await pool.query(
      'DELETE FROM notifications WHERE user_id = ? AND type = ? AND link = ? AND is_read = FALSE',
      [userId, type, link],
    );
  } catch (err) {
    console.error('[discussions/notify]', err);
  }
  await createNotification(userId, { type, title, body, link });
}

/**
 * Báo cho người liên quan khi có bình luận mới. Không bao giờ ném lỗi (bình luận đã lưu rồi).
 *  - Giảng viên của khóa: mọi câu hỏi / trả lời không phải của chính mình
 *  - Người đặt câu hỏi: mọi câu trả lời của người khác
 *  - Học viên khác từng tham gia chuỗi: chỉ khi giảng viên / quản trị viên trả lời
 */
async function notifyNewComment({ commentId, threadId }) {
  try {
    const [[c]] = await pool.query(
      `SELECT d.user_id AS authorId, u.full_name AS authorName, ${STAFF('u')} AS byStaff, u.id = c.instructor_id AS byInstructor,
              d.content, l.id AS lessonId, l.title AS lessonTitle, l.hidden_at AS hiddenAt, c.id AS courseId,
              c.instructor_id AS instructorId, owner.role AS ownerRole, top.user_id AS askerId
       ${COMMENT_FROM}
       JOIN lesson_discussions top ON top.id = ?
       LEFT JOIN users owner ON owner.id = c.instructor_id
       WHERE d.id = ?`,
      [threadId, commentId],
    );
    if (!c) return;

    const isReply    = commentId !== threadId;
    const name       = clip(c.authorName, 80) || 'Một học viên';
    const body       = `${clip(c.lessonTitle, 80)} · ${clip(c.content, 160)}`;
    const lessonLink = `/learn/${c.courseId}/${c.lessonId}?discussion=${threadId}`;
    const jobs = [];

    if (c.instructorId && c.instructorId !== c.authorId) {
      jobs.push([c.instructorId, {
        type:  isReply ? 'discussion_reply' : 'discussion_question',
        title: isReply ? `${name} trả lời trong một thảo luận` : `${name} đặt câu hỏi`,
        body,
        // Chủ khóa là admin thì không vào được khu vực giảng viên → mở thẳng bài học
        link:  c.ownerRole === 'INSTRUCTOR' ? `/instructor/questions?thread=${threadId}` : lessonLink,
      }]);
    }

    // Bài đã ẩn: học viên không mở được nữa → không báo
    if (isReply && !c.hiddenAt) {
      const who = c.byInstructor ? 'Giảng viên' : c.byStaff ? 'Quản trị viên' : name;
      const learners = new Map();
      if (c.byStaff) {
        const [others] = await pool.query('SELECT DISTINCT user_id FROM lesson_discussions WHERE parent_id = ?', [threadId]);
        for (const o of others) learners.set(o.user_id, `${who} đã trả lời thảo luận bạn tham gia`);
      }
      learners.set(c.askerId, `${who} đã trả lời câu hỏi của bạn`);
      learners.delete(c.authorId);
      learners.delete(c.instructorId); // đã báo ở trên
      for (const [userId, title] of learners) {
        jobs.push([userId, { type: 'discussion_reply', title, body, link: lessonLink }]);
      }
    }

    await Promise.all(jobs.map(([userId, n]) => notifyThread(userId, n)));
  } catch (err) {
    console.error('[discussions/notify]', err);
  }
}

/* ── Hộp thư câu hỏi của giảng viên ───────────────────────────── */

// `last` = tin mới nhất của chuỗi. Bỏ các chuỗi do giảng viên tự mở mà chưa học viên nào trả lời.
const INBOX_FROM = `${COMMENT_FROM}
  JOIN lesson_discussions last
    ON last.id = COALESCE((SELECT MAX(x.id) FROM lesson_discussions x WHERE x.parent_id = d.id), d.id)
  JOIN users lu ON lu.id = last.user_id
  WHERE d.parent_id IS NULL AND l.hidden_at IS NULL AND c.instructor_id = ?
    AND NOT (${STAFF('u')} AND ${STAFF('lu')})`;

// open: chưa chốt và tin cuối là của học viên → đang chờ giảng viên
const INBOX_STATUS = {
  open:     `(d.resolved_at IS NULL AND NOT ${STAFF('lu')})`,
  answered: `(d.resolved_at IS NULL AND ${STAFF('lu')})`,
  resolved: '(d.resolved_at IS NOT NULL)',
};

async function countInbox(instructorId, courseId = null) {
  const [[row]] = await pool.query(
    `SELECT COALESCE(SUM(${INBOX_STATUS.open}), 0) AS open, COALESCE(SUM(${INBOX_STATUS.answered}), 0) AS answered,
            COALESCE(SUM(${INBOX_STATUS.resolved}), 0) AS resolved
     ${INBOX_FROM} ${courseId ? 'AND c.id = ?' : ''}`,
    courseId ? [instructorId, courseId] : [instructorId],
  );
  return { open: Number(row.open), answered: Number(row.answered), resolved: Number(row.resolved) };
}

async function listInbox(instructorId, { status, courseId = null, threadId = null, limit, offset }) {
  const where = [];
  const params = [instructorId];
  if (threadId) {
    where.push('AND d.id = ?'); params.push(threadId);
  } else {
    if (courseId) { where.push('AND c.id = ?'); params.push(courseId); }
    if (INBOX_STATUS[status]) where.push(`AND ${INBOX_STATUS[status]}`);
  }
  // Câu đang chờ: ai chờ lâu nhất lên đầu. Các mục khác: mới nhất lên đầu.
  const order = status === 'open' && !threadId ? 'last.id ASC' : 'last.id DESC';
  const [rows] = await pool.query(
    `SELECT ${COMMENT_COLUMNS}, l.id AS lessonId, l.title AS lessonTitle, c.id AS courseId, c.title AS courseTitle,
            last.created_at AS lastAt, ${INBOX_STATUS.open} AS isOpen
     ${INBOX_FROM} ${where.join(' ')} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const threads = await withReplies(rows);
  return threads.map((t, i) => ({
    ...t,
    needsAnswer: !!rows[i].isOpen,
    lastAt: rows[i].lastAt,
    lesson: { id: rows[i].lessonId, title: rows[i].lessonTitle },
    course: { id: rows[i].courseId, title: rows[i].courseTitle },
  }));
}

module.exports = {
  COMMENT_COLUMNS, COMMENT_FROM, INBOX_STATUS, formatComment, withReplies, notifyNewComment, countInbox, listInbox,
};
