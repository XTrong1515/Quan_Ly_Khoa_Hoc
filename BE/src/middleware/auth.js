const pool = require('../config/db');
const { verifyAccess } = require('../utils/jwt');
const { SESSION_ENDED } = require('../services/sessions');

async function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Chưa đăng nhập' });
  }

  let decoded;
  try {
    decoded = verifyAccess(header.slice(7)); // { id, email, role }
  } catch {
    return res.status(401).json({ message: 'Token không hợp lệ hoặc đã hết hạn' });
  }

  // Đọc trạng thái thật: khóa tài khoản / đổi quyền có hiệu lực ngay, không phải đợi access token hết hạn.
  // Token có sid (id phiên): phiên bị thu hồi (vượt giới hạn thiết bị, đổi mật khẩu, đăng xuất) → hết quyền ngay.
  // Cùng một truy vấn theo khóa chính nên gần như không tốn thêm. Token cũ chưa có sid: chỉ kiểm tra tài khoản.
  const sid = Number.isInteger(decoded.sid) ? decoded.sid : null;
  const [[account]] = await pool.query(
    `SELECT u.role, u.status,
            ${sid ? 'EXISTS (SELECT 1 FROM refresh_tokens rt WHERE rt.id = ? AND rt.user_id = u.id AND rt.revoked = FALSE AND rt.expires_at > NOW())' : '1'} AS live
     FROM users u WHERE u.id = ?`,
    sid ? [sid, decoded.id] : [decoded.id],
  );
  if (!account || account.status !== 'ACTIVE') {
    return res.status(401).json({ message: 'Tài khoản không còn hoạt động' });
  }
  if (!Number(account.live)) {
    return res.status(401).json({ message: SESSION_ENDED, code: 'SESSION_REVOKED' });
  }
  req.user = { ...decoded, role: account.role };
  return next();
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'ADMIN') {
    return res.status(403).json({ message: 'Không có quyền truy cập' });
  }
  next();
}

/** Cho phép khi role thuộc danh sách, vd requireRole('INSTRUCTOR', 'ADMIN'). */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) {
      return res.status(403).json({ message: 'Không có quyền truy cập' });
    }
    next();
  };
}

module.exports = { authMiddleware, requireAdmin, requireRole };
