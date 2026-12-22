/**
 * Xác nhận chủ email cho "quên mật khẩu", người dùng chọn một trong hai cách, đều gửi qua email:
 * - Mã OTP 6 số: chỉ có 1 triệu khả năng nên an toàn nhờ giới hạn — sống 10 phút, sai 5 lần là hỏng.
 * - Đường link: token ngẫu nhiên 256 bit, sống 60 phút, dùng một lần.
 * Mỗi tài khoản nhận tối đa 5 email / giờ (tính chung), cùng một cách thì cách nhau 60 giây.
 *
 * Ba loại dòng trong password_resets.token: `otp:<bcrypt>` (mã, không lưu dạng đọc được), `link-<hex>` (đường link),
 * và 64 ký tự hex (vé cấp sau khi nhập đúng mã). /reset-password chỉ nhận hai loại sau.
 */
const crypto = require('crypto');
const pool = require('../config/db');
const bcrypt = require('../utils/hash');

const OTP_MINUTES = 10;
const LINK_MINUTES = 60;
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

/**
 * Ghi yêu cầu mới, yêu cầu cũ cùng loại hết dùng được. Trả false khi không có tài khoản, tài khoản bị khóa,
 * hoặc xin quá dày. Chỉ xét cùng loại khi tính 60 giây: vừa lấy mã mà muốn đổi sang link thì không phải chờ.
 */
async function issue(email, prefix, token, minutes) {
  return inTransaction(async (conn) => {
    // Khóa dòng user: bấm gửi nhiều lần cùng lúc cũng chỉ ra một email
    const [[user]] = await conn.query("SELECT id FROM users WHERE email = ? AND status = 'ACTIVE' FOR UPDATE", [email]);
    if (!user) return false;
    const [[recent]] = await conn.query(
      `SELECT COUNT(*) AS sent, COALESCE(SUM(token LIKE ? AND created_at > NOW() - INTERVAL ? SECOND), 0) AS tooSoon
       FROM password_resets
       WHERE user_id = ? AND (token LIKE 'otp:%' OR token LIKE 'link-%') AND created_at > NOW() - INTERVAL 1 HOUR`,
      [`${prefix}%`, RESEND_SECONDS, user.id],
    );
    if (recent.sent >= MAX_PER_HOUR || Number(recent.tooSoon) > 0) return false;
    await conn.query('UPDATE password_resets SET used = TRUE WHERE user_id = ? AND token LIKE ?', [user.id, `${prefix}%`]);
    await conn.query(
      'INSERT INTO password_resets (user_id, token, expires_at) VALUES (?, ?, NOW() + INTERVAL ? MINUTE)',
      [user.id, prefix + token, minutes],
    );
    return true;
  });
}

/** Mã 6 số để gửi email, hoặc null khi không gửi. */
async function issueOtp(email) {
  const code = newCode();
  return (await issue(email, 'otp:', await bcrypt.hash(code, ROUNDS), OTP_MINUTES)) ? code : null;
}

/** Token cho đường link trong email, hoặc null khi không gửi. */
async function issueLink(email) {
  const token = crypto.randomBytes(32).toString('hex');
  return (await issue(email, 'link-', token, LINK_MINUTES)) ? `link-${token}` : null;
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

module.exports = { issueOtp, issueLink, redeemOtp, OTP_MINUTES, LINK_MINUTES, MAX_ATTEMPTS };
