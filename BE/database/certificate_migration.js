/**
 * Migration — chứng nhận hoàn thành khóa học
 *   certificates: mỗi (học viên, khóa học) tối đa 1 chứng nhận, mã xác minh ngẫu nhiên công khai (không đoán được id).
 *   Cấp khi enrollments.completed_at có giá trị (học xong mọi bài đang hiển thị); cấp bù cho người đã hoàn thành từ trước.
 * Run: node database/certificate_migration.js   (chạy lại nhiều lần vẫn an toàn)
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');
const { issueCertificates } = require('../src/services/certificates');

async function run() {
  const db = process.env.DB_NAME || 'course_mng';
  console.log(`=== Certificate migration (${db}) ===`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS certificates (
      id INT NOT NULL AUTO_INCREMENT,
      code CHAR(10) NOT NULL COMMENT 'mã xác minh công khai',
      user_id INT NOT NULL,
      course_id INT NOT NULL,
      completed_at TIMESTAMP NULL DEFAULT NULL COMMENT 'ngày hoàn thành khóa (lấy từ enrollments lúc cấp)',
      issued_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uk_certificates_code (code),
      UNIQUE KEY uk_certificates_user_course (user_id, course_id),
      KEY course_id (course_id),
      CONSTRAINT certificates_ibfk_1 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
      CONSTRAINT certificates_ibfk_2 FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  console.log('  ok: certificates');
  const issued = await issueCertificates();
  console.log(`  backfill: ${issued} chứng nhận cho học viên đã hoàn thành`);
  console.log('Done.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
