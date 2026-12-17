/**
 * Migration — thời điểm bài học bắt đầu hiện với học viên
 * Run: node database/lesson_shown_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * lessons.shown_at: lần gần nhất bài được chuyển từ ẩn sang hiện; NULL = hiện từ lúc tạo (created_at).
 * Bài thêm vào khóa đang bán được tạo ở trạng thái ẩn, nên "bài mới" phải tính từ lúc hiện, không phải lúc tạo.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function run() {
  console.log(`=== Lesson shown_at migration (${DB}) ===\n`);
  const [rows] = await pool.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'lessons' AND COLUMN_NAME = 'shown_at'",
    [DB],
  );
  if (rows.length) {
    console.log('  skip: lessons.shown_at already exists');
  } else {
    await pool.query(
      `ALTER TABLE lessons
         ADD COLUMN shown_at DATETIME NULL COMMENT 'Lần gần nhất chuyển từ ẩn sang hiện; NULL = hiện từ lúc tạo' AFTER hidden_at`,
    );
    console.log('  added: lessons.shown_at');
  }
  console.log('\nDone.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
