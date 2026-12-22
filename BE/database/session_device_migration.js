/**
 * Migration — thiết bị của mỗi phiên đăng nhập
 * Run: node database/session_device_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * refresh_tokens.user_agent / ip: thiết bị và mạng ở lần dùng gần nhất; last_used_at: lần cấp access token gần nhất.
 * Phiên có trước migration để NULL và được điền ở lần làm mới token kế tiếp.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';
const COLUMNS = [
  ['user_agent', "VARCHAR(255) NULL COMMENT 'Trình duyệt / thiết bị của phiên'"],
  ['ip', "VARCHAR(45) NULL COMMENT 'IP ở lần dùng gần nhất'"],
  ['last_used_at', "TIMESTAMP NULL COMMENT 'Lần đăng nhập / làm mới token gần nhất'"],
];

async function run() {
  console.log(`=== Session device migration (${DB}) ===\n`);
  for (const [name, definition] of COLUMNS) {
    const [rows] = await pool.query(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'refresh_tokens' AND COLUMN_NAME = ?",
      [DB, name],
    );
    if (rows.length) { console.log(`  skip: refresh_tokens.${name} already exists`); continue; }
    await pool.query(`ALTER TABLE refresh_tokens ADD COLUMN ${name} ${definition}`);
    console.log(`  added: refresh_tokens.${name}`);
  }
  console.log('\nDone.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
