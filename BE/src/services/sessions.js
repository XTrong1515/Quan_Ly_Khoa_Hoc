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

/** Tạo phiên mới cho lần đăng nhập / đăng ký → { refreshToken, sid }. */
async function createSession(userId) {
  const refreshToken = signRefresh({ id: userId });
  const [result] = await pool.query(
    'INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES (?, ?, ?)',
    [userId, refreshToken, new Date(Date.now() + REFRESH_TTL_MS)],
  );
  await enforceDeviceLimit(userId);
  return { refreshToken, sid: result.insertId };
}

/** Thông báo khi phiên đã bị thu hồi (đăng nhập ở thiết bị khác, đổi mật khẩu, đăng xuất). */
const SESSION_ENDED = 'Phiên đăng nhập đã kết thúc — tài khoản vừa đăng nhập trên thiết bị khác hoặc đã đổi mật khẩu. Vui lòng đăng nhập lại.';

module.exports = { createSession, enforceDeviceLimit, maxDevices, SESSION_ENDED, REFRESH_TTL_MS };
