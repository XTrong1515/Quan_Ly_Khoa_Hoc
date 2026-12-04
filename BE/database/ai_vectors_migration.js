/**
 * Migration — vector embedding theo TỪNG model (lesson_chunk_vectors)
 * Run: node database/ai_vectors_migration.js   (chạy lại nhiều lần vẫn an toàn; cần chạy sau ai_v2_migration.js)
 *
 * Trước: lesson_chunks.embedding chỉ giữ vector của MỘT model → Gemini lỗi thì không embed được câu hỏi bằng model
 * khác (vector khác model không so sánh được) → tìm kiếm rơi về từ khóa, trợ lý mất RAG.
 * Sau: mỗi đoạn có vector của mọi model trong chuỗi (vd. gemini-embedding-001 + embeddinggemma chạy local) →
 * Gemini sập / hết quota thì tìm kiếm & RAG chuyển sang vector local.
 * Chuyển vector cũ sang bảng mới rồi bỏ 2 cột lesson_chunks.embedding / embedding_model.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

const exists = async (sql, params) => (await pool.query(sql, params))[0].length > 0;

async function run() {
  console.log(`=== AI vectors migration (${DB}) ===\n`);
  if (await exists('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [DB, 'lesson_chunk_vectors'])) {
    console.log('  skip: lesson_chunk_vectors already exists');
  } else {
    await pool.query(`
      CREATE TABLE lesson_chunk_vectors (
        chunk_id   INT NOT NULL,
        model      VARCHAR(100) NOT NULL COMMENT 'vd. gemini/gemini-embedding-001@768, ollama/embeddinggemma',
        embedding  BLOB NOT NULL COMMENT 'Float32 little-endian, đã chuẩn hóa độ dài 1',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (chunk_id, model),
        KEY idx_lcv_model (model),
        CONSTRAINT fk_lcv_chunk FOREIGN KEY (chunk_id) REFERENCES lesson_chunks (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
        COMMENT='Vector embedding của đoạn bài học, một dòng cho mỗi model'`);
    console.log('  ok:   created lesson_chunk_vectors');
  }

  const hasOld = await exists(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB, 'lesson_chunks', 'embedding'],
  );
  if (hasOld) {
    const [r] = await pool.query(
      `INSERT IGNORE INTO lesson_chunk_vectors (chunk_id, model, embedding)
       SELECT id, embedding_model, embedding FROM lesson_chunks WHERE embedding IS NOT NULL AND embedding_model IS NOT NULL`,
    );
    console.log(`  ok:   moved ${r.affectedRows} vector(s)`);
    await pool.query('ALTER TABLE lesson_chunks DROP COLUMN embedding, DROP COLUMN embedding_model');
    console.log('  ok:   dropped lesson_chunks.embedding / embedding_model');
  } else {
    console.log('  skip: lesson_chunks has no old embedding columns');
  }
  console.log('\nNext: npm run ai:index  (embed bằng mọi model trong chuỗi, vd. thêm vector local)');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
