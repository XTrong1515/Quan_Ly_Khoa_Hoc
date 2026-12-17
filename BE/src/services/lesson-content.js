/**
 * Một luật duy nhất cho "bài học đã sẵn sàng cho học viên", dùng ở: gửi duyệt, duyệt, admin xuất bản,
 * hiện bài trong khóa đang bán, và báo bài mới. Điều kiện viết theo bí danh bảng lessons là `l`.
 *
 * - Có nội dung: chữ, video đã mã hóa xong, tài liệu, quiz có câu hỏi hoặc bài tập lập trình.
 * - Có video thì video phải READY: trước đó học viên không xem được gì (xem lessonController).
 */
const pool = require('../config/db');

const VIDEO_NOT_READY = "(l.video_key IS NOT NULL AND l.hls_status <> 'READY')";
const HAS_CONTENT = `(
  TRIM(COALESCE(l.content, '')) <> ''
  OR (l.video_key IS NOT NULL AND l.hls_status = 'READY')
  OR l.attachment_key IS NOT NULL OR TRIM(COALESCE(l.attachment_url, '')) <> ''
  OR EXISTS (SELECT 1 FROM quizzes q JOIN quiz_questions qq ON qq.quiz_id = q.id WHERE q.lesson_id = l.id)
  OR EXISTS (SELECT 1 FROM coding_exercises ce WHERE ce.lesson_id = l.id))`;
const LESSON_READY = `(${HAS_CONTENT} AND NOT ${VIDEO_NOT_READY})`;

const listTitles = (rows) => {
  const names = rows.slice(0, 3).map((l) => `"${l.title}"`).join(', ');
  return rows.length > 3 ? `${names} và ${rows.length - 3} bài khác` : names;
};

/**
 * Vì sao khóa học chưa bán được, tính trên các bài đang hiển thị. null = đạt.
 * @returns {Promise<null | { message: string, emptyLessons?: number, videoLessons?: number }>}
 */
async function courseProblem(courseId) {
  const [lessons] = await pool.query(
    `SELECT l.title, ${HAS_CONTENT} AS hasContent, ${VIDEO_NOT_READY} AS videoNotReady
     FROM lessons l WHERE l.course_id = ? AND l.hidden_at IS NULL ORDER BY l.order_index, l.id`,
    [courseId],
  );
  if (!lessons.length) return { message: 'Khóa học cần ít nhất 1 bài học đang hiển thị' };
  const video = lessons.filter((l) => l.videoNotReady);
  const empty = lessons.filter((l) => !l.videoNotReady && !l.hasContent);
  if (empty.length) {
    return {
      message: `Bài ${listTitles(empty)} chưa có nội dung hay video. Bổ sung nội dung, hoặc ẩn bài đi.`,
      emptyLessons: empty.length,
    };
  }
  if (video.length) {
    return {
      message: `Bài ${listTitles(video)} có video chưa sẵn sàng (đang mã hóa hoặc mã hóa lỗi). Đợi xong, mã hóa lại hoặc gỡ video.`,
      videoLessons: video.length,
    };
  }
  return null;
}

/** Vì sao một bài chưa hiện được với học viên. null = đạt. */
async function lessonProblem(lessonId) {
  const [[l]] = await pool.query(
    `SELECT ${HAS_CONTENT} AS hasContent, ${VIDEO_NOT_READY} AS videoNotReady FROM lessons l WHERE l.id = ?`, [lessonId],
  );
  if (l?.videoNotReady) {
    return { code: 'LESSON_VIDEO_NOT_READY', message: 'Video của bài này chưa sẵn sàng (đang mã hóa hoặc mã hóa lỗi) nên chưa hiện được với học viên.' };
  }
  if (!l?.hasContent) {
    return { code: 'LESSON_EMPTY', message: 'Bài này chưa có gì để học. Thêm nội dung, video, tài liệu, quiz hoặc bài tập rồi mới hiện với học viên.' };
  }
  return null;
}

module.exports = { HAS_CONTENT, VIDEO_NOT_READY, LESSON_READY, courseProblem, lessonProblem };
