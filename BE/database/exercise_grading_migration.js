/**
 * Migration — chấm bài tập code giống các nền tảng luyện code
 *   coding_exercises.compare_mode : exact | float (sai số 1e-6) | unordered (mảng kết quả không cần đúng thứ tự)
 *   coding_exercises.hints        : gợi ý theo bậc do người soạn viết (JSON mảng chuỗi), học viên mở dần
 *   exercise_test_cases.name      : tên trường hợp ("mảng rỗng", "số âm") — test ẩn sai vẫn cho học viên biết sai ở loại nào
 * Run: node database/exercise_grading_migration.js   (chạy lại nhiều lần vẫn an toàn)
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
  console.log(`=== Exercise grading migration (${DB}) ===`);
  await addColumnIfMissing('coding_exercises', 'compare_mode',
    "ENUM('exact','float','unordered') NOT NULL DEFAULT 'exact' COMMENT 'cách so kết quả với expected' AFTER time_limit_ms");
  await addColumnIfMissing('coding_exercises', 'hints', "JSON NULL COMMENT 'gợi ý theo bậc (mảng chuỗi)' AFTER compare_mode");
  await addColumnIfMissing('exercise_test_cases', 'name', "VARCHAR(100) NULL COMMENT 'tên trường hợp, hiện cả với test ẩn' AFTER expected_json");
  console.log('Done.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
