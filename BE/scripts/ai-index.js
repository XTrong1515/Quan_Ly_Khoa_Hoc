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
    onProgress: (r) => console.log(`  bài ${r.lessonId}: ${r.chunks} đoạn ${r.embedded ? `· ${r.model}` : '· CHƯA có embedding'}`),
  });
  const embedded = results.filter((r) => r.embedded).length;
  console.log(`\n${results.length} bài được đánh chỉ mục (${embedded} có embedding) trong ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const [[s]] = await pool.query(
    'SELECT COUNT(*) AS chunks, COUNT(DISTINCT lesson_id) AS lessons, SUM(embedding IS NOT NULL) AS vectors FROM lesson_chunks',
  );
  console.log(`Chỉ mục hiện có: ${s.lessons} bài · ${s.chunks} đoạn · ${s.vectors} vector`);
})()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
