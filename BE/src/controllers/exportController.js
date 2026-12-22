/**
 * Xuất báo cáo của trang quản trị: ?format=xlsx (Excel, có định dạng) | csv (dữ liệu thô).
 * Dùng chung bộ lọc với danh sách trên màn hình (services/admin-filters.js).
 */
const pool = require('../config/db');
const { sendReport, vnDateTime, isoDay } = require('../services/report');
const { courseFilters, userFilters, orderFilters } = require('../services/admin-filters');

const MAX_ROWS = 10_000;

/* ── Nhãn tiếng Việt, khớp với giao diện (FE status-badge.jsx, lib/format.js) ── */
const ORDER_STATUS = { PAID: 'Đã thanh toán', PENDING: 'Chờ thanh toán', FAILED: 'Thất bại', CANCELLED: 'Đã hủy' };
const COURSE_STATUS = { PUBLISHED: 'Đã xuất bản', PENDING_REVIEW: 'Chờ duyệt', DRAFT: 'Nháp', REJECTED: 'Bị từ chối', ARCHIVED: 'Lưu trữ' };
const LEVEL = { BEGINNER: 'Cơ bản', INTERMEDIATE: 'Trung cấp', ADVANCED: 'Nâng cao' };
const ROLE = { USER: 'Học viên', INSTRUCTOR: 'Giảng viên', ADMIN: 'Quản trị viên' };
const USER_STATUS = { ACTIVE: 'Hoạt động', LOCKED: 'Khóa' };
const METHOD = { ZALOPAY: 'ZaloPay', VNPAY: 'VNPay', FREE: 'Miễn phí', MANUAL: 'Admin xác nhận tay' };
const TONE = {
  PAID: 'good', PUBLISHED: 'good', ACTIVE: 'good', PENDING: 'wait', PENDING_REVIEW: 'wait',
  FAILED: 'bad', REJECTED: 'bad', LOCKED: 'bad', CANCELLED: 'muted', DRAFT: 'muted', ARCHIVED: 'muted',
};
const statusTone = (r) => TONE[r.status];
const methodLabel = (r) => (String(r.transaction_id ?? '').startsWith('ADMIN-') ? METHOD.MANUAL : METHOD[r.payment_method] ?? r.payment_method);
const payoutLabel = (r) => {
  if (r.status !== 'PAID' || !Number(r.earning)) return '';
  return { PAID: 'Đã chuyển', PENDING: 'Chờ chuyển khoản' }[r.payoutStatus] ?? 'Chưa chi trả';
};

/** Phần đầu báo cáo: ai xuất, lúc nào, đang lọc gì, có bị cắt bớt không. */
function meta(req, filters, rows) {
  const active = filters.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
  return [
    ['Xuất lúc', `${vnDateTime(new Date())} bởi ${req.user.email}`],
    ['Bộ lọc', active.length ? active.join(' · ') : 'Tất cả'],
    ...(rows.length === MAX_ROWS ? [['Lưu ý', `Chỉ gồm ${MAX_ROWS.toLocaleString('vi-VN')} dòng mới nhất, hãy lọc hẹp hơn để lấy phần còn lại`]] : []),
  ];
}

const handler = (tag, build) => async (req, res) => {
  try {
    const { report, filename } = await build(req);
    return await sendReport(res, report, { format: req.query.format, filename });
  } catch (err) {
    console.error(`[admin/${tag}/export]`, err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
};

/* ── Đơn hàng ─────────────────────────────────────────────────── */
const exportOrders = handler('orders', async (req) => {
  const q = req.query;
  const { where, params } = orderFilters(q);
  const [rows] = await pool.query(
    `SELECT o.id, o.order_code, u.full_name AS userName, u.email, o.total_amount, o.status, o.payment_method,
            o.transaction_id, o.created_at, o.paid_at, o.cancel_reason
     FROM orders o JOIN users u ON u.id = o.user_id
     ${where} ORDER BY o.created_at DESC, o.id DESC LIMIT ?`, [...params, MAX_ROWS],
  );
  const [items] = rows.length ? await pool.query(
    `SELECT oi.order_id, oi.course_title AS title, oi.price, oi.payment_fee AS fee, oi.commission_rate AS rate,
            oi.instructor_earning AS earning, COALESCE(i.full_name, c.instructor_name, 'Nền tảng') AS instructor, p.status AS payoutStatus
     FROM order_items oi LEFT JOIN courses c ON c.id = oi.course_id
     LEFT JOIN users i ON i.id = COALESCE(oi.instructor_id, c.instructor_id)
     LEFT JOIN instructor_payouts p ON p.id = oi.payout_id
     WHERE oi.order_id IN (?) ORDER BY oi.id`, [rows.map((r) => r.id)],
  ) : [[]];

  const byOrder = new Map(rows.map((r) => [r.id, []]));
  items.forEach((i) => byOrder.get(i.order_id).push(i));
  const lines = [];
  for (const r of rows) {
    const own = byOrder.get(r.id);
    // Tiền chỉ được chia khi đơn đã thanh toán; đơn khác để trống thay vì ghi 0
    const paid = r.status === 'PAID';
    const sum = (key) => (paid ? own.reduce((s, i) => s + Number(i[key] ?? 0), 0) : null);
    Object.assign(r, {
      statusText: ORDER_STATUS[r.status], method: methodLabel(r), count: own.length,
      courses: own.map((i) => i.title).join('; '), instructors: [...new Set(own.map((i) => i.instructor))].join('; '),
      fee: sum('fee'), earning: sum('earning'),
    });
    r.platform = paid ? Number(r.total_amount) - r.fee - r.earning : null;
    own.forEach((i) => lines.push({
      code: r.order_code, paid_at: r.paid_at, buyer: r.userName, status: r.status, statusText: r.statusText,
      title: i.title, instructor: i.instructor, price: i.price,
      fee: paid ? i.fee : null, rate: paid && i.rate != null ? Number(i.rate) / 100 : null, earning: paid ? Number(i.earning ?? 0) : null,
      platform: paid ? Number(i.price) - Number(i.fee) - Number(i.earning ?? 0) : null,
      payout: payoutLabel({ ...i, status: r.status }),
    }));
  }
  const summary = Object.keys(ORDER_STATUS).map((status) => {
    const own = rows.filter((r) => r.status === status);
    return { status, statusText: ORDER_STATUS[status], count: own.length, amount: own.reduce((s, r) => s + Number(r.total_amount), 0), share: rows.length ? own.length / rows.length : 0 };
  }).filter((r) => r.count);

  return {
    filename: 'Don-hang',
    report: {
      title: 'Báo cáo đơn hàng',
      meta: meta(req, [['Trạng thái', ORDER_STATUS[String(q.status ?? '').toUpperCase()]], ['Tìm', q.search], ['Từ ngày', q.dateFrom], ['Đến ngày', q.dateTo]], rows),
      sheets: [
        { name: 'Đơn hàng', rows, columns: [
          { header: 'Mã đơn', key: 'order_code' },
          { header: 'Ngày tạo', key: 'created_at', type: 'datetime' },
          { header: 'Ngày thanh toán', key: 'paid_at', type: 'datetime' },
          { header: 'Khách hàng', key: 'userName' },
          { header: 'Email', key: 'email' },
          { header: 'Số khóa', key: 'count', type: 'int', total: true },
          { header: 'Khóa học', key: 'courses' },
          { header: 'Giảng viên', key: 'instructors' },
          { header: 'Trạng thái', key: 'statusText', tone: statusTone },
          { header: 'Phương thức', key: 'method' },
          { header: 'Mã giao dịch', key: 'transaction_id' },
          { header: 'Tổng tiền (đ)', key: 'total_amount', type: 'money', total: true },
          { header: 'Phí cổng (đ)', key: 'fee', type: 'money', total: true },
          { header: 'Giảng viên nhận (đ)', key: 'earning', type: 'money', total: true },
          { header: 'Nền tảng nhận (đ)', key: 'platform', type: 'money', total: true },
          { header: 'Lý do hủy', key: 'cancel_reason' },
        ] },
        { name: 'Khóa học trong đơn', rows: lines, note: 'mỗi dòng là một khóa học; phần chia chỉ có ở đơn đã thanh toán', columns: [
          { header: 'Mã đơn', key: 'code' },
          { header: 'Ngày thanh toán', key: 'paid_at', type: 'datetime' },
          { header: 'Khách hàng', key: 'buyer' },
          { header: 'Khóa học', key: 'title' },
          { header: 'Giảng viên', key: 'instructor' },
          { header: 'Trạng thái đơn', key: 'statusText', tone: statusTone },
          { header: 'Giá bán (đ)', key: 'price', type: 'money', total: true },
          { header: 'Phí cổng (đ)', key: 'fee', type: 'money', total: true },
          { header: 'Hoa hồng nền tảng', key: 'rate', type: 'percent' },
          { header: 'Giảng viên nhận (đ)', key: 'earning', type: 'money', total: true },
          { header: 'Nền tảng nhận (đ)', key: 'platform', type: 'money', total: true },
          { header: 'Chi trả giảng viên', key: 'payout' },
        ] },
        { name: 'Theo trạng thái', rows: summary, filter: false, columns: [
          { header: 'Trạng thái', key: 'statusText', tone: statusTone, width: 24 },
          { header: 'Số đơn', key: 'count', type: 'int', total: true },
          { header: 'Tỉ trọng', key: 'share', type: 'percent' },
          { header: 'Tổng tiền (đ)', key: 'amount', type: 'money', total: true, width: 20 },
        ] },
      ],
    },
  };
});

/* ── Khóa học ─────────────────────────────────────────────────── */
const exportCourses = handler('courses', async (req) => {
  const q = req.query;
  const { where, params } = courseFilters(q);
  const [rows] = await pool.query(
    `SELECT c.id, c.title, COALESCE(i.full_name, c.instructor_name) AS instructor, i.email AS instructorEmail, cat.name AS category,
            c.price, c.level, c.status, c.student_count, c.total_lessons, c.review_count, c.created_at, c.updated_at,
            IF(c.review_count > 0, c.rating, NULL) AS rating, COALESCE(s.sold, 0) AS sold, COALESCE(s.gross, 0) AS gross
     FROM courses c LEFT JOIN categories cat ON cat.id = c.category_id LEFT JOIN users i ON i.id = c.instructor_id
     LEFT JOIN (SELECT oi.course_id, COUNT(*) AS sold, SUM(oi.price) AS gross FROM order_items oi
                JOIN orders o ON o.id = oi.order_id AND o.status = 'PAID' GROUP BY oi.course_id) s ON s.course_id = c.id
     ${where} ORDER BY c.created_at DESC, c.id DESC LIMIT ?`, [...params, MAX_ROWS],
  );
  rows.forEach((r) => Object.assign(r, { statusText: COURSE_STATUS[r.status], levelText: LEVEL[r.level] }));
  const [[cat]] = q.category ? await pool.query('SELECT name FROM categories WHERE id = ?', [Number(q.category) || 0]) : [[]];
  return {
    filename: 'Khoa-hoc',
    report: {
      title: 'Báo cáo khóa học',
      meta: meta(req, [['Trạng thái', COURSE_STATUS[String(q.status ?? '').toUpperCase()]], ['Danh mục', cat?.name],
        ['Trình độ', LEVEL[String(q.level ?? '').toUpperCase()]], ['Tìm', q.search], ['Mã khóa', q.courseId]], rows),
      sheets: [{ name: 'Khóa học', rows, columns: [
        { header: 'Mã khóa', key: 'id', type: 'id' },
        { header: 'Tên khóa học', key: 'title' },
        { header: 'Giảng viên', key: 'instructor' },
        { header: 'Email giảng viên', key: 'instructorEmail' },
        { header: 'Danh mục', key: 'category' },
        { header: 'Trình độ', key: 'levelText' },
        { header: 'Trạng thái', key: 'statusText', tone: statusTone },
        { header: 'Giá (đ)', key: 'price', type: 'money' },
        { header: 'Số bài', key: 'total_lessons', type: 'int', total: true },
        { header: 'Học viên', key: 'student_count', type: 'int', total: true },
        { header: 'Lượt bán', key: 'sold', type: 'int', total: true },
        { header: 'Doanh thu (đ)', key: 'gross', type: 'money', total: true },
        { header: 'Điểm', key: 'rating', type: 'rating' },
        { header: 'Lượt đánh giá', key: 'review_count', type: 'int', total: true },
        { header: 'Ngày tạo', key: 'created_at', type: 'date' },
        { header: 'Cập nhật', key: 'updated_at', type: 'date' },
      ] }],
    },
  };
});

/* ── Người dùng ───────────────────────────────────────────────── */
const exportUsers = handler('users', async (req) => {
  const q = req.query;
  const { where, params } = userFilters(q);
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.role, u.status, u.created_at,
            COALESCE(e.n, 0) AS enrollments, COALESCE(e.done, 0) AS completed,
            COALESCE(o.n, 0) AS orders, COALESCE(o.spent, 0) AS spent, o.lastPaid
     FROM users u
     LEFT JOIN (SELECT user_id, COUNT(*) AS n, COUNT(completed_at) AS done FROM enrollments GROUP BY user_id) e ON e.user_id = u.id
     LEFT JOIN (SELECT user_id, COUNT(*) AS n, SUM(total_amount) AS spent, MAX(paid_at) AS lastPaid
                FROM orders WHERE status = 'PAID' GROUP BY user_id) o ON o.user_id = u.id
     ${where} ORDER BY u.created_at DESC, u.id DESC LIMIT ?`, [...params, MAX_ROWS],
  );
  rows.forEach((r) => Object.assign(r, { roleText: ROLE[r.role], statusText: USER_STATUS[r.status] }));
  return {
    filename: 'Nguoi-dung',
    report: {
      title: 'Báo cáo người dùng',
      meta: meta(req, [['Vai trò', ROLE[String(q.role ?? '').toUpperCase()]], ['Trạng thái', USER_STATUS[String(q.status ?? '').toUpperCase()]], ['Tìm', q.search]], rows),
      sheets: [{ name: 'Người dùng', rows, columns: [
        { header: 'Mã', key: 'id', type: 'id' },
        { header: 'Họ tên', key: 'full_name' },
        { header: 'Email', key: 'email' },
        { header: 'Vai trò', key: 'roleText' },
        { header: 'Trạng thái', key: 'statusText', tone: statusTone },
        { header: 'Ngày tham gia', key: 'created_at', type: 'date' },
        { header: 'Khóa đang có', key: 'enrollments', type: 'int', total: true },
        { header: 'Khóa hoàn thành', key: 'completed', type: 'int', total: true },
        { header: 'Đơn đã trả', key: 'orders', type: 'int', total: true },
        { header: 'Tổng chi (đ)', key: 'spent', type: 'money', total: true },
        { header: 'Mua gần nhất', key: 'lastPaid', type: 'datetime' },
      ] }],
    },
  };
});

/* ── Doanh thu (trang Tổng quan) ──────────────────────────────── */
const RANGES = [7, 30, 60, 365];

const exportRevenue = handler('revenue', async (req) => {
  const range = RANGES.includes(Number(req.query.range)) ? Number(req.query.range) : 30;
  const day = (offset) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - offset); return d; };
  const from = day(range - 1); const to = day(-1); const before = day(2 * range - 1);
  // Cùng cách tính với biểu đồ: đơn đã thanh toán, theo ngày thanh toán
  const SPLIT = `COUNT(DISTINCT o.id) AS orders, COUNT(*) AS sold, SUM(oi.price) AS gross, SUM(oi.payment_fee) AS fee,
                 SUM(COALESCE(oi.instructor_earning, 0)) AS earning, SUM(oi.price - oi.payment_fee - COALESCE(oi.instructor_earning, 0)) AS platform`;
  const FROM = `FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'PAID' AND o.paid_at >= ? AND o.paid_at < ?`;
  const run = async (sql, params) => (await pool.query(sql, params))[0];
  const [days, courses, instructors, [previous]] = await Promise.all([
    run(`SELECT DATE_FORMAT(o.paid_at, '%Y-%m-%d') AS day, ${SPLIT} ${FROM} GROUP BY day`, [from, to]),
    run(`SELECT oi.course_id, MAX(COALESCE(c.title, oi.course_title)) AS title, MAX(COALESCE(i.full_name, c.instructor_name)) AS instructor, ${SPLIT}
         ${FROM} LEFT JOIN courses c ON c.id = oi.course_id LEFT JOIN users i ON i.id = oi.instructor_id
         GROUP BY oi.course_id ORDER BY gross DESC, sold DESC`, [from, to]),
    run(`SELECT oi.instructor_id, MAX(i.full_name) AS name, MAX(i.email) AS email, ${SPLIT}
         ${FROM} LEFT JOIN users i ON i.id = oi.instructor_id GROUP BY oi.instructor_id ORDER BY gross DESC, sold DESC`, [from, to]),
    run(`SELECT ${SPLIT} ${FROM}`, [before, from]),
  ]);

  const byDay = new Map(days.map((r) => [r.day, r]));
  const EMPTY = { orders: 0, sold: 0, gross: 0, fee: 0, earning: 0, platform: 0 };
  const daily = Array.from({ length: range }, (_, i) => { const d = day(range - 1 - i); return { ...EMPTY, ...byDay.get(isoDay(d)), date: d }; });
  const total = (key) => daily.reduce((s, r) => s + Number(r[key]), 0);
  const gross = total('gross'); const orders = total('orders'); const prev = Number(previous.gross ?? 0);
  courses.forEach((r) => { r.share = gross ? Number(r.gross) / gross : 0; });
  instructors.forEach((r) => { if (r.instructor_id == null) r.name = 'Nền tảng (không gắn giảng viên)'; });

  const vn = (d) => d.toLocaleDateString('vi-VN');
  const split = [
    { header: 'Lượt bán', key: 'sold', type: 'int', total: true },
    { header: 'Doanh thu (đ)', key: 'gross', type: 'money', total: true },
    { header: 'Phí cổng (đ)', key: 'fee', type: 'money', total: true },
    { header: 'Giảng viên nhận (đ)', key: 'earning', type: 'money', total: true },
    { header: 'Nền tảng nhận (đ)', key: 'platform', type: 'money', total: true },
  ];
  return {
    filename: 'Doanh-thu',
    report: {
      title: 'Báo cáo doanh thu',
      meta: [
        ['Kỳ báo cáo', `${vn(from)} đến ${vn(day(0))} (${range} ngày)`],
        ['Xuất lúc', `${vnDateTime(new Date())} bởi ${req.user.email}`],
        ['Cách tính', 'đơn đã thanh toán, theo ngày thanh toán; đơn đã hủy không được tính'],
      ],
      sheets: [
        { name: 'Tổng hợp', filter: false, columns: [
          { header: 'Chỉ tiêu', key: 'label', width: 34 },
          { header: 'Giá trị', key: 'value', type: 'mixed', width: 20 },
          { header: 'Diễn giải', key: 'note', width: 56 },
        ], rows: [
          { label: 'Doanh thu (đ)', value: gross, type: 'money', note: 'Tổng giá bán các khóa học' },
          { label: 'Phí cổng thanh toán (đ)', value: total('fee'), type: 'money', note: 'Trừ trước khi chia' },
          { label: 'Giảng viên nhận (đ)', value: total('earning'), type: 'money', note: 'Theo tỉ lệ hoa hồng tại lúc bán' },
          { label: 'Nền tảng nhận (đ)', value: total('platform'), type: 'money', note: 'Doanh thu − phí cổng − phần giảng viên' },
          { label: 'Đơn đã thanh toán', value: orders, type: 'int', note: 'Gồm cả đơn 0đ' },
          { label: 'Lượt bán khóa học', value: total('sold'), type: 'int', note: 'Một đơn có thể gồm nhiều khóa' },
          { label: 'Giá trị trung bình mỗi đơn (đ)', value: orders ? Math.round(gross / orders) : 0, type: 'money', note: 'Doanh thu / số đơn' },
          { label: 'Doanh thu kỳ trước (đ)', value: prev, type: 'money', note: `${range} ngày liền trước (${vn(before)} đến ${vn(day(range))})` },
          prev > 0
            ? { label: 'Thay đổi so với kỳ trước', value: (gross - prev) / prev, type: 'percent', note: '' }
            : { label: 'Thay đổi so với kỳ trước', value: 'Không so được', type: 'text', note: 'Kỳ trước chưa có doanh thu' },
        ] },
        { name: 'Theo ngày', csv: true, rows: daily, columns: [
          { header: 'Ngày', key: 'date', type: 'date' }, { header: 'Số đơn', key: 'orders', type: 'int', total: true }, ...split,
        ] },
        { name: 'Theo khóa học', rows: courses, columns: [
          { header: 'Khóa học', key: 'title' }, { header: 'Giảng viên', key: 'instructor' }, ...split, { header: 'Tỉ trọng', key: 'share', type: 'percent' },
        ] },
        { name: 'Theo giảng viên', rows: instructors, columns: [
          { header: 'Giảng viên', key: 'name' }, { header: 'Email', key: 'email' }, ...split,
        ] },
      ],
    },
  };
});

module.exports = { exportOrders, exportCourses, exportUsers, exportRevenue };
