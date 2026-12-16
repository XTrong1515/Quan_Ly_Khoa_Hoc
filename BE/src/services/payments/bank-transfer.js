/**
 * Chuyển khoản thẳng cho giảng viên bằng VietQR. Nền tảng không giữ tiền:
 * học viên quét mã → tiền vào tài khoản giảng viên → giảng viên xác nhận đã nhận → khóa học mở.
 * Mã QR được tạo tại chỗ theo chuẩn NAPAS/EMVCo, không gửi số tài khoản cho dịch vụ tạo ảnh bên ngoài.
 */
const pool = require('../../config/db');

const METHOD = 'BANK_DIRECT';

/** Ngân hàng nhận được chuyển khoản nhanh 24/7 và mã BIN (nguồn: danh sách ngân hàng VietQR). */
const BANKS = Object.entries({
  ABBANK: '970425', ACB: '970416', Agribank: '970405', BacABank: '970409', BaoVietBank: '970438', BIDV: '970418',
  CAKE: '546034', CIMB: '422589', COOPBANK: '970446', Eximbank: '970431', HDBank: '970437', IndovinaBank: '970434',
  KienLongBank: '970452', LPBank: '970449', MBBank: '970422', MBV: '970414', MSB: '970426', NamABank: '970428', NCB: '970419',
  OCB: '970448', PGBank: '970430', PVcomBank: '970412', Sacombank: '970403', SaigonBank: '970400', SCB: '970429',
  SeABank: '970440', SHB: '970443', ShinhanBank: '970424', Techcombank: '970407', Timo: '963388', TPBank: '970423',
  Ubank: '546035', VIB: '970441', VietABank: '970427', VietBank: '970433', VietCapitalBank: '970454', Vietcombank: '970436',
  VietinBank: '970415', VPBank: '970432', Woori: '970457',
}).map(([name, bin]) => ({ name, bin }));

const simplify = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const findBank = (name) => BANKS.find((b) => simplify(b.name) === simplify(name)) ?? null;

/** Tắt bằng DIRECT_PAYMENT=false → mọi đơn thu qua nền tảng rồi chi trả định kỳ như trước. */
const isEnabled = () => process.env.DIRECT_PAYMENT !== 'false';

/** Giảng viên nhận tiền trực tiếp được (đã khai báo đủ tài khoản): Map id → { id, name, bankName, accountNumber, accountName }. */
async function directPayees(instructorIds, db = pool) {
  const ids = [...new Set(instructorIds.filter(Boolean))];
  if (!isEnabled() || !ids.length) return new Map();
  const [rows] = await db.query(
    `SELECT id, full_name AS name, bank_name AS bankName, bank_account_number AS accountNumber, bank_account_name AS accountName
     FROM users WHERE id IN (?) AND status = 'ACTIVE'`,
    [ids],
  );
  return new Map(rows
    .filter((u) => findBank(u.bankName) && u.accountNumber && u.accountName)
    .map((u) => [u.id, { ...u, bankName: findBank(u.bankName).name }]));
}

/** Nội dung chuyển khoản: mã đơn bỏ gạch nối (nhiều ngân hàng tự xóa ký tự đặc biệt). */
const transferContent = (orderCode) => String(orderCode).replace(/[^A-Za-z0-9]/g, '');

const tlv = (id, value) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC-16/CCITT-FALSE — trường kiểm tra cuối mã VietQR. */
function crc16(text) {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, 'ascii')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Chuỗi bên trong mã VietQR (QR động: có sẵn số tiền và nội dung). */
function vietQrPayload({ bin, accountNumber, amount, content }) {
  const account = tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', accountNumber)) + tlv('02', 'QRIBFTTA');
  const body = tlv('00', '01') + tlv('01', '12') + tlv('38', account) + tlv('53', '704')
    + tlv('54', String(Math.round(Number(amount)))) + tlv('58', 'VN') + tlv('62', tlv('08', content)) + '6304';
  return body + crc16(body);
}

/** Thông tin chuyển khoản của một đơn (đọc từ bản chụp trên đơn). */
function transferOf(order) {
  const content = transferContent(order.order_code);
  const amount = Math.round(Number(order.total_amount));
  return {
    bankName: order.payee_bank_name,
    accountNumber: order.payee_account_number,
    accountName: order.payee_account_name,
    amount,
    content,
    qr: vietQrPayload({ bin: findBank(order.payee_bank_name).bin, accountNumber: order.payee_account_number, amount, content }),
  };
}

module.exports = { METHOD, BANKS, findBank, isEnabled, directPayees, transferContent, transferOf, vietQrPayload, crc16 };
