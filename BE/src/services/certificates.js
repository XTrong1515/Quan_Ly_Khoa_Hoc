/**
 * Chứng nhận hoàn thành khóa học.
 *
 * - Cấp cho mọi ghi danh có completed_at (học xong mọi bài đang hiển thị — cùng tiêu chí với mục "Hoàn thành").
 *   Cấp khi đọc (danh sách khóa học của tôi / chứng nhận của tôi) bằng INSERT … SELECT, nên không phải sửa mọi
 *   chỗ làm đổi tiến độ (hoàn thành bài, nộp bài tập, ẩn bài, admin tính lại %).
 * - Đã cấp thì giữ (như Coursera / Udemy): giảng viên thêm bài mới sau đó không làm mất chứng nhận.
 * - Thu hồi khi học viên mất quyền học (admin hủy đơn đã thanh toán → xóa enrollment): trang xác minh báo "đã thu hồi".
 * - Mã xác minh 10 ký tự ngẫu nhiên (không có 0/O/1/I), công khai; trang xác minh không lộ email / id người dùng.
 */
const crypto = require('crypto');
const pool = require('../config/db');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /^[A-HJ-NP-Z2-9]{10}$/;

function newCode() {
  const bytes = crypto.randomBytes(10);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** "ABCDE12345" → "ABCDE-12345"; nhận cả dạng có gạch / chữ thường. */
const formatCode = (code) => `${code.slice(0, 5)}-${code.slice(5)}`;
const normalizeCode = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Cấp chứng nhận còn thiếu. userId = null → cho mọi học viên (migration).
 * Mã sinh ở JS từng dòng để không trùng; trùng mã (rất hiếm) thì thử lại dòng đó.
 */
async function issueCertificates(userId = null) {
  const [rows] = await pool.query(
    `SELECT e.user_id AS userId, e.course_id AS courseId, e.completed_at AS completedAt
     FROM enrollments e
     LEFT JOIN certificates c ON c.user_id = e.user_id AND c.course_id = e.course_id
     WHERE e.completed_at IS NOT NULL AND c.id IS NULL ${userId ? 'AND e.user_id = ?' : ''}`,
    userId ? [userId] : [],
  );
  let issued = 0;
  for (const r of rows) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const [res] = await pool.query(
          'INSERT IGNORE INTO certificates (code, user_id, course_id, completed_at) VALUES (?, ?, ?, ?)',
          [newCode(), r.userId, r.courseId, r.completedAt],
        );
        issued += res.affectedRows;
        break;
      } catch (err) {
        if (err.code !== 'ER_DUP_ENTRY') throw err;
      }
    }
  }
  return issued;
}

/** Chứng nhận của một học viên (sau khi cấp bù). */
async function myCertificates(userId) {
  await issueCertificates(userId);
  const [rows] = await pool.query(
    `SELECT ce.code, ce.course_id AS courseId, co.title AS courseTitle, ce.completed_at AS completedAt, ce.issued_at AS issuedAt
     FROM certificates ce JOIN courses co ON co.id = ce.course_id
     JOIN enrollments e ON e.user_id = ce.user_id AND e.course_id = ce.course_id
     WHERE ce.user_id = ? ORDER BY ce.completed_at DESC`,
    [userId],
  );
  return rows.map((r) => ({ ...r, displayCode: formatCode(r.code) }));
}

/**
 * Trang xác minh công khai. null = không có mã này.
 * valid = false khi học viên không còn ghi danh (đơn bị hủy / hoàn tiền) — chỉ báo thu hồi, không lộ tên.
 */
async function verifyCertificate(rawCode) {
  const code = normalizeCode(rawCode);
  if (!CODE_RE.test(code)) return null;
  const [[row]] = await pool.query(
    `SELECT ce.code, ce.completed_at AS completedAt, ce.issued_at AS issuedAt,
            u.full_name AS learnerName, co.title AS courseTitle, co.slug AS courseSlug, co.status AS courseStatus,
            co.instructor_name AS instructorName, co.instructor_id AS instructorId,
            co.total_lessons AS totalLessons, co.total_duration_minutes AS totalMinutes,
            EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id = ce.user_id AND e.course_id = ce.course_id) AS active
     FROM certificates ce
     JOIN users u ON u.id = ce.user_id
     JOIN courses co ON co.id = ce.course_id
     WHERE ce.code = ?`,
    [code],
  );
  if (!row) return null;
  const base = { code: row.code, displayCode: formatCode(row.code), valid: !!Number(row.active), courseTitle: row.courseTitle };
  if (!base.valid) return base;
  return {
    ...base,
    learnerName: row.learnerName,
    instructorName: row.instructorName,
    instructorId: row.instructorId,
    courseSlug: row.courseStatus === 'PUBLISHED' ? row.courseSlug : null,
    totalLessons: Number(row.totalLessons) || 0,
    totalMinutes: Number(row.totalMinutes) || 0,
    completedAt: row.completedAt,
    issuedAt: row.issuedAt,
  };
}

module.exports = { issueCertificates, myCertificates, verifyCertificate, formatCode, normalizeCode, newCode };
