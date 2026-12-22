const pool = require('../config/db');
const { createNotification } = require('./notificationController');
const storage = require('../utils/storage');
const { markOrderPaid } = require('../services/orders');
const { announcePaid, checkOpenAttempts, vnd, ORDER_COLS } = require('../services/payments/settlement');
const revenue = require('../services/revenue');
const { passwordError } = require('../utils/password');
const lessonIndex = require('../services/ai/lesson-index');
const { HAS_CONTENT, VIDEO_NOT_READY, courseProblem, lessonProblem } = require('../services/lesson-content');

/* ─────────────────────────────────────────────────────────────────
   UC20 — Dashboard
   ───────────────────────────────────────────────────────────────── */
const REVENUE_RANGES = [7, 30, 60, 365];

async function dashboard(req, res) {
  try {
    const range = REVENUE_RANGES.includes(Number(req.query.range))
      ? Number(req.query.range)
      : 30;
    const [statsRows] = await pool.query(`
      SELECT
        (SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE status = 'PAID')                              AS totalRevenue,
        (SELECT COUNT(*) FROM users WHERE role = 'USER')                                                        AS totalUsers,
        (SELECT COUNT(*) FROM users WHERE role = 'USER' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY))                       AS newUsersThisWeek,
        (SELECT COUNT(*) FROM courses WHERE status != 'ARCHIVED')                                              AS totalCourses,
        (SELECT COUNT(*) FROM orders)                                                                          AS totalOrders,
        (SELECT COUNT(*) FROM orders WHERE status = 'PENDING')                                                 AS pendingOrders,
        (SELECT COUNT(DISTINCT user_id) FROM enrollments)                                                      AS activeStudents,
        (SELECT COALESCE(SUM(total_amount),0) FROM orders WHERE status='PAID' AND paid_at >= DATE_SUB(NOW(), INTERVAL 30 DAY))  AS revenueThisMonth,
        (SELECT COALESCE(SUM(total_amount),0) FROM orders WHERE status='PAID' AND paid_at >= DATE_SUB(NOW(), INTERVAL 60 DAY) AND paid_at < DATE_SUB(NOW(), INTERVAL 30 DAY)) AS revenuePrevMonth
    `);

    const [revenueRows] = await pool.query(`
      SELECT DATE_FORMAT(paid_at, '%Y-%m-%d') AS date,
             CAST(SUM(total_amount) AS DECIMAL(14,2)) AS revenue
      FROM orders
      WHERE status = 'PAID'
        AND paid_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
      GROUP BY DATE_FORMAT(paid_at, '%Y-%m-%d')
      ORDER BY date ASC
    `, [range - 1]);

    const [topCourses] = await pool.query(`
      SELECT c.title, c.student_count AS students,
             CAST(COALESCE(SUM(CASE WHEN o.status='PAID' THEN oi.price ELSE 0 END), 0) AS DECIMAL(14,2)) AS revenue
      FROM courses c
      LEFT JOIN order_items oi ON oi.course_id = c.id
      LEFT JOIN orders o ON o.id = oi.order_id
      WHERE c.status = 'PUBLISHED'
      GROUP BY c.id
      ORDER BY revenue DESC, c.student_count DESC
      LIMIT 5
    `);

    // Số liệu thật theo ngày (14 ngày) cho sparkline của 4 thẻ thống kê
    const TREND_DAYS = 14;
    const daily = async (sql) => (await pool.query(sql, [TREND_DAYS - 1]))[0]
      .map((r) => ({ date: r.date, value: Number(r.value) }));
    const [trendRevenue, trendUsers, trendEnrollments, trendOrders] = await Promise.all([
      daily(`SELECT DATE_FORMAT(paid_at, '%Y-%m-%d') AS date, SUM(total_amount) AS value FROM orders
             WHERE status = 'PAID' AND paid_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY) GROUP BY date`),
      daily(`SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COUNT(*) AS value FROM users
             WHERE role = 'USER' AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY) GROUP BY date`),
      daily(`SELECT DATE_FORMAT(enrolled_at, '%Y-%m-%d') AS date, COUNT(*) AS value FROM enrollments
             WHERE enrolled_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY) GROUP BY date`),
      daily(`SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COUNT(*) AS value FROM orders
             WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY) GROUP BY date`),
    ]);

    // Đơn hàng 30 ngày theo trạng thái (thay cho funnel giả — giỏ hàng nằm ở localStorage nên không đo được)
    const [orderStatus] = await pool.query(`
      SELECT status, COUNT(*) AS count, CAST(COALESCE(SUM(total_amount), 0) AS DECIMAL(14,2)) AS amount
      FROM orders
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      GROUP BY status
    `);

    const [recentOrders] = await pool.query(`
      SELECT o.id, o.order_code, o.total_amount, o.status, o.created_at,
             (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS itemCount,
             u.full_name AS userName, u.email
      FROM orders o
      JOIN users u ON u.id = o.user_id
      ORDER BY o.created_at DESC
      LIMIT 10
    `);

    return res.json({
      stats: statsRows[0], revenueChart: revenueRows, topCourses, recentOrders,
      trend: { days: TREND_DAYS, revenue: trendRevenue, users: trendUsers, enrollments: trendEnrollments, orders: trendOrders },
      orderStatus: orderStatus.map((r) => ({ status: r.status, count: Number(r.count), amount: Number(r.amount) })),
    });
  } catch (err) {
    console.error('[admin/dashboard]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ─────────────────────────────────────────────────────────────────
   UC21 — Course CRUD
   ───────────────────────────────────────────────────────────────── */
async function adminListCourses(req, res) {
  const { search = '', status = '', category = '', level = '', sort = 'manual', page = 1, limit = 15 } = req.query;
  const p      = Math.max(1, parseInt(page, 10) || 1);
  const lim    = Math.min(50, Math.max(10, parseInt(limit, 10) || 0));
  const offset = (p - 1) * lim;

  const wheres = []; const params = [];
  if (search.trim()) {
    wheres.push('(c.title LIKE ? OR c.instructor_name LIKE ?)');
    params.push(`%${search.trim()}%`, `%${search.trim()}%`);
  }
  if (status) { wheres.push('c.status = ?'); params.push(status.toUpperCase()); }
  if (category) { wheres.push('c.category_id = ?'); params.push(Number(category) || 0); }
  if (level) { wheres.push('c.level = ?'); params.push(level.toUpperCase()); }
  if (req.query.courseId) { wheres.push('c.id = ?'); params.push(Number(req.query.courseId) || 0); } // link từ thông báo

  const where   = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
  const orderBy = {
    manual:    'c.display_order ASC, c.id ASC',
    newest:    'c.created_at DESC',
    oldest:    'c.created_at ASC',
    students:  'c.student_count DESC',
    submitted: 'c.submitted_at ASC',
  }[sort] ?? 'c.display_order ASC, c.id ASC';

  try {
    const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM courses c LEFT JOIN categories cat ON cat.id = c.category_id ${where}`, params);
    const [rows]      = await pool.query(
      `SELECT c.id, c.title, c.slug, c.price, c.level, c.status,
              c.student_count, c.total_lessons, c.rating, c.instructor_name,
              c.instructor_id, u.email AS instructor_email,
              c.submitted_at, c.reject_reason,
              c.glyph, c.thumb, c.thumbnail_url, c.tag,
              c.display_order, cat.name AS category, cat.id AS categoryId
       FROM courses c
       LEFT JOIN categories cat ON cat.id = c.category_id
       LEFT JOIN users u ON u.id = c.instructor_id
       ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [...params, lim, offset],
    );
    const [[{ pendingReview }]] = await pool.query(
      "SELECT COUNT(*) AS pendingReview FROM courses WHERE status = 'PENDING_REVIEW'",
    );
    return res.json({
      courses: rows, total: countRows[0].total, page: p,
      totalPages: Math.ceil(countRows[0].total / lim), pendingReview,
    });
  } catch (err) {
    console.error('[admin/courses/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminReorderCourses(req, res) {
  const items = req.body;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ message: 'Danh sách không hợp lệ' });
  try {
    await Promise.all(items.map(({ id, display_order }) =>
      pool.query('UPDATE courses SET display_order = ? WHERE id = ?', [display_order, id]),
    ));
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/courses/reorder]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * Một ô CSV an toàn: bọc nháy kép, nhân đôi nháy kép bên trong, và chặn CSV/formula injection —
 * ô bắt đầu bằng = + - @ (hoặc tab / CR) bị Excel coi là công thức (tên khóa học, họ tên do người
 * dùng tự đặt) nên thêm dấu ' phía trước để hiện nguyên văn.
 */
function csvCell(value) {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

async function adminExportCourses(req, res) {
  const { search = '', status = '' } = req.query;
  const wheres = []; const params = [];
  if (search.trim()) { wheres.push('(c.title LIKE ? OR c.instructor_name LIKE ?)'); params.push(`%${search.trim()}%`, `%${search.trim()}%`); }
  if (status) { wheres.push('c.status = ?'); params.push(status.toUpperCase()); }
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.title, c.instructor_name, cat.name AS category,
              c.price, c.level, c.status, c.student_count, c.total_lessons,
              c.rating, c.created_at
       FROM courses c LEFT JOIN categories cat ON cat.id = c.category_id
       ${where} ORDER BY c.created_at DESC LIMIT 5000`,
      params,
    );

    const header = 'ID,Tên khóa học,Giảng viên,Danh mục,Giá (VND),Cấp độ,Trạng thái,Học viên,Bài học,Điểm đánh giá,Ngày tạo\n';
    const body   = rows.map(r =>
      [r.id, csvCell(r.title), csvCell(r.instructor_name), csvCell(r.category),
       r.price, r.level, r.status, r.student_count, r.total_lessons,
       r.rating, new Date(r.created_at).toLocaleDateString('vi-VN')].join(','),
    ).join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="courses_${Date.now()}.csv"`);
    return res.send('﻿' + header + body);
  } catch (err) {
    console.error('[admin/courses/export]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminGetCourse(req, res) {
  const id = parseInt(req.params.id, 10);
  try {
    const [rows] = await pool.query(
      `SELECT c.*, cat.name AS category FROM courses c LEFT JOIN categories cat ON cat.id = c.category_id WHERE c.id = ?`,
      [id],
    );
    if (!rows.length) return res.status(404).json({ message: 'Không tìm thấy' });
    return res.json({ course: rows[0] });
  } catch (err) {
    console.error('[admin/courses/get]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/** instructorId → { id, name } của user có role INSTRUCTOR; null nếu bỏ gán; undefined nếu không hợp lệ. */
async function _resolveInstructor(instructorId) {
  if (instructorId === null || instructorId === '') return null;
  const [rows] = await pool.query(
    "SELECT id, full_name AS name FROM users WHERE id = ? AND role = 'INSTRUCTOR'", [instructorId],
  );
  return rows[0];
}

/** GET /api/admin/instructors — mọi giảng viên, cho ô chọn giảng viên của khóa học. */
async function adminListInstructors(_req, res) {
  try {
    const [instructors] = await pool.query(
      "SELECT id, full_name AS name, email, status FROM users WHERE role = 'INSTRUCTOR' ORDER BY full_name, id",
    );
    return res.json({ instructors });
  } catch (err) {
    console.error('[admin/instructors]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

const COURSE_STATUSES = ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'ARCHIVED'];
const MIN_PAID_PRICE = 5000;      // Mức tối thiểu an toàn cho cổng thanh toán (ZaloPay/VNPay)
const MAX_PRICE = 999_999_999;    // và dưới 1 tỷ đồng

function _priceError({ price, originalPrice }) {
  if (price !== undefined) {
    const value = Number(price);
    if (!Number.isFinite(value) || value < 0 || value > MAX_PRICE) return 'Giá khóa học không hợp lệ';
    if (value > 0 && value < MIN_PAID_PRICE) return 'Giá tối thiểu 5.000đ (giới hạn của cổng thanh toán), hoặc đặt 0đ cho khóa miễn phí';
  }
  if (originalPrice !== undefined && originalPrice !== null) {
    const value = Number(originalPrice);
    if (!Number.isFinite(value) || value < 0 || value > MAX_PRICE) return 'Giá gốc không hợp lệ';
  }
  return null;
}

const COURSE_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];
// [khóa body, độ dài tối đa (theo cột DB), tên hiển thị]
const COURSE_TEXT_LIMITS = [
  ['title', 255, 'Tên khóa học'], ['shortDescription', 500, 'Mô tả ngắn'], ['instructorName', 100, 'Tên giảng viên'],
  ['tag', 50, 'Tag'], ['glyph', 10, 'Ký hiệu'], ['thumb', 50, 'Màu nền'],
];

/**
 * Kiểu / độ dài các trường khóa học (chỉ trường có gửi lên). Thiếu bước này thì chuỗi quá dài
 * hoặc object thay cho chuỗi làm MySQL / .trim() ném lỗi → 500 thay vì 400 có lời giải thích.
 */
function _courseFieldsError(body) {
  for (const [key, max, label] of COURSE_TEXT_LIMITS) {
    const v = body[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string') return `${label} không hợp lệ`;
    if (v.length > max) return `${label} tối đa ${max} ký tự`;
  }
  if (body.title !== undefined && !String(body.title).trim()) return 'Tên khóa học không được để trống';
  if (body.slug !== undefined && (typeof body.slug !== 'string' || !/^[a-z0-9-]{1,255}$/.test(body.slug))) {
    return 'Slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang';
  }
  if (body.level !== undefined && !COURSE_LEVELS.includes(body.level)) return 'Cấp độ không hợp lệ';
  if (body.description !== undefined && body.description !== null && typeof body.description !== 'string') return 'Mô tả không hợp lệ';
  const thumb = body.thumbnailUrl;
  if (thumb !== undefined && thumb !== null && thumb !== '') {
    // Ảnh bìa: link http(s) hoặc ảnh đã tải lên máy chủ (/uploads/...)
    if (typeof thumb !== 'string' || thumb.length > 500 || !/^(https?:\/\/|\/uploads\/)/i.test(thumb)) {
      return 'Ảnh bìa phải là link http(s) hoặc ảnh đã tải lên';
    }
  }
  return null;
}

/** Lỗi dữ liệu khóa học gửi lên (giá, độ dài, slug…) — dùng chung với tạo khóa từ PDF. null = hợp lệ. */
const courseInputError = (body) => _priceError(body) || _courseFieldsError(body);

async function adminCreateCourse(req, res) {
  const priceError = _priceError(req.body) || _courseFieldsError(req.body);
  if (priceError) return res.status(400).json({ message: priceError });

  const {
    title, slug, shortDescription, description,
    price = 0, originalPrice, level = 'BEGINNER',
    categoryId, instructorId, glyph, thumb = 'yellow', tag,
    whatYouLearn, requirements, status = 'DRAFT',
    thumbnailUrl,
  } = req.body;
  let { instructorName } = req.body;

  if (!title || !slug || !categoryId) {
    return res.status(400).json({ message: 'Thiếu: title, slug, categoryId' });
  }
  if (!COURSE_STATUSES.includes(status)) return res.status(400).json({ message: 'Trạng thái không hợp lệ' });
  // Khóa mới chưa có bài học: xuất bản / gửi duyệt ngay lúc tạo sẽ bỏ qua quy tắc "phải có ít nhất 1 bài"
  if (['PUBLISHED', 'PENDING_REVIEW'].includes(status)) {
    return res.status(400).json({ message: 'Khóa học mới chưa có bài học — hãy tạo ở trạng thái Nháp, thêm bài rồi mới xuất bản' });
  }

  try {
    let instructor = null;
    if (instructorId !== undefined) {
      instructor = await _resolveInstructor(instructorId);
      if (instructor === undefined) return res.status(400).json({ message: 'Giảng viên không hợp lệ' });
      if (instructor) instructorName = instructor.name;
    }

    const [result] = await pool.query(
      `INSERT INTO courses
         (title, slug, short_description, description, price, original_price, level,
          category_id, instructor_name, instructor_id, glyph, thumb, tag, thumbnail_url,
          what_you_learn, requirements, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [title, slug, shortDescription ?? null, description ?? null,
       price, originalPrice ?? null, level, categoryId, instructorName ?? null, instructor?.id ?? null,
       glyph ?? null, thumb, tag ?? null, thumbnailUrl ?? null,
       whatYouLearn ? JSON.stringify(whatYouLearn) : null,
       requirements ? JSON.stringify(requirements) : null,
       status],
    );
    return res.status(201).json({ id: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Slug đã tồn tại' });
    console.error('[admin/courses/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminUpdateCourse(req, res) {
  const priceError = _priceError(req.body) || _courseFieldsError(req.body);
  if (priceError) return res.status(400).json({ message: priceError });

  const id = parseInt(req.params.id, 10);
  const fields = [
    ['title','title'],['slug','slug'],['short_description','shortDescription'],
    ['description','description'],['price','price'],['original_price','originalPrice'],
    ['level','level'],['category_id','categoryId'],['instructor_name','instructorName'],
    ['glyph','glyph'],['thumb','thumb'],['tag','tag'],['status','status'],
    ['thumbnail_url','thumbnailUrl'],
  ];
  const updates = []; const params = [];
  for (const [col, key] of fields) {
    if (req.body[key] !== undefined) { updates.push(`${col} = ?`); params.push(req.body[key]); }
  }
  if (req.body.whatYouLearn !== undefined) { updates.push('what_you_learn = ?'); params.push(JSON.stringify(req.body.whatYouLearn)); }
  if (req.body.requirements  !== undefined) { updates.push('requirements = ?');   params.push(JSON.stringify(req.body.requirements)); }

  if (!updates.length && req.body.instructorId === undefined) {
    return res.status(400).json({ message: 'Không có gì để cập nhật' });
  }

  if (req.body.status !== undefined && !COURSE_STATUSES.includes(req.body.status)) {
    return res.status(400).json({ message: 'Trạng thái khóa học không hợp lệ' });
  }

  try {
    const [[current]] = await pool.query('SELECT title, slug, status, instructor_id FROM courses WHERE id = ?', [id]);
    if (!current) return res.status(404).json({ message: 'Không tìm thấy khóa học' });
    const newStatus = req.body.status !== undefined && req.body.status !== current.status ? req.body.status : null;
    if (newStatus) {
      if (current.status === 'PENDING_REVIEW') return res.status(409).json({ message: PENDING_ONLY_REVIEW });
      if (['PENDING_REVIEW', 'REJECTED'].includes(newStatus)) {
        return res.status(409).json({ message: 'Trạng thái này chỉ có khi giảng viên gửi duyệt hoặc khóa bị từ chối, không đặt tay được' });
      }
      const problem = newStatus === 'PUBLISHED' ? await courseProblem(id) : null;
      if (problem) return res.status(400).json(problem);
    }
    if (req.body.instructorId !== undefined) {
      const instructor = await _resolveInstructor(req.body.instructorId);
      if (instructor === undefined) return res.status(400).json({ message: 'Giảng viên không hợp lệ' });
      updates.push('instructor_id = ?'); params.push(instructor?.id ?? null);
      if (instructor) { updates.push('instructor_name = ?'); params.push(instructor.name); }
    }
    params.push(id);
    // Giảng viên có thể gửi duyệt đúng lúc này → điều kiện trạng thái nằm ngay trong câu UPDATE
    const [result] = await pool.query(
      `UPDATE courses SET ${updates.join(', ')} WHERE id = ?${newStatus ? ' AND status = ?' : ''}`,
      newStatus ? [...params, current.status] : params,
    );
    if (newStatus && !result.affectedRows) {
      return res.status(409).json({ message: 'Trạng thái khóa học vừa thay đổi. Tải lại trang rồi thử lại.' });
    }
    if (newStatus) await _notifyStatusChange(id, newStatus);
    if (req.body.title !== undefined) {
      // Tên khóa nằm trong văn bản được embed của mọi bài → đánh chỉ mục lại (bài không đổi nội dung thì bỏ qua)
      const [lessonRows] = await pool.query('SELECT id FROM lessons WHERE course_id = ?', [id]);
      lessonRows.forEach((l) => lessonIndex.scheduleIndex(l.id));
    }
    return res.json({ ok: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Slug đã tồn tại' });
    console.error('[admin/courses/update]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

const PENDING_ONLY_REVIEW = 'Khóa học đang chờ duyệt: hãy Duyệt hoặc Từ chối thay vì đổi trạng thái';

/** Admin đổi trạng thái ngoài quy trình duyệt → báo giảng viên sở hữu. */
async function _notifyStatusChange(courseId, status) {
  const [[course]] = await pool.query('SELECT title, slug, instructor_id FROM courses WHERE id = ?', [courseId]);
  if (!course?.instructor_id) return;
  const [title, hint, link] = {
    PUBLISHED: ['Quản trị viên đã xuất bản khóa học của bạn', 'đang được bán.', `/courses/${course.slug}`],
    ARCHIVED:  ['Quản trị viên đã ngừng bán khóa học của bạn', 'đã rời danh mục. Học viên đã mua vẫn học tiếp.', '/instructor/courses'],
    DRAFT:     ['Quản trị viên đã chuyển khóa học của bạn về Nháp', 'không còn được bán. Muốn bán lại, hãy gửi duyệt.', '/instructor/courses'],
  }[status];
  await createNotification(course.instructor_id, { type: 'course_status_changed', title, body: `"${course.title}" ${hint}`, link });
}

/**
 * "Xóa" khóa học = ngừng bán (ARCHIVED), không xóa dữ liệu: khóa biến khỏi danh mục và không mua được nữa,
 * người đã mua vẫn học tiếp (xem enrollmentController / requireEnrollment). Đơn hàng, doanh thu, đánh giá giữ nguyên.
 */
async function adminDeleteCourse(req, res) {
  const id = parseInt(req.params.id, 10);
  try {
    const [result] = await pool.query(
      "UPDATE courses SET status = 'ARCHIVED' WHERE id = ? AND status NOT IN ('PENDING_REVIEW', 'ARCHIVED')", [id],
    );
    if (result.affectedRows) {
      await _notifyStatusChange(id, 'ARCHIVED');
    } else {
      const [[course]] = await pool.query('SELECT status FROM courses WHERE id = ?', [id]);
      if (!course) return res.status(404).json({ message: 'Không tìm thấy khóa học' });
      if (course.status !== 'ARCHIVED') return res.status(409).json({ message: PENDING_ONLY_REVIEW });
    }
    const [[{ students }]] = await pool.query('SELECT COUNT(*) AS students FROM enrollments WHERE course_id = ?', [id]);
    return res.json({ ok: true, status: 'ARCHIVED', students });
  } catch (err) {
    console.error('[admin/courses/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── Duyệt khóa học: PENDING_REVIEW → PUBLISHED | REJECTED ─────── */
async function _reviewCourse(req, res, decision) {
  const id = parseInt(req.params.id, 10);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (decision === 'REJECTED' && !reason) {
    return res.status(400).json({ message: 'Vui lòng nhập lý do từ chối' });
  }

  // Giảng viên có thể rút lại, sửa rồi gửi lại trong lúc admin đang xem → chỉ quyết định trên đúng bản đã xem
  const resubmitted = {
    code: 'COURSE_RESUBMITTED',
    message: 'Giảng viên đã gửi lại khóa học sau khi bạn mở danh sách. Tải lại và xem nội dung mới trước khi quyết định.',
  };
  try {
    const [[pending]] = await pool.query("SELECT submitted_at FROM courses WHERE id = ? AND status = 'PENDING_REVIEW'", [id]);
    if (!pending) return res.status(409).json({ message: 'Khóa học không ở trạng thái chờ duyệt' });
    const seen = req.body?.submittedAt;
    if (seen && new Date(seen).getTime() !== pending.submitted_at?.getTime()) return res.status(409).json(resubmitted);
    const problem = decision === 'PUBLISHED' ? await courseProblem(id) : null;
    if (problem) return res.status(409).json({ ...problem, message: `Chưa duyệt được. ${problem.message}` });

    const [result] = await pool.query(
      `UPDATE courses
       SET status = ?, reject_reason = ?, reviewed_at = NOW(), reviewed_by = ?
       WHERE id = ? AND status = 'PENDING_REVIEW' AND submitted_at <=> ?`,
      [decision, decision === 'REJECTED' ? reason.slice(0, 500) : null, req.user.id, id, pending.submitted_at],
    );
    if (!result.affectedRows) return res.status(409).json(resubmitted);

    const [[course]] = await pool.query('SELECT title, slug, instructor_id FROM courses WHERE id = ?', [id]);
    if (course?.instructor_id) {
      await createNotification(course.instructor_id, decision === 'PUBLISHED'
        ? { type: 'course_approved', title: 'Khóa học đã được duyệt',
            body: `"${course.title}" đã được xuất bản.`, link: `/courses/${course.slug}` }
        : { type: 'course_rejected', title: 'Khóa học bị từ chối',
            body: `"${course.title}": ${reason}`, link: '/instructor/courses' });
    }
    return res.json({ ok: true, status: decision });
  } catch (err) {
    console.error('[admin/courses/review]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

const adminApproveCourse = (req, res) => _reviewCourse(req, res, 'PUBLISHED');
const adminRejectCourse  = (req, res) => _reviewCourse(req, res, 'REJECTED');

/* ─────────────────────────────────────────────────────────────────
   UC22 — Lesson CRUD
   ───────────────────────────────────────────────────────────────── */
async function _updateCourseTotals(courseId) {
  await pool.query(
    `UPDATE courses
     SET total_lessons          = (SELECT COUNT(*)               FROM lessons WHERE course_id = ? AND hidden_at IS NULL),
         total_duration_minutes = (SELECT COALESCE(SUM(duration_minutes),0) FROM lessons WHERE course_id = ? AND hidden_at IS NULL)
     WHERE id = ?`,
    [courseId, courseId, courseId],
  );
}

/**
 * Số bài học (hiển thị) đổi → tính lại % của mọi học viên, để khóa đã "hoàn thành" không còn đúng khi có bài mới.
 * Bài đã ẩn không tính ở cả tử lẫn mẫu: ẩn một bài không làm ai tụt tiến độ hay kẹt dưới 100%.
 */
async function _recomputeEnrollmentProgress(courseId) {
  const [[{ total }]] = await pool.query(
    'SELECT COUNT(*) AS total FROM lessons WHERE course_id = ? AND hidden_at IS NULL', [courseId],
  );
  // MySQL gán SET từ trái sang phải: completed_at đọc progress_percent vừa tính
  await pool.query(
    `UPDATE enrollments e
     SET e.progress_percent = IF(? = 0, 0, ROUND(100 * (
           SELECT COUNT(*) FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id
           WHERE lp.enrollment_id = e.id AND lp.is_completed = 1 AND l.hidden_at IS NULL
         ) / ?)),
         e.completed_at = IF(e.progress_percent = 100, COALESCE(e.completed_at, NOW()), NULL)
     WHERE e.course_id = ?`,
    [total, total, courseId],
  );
}

async function adminListLessons(req, res) {
  const courseId = parseInt(req.params.courseId, 10);
  try {
    const [sections] = await pool.query(
      'SELECT id, title, order_index FROM course_sections WHERE course_id = ? ORDER BY order_index ASC',
      [courseId],
    );
    const [lessons] = await pool.query(
      `SELECT l.id, l.title, l.duration_minutes, l.order_index, l.is_preview, l.hidden_at,
              l.attachment_url, l.section_id,
              l.video_key, l.attachment_key, l.attachment_name, l.content, l.hls_status, l.hls_error,
              ${HAS_CONTENT} AS has_content, ${VIDEO_NOT_READY} AS video_not_ready,
              cs.title AS sectionTitle
       FROM lessons l
       LEFT JOIN course_sections cs ON cs.id = l.section_id
       WHERE l.course_id = ? ORDER BY l.order_index ASC`,
      [courseId],
    );
    return res.json({ lessons, sections });
  } catch (err) {
    console.error('[admin/lessons/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * Link tài liệu ngoài: chỉ http(s). Giảng viên là bên thứ ba — một link `javascript:` được
 * trả nguyên văn qua GET /api/lessons/:id/attachment sẽ chạy trên origin của FE khi học viên /
 * admin bấm "Tài liệu" (lấy token trong localStorage). Rỗng / null = gỡ link.
 * @returns {{ value: string|null } | { error: string }}
 */
function normalizeAttachmentUrl(raw) {
  if (raw === null || raw === undefined) return { value: null };
  if (typeof raw !== 'string') return { error: 'Link tài liệu không hợp lệ' };
  const url = raw.trim();
  if (!url) return { value: null };
  let parsed;
  try { parsed = new URL(url); } catch { return { error: 'Link tài liệu phải là URL http(s) đầy đủ' }; }
  if (!['http:', 'https:'].includes(parsed.protocol) || url.length > 500) {
    return { error: 'Link tài liệu phải là http(s), tối đa 500 ký tự' };
  }
  return { value: url };
}

async function adminCreateLesson(req, res) {
  const courseId = parseInt(req.params.courseId, 10);
  // Video chỉ nhận qua upload lên storage (mediaController) — không còn nhận link ngoài như YouTube
  const { title, content, durationMinutes = 0, sectionId, isPreview = false } = req.body;
  if (!title) return res.status(400).json({ message: 'Tên bài học là bắt buộc' });
  const attachment = normalizeAttachmentUrl(req.body.attachmentUrl);
  if (attachment.error) return res.status(400).json({ message: attachment.error });
  const attachmentUrl = attachment.value;

  try {
    const [[course]] = await pool.query(
      `SELECT c.status, (SELECT COALESCE(MAX(order_index), 0) + 1 FROM lessons WHERE course_id = c.id) AS next
       FROM courses c WHERE c.id = ?`, [courseId],
    );
    if (!course) return res.status(404).json({ message: 'Không tìm thấy khóa học' });
    // Khóa đang bán: bài mới còn trống, hiện ngay thì học viên gặp bài rỗng và tụt % → tạo ẩn, soạn xong mới hiện
    const hidden = course.status === 'PUBLISHED';
    const [result] = await pool.query(
      `INSERT INTO lessons (course_id, section_id, title, content, duration_minutes, order_index, is_preview, attachment_url, hidden_at)
       VALUES (?,?,?,?,?,?,?,?,${hidden ? 'NOW()' : 'NULL'})`,
      [courseId, sectionId || null, title, content ?? null,
       durationMinutes, course.next, isPreview ? 1 : 0, attachmentUrl ?? null],
    );
    await _updateCourseTotals(courseId);
    await _recomputeEnrollmentProgress(courseId);
    lessonIndex.scheduleIndex(result.insertId); // tìm kiếm ngữ nghĩa / RAG — chạy nền, không chặn response
    return res.status(201).json({ id: result.insertId, hidden });
  } catch (err) {
    console.error('[admin/lessons/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminUpdateLesson(req, res) {
  const lessonId = parseInt(req.params.id, 10);
  const fields = [
    ['title','title'],['content','content'],
    ['duration_minutes','durationMinutes'],['section_id','sectionId'],['attachment_url','attachmentUrl'],
  ];
  const body = { ...req.body };
  if (body.attachmentUrl !== undefined) {
    const attachment = normalizeAttachmentUrl(body.attachmentUrl);
    if (attachment.error) return res.status(400).json({ message: attachment.error });
    body.attachmentUrl = attachment.value;
  }
  const updates = []; const params = [];
  for (const [col, key] of fields) {
    if (body[key] !== undefined) { updates.push(`${col} = ?`); params.push(body[key]); }
  }
  if (req.body.isPreview !== undefined) { updates.push('is_preview = ?'); params.push(req.body.isPreview ? 1 : 0); }

  if (!updates.length) return res.status(400).json({ message: 'Không có gì để cập nhật' });

  try {
    params.push(lessonId);
    await pool.query(`UPDATE lessons SET ${updates.join(', ')} WHERE id = ?`, params);
    const [rows] = await pool.query('SELECT course_id FROM lessons WHERE id = ?', [lessonId]);
    if (rows.length) await _updateCourseTotals(rows[0].course_id);
    if (body.title !== undefined || body.content !== undefined) lessonIndex.scheduleIndex(lessonId);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/lessons/update]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminReorderLessons(req, res) {
  const items = req.body;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ message: 'Danh sách không hợp lệ' });
  try {
    await Promise.all(items.map(({ id, order_index }) =>
      pool.query('UPDATE lessons SET order_index = ? WHERE id = ?', [order_index, id]),
    ));
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/lessons/reorder]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * Số học viên đã để lại dữ liệu trên bài học: tiến độ, lượt làm quiz, bài nộp code, thảo luận, ghi chú.
 * Xóa bài học sẽ xóa cascade những dữ liệu đó (riêng quiz_attempts bị FK chặn) → có dữ liệu thì chỉ được ẩn.
 * Không tính giảng viên sở hữu khóa (trả lời thảo luận / chấm thử).
 */
async function _lessonLearnerCount(lessonId) {
  const [[{ learners }]] = await pool.query(
    `SELECT COUNT(DISTINCT t.uid) AS learners FROM (
       SELECT e.user_id AS uid FROM lesson_progress lp JOIN enrollments e ON e.id = lp.enrollment_id WHERE lp.lesson_id = ?
       UNION SELECT qa.user_id FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id WHERE q.lesson_id = ?
       UNION SELECT cs.user_id FROM code_submissions cs JOIN coding_exercises ce ON ce.id = cs.exercise_id WHERE ce.lesson_id = ?
       UNION SELECT d.user_id FROM lesson_discussions d WHERE d.lesson_id = ?
       UNION SELECT n.user_id FROM lesson_notes n WHERE n.lesson_id = ?
     ) t
     WHERE t.uid <> COALESCE((SELECT c.instructor_id FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?), 0)`,
    [lessonId, lessonId, lessonId, lessonId, lessonId, lessonId],
  );
  return Number(learners);
}

/** Khóa đang bán / chờ duyệt phải còn ít nhất 1 bài hiển thị. Trả message lỗi hoặc null. */
async function _lastVisibleLessonGuard(lesson) {
  if (lesson.hidden_at || !['PUBLISHED', 'PENDING_REVIEW'].includes(lesson.courseStatus)) return null;
  const [[{ visible }]] = await pool.query(
    'SELECT COUNT(*) AS visible FROM lessons WHERE course_id = ? AND hidden_at IS NULL', [lesson.course_id],
  );
  return visible <= 1 ? 'Khóa học đang bán cần ít nhất 1 bài học hiển thị — thêm bài khác trước khi ẩn / xóa bài này.' : null;
}

async function _loadLessonForChange(lessonId) {
  const [[lesson]] = await pool.query(
    `SELECT l.course_id, l.video_key, l.attachment_key, l.hls_prefix, l.hidden_at, c.status AS courseStatus
     FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?`,
    [lessonId],
  );
  return lesson ?? null;
}

async function adminDeleteLesson(req, res) {
  const lessonId = parseInt(req.params.id, 10);
  try {
    const lesson = await _loadLessonForChange(lessonId);
    if (!lesson) return res.status(404).json({ message: 'Không tìm thấy' });
    const learners = await _lessonLearnerCount(lessonId);
    if (learners > 0) {
      return res.status(409).json({
        code: 'LESSON_HAS_LEARNER_DATA',
        learners,
        hidden: !!lesson.hidden_at,
        message: `Không thể xóa: ${learners} học viên đã học bài này (tiến độ, quiz, bài nộp hoặc thảo luận). `
          + 'Hãy ẩn bài để giữ lại lịch sử của họ.',
      });
    }
    const guard = await _lastVisibleLessonGuard(lesson);
    if (guard) return res.status(409).json({ message: guard });
    await pool.query('DELETE FROM lessons WHERE id = ?', [lessonId]);
    await _updateCourseTotals(lesson.course_id);
    await _recomputeEnrollmentProgress(lesson.course_id);
    // Không để file mồ côi trên storage
    await Promise.all([
      storage.deleteObject(lesson.video_key), storage.deleteObject(lesson.attachment_key), storage.deletePrefix(lesson.hls_prefix),
    ]);
    return res.json({ ok: true });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({
        code: 'LESSON_HAS_LEARNER_DATA',
        message: 'Không thể xóa: đã có học viên học bài này. Hãy ẩn bài để giữ lại lịch sử của họ.',
      });
    }
    console.error('[admin/lessons/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * PUT {apiBase}/lessons/:id/visibility  { hidden: boolean } — ẩn / hiện bài học (xóa mềm).
 * Bài ẩn: học viên không thấy, không mở được, không tính vào tổng số bài và % tiến độ. Dữ liệu cũ giữ nguyên.
 * Khóa đang bán: bài phải sẵn sàng (services/lesson-content) mới hiện được. shown_at = mốc tính "bài mới".
 */
async function adminSetLessonVisibility(req, res) {
  const lessonId = parseInt(req.params.id, 10);
  if (typeof req.body?.hidden !== 'boolean') return res.status(400).json({ message: 'hidden phải là true / false' });
  const { hidden } = req.body;
  try {
    const lesson = await _loadLessonForChange(lessonId);
    if (!lesson) return res.status(404).json({ message: 'Không tìm thấy' });
    if (!!lesson.hidden_at === hidden) return res.json({ ok: true, hidden });
    if (hidden) {
      const guard = await _lastVisibleLessonGuard(lesson);
      if (guard) return res.status(409).json({ message: guard });
    } else if (lesson.courseStatus === 'PUBLISHED') {
      const problem = await lessonProblem(lessonId);
      if (problem) return res.status(409).json(problem);
    }
    await pool.query(`UPDATE lessons SET ${hidden ? 'hidden_at = NOW()' : 'hidden_at = NULL, shown_at = NOW()'} WHERE id = ?`, [lessonId]);
    await _updateCourseTotals(lesson.course_id);
    await _recomputeEnrollmentProgress(lesson.course_id);
    return res.json({ ok: true, hidden });
  } catch (err) {
    console.error('[admin/lessons/visibility]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ─────────────────────────────────────────────────────────────────
   UC23 — Category CRUD
   ───────────────────────────────────────────────────────────────── */
async function adminListCategories(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.name, c.slug, c.description, c.icon, c.color,
              COUNT(co.id) AS courseCount
       FROM categories c
       LEFT JOIN courses co ON co.category_id = c.id AND co.status != 'ARCHIVED'
       GROUP BY c.id ORDER BY c.name ASC`,
    );
    return res.json({ categories: rows });
  } catch (err) {
    console.error('[admin/categories/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminCreateCategory(req, res) {
  const { name, slug, description, icon, color } = req.body;
  if (!name || !slug) return res.status(400).json({ message: 'Tên và slug là bắt buộc' });
  try {
    const [result] = await pool.query(
      'INSERT INTO categories (name, slug, description, icon, color) VALUES (?,?,?,?,?)',
      [name, slug, description ?? null, icon ?? null, color ?? null],
    );
    return res.status(201).json({ id: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Slug đã tồn tại' });
    console.error('[admin/categories/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminUpdateCategory(req, res) {
  const id = parseInt(req.params.id, 10);
  const { name, slug, description, icon, color } = req.body;
  if (!name || !slug) return res.status(400).json({ message: 'Tên và slug là bắt buộc' });
  try {
    await pool.query(
      'UPDATE categories SET name=?, slug=?, description=?, icon=?, color=? WHERE id=?',
      [name, slug, description ?? null, icon ?? null, color ?? null, id],
    );
    return res.json({ ok: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Slug đã tồn tại' });
    console.error('[admin/categories/update]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminDeleteCategory(req, res) {
  const id = parseInt(req.params.id, 10);
  try {
    // Khóa đã lưu trữ vẫn tham chiếu danh mục qua khóa ngoại → phải đếm cả chúng, nếu không DELETE lỗi 500
    const [rows] = await pool.query('SELECT COUNT(*) AS cnt FROM courses WHERE category_id = ?', [id]);
    if (rows[0].cnt > 0) return res.status(409).json({ message: 'Không thể xóa: danh mục vẫn còn khóa học (kể cả khóa đã lưu trữ)' });
    await pool.query('DELETE FROM categories WHERE id = ?', [id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/categories/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ─────────────────────────────────────────────────────────────────
   UC24 — User management
   ───────────────────────────────────────────────────────────────── */
const bcrypt = require('../utils/hash');

async function adminListUsers(req, res) {
  const { search = '', role = '', status = '', page = 1, limit = 20, sort = 'newest' } = req.query;
  const p = Math.max(1, parseInt(page, 10) || 1);
  const lim = Math.min(50, Math.max(10, parseInt(limit, 10) || 0));
  const offset = (p - 1) * lim;

  const wheres = []; const params = [];
  if (search.trim()) { wheres.push('(u.email LIKE ? OR u.full_name LIKE ?)'); params.push(`%${search.trim()}%`, `%${search.trim()}%`); }
  if (role)   { wheres.push('u.role = ?');   params.push(role.toUpperCase()); }
  if (status) { wheres.push('u.status = ?'); params.push(status.toUpperCase()); }
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

  const orderBy = { newest: 'u.created_at DESC', oldest: 'u.created_at ASC', name: 'u.full_name ASC', spent: 'totalSpent DESC' }[sort] ?? 'u.created_at DESC';

  try {
    const [[statsRow], [countRows], [rows]] = await Promise.all([
      pool.query(`
        SELECT
          (SELECT COUNT(*) FROM users)                                                             AS totalUsers,
          (SELECT COUNT(*) FROM users WHERE created_at >= DATE_FORMAT(NOW(),'%Y-%m-01'))          AS newThisMonth,
          (SELECT COUNT(*) FROM users WHERE role = 'ADMIN')                                       AS admins,
          (SELECT COUNT(*) FROM users WHERE role = 'INSTRUCTOR')                                  AS instructors,
          (SELECT COUNT(*) FROM users WHERE status = 'LOCKED')                                    AS locked
      `),
      pool.query(`SELECT COUNT(*) AS total FROM users u ${where}`, params),
      pool.query(
        `SELECT u.id, u.email, u.full_name, u.role, u.status, u.avatar_url, u.created_at,
                (SELECT COUNT(*) FROM enrollments WHERE user_id = u.id)                            AS enrollments,
                COALESCE((SELECT SUM(total_amount) FROM orders WHERE user_id = u.id AND status = 'PAID'), 0) AS totalSpent
         FROM users u ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
        [...params, lim, offset],
      ),
    ]);

    return res.json({
      users: rows,
      total: countRows[0].total,
      page: p,
      totalPages: Math.ceil(countRows[0].total / lim),
      stats: statsRow[0],
    });
  } catch (err) {
    console.error('[admin/users/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminCreateUser(req, res) {
  const { full_name, email, password, role = 'USER' } = req.body;
  if (typeof full_name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || !full_name.trim() || !email.trim()) {
    return res.status(400).json({ message: 'Thiếu: full_name, email, password' });
  }
  if (typeof role !== 'string' || !['USER', 'INSTRUCTOR', 'ADMIN'].includes(role.toUpperCase())) return res.status(400).json({ message: 'Role không hợp lệ' });
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 150) return res.status(400).json({ message: 'Email không hợp lệ' });
  if (full_name.trim().length > 100) return res.status(400).json({ message: 'Họ tên tối đa 100 ký tự' });
  const pwError = passwordError(password);
  if (pwError) return res.status(400).json({ message: pwError });

  try {
    const hash = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      'INSERT INTO users (full_name, email, password_hash, role, status) VALUES (?,?,?,?,?)',
      [full_name.trim(), normalizedEmail, hash, role.toUpperCase(), 'ACTIVE'],
    );
    return res.status(201).json({ id: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Email đã tồn tại' });
    console.error('[admin/users/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * GET /api/admin/users/impact?ids=1,2 — hệ quả khi khóa tài khoản / đổi quyền, cho hộp thoại xác nhận:
 * số khóa đang bán hoặc chờ duyệt, và số tiền giảng viên chưa nhận (số dư + khoản chi trả đang chờ).
 */
async function adminUsersImpact(req, res) {
  const ids = [...new Set(String(req.query.ids ?? '').split(',').map(Number))].filter((n) => Number.isInteger(n) && n > 0).slice(0, 50);
  if (!ids.length) return res.status(400).json({ message: 'Danh sách người dùng không hợp lệ' });
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name AS name, u.email, u.role,
              (SELECT COUNT(*) FROM courses c WHERE c.instructor_id = u.id AND c.status IN ('PUBLISHED', 'PENDING_REVIEW')) AS activeCourses
       FROM users u WHERE u.id IN (?)`, [ids],
    );
    const users = await Promise.all(rows.map(async (u) => {
      if (u.role !== 'INSTRUCTOR') return { ...u, unpaid: 0 };
      const { balance, pending } = await revenue.balanceOf(u.id);
      return { ...u, unpaid: balance + pending };
    }));
    return res.json({ users });
  } catch (err) {
    console.error('[admin/users/impact]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminUpdateUserRole(req, res) {
  const id = parseInt(req.params.id, 10);
  const { role } = req.body;
  if (!['USER', 'INSTRUCTOR', 'ADMIN'].includes(role?.toUpperCase())) return res.status(400).json({ message: 'Role không hợp lệ' });
  if (id === req.user.id) return res.status(400).json({ message: 'Không thể tự thay đổi role của mình' });
  try {
    const [[target]] = await pool.query('SELECT role FROM users WHERE id = ?', [id]);
    if (!target) return res.status(404).json({ message: 'Không tìm thấy người dùng' });

    if (target.role === 'INSTRUCTOR' && role.toUpperCase() !== 'INSTRUCTOR') {
      // Đổi role sẽ mất quyền quản lý khóa học và biến mất khỏi trang chi trả → phải xử lý xong trước
      const [[{ active }]] = await pool.query(
        "SELECT COUNT(*) AS active FROM courses WHERE instructor_id = ? AND status IN ('PUBLISHED', 'PENDING_REVIEW')", [id],
      );
      if (active) return res.status(409).json({ message: `Giảng viên còn ${active} khóa học đang bán / chờ duyệt — hãy chuyển giao hoặc lưu trữ trước` });
      const { balance, pending } = await revenue.balanceOf(id);
      if (balance > 0 || pending > 0) return res.status(409).json({ message: 'Giảng viên còn doanh thu chưa chi trả — hãy hoàn tất chi trả trước' });
      // Số dư âm: đã chi trả rồi đơn mới bị hủy → còn công nợ, hạ quyền sẽ làm mất dấu khoản này
      if (balance < 0) return res.status(409).json({ message: 'Giảng viên đang có số dư âm (đơn bị hủy sau khi đã chi trả) — hãy đối soát trước khi đổi vai trò' });
    }

    await pool.query('UPDATE users SET role = ? WHERE id = ?', [role.toUpperCase(), id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/users/role]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * Khóa tài khoản → thu hồi mọi refresh token. Middleware đã chặn tài khoản LOCKED ở mỗi request,
 * nhưng không thu hồi thì mở khóa lại là các phiên cũ (kể cả phiên bị đánh cắp) sống lại.
 */
async function revokeSessions(userIds) {
  if (!userIds.length) return;
  await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id IN (?) AND revoked = FALSE', [userIds]);
}

async function adminBulkUsers(req, res) {
  const { ids, action } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ message: 'ids không được rỗng' });
  if (!['LOCK', 'UNLOCK'].includes(action?.toUpperCase())) return res.status(400).json({ message: 'action không hợp lệ (LOCK | UNLOCK)' });

  // Prevent admin from locking themselves
  const safeIds = ids.map(Number).filter(id => id !== req.user.id);
  if (safeIds.length === 0) return res.status(400).json({ message: 'Không có user nào hợp lệ để thực hiện' });

  const newStatus = action.toUpperCase() === 'LOCK' ? 'LOCKED' : 'ACTIVE';
  const placeholders = safeIds.map(() => '?').join(',');
  try {
    const [result] = await pool.query(
      `UPDATE users SET status = ? WHERE id IN (${placeholders})`,
      [newStatus, ...safeIds],
    );
    if (newStatus === 'LOCKED') await revokeSessions(safeIds);
    return res.json({ ok: true, affected: result.affectedRows });
  } catch (err) {
    console.error('[admin/users/bulk]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminExportUsers(req, res) {
  const { search = '', role = '', status = '' } = req.query;
  const wheres = []; const params = [];
  if (search.trim()) { wheres.push('(u.email LIKE ? OR u.full_name LIKE ?)'); params.push(`%${search.trim()}%`, `%${search.trim()}%`); }
  if (role)   { wheres.push('u.role = ?');   params.push(role.toUpperCase()); }
  if (status) { wheres.push('u.status = ?'); params.push(status.toUpperCase()); }
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.role, u.status, u.created_at,
              (SELECT COUNT(*) FROM enrollments WHERE user_id = u.id) AS enrollments,
              COALESCE((SELECT SUM(total_amount) FROM orders WHERE user_id = u.id AND status = 'PAID'), 0) AS totalSpent
       FROM users u ${where} ORDER BY u.created_at DESC LIMIT 5000`,
      params,
    );

    const header = 'ID,Họ tên,Email,Role,Status,Số khóa học,Tổng chi (VND),Ngày tham gia\n';
    const body   = rows.map(r =>
      [r.id, csvCell(r.full_name), csvCell(r.email), r.role, r.status, r.enrollments,
       r.totalSpent, new Date(r.created_at).toLocaleDateString('vi-VN')].join(','),
    ).join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="users_${Date.now()}.csv"`);
    return res.send('﻿' + header + body); // BOM for Excel UTF-8
  } catch (err) {
    console.error('[admin/users/export]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminGetUserEnrollments(req, res) {
  const id = parseInt(req.params.id, 10);
  try {
    const [rows] = await pool.query(
      `SELECT e.id, e.course_id, c.title AS courseTitle, c.thumbnail_url,
              e.progress_percent, e.enrolled_at, e.completed_at
       FROM enrollments e JOIN courses c ON c.id = e.course_id
       WHERE e.user_id = ? ORDER BY e.enrolled_at DESC`,
      [id],
    );
    return res.json({ enrollments: rows });
  } catch (err) {
    console.error('[admin/users/enrollments]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * GET /api/admin/video-access?userId=&lessonId=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=
 * Nhật ký xem video — tra theo người (ID trên watermark) hoặc theo bài + khoảng ngày (video bị lộ: ai đã xem?).
 */
async function adminListVideoAccess(req, res) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const userId   = parseInt(req.query.userId, 10);
  const lessonId = parseInt(req.query.lessonId, 10);
  const page     = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit    = 50;
  const wheres = []; const params = [];
  if (userId)   { wheres.push('v.user_id = ?');   params.push(userId); }
  if (lessonId) { wheres.push('v.lesson_id = ?'); params.push(lessonId); }
  if (iso.test(req.query.from ?? '')) { wheres.push('v.created_at >= ?'); params.push(req.query.from); }
  if (iso.test(req.query.to ?? ''))   { wheres.push('v.created_at < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(req.query.to); }
  if (!wheres.length) return res.status(400).json({ message: 'Cần lọc theo người dùng, bài học hoặc khoảng ngày' });
  const where = `WHERE ${wheres.join(' AND ')}`;
  try {
    const [[{ total, distinctIps, distinctUsers }]] = await pool.query(
      `SELECT COUNT(*) AS total, COUNT(DISTINCT v.ip) AS distinctIps, COUNT(DISTINCT v.user_id) AS distinctUsers
       FROM video_access_logs v ${where}`,
      params,
    );
    const [logs] = await pool.query(
      `SELECT v.id, v.created_at AS createdAt, v.source, v.ip, v.user_agent AS userAgent,
              v.user_id AS userId, u.email AS userEmail, u.full_name AS userName,
              v.lesson_id AS lessonId, l.title AS lessonTitle, v.course_id AS courseId, c.title AS courseTitle
       FROM video_access_logs v
       JOIN users u   ON u.id = v.user_id
       JOIN lessons l ON l.id = v.lesson_id
       JOIN courses c ON c.id = v.course_id
       ${where}
       ORDER BY v.created_at DESC, v.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, (page - 1) * limit],
    );
    return res.json({
      logs, page, total: Number(total), totalPages: Math.max(1, Math.ceil(Number(total) / limit)),
      distinctIps: Number(distinctIps), distinctUsers: Number(distinctUsers),
    });
  } catch (err) {
    console.error('[admin/video-access]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminUpdateUserStatus(req, res) {
  const id = parseInt(req.params.id, 10);
  const { status } = req.body;
  if (!['ACTIVE','LOCKED'].includes(status)) return res.status(400).json({ message: 'Status không hợp lệ' });
  if (id === req.user.id) return res.status(400).json({ message: 'Không thể tự khóa tài khoản của mình' });
  try {
    await pool.query('UPDATE users SET status = ? WHERE id = ?', [status, id]);
    if (status === 'LOCKED') await revokeSessions([id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/users/status]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ─────────────────────────────────────────────────────────────────
   UC25 — Order management
   ───────────────────────────────────────────────────────────────── */
async function adminListOrders(req, res) {
  const { search = '', status = '', page = 1, limit = 15, dateFrom, dateTo } = req.query;
  const p = Math.max(1, parseInt(page, 10) || 1);
  const lim = Math.min(50, Math.max(10, parseInt(limit, 10) || 0));
  const offset = (p - 1) * lim;

  const wheres = []; const params = [];
  if (search.trim()) { wheres.push('(o.order_code LIKE ? OR u.email LIKE ?)'); params.push(`%${search.trim()}%`, `%${search.trim()}%`); }
  if (status)   { wheres.push('o.status = ?'); params.push(status.toUpperCase()); }
  if (dateFrom) { wheres.push('o.created_at >= ?'); params.push(dateFrom); }
  if (dateTo)   { wheres.push('o.created_at <= ?'); params.push(`${dateTo} 23:59:59`); }
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

  // Same filters minus status — used to compute per-status tab badge counts
  const countWheres = wheres.filter((w) => w !== 'o.status = ?');
  const countParams  = [];
  if (search.trim()) countParams.push(`%${search.trim()}%`, `%${search.trim()}%`);
  if (dateFrom) countParams.push(dateFrom);
  if (dateTo)   countParams.push(`${dateTo} 23:59:59`);
  const countWhere = countWheres.length ? `WHERE ${countWheres.join(' AND ')}` : '';

  try {
    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM orders o JOIN users u ON u.id = o.user_id ${where}`, params,
    );
    const [rows] = await pool.query(
      `SELECT o.id, o.order_code, o.total_amount, o.status, o.payment_method,
              o.transaction_id, o.created_at, o.paid_at, o.expires_at, o.cancel_reason,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS itemCount,
              (SELECT COUNT(*) FROM payment_issues pi WHERE pi.order_id = o.id AND pi.status = 'OPEN') AS openIssues,
              u.full_name AS userName, u.email
       FROM orders o JOIN users u ON u.id = o.user_id
       ${where} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
      [...params, lim, offset],
    );

    if (rows.length) {
      const [items] = await pool.query(
        `SELECT oi.order_id, oi.course_title AS title, COALESCE(i.full_name, c.instructor_name) AS instructorName
         FROM order_items oi
         LEFT JOIN courses c ON c.id = oi.course_id
         LEFT JOIN users i ON i.id = COALESCE(oi.instructor_id, c.instructor_id)
         WHERE oi.order_id IN (?) ORDER BY oi.id`,
        [rows.map((r) => r.id)],
      );
      rows.forEach((r) => { r.items = items.filter((i) => i.order_id === r.id).map(({ title, instructorName }) => ({ title, instructorName })); });
    }

    const [statusCounts] = await pool.query(
      `SELECT o.status, COUNT(*) AS cnt FROM orders o JOIN users u ON u.id = o.user_id
       ${countWhere} GROUP BY o.status`,
      countParams,
    );
    const counts = { total: 0 };
    statusCounts.forEach((r) => { counts[r.status] = r.cnt; counts.total += r.cnt; });

    const [[todayStats]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM orders WHERE DATE(created_at) = CURDATE())                          AS todayOrders,
        (SELECT COUNT(*) FROM orders WHERE status = 'PENDING')                                     AS pendingCount,
        (SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE status = 'PAID' AND DATE(paid_at) = CURDATE()) AS todayRevenue,
        (SELECT COUNT(*) FROM payment_issues WHERE status = 'OPEN')                                AS openIssues,
        (SELECT COUNT(*) FROM payment_attempts WHERE status = 'FAILED' AND DATE(created_at) = CURDATE()) AS todayFailed,
        (SELECT COUNT(*) FROM payment_attempts WHERE status IN ('PAID','FAILED') AND DATE(created_at) = CURDATE()) AS todayResolved
    `);
    todayStats.failRate = todayStats.todayResolved > 0
      ? Number(((todayStats.todayFailed / todayStats.todayResolved) * 100).toFixed(1))
      : 0;

    return res.json({
      orders: rows,
      total: countRows[0].total,
      page: p,
      totalPages: Math.ceil(countRows[0].total / lim),
      counts,
      todayStats,
    });
  } catch (err) {
    console.error('[admin/orders/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminGetOrder(req, res) {
  const id = parseInt(req.params.id, 10);
  try {
    const [orderRows] = await pool.query(
      `SELECT o.*, u.full_name AS userName, u.email
       FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`, [id],
    );
    if (!orderRows.length) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    const [items] = await pool.query(
      `SELECT oi.*, c.slug AS courseSlug,
              COALESCE(oi.instructor_id, c.instructor_id) AS instructorId,
              COALESCE(i.full_name, c.instructor_name) AS instructorName, i.email AS instructorEmail,
              (i.bank_name IS NOT NULL AND i.bank_account_number IS NOT NULL AND i.bank_account_name IS NOT NULL) AS instructorBankReady,
              p.status AS payoutStatus, p.paid_at AS payoutPaidAt, p.bank_ref AS payoutBankRef, p.created_at AS payoutCreatedAt
       FROM order_items oi
       LEFT JOIN courses c ON c.id = oi.course_id
       LEFT JOIN users i ON i.id = COALESCE(oi.instructor_id, c.instructor_id)
       LEFT JOIN instructor_payouts p ON p.id = oi.payout_id
       WHERE oi.order_id = ?`, [id],
    );
    const [attempts] = await pool.query(
      `SELECT provider, provider_ref AS ref, status, transaction_id AS transactionId, created_at AS createdAt
       FROM payment_attempts WHERE order_id = ? ORDER BY id DESC LIMIT 20`, [id],
    );
    const [issues] = await pool.query(
      `SELECT id, kind, amount, transaction_id AS transactionId, status, resolution, refund_ref AS refundRef, note
       FROM payment_issues WHERE order_id = ? ORDER BY id`, [id],
    );
    return res.json({ order: orderRows[0], items, attempts, issues });
  } catch (err) {
    console.error('[admin/orders/detail]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/**
 * PUT /api/admin/orders/:id/cancel  { reason?, refundRef? }
 * Đơn đã trả tiền: gỡ khóa học và ghi một khoản cần hoàn (payment_issues) — có refundRef nghĩa là đã hoàn xong.
 * Không có bước này thì học viên mất khóa học mà không ai biết tiền đã trả lại hay chưa.
 */
async function adminCancelOrder(req, res) {
  const id = parseInt(req.params.id, 10);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 255) : '';
  const refundRef = typeof req.body?.refundRef === 'string' ? req.body.refundRef.trim().slice(0, 100) : '';
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Khóa dòng đơn → không chen ngang markOrderPaid, 2 lần hủy đồng thời không trừ số học viên 2 lần
    const [[order]] = await conn.query(
      'SELECT id, user_id, order_code, status, total_amount, payment_method, transaction_id FROM orders WHERE id = ? FOR UPDATE', [id],
    );
    if (!order) {
      await conn.rollback();
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    }
    if (!['PENDING', 'PAID'].includes(order.status)) {
      await conn.rollback();
      return res.status(409).json({ message: 'Đơn hàng này đã kết thúc, không thể hủy' });
    }
    if (order.status === 'PAID' && !reason) {
      await conn.rollback();
      return res.status(400).json({ message: 'Ghi lý do hủy đơn đã thanh toán — học viên sẽ nhận được lý do này' });
    }

    // Đơn nằm trong khoản chi trả CHƯA chuyển: hủy ngay sẽ làm admin chuyển thừa tiền → phải hủy khoản đó trước.
    // Đã chuyển rồi thì vẫn hủy được, phần đã trả được khấu trừ vào lần chi trả sau của giảng viên.
    const [[waiting]] = await conn.query(
      `SELECT p.id, u.full_name AS name FROM order_items oi
       JOIN instructor_payouts p ON p.id = oi.payout_id AND p.status = 'PENDING'
       JOIN users u ON u.id = p.instructor_id
       WHERE oi.order_id = ? LIMIT 1`, [id],
    );
    if (waiting) {
      await conn.rollback();
      return res.status(409).json({
        message: `Đơn đang nằm trong khoản chi trả chờ chuyển cho ${waiting.name}. Hủy khoản chi trả đó trước khi hủy đơn.`,
        code: 'ORDER_IN_PENDING_PAYOUT',
      });
    }

    await conn.query("UPDATE orders SET status = 'CANCELLED', cancel_reason = ? WHERE id = ?", [reason || 'Quản trị viên đã hủy đơn', id]);

    const needsRefund = order.status === 'PAID' && Number(order.total_amount) > 0;
    let lostSales = [];
    if (needsRefund) {
      await conn.query(
        `INSERT INTO payment_issues (order_id, kind, amount, provider, transaction_id, note, status, resolution, refund_ref, resolved_by, resolved_at)
         VALUES (?, 'CANCELLED_PAID', ?, ?, ?, ?, ?, ?, ?, ?, IF(?, NOW(), NULL))`,
        [id, order.total_amount, order.payment_method, order.transaction_id ?? order.order_code, reason,
          refundRef ? 'RESOLVED' : 'OPEN', refundRef ? 'REFUNDED' : null, refundRef || null, refundRef ? req.user.id : null, Boolean(refundRef)],
      );
      [lostSales] = await conn.query(
        `SELECT instructor_id AS instructorId, SUM(instructor_earning) AS earning, GROUP_CONCAT(course_title SEPARATOR ', ') AS courses
         FROM order_items WHERE order_id = ? AND instructor_id IS NOT NULL AND instructor_earning > 0 GROUP BY instructor_id`, [id],
      );
    }

    if (order.status === 'PAID') {
      const [items] = await conn.query('SELECT course_id FROM order_items WHERE order_id = ?', [id]);
      for (const item of items) {
        const [removed] = await conn.query(
          'DELETE FROM enrollments WHERE user_id = ? AND course_id = ? AND order_id = ?',
          [order.user_id, item.course_id, id],
        );
        // Chỉ trừ khi đơn này thật sự tạo ra enrollment
        if (removed.affectedRows) {
          await conn.query('UPDATE courses SET student_count = GREATEST(0, student_count - 1) WHERE id = ?', [item.course_id]);
          // Không còn là học viên → đánh giá (đang hiển thị) không còn được tính vào điểm khóa học.
          // Đánh giá đã bị ẩn do kiểm duyệt thì giữ lại để không lách được việc ẩn bằng cách mua lại.
          const [dropped] = await conn.query(
            "DELETE FROM reviews WHERE user_id = ? AND course_id = ? AND status = 'VISIBLE'",
            [order.user_id, item.course_id],
          );
          if (dropped.affectedRows) {
            await conn.query(
              `UPDATE courses
               SET rating       = COALESCE((SELECT ROUND(AVG(rating),2) FROM reviews WHERE course_id=? AND status='VISIBLE'), 0),
                   review_count = (SELECT COUNT(*) FROM reviews WHERE course_id=? AND status='VISIBLE')
               WHERE id = ?`,
              [item.course_id, item.course_id, item.course_id],
            );
          }
        }
      }
    }
    await conn.commit();

    createNotification(order.user_id, {
      type:  'order_cancelled',
      title: 'Đơn hàng đã bị hủy',
      body:  [
        `Đơn hàng #${order.order_code} đã bị quản trị viên hủy${order.status === 'PAID' ? ' và khóa học đã được gỡ khỏi tài khoản của bạn' : ''}.`,
        reason && `Lý do: ${reason}.`,
        needsRefund && (refundRef ? `Đã hoàn ${vnd(order.total_amount)} (mã GD ${refundRef}).` : `Khoản ${vnd(order.total_amount)} đang chờ hoàn lại.`),
      ].filter(Boolean).join(' '),
      link:  '/me/orders',
    });
    for (const s of lostSales) {
      createNotification(s.instructorId, {
        type:  'sale_cancelled',
        title: 'Một lượt mua đã bị hủy',
        body:  `Đơn chứa "${s.courses}" đã bị hủy, phần ${vnd(s.earning)} của bạn được trừ khỏi số dư.`,
        link:  '/instructor/revenue',
      });
    }
    return res.json({ ok: true, refundPending: needsRefund && !refundRef });
  } catch (err) {
    await conn.rollback();
    console.error('[admin/orders/cancel]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally {
    conn.release();
  }
}

async function adminExportOrders(req, res) {
  const { search = '', status = '', dateFrom, dateTo } = req.query;
  const wheres = []; const params = [];
  if (search.trim()) { wheres.push('(o.order_code LIKE ? OR u.email LIKE ?)'); params.push(`%${search.trim()}%`, `%${search.trim()}%`); }
  if (status)   { wheres.push('o.status = ?'); params.push(status.toUpperCase()); }
  if (dateFrom) { wheres.push('o.created_at >= ?'); params.push(dateFrom); }
  if (dateTo)   { wheres.push('o.created_at <= ?'); params.push(`${dateTo} 23:59:59`); }
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

  try {
    const [rows] = await pool.query(
      `SELECT o.order_code, u.full_name AS userName, u.email,
              o.total_amount, o.status, o.payment_method, o.transaction_id,
              o.created_at, o.paid_at,
              (SELECT GROUP_CONCAT(CONCAT(oi.course_title, ' — ', COALESCE(i.full_name, c.instructor_name, 'Nền tảng')) ORDER BY oi.id SEPARATOR '; ')
               FROM order_items oi LEFT JOIN courses c ON c.id = oi.course_id
               LEFT JOIN users i ON i.id = COALESCE(oi.instructor_id, c.instructor_id)
               WHERE oi.order_id = o.id) AS courses,
              (SELECT SUM(oi.payment_fee) FROM order_items oi WHERE oi.order_id = o.id) AS fee,
              (SELECT SUM(oi.instructor_earning) FROM order_items oi WHERE oi.order_id = o.id) AS earning
       FROM orders o JOIN users u ON u.id = o.user_id
       ${where} ORDER BY o.created_at DESC LIMIT 5000`,
      params,
    );

    const header = 'Mã đơn,Khách hàng,Email,Số tiền (VND),Trạng thái,Phương thức,Mã GD,Ngày tạo,Ngày thanh toán,Khóa học — Giảng viên,Phí cổng,Giảng viên nhận\n';
    const body   = rows.map(r =>
      [r.order_code, csvCell(r.userName), csvCell(r.email), r.total_amount, r.status,
       csvCell(r.payment_method), csvCell(r.transaction_id),
       new Date(r.created_at).toLocaleString('vi-VN'),
       r.paid_at ? new Date(r.paid_at).toLocaleString('vi-VN') : '',
       csvCell(r.courses), r.status === 'PAID' ? r.fee : '', r.status === 'PAID' ? (r.earning ?? 0) : ''].join(','),
    ).join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="orders_${Date.now()}.csv"`);
    return res.send('﻿' + header + body);
  } catch (err) {
    console.error('[admin/orders/export]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

// Manual confirm — for pending orders paid through an out-of-band channel (e.g. bank transfer)
async function adminConfirmOrder(req, res) {
  const id = parseInt(req.params.id, 10);
  try {
    const [[order]] = await pool.query(`SELECT ${ORDER_COLS} FROM orders WHERE id = ?`, [id]);
    if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });

    // Học viên có thể đã trả qua cổng mà server chưa hay → ghi nhận đúng giao dịch thật (có phí cổng), không phải "xác nhận tay"
    await checkOpenAttempts(order);
    const { changed } = await markOrderPaid(id, { transactionId: `ADMIN-${req.user.id}`, paymentMethod: 'MANUAL' });
    if (changed) {
      announcePaid(order, `Đơn hàng #${order.order_code} đã được admin xác nhận thanh toán. Bắt đầu học ngay!`);
      return res.json({ ok: true });
    }
    const [[now]] = await pool.query('SELECT status FROM orders WHERE id = ?', [id]);
    if (order.status === 'PENDING' && now.status === 'PAID') return res.json({ ok: true, paidByGateway: true });
    return res.status(400).json({ message: 'Đơn hàng không còn ở trạng thái chờ thanh toán' });
  } catch (err) {
    console.error('[admin/orders/confirm]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ─────────────────────────────────────────────────────────────────
   UC26 — Review moderation
   ───────────────────────────────────────────────────────────────── */
async function adminListReviews(req, res) {
  const { status = '', page = 1, limit = 15, type = 'course' } = req.query;
  const p = Math.max(1, parseInt(page, 10) || 1);
  const lim = Math.min(50, Math.max(10, parseInt(limit, 10) || 0));
  const offset = (p - 1) * lim;

  const wheres = []; const params = [];
  if (status) { wheres.push('r.status = ?'); params.push(status.toUpperCase()); }
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

  try {
    let countRows, rows;
    if (type === 'site') {
      [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM site_reviews r ${where}`, params);
      [rows] = await pool.query(
        `SELECT r.id, r.rating, r.comment, r.status, r.created_at,
                u.full_name AS userName, u.email, NULL AS courseTitle, NULL AS courseSlug, 'site' AS type
         FROM site_reviews r JOIN users u ON u.id = r.user_id
         ${where} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`,
        [...params, lim, offset],
      );
    } else {
      [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM reviews r ${where}`, params);
      [rows] = await pool.query(
        `SELECT r.id, r.rating, r.comment, r.status, r.created_at, r.instructor_reply AS reply,
                u.full_name AS userName, u.email,
                c.title AS courseTitle, c.slug AS courseSlug, 'course' AS type
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         JOIN courses c ON c.id = r.course_id
         ${where} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`,
        [...params, lim, offset],
      );
    }
    return res.json({ reviews: rows, total: countRows[0].total, page: p, totalPages: Math.ceil(countRows[0].total / lim) });
  } catch (err) {
    console.error('[admin/reviews/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

async function adminUpdateReviewStatus(req, res) {
  const id = parseInt(req.params.id, 10);
  const { status, type = 'course' } = req.body;
  if (!['VISIBLE','HIDDEN'].includes(status)) return res.status(400).json({ message: 'Status không hợp lệ' });

  try {
    const table = type === 'site' ? 'site_reviews' : 'reviews';
    await pool.query(`UPDATE ${table} SET status = ? WHERE id = ?`, [status, id]);

    if (type === 'course') {
      const [rows] = await pool.query('SELECT course_id FROM reviews WHERE id = ?', [id]);
      if (rows.length) {
        const cId = rows[0].course_id;
        await pool.query(
          `UPDATE courses
           SET rating       = COALESCE((SELECT ROUND(AVG(rating),2) FROM reviews WHERE course_id=? AND status='VISIBLE'), 0),
               review_count = (SELECT COUNT(*) FROM reviews WHERE course_id=? AND status='VISIBLE')
           WHERE id = ?`,
          [cId, cId, cId],
        );
      }
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/reviews/status]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = {
  dashboard, courseInputError,
  adminListCourses, adminExportCourses, adminGetCourse, adminCreateCourse, adminUpdateCourse, adminDeleteCourse, adminReorderCourses,
  adminApproveCourse, adminRejectCourse, adminListInstructors,
  adminListLessons, adminCreateLesson, adminUpdateLesson, adminReorderLessons, adminDeleteLesson, adminSetLessonVisibility,
  adminListCategories, adminCreateCategory, adminUpdateCategory, adminDeleteCategory,
  adminListUsers, adminCreateUser, adminUpdateUserStatus, adminUpdateUserRole, adminUsersImpact,
  adminBulkUsers, adminExportUsers, adminGetUserEnrollments, adminListVideoAccess,
  adminListOrders, adminExportOrders, adminGetOrder, adminCancelOrder, adminConfirmOrder,
  adminListReviews, adminUpdateReviewStatus,
};
