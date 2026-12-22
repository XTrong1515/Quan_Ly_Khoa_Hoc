/**
 * Bộ lọc của các danh sách trong trang quản trị. Danh sách trên màn hình và file xuất ra dùng CHUNG các hàm này,
 * nên file luôn đúng những gì admin đang xem. Trả về { wheres, params, where }.
 */
const text = (v) => (v == null ? '' : String(v)).trim();

function build(rules) {
  const active = rules.filter(Boolean);
  const wheres = active.map(([sql]) => sql);
  return { wheres, params: active.flatMap(([, ...p]) => p), where: wheres.length ? `WHERE ${wheres.join(' AND ')}` : '' };
}

const like = (sql, value) => value && [sql, `%${value}%`, `%${value}%`];
const equal = (sql, value) => value && [sql, value];

const courseFilters = (q) => build([
  like('(c.title LIKE ? OR c.instructor_name LIKE ?)', text(q.search)),
  equal('c.status = ?', text(q.status).toUpperCase()),
  text(q.category) && ['c.category_id = ?', Number(q.category) || 0],
  equal('c.level = ?', text(q.level).toUpperCase()),
  text(q.courseId) && ['c.id = ?', Number(q.courseId) || 0], // link từ thông báo
]);

const userFilters = (q) => build([
  like('(u.email LIKE ? OR u.full_name LIKE ?)', text(q.search)),
  equal('u.role = ?', text(q.role).toUpperCase()),
  equal('u.status = ?', text(q.status).toUpperCase()),
]);

/** withStatus = false: bỏ riêng điều kiện trạng thái (đếm số đơn cho từng tab). */
const orderFilters = (q, { withStatus = true } = {}) => build([
  like('(o.order_code LIKE ? OR u.email LIKE ?)', text(q.search)),
  withStatus && equal('o.status = ?', text(q.status).toUpperCase()),
  equal('o.created_at >= ?', text(q.dateFrom)),
  text(q.dateTo) && ['o.created_at <= ?', `${text(q.dateTo)} 23:59:59`],
]);

module.exports = { courseFilters, userFilters, orderFilters };
