/** Xuất báo cáo quản trị: Excel (.xlsx) và CSV. */
const request = require('supertest');
const ExcelJS = require('exceljs');
const app = require('../src/app');
const pool = require('../src/config/db');
const { markOrderPaid } = require('../src/services/orders');
const { resetDb, createUser, createCourse, authHeader } = require('./helpers');

let admin; let teacher; let buyer; let course;

const get = (path, query, user = admin) => request(app).get(`/api/admin/${path}/export`).query(query).set(authHeader(user));
const asBuffer = (res, done) => { const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => done(null, Buffer.concat(parts))); };
async function excel(path, query = {}) {
  const res = await get(path, { ...query, format: 'xlsx' }).buffer(true).parse(asBuffer);
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toContain('spreadsheetml');
  expect(res.headers['content-disposition']).toMatch(/LearningJS_[\w-]+_\d{4}-\d\d-\d\d\.xlsx/);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(res.body);
  return book;
}
/** Đọc một trang tính thành { cột: ô } theo dòng tiêu đề. */
function table(ws) {
  const head = ws.views[0].ySplit;
  const names = ws.getRow(head).values.slice(1);
  const rows = [];
  for (let n = head + 1; n <= ws.rowCount; n += 1) rows.push(Object.fromEntries(names.map((h, i) => [h, ws.getRow(n).getCell(i + 1)])));
  return { names, rows, intro: Array.from({ length: head - 1 }, (_, i) => ws.getCell(i + 1, 1).text).join('\n') };
}

async function order(code, { price = 200000, pay = true, feeRate = 2 } = {}) {
  const [o] = await pool.query("INSERT INTO orders (user_id, order_code, total_amount, status, payment_method) VALUES (?, ?, ?, 'PENDING', 'ZALOPAY')", [buyer.id, code, price]);
  await pool.query('INSERT INTO order_items (order_id, course_id, course_title, price) VALUES (?, ?, ?, ?)', [o.insertId, course.id, 'Khóa "A", phần 1', price]);
  if (pay) await markOrderPaid(o.insertId, { paymentFeeRate: feeRate });
  return o.insertId;
}

beforeAll(async () => {
  await resetDb();
  admin = await createUser({ role: 'ADMIN' });
  teacher = await createUser({ role: 'INSTRUCTOR', name: 'Cô Lan' });
  buyer = await createUser({ name: '=1+1' });
  course = await createCourse({ instructor: teacher, status: 'PUBLISHED', price: 200000 });
  await order('ORD-PAID');
  await order('ORD-WAIT', { pay: false });
});
afterAll(() => pool.end());

describe('Báo cáo Excel', () => {
  it('đơn hàng: nhãn tiếng Việt, ngày và tiền là kiểu thật, dòng tổng, chia tiền khớp', async () => {
    const book = await excel('orders');
    expect(book.worksheets.map((w) => w.name)).toEqual(['Đơn hàng', 'Khóa học trong đơn', 'Theo trạng thái']);
    const { rows, intro } = table(book.worksheets[0]);
    expect(intro).toContain('Báo cáo đơn hàng');
    for (const ws of book.worksheets) {
      expect(ws.getCell('A1').value).toBe('Trường Đại học Tài Nguyên và Môi Trường Thành phố Hồ Chí Minh');
      expect(ws.getCell('A2').value).toBe('Khoa Công Nghệ Thông Tin');
      for (const at of ['A1', 'A2']) {
        expect(ws.getCell(at).alignment.horizontal).toBe('center');
        expect(ws.getCell(at).isMerged).toBe(true);
      }
    }
    expect(intro).toContain('Bộ lọc: Tất cả');
    const paid = rows.find((r) => r['Mã đơn'].value === 'ORD-PAID');
    const wait = rows.find((r) => r['Mã đơn'].value === 'ORD-WAIT');
    expect(paid['Trạng thái'].value).toBe('Đã thanh toán');
    expect(paid['Phương thức'].value).toBe('ZaloPay');
    expect(paid['Ngày tạo'].value).toBeInstanceOf(Date);
    expect(paid['Tổng tiền (đ)'].value).toBe(200000);
    const share = ['Phí cổng (đ)', 'Giảng viên nhận (đ)', 'Nền tảng nhận (đ)'].map((k) => paid[k].value);
    expect(share[0]).toBe(4000);
    expect(share.reduce((a, b) => a + b)).toBe(200000);
    expect(wait['Giảng viên nhận (đ)'].value).toBeNull(); // chưa thu tiền thì chưa chia
    const total = rows.at(-1);
    expect(total['Mã đơn'].value).toBe('Tổng cộng');
    expect(total['Tổng tiền (đ)'].value).toMatchObject({ formula: expect.stringMatching(/^SUBTOTAL\(109,/), result: 400000 });
    const line = table(book.worksheets[1]).rows.find((r) => r['Mã đơn'].value === 'ORD-PAID');
    expect(line['Chi trả giảng viên'].value).toBe('Chưa chi trả');
  });

  it('chữ do người dùng đặt không bao giờ thành công thức', async () => {
    const { rows } = table((await excel('users', { search: buyer.email })).worksheets[0]);
    expect(rows[0]['Họ tên'].value).toBe('=1+1');
    expect(rows[0]['Họ tên'].type).toBe(ExcelJS.ValueType.String);
    expect(rows[0]['Tổng chi (đ)'].value).toBe(200000);
  });

  it('doanh thu: đủ số ngày trong kỳ, tổng khớp bảng điều khiển, có bảng theo khóa học và giảng viên', async () => {
    const book = await excel('dashboard', { range: 7 });
    expect(book.worksheets.map((w) => w.name)).toEqual(['Tổng hợp', 'Theo ngày', 'Theo khóa học', 'Theo giảng viên']);
    const kpi = Object.fromEntries(table(book.worksheets[0]).rows.map((r) => [r['Chỉ tiêu'].value, r['Giá trị'].value]));
    expect(kpi).toMatchObject({ 'Doanh thu (đ)': 200000, 'Đơn đã thanh toán': 1, 'Thay đổi so với kỳ trước': 'Không so được' });
    const days = table(book.worksheets[1]).rows;
    expect(days).toHaveLength(8); // 7 ngày + dòng tổng
    expect(days.at(-1)['Doanh thu (đ)'].value.result).toBe(200000);
    const dash = await request(app).get('/api/admin/dashboard').query({ range: 7 }).set(authHeader(admin));
    expect(dash.body.revenueChart.reduce((s, r) => s + Number(r.revenue), 0)).toBe(200000);
    expect(table(book.worksheets[3]).rows[0]['Giảng viên'].value).toBe('Cô Lan');
  });

  it('không có dòng nào vẫn ra file mở được, có ghi rõ', async () => {
    const ws = (await excel('users', { search: 'khong-ai-ca' })).worksheets[0];
    expect(ws.getCell(ws.views[0].ySplit + 1, 1).value).toMatch(/Không có dữ liệu/);
  });
});

describe('Bộ lọc và CSV', () => {
  it('khóa học: file theo đúng trình độ và danh mục đang lọc', async () => {
    const other = await createCourse({ instructor: teacher, status: 'PUBLISHED' });
    await pool.query("UPDATE courses SET level = 'ADVANCED' WHERE id = ?", [other.id]);
    const ids = async (query) => table((await excel('courses', query)).worksheets[0]).rows.slice(0, -1).map((r) => r['Mã khóa'].value);
    expect(await ids({ level: 'ADVANCED' })).toEqual([other.id]);
    expect(await ids({ category: course.categoryId })).toEqual([course.id]);
  });

  it('CSV: dữ liệu thô, ngày dd/mm/yyyy giữ ở dạng chữ, nháy kép đúng chuẩn, không lẫn dòng trang trí', async () => {
    const res = await get('orders', { format: 'csv', search: 'ORD-PAID' });
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.text.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0]).toMatch(/^"Mã đơn","Ngày tạo","Ngày tạo \(giờ\)"/);
    expect(lines).toHaveLength(3); // tiêu đề, một đơn, dòng trống cuối
    expect(lines[1]).toMatch(/^"ORD-PAID","\d\d\/\d\d\/\d{4}\u00A0","\d\d:\d\d\u00A0",/);
    expect(lines[1]).toContain('"Khóa ""A"", phần 1"');
    expect(lines[1]).toContain('"\'=1+1"');
  });

  it('chỉ quản trị viên xuất được', async () => {
    for (const path of ['orders', 'courses', 'users', 'dashboard']) expect((await get(path, { format: 'xlsx' }, teacher)).status).toBe(403);
  });
});
