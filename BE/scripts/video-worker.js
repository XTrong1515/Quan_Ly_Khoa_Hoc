/**
 * Worker mã hóa video HLS — tiến trình RIÊNG, tách khỏi API.
 * Run: npm run worker:video        (đặt HLS_WORKER=external trong BE/.env để API không tự mã hóa nữa)
 *
 * - Lấy job từ bảng video_jobs (SELECT … FOR UPDATE SKIP LOCKED) → chạy nhiều worker / nhiều máy cùng lúc được,
 *   mỗi job chỉ một worker nhận. Hết việc thì chờ HLS_WORKER_POLL_MS rồi hỏi lại.
 * - Ctrl+C / SIGTERM: làm nốt video đang mã hóa rồi mới thoát (không bỏ dở job).
 * - Worker chết đột ngột: job mất heartbeat → worker khác nhận lại sau HLS_JOB_STALE_MS.
 * Cần cùng DB, object storage (S3_*), HLS_MASTER_KEY với API.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');
const hls = require('../src/services/video/hls');
const jobs = require('../src/services/video/jobs');

const POLL_MS = Number(process.env.HLS_WORKER_POLL_MS) || 3000;
const worker = jobs.workerId('/worker');
let stopping = false;
let wake = null;

function stop(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[video-worker] nhận ${signal} — làm nốt job đang chạy rồi thoát…`);
  wake?.();
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));

(async () => {
  if (jobs.workerMode() !== 'external') {
    console.warn('[video-worker] HLS_WORKER chưa đặt = external — API cũng đang tự mã hóa (vẫn an toàn, job không bị trùng).');
  }
  console.log(`[video-worker] ${worker} bắt đầu, hỏi job mỗi ${POLL_MS} ms`);
  while (!stopping) {
    let job = null;
    try {
      job = await jobs.runOnce(worker, hls.processLesson);
      if (job) console.log(`[video-worker] xong job #${job.id} (bài ${job.lessonId}, lần ${job.attempts})`);
    } catch (err) {
      console.error('[video-worker]', err.message);
    }
    if (!job && !stopping) {
      await new Promise((resolve) => { wake = resolve; setTimeout(resolve, POLL_MS); });
      wake = null;
    }
  }
  console.log('[video-worker] đã dừng');
})()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
