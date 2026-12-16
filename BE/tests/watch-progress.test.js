const request = require('supertest');
const app = require('../src/app');
const watch = require('../src/services/watch-progress');
const { pool, resetDb, createUser, authHeader, createCourse, createLesson, enroll } = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

async function createQuiz(lessonId) {
  const [q] = await pool.query("INSERT INTO quizzes (lesson_id, title, pass_score) VALUES (?, 'Quiz', 100)", [lessonId]);
  const [qq] = await pool.query("INSERT INTO quiz_questions (quiz_id, question, type, position) VALUES (?, 'Câu 1', 'single', 0)", [q.insertId]);
  const [o] = await pool.query("INSERT INTO quiz_options (question_id, option_text, is_correct) VALUES (?, 'đúng', 1)", [qq.insertId]);
  return { quizId: q.insertId, questionId: qq.insertId, optionId: o.insertId };
}

describe('Đoạn đã xem — tính toán', () => {
  it('gộp đoạn chồng nhau, cắt theo độ dài video, bỏ dữ liệu sai', () => {
    expect(watch.normalizeRanges([[30, 40], [0, 10], [5, 20], [95, 400], [9, 3], ['x', 2], null, [-5, 1]], 100))
      .toEqual([[0, 20], [30, 40], [95, 100]]);
    expect(watch.normalizeRanges('[[0,100]]', 100)).toEqual([]);
  });
  it('chỉ lấy phần chưa có và không vượt quá thời gian cho phép', () => {
    expect(watch.subtractRanges([[0, 50]], [[10, 20], [30, 40]])).toEqual([[0, 10], [20, 30], [40, 50]]);
    expect(watch.addWithin([[0, 10]], [[0, 60]], 15, 100)).toEqual({ ranges: [[0, 25]], added: 15 });
  });
  it('phần trăm làm tròn xuống, 79,x% chưa đủ', () => {
    const lesson = { video_key: 'v', hls_status: 'READY', video_seconds: 1000 };
    expect(watch.summarize(lesson, [[0, 799]])).toMatchObject({ percent: 79, met: false });
    expect(watch.summarize(lesson, [[0, 800]])).toMatchObject({ percent: 80, met: true });
  });
  it('độ dài video cộng từ playlist', () => {
    expect(watch.playlistSeconds('#EXTM3U\n#EXTINF:6.000000,\na.ts\n#EXTINF:2.5,\nb.ts\n')).toBe(8);
    expect(watch.playlistSeconds('')).toBeNull();
  });
});

describe('Phải xem tối thiểu 80% video', () => {
  let student; let course; let lesson;
  const H = () => authHeader(student);
  const withVideo = (id) => pool.query(
    "UPDATE lessons SET video_key = 'v.mp4', hls_status = 'READY', video_seconds = 100 WHERE id = ?", [id]);
  const report = (watched, at = 0, id = lesson.id) => request(app).put(`/api/lesson-progress/${id}`).set(H())
    .send({ lastWatchedSeconds: at, watched });
  const complete = (id = lesson.id) => request(app).post(`/api/lesson-progress/${id}/complete`).set(H());
  /** Giả như lần báo trước đã cách đây `s` giây. */
  const pass = (s, id = lesson.id) => pool.query(
    'UPDATE lesson_progress SET watch_reported_at = watch_reported_at - INTERVAL ? SECOND WHERE lesson_id = ?', [s, id]);

  beforeEach(async () => {
    student = await createUser();
    course = await createCourse({ status: 'PUBLISHED' });
    lesson = await createLesson(course.id);
    await withVideo(lesson.id);
    await enroll(student, course.id);
  });

  it('chưa xem → không hoàn thành được, nêu rõ lý do', async () => {
    const res = await complete();
    expect(res.status).toBe(409);
    expect(res.body.requirement).toBe('video');
    expect(res.body.message).toContain('80%');
  });

  it('xem đủ 80% theo thời gian thật → hoàn thành; chi tiết bài trả đúng phần đã xem', async () => {
    await report([]);
    await pass(40);
    expect((await report([[0, 79]], 79)).body.watch).toMatchObject({ percent: 79, met: false });
    expect((await complete()).status).toBe(409);
    await pass(5);
    expect((await report([[79, 81]], 81)).body.watch).toMatchObject({ percent: 81, met: true, ranges: [[0, 81]] });

    const detail = await request(app).get(`/api/lessons/${lesson.id}`).set(H());
    expect(detail.body.progress.watch).toMatchObject({ required: true, requiredPercent: 80, percent: 81, videoSeconds: 100 });
    expect((await complete()).body.progressPercent).toBe(100);
  });

  it('tua tới cuối: chỉ đoạn đã phát được tính', async () => {
    await report([]);
    await pass(30);
    const res = await report([[0, 5], [95, 100]], 100);
    expect(res.body.watch).toMatchObject({ percent: 10, met: false });
  });

  it('xem lặp một đoạn không tăng phần trăm', async () => {
    await report([]);
    for (let i = 0; i < 5; i += 1) { await pass(30); await report([[0, 20]]); }
    expect((await report([[0, 20]])).body.watch.percent).toBe(20);
  });

  it('báo khống cả video ngay lập tức, hoặc gửi dồn dập → không được tính', async () => {
    expect((await report([[0, 100]])).body.watch.percent).toBe(0);
    for (let i = 0; i < 10; i += 1) await report([[0, 100]]);
    expect((await report([[0, 100]])).body.watch.percent).toBeLessThan(15);
    expect((await complete()).status).toBe(409);
  });

  it('phần bị giữ lại được nhận ở lần báo sau khi đủ thời gian', async () => {
    await report([]);
    await pass(10);
    const first = (await report([[0, 60]])).body.watch;
    expect(first.percent).toBeGreaterThanOrEqual(20);
    expect(first.percent).toBeLessThan(30);
    await pass(30);
    expect((await report([[0, 60]])).body.watch.percent).toBe(60);
  });

  it('nghỉ một ngày không được cộng dồn cả ngày', async () => {
    await pool.query('UPDATE lessons SET video_seconds = 3600 WHERE id = ?', [lesson.id]);
    await report([]);
    await pass(86_400);
    const { ranges } = (await report([[0, 3600]])).body.watch;
    expect(ranges).toEqual([[0, 240]]);
  });

  it('qua quiz nhưng chưa xem video → bài chưa hoàn thành; xem đủ rồi mới hoàn thành', async () => {
    const { quizId, questionId, optionId } = await createQuiz(lesson.id);
    const attempt = await request(app).post(`/api/quizzes/${quizId}/attempt`).set(H())
      .send({ answers: [{ questionId, optionIds: [optionId] }] });
    expect(attempt.body.passed).toBe(true);
    const done = async () => (await request(app).get(`/api/lessons/${lesson.id}`).set(H())).body.progress.isCompleted;
    expect(await done()).toBe(false);
    expect((await complete()).body.requirement).toBe('video');
    await report([]); await pass(60); await report([[0, 90]]);
    expect((await complete()).status).toBe(200);
    expect(await done()).toBe(true);
  });

  it('video chưa phát được (đang mã hóa / lỗi / chưa biết độ dài) → không chặn học viên', async () => {
    for (const set of ["hls_status = 'PROCESSING'", "hls_status = 'FAILED'", "hls_status = 'READY', video_seconds = NULL"]) {
      await pool.query('DELETE FROM lesson_progress WHERE lesson_id = ?', [lesson.id]);
      await pool.query(`UPDATE lessons SET ${set} WHERE id = ?`, [lesson.id]);
      expect((await complete()).status).toBe(200);
    }
  });

  it('bài đã hoàn thành từ trước vẫn giữ hoàn thành', async () => {
    const [[e]] = await pool.query('SELECT id FROM enrollments WHERE user_id = ?', [student.id]);
    await pool.query('INSERT INTO lesson_progress (enrollment_id, lesson_id, is_completed) VALUES (?, ?, 1)', [e.id, lesson.id]);
    expect((await complete()).status).toBe(200);
    await report([], 3);
    const [[row]] = await pool.query('SELECT is_completed FROM lesson_progress WHERE lesson_id = ?', [lesson.id]);
    expect(row.is_completed).toBe(1);
  });

  it('người chưa ghi danh không báo được tiến độ', async () => {
    const outsider = await createUser();
    const res = await request(app).put(`/api/lesson-progress/${lesson.id}`).set(authHeader(outsider)).send({ watched: [[0, 100]] });
    expect(res.status).toBe(403);
  });

  it('MIN_WATCH_PERCENT=0 → tắt quy tắc', async () => {
    process.env.MIN_WATCH_PERCENT = '0';
    try { expect((await complete()).status).toBe(200); } finally { delete process.env.MIN_WATCH_PERCENT; }
  });
});
