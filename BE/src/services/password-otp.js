/**
 * Mã OTP 6 số cho "quên mật khẩu". Mã chỉ có 1 triệu khả năng nên an toàn nhờ giới hạn:
 * sống 10 phút, sai 5 lần là hỏng, tối đa 5 mã / giờ cho mỗi tài khoản, cách nhau 60 giây.
 *
 * Dùng chung bảng password_resets, hai loại dòng: `otp:<bcrypt>` (mã, không lưu dạng đọc được) và
 * 64 ký tự hex (vé đặt lại mật khẩu, cấp sau khi nhập đúng mã — chỉ loại này dùng được ở /reset-password).
 */
const crypto = require('crypto');
const pool = require('../config/db');
const bcrypt = require('../utils/hash');

const OTP_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MAX_PER_HOUR = 5;
const RESEND_SECONDS = 60;
const TICKET_MINUTES = 10;
const ROUNDS = 10;

const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
// So với mã giả khi không có mã nào: thời gian trả lời như nhau, không dò được email có tài khoản hay không
const dummyHash = bcrypt.hash('khong-co-ma', ROUNDS);

async function inTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Tạo mã mới (mã cũ hết dùng được). Trả null khi không có tài khoản, tài khoản bị khóa, hoặc xin mã quá dày. */
async function issueOtp(email) {
  const code = newCode();
  const hashed = await bcrypt.hash(code, ROUNDS);
  return inTransaction(async (conn) => {
    // Khóa dòng user: bấm gửi nhiều lần cùng lúc cũng chỉ ra một mã
    const [[user]] = await conn.query("SELECT id FROM users WHERE email = ? AND status = 'ACTIVE' FOR UPDATE", [email]);
    if (!user) return null;
    const [[recent]] = await conn.query(
      `SELECT COUNT(*) AS sent, COALESCE(SUM(created_at > NOW() - INTERVAL ? SECOND), 0) AS tooSoon
       FROM password_resets WHERE user_id = ? AND token LIKE 'otp:%' AND created_at > NOW() - INTERVAL 1 HOUR`,
      [RESEND_SECONDS, user.id],
    );
    if (recent.sent >= MAX_PER_HOUR || Number(recent.tooSoon) > 0) return null;
    await conn.query("UPDATE password_resets SET used = TRUE WHERE user_id = ? AND token LIKE 'otp:%'", [user.id]);
    await conn.query(
      'INSERT INTO password_resets (user_id, token, expires_at) VALUES (?, ?, NOW() + INTERVAL ? MINUTE)',
      [user.id, `otp:${hashed}`, OTP_MINUTES],
    );
    return code;
  });
}

/** Đúng mã → vé đặt lại mật khẩu dùng một lần; sai / hết hạn / quá số lần thử → null (không nói rõ lý do nào). */
async function redeemOtp(email, code) {
  return inTransaction(async (conn) => {
    const [[row]] = await conn.query(
      `SELECT pr.id, pr.user_id, pr.token FROM password_resets pr JOIN users u ON u.id = pr.user_id
       WHERE u.email = ? AND u.status = 'ACTIVE' AND pr.token LIKE 'otp:%'
         AND pr.used = FALSE AND pr.expires_at > NOW() AND pr.attempts < ?
       ORDER BY pr.id DESC LIMIT 1 FOR UPDATE`,
      [email, MAX_ATTEMPTS],
    );
    const correct = await bcrypt.compare(code, row ? row.token.slice('otp:'.length) : await dummyHash);
    if (!row) return null;
    if (!correct) {
      await conn.query('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?', [row.id]);
      return null;
    }
    const ticket = crypto.randomBytes(32).toString('hex');
    await conn.query('UPDATE password_resets SET used = TRUE WHERE id = ?', [row.id]);
    await conn.query(
      'INSERT INTO password_resets (user_id, token, expires_at) VALUES (?, ?, NOW() + INTERVAL ? MINUTE)',
      [row.user_id, ticket, TICKET_MINUTES],
    );
    return ticket;
  });
}

module.exports = { issueOtp, redeemOtp, OTP_MINUTES, MAX_ATTEMPTS, MAX_PER_HOUR };
