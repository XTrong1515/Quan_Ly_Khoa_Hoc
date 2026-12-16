/**
 * Migration — thời lượng xem tối thiểu để hoàn thành bài
 * Run: node database/watch_progress_migration.js   (chạy lại nhiều lần vẫn an toàn; cần storage để đo video cũ)
 *
 * lessons.video_seconds              — độ dài video, ghi khi mã hóa HLS xong; NULL = chưa biết → không áp dụng quy tắc
 * lesson_progress.watched_ranges     — các đoạn đã phát thật [[từ, đến), …] tính bằng giây
 * lesson_progress.watch_credit_ms    — thời gian được phép cộng còn dư (chống báo khống, xem services/watch-progress.js)
 * lesson_progress.watch_reported_at  — lần báo gần nhất
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');
const storage = require('../src/utils/storage');
const { playlistSeconds } = require('../src/services/watch-progress');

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
  console.log(`=== Watch progress migration (${DB}) ===`);
  await addColumnIfMissing('lessons', 'video_seconds', "INT NULL DEFAULT NULL COMMENT 'Độ dài video (giây); NULL = chưa đo'");
  await addColumnIfMissing('lesson_progress', 'watched_ranges', "JSON NULL COMMENT 'Đoạn đã phát thật [[từ, đến), …]'");
  await addColumnIfMissing('lesson_progress', 'watch_credit_ms', 'INT NOT NULL DEFAULT 0');
  await addColumnIfMissing('lesson_progress', 'watch_reported_at', 'DATETIME(3) NULL DEFAULT NULL');

  const [lessons] = await pool.query(
    "SELECT id, hls_prefix FROM lessons WHERE hls_status = 'READY' AND hls_prefix IS NOT NULL AND video_seconds IS NULL",
  );
  let measured = 0;
  for (const l of lessons) {
    try {
      const seconds = playlistSeconds(await storage.getObjectText(`${l.hls_prefix}index.m3u8`));
      if (seconds) { await pool.query('UPDATE lessons SET video_seconds = ? WHERE id = ?', [seconds, l.id]); measured += 1; }
    } catch (err) { console.log(`  chưa đo được bài #${l.id}: ${err.name || err.message}`); }
  }
  console.log(`  đo độ dài video: ${measured}/${lessons.length} bài`);

  // Người đang xem dở trước khi có quy tắc: coi như đã xem từ đầu tới chỗ dừng
  const [credited] = await pool.query(
    `UPDATE lesson_progress SET watched_ranges = JSON_ARRAY(JSON_ARRAY(0, last_watched_seconds)), updated_at = updated_at
     WHERE watched_ranges IS NULL AND watch_reported_at IS NULL AND is_completed = 0 AND last_watched_seconds > 0`,
  );
  console.log(`  giữ phần đã xem cho ${credited.affectedRows} bài đang học dở\nDone.`);
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
