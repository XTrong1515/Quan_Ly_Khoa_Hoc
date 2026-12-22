const bcrypt = require('../utils/hash');
const pool = require('../config/db');
const { signAccess, verifyRefresh } = require('../utils/jwt');
const sessions = require('../services/sessions');
const otp = require('../services/password-otp');
const { sendResetOtpEmail, sendResetLinkEmail } = require('../utils/mailer');
const { passwordError } = require('../utils/password');

const SALT_ROUNDS = 12;

/* ── Helpers ──────────────────────────────────────────────────── */
const isText = (value) => typeof value === 'string' && value.trim().length > 0;
// Token phải là chuỗi đúng dạng trước khi vào SQL: gửi [0] thì MySQL so cột chuỗi với SỐ 0 → khớp token của người khác
const isResetToken = (value) => typeof value === 'string' && /^(link-)?[0-9a-f]{64}$/.test(value);


/* ── POST /api/auth/register ──────────────────────────────────── */
async function register(req, res) {
  const { name, email, password } = req.body;

  if (!isText(name) || !isText(email) || !isText(password)) {
    return res.status(400).json({ message: 'Thiếu thông tin bắt buộc' });
  }
  const pwError = passwordError(password);
  if (pwError) return res.status(400).json({ message: pwError });

  // Luôn lưu một dạng: nếu giữ khoảng trắng thì lúc đăng nhập (đã trim) sẽ không tìm thấy tài khoản
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 150) {
    return res.status(400).json({ message: 'Email không hợp lệ' });
  }
  // users.full_name là VARCHAR(100): dài hơn thì MySQL báo lỗi → 500
  if (name.trim().length > 100) {
    return res.status(400).json({ message: 'Họ tên tối đa 100 ký tự' });
  }

  try {
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
    if (existing.length > 0) {
      return res.status(409).json({ message: 'Email đã được sử dụng' });
    }

    const password_hash = await bcrypt.hash(password, SALT_ROUNDS);
    const [result] = await pool.query(
      'INSERT INTO users (email, password_hash, full_name) VALUES (?, ?, ?)',
      [normalizedEmail, password_hash, name.trim()],
    );

    const userId = result.insertId;
    // Mỗi lần đăng nhập = một phiên (thiết bị); access token mang sid để thu hồi được ngay (services/sessions.js)
    const { refreshToken, sid } = await sessions.createSession(userId, sessions.deviceOf(req));
    const accessToken = signAccess({ id: userId, email: normalizedEmail, role: 'USER', sid });

    return res.status(201).json({
      user: { id: userId, name: name.trim(), email: normalizedEmail, role: 'USER' },
      accessToken,
      refreshToken,
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Email đã được sử dụng' });
    console.error('[register]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── POST /api/auth/login ─────────────────────────────────────── */
async function login(req, res) {
  const { email, password } = req.body;

  if (!isText(email) || !isText(password)) {
    return res.status(400).json({ message: 'Thiếu email hoặc mật khẩu' });
  }

  try {
    const [rows] = await pool.query(
      'SELECT id, email, password_hash, full_name, avatar_url, role, status FROM users WHERE email = ?',
      [email.trim().toLowerCase()],
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: 'Email hoặc mật khẩu không đúng' });
    }

    const user = rows[0];

    if (user.status === 'LOCKED') {
      return res.status(403).json({ message: 'Tài khoản đã bị khóa. Vui lòng liên hệ hỗ trợ.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ message: 'Email hoặc mật khẩu không đúng' });
    }

    // Vượt giới hạn thiết bị (MAX_DEVICES) → phiên cũ nhất bị đăng xuất, lần đăng nhập này luôn thành công
    const { refreshToken, sid } = await sessions.createSession(user.id, sessions.deviceOf(req));
    const accessToken = signAccess({ id: user.id, email: user.email, role: user.role, sid });

    return res.json({
      user: {
        id: user.id,
        name: user.full_name,
        email: user.email,
        avatar: user.avatar_url,
        role: user.role,
      },
      accessToken,
      refreshToken,
    });
  } catch (err) {
    console.error('[login]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── POST /api/auth/refresh ───────────────────────────────────── */
async function refresh(req, res) {
  const { refreshToken } = req.body;
  if (!isText(refreshToken)) return res.status(400).json({ message: 'Thiếu refresh token' });

  try {
    const decoded = verifyRefresh(refreshToken);

    const [rows] = await pool.query(
      'SELECT id FROM refresh_tokens WHERE token = ? AND revoked = FALSE AND expires_at > NOW()',
      [refreshToken],
    );
    if (rows.length === 0) {
      return res.status(401).json({ message: sessions.SESSION_ENDED, code: 'SESSION_REVOKED' });
    }

    const [users] = await pool.query(
      'SELECT id, email, role FROM users WHERE id = ? AND status = "ACTIVE"',
      [decoded.id],
    );
    if (users.length === 0) return res.status(401).json({ message: 'Người dùng không tồn tại' });

    const user = users[0];
    const accessToken = signAccess({ id: user.id, email: user.email, role: user.role, sid: rows[0].id });
    await sessions.touchSession(rows[0].id, sessions.deviceOf(req));

    return res.json({ accessToken });
  } catch {
    return res.status(401).json({ message: 'Refresh token không hợp lệ hoặc hết hạn' });
  }
}

/* ── POST /api/auth/logout ────────────────────────────────────── */
async function logout(req, res) {
  const { refreshToken } = req.body;
  if (isText(refreshToken)) {
    await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE token = ?', [refreshToken]);
  }
  return res.json({ message: 'Đăng xuất thành công' });
}

/* ── GET /api/auth/me (protected) ────────────────────────────── */
async function me(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT id, email, full_name, avatar_url, phone, role, status, created_at FROM users WHERE id = ?',
      [req.user.id],
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Không tìm thấy người dùng' });
    const u = rows[0];
    return res.json({ id: u.id, name: u.full_name, email: u.email, avatar: u.avatar_url, phone: u.phone, role: u.role });
  } catch (err) {
    console.error('[me]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── POST /api/auth/forgot-password ───────────────────────────── */
// body: { email, method: 'otp' | 'link' }. Luôn trả cùng một thông báo: không tiết lộ email có tài khoản hay không
async function forgotPassword(req, res) {
  const { email, method = 'otp' } = req.body;
  if (!isText(email)) return res.status(400).json({ message: 'Thiếu email' });
  if (method !== 'otp' && method !== 'link') return res.status(400).json({ message: 'Cách xác nhận không hợp lệ' });
  const normalizedEmail = email.trim().toLowerCase();

  try {
    let secret; // mã 6 số hoặc đường link
    let send;
    if (method === 'link') {
      const token = await otp.issueLink(normalizedEmail);
      // Token nằm sau dấu #: trình duyệt không gửi phần này lên máy chủ nên không lọt vào log hay Referer
      secret = token && `${process.env.FE_ORIGIN || 'http://localhost:5173'}/reset-password#token=${token}`;
      send = () => sendResetLinkEmail(normalizedEmail, secret, otp.LINK_MINUTES);
    } else {
      secret = await otp.issueOtp(normalizedEmail);
      send = () => sendResetOtpEmail(normalizedEmail, secret, otp.OTP_MINUTES);
    }
    if (secret) {
      // Dev: in ra console để thử với email không có thật. Production thì không — ai đọc log cũng đổi được mật khẩu
      if (process.env.NODE_ENV !== 'production') console.log(`\n[forgot-password] ${method.toUpperCase()} ${normalizedEmail}: ${secret}\n`);
      // Không chờ SMTP: chờ thì email có tài khoản trả lời chậm hơn hẳn, dò ra được
      send().catch((mailErr) => console.error('[forgotPassword] Gửi email thất bại:', mailErr.message));
    }
    return res.json({ message: 'Nếu email có tài khoản, hướng dẫn đặt lại mật khẩu sẽ được gửi tới hộp thư.' });
  } catch (err) {
    console.error('[forgotPassword]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── POST /api/auth/verify-reset-otp ──────────────────────────── */
// body: { email, code } → { token } dùng một lần cho /reset-password
async function verifyResetOtp(req, res) {
  const { email, code } = req.body;
  if (!isText(email) || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ message: 'Mã xác nhận gồm 6 chữ số' });
  }
  try {
    const token = await otp.redeemOtp(email.trim().toLowerCase(), code);
    if (!token) {
      return res.status(400).json({
        message: `Mã không đúng hoặc đã hết hạn. Nhập sai ${otp.MAX_ATTEMPTS} lần thì phải lấy mã mới.`,
      });
    }
    return res.json({ token });
  } catch (err) {
    console.error('[verifyResetOtp]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── POST /api/auth/reset-password ───────────────────────────── */
async function resetPassword(req, res) {
  const { token, password } = req.body;
  if (!token || !password) return res.status(400).json({ message: 'Thiếu token hoặc mật khẩu mới' });
  if (!isResetToken(token)) {
    return res.status(400).json({ message: 'Yêu cầu đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu lại.' });
  }
  const pwError = passwordError(password);
  if (pwError) return res.status(400).json({ message: pwError });

  try {
    const [rows] = await pool.query(
      `SELECT pr.id, pr.user_id FROM password_resets pr
       WHERE pr.token = ? AND pr.used = FALSE AND pr.expires_at > NOW()`,
      [token],
    );

    if (rows.length === 0) {
      return res.status(400).json({ message: 'Yêu cầu đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu lại.' });
    }

    const { user_id: userId } = rows[0];
    const password_hash = await bcrypt.hash(password, SALT_ROUNDS);

    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash, userId]);
    // Vô hiệu MỌI mã / vé đặt lại của user, không chỉ vé vừa dùng
    await pool.query('UPDATE password_resets SET used = TRUE WHERE user_id = ?', [userId]);
    // Thu hồi toàn bộ refresh token của user sau khi đổi mật khẩu
    await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = ?', [userId]);

    return res.json({ message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại.' });
  } catch (err) {
    console.error('[resetPassword]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { register, login, refresh, logout, me, forgotPassword, verifyResetOtp, resetPassword };
