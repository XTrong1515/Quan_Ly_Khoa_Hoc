/**
 * Migration — hồ sơ năng lực (CV có cấu trúc) trong đơn đăng ký giảng viên
 *   instructor_applications.profile  : toàn bộ CV người nộp điền (JSON, có SĐT — chỉ người nộp và admin xem)
 *   users.public_profile              : phần công khai chép sang khi đơn được duyệt (học vấn, kinh nghiệm, kỹ năng, chứng chỉ, liên kết)
 * Run: node database/application_profile_migration.js   (chạy lại nhiều lần vẫn an toàn)
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function addColumnIfMissing(table, column, definition) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB, table, column],
  );
  if (rows.length) { console.log(`  skip: ${table}.${column} already exists`); return; }
  await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  console.log(`  added: ${table}.${column}`);
}

async function run() {
  console.log(`=== Application profile migration (${DB}) ===`);
  await addColumnIfMissing('instructor_applications', 'profile', "JSON NULL COMMENT 'CV có cấu trúc (services/instructor-profile.js)' AFTER course_idea");
  await addColumnIfMissing('users', 'public_profile', "JSON NULL COMMENT 'phần CV công khai của giảng viên, chép từ đơn được duyệt' AFTER headline");
  console.log('Done.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
