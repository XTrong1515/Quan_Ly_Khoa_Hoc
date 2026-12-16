/**
 * Migration — thông báo từ khóa học + giảng viên trả lời đánh giá
 * Run: node database/engagement_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * course_announcements     — tin giảng viên gửi cho học viên của khóa (xóa mềm: deleted_at, để giới hạn số tin / ngày
 *                            không bị lách bằng cách xóa rồi gửi lại)
 * lessons.announced_at     — đã báo "bài mới" cho học viên lúc nào; NULL = chưa. Bài có sẵn được coi là đã báo.
 * reviews.instructor_reply / replied_at — câu trả lời công khai của giảng viên dưới đánh giá
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

/** Trả true nếu vừa thêm cột. */
async function addColumnIfMissing(table, column, definition) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB, table, column],
  );
  if (rows.length) { console.log(`  skip: ${table}.${column} already exists`); return false; }
  await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  console.log(`  added: ${table}.${column}`);
  return true;
}

async function run() {
  console.log(`=== Engagement migration (${DB}) ===\n\n[course_announcements]`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS course_announcements (
      id INT NOT NULL AUTO_INCREMENT,
      course_id INT NOT NULL,
      author_id INT DEFAULT NULL,
      title VARCHAR(150) NOT NULL,
      content TEXT NOT NULL,
      recipient_count INT NOT NULL DEFAULT 0 COMMENT 'Số học viên nhận được lúc gửi',
      created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (id),
      KEY idx_course_created (course_id, created_at),
      CONSTRAINT fk_announcement_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE,
      CONSTRAINT fk_announcement_author FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  console.log('  ok');

  console.log('\n[lessons]');
  const added = await addColumnIfMissing('lessons', 'announced_at',
    "DATETIME NULL DEFAULT NULL COMMENT 'Đã báo bài mới cho học viên lúc nào; NULL = chưa'");
  // Chỉ chạy đúng lần thêm cột: chạy lại migration không được nuốt mất bài đang chờ báo
  if (added) {
    const [r] = await pool.query('UPDATE lessons SET announced_at = COALESCE(created_at, NOW())');
    console.log(`  backfill: ${r.affectedRows} existing lessons marked as announced`);
  }

  console.log('\n[reviews]');
  await addColumnIfMissing('reviews', 'instructor_reply', "TEXT NULL COMMENT 'Giảng viên trả lời công khai'");
  await addColumnIfMissing('reviews', 'replied_at', 'DATETIME NULL DEFAULT NULL');
  console.log('\nDone.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
