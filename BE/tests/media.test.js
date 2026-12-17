// headObject / deleteObject gọi storage thật → mock; presign là tính toán chữ ký tại chỗ nên dùng thật
jest.mock('../src/utils/storage', () => ({
  ...jest.requireActual('../src/utils/storage'),
  isConfigured: jest.fn(() => true),
  headObject: jest.fn(),
  deleteObject: jest.fn(),
}));

const request = require('supertest');
const app     = require('../src/app');
const storage = require('../src/utils/storage');
const {
  pool, resetDb, createUser, authHeader, createCourse, createLesson, enroll,
} = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());
beforeEach(() => { storage.headObject.mockReset(); storage.deleteObject.mockReset(); });

let teacher; let otherTeacher; let student; let outsider; let admin;
let course; let lesson; let previewLesson;
beforeAll(async () => {
  teacher      = await createUser({ role: 'INSTRUCTOR' });
  otherTeacher = await createUser({ role: 'INSTRUCTOR' });
  student      = await createUser();
  outsider     = await createUser();
  admin        = await createUser({ role: 'ADMIN' });
  course       = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
  lesson       = await createLesson(course.id);
  previewLesson = await createLesson(course.id);
  await pool.query('UPDATE lessons SET is_preview = 1, video_key = ? WHERE id = ?', [`courses/${course.id}/lessons/${previewLesson.id}/video/free.mp4`, previewLesson.id]);
  await pool.query('UPDATE lessons SET video_key = ? WHERE id = ?', [`courses/${course.id}/lessons/${lesson.id}/video/paid-secret.mp4`, lesson.id]);
  await enroll(student, course.id);
});

const prefix = (l, kind) => `courses/${course.id}/lessons/${l.id}/${kind}/`;
const presign = (user, body, l = lesson) =>
  request(app).post(`/api/instructor/lessons/${l.id}/uploads`).set(authHeader(user)).send(body);

describe('Trang khóa học công khai không lộ link video', () => {
  it('GET /api/courses/:slug không trả video_url của bất kỳ bài nào', async () => {
    const res = await request(app).get(`/api/courses/${course.slug}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('paid-secret');
    expect(res.body.lessons.every((l) => !('video_url' in l))).toBe(true);
  });

  it('bài xem thử lấy link qua /preview; bài trả phí bị chặn', async () => {
    const ok = await request(app).get(`/api/lessons/${previewLesson.id}/preview`);
    expect(ok.status).toBe(200);
    expect(ok.body.lesson.videoUrl).toContain('free.mp4');
    expect(new URL(ok.body.lesson.videoUrl).searchParams.get('X-Amz-Signature')).toBeTruthy();
    expect(ok.body.lesson.video_key).toBeUndefined();
    expect((await request(app).get(`/api/lessons/${lesson.id}/preview`)).status).toBe(403);
  });
});

describe('Bước 1 — xin presigned URL để upload', () => {
  it('chủ khóa học nhận URL có chữ ký, key nằm trong thư mục bài học, hết hạn 15 phút', async () => {
    const res = await presign(teacher, { kind: 'video', contentType: 'video/mp4', size: 50 * 1024 * 1024 });
    expect(res.status).toBe(201);
    expect(res.body.key.startsWith(prefix(lesson, 'video'))).toBe(true);
    expect(res.body.key).toMatch(/\.mp4$/);
    const url = new URL(res.body.uploadUrl);
    expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
  });

  it.each([
    ['sai định dạng video', { kind: 'video', contentType: 'video/x-msvideo', size: 1000 }],
    ['PDF giả làm video',   { kind: 'video', contentType: 'application/pdf', size: 1000 }],
    ['file .exe làm tài liệu', { kind: 'attachment', contentType: 'application/x-msdownload', size: 1000 }],
    ['quá dung lượng',      { kind: 'attachment', contentType: 'application/pdf', size: 51 * 1024 * 1024 }],
    ['size không hợp lệ',   { kind: 'video', contentType: 'video/mp4', size: -1 }],
    ['kind lạ',             { kind: 'avatar', contentType: 'image/png', size: 1000 }],
  ])('%s → 400', async (_label, body) => {
    expect((await presign(teacher, body)).status).toBe(400);
  });

  it('giảng viên khác → 404; học viên → 403', async () => {
    const body = { kind: 'video', contentType: 'video/mp4', size: 1000 };
    expect((await presign(otherTeacher, body)).status).toBe(404);
    expect((await presign(student, body)).status).toBe(403);
  });

  it('admin dùng được qua /api/admin', async () => {
    const res = await request(app).post(`/api/admin/lessons/${lesson.id}/uploads`).set(authHeader(admin))
      .send({ kind: 'attachment', contentType: 'application/pdf', size: 1000 });
    expect(res.status).toBe(201);
    expect(res.body.key.startsWith(prefix(lesson, 'attachment'))).toBe(true);
  });
});

describe('Bước 3 — gắn file đã upload vào bài học', () => {
  const attach = (body, user = teacher) =>
    request(app).put(`/api/instructor/lessons/${lesson.id}/media`).set(authHeader(user)).send(body);

  it('key của bài học khác → 400 (không trỏ được sang file người khác)', async () => {
    const other = await createLesson(course.id);
    const res = await attach({ kind: 'video', key: `${prefix(other, 'video')}x.mp4` });
    expect(res.status).toBe(400);
    expect(storage.headObject).not.toHaveBeenCalled();
  });

  it('key có ".." → 400', async () => {
    expect((await attach({ kind: 'video', key: `${prefix(lesson, 'video')}../../x.mp4` })).status).toBe(400);
  });

  it('file chưa có trên storage → 400', async () => {
    storage.headObject.mockResolvedValue(null);
    expect((await attach({ kind: 'video', key: `${prefix(lesson, 'video')}a.mp4` })).status).toBe(400);
  });

  it('file thật sai định dạng (đổi Content-Type khi upload) → 400 và bị xóa', async () => {
    storage.headObject.mockResolvedValue({ size: 1000, contentType: 'text/html' });
    const key = `${prefix(lesson, 'video')}b.mp4`;
    expect((await attach({ kind: 'video', key })).status).toBe(400);
    expect(storage.deleteObject).toHaveBeenCalledWith(key);
  });

  it('hợp lệ → lưu video_key; thay video mới thì xóa file cũ', async () => {
    storage.headObject.mockResolvedValue({ size: 5000, contentType: 'video/mp4' });
    const first = `${prefix(lesson, 'video')}first.mp4`;
    expect((await attach({ kind: 'video', key: first })).status).toBe(200);
    expect((await pool.query('SELECT video_key FROM lessons WHERE id = ?', [lesson.id]))[0][0].video_key).toBe(first);

    const second = `${prefix(lesson, 'video')}second.mp4`;
    expect((await attach({ kind: 'video', key: second })).status).toBe(200);
    expect(storage.deleteObject).toHaveBeenCalledWith(first);
  });

  it('thay / gỡ video → xóa phần đã xem của bài chưa xong (video khác thì phải xem lại); bài đã xong giữ nguyên', async () => {
    const done = await createUser();
    await enroll(done, course.id);
    const seed = async () => {
      await pool.query('DELETE FROM lesson_progress WHERE lesson_id = ?', [lesson.id]);
      await pool.query(
        `INSERT INTO lesson_progress (enrollment_id, lesson_id, is_completed, last_watched_seconds, watched_ranges, watch_credit_ms)
         SELECT id, ?, user_id = ?, 90, '[[0,90]]', 5000 FROM enrollments WHERE course_id = ? AND user_id IN (?, ?)`,
        [lesson.id, done.id, course.id, done.id, student.id],
      );
      await pool.query('UPDATE lessons SET video_seconds = 100 WHERE id = ?', [lesson.id]);
    };
    const progressOf = async (user) => (await pool.query(
      `SELECT p.last_watched_seconds AS at, p.watched_ranges AS ranges, p.watch_credit_ms AS credit
       FROM lesson_progress p JOIN enrollments e ON e.id = p.enrollment_id WHERE p.lesson_id = ? AND e.user_id = ?`, [lesson.id, user.id]))[0][0];
    const reset = { at: 0, ranges: null, credit: 0 };

    storage.headObject.mockResolvedValue({ size: 5000, contentType: 'video/mp4' });
    const [[{ key: current }]] = await pool.query('SELECT video_key AS `key` FROM lessons WHERE id = ?', [lesson.id]);
    await seed();
    expect((await attach({ kind: 'video', key: current })).status).toBe(200); // gắn lại đúng file cũ: không mất gì
    expect((await progressOf(student)).at).toBe(90);

    expect((await attach({ kind: 'video', key: `${prefix(lesson, 'video')}other.mp4` })).status).toBe(200);
    expect(await progressOf(student)).toEqual(reset);
    expect((await progressOf(done)).at).toBe(90);
    expect((await pool.query('SELECT video_seconds AS s FROM lessons WHERE id = ?', [lesson.id]))[0][0].s).toBeNull();

    await seed();
    expect((await request(app).delete(`/api/instructor/lessons/${lesson.id}/media/video`).set(authHeader(teacher))).status).toBe(200);
    expect(await progressOf(student)).toEqual(reset);
    expect((await attach({ kind: 'video', key: current })).status).toBe(200);
    await pool.query('DELETE FROM lesson_progress WHERE lesson_id = ?', [lesson.id]);
  });

  it('gắn PDF kèm tên file gốc', async () => {
    storage.headObject.mockResolvedValue({ size: 2000, contentType: 'application/pdf' });
    const key = `${prefix(lesson, 'attachment')}doc.pdf`;
    expect((await attach({ kind: 'attachment', key, filename: 'Slide bài 1.pdf' })).status).toBe(200);
    const [[row]] = await pool.query('SELECT attachment_key, attachment_name FROM lessons WHERE id = ?', [lesson.id]);
    expect(row).toEqual({ attachment_key: key, attachment_name: 'Slide bài 1.pdf' });
  });
});

describe('Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn', () => {
  it('video chưa mã hóa HLS: học viên KHÔNG nhận link MP4 (chờ "đang xử lý"); giảng viên sở hữu nhận link ngắn hạn', async () => {
    const res = await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(student));
    expect(res.status).toBe(200);
    expect(res.body.lesson).toMatchObject({ hasVideo: true, videoUrl: null, hlsUrl: null, videoSource: 'storage' });
    expect(JSON.stringify(res.body)).not.toContain('X-Amz-Signature');
    expect(res.body.lesson.hasAttachment).toBe(true);

    // Người soạn cần xem lại video ngay sau khi tải lên, trước khi mã hóa xong
    const own = await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(teacher));
    const { videoUrl, videoExpiresAt } = own.body.lesson;
    expect(videoUrl).toContain('second.mp4');
    expect(new URL(videoUrl).searchParams.get('X-Amz-Expires')).toBe('1800');
    expect(new Date(videoExpiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('video đã mã hóa HLS xong → chỉ có playlist HLS, không cấp link MP4 tải được nguyên file', async () => {
    await pool.query("UPDATE lessons SET hls_status = 'READY' WHERE id = ?", [lesson.id]);
    try {
      const res = await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(student));
      expect(res.body.lesson).toMatchObject({ hasVideo: true, videoUrl: null, hlsUrl: `/api/lessons/${lesson.id}/hls/index.m3u8` });
      expect(JSON.stringify(res.body)).not.toContain('X-Amz-Signature');
    } finally {
      await pool.query("UPDATE lessons SET hls_status = 'NONE' WHERE id = ?", [lesson.id]);
    }
  });

  it('link video ngoài (YouTube) không còn được phát, cũng không lưu được qua API', async () => {
    const external = await createLesson(course.id);
    await pool.query('UPDATE lessons SET video_url = ? WHERE id = ?', ['https://youtu.be/legacy', external.id]);
    const res = await request(app).get(`/api/lessons/${external.id}`).set(authHeader(student));
    expect(res.body.lesson).toMatchObject({ hasVideo: false, videoUrl: null, videoSource: null });
    expect(JSON.stringify(res.body)).not.toContain('youtu');

    await request(app).put(`/api/admin/lessons/${external.id}`).set(authHeader(admin)).send({ title: 'x', videoUrl: 'https://youtu.be/new' });
    expect((await pool.query('SELECT video_url FROM lessons WHERE id = ?', [external.id]))[0][0].video_url).toBe('https://youtu.be/legacy');
  });

  it('storage không kết nối được → playlist HLS trả 503 có thông báo, không phải 500', async () => {
    await pool.query("UPDATE lessons SET hls_status = 'READY', hls_prefix = ? WHERE id = ?", [`${prefix(lesson, 'hls')}x/`, lesson.id]);
    const down = Object.assign(new Error(''), { errors: [Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:9000'), { code: 'ECONNREFUSED' })] });
    const spy = jest.spyOn(storage, 'getObjectText').mockRejectedValueOnce(down);
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await request(app).get(`/api/lessons/${lesson.id}/hls/index.m3u8`).set(authHeader(student));
      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/Kho video/);
    } finally {
      spy.mockRestore();
      log.mockRestore();
      await pool.query("UPDATE lessons SET hls_status = 'NONE', hls_prefix = NULL WHERE id = ?", [lesson.id]);
    }
  });

  it('chưa mua → 403, không nhận được link', async () => {
    const res = await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(outsider));
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain('X-Amz-Signature');
  });

  it('staffView chỉ bật cho admin / giảng viên sở hữu', async () => {
    const own = await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(teacher));
    expect(own.body.staffView).toBe(true);
    const learner = await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(student));
    expect(learner.body.staffView).toBe(false);
  });

  it('link /learn chia sẻ cho người chưa mua: kể cả bài xem thử cũng không mở được trình phát', async () => {
    // Xem thử công khai chỉ qua /preview (trang khóa học); mọi endpoint của trình phát đòi ghi danh
    for (const path of ['', '/hls/index.m3u8', '/hls/key', '/discussions', '/exercise', '/quiz', '/attachment']) {
      const res = await request(app).get(`/api/lessons/${previewLesson.id}${path}`).set(authHeader(outsider));
      expect([path, res.status]).toEqual([path, 403]);
      expect(JSON.stringify(res.body)).not.toContain('X-Amz-Signature');
    }
    expect((await request(app).get(`/api/lessons/${previewLesson.id}/preview`)).status).toBe(200);
    // Người đã mua vẫn học bài xem thử bình thường trong trình phát
    expect((await request(app).get(`/api/lessons/${previewLesson.id}`).set(authHeader(student))).status).toBe(200);
  });

  it('giảng viên sở hữu và admin xem được dù không mua; giảng viên khác thì không', async () => {
    expect((await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(teacher))).status).toBe(200);
    expect((await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(admin))).status).toBe(200);
    expect((await request(app).get(`/api/lessons/${lesson.id}`).set(authHeader(otherTeacher))).status).toBe(403);
  });

  it('tài liệu PDF: link 5 phút, mở inline với tên file gốc', async () => {
    const res = await request(app).get(`/api/lessons/${lesson.id}/attachment`).set(authHeader(student));
    expect(res.status).toBe(200);
    const url = new URL(res.body.url);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('response-content-disposition')).toContain('inline');
    expect((await request(app).get(`/api/lessons/${lesson.id}/attachment`).set(authHeader(outsider))).status).toBe(403);
  });
});

describe('Dọn file trên storage', () => {
  it('gỡ video khỏi bài học → xóa object', async () => {
    const res = await request(app).delete(`/api/instructor/lessons/${lesson.id}/media/video`).set(authHeader(teacher));
    expect(res.status).toBe(200);
    expect(storage.deleteObject).toHaveBeenCalledWith(expect.stringContaining('second.mp4'));
    expect((await pool.query('SELECT video_key FROM lessons WHERE id = ?', [lesson.id]))[0][0].video_key).toBeNull();
  });

  it('xóa bài học → xóa luôn file đính kèm', async () => {
    // Khóa này đã có học viên nên giảng viên bị chặn xóa bài (xem business-flows.test.js) — admin thì được
    const res = await request(app).delete(`/api/admin/lessons/${lesson.id}`).set(authHeader(admin));
    expect(res.status).toBe(200);
    expect(storage.deleteObject).toHaveBeenCalledWith(expect.stringContaining('doc.pdf'));
  });
});

describe('Mục lục trong trình phát', () => {
  it('bài học chưa gán section vẫn hiện (nhóm "Bài học khác" ở cuối), không mất khỏi điều hướng', async () => {
    const [sec] = await pool.query('INSERT INTO course_sections (course_id, title, order_index) VALUES (?, ?, 1)', [course.id, 'Phần 1']);
    const inSection = await createLesson(course.id, { sectionId: sec.insertId });
    const res = await request(app).get(`/api/lessons/${inSection.id}`).set(authHeader(student));
    expect(res.status).toBe(200);
    const { sections } = res.body;
    expect(sections[0]).toMatchObject({ id: sec.insertId, title: 'Phần 1' });
    expect(sections.at(-1)).toMatchObject({ id: null, title: 'Bài học khác' });
    const ids = sections.flatMap((s) => s.lessons.map((l) => l.id));
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM lessons WHERE course_id = ?', [course.id]);
    expect(ids).toHaveLength(n); // đủ mọi bài của khóa
    expect(ids).toEqual(expect.arrayContaining([inSection.id, previewLesson.id]));
  });
});
