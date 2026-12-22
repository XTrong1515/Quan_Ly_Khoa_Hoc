/**
 * Phiên đăng nhập = một dòng refresh_tokens (mỗi thiết bị / trình duyệt đăng nhập tạo một phiên).
 *
 * Giới hạn thiết bị: mỗi tài khoản giữ tối đa MAX_DEVICES phiên còn hiệu lực (mặc định 2; 0 = không giới hạn).
 * Đăng nhập trên thiết bị mới luôn thành công — phiên CŨ NHẤT bị thu hồi. Access token mang `sid` (id phiên),
 * authMiddleware kiểm tra phiên còn sống ở mỗi request → thiết bị bị đẩy ra mất quyền ngay, không đợi
 * access token (15 phút) hết hạn. Mục đích: hạn chế dùng chung một tài khoản đã mua khóa học.
 */
const pool = require('../config/db');
const { signRefresh } = require('../utils/jwt');

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Đọc mỗi lần gọi để test / cấu hình đổi được lúc chạy. */
const maxDevices = () => {
  const n = Number(process.env.MAX_DEVICES ?? 2);
  return Number.isInteger(n) && n >= 0 ? n : 2;
};

/** Thu hồi các phiên còn hiệu lực vượt quá giới hạn (giữ các phiên mới nhất). Trả số phiên bị thu hồi. */
async function enforceDeviceLimit(userId) {
  const max = maxDevices();
  if (!max) return 0;
  const [rows] = await pool.query(
    'SELECT id FROM refresh_tokens WHERE user_id = ? AND revoked = FALSE AND expires_at > NOW() ORDER BY id DESC',
    [userId],
  );
  const evict = rows.slice(max).map((r) => r.id);
  if (evict.length) await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE id IN (?)', [evict]);
  return evict.length;
}

/** Thiết bị và mạng của request, cắt vừa cột trong refresh_tokens. */
const deviceOf = (req) => ({
  userAgent: req.get('user-agent')?.slice(0, 255) ?? null,
  ip: req.ip?.slice(0, 45) ?? null,
});

/** Tạo phiên mới cho lần đăng nhập / đăng ký → { refreshToken, sid }. */
async function createSession(userId, { userAgent = null, ip = null } = {}) {
  const refreshToken = signRefresh({ id: userId });
  const [result] = await pool.query(
    'INSERT INTO refresh_tokens (user_id, token, expires_at, user_agent, ip, last_used_at) VALUES (?, ?, ?, ?, ?, NOW())',
    [userId, refreshToken, new Date(Date.now() + REFRESH_TTL_MS), userAgent, ip],
  );
  await enforceDeviceLimit(userId);
  return { refreshToken, sid: result.insertId };
}

/** Ghi lần dùng gần nhất — gọi khi làm mới access token (≤ 15 phút / lần), không ghi ở mỗi request. */
async function touchSession(sid, { userAgent, ip }) {
  await pool.query('UPDATE refresh_tokens SET last_used_at = NOW(), user_agent = ?, ip = ? WHERE id = ?', [userAgent, ip, sid]);
}

const SESSION_HISTORY_DAYS = 30;
const SESSION_HISTORY_LIMIT = 50;

/** Các lần đăng nhập 30 ngày gần đây của một tài khoản, đang hoạt động trước. Không bao giờ trả token. */
async function listSessions(userId) {
  const where = 'user_id = ? AND created_at > NOW() - INTERVAL ? DAY';
  const [[{ total, active }]] = await pool.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(revoked = FALSE AND expires_at > NOW()), 0) AS active FROM refresh_tokens WHERE ${where}`,
    [userId, SESSION_HISTORY_DAYS],
  );
  const [rows] = await pool.query(
    `SELECT id, user_agent AS userAgent, ip, created_at AS createdAt, last_used_at AS lastUsedAt,
            (revoked = FALSE AND expires_at > NOW()) AS active
     FROM refresh_tokens WHERE ${where} ORDER BY active DESC, id DESC LIMIT ?`,
    [userId, SESSION_HISTORY_DAYS, SESSION_HISTORY_LIMIT],
  );
  return {
    sessions: rows.map((r) => ({ ...r, active: Boolean(r.active) })),
    active: Number(active), total: Number(total), maxDevices: maxDevices(), days: SESSION_HISTORY_DAYS,
  };
}

/** Thông báo khi phiên đã bị thu hồi (đăng nhập ở thiết bị khác, đổi mật khẩu, đăng xuất). */
const SESSION_ENDED = 'Phiên đăng nhập đã kết thúc — tài khoản vừa đăng nhập trên thiết bị khác hoặc đã đổi mật khẩu. Vui lòng đăng nhập lại.';

module.exports = {
  createSession, touchSession, listSessions, deviceOf, enforceDeviceLimit, maxDevices, SESSION_ENDED, REFRESH_TTL_MS,
};
