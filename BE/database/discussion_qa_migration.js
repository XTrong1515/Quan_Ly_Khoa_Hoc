/**
 * Migration — hỏi đáp: đánh dấu câu hỏi đã giải đáp
 * Run: node database/discussion_qa_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * lesson_discussions.resolved_at — chỉ dùng cho bình luận gốc (parent_id IS NULL):
 *   NULL = chưa chốt; có giá trị = người hỏi / giảng viên đã đánh dấu "Đã giải đáp".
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
  console.log(`=== Discussion Q&A migration (${DB}) ===\n\n[lesson_discussions]`);
  await addColumnIfMissing('lesson_discussions', 'resolved_at',
    "DATETIME NULL DEFAULT NULL COMMENT 'Câu hỏi (bình luận gốc) đã được đánh dấu giải đáp lúc nào'");
  console.log('\nDone.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
