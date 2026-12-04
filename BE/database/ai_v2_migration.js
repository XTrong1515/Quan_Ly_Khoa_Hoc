/**
 * Migration — AI giai đoạn 2: tìm kiếm ngữ nghĩa, lộ trình học cá nhân hóa, AI nhận xét code
 * Run: node database/ai_v2_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * - lesson_chunks     : nội dung bài học cắt thành đoạn + vector embedding (Float32, đã chuẩn hóa) → tìm kiếm
 *                       ngữ nghĩa & RAG cho trợ lý. embedding NULL = chưa embed được (vẫn tìm theo từ khóa).
 * - ai_learning_paths : lộ trình gợi ý gần nhất của mỗi học viên (tạo từ kết quả quiz / bài tập / tiến độ).
 * - ai_code_reviews   : mỗi lần học viên nhờ AI nhận xét code (kết quả chấm + nhận xét) → thống kê & đánh giá.
 * - ai_messages.sources: các bài học được trích (RAG) cho câu trả lời — hiển thị lại khi mở lịch sử.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

const tableExists = async (name) => {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [DB, name],
  );
  return rows.length > 0;
};
const columnExists = async (table, column) => {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB, table, column],
  );
  return rows.length > 0;
};

async function createTable(name, sql) {
  if (await tableExists(name)) { console.log(`  skip: ${name} already exists`); return; }
  await pool.query(sql);
  console.log(`  ok:   created ${name}`);
}

async function run() {
  console.log(`=== AI v2 migration (${DB}) ===\n`);

  await createTable('lesson_chunks', `
    CREATE TABLE lesson_chunks (
      id               INT NOT NULL AUTO_INCREMENT,
      lesson_id        INT NOT NULL,
      course_id        INT NOT NULL,
      chunk_index      SMALLINT NOT NULL,
      heading          VARCHAR(255) NULL,
      text             TEXT NOT NULL,
      embedding        BLOB NULL COMMENT 'Float32 little-endian, đã chuẩn hóa độ dài 1',
      embedding_model  VARCHAR(100) NULL COMMENT 'vd. gemini/gemini-embedding-001@768 — chỉ so sánh vector cùng model',
      content_hash     CHAR(40) NOT NULL COMMENT 'sha1(khóa + tiêu đề + nội dung) — đổi thì đánh chỉ mục lại',
      created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uk_lesson_chunk (lesson_id, chunk_index),
      KEY idx_chunk_course (course_id),
      CONSTRAINT fk_chunk_lesson FOREIGN KEY (lesson_id) REFERENCES lessons (id) ON DELETE CASCADE,
      CONSTRAINT fk_chunk_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      COMMENT='Đoạn nội dung bài học + embedding cho tìm kiếm ngữ nghĩa / RAG'`);

  await createTable('ai_learning_paths', `
    CREATE TABLE ai_learning_paths (
      user_id       INT NOT NULL,
      data          JSON NOT NULL,
      signals_hash  CHAR(40) NOT NULL COMMENT 'dữ liệu học tập lúc tạo — đổi thì lộ trình đã cũ',
      generated_by  ENUM('AI','RULES') NOT NULL,
      model         VARCHAR(100) NULL,
      created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id),
      CONSTRAINT fk_lpath_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      COMMENT='Lộ trình học gợi ý gần nhất của học viên'`);

  await createTable('ai_code_reviews', `
    CREATE TABLE ai_code_reviews (
      id           INT NOT NULL AUTO_INCREMENT,
      user_id      INT NOT NULL,
      exercise_id  INT NOT NULL,
      status       VARCHAR(20) NOT NULL COMMENT 'kết quả chấm lúc nhờ nhận xét',
      passed       INT NOT NULL DEFAULT 0,
      total        INT NOT NULL DEFAULT 0,
      feedback     JSON NULL,
      model        VARCHAR(100) NULL,
      latency_ms   INT NULL,
      blocked      TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = nhận xét của AI bị chặn vì chứa lời giải',
      helpful      TINYINT NULL COMMENT '1 / -1 / NULL — học viên đánh giá',
      created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_review_user (user_id, created_at),
      KEY idx_review_exercise (exercise_id),
      CONSTRAINT fk_review_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
      CONSTRAINT fk_review_exercise FOREIGN KEY (exercise_id) REFERENCES coding_exercises (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      COMMENT='AI nhận xét code học viên'`);

  if (await columnExists('ai_messages', 'sources')) {
    console.log('  skip: ai_messages.sources already exists');
  } else {
    await pool.query("ALTER TABLE ai_messages ADD COLUMN sources JSON NULL COMMENT 'bài học được trích (RAG)' AFTER courses");
    console.log('  ok:   added ai_messages.sources');
  }

  console.log('\nDone. Next: npm run ai:index  (đánh chỉ mục nội dung bài học)');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
