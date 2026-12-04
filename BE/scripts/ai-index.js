/**
 * Đánh chỉ mục nội dung bài học cho tìm kiếm ngữ nghĩa / RAG.
 * Run: npm run ai:index            (chỉ bài mới / đổi nội dung / chưa có embedding)
 *      npm run ai:index -- --force (embed lại toàn bộ, vd. sau khi đổi model embedding)
 * Server cũng tự đánh chỉ mục bù lúc khởi động và sau mỗi lần lưu bài (AI_INDEX_AUTO=false để tắt).
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');
const llm = require('../src/services/llm');
const { indexAll } = require('../src/services/ai/lesson-index');

(async () => {
  const force = process.argv.includes('--force');
  console.log(`Model embedding: ${llm.embedModels().join(' → ') || '(không có — chỉ tìm theo từ khóa)'}`);
  const started = Date.now();
  const results = await indexAll({
    force,
    onProgress: (r) => console.log(`  bài ${r.lessonId}: ${r.chunks} đoạn · ${r.models.length ? r.models.join(', ') : 'CHƯA có vector'}`),
  });
  const embedded = results.filter((r) => r.embedded).length;
  console.log(`
${results.length} bài được đánh chỉ mục (${embedded} có vector) trong ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const [[s]] = await pool.query('SELECT COUNT(*) AS chunks, COUNT(DISTINCT lesson_id) AS lessons FROM lesson_chunks');
  const [byModel] = await pool.query('SELECT model, COUNT(*) AS n FROM lesson_chunk_vectors GROUP BY model');
  console.log(`Chỉ mục hiện có: ${s.lessons} bài · ${s.chunks} đoạn`);
  for (const m of byModel) console.log(`  ${m.model}: ${m.n}/${s.chunks} vector`);
})()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
