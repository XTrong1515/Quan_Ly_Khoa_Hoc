/**
 * Migration — ngôn ngữ của bài tập code: javascript (mặc định) | typescript
 * Run: node database/exercise_language_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * typescript: code học viên được kiểm tra kiểu (strict) + biên dịch sang JS (services/code-runner/typescript.js)
 * rồi chạy trong cùng sandbox; lỗi kiểu → COMPILE_ERROR kèm số dòng.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function run() {
  console.log(`=== Exercise language migration (${DB}) ===\n`);
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB, 'coding_exercises', 'language'],
  );
  if (rows.length) {
    console.log('  skip: coding_exercises.language already exists');
  } else {
    await pool.query(
      `ALTER TABLE coding_exercises ADD COLUMN language ENUM('javascript','typescript') NOT NULL DEFAULT 'javascript'
       COMMENT 'typescript = kiểm tra kiểu + biên dịch trước khi chạy' AFTER function_name`,
    );
    console.log('  ok:   added coding_exercises.language');
  }
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
