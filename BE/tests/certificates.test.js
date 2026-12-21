/** Chứng nhận hoàn thành: cấp khi học xong, xác minh công khai không lộ dữ liệu riêng, thu hồi khi mất quyền học. */
const request = require('supertest');
const app = require('../src/app');
const { formatCode, normalizeCode, newCode } = require('../src/services/certificates');
const { pool, resetDb, createUser, authHeader: H, createCourse, createLesson, enroll } = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

describe('Chứng nhận hoàn thành khóa học', () => {
  let teacher; let student; let other; let course; let lessons;
  beforeAll(async () => {
    teacher = await createUser({ role: 'INSTRUCTOR', name: 'Cô Giáo' });
    student = await createUser({ name: 'Nguyễn Văn Học' });
    other = await createUser();
    course = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    lessons = [await createLesson(course.id, { content: 'Bài 1' }), await createLesson(course.id, { content: 'Bài 2' })];
    await enroll(student, course.id);
  });

  const complete = (u, l) => request(app).post(`/api/lesson-progress/${l.id}/complete`).set(H(u));
  const mine = (u) => request(app).get('/api/certificates/me').set(H(u));

  it('mã: 10 ký tự không nhầm lẫn, định dạng / chuẩn hóa', () => {
    const c = newCode();
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
    expect(formatCode('ABCDE23456')).toBe('ABCDE-23456');
    expect(normalizeCode(' abcde-23456 ')).toBe('ABCDE23456');
  });

  it('chưa học xong → chưa có chứng nhận', async () => {
    expect((await complete(student, lessons[0])).status).toBe(200);
    expect((await mine(student)).body.certificates).toEqual([]);
  });

  it('học xong mọi bài → có chứng nhận; danh sách khóa học của tôi có mã', async () => {
    expect((await complete(student, lessons[1])).body).toMatchObject({ progressPercent: 100 });
    const list = await request(app).get('/api/enrollments/me').set(H(student));
    const code = list.body.enrollments[0].certificateCode;
    expect(code).toMatch(/^[A-Z2-9]{10}$/);
    const res = await mine(student);
    expect(res.body.certificates).toEqual([expect.objectContaining({ code, courseId: course.id, displayCode: formatCode(code) })]);
    // gọi lại không cấp thêm
    await mine(student);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM certificates');
    expect(n).toBe(1);
  });

  it('xác minh công khai: có tên học viên, khóa, giảng viên — không có email / id người dùng', async () => {
    const [[{ code }]] = await pool.query('SELECT code FROM certificates');
    const res = await request(app).get(`/api/certificates/${formatCode(code).toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(res.body.certificate).toMatchObject({ valid: true, learnerName: 'Nguyễn Văn Học', courseTitle: expect.any(String), totalLessons: expect.any(Number) });
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(student.email);
    expect(body).not.toMatch(/"userId"|"user_id"/);
  });

  it('mã sai / không tồn tại → 404', async () => {
    expect((await request(app).get('/api/certificates/abc')).status).toBe(404);
    expect((await request(app).get('/api/certificates/AAAAA-AAAAA')).status).toBe(404);
  });

  it('khóa thêm bài mới sau khi hoàn thành → chứng nhận vẫn giữ', async () => {
    const extra = await createLesson(course.id, { content: 'Bài 3' });
    await pool.query('UPDATE enrollments SET progress_percent = 67, completed_at = NULL WHERE user_id = ?', [student.id]);
    expect((await mine(student)).body.certificates).toHaveLength(1);
    await pool.query('DELETE FROM lessons WHERE id = ?', [extra.id]);
  });

  it('người khác chỉ thấy chứng nhận của mình', async () => {
    expect((await mine(other)).body.certificates).toEqual([]);
  });

  it('mất quyền học (đơn bị hủy → xóa ghi danh) → trang xác minh báo thu hồi, không còn tên', async () => {
    const [[{ code }]] = await pool.query('SELECT code FROM certificates');
    await pool.query('DELETE FROM enrollments WHERE user_id = ? AND course_id = ?', [student.id, course.id]);
    const res = await request(app).get(`/api/certificates/${code}`);
    expect(res.body.certificate).toEqual({ code, displayCode: formatCode(code), valid: false, courseTitle: expect.any(String) });
    expect((await mine(student)).body.certificates).toEqual([]);
  });
});
