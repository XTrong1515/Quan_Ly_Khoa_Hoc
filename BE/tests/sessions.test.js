/**
 * Giới hạn thiết bị đăng nhập (services/sessions.js) — chống dùng chung một tài khoản đã mua khóa học.
 * Mặc định MAX_DEVICES = 2: thiết bị thứ 3 đăng nhập → phiên cũ nhất bị thu hồi NGAY (access token mang sid).
 */
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser, authHeader } = require('./helpers');

beforeAll(resetDb);
afterAll(() => pool.end());
afterEach(() => { delete process.env.MAX_DEVICES; });

const login = (u) => request(app).post('/api/auth/login').send({ email: u.email, password: u.password });
const me = (accessToken) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);
const refresh = (refreshToken) => request(app).post('/api/auth/refresh').send({ refreshToken });

describe('Admin xem thiết bị đăng nhập', () => {
  const loginFrom = (u, ua) => request(app).post('/api/auth/login').set('User-Agent', ua).send({ email: u.email, password: u.password });
  const sessionsOf = (u, viewer) => request(app).get(`/api/admin/users/${u.id}/sessions`).set(authHeader(viewer));

  it('đếm thiết bị đang đăng nhập và lượt đăng nhập; phiên bị đẩy ra vẫn còn trong lịch sử; không lộ token', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const user = await createUser();
    for (const ua of ['Phone/1', 'Laptop/1', 'Tablet/1']) await loginFrom(user, ua);
    const { status, body } = await sessionsOf(user, admin);
    expect(status).toBe(200);
    expect(body).toMatchObject({ active: 2, total: 3, maxDevices: 2 });
    expect(body.sessions.map((s) => [s.userAgent, s.active])).toEqual([['Tablet/1', true], ['Laptop/1', true], ['Phone/1', false]]);
    expect(body.sessions[0].ip).toBeTruthy();
    expect(body.sessions[0].lastUsedAt).toBeTruthy();
    expect(JSON.stringify(body)).not.toMatch(/eyJ|"token"/);
  });

  it('làm mới token điền thiết bị cho phiên có từ trước khi lưu thiết bị', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const user = await createUser();
    const { body } = await loginFrom(user, 'Old/1');
    await pool.query('UPDATE refresh_tokens SET user_agent = NULL, ip = NULL, last_used_at = NULL WHERE user_id = ?', [user.id]);
    await request(app).post('/api/auth/refresh').set('User-Agent', 'New/2').send({ refreshToken: body.refreshToken });
    const [session] = (await sessionsOf(user, admin)).body.sessions;
    expect(session).toMatchObject({ userAgent: 'New/2', active: true });
    expect(session.lastUsedAt).toBeTruthy();
  });

  it('học viên / giảng viên không xem được', async () => {
    const user = await createUser();
    expect((await sessionsOf(user, user)).status).toBe(403);
    expect((await sessionsOf(user, await createUser({ role: 'INSTRUCTOR' }))).status).toBe(403);
  });
});

describe('Giới hạn 2 thiết bị', () => {
  it('thiết bị thứ 3 đăng nhập → thiết bị cũ nhất mất quyền ngay (cả access lẫn refresh), 2 thiết bị mới vẫn dùng được', async () => {
    const user = await createUser();
    const a = (await login(user)).body;
    const b = (await login(user)).body;
    expect((await me(a.accessToken)).status).toBe(200);

    const c = await login(user);
    expect(c.status).toBe(200); // đăng nhập mới luôn thành công

    // Thiết bị A bị đẩy ra ngay — không phải đợi access token 15 phút hết hạn
    const kicked = await me(a.accessToken);
    expect(kicked.status).toBe(401);
    expect(kicked.body).toMatchObject({ code: 'SESSION_REVOKED' });
    expect(kicked.body.message).toMatch(/thiết bị khác/);
    expect((await refresh(a.refreshToken)).body).toMatchObject({ code: 'SESSION_REVOKED' });

    // B và C vẫn học bình thường; refresh của B cấp access token mới vẫn gắn đúng phiên
    expect((await me(b.accessToken)).status).toBe(200);
    expect((await me(c.body.accessToken)).status).toBe(200);
    const renewed = await refresh(b.refreshToken);
    expect(renewed.status).toBe(200);
    expect((await me(renewed.body.accessToken)).status).toBe(200);

    const [[{ live }]] = await pool.query(
      'SELECT COUNT(*) AS live FROM refresh_tokens WHERE user_id = ? AND revoked = FALSE', [user.id],
    );
    expect(live).toBe(2);
  });

  it('đăng xuất trên một thiết bị → access token của thiết bị đó hết hiệu lực ngay, thiết bị kia không bị ảnh hưởng', async () => {
    const user = await createUser();
    const a = (await login(user)).body;
    const b = (await login(user)).body;
    await request(app).post('/api/auth/logout').send({ refreshToken: a.refreshToken });
    expect((await me(a.accessToken)).status).toBe(401);
    expect((await me(b.accessToken)).status).toBe(200);
  });

  it('đổi mật khẩu → thiết bị khác bị đăng xuất ngay, thiết bị đang đổi vẫn dùng tiếp', async () => {
    const user = await createUser();
    const other = (await login(user)).body;
    const current = (await login(user)).body;
    const res = await request(app).put('/api/user/password')
      .set('Authorization', `Bearer ${current.accessToken}`)
      .send({ currentPassword: user.password, newPassword: 'NewPass@12345' });
    expect(res.status).toBe(200);
    expect((await me(other.accessToken)).status).toBe(401);
    expect((await me(current.accessToken)).status).toBe(200);
    expect((await refresh(current.refreshToken)).status).toBe(200);
  });

  it('đăng ký cũng tạo phiên có sid; người dùng mỗi tài khoản đếm riêng', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ name: 'Người mới', email: `new_${Date.now()}@test.local`, password: 'Valid@12345' });
    expect(res.status).toBe(201);
    expect((await me(res.body.accessToken)).status).toBe(200);

    const other = await createUser();
    await login(other); await login(other); await login(other);
    expect((await me(res.body.accessToken)).status).toBe(200); // tài khoản khác không bị ảnh hưởng
  });

  it('MAX_DEVICES=0 → không giới hạn; MAX_DEVICES=1 → chỉ thiết bị mới nhất', async () => {
    process.env.MAX_DEVICES = '0';
    const user = await createUser();
    const first = (await login(user)).body;
    await login(user); await login(user);
    expect((await me(first.accessToken)).status).toBe(200);

    process.env.MAX_DEVICES = '1';
    const last = (await login(user)).body;
    expect((await me(first.accessToken)).status).toBe(401);
    expect((await me(last.accessToken)).status).toBe(200);
  });

  it('token cũ không có sid (phát trước bản cập nhật) vẫn dùng được tới khi hết hạn', async () => {
    const user = await createUser();
    expect((await request(app).get('/api/auth/me').set(authHeader(user))).status).toBe(200);
  });
});
