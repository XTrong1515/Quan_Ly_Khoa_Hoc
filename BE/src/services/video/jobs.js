/**
 * Hàng đợi mã hóa video trong DB (bảng video_jobs) — tách việc nặng (ffmpeg) khỏi tiến trình API.
 *
 * HLS_WORKER=inline   (mặc định, tiện cho dev): API tự chạy 1 vòng worker trong tiến trình của nó.
 * HLS_WORKER=external (khuyến nghị khi triển khai): API chỉ ghi job; `npm run worker:video` chạy ở tiến trình /
 *                      máy khác, chạy nhiều bản song song được. ffmpeg chiếm CPU không còn làm chậm API.
 *
 * Nhận job: transaction + SELECT … FOR UPDATE SKIP LOCKED → hai worker không bao giờ nhận cùng một job.
 * Job RUNNING không có heartbeat quá HLS_JOB_STALE_MS (worker chết / máy tắt) → được nhận lại; tối đa
 * HLS_JOB_MAX_ATTEMPTS lần rồi FAILED. Kết quả mã hóa vẫn chỉ ghi khi video chưa bị thay (processLesson).
 */
const os = require('os');
const pool = require('../../config/db');

const MAX_ATTEMPTS = () => Number(process.env.HLS_JOB_MAX_ATTEMPTS) || 3;
const STALE_MS = () => Number(process.env.HLS_JOB_STALE_MS) || 5 * 60_000;
const HEARTBEAT_MS = () => Number(process.env.HLS_JOB_HEARTBEAT_MS) || 30_000;

const workerMode = () => ((process.env.HLS_WORKER || 'inline').trim().toLowerCase() === 'external' ? 'external' : 'inline');
const workerId = (suffix = '') => `${os.hostname()}:${process.pid}${suffix}`;

/** Thêm job cho bài (bỏ qua nếu đã có job đang chờ — job đó sẽ đọc video mới nhất khi chạy). Trả id hoặc null. */
async function enqueueJob(lessonId) {
  const [r] = await pool.query(
    `INSERT INTO video_jobs (lesson_id)
     SELECT ? FROM DUAL
     WHERE NOT EXISTS (SELECT 1 FROM video_jobs WHERE lesson_id = ? AND status = 'QUEUED')`,
    [lessonId, lessonId],
  );
  return r.affectedRows ? r.insertId : null;
}

/** Nhận 1 job (QUEUED, hoặc RUNNING đã mất heartbeat). Trả { id, lessonId, attempts } hoặc null. */
async function claimNext(worker) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[job]] = await conn.query(
      `SELECT id, lesson_id AS lessonId, attempts FROM video_jobs
       WHERE status = 'QUEUED'
          OR (status = 'RUNNING' AND COALESCE(heartbeat_at, started_at) < NOW() - INTERVAL ? SECOND)
       ORDER BY id LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [Math.ceil(STALE_MS() / 1000)],
    );
    if (!job) { await conn.commit(); return null; }
    if (job.attempts >= MAX_ATTEMPTS()) {
      await conn.query(
        "UPDATE video_jobs SET status = 'FAILED', error = 'Quá số lần thử', finished_at = NOW() WHERE id = ?", [job.id],
      );
      await conn.query(
        "UPDATE lessons SET hls_status = 'FAILED', hls_error = 'Mã hóa thất bại nhiều lần' WHERE id = ? AND hls_status = 'PROCESSING'",
        [job.lessonId],
      );
      await conn.commit();
      return claimNext(worker);
    }
    await conn.query(
      `UPDATE video_jobs SET status = 'RUNNING', attempts = attempts + 1, worker = ?, started_at = NOW(),
         heartbeat_at = NOW(), error = NULL WHERE id = ?`,
      [worker, job.id],
    );
    await conn.commit();
    return { ...job, attempts: job.attempts + 1 };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function finishJob(id, { ok, error = null }) {
  await pool.query(
    'UPDATE video_jobs SET status = ?, error = ?, finished_at = NOW() WHERE id = ?',
    [ok ? 'DONE' : 'FAILED', error ? String(error).slice(0, 500) : null, id],
  );
}

/**
 * Nhận và xử lý 1 job bằng handle(lessonId). Trả job đã chạy hoặc null (hết việc).
 * handle tự ghi trạng thái lessons (READY / FAILED); ở đây chỉ ghi trạng thái job.
 */
async function runOnce(worker, handle) {
  const job = await claimNext(worker);
  if (!job) return null;
  const beat = setInterval(() => {
    pool.query('UPDATE video_jobs SET heartbeat_at = NOW() WHERE id = ?', [job.id]).catch(() => {});
  }, HEARTBEAT_MS());
  beat.unref?.();
  try {
    await handle(job.lessonId);
    const [[lesson]] = await pool.query('SELECT hls_status, hls_error FROM lessons WHERE id = ?', [job.lessonId]);
    await finishJob(job.id, { ok: lesson?.hls_status !== 'FAILED', error: lesson?.hls_status === 'FAILED' ? lesson.hls_error : null });
  } catch (err) {
    await finishJob(job.id, { ok: false, error: err.message });
  } finally {
    clearInterval(beat);
  }
  return job;
}

/** Xử lý đến khi hết job. */
async function drain(worker, handle) {
  let n = 0;
  while (await runOnce(worker, handle)) n += 1;
  return n;
}

/** Thống kê hàng đợi (admin / check:services). */
async function queueStats() {
  const [rows] = await pool.query(
    `SELECT status, COUNT(*) AS n, MIN(created_at) AS oldest FROM video_jobs
     WHERE status IN ('QUEUED','RUNNING') OR finished_at >= NOW() - INTERVAL 1 DAY
     GROUP BY status`,
  );
  return Object.fromEntries(rows.map((r) => [r.status, { count: Number(r.n), oldest: r.oldest }]));
}

module.exports = { workerMode, workerId, enqueueJob, claimNext, finishJob, runOnce, drain, queueStats };
