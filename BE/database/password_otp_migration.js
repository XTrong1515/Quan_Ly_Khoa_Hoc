/**
 * Migration — số lần nhập sai mã OTP đặt lại mật khẩu
 * Run: node database/password_otp_migration.js   (chạy lại nhiều lần vẫn an toàn)
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function run() {
  console.log(`=== Password OTP migration (${DB}) ===\n`);
  const [rows] = await pool.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'password_resets' AND COLUMN_NAME = 'attempts'",
    [DB],
  );
  if (rows.length) {
    console.log('  skip: password_resets.attempts already exists');
  } else {
    await pool.query(
      `ALTER TABLE password_resets
         ADD COLUMN attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Số lần nhập sai mã OTP' AFTER used`,
    );
    console.log('  added: password_resets.attempts');
  }
  console.log('\nDone.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
