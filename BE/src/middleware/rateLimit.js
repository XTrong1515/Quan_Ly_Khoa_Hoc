const { rateLimit } = require('express-rate-limit');

/** Giới hạn chạy / nộp code theo user (sau authMiddleware) — chống dùng sandbox để DoS server. */
const codeRunLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.CODE_RUN_RATE_LIMIT) || 20,
  keyGenerator: (req) => `user:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Bạn chạy code quá nhanh — vui lòng thử lại sau ít giây' },
});

/** Chat với trợ lý AI — mỗi tin nhắn tốn quota LLM. */
const aiChatLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: Number(process.env.AI_CHAT_RATE_LIMIT) || 30,
  keyGenerator: (req) => `user:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Bạn đã hỏi trợ lý quá nhiều trong 1 giờ — vui lòng thử lại sau' },
});

/** AI sinh nội dung cho giảng viên (quiz...). */
const aiGenerateLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: Number(process.env.AI_GENERATE_RATE_LIMIT) || 10,
  keyGenerator: (req) => `user:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Bạn đã dùng AI sinh nội dung quá nhiều — vui lòng thử lại sau ít phút' },
});

/** Tìm kiếm ngữ nghĩa trong bài học — mỗi câu tìm mới tốn 1 lần gọi embedding. */
const aiSearchLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.AI_SEARCH_RATE_LIMIT) || 30,
  keyGenerator: (req) => `user:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Bạn tìm kiếm quá nhanh — vui lòng thử lại sau ít giây' },
});

/** AI nhận xét code học viên — chạy toàn bộ test + 1 lần gọi LLM. */
const aiReviewLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: Number(process.env.AI_REVIEW_RATE_LIMIT) || 10,
  keyGenerator: (req) => `user:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Bạn đã nhờ AI nhận xét code quá nhiều — vui lòng thử lại sau ít phút' },
});

/** Bình luận trong bài học — mỗi bình luận gửi thông báo cho người khác nên chặn spam. */
const discussionLimiter = rateLimit({
  windowMs: 60_000,
  limit: () => Number(process.env.DISCUSSION_RATE_LIMIT) || 10, // đọc lúc chạy để test bật riêng được
  keyGenerator: (req) => `user:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Bạn gửi bình luận quá nhanh — vui lòng thử lại sau ít giây' },
});

/* ── Xác thực — chống dò mật khẩu / spam (theo IP, vì chưa đăng nhập) ── */
const authLimit = (name, fallback) => Number(process.env[name]) || fallback;
const authMessage = (message) => ({ message });

/** Chỉ đếm lần đăng nhập SAI; khóa theo IP + email để 1 IP không dò được nhiều tài khoản. */
const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: authLimit('AUTH_LOGIN_RATE_LIMIT', 10),
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.email ?? '').trim().toLowerCase()}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: authMessage('Đăng nhập sai quá nhiều lần — vui lòng thử lại sau 15 phút'),
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: authLimit('AUTH_REGISTER_RATE_LIMIT', 10),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: authMessage('Tạo tài khoản quá nhiều lần — vui lòng thử lại sau'),
});

/** Xin email đặt lại mật khẩu — theo IP; mỗi tài khoản còn bị giới hạn riêng trong services/password-otp.js. */
const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: authLimit('AUTH_RESET_RATE_LIMIT', 10),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: authMessage('Yêu cầu quá nhiều lần — vui lòng thử lại sau 15 phút'),
});

/** Nhập mã OTP / đặt mật khẩu mới — mỗi mã đã tự khóa sau 5 lần sai (services/password-otp.js); đây là chặn thêm theo IP. */
const otpLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: authLimit('AUTH_OTP_RATE_LIMIT', 20),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: authMessage('Thử quá nhiều lần — vui lòng thử lại sau 15 phút'),
});

const refreshLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: authLimit('AUTH_REFRESH_RATE_LIMIT', 60),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: authMessage('Quá nhiều yêu cầu làm mới phiên đăng nhập'),
});

/** Khách chưa đăng nhập hỏi thử trợ lý — theo IP, chặt hơn người dùng đã đăng nhập (dùng quota Gemini chung). */
const aiGuestLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: Number(process.env.AI_GUEST_RATE_LIMIT) || 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Bạn đã hỏi thử đủ lượt trong 1 giờ. Đăng nhập để hỏi tiếp và lưu lịch sử trò chuyện.' },
});

module.exports = {
  codeRunLimiter, aiChatLimiter, aiGuestLimiter, aiGenerateLimiter, aiSearchLimiter, aiReviewLimiter, discussionLimiter,
  loginLimiter, registerLimiter, passwordResetLimiter, otpLimiter, refreshLimiter,
};
