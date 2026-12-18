/**
 * Tìm kiếm ngữ nghĩa trên nội dung bài học (embedding) + RAG cho trợ lý học viên.
 *
 * Đánh chỉ mục: nội dung bài (Markdown / HTML cũ) → các đoạn ~900 ký tự theo tiêu đề mục (lesson_chunks)
 * → vector của MỖI model embedding đang cấu hình (lesson_chunk_vectors; vd. Gemini + embeddinggemma local) → Gemini
 * sập / hết quota thì câu hỏi được embed bằng model local và so với vector local, tìm kiếm & RAG vẫn chạy.
 * Mỗi bài có content_hash: nội dung không đổi thì không cắt / embed lại (tiết kiệm quota); chỉ embed bù model còn thiếu.
 * Embed lỗi (mất mạng / hết quota) vẫn lưu đoạn văn → tìm theo từ khóa vẫn chạy, lần sau embed bù.
 *
 * Tìm kiếm (hybrid): điểm = 0.8 × cosine (câu hỏi và đoạn cùng một model) + 0.2 × điểm từ khóa (IDF, bỏ dấu tiếng Việt).
 * Ngưỡng điểm theo từng model (thresholdsFor).
 * Không embed được câu truy vấn → chỉ dùng điểm từ khóa. Quyền xem:
 *   - khóa PUBLISHED, hoặc ARCHIVED (ngừng bán) với người đã ghi danh — họ vẫn học tiếp; bài chưa ẩn (hidden_at IS NULL);
 *   - đoạn trích (snippet) chỉ trả cho bài học viên được xem (đã ghi danh hoặc bài xem thử) — bài khác chỉ có tên
 *     (locked) để học viên biết khóa nào dạy nội dung đó, không lộ nội dung trả phí;
 *   - RAG cho trợ lý chỉ dùng đoạn của bài được xem.
 */
const crypto = require('crypto');
const pool = require('../../config/db');
const llm = require('../llm');
const { lockedLessonIds } = require('../lesson-access');
const { looksLikeHtml } = require('./quiz-generator');

const CHUNK_TARGET = 900;     // ký tự / đoạn
const CHUNK_MAX_PER_LESSON = 30;
const SNIPPET_LEN = 220;
const SEMANTIC_WEIGHT = 0.8;
// Ngưỡng điểm theo model embedding (mỗi model có phân bố cosine khác nhau), hiệu chỉnh trên 51 bài thật:
// - gemini-embedding-001: câu lạc đề ≤ 0.49, câu liên quan thường 0.58–0.8
// - embeddinggemma (Ollama): câu lạc đề ≤ 0.19, câu liên quan 0.40–0.70 (10/10 xếp đúng bài ở hạng 1)
// Ghi đè bằng env: SEARCH_MIN_SCORE / RAG_MIN_SCORE (Gemini), OLLAMA_SEARCH_MIN_SCORE / OLLAMA_RAG_MIN_SCORE (local).
const num = (name, fallback) => (process.env[name] !== undefined && process.env[name] !== '' ? Number(process.env[name]) : fallback);
function thresholdsFor(label) {
  if (String(label).startsWith('ollama/')) {
    return { search: num('OLLAMA_SEARCH_MIN_SCORE', 0.3), rag: num('OLLAMA_RAG_MIN_SCORE', 0.35) };
  }
  return { search: num('SEARCH_MIN_SCORE', 0.53), rag: num('RAG_MIN_SCORE', 0.57) };
}
const KEYWORD_MIN_SCORE = 0.34; // khi không embed được câu hỏi (chỉ điểm từ khóa)
// Câu hỏi của người dùng phải embed nhanh — Gemini treo thì chuyển model sau 8 s thay vì chờ 20 s
const QUERY_EMBED_TIMEOUT_MS = Number(process.env.QUERY_EMBED_TIMEOUT_MS) || 8000;
const RAG_MAX_SOURCES = 3;
const RELATIVE_GAP = 0.12;   // kết quả thấp hơn kết quả tốt nhất quá mức này thì bỏ
const QUERY_CACHE_MAX = 300;

/* ── Chuẩn hóa văn bản ─────────────────────────────────────────── */

/** HTML cũ → văn bản; Markdown giữ nguyên (heading dùng để cắt đoạn). */
function toText(content) {
  const s = String(content ?? '');
  if (!looksLikeHtml(s)) return s.replace(/\r\n/g, '\n').trim();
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

/** Tăng khi đổi cách cắt đoạn (toText / chunkLesson): hash của mọi bài đổi theo → server tự đánh chỉ mục lại lúc khởi động. */
const CHUNKER_VERSION = 2;
const lessonHash = (l) => crypto.createHash('sha1')
  .update(`v${CHUNKER_VERSION}\n${l.courseTitle}\n${l.title}\n${l.content ?? ''}`).digest('hex');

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
 * Đánh chỉ mục 1 bài:
 * 1. Nội dung đổi (content_hash khác) hoặc force → cắt đoạn lại (vector cũ bị xóa theo khóa ngoại).
 * 2. Mỗi model embedding đang cấu hình (llm.embedModels(), vd. Gemini + Ollama) mà còn thiếu vector → embed bù.
 *    Model lỗi thì bỏ qua (lần sau embed bù); skipLabels: model đã lỗi trong cùng lượt indexAll → khỏi thử lại.
 * Trả { lessonId, chunks, rechunked, models: [nhãn model đã đủ vector], embedded, skipped }.
 */
async function indexLesson(lessonId, { force = false, skipLabels = null } = {}) {
  const lesson = await loadLesson(lessonId);
  if (!lesson) {
    await pool.query('DELETE FROM lesson_chunks WHERE lesson_id = ?', [lessonId]);
    return { lessonId, chunks: 0, rechunked: false, models: [], embedded: false, skipped: false };
  }
  const hash = lessonHash(lesson);
  const [existing] = await pool.query(
    'SELECT id, heading, text, content_hash FROM lesson_chunks WHERE lesson_id = ? ORDER BY chunk_index', [lessonId],
  );
  const rechunk = force || !existing.length || existing.some((r) => r.content_hash !== hash);

  let rows = existing;
  if (rechunk) {
    let chunks = chunkLesson(lesson.content);
    if (!chunks.length) chunks = [{ heading: null, text: lesson.title }]; // bài chỉ có video: vẫn tìm được theo tên
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('DELETE FROM lesson_chunks WHERE lesson_id = ?', [lessonId]);
      await conn.query(
        'INSERT INTO lesson_chunks (lesson_id, course_id, chunk_index, heading, text, content_hash) VALUES ?',
        [chunks.map((c, i) => [lessonId, lesson.courseId, i, c.heading, c.text, hash])],
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    [rows] = await pool.query('SELECT id, heading, text FROM lesson_chunks WHERE lesson_id = ? ORDER BY chunk_index', [lessonId]);
  }

  const [have] = await pool.query('SELECT chunk_id, model FROM lesson_chunk_vectors WHERE chunk_id IN (?)', [rows.map((r) => r.id)]);
  const present = new Set(have.map((h) => `${h.chunk_id}|${h.model}`));
  const complete = [];
  let added = 0;
  for (const label of llm.embedModels()) {
    const missing = rows.filter((r) => !present.has(`${r.id}|${label}`));
    if (!missing.length) { complete.push(label); continue; }
    if (skipLabels?.has(label)) continue;
    try {
      const { vectors } = await llm.embed({ texts: missing.map((r) => embedText(lesson, r)), task: 'document', only: [label] });
      await pool.query(
        'INSERT INTO lesson_chunk_vectors (chunk_id, model, embedding) VALUES ? ON DUPLICATE KEY UPDATE embedding = VALUES(embedding)',
        [missing.map((r, i) => [r.id, label, toBlob(vectors[i])])],
      );
      complete.push(label);
      added += missing.length;
    } catch (err) {
      skipLabels?.add(label);
      if (err.code !== 'NOT_CONFIGURED') console.warn(`[lesson-index] embed lesson ${lessonId} (${label}):`, err.code ?? '', err.message);
    }
  }
  return {
    lessonId, chunks: rows.length, rechunked: rechunk, models: complete, embedded: complete.length > 0,
    skipped: !rechunk && added === 0,
  };
}

/** Các bài cần đánh chỉ mục (mới / đổi nội dung / thiếu vector của một model đang cấu hình / đã xóa). */
async function staleLessonIds() {
  const labels = llm.embedModels();
  const [lessons] = await pool.query(
    `SELECT l.id, l.title, l.content, c.title AS courseTitle FROM lessons l JOIN courses c ON c.id = l.course_id`,
  );
  const [chunks] = await pool.query(
    'SELECT lesson_id, MIN(content_hash) AS h, MAX(content_hash) AS h2, COUNT(*) AS n FROM lesson_chunks GROUP BY lesson_id',
  );
  const [vectors] = await pool.query(
    `SELECT c.lesson_id, v.model, COUNT(*) AS n FROM lesson_chunk_vectors v JOIN lesson_chunks c ON c.id = v.chunk_id
     GROUP BY c.lesson_id, v.model`,
  );
  const byLesson = new Map(chunks.map((c) => [c.lesson_id, c]));
  const vecCount = new Map(vectors.map((v) => [`${v.lesson_id}|${v.model}`, Number(v.n)]));
  const stale = lessons.filter((l) => {
    const c = byLesson.get(l.id);
    if (!c) return true;
    if (c.h !== c.h2 || c.h !== lessonHash(l)) return true;
    return labels.some((label) => (vecCount.get(`${l.id}|${label}`) ?? 0) < Number(c.n));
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
  const skipLabels = new Set(); // model lỗi ở bài đầu → các bài sau khỏi chờ lỗi lại
  const results = [];
  for (const id of ids) {
    const r = await indexLesson(id, { force, skipLabels });
    results.push(r);
    onProgress?.(r);
  }
  return results;
}

/* Hàng đợi nền: lưu bài → đánh chỉ mục sau 3 giây (gộp nhiều lần lưu liên tiếp), tuần tự, không bao giờ throw. */
const pending = new Map();
let chain = Promise.resolve();
const autoEnabled = () => process.env.AI_INDEX_AUTO !== 'false';

/*
 * Embedding lỗi (hết quota / mất mạng) → tự embed bù sau 1, 5, 30 phút, rồi mỗi 2 giờ tới khi đủ. Không hẹn lại thì bài
 * vừa sửa mất vector cũ, gần như biến mất khỏi tìm kiếm tới lần lưu bài / khởi động server sau.
 * Một hẹn giờ chung: indexAll chỉ làm các bài còn thiếu, model đang lỗi chỉ bị gọi 1 lần mỗi lượt.
 */
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
let retryTimer = null;
let retryCount = 0;
function retryIfIncomplete(results) {
  const expected = llm.embedModels().length;
  if (!results.some((r) => r.chunks && r.models.length < expected)) return false;
  if (retryTimer) return true;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    chain = chain.then(async () => { if (!retryIfIncomplete(await indexAll())) retryCount = 0; })
      .catch((err) => console.warn('[lesson-index] retry:', err.message));
  }, RETRY_DELAYS_MS[Math.min(retryCount, RETRY_DELAYS_MS.length - 1)]);
  retryTimer.unref?.();
  retryCount += 1;
  return true;
}

function scheduleIndex(lessonId) {
  const id = parseInt(lessonId, 10);
  if (!id || !autoEnabled()) return;
  clearTimeout(pending.get(id));
  const timer = setTimeout(() => {
    pending.delete(id);
    chain = chain.then(async () => { retryIfIncomplete([await indexLesson(id)]); }).catch((err) => console.warn('[lesson-index]', id, err.message));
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
      retryIfIncomplete(done);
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
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd')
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
  // llm.embed thử theo thứ tự labels, bỏ qua model đang lỗi (circuit breaker) → Gemini sập thì dùng model local
  const { label, vectors } = await llm.embed({ texts: [query], task: 'query', only: labels, signal, timeoutMs: QUERY_EMBED_TIMEOUT_MS });
  queryCache.set(`${label}\n${query}`, vectors[0]);
  if (queryCache.size > QUERY_CACHE_MAX) queryCache.delete(queryCache.keys().next().value);
  return { label, vector: vectors[0] };
}

/**
 * Bài chưa tới lượt (học lần lượt, services/lesson-access.js) → accessible false + locked true: không có đoạn trích,
 * không vào prompt của trợ lý.
 * Tìm các đoạn liên quan. userId null = khách (không có đoạn trích). Chỉ bài đã ghi danh mới "mở được" — bài xem thử
 * không tính, vì trình phát /learn chỉ dành cho người đã ghi danh.
 * purpose: 'search' (ô tìm kiếm) | 'rag' (đưa vào prompt — ngưỡng cao hơn); minScore: ghi đè ngưỡng (hiệu chỉnh / test).
 * semanticWeight / relativeGap: chỉ để đo (scripts/search-weights.js) — nơi gọi thật luôn dùng mặc định.
 * Trả { mode: 'semantic' | 'keyword', model, results: [{ lessonId, courseId, courseSlug, courseTitle, lessonTitle,
 *   heading, snippet|null, text|null, accessible, score }] } — mỗi bài 1 kết quả (đoạn tốt nhất).
 */
async function searchLessons({
  query, userId = null, courseId = null, accessibleOnly = false, limit = 8, minScore, purpose = 'search', signal, allAccess = false,
  semanticWeight = SEMANTIC_WEIGHT, relativeGap = RELATIVE_GAP,
} = {}) {
  const q = String(query ?? '').trim().slice(0, 300);
  if (!q) return { mode: 'keyword', model: null, results: [] };
  const params = [userId ?? 0];
  let where = "(c.status = 'PUBLISHED' OR (c.status = 'ARCHIVED' AND e.id IS NOT NULL)) AND l.hidden_at IS NULL";
  if (courseId) { where += ' AND ch.course_id = ?'; params.push(courseId); }
  const [rows] = await pool.query(
    `SELECT ch.id AS chunkId, ch.lesson_id AS lessonId, ch.course_id AS courseId, ch.heading, ch.text,
            l.title AS lessonTitle, c.slug AS courseSlug, c.title AS courseTitle,
            (e.id IS NOT NULL) AS enrolled
     FROM lesson_chunks ch
     JOIN lessons l ON l.id = ch.lesson_id
     JOIN courses c ON c.id = ch.course_id
     LEFT JOIN enrollments e ON e.course_id = c.id AND e.user_id = ?
     WHERE ${where}`,
    params,
  );
  const lockedIds = allAccess ? new Set() : await lockedLessonIds(userId);
  const candidates = rows
    .map((r) => ({ ...r, locked: lockedIds.has(r.lessonId), accessible: allAccess || (Boolean(Number(r.enrolled)) && !lockedIds.has(r.lessonId)) }))
    .filter((r) => !accessibleOnly || r.accessible);
  if (!candidates.length) return { mode: 'keyword', model: null, results: [] };

  // Model có vector cho các đoạn này, theo thứ tự ưu tiên của chuỗi cấu hình
  const ids = candidates.map((r) => r.chunkId);
  const [coverage] = await pool.query('SELECT model, COUNT(*) AS n FROM lesson_chunk_vectors WHERE chunk_id IN (?) GROUP BY model', [ids]);
  const covered = new Set(coverage.map((c) => c.model));
  const labels = llm.embedModels().filter((m) => covered.has(m));
  let qv = null;
  if (labels.length) {
    try { qv = await queryVector(q, labels, signal); } catch (err) {
      if (err.code === 'ABORTED') throw err;
      console.warn('[lesson-index] query embed:', err.code ?? '', err.message);
    }
  }
  const vectors = new Map();
  if (qv) {
    const [vrows] = await pool.query('SELECT chunk_id, embedding FROM lesson_chunk_vectors WHERE model = ? AND chunk_id IN (?)', [qv.label, ids]);
    for (const v of vrows) vectors.set(v.chunk_id, fromBlob(v.embedding));
  }

  const kw = keywordScorer(q, candidates.map((r) => `${r.lessonTitle} ${r.heading ?? ''} ${r.text}`));
  const scored = candidates.map((r, i) => {
    const k = kw(i);
    const v = vectors.get(r.chunkId);
    const semantic = v && v.length === qv.vector.length ? dot(v, qv.vector) : null;
    const score = semantic === null ? k * (qv ? 0.6 : 1) : semanticWeight * semantic + (1 - semanticWeight) * k;
    return { r, score };
  });

  const threshold = minScore ?? (qv ? thresholdsFor(qv.label)[purpose === 'rag' ? 'rag' : 'search'] : KEYWORD_MIN_SCORE);
  const best = new Map();
  for (const s of scored) {
    if (s.score < threshold) continue;
    const prev = best.get(s.r.lessonId);
    if (!prev || s.score > prev.score) best.set(s.r.lessonId, s);
  }
  // Ngưỡng tương đối: bỏ kết quả kém xa kết quả tốt nhất (đoạn "giới thiệu khóa" chung chung hay lọt ngưỡng tuyệt đối)
  const ranked = [...best.values()].sort((a, b) => b.score - a.score);
  const floor = ranked.length ? ranked[0].score - relativeGap : 0;
  const results = ranked.filter((s) => s.score >= floor).slice(0, limit).map(({ r, score }) => ({
    lessonId: r.lessonId,
    courseId: r.courseId,
    courseSlug: r.courseSlug,
    courseTitle: r.courseTitle,
    lessonTitle: r.lessonTitle,
    heading: r.heading,
    accessible: r.accessible,
    locked: r.locked,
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
      query: message, userId, accessibleOnly: true, limit: RAG_MAX_SOURCES + 1, purpose: 'rag', signal,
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
  searchLessons, retrieveForChat, lessonHash, thresholdsFor, SEMANTIC_WEIGHT,
};
