/**
 * Migration — hàng đợi mã hóa video bền vững (tách khỏi tiến trình API)
 * Run: node database/video_jobs_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * video_jobs: mỗi lần cần mã hóa HLS → 1 job. Worker (trong API khi HLS_WORKER=inline, hoặc tiến trình riêng
 * `npm run worker:video` khi HLS_WORKER=external) nhận job bằng SELECT … FOR UPDATE SKIP LOCKED → chạy nhiều
 * worker song song không trùng việc; server / worker tắt giữa chừng thì job RUNNING quá hạn được nhận lại.
 * Backfill: bài đang hls_status = 'PROCESSING' mà chưa có job → tạo job QUEUED.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function run() {
  console.log(`=== Video jobs migration (${DB}) ===\n`);
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [DB, 'video_jobs'],
  );
  if (rows.length) {
    console.log('  skip: video_jobs already exists');
  } else {
    await pool.query(`
      CREATE TABLE video_jobs (
        id           INT NOT NULL AUTO_INCREMENT,
        lesson_id    INT NOT NULL,
        status       ENUM('QUEUED','RUNNING','DONE','FAILED') NOT NULL DEFAULT 'QUEUED',
        attempts     TINYINT NOT NULL DEFAULT 0,
        worker       VARCHAR(100) NULL COMMENT 'worker đang / đã xử lý (host:pid)',
        error        VARCHAR(500) NULL,
        created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        started_at   DATETIME NULL,
        finished_at  DATETIME NULL,
        heartbeat_at DATETIME NULL COMMENT 'worker cập nhật định kỳ khi đang chạy; quá hạn → job được nhận lại',
        PRIMARY KEY (id),
        KEY idx_vj_status (status, created_at),
        KEY idx_vj_lesson (lesson_id, status),
        CONSTRAINT fk_vj_lesson FOREIGN KEY (lesson_id) REFERENCES lessons (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
        COMMENT='Hàng đợi mã hóa HLS — xử lý bởi worker'`);
    console.log('  ok:   created video_jobs');
  }
  const [r] = await pool.query(
    `INSERT INTO video_jobs (lesson_id)
     SELECT l.id FROM lessons l
     WHERE l.hls_status = 'PROCESSING'
       AND NOT EXISTS (SELECT 1 FROM video_jobs j WHERE j.lesson_id = l.id AND j.status IN ('QUEUED','RUNNING'))`,
  );
  console.log(`  ok:   backfilled ${r.affectedRows} job(s) for lessons in PROCESSING`);
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
