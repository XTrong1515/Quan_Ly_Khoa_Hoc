const pool = require('../config/db');
const { listInstructors } = require('./publicInstructorController');

/* ── GET /api/home ────────────────────────────────────────────── */
async function home(req, res) {
  try {
    const [[categories], [featured], [newest], [reviews], instructors] = await Promise.all([
      pool.query(`
        SELECT c.id, c.name, c.slug, c.icon, c.color,
               COUNT(co.id) AS count
        FROM categories c
        LEFT JOIN courses co ON co.category_id = c.id AND co.status = 'PUBLISHED'
        GROUP BY c.id
        ORDER BY c.id ASC
      `),
      pool.query(`
        SELECT co.id, co.title, co.slug, co.glyph, co.thumb,
               co.thumbnail_url,
               co.price, co.original_price AS originalPrice,
               co.level,
               ROUND(co.total_duration_minutes / 60.0, 1) AS hours,
               co.total_lessons AS lessons,
               co.rating, co.review_count, co.student_count AS students, co.tag,
               co.instructor_name AS instructor,
               cat.name AS category
        FROM courses co
        LEFT JOIN categories cat ON cat.id = co.category_id
        WHERE co.status = 'PUBLISHED'
        ORDER BY co.student_count DESC
        LIMIT 8
      `),
      pool.query(`
        SELECT co.id, co.title, co.slug, co.glyph, co.thumb,
               co.thumbnail_url,
               co.price, co.original_price AS originalPrice,
               co.level,
               ROUND(co.total_duration_minutes / 60.0, 1) AS hours,
               co.total_lessons AS lessons,
               co.rating, co.review_count, co.student_count AS students, co.tag,
               co.instructor_name AS instructor,
               cat.name AS category
        FROM courses co
        LEFT JOIN categories cat ON cat.id = co.category_id
        WHERE co.status = 'PUBLISHED'
        ORDER BY co.created_at DESC
        LIMIT 4
      `),
      pool.query(`
        SELECT r.id, r.rating, r.comment,
               u.full_name AS name, u.avatar_url, u.bio,
               co.title    AS course
        FROM   reviews r
        JOIN   users   u  ON u.id  = r.user_id
        JOIN   courses co ON co.id = r.course_id
        WHERE  r.status = 'VISIBLE'
          AND  co.status = 'PUBLISHED'
          AND  r.comment IS NOT NULL
          AND  r.comment != ''
        ORDER BY r.rating DESC, r.created_at DESC
        LIMIT 3
      `),
      listInstructors({ limit: 6 }),
    ]);

    return res.json({ categories, featured, newest, reviews, instructors });
  } catch (err) {
    console.error('[home]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { home };
