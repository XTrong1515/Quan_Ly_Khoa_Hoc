/**
 * Ngữ cảnh bài học cho trợ lý học viên khi hỏi từ trang học (/learn).
 * Quyền xem giống requireEnrollment(): admin / giảng viên sở hữu, hoặc học viên đã ghi danh (bài xem thử không
 * được miễn — trang học chỉ dành cho người đã ghi danh). Không có quyền → null.
 *
 * Bài chưa tới lượt (học lần lượt) cũng không có quyền. `upcoming` = TÊN các bài chưa mở của khóa, để trợ lý biết
 * câu hỏi nào thuộc bài sau mà chỉ trả lời ngắn; nội dung các bài đó không bao giờ được đưa vào.
 *
 * KHÔNG đưa vào: lời giải bài tập, test case (kể cả công khai), đáp án quiz — AI chỉ được gợi ý hướng làm.
 */
const pool = require('../../config/db');
const { plainText } = require('./quiz-generator');
const { lessonLock, lockedLessons } = require('../lesson-access');

const CONTENT_MAX = 6000;
const UPCOMING_MAX = 40;

async function loadLessonContext(user, lessonId) {
  const id = parseInt(lessonId, 10);
  if (!id) return null;
  const [[row]] = await pool.query(
    `SELECT l.id, l.title, l.content, l.hidden_at, l.course_id,
            c.title AS courseTitle, c.instructor_id, s.title AS sectionTitle
     FROM lessons l
     JOIN courses c ON c.id = l.course_id
     LEFT JOIN course_sections s ON s.id = l.section_id
     WHERE l.id = ?`,
    [id],
  );
  if (!row) return null;

  const staff = user.role === 'ADMIN' || (user.role === 'INSTRUCTOR' && row.instructor_id === user.id);
  if (row.hidden_at && !staff) return null; // bài đã ẩn với học viên
  let upcoming = [];
  if (!staff) {
    const [[enrolled]] = await pool.query(
      'SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? LIMIT 1', [user.id, row.course_id],
    );
    if (!enrolled) return null;
    if (await lessonLock({ enrollmentId: enrolled.id, courseId: row.course_id, lessonId: id })) return null;
    upcoming = (await lockedLessons(enrolled.id, row.course_id)).slice(0, UPCOMING_MAX).map((l) => l.title);
  }

  const [[exercise]] = await pool.query(
    'SELECT title, description_md, function_name FROM coding_exercises WHERE lesson_id = ?', [id],
  );
  const [[quiz]] = await pool.query('SELECT COUNT(*) AS n FROM quizzes WHERE lesson_id = ?', [id]);

  return {
    id: row.id,
    courseId: row.course_id,
    course: row.courseTitle,
    section: row.sectionTitle ?? null,
    title: row.title,
    content: plainText(row.content, CONTENT_MAX),
    hasQuiz: Number(quiz.n) > 0,
    upcoming,
    exercise: exercise ? {
      title: exercise.title,
      functionName: exercise.function_name,
      description: plainText(exercise.description_md, 1500),
    } : null,
  };
}

module.exports = { loadLessonContext };
