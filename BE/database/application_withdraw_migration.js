/**
 * Migration — người nộp tự thu hồi đơn đăng ký giảng viên
 *   instructor_applications.status       : thêm 'WITHDRAWN'
 *   instructor_applications.withdrawn_at : thời điểm thu hồi
 * Run: node database/application_withdraw_migration.js   (chạy lại nhiều lần vẫn an toàn)
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function run() {
  console.log(`=== Application withdraw migration (${DB}) ===`);
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'instructor_applications' AND COLUMN_NAME IN ('status', 'withdrawn_at')`, [DB],
  );
  const col = (name) => cols.find((c) => c.name === name);
  if (col('status').type.includes('WITHDRAWN')) console.log("  skip: status already has 'WITHDRAWN'");
  else {
    await pool.query("ALTER TABLE instructor_applications MODIFY status ENUM('PENDING','APPROVED','REJECTED','WITHDRAWN') NOT NULL DEFAULT 'PENDING'");
    console.log("  added: status 'WITHDRAWN'");
  }
  if (col('withdrawn_at')) console.log('  skip: withdrawn_at already exists');
  else {
    await pool.query('ALTER TABLE instructor_applications ADD COLUMN withdrawn_at TIMESTAMP NULL DEFAULT NULL AFTER reviewed_at');
    console.log('  added: withdrawn_at');
  }
  console.log('Done.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
