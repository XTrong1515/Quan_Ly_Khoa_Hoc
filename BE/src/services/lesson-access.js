/**
 * Học lần lượt: học viên mở được mọi bài tới bài NGAY SAU bài xa nhất đã hoàn thành; các bài xa hơn bị khóa.
 * Tính theo "bài xa nhất" chứ không đòi mọi bài phía trước đều xong: giảng viên chèn / hiện lại / đổi chỗ một bài
 * ở giữa khóa thì học viên đã học qua đó không bị khóa mất bài đang học (bài mới hiện thành "bị bỏ qua").
 *
 * Khóa ở MÁY CHỦ cho mọi đường vào bài: requireEnrollment (bài, video, tài liệu, bài tập, hỏi đáp), nộp quiz,
 * ghi tiến độ, ngữ cảnh và nguồn trích của trợ lý AI. Admin / giảng viên sở hữu không bị khóa.
 * Tắt bằng SEQUENTIAL_LESSONS=false.
 */
const pool = require('../config/db');

const isEnabled = () => String(process.env.SEQUENTIAL_LESSONS ?? 'true').toLowerCase() !== 'false';

/** Thứ tự học = thứ tự mục lục (bài chưa thuộc phần nào nằm cuối). Dùng với lessons l LEFT JOIN course_sections cs. */
const LESSON_ORDER = 'cs.id IS NULL, cs.order_index, l.order_index, l.id';
const SECTION_JOIN = 'LEFT JOIN course_sections cs ON cs.id = l.section_id AND cs.course_id = l.course_id';

/** Vị trí bài cuối cùng được mở trong danh sách bài đã xếp thứ tự ([{ completed }]). */
function lastOpenIndex(lessons) {
  if (!isEnabled()) return lessons.length - 1;
  return lessons.reduce((last, l, i) => (l.completed ? i : last), -1) + 1;
}

/** Bài đang hiển thị của một lượt ghi danh, theo thứ tự học, kèm đã hoàn thành chưa. */
async function orderedLessons(enrollmentId, courseId) {
  const [rows] = await pool.query(
    `SELECT l.id, l.title, COALESCE(lp.is_completed, 0) AS completed
     FROM lessons l ${SECTION_JOIN}
     LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.enrollment_id = ?
     WHERE l.course_id = ? AND l.hidden_at IS NULL
     ORDER BY ${LESSON_ORDER}`,
    [enrollmentId, courseId],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, completed: !!r.completed }));
}

/** null khi bài đã mở; ngược lại là nội dung trả 403, kèm bài cần học xong để mở tiếp (FE đưa học viên về đó). */
async function lessonLock({ enrollmentId, courseId, lessonId }) {
  if (!isEnabled()) return null;
  const lessons = await orderedLessons(enrollmentId, courseId);
  const last = lastOpenIndex(lessons);
  if (lessons.findIndex((l) => l.id === lessonId) <= last) return null;
  const { id, title } = lessons[last];
  return {
    code: 'LESSON_LOCKED',
    message: `Bài này chưa mở. Học xong bài “${title}” để mở bài tiếp theo.`,
    courseId,
    openLesson: { id, title },
  };
}

/** Các bài đang khóa của một lượt ghi danh, theo thứ tự học: [{ id, title }]. */
async function lockedLessons(enrollmentId, courseId) {
  if (!isEnabled()) return [];
  const lessons = await orderedLessons(enrollmentId, courseId);
  return lessons.slice(lastOpenIndex(lessons) + 1).map(({ id, title }) => ({ id, title }));
}

/** Id mọi bài đang khóa với học viên, trong tất cả khóa đã ghi danh (lọc kết quả tìm kiếm / nguồn trích cho AI). */
async function lockedLessonIds(userId) {
  if (!userId || !isEnabled()) return new Set();
  const [rows] = await pool.query(
    `SELECT l.id, l.course_id AS courseId, COALESCE(lp.is_completed, 0) AS completed
     FROM enrollments e
     JOIN lessons l ON l.course_id = e.course_id AND l.hidden_at IS NULL ${SECTION_JOIN}
     LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.enrollment_id = e.id
     WHERE e.user_id = ?
     ORDER BY l.course_id, ${LESSON_ORDER}`,
    [userId],
  );
  const byCourse = new Map();
  for (const r of rows) {
    if (!byCourse.has(r.courseId)) byCourse.set(r.courseId, []);
    byCourse.get(r.courseId).push({ id: r.id, completed: !!r.completed });
  }
  return new Set([...byCourse.values()].flatMap((ls) => ls.slice(lastOpenIndex(ls) + 1).map((l) => l.id)));
}

module.exports = { LESSON_ORDER, SECTION_JOIN, isEnabled, lastOpenIndex, lessonLock, lockedLessons, lockedLessonIds };
