/**
 * Tìm kiếm ngữ nghĩa trên nội dung bài học (embedding) + RAG cho trợ lý học viên.
 *
 * Đánh chỉ mục: nội dung bài (Markdown / HTML cũ) → các đoạn ~900 ký tự theo tiêu đề mục → embedding (llm.embed)
 * → bảng lesson_chunks. Mỗi bài có content_hash: nội dung không đổi thì không embed lại (tiết kiệm quota).
 * Embed lỗi (mất mạng / hết quota) vẫn lưu đoạn văn với embedding NULL → tìm theo từ khóa vẫn chạy, lần sau embed bù.
 *
 * Tìm kiếm (hybrid): điểm = 0.8 × cosine (cùng model với chỉ mục) + 0.2 × điểm từ khóa (IDF, bỏ dấu tiếng Việt).
 * Không embed được câu truy vấn → chỉ dùng điểm từ khóa. Quyền xem:
 *   - chỉ khóa PUBLISHED, bài chưa ẩn (hidden_at IS NULL);
 *   - đoạn trích (snippet) chỉ trả cho bài học viên được xem (đã ghi danh hoặc bài xem thử) — bài khác chỉ có tên
 *     (locked) để học viên biết khóa nào dạy nội dung đó, không lộ nội dung trả phí;
 *   - RAG cho trợ lý chỉ dùng đoạn của bài được xem.
 */
const crypto = require('crypto');
const pool = require('../../config/db');
const llm = require('../llm');

const CHUNK_TARGET = 900;     // ký tự / đoạn
const CHUNK_MAX_PER_LESSON = 30;
const SNIPPET_LEN = 220;
const SEMANTIC_WEIGHT = 0.8;
// Ngưỡng điểm (đo với gemini-embedding-001 trên 51 bài thật: câu lạc đề ≤ 0.49, câu liên quan thường 0.58–0.8).
// Model embedding khác có phân bố điểm khác → chỉnh SEARCH_MIN_SCORE / RAG_MIN_SCORE.
const MIN_SCORE = () => Number(process.env.SEARCH_MIN_SCORE ?? 0.53);
const RAG_MIN_SCORE = () => Number(process.env.RAG_MIN_SCORE ?? 0.57);
const RAG_MAX_SOURCES = 3;
const RELATIVE_GAP = 0.12;   // kết quả thấp hơn kết quả tốt nhất quá mức này thì bỏ
const QUERY_CACHE_MAX = 300;

/* ── Chuẩn hóa văn bản ─────────────────────────────────────────── */

/** HTML cũ → văn bản; Markdown giữ nguyên (heading dùng để cắt đoạn). */
function toText(content) {
  const s = String(content ?? '');
  if (!/<\/?(p|div|h[1-6]|ul|ol|li|br|pre|code|span|strong|em)\b/i.test(s)) return s.replace(/\r\n/g, '\n').trim();
  return s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${'#'.repeat(Number(n))} ${t.replace(/<[^>]+>/g, '')}\n\n`)
    .replace(/<\/(p|div|li|pre)>|<br\s*\/?>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Cắt bài học thành các đoạn: gom các khối (cách nhau dòng trống, khối code giữ nguyên) đến ~CHUNK_TARGET ký tự,
 * cắt mới khi gặp tiêu đề mục (#…). Mỗi đoạn nhớ tiêu đề mục gần nhất.
 */
function chunkLesson(content) {
  const text = toText(content);
  if (!text) return [];
  // Tách khối, giữ nguyên khối ```code``` (có thể chứa dòng trống)
  const blocks = [];
  const parts = text.split(/(```[\s\S]*?```)/g);
  for (const part of parts) {
    if (part.startsWith('```')) blocks.push(part.trim());
    else blocks.push(...part.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean));
  }

  const chunks = [];
  let heading = null;
  let buf = [];
  let bufHeading = null;
  const flush = () => {
    const t = buf.join('\n\n').trim();
    if (t) chunks.push({ heading: bufHeading, text: t.slice(0, CHUNK_TARGET * 2) });
    buf = [];
  };
  for (let block of blocks) {
    // Khối mở đầu bằng tiêu đề mục ("### Ý chính\n- …"): cắt đoạn mới, phần còn lại là nội dung của mục
    const h = block.match(/^#{1,6}\s+(.+)(?:\n|$)/);
    if (h) {
      flush();
      heading = h[1].trim().slice(0, 255);
      bufHeading = heading;
      block = block.slice(h[0].length).trim();
      if (!block) continue;
    }
    const size = buf.join('\n\n').length;
    if (size && size + block.length > CHUNK_TARGET) { flush(); bufHeading = heading; }
    if (!buf.length) bufHeading = heading;
    buf.push(block);
  }
  flush();
  return chunks.slice(0, CHUNK_MAX_PER_LESSON);
}

const lessonHash = (l) => crypto.createHash('sha1')
  .update(`${l.courseTitle}\n${l.title}\n${l.content ?? ''}`).digest('hex');

/** Văn bản đưa vào embedding: kèm tên khóa / bài / mục để đoạn ngắn vẫn đủ ngữ cảnh. */
const embedText = (l, c) => `${l.courseTitle} › ${l.title}${c.heading ? ` › ${c.heading}` : ''}\n${c.text}`;

const toBlob = (v) => (v ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : null);
function fromBlob(buf) {
  if (!buf) return null;
  const b = Buffer.from(buf); // copy → căn lề 4 byte cho Float32Array
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
}

/* ── Đánh chỉ mục ──────────────────────────────────────────────── */

async function loadLesson(lessonId) {
  const [[row]] = await pool.query(
    `SELECT l.id, l.course_id AS courseId, l.title, l.content, c.title AS courseTitle
     FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?`,
    [lessonId],
  );
  return row ?? null;
}

/**
 * Đánh chỉ mục 1 bài. Bỏ qua nếu nội dung không đổi và đã có embedding của model ưu tiên.
 * Trả { lessonId, chunks, embedded, skipped, model }.
 */
async function indexLesson(lessonId, { force = false } = {}) {
  const lesson = await loadLesson(lessonId);
  if (!lesson) {
    await pool.query('DELETE FROM lesson_chunks WHERE lesson_id = ?', [lessonId]);
    return { lessonId, chunks: 0, embedded: false, skipped: false, model: null };
  }
  const hash = lessonHash(lesson);
  const preferred = llm.embedModels()[0] ?? null;
  const [existing] = await pool.query(
    'SELECT content_hash, embedding_model, embedding IS NULL AS missing FROM lesson_chunks WHERE lesson_id = ?', [lessonId],
  );
  const upToDate = existing.length
    && existing.every((r) => r.content_hash === hash && !r.missing && (!preferred || r.embedding_model === preferred));
  if (upToDate && !force) {
    return { lessonId, chunks: existing.length, embedded: true, skipped: true, model: existing[0].embedding_model };
  }

  let chunks = chunkLesson(lesson.content);
  if (!chunks.length) chunks = [{ heading: null, text: lesson.title }]; // bài chỉ có video: vẫn tìm được theo tên

  let label = null;
  let vectors = [];
  try {
    ({ label, vectors } = await llm.embed({ texts: chunks.map((c) => embedText(lesson, c)), task: 'document' }));
  } catch (err) {
    if (err.code !== 'NOT_CONFIGURED') console.warn(`[lesson-index] embed lesson ${lessonId}:`, err.code ?? '', err.message);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM lesson_chunks WHERE lesson_id = ?', [lessonId]);
    await conn.query(
      `INSERT INTO lesson_chunks (lesson_id, course_id, chunk_index, heading, text, embedding, embedding_model, content_hash)
       VALUES ?`,
      [chunks.map((c, i) => [lessonId, lesson.courseId, i, c.heading, c.text, toBlob(vectors[i]), vectors[i] ? label : null, hash])],
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return { lessonId, chunks: chunks.length, embedded: vectors.length > 0, skipped: false, model: label };
}

/** Các bài cần đánh chỉ mục (mới / đổi nội dung / chưa có embedding của model ưu tiên / đã xóa). */
async function staleLessonIds() {
  const preferred = llm.embedModels()[0] ?? null;
  const [lessons] = await pool.query(
    `SELECT l.id, l.title, l.content, c.title AS courseTitle FROM lessons l JOIN courses c ON c.id = l.course_id`,
  );
  const [chunks] = await pool.query(
    `SELECT lesson_id, MIN(content_hash) AS h, MAX(content_hash) AS h2, SUM(embedding IS NULL) AS missing,
            SUM(embedding_model <> ? OR embedding_model IS NULL) AS other
     FROM lesson_chunks GROUP BY lesson_id`,
    [preferred ?? ''],
  );
  const byLesson = new Map(chunks.map((c) => [c.lesson_id, c]));
  const stale = lessons.filter((l) => {
    const c = byLesson.get(l.id);
    if (!c) return true;
    if (c.h !== c.h2 || c.h !== lessonHash(l)) return true;
    return preferred ? Number(c.missing) > 0 || Number(c.other) > 0 : false;
  }).map((l) => l.id);
  const live = new Set(lessons.map((l) => l.id));
  const orphans = chunks.map((c) => c.lesson_id).filter((id) => !live.has(id));
  return { stale, orphans };
}

/** Đánh chỉ mục mọi bài cần thiết. onProgress(result) cho script. */
async function indexAll({ force = false, onProgress } = {}) {
  const { stale, orphans } = await staleLessonIds();
  if (orphans.length) await pool.query('DELETE FROM lesson_chunks WHERE lesson_id IN (?)', [orphans]);
  const ids = force ? (await pool.query('SELECT id FROM lessons'))[0].map((r) => r.id) : stale;
  const results = [];
  for (const id of ids) {
    const r = await indexLesson(id, { force });
    results.push(r);
    onProgress?.(r);
  }
  return results;
}

/* Hàng đợi nền: lưu bài → đánh chỉ mục sau 3 giây (gộp nhiều lần lưu liên tiếp), tuần tự, không bao giờ throw. */
const pending = new Map();
let chain = Promise.resolve();
const autoEnabled = () => process.env.AI_INDEX_AUTO !== 'false';

function scheduleIndex(lessonId) {
  const id = parseInt(lessonId, 10);
  if (!id || !autoEnabled()) return;
  clearTimeout(pending.get(id));
  const timer = setTimeout(() => {
    pending.delete(id);
    chain = chain.then(() => indexLesson(id)).catch((err) => console.warn('[lesson-index]', id, err.message));
  }, 3000);
  timer.unref?.();
  pending.set(id, timer);
}

/** Lúc khởi động server: đánh chỉ mục bù các bài cũ / thiếu embedding (chạy nền). */
function startIndexer({ delayMs = 5000 } = {}) {
  if (!autoEnabled()) return;
  const t = setTimeout(() => {
    chain = chain.then(async () => {
      const done = await indexAll();
      const embedded = done.filter((r) => r.embedded).length;
      if (done.length) console.log(`[lesson-index] đã đánh chỉ mục ${done.length} bài (${embedded} có embedding)`);
    }).catch((err) => console.warn('[lesson-index] startup:', err.message));
  }, delayMs);
  t.unref?.();
}

/* ── Tìm kiếm ──────────────────────────────────────────────────── */

const STOPWORDS = new Set(('la gi cua va cac nhung mot cho voi trong khi thi ma de duoc co khong nao nhu the nay do '
  + 'ban minh toi em hay giup ve tu den bang sao lam the nao the the hoc bai the what is the a an of to in how '
  + 'and or for with why does do i you').split(' '));

/** Chữ thường, bỏ dấu tiếng Việt, tách từ (giữ ký hiệu JS như ===, ?.). */
function tokenize(text) {
  return String(text ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd')
    .toLowerCase()
    .match(/[a-z0-9_$]+(?:\.[a-z0-9_$]+)*|===|!==|=>|\?\?|\?\./g) ?? [];
}

function keywordScorer(query, docs) {
  const q = [...new Set(tokenize(query).filter((t) => t.length > 1 && !STOPWORDS.has(t)))];
  if (!q.length) return () => 0;
  const docTokens = docs.map((d) => new Set(tokenize(d)));
  const n = docs.length || 1;
  const idf = new Map(q.map((t) => {
    const df = docTokens.reduce((s, set) => s + (set.has(t) ? 1 : 0), 0);
    return [t, Math.log(1 + (n - df + 0.5) / (df + 0.5))];
  }));
  const totalIdf = [...idf.values()].reduce((a, b) => a + b, 0) || 1;
  return (i) => q.reduce((s, t) => s + (docTokens[i].has(t) ? idf.get(t) : 0), 0) / totalIdf;
}

const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += a[i] * b[i];
  return s;
};

const queryCache = new Map();
async function queryVector(query, labels, signal) {
  for (const label of labels) {
    const hit = queryCache.get(`${label}\n${query}`);
    if (hit) return { label, vector: hit };
  }
  const { label, vectors } = await llm.embed({ texts: [query], task: 'query', only: labels, signal });
  queryCache.set(`${label}\n${query}`, vectors[0]);
  if (queryCache.size > QUERY_CACHE_MAX) queryCache.delete(queryCache.keys().next().value);
  return { label, vector: vectors[0] };
}

/**
 * Tìm các đoạn liên quan. userId null = khách (chỉ bài xem thử có đoạn trích).
 * Trả { mode: 'semantic' | 'keyword', model, results: [{ lessonId, courseId, courseSlug, courseTitle, lessonTitle,
 *   heading, snippet|null, text|null, accessible, score }] } — mỗi bài 1 kết quả (đoạn tốt nhất).
 */
async function searchLessons({ query, userId = null, courseId = null, accessibleOnly = false, limit = 8, minScore, signal, allAccess = false } = {}) {
  const q = String(query ?? '').trim().slice(0, 300);
  if (!q) return { mode: 'keyword', model: null, results: [] };
  const params = [userId ?? 0];
  let where = "c.status = 'PUBLISHED' AND l.hidden_at IS NULL";
  if (courseId) { where += ' AND ch.course_id = ?'; params.push(courseId); }
  const [rows] = await pool.query(
    `SELECT ch.lesson_id AS lessonId, ch.course_id AS courseId, ch.heading, ch.text, ch.embedding, ch.embedding_model AS model,
            l.title AS lessonTitle, l.is_preview AS isPreview, c.slug AS courseSlug, c.title AS courseTitle,
            (e.id IS NOT NULL) AS enrolled
     FROM lesson_chunks ch
     JOIN lessons l ON l.id = ch.lesson_id
     JOIN courses c ON c.id = ch.course_id
     LEFT JOIN enrollments e ON e.course_id = c.id AND e.user_id = ?
     WHERE ${where}`,
    params,
  );
  const candidates = rows
    .map((r) => ({ ...r, accessible: allAccess || Boolean(Number(r.enrolled)) || Boolean(Number(r.isPreview)) }))
    .filter((r) => !accessibleOnly || r.accessible);
  if (!candidates.length) return { mode: 'keyword', model: null, results: [] };

  // Model của chỉ mục (nhiều nhất) → embed câu truy vấn bằng đúng model đó
  const counts = new Map();
  for (const r of candidates) if (r.model) counts.set(r.model, (counts.get(r.model) ?? 0) + 1);
  const labels = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m)
    .filter((m) => llm.embedModels().includes(m));
  let qv = null;
  if (labels.length) {
    try { qv = await queryVector(q, labels, signal); } catch (err) {
      if (err.code === 'ABORTED') throw err;
      console.warn('[lesson-index] query embed:', err.code ?? '', err.message);
    }
  }

  const kw = keywordScorer(q, candidates.map((r) => `${r.lessonTitle} ${r.heading ?? ''} ${r.text}`));
  const scored = candidates.map((r, i) => {
    const k = kw(i);
    let semantic = null;
    if (qv && r.model === qv.label && r.embedding) {
      const v = fromBlob(r.embedding);
      if (v.length === qv.vector.length) semantic = dot(v, qv.vector);
    }
    const score = semantic === null ? k * (qv ? 0.6 : 1) : SEMANTIC_WEIGHT * semantic + (1 - SEMANTIC_WEIGHT) * k;
    return { r, score, semantic };
  });

  const threshold = minScore ?? (qv ? MIN_SCORE() : 0.34);
  const best = new Map();
  for (const s of scored) {
    if (s.score < threshold) continue;
    const prev = best.get(s.r.lessonId);
    if (!prev || s.score > prev.score) best.set(s.r.lessonId, s);
  }
  // Ngưỡng tương đối: bỏ kết quả kém xa kết quả tốt nhất (đoạn "giới thiệu khóa" chung chung hay lọt ngưỡng tuyệt đối)
  const ranked = [...best.values()].sort((a, b) => b.score - a.score);
  const floor = ranked.length ? ranked[0].score - RELATIVE_GAP : 0;
  const results = ranked.filter((s) => s.score >= floor).slice(0, limit).map(({ r, score }) => ({
    lessonId: r.lessonId,
    courseId: r.courseId,
    courseSlug: r.courseSlug,
    courseTitle: r.courseTitle,
    lessonTitle: r.lessonTitle,
    heading: r.heading,
    accessible: r.accessible,
    snippet: r.accessible ? r.text.replace(/```[a-z]*\n?/g, '').replace(/\s+/g, ' ').slice(0, SNIPPET_LEN) : null,
    text: r.accessible ? r.text : null,
    score: Math.round(score * 1000) / 1000,
  }));
  return { mode: qv ? 'semantic' : 'keyword', model: qv?.label ?? null, results };
}

/**
 * RAG cho trợ lý: tối đa 3 đoạn từ bài học viên được xem, đủ liên quan. Không bao giờ throw (lỗi → []).
 * excludeLessonId: bài đang mở (nội dung đã có trong prompt).
 */
async function retrieveForChat({ message, userId = null, excludeLessonId = null, signal }) {
  try {
    const { results, mode } = await searchLessons({
      query: message, userId, accessibleOnly: true, limit: RAG_MAX_SOURCES + 1, minScore: RAG_MIN_SCORE(), signal,
    });
    if (mode !== 'semantic') return []; // chỉ dựa vào từ khóa dễ trích nhầm → không đưa vào prompt
    return results.filter((r) => r.lessonId !== excludeLessonId).slice(0, RAG_MAX_SOURCES);
  } catch (err) {
    if (err.code !== 'ABORTED') console.warn('[lesson-index] retrieve:', err.message);
    return [];
  }
}

module.exports = {
  chunkLesson, toText, tokenize, indexLesson, indexAll, staleLessonIds, scheduleIndex, startIndexer,
  searchLessons, retrieveForChat, lessonHash, RAG_MIN_SCORE,
};
