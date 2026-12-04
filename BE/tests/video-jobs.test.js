// Hàng đợi mã hóa video trong DB: API chỉ ghi job, worker (trong API hoặc tiến trình riêng) nhận job.
const jobs = require('../src/services/video/jobs');
const hls = require('../src/services/video/hls');
const { pool, resetDb, createCourse, createLesson } = require('./helpers');

let course;
const newLesson = async () => {
  const l = await createLesson(course.id);
  await pool.query("UPDATE lessons SET video_key = 'v.mp4', hls_status = 'PROCESSING' WHERE id = ?", [l.id]);
  return l;
};
const jobRow = async (id) => (await pool.query('SELECT * FROM video_jobs WHERE id = ?', [id]))[0][0];

beforeAll(async () => { await resetDb(); course = await createCourse(); });
afterAll(() => pool.end());
beforeEach(async () => { await pool.query('DELETE FROM video_jobs'); });

describe('enqueue / claim', () => {
  it('không tạo job trùng khi bài đã có job đang chờ', async () => {
    const l = await newLesson();
    expect(await jobs.enqueueJob(l.id)).toEqual(expect.any(Number));
    expect(await jobs.enqueueJob(l.id)).toBeNull();
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM video_jobs WHERE lesson_id = ?', [l.id]);
    expect(Number(n)).toBe(1);
  });

  it('hai worker nhận cùng lúc → mỗi job chỉ một worker nhận (SKIP LOCKED)', async () => {
    const a = await newLesson(); const b = await newLesson();
    await jobs.enqueueJob(a.id); await jobs.enqueueJob(b.id);
    const claims = await Promise.all([1, 2, 3].map((i) => jobs.claimNext(`w${i}`)));
    const got = claims.filter(Boolean);
    expect(got).toHaveLength(2);
    expect(new Set(got.map((j) => j.id)).size).toBe(2);
    const rows = (await pool.query("SELECT worker FROM video_jobs WHERE status = 'RUNNING'"))[0];
    expect(rows).toHaveLength(2);
  });

  it('job RUNNING mất heartbeat → được nhận lại; quá số lần thử → FAILED và bài báo lỗi', async () => {
    const l = await newLesson();
    const id = await jobs.enqueueJob(l.id);
    await jobs.claimNext('w-dead');
    expect(await jobs.claimNext('w2')).toBeNull(); // còn heartbeat → không nhận
    await pool.query('UPDATE video_jobs SET heartbeat_at = NOW() - INTERVAL 1 HOUR WHERE id = ?', [id]);
    const again = await jobs.claimNext('w2');
    expect(again).toMatchObject({ id, attempts: 2 });
    await pool.query('UPDATE video_jobs SET heartbeat_at = NOW() - INTERVAL 1 HOUR, attempts = 3 WHERE id = ?', [id]);
    expect(await jobs.claimNext('w3')).toBeNull();
    expect(await jobRow(id)).toMatchObject({ status: 'FAILED' });
    const [[lesson]] = await pool.query('SELECT hls_status FROM lessons WHERE id = ?', [l.id]);
    expect(lesson.hls_status).toBe('FAILED');
  });
});

describe('runOnce', () => {
  it('xử lý xong (bài READY) → DONE', async () => {
    const l = await newLesson();
    const id = await jobs.enqueueJob(l.id);
    const handle = jest.fn(async (lessonId) => { await pool.query("UPDATE lessons SET hls_status = 'READY' WHERE id = ?", [lessonId]); });
    const job = await jobs.runOnce('w', handle);
    expect(job.id).toBe(id);
    expect(handle).toHaveBeenCalledWith(l.id);
    expect(await jobRow(id)).toMatchObject({ status: 'DONE', worker: 'w', attempts: 1 });
    expect(await jobs.runOnce('w', handle)).toBeNull(); // hết việc
  });

  it('bài FAILED hoặc hàm xử lý ném lỗi → job FAILED kèm lý do', async () => {
    const a = await newLesson(); const b = await newLesson();
    const ja = await jobs.enqueueJob(a.id); const jb = await jobs.enqueueJob(b.id);
    await jobs.runOnce('w', async (id) => { await pool.query("UPDATE lessons SET hls_status = 'FAILED', hls_error = 'hỏng' WHERE id = ?", [id]); });
    await jobs.runOnce('w', async () => { throw new Error('storage sập'); });
    expect(await jobRow(ja)).toMatchObject({ status: 'FAILED', error: 'hỏng' });
    expect(await jobRow(jb)).toMatchObject({ status: 'FAILED', error: 'storage sập' });
  });

  it('drain xử lý tuần tự đến khi hết job', async () => {
    for (let i = 0; i < 3; i += 1) await jobs.enqueueJob((await newLesson()).id);
    const seen = [];
    expect(await jobs.drain('w', async (id) => { seen.push(id); })).toBe(3);
    expect(seen).toHaveLength(3);
  });
});

describe('hls.enqueue theo HLS_WORKER', () => {
  const saved = { auto: process.env.HLS_AUTO, mode: process.env.HLS_WORKER };
  afterAll(() => { process.env.HLS_AUTO = saved.auto; process.env.HLS_WORKER = saved.mode ?? ''; });

  it('external: API chỉ ghi job, không tự mã hóa', async () => {
    process.env.HLS_AUTO = 'true';
    process.env.HLS_WORKER = 'external';
    const l = await newLesson();
    await hls.enqueue(l.id);
    await hls.idle();
    const [[j]] = await pool.query('SELECT status FROM video_jobs WHERE lesson_id = ?', [l.id]);
    expect(j.status).toBe('QUEUED');
    const [[lesson]] = await pool.query('SELECT hls_status FROM lessons WHERE id = ?', [l.id]);
    expect(lesson.hls_status).toBe('PROCESSING');
  });

  it('HLS_AUTO=false (test): không ghi job', async () => {
    process.env.HLS_AUTO = 'false';
    const l = await newLesson();
    await hls.enqueue(l.id);
    const [rows] = await pool.query('SELECT id FROM video_jobs WHERE lesson_id = ?', [l.id]);
    expect(rows).toHaveLength(0);
  });
});
