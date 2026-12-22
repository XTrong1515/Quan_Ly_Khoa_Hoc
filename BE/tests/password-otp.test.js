/** Quên mật khẩu: mã OTP 6 số hoặc đường link, đều gửi qua email. */
const mockSend = jest.fn().mockResolvedValue();
const mockLink = jest.fn().mockResolvedValue();
jest.mock('../src/utils/mailer', () => ({
  sendResetOtpEmail: (...args) => mockSend(...args),
  sendResetLinkEmail: (...args) => mockLink(...args),
}));

const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUser } = require('./helpers');

beforeEach(async () => { await resetDb(); mockSend.mockClear(); mockLink.mockClear(); });
afterAll(() => pool.end());

const post = (path, body) => request(app).post(`/api/auth/${path}`).send(body);
const forgot = (email) => post('forgot-password', { email });
const verify = (email, code) => post('verify-reset-otp', { email, code });
const lastCode = () => mockSend.mock.calls.at(-1)[1];
const wrong = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const age = (seconds) => pool.query('UPDATE password_resets SET created_at = created_at - INTERVAL ? SECOND', [seconds]);

test('đúng mã → đặt được mật khẩu mới, mã chỉ dùng một lần', async () => {
  const user = await createUser();
  await forgot(`  ${user.email.toUpperCase()} `);
  expect(mockSend).toHaveBeenCalledWith(user.email, expect.stringMatching(/^\d{6}$/), 10);
  const { status, body } = await verify(user.email, lastCode());
  expect(status).toBe(200);
  expect((await verify(user.email, lastCode())).status).toBe(400);
  expect((await post('reset-password', { token: body.token, password: 'MatKhauMoi#2026' })).status).toBe(200);
  expect((await post('login', { email: user.email, password: 'MatKhauMoi#2026' })).status).toBe(200);
});

test('mã không nằm trong response, không lưu dạng đọc được, không dùng thẳng ở /reset-password', async () => {
  const user = await createUser();
  const res = await forgot(user.email);
  expect(JSON.stringify(res.body)).not.toContain(lastCode());
  const [[row]] = await pool.query('SELECT token FROM password_resets');
  expect(row.token).toMatch(/^otp:\$2/);
  expect((await post('reset-password', { token: row.token, password: 'MatKhauMoi#2026' })).status).toBe(400);
});

test('sai 5 lần → mã hỏng, kể cả nhập đúng sau đó', async () => {
  const user = await createUser();
  await forgot(user.email);
  for (let i = 0; i < 5; i += 1) expect((await verify(user.email, wrong(lastCode()))).status).toBe(400);
  expect((await verify(user.email, lastCode())).status).toBe(400);
});

test('nhập sai đồng thời vẫn bị đếm đủ', async () => {
  const user = await createUser();
  await forgot(user.email);
  await Promise.all(Array.from({ length: 8 }, () => verify(user.email, wrong(lastCode()))));
  const [[row]] = await pool.query('SELECT attempts FROM password_resets');
  expect(row.attempts).toBe(5);
});

test('mã hết hạn → 400', async () => {
  const user = await createUser();
  await forgot(user.email);
  await pool.query('UPDATE password_resets SET expires_at = NOW() - INTERVAL 1 SECOND');
  expect((await verify(user.email, lastCode())).status).toBe(400);
});

test('gửi lại trong 60 giây không gửi thêm email; sau đó mã mới thay mã cũ', async () => {
  const user = await createUser();
  await Promise.all([forgot(user.email), forgot(user.email)]);
  expect(mockSend).toHaveBeenCalledTimes(1);
  const old = lastCode();
  await age(61);
  await forgot(user.email);
  expect(mockSend).toHaveBeenCalledTimes(2);
  if (old !== lastCode()) expect((await verify(user.email, old)).status).toBe(400);
  expect((await verify(user.email, lastCode())).status).toBe(200);
});

test('tối đa 5 mã mỗi giờ cho một tài khoản', async () => {
  const user = await createUser();
  for (let i = 0; i < 7; i += 1) { await forgot(user.email); await age(61); }
  expect(mockSend).toHaveBeenCalledTimes(5);
});

test('email không có tài khoản / bị khóa: không gửi, trả lời y hệt', async () => {
  const user = await createUser();
  const locked = await createUser({ status: 'LOCKED' });
  const real = await forgot(user.email);
  const realWrong = await verify(user.email, wrong(lastCode()));
  mockSend.mockClear();
  for (const email of [locked.email, 'khong-co@test.local']) {
    const res = await forgot(email);
    expect([res.status, res.body]).toEqual([real.status, real.body]);
    const check = await verify(email, '123456');
    expect([check.status, check.body]).toEqual([realWrong.status, realWrong.body]);
  }
  expect(mockSend).not.toHaveBeenCalled();
});

test('mã của người này không dùng được cho người khác', async () => {
  const [a, b] = [await createUser(), await createUser()];
  await forgot(a.email);
  expect((await verify(b.email, lastCode())).status).toBe(400);
});

test.each([[123456], ['12345'], ['1234567'], [['123456']], [undefined]])('mã sai dạng %p → 400', async (code) => {
  expect((await verify('a@test.local', code)).status).toBe(400);
});

test('gửi email lỗi không làm hỏng yêu cầu', async () => {
  const user = await createUser();
  mockSend.mockRejectedValueOnce(new Error('smtp'));
  expect((await forgot(user.email)).status).toBe(200);
});

describe('Đường link', () => {
  const link = (email) => post('forgot-password', { email, method: 'link' });
  const lastToken = () => mockLink.mock.calls.at(-1)[1].split('#token=')[1];
  const reset = (token, password = 'MatKhauMoi#2026') => post('reset-password', { token, password });

  test('mở link → đặt được mật khẩu mới, dùng một lần; không gửi mã OTP', async () => {
    const user = await createUser();
    const res = await link(user.email);
    expect(res.body).toEqual((await link('khong-co@test.local')).body);
    expect(JSON.stringify(res.body)).not.toContain(lastToken());
    expect(mockLink).toHaveBeenCalledTimes(1);
    expect(mockLink).toHaveBeenCalledWith(user.email, expect.stringMatching(/\/reset-password#token=link-[0-9a-f]{64}$/), 60);
    expect(mockSend).not.toHaveBeenCalled();
    expect((await reset(lastToken())).status).toBe(200);
    expect((await reset(lastToken())).status).toBe(400);
    expect((await post('login', { email: user.email, password: 'MatKhauMoi#2026' })).status).toBe(200);
  });

  test('link hết hạn → 400; link mới thay link cũ', async () => {
    const user = await createUser();
    await link(user.email);
    const old = lastToken();
    await age(61);
    await link(user.email);
    expect((await reset(old)).status).toBe(400);
    await pool.query('UPDATE password_resets SET expires_at = NOW() - INTERVAL 1 SECOND');
    expect((await reset(lastToken())).status).toBe(400);
  });

  test('đổi từ mã sang link không phải chờ, nhưng cùng cách thì chờ 60 giây; đặt lại xong thì mã cũng hỏng', async () => {
    const user = await createUser();
    await forgot(user.email);
    await link(user.email);
    await link(user.email);
    expect(mockLink).toHaveBeenCalledTimes(1);
    expect((await reset(lastToken())).status).toBe(200);
    expect((await verify(user.email, lastCode())).status).toBe(400);
  });

  test('hai cách tính chung 5 email mỗi giờ', async () => {
    const user = await createUser();
    for (let i = 0; i < 4; i += 1) { await forgot(user.email); await link(user.email); await age(61); }
    expect(mockSend.mock.calls.length + mockLink.mock.calls.length).toBe(5);
  });

  test.each([['sms'], [['link']], [null]])('cách xác nhận %p → 400', async (method) => {
    expect((await post('forgot-password', { email: 'a@test.local', method })).status).toBe(400);
  });
});
