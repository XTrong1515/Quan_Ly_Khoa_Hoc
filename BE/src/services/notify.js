const pool = require('../config/db');
const { createNotification } = require('../controllers/notificationController');

/** Rút gọn nội dung người dùng viết thành một dòng cho chuông thông báo (bỏ ký hiệu code / Markdown). */
function clip(text, max) {
  const flat = String(text ?? '')
    .replace(/```[a-z]*\n?|`|\*\*|^\s*(?:#{1,6}|>|[-*])\s+/gim, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * Thông báo về cùng một thứ (cùng type + link) mà người nhận chưa đọc → thay bằng tin mới nhất,
 * không dồn cả chục dòng ở chuông. Không bao giờ ném lỗi.
 */
async function notifyLatest(userId, { type, title, body, link }) {
  try {
    await pool.query(
      'DELETE FROM notifications WHERE user_id = ? AND type = ? AND link = ? AND is_read = FALSE',
      [userId, type, link],
    );
  } catch (err) {
    console.error('[notify]', err);
  }
  await createNotification(userId, { type, title, body, link });
}

module.exports = { clip, notifyLatest };
