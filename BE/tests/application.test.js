// putObject / deleteObject gọi storage thật → mock; presign chỉ là tính chữ ký tại chỗ
jest.mock('../src/utils/storage', () => ({ ...jest.requireActual('../src/utils/storage'), putObject: jest.fn(), deleteObject: jest.fn() }));
const request = require('supertest');
const storage = require('../src/utils/storage');
const app     = require('../src/app');
const { pool, resetDb, createUser, authHeader } = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());

const VALID = {
  headline: 'Frontend Engineer · 5 năm kinh nghiệm React',
  expertise: 'JavaScript, React, TypeScript',
  bio: 'Mình làm frontend 5 năm tại các công ty sản phẩm, từng đào tạo nội bộ cho 20+ bạn junior về JavaScript và React.',
  portfolioUrl: 'https://github.com/example',
  courseIdea: 'Khóa React Hooks từ cơ bản tới nâng cao, có dự án thực tế.',
  profile: {
    fullName: 'Nguyễn Văn An', phone: '0912 345 678', birthYear: 1995, location: 'Hà Nội',
    education: [{ school: 'ĐH Bách khoa Hà Nội', degree: 'Kỹ sư', major: 'Công nghệ thông tin', from: 2013, to: 2018 }],
    experience: [
      { company: 'Công ty A', position: 'Frontend Developer', from: '2018-07', to: '2021-03', description: 'Làm React.' },
      { company: 'Công ty B', position: 'Senior Frontend', from: '2021-04', to: null },
    ],
    skills: [{ name: 'JavaScript', level: 'expert' }, { name: 'React', level: 'good' }],
    certificates: [{ name: 'AWS Cloud Practitioner', issuer: 'Amazon', year: 2023, url: 'https://aws.amazon.com/verify/x' }],
    teaching: 'Mentor nội bộ 2 năm.',
    links: { github: 'https://github.com/example', linkedin: '', website: '', video: '' },
  },
};
const nextMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const submit = (u, body = VALID) => request(app).post('/api/instructor-applications').set(authHeader(u)).send(body);
const me = (u) => request(app).get('/api/instructor-applications/me').set(authHeader(u));

describe('Học viên nộp đơn làm giảng viên', () => {
  it('khách chưa đăng nhập → 401', async () => {
    expect((await request(app).post('/api/instructor-applications').send(VALID)).status).toBe(401);
  });

  it.each([
    ['giới thiệu quá ngắn', { bio: 'ngắn' }],
    ['thiếu chuyên môn', { expertise: '' }],
    ['link không phải http(s)', { portfolioUrl: 'javascript:alert(1)' }],
    ['link sai định dạng', { portfolioUrl: 'không phải link' }],
    ['thiếu hồ sơ năng lực', { profile: undefined }],
    ['SĐT sai', { profile: { ...VALID.profile, phone: '12345' } }],
    ['không có học vấn lẫn kinh nghiệm', { profile: { ...VALID.profile, education: [], experience: [] } }],
    ['chưa có kỹ năng', { profile: { ...VALID.profile, skills: [] } }],
    ['kinh nghiệm kết thúc trước khi bắt đầu', { profile: { ...VALID.profile, experience: [{ company: 'Cty C', position: 'Dev', from: '2020-05', to: '2019-01' }] } }],
    ['đang làm ở 2 công ty cùng lúc', { profile: { ...VALID.profile, experience: [{ company: 'Cty A', position: 'Dev', from: '2020-01', to: null }, { company: 'Cty B', position: 'Lead', from: '2022-01', to: null }] } }],
    ['bắt đầu làm ở tương lai', { profile: { ...VALID.profile, experience: [{ company: 'Cty C', position: 'Dev', from: nextMonth(), to: null }] } }],
    ['nghỉ việc ở tương lai', { profile: { ...VALID.profile, experience: [{ company: 'Cty C', position: 'Dev', from: '2020-05', to: nextMonth() }] } }],
    ['công việc nhập trùng', { profile: { ...VALID.profile, experience: [{ company: 'Cty C', position: 'Dev', from: '2020-05', to: '2021-01' }, { company: 'cty c', position: 'dev', from: '2020-05', to: '2022-01' }] } }],
    ['chứng chỉ cấp ở tương lai', { profile: { ...VALID.profile, certificates: [{ name: 'Cert X', year: new Date().getFullYear() + 1 }] } }],
    ['link chứng chỉ không phải http', { profile: { ...VALID.profile, certificates: [{ name: 'Cert X', url: 'javascript:alert(1)' }] } }],
    ['kỹ năng trùng', { profile: { ...VALID.profile, skills: [{ name: 'React', level: 'good' }, { name: 'react', level: 'basic' }] } }],
  ])('%s → 400', async (_l, patch) => {
    expect((await submit(await createUser(), { ...VALID, ...patch })).status).toBe(400);
  });

  it('nộp đơn → PENDING, admin được báo; không nộp được đơn thứ 2 khi đang chờ', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const user = await createUser();
    expect((await me(user)).body).toMatchObject({ application: null, canApply: true });
    expect((await submit(user)).status).toBe(201);
    expect((await me(user)).body).toMatchObject({ application: { status: 'PENDING' }, canApply: false });
    expect((await submit(user)).status).toBe(409);
    const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'instructor_application'", [admin.id]);
    expect(n.n).toBe(1);
  });

  it('giảng viên / admin không nộp đơn → 409', async () => {
    expect((await submit(await createUser({ role: 'INSTRUCTOR' }))).status).toBe(409);
    expect((await submit(await createUser({ role: 'ADMIN' }))).status).toBe(409);
  });
});

describe('Admin duyệt đơn', () => {
  let admin;
  beforeAll(async () => { admin = await createUser({ role: 'ADMIN' }); });
  const appIdOf = async (u) => (await me(u)).body.application.id;

  it('duyệt → role INSTRUCTOR, chép headline/bio sang hồ sơ, người nộp được báo; vào được khu giảng viên', async () => {
    const user = await createUser();
    await submit(user);
    const id = await appIdOf(user);
    expect((await request(app).put(`/api/admin/instructor-applications/${id}/approve`).set(authHeader(admin))).status).toBe(200);

    const [[u]] = await pool.query('SELECT role, headline, bio, phone, public_profile AS cv FROM users WHERE id = ?', [user.id]);
    expect(u).toMatchObject({ role: 'INSTRUCTOR', headline: VALID.headline, bio: VALID.bio, phone: '0912345678' });
    // CV công khai: không có SĐT, năm sinh, nơi ở; kinh nghiệm mới nhất (đang làm) lên đầu
    expect(Object.keys(u.cv).sort()).toEqual(['certificates', 'education', 'experience', 'links', 'skills']);
    expect(u.cv.experience.map((e) => e.company)).toEqual(['Công ty B', 'Công ty A']);
    const pub = await request(app).get(`/api/instructors/${user.id}`);
    expect(pub.body.instructor.cv.skills).toEqual(VALID.profile.skills);
    expect(JSON.stringify(pub.body)).not.toMatch(/0912|1995|"location"|"phone"|"birthYear"/);
    const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'application_approved'", [user.id]);
    expect(n.n).toBe(1);

    // Token mới (sau refresh) mang role INSTRUCTOR → vào được /api/instructor
    const promoted = { ...user, role: 'INSTRUCTOR' };
    expect((await request(app).get('/api/instructor/courses').set(authHeader(promoted))).status).toBe(200);
    expect((await me(user)).body).toMatchObject({ role: 'INSTRUCTOR', canApply: false });
  });

  it('refresh token cấp access token mới mang role INSTRUCTOR (không cần đăng nhập lại)', async () => {
    const user = await createUser();
    const login = await request(app).post('/api/auth/login').send({ email: user.email, password: user.password });
    await submit(user);
    await request(app).put(`/api/admin/instructor-applications/${await appIdOf(user)}/approve`).set(authHeader(admin));
    const refreshed = await request(app).post('/api/auth/refresh').send({ refreshToken: login.body.refreshToken });
    const res = await request(app).get('/api/instructor/courses').set('Authorization', `Bearer ${refreshed.body.accessToken}`);
    expect(res.status).toBe(200);
  });

  it('từ chối bắt buộc có lý do; người nộp thấy lý do và nộp lại được', async () => {
    const user = await createUser();
    await submit(user);
    const id = await appIdOf(user);
    expect((await request(app).put(`/api/admin/instructor-applications/${id}/reject`).set(authHeader(admin)).send({})).status).toBe(400);
    expect((await request(app).put(`/api/admin/instructor-applications/${id}/reject`).set(authHeader(admin))
      .send({ note: 'Cần bổ sung portfolio' })).status).toBe(200);
    expect((await me(user)).body).toMatchObject({ application: { status: 'REJECTED', adminNote: 'Cần bổ sung portfolio' }, canApply: true });
    expect((await submit(user)).status).toBe(201);
  });

  it('duyệt 2 lần / duyệt đơn đã từ chối → 409', async () => {
    const user = await createUser();
    await submit(user);
    const id = await appIdOf(user);
    await request(app).put(`/api/admin/instructor-applications/${id}/approve`).set(authHeader(admin));
    expect((await request(app).put(`/api/admin/instructor-applications/${id}/approve`).set(authHeader(admin))).status).toBe(409);
    expect((await request(app).put(`/api/admin/instructor-applications/${id}/reject`).set(authHeader(admin)).send({ note: 'x' })).status).toBe(409);
  });

  it('danh sách + số đơn chờ; chỉ admin', async () => {
    const res = await request(app).get('/api/admin/instructor-applications?status=PENDING').set(authHeader(admin));
    expect(res.status).toBe(200);
    expect(res.body.applications.every((a) => a.status === 'PENDING')).toBe(true);
    expect(res.body.pending).toBe(res.body.applications.length);
    expect((await request(app).get('/api/admin/instructor-applications').set(authHeader(await createUser()))).status).toBe(403);
  });
});

describe('CV đính kèm (PDF)', () => {
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
  const submitCv = (u, buffer, filename, extra = {}) => {
    const r = request(app).post('/api/instructor-applications').set(authHeader(u));
    for (const [k, v] of Object.entries({ ...VALID, ...extra })) r.field(k, typeof v === 'object' ? JSON.stringify(v) : v);
    return buffer ? r.attach('cv', buffer, { filename, contentType: 'application/pdf' }) : r;
  };
  let admin;
  beforeAll(async () => { admin = await createUser({ role: 'ADMIN' }); });
  beforeEach(() => { storage.putObject.mockReset().mockResolvedValue(); storage.deleteObject.mockReset(); });

  it('nộp kèm CV → lưu vào bucket riêng, giữ tên tiếng Việt, API không trả object key', async () => {
    const user = await createUser();
    expect((await submitCv(user, PDF, 'CV Nguyễn Văn Đạt.pdf')).status).toBe(201);
    const [key, , type] = storage.putObject.mock.calls[0];
    expect(key).toMatch(new RegExp(`^applications/${user.id}/[0-9a-f-]{36}\\.pdf$`));
    expect(type).toBe('application/pdf');
    const mine = await me(user);
    expect(mine.body.application.cvName).toBe('CV Nguyễn Văn Đạt.pdf');
    const list = await request(app).get('/api/admin/instructor-applications').set(authHeader(admin));
    expect(mine.text + list.text).not.toContain(key);

    const cv = `/api/admin/instructor-applications/${mine.body.application.id}/cv`;
    const link = async (query = '') => (await request(app).get(cv + query).set(authHeader(admin))).body.url;
    expect(await link()).toContain(key);
    // Mặc định tải xuống (không rời trang đang mở); ?view=1 thì hiện trong popup
    expect(await link()).toContain('response-content-disposition=attachment');
    expect(await link('?view=1')).toContain('response-content-disposition=inline');
    expect((await request(app).get(cv).set(authHeader(user))).status).toBe(403);
    expect((await request(app).get('/api/instructor-applications/me/cv').set(authHeader(user))).status).toBe(200);
    expect((await request(app).get('/api/instructor-applications/me/cv').set(authHeader(await createUser()))).status).toBe(404);
  });

  it('không phải PDF (đổi đuôi) → 400; quá 5 MB → 400; đều không tải lên', async () => {
    const user = await createUser();
    expect((await submitCv(user, Buffer.from('<html><script>1</script>'), 'cv.pdf')).status).toBe(400);
    expect((await submitCv(user, Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]), 'cv.pdf')).status).toBe(400);
    expect(storage.putObject).not.toHaveBeenCalled();
    expect((await me(user)).body.application).toBeNull();
  });

  it('storage hỏng → 503 và chưa tạo đơn', async () => {
    const user = await createUser();
    storage.putObject.mockRejectedValue(new Error('down'));
    expect((await submitCv(user, PDF, 'cv.pdf')).status).toBe(503);
    expect((await me(user)).body.canApply).toBe(true);
  });

  it('bị từ chối rồi nộp lại: keepCv giữ CV cũ, không gửi thì đơn mới không có CV', async () => {
    const user = await createUser();
    const reject = async () => request(app).put(`/api/admin/instructor-applications/${(await me(user)).body.application.id}/reject`)
      .set(authHeader(admin)).send({ note: 'Bổ sung' });
    await submitCv(user, PDF, 'cv-cu.pdf');
    await reject();
    expect((await submitCv(user, null, null, { keepCv: 'true' })).status).toBe(201);
    expect((await me(user)).body.application.cvName).toBe('cv-cu.pdf');
    await reject();
    expect((await submit(user)).status).toBe(201);
    expect((await me(user)).body.application.cvName).toBeNull();
  });

  const putCv = (u, buffer, filename = 'cv.pdf') => request(app).put('/api/instructor-applications/me/cv').set(authHeader(u))
    .attach('cv', buffer, { filename, contentType: 'application/pdf' });
  const dropCv = (u) => request(app).delete('/api/instructor-applications/me/cv').set(authHeader(u));

  it('đơn đang chờ: thêm, đổi, gỡ CV; file cũ bị xóa', async () => {
    const user = await createUser();
    await submit(user);
    expect((await putCv(user, PDF, 'CV mới.pdf')).body.cvName).toBe('CV mới.pdf');
    const first = storage.putObject.mock.calls[0][0];
    expect((await putCv(user, PDF, 'lan-2.pdf')).status).toBe(200);
    expect(storage.deleteObject.mock.calls).toEqual([[first]]);
    expect((await putCv(user, Buffer.from('<html>'))).status).toBe(400);
    expect((await me(user)).body.application.cvName).toBe('lan-2.pdf');
    expect((await dropCv(user)).status).toBe(200);
    expect((await me(user)).body.application.cvName).toBeNull();
    expect(storage.deleteObject).toHaveBeenCalledTimes(2);
  });

  it('CV dùng chung với đơn trước thì không xóa file; đơn đã xử lý thì không đổi được CV', async () => {
    const user = await createUser();
    await submitCv(user, PDF, 'chung.pdf');
    const id = (await me(user)).body.application.id;
    await request(app).put(`/api/admin/instructor-applications/${id}/reject`).set(authHeader(admin)).send({ note: 'Bổ sung' });
    expect((await putCv(user, PDF)).status).toBe(409);
    expect((await dropCv(user)).status).toBe(409);
    await submitCv(user, null, null, { keepCv: 'true' });
    expect((await dropCv(user)).status).toBe(200);
    expect(storage.deleteObject).not.toHaveBeenCalled();
    // Đơn hiện tại không có CV → không mở nhầm CV của đơn trước
    expect((await request(app).get('/api/instructor-applications/me/cv').set(authHeader(user))).status).toBe(404);
  });

  it('thu hồi: admin không xem được đơn lẫn CV, thông báo chưa đọc được gỡ; người nộp giữ nội dung và gửi lại được', async () => {
    const user = await createUser();
    const profile = { ...VALID.profile, fullName: 'Người Thu Hồi' };
    await submitCv(user, PDF, 'cv.pdf', { profile });
    const { id } = (await me(user)).body.application;
    const notices = async () => (await pool.query("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND body LIKE 'Người Thu Hồi%'", [admin.id]))[0][0].n;
    expect(await notices()).toBe(1);

    const withdraw = (u) => request(app).put('/api/instructor-applications/me/withdraw').set(authHeader(u));
    expect((await withdraw(await createUser())).status).toBe(409); // không có đơn; đơn của người khác không bị ảnh hưởng
    expect((await withdraw(user)).status).toBe(200);
    expect((await withdraw(user)).status).toBe(409);
    expect((await me(user)).body).toMatchObject({ canApply: true, application: { status: 'WITHDRAWN', headline: VALID.headline, cvName: 'cv.pdf' } });
    expect(await notices()).toBe(0);

    const asAdmin = (method, path) => request(app)[method](`/api/admin/instructor-applications${path}`).set(authHeader(admin));
    expect((await asAdmin('get', '')).body.applications.some((a) => a.id === id)).toBe(false);
    expect((await asAdmin('get', `/${id}/cv`)).status).toBe(404);
    expect((await asAdmin('put', `/${id}/approve`)).status).toBe(409);
    expect((await submitCv(user, null, null, { keepCv: 'true' })).status).toBe(201);
    expect((await me(user)).body.application).toMatchObject({ status: 'PENDING', cvName: 'cv.pdf' });
  });

  it('đơn đã duyệt không thu hồi được; gửi rồi thu hồi quá 5 lần / 24 giờ → 429', async () => {
    const approved = await createUser();
    await submit(approved);
    await request(app).put(`/api/admin/instructor-applications/${(await me(approved)).body.application.id}/approve`).set(authHeader(admin));
    const withdraw = (u) => request(app).put('/api/instructor-applications/me/withdraw').set(authHeader(u));
    expect((await withdraw(approved)).status).toBe(409);

    const user = await createUser();
    for (let i = 0; i < 5; i += 1) { expect((await submit(user)).status).toBe(201); await withdraw(user); }
    expect((await submit(user)).status).toBe(429);
  });
});
