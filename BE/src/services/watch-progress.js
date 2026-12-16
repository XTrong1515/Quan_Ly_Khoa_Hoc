/**
 * Thời lượng xem tối thiểu: học viên phải xem thật ≥ MIN_WATCH_PERCENT % video mới được tính hoàn thành bài.
 *
 * - Lưu các ĐOẠN đã phát (giây, đã gộp) chứ không lưu tổng thời gian: tua qua hay xem lặp một đoạn đều không tăng %.
 * - Trình duyệt báo đoạn đã phát, máy chủ không tin ngay: mỗi lần báo chỉ được cộng tối đa thời gian thực trôi qua
 *   từ lần báo trước × MAX_RATE (tốc độ phát cao nhất của trình phát). Phần vượt không mất, trình duyệt gửi lại lần sau.
 * - Chỉ áp dụng khi video phát được (HLS READY) và biết độ dài; video đang mã hóa / lỗi thì không chặn học viên.
 */
const pool = require('../config/db');

const MAX_RATE = 2;
const MAX_CREDIT_MS = 240_000; // mất mạng vài phút vẫn được tính bù, nghỉ một ngày thì không được cộng dồn cả ngày
const MAX_RANGES_PER_REPORT = 200;

function minPercent() {
  const n = Number(process.env.MIN_WATCH_PERCENT || 80);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 80;
}

/** Đoạn [từ, đến) theo giây nguyên, nằm trong video, sắp xếp và gộp các đoạn chồng / liền nhau. Bỏ dữ liệu sai. */
function normalizeRanges(input, duration) {
  if (!Array.isArray(input)) return [];
  const clean = input
    .filter((r) => Array.isArray(r) && Number.isFinite(r[0]) && Number.isFinite(r[1]))
    .map(([a, b]) => [Math.max(0, Math.ceil(a)), Math.min(duration, Math.floor(b))])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of clean) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const totalSeconds = (ranges) => ranges.reduce((sum, [a, b]) => sum + b - a, 0);

/** Phần của `ranges` chưa có trong `known` (cả hai đã chuẩn hóa). */
function subtractRanges(ranges, known) {
  const out = [];
  for (const [a, b] of ranges) {
    let from = a;
    for (const [x, y] of known) {
      if (y <= from) continue;
      if (x >= b) break;
      if (x > from) out.push([from, x]);
      from = Math.max(from, y);
      if (from >= b) break;
    }
    if (from < b) out.push([from, b]);
  }
  return out;
}

/** Cộng thêm tối đa `budget` giây mới vào các đoạn đã có. */
function addWithin(known, reported, budget, duration) {
  let left = budget;
  const granted = [];
  for (const [a, b] of subtractRanges(reported, known)) {
    if (left <= 0) break;
    const take = Math.min(b - a, left);
    granted.push([a, a + take]);
    left -= take;
  }
  return { ranges: normalizeRanges([...known, ...granted], duration), added: budget - left };
}

const parse = (value) => {
  if (typeof value !== 'string') return value ?? [];
  try { return JSON.parse(value); } catch { return []; }
};

/** lesson: { video_key, hls_status, video_seconds }; watchedRanges: cột lesson_progress.watched_ranges (có thể null). */
function summarize(lesson, watchedRanges) {
  const duration = lesson.video_seconds ?? 0;
  const requiredPercent = minPercent();
  const required = requiredPercent > 0 && !!lesson.video_key && lesson.hls_status === 'READY' && duration > 0;
  const ranges = normalizeRanges(parse(watchedRanges), duration);
  const watched = totalSeconds(ranges);
  const met = !required || watched >= Math.ceil((duration * requiredPercent) / 100);
  // Làm tròn xuống: không bao giờ hiện "80%" khi thật ra chưa đủ
  const percent = duration > 0 ? Math.floor((watched / duration) * 100) : 0;
  return { required, met, requiredPercent, percent, videoSeconds: duration, ranges };
}

/** Ghi vị trí đang xem + các đoạn vừa phát. Khóa dòng tiến độ để hai tab báo cùng lúc không được cộng hai lần. */
async function recordWatch({ enrollmentId, lesson, position, reported }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      'INSERT INTO lesson_progress (enrollment_id, lesson_id, is_completed) VALUES (?, ?, 0) ON DUPLICATE KEY UPDATE id = id',
      [enrollmentId, lesson.id],
    );
    const [[row]] = await conn.query(
      `SELECT id, watched_ranges, watch_credit_ms,
              TIMESTAMPDIFF(MICROSECOND, watch_reported_at, NOW(3)) / 1000 AS elapsed_ms
       FROM lesson_progress WHERE enrollment_id = ? AND lesson_id = ? FOR UPDATE`,
      [enrollmentId, lesson.id],
    );
    const duration = lesson.video_seconds ?? 0;
    const known = normalizeRanges(parse(row.watched_ranges), duration);
    const elapsed = Math.max(0, Number(row.elapsed_ms ?? 0)); // lần báo đầu chỉ đặt mốc thời gian
    const credit = Math.min(MAX_CREDIT_MS, row.watch_credit_ms + elapsed * MAX_RATE);
    const fresh = normalizeRanges(Array.isArray(reported) ? reported.slice(0, MAX_RANGES_PER_REPORT) : [], duration);
    const { ranges, added } = addWithin(known, fresh, Math.floor(credit / 1000), duration);
    await conn.query(
      `UPDATE lesson_progress
       SET last_watched_seconds = ?, watched_ranges = ?, watch_credit_ms = ?, watch_reported_at = NOW(3), updated_at = NOW()
       WHERE id = ?`,
      [position, JSON.stringify(ranges), Math.round(credit - added * 1000), row.id],
    );
    await conn.commit();
    return summarize(lesson, ranges);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Độ dài video (giây, làm tròn xuống) = tổng các đoạn trong playlist HLS. */
function playlistSeconds(playlist) {
  let sum = 0;
  for (const m of playlist.matchAll(/^#EXTINF:([\d.]+)/gm)) sum += Number(m[1]);
  return Math.floor(sum) || null;
}

module.exports = { minPercent, normalizeRanges, subtractRanges, addWithin, summarize, recordWatch, playlistSeconds };
