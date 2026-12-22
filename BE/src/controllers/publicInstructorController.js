const pool = require('../config/db');
const { LESSON_ORDER, SECTION_JOIN } = require('../services/lesson-access');

/** Giảng viên đang có khóa xuất bản, đông học viên trước. Dùng cho GET /api/instructors và trang chủ. */
async function listInstructors({ limit = 60 } = {}) {
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name AS name, u.avatar_url AS avatar, u.headline,
            COUNT(*) AS courses, SUM(co.total_lessons) AS lessons,
            (SELECT COUNT(DISTINCT e.user_id) FROM enrollments e JOIN courses c2 ON c2.id = e.course_id
             WHERE c2.instructor_id = u.id AND c2.status = 'PUBLISHED') AS students,
            (SELECT GROUP_CONCAT(c3.title ORDER BY c3.student_count DESC, c3.id SEPARATOR '\\n') FROM courses c3
             WHERE c3.instructor_id = u.id AND c3.status = 'PUBLISHED') AS titles
     FROM users u JOIN courses co ON co.instructor_id = u.id AND co.status = 'PUBLISHED'
     WHERE u.status = 'ACTIVE' AND u.role IN ('INSTRUCTOR', 'ADMIN')
     GROUP BY u.id ORDER BY students DESC, courses DESC, u.id LIMIT ?`,
    [limit],
  );
  return rows.map(({ titles, ...r }) => ({
    ...r, courses: Number(r.courses), lessons: Number(r.lessons ?? 0), students: Number(r.students),
    topCourses: (titles ?? '').split('\n').filter(Boolean).slice(0, 2),
  }));
}

/* GET /api/instructors */
async function list(_req, res) {
  try {
    return res.json({ instructors: await listInstructors() });
  } catch (err) {
    console.error('[instructors/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * GET /api/instructors/:id — trang công khai của giảng viên.
 * Chỉ dữ liệu vốn đã công khai ở trang khóa học: hồ sơ giới thiệu, khóa ĐÃ XUẤT BẢN, tên các bài đang hiển thị,
 * đánh giá đang hiện. Không bao giờ trả email, số điện thoại, tài khoản ngân hàng, tỷ lệ hoa hồng.
 */
async function profile(req, res) {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(404).json({ message: 'Không tìm thấy giảng viên' });

  try {
    const [[user]] = await pool.query(
      `SELECT id, full_name AS name, avatar_url AS avatar, headline, bio, public_profile AS cv, role, created_at AS joinedAt
       FROM users WHERE id = ? AND status = 'ACTIVE' AND role IN ('INSTRUCTOR', 'ADMIN')`,
      [id],
    );
    const [courses] = user ? await pool.query(
      `SELECT co.id, co.title, co.slug, co.short_description, co.glyph, co.thumb, co.thumbnail_url, co.price, co.level,
              ROUND(co.total_duration_minutes / 60.0, 1) AS hours, co.total_lessons AS lessons,
              co.rating, co.review_count, co.student_count AS students, co.instructor_name AS instructor, co.created_at,
              cat.name AS category
       FROM courses co LEFT JOIN categories cat ON cat.id = co.category_id
       WHERE co.instructor_id = ? AND co.status = 'PUBLISHED'
       ORDER BY co.created_at DESC, co.id DESC`,
      [id],
    ) : [[]];
    // Admin chỉ có trang khi thật sự đứng lớp
    if (!user || (user.role === 'ADMIN' && !courses.length)) {
      return res.status(404).json({ message: 'Không tìm thấy giảng viên' });
    }

    const ids = courses.map((c) => c.id);
    const [[lessons], [reviews], [[ratings]], [[learners]]] = ids.length ? await Promise.all([
      pool.query(
        `SELECT l.id, l.course_id AS courseId, l.title, l.duration_minutes AS durationMinutes,
                l.is_preview AS isPreview, l.created_at AS createdAt, cs.title AS section
         FROM lessons l ${SECTION_JOIN}
         WHERE l.course_id IN (?) AND l.hidden_at IS NULL
         ORDER BY l.course_id, ${LESSON_ORDER}`,
        [ids],
      ),
      pool.query(
        `SELECT r.id, r.rating, r.comment, r.created_at AS createdAt, r.instructor_reply AS reply, r.replied_at AS repliedAt,
                u.full_name AS userName, c.title AS courseTitle, c.slug AS courseSlug
         FROM reviews r JOIN users u ON u.id = r.user_id JOIN courses c ON c.id = r.course_id
         WHERE r.course_id IN (?) AND r.status = 'VISIBLE' AND TRIM(COALESCE(r.comment, '')) <> ''
         ORDER BY r.created_at DESC, r.id DESC LIMIT 6`,
        [ids],
      ),
      pool.query("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE course_id IN (?) AND status = 'VISIBLE'", [ids]),
      // Một người học nhiều khóa chỉ tính một lần
      pool.query('SELECT COUNT(DISTINCT user_id) AS n FROM enrollments WHERE course_id IN (?)', [ids]),
    ]) : [[[]], [[]], [[{ n: 0, avg: null }]], [[{ n: 0 }]]];

    const { role: _role, ...instructor } = user;
    return res.json({
      instructor,
      stats: {
        courses: courses.length,
        lessons: lessons.length,
        students: Number(learners.n),
        reviews: Number(ratings.n),
        rating: ratings.avg === null ? null : Math.round(Number(ratings.avg) * 10) / 10,
      },
      courses: courses.map((c) => ({
        ...c,
        curriculum: lessons.filter((l) => l.courseId === c.id).map(({ courseId: _c, ...l }) => ({ ...l, isPreview: !!l.isPreview })),
      })),
      reviews,
    });
  } catch (err) {
    console.error('[instructors/profile]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { profile, list, listInstructors };
