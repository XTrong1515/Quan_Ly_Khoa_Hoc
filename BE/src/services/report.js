/**
 * Xuất báo cáo từ một mô tả duy nhất:
 *   { title, meta: [[nhãn, giá trị]], sheets: [{ name, columns, rows, note }] }
 *   column = { header, key, type, total, width, tone }  — type: text | id | int | money | percent | rating | date | datetime | mixed
 *
 * - toXlsx: file Excel để đọc và in — tiêu đề, bộ lọc, dòng tổng (SUBTOTAL: lọc trong Excel thì tổng đổi theo).
 * - toCsv: bảng đầu tiên ở dạng dữ liệu thô — RFC 4180, không dòng trang trí; ngày dd/mm/yyyy, giờ ở cột riêng.
 */
const ExcelJS = require('exceljs');

const BRAND = 'LearningJS';
/** Hai hàng đầu của mọi trang tính: chữ to, căn giữa cả bảng. */
const LETTERHEAD = [
  { text: 'Trường Đại học Tài Nguyên và Môi Trường Thành phố Hồ Chí Minh', size: 18, height: 34 },
  { text: 'Khoa Công Nghệ Thông Tin', size: 16, height: 30 },
];
const MIN_TABLE_WIDTH = 112; // đủ chỗ cho tên trường trên một dòng
const FONT = 'Calibri';
const INK = 'FF14171F'; const MUTED = 'FF5B6270'; const LINE = 'FFD9DCE3';
const HEAD = 'FF1D4ED8'; const ZEBRA = 'FFF6F8FC'; const TOTAL = 'FFE8EEFC';
const TONES = { good: 'FF0B6B45', wait: 'FF9A4B00', bad: 'FFB42318', muted: MUTED };

const FORMATS = {
  int: '#,##0', money: '#,##0', percent: '0.0%', rating: '0.0', date: 'dd/mm/yyyy', datetime: 'dd/mm/yyyy hh:mm',
};
const WIDTHS = { id: 9, int: 11, money: 16, percent: 11, rating: 10, date: 13, datetime: 18 };
const MAX_WIDTH = 46; // cột chữ dài hơn mức này thì xuống dòng trong ô
const isDate = (type) => type === 'date' || type === 'datetime';
const isNumber = (type) => ['id', 'int', 'money', 'percent', 'rating'].includes(type);

const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const vnDay = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const vnDateTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())} ${vnDay(d)}`;

/** Excel không có múi giờ và exceljs ghi theo UTC → dời để ô hiện đúng giờ của máy chủ. */
const excelDate = (v) => { const d = new Date(v); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000); };

function cellValue(value, type) {
  if (value == null || value === '') return null;
  if (isDate(type)) return excelDate(value);
  if (isNumber(type)) return Number(value);
  return String(value);
}

const columnLetter = (n) => (n > 26 ? columnLetter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

function columnWidth(col, rows) {
  if (col.width) return col.width;
  const head = col.header.length + 4; // chừa chỗ cho nút lọc
  if (WIDTHS[col.type]) return Math.max(WIDTHS[col.type], head);
  const longest = rows.reduce((max, r) => Math.max(max, String(r[col.key] ?? '').length), 0);
  return Math.min(MAX_WIDTH, Math.max(head, Math.ceil(longest * 1.15) + 4)); // chữ hoa (mã đơn) rộng hơn chữ thường
}

function addSheet(book, report, sheet) {
  const columns = [{ header: 'STT', key: '__no', type: 'id', width: 6 }, ...sheet.columns];
  const rows = sheet.rows;
  const intro = [...report.meta, ...(sheet.note ? [['Ghi chú', sheet.note]] : [])];
  const titleRow = LETTERHEAD.length + 2; // sau tên trường, khoa và một dòng trống
  const headRow = titleRow + intro.length + 2; // tiêu đề, các dòng thông tin, một dòng trống
  const ws = book.addWorksheet(sheet.name, {
    views: [{ state: 'frozen', ySplit: headRow, showGridLines: false }],
    pageSetup: {
      paperSize: 9, orientation: columns.length > 8 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 }, printTitlesRow: `${headRow}:${headRow}`,
    },
    headerFooter: { oddFooter: `&L${BRAND}&C${report.title}&RTrang &P / &N` },
  });
  // Bảng ít cột thì nới đều các cột (trừ STT) cho đủ chỗ
  const natural = columns.map((c) => columnWidth(c, rows));
  const [noWidth, ...others] = natural;
  const sum = others.reduce((a, b) => a + b, 0);
  const stretch = Math.max(1, (MIN_TABLE_WIDTH - noWidth) / sum);
  ws.columns = [noWidth, ...others.map((w) => w * stretch)].map((width) => ({ width }));

  LETTERHEAD.forEach(({ text, size, height }, i) => {
    ws.mergeCells(i + 1, 1, i + 1, columns.length);
    const cell = ws.getCell(i + 1, 1);
    cell.value = text;
    cell.font = { name: FONT, size, bold: true, color: { argb: INK } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(i + 1).height = height;
  });

  ws.getCell(titleRow, 1).value = `${report.title}${report.sheets.length > 1 ? ` · ${sheet.name}` : ''}`;
  ws.getCell(titleRow, 1).font = { name: FONT, size: 14, bold: true, color: { argb: INK } };
  ws.getRow(titleRow).height = 24;
  intro.forEach(([label, value], i) => {
    const cell = ws.getCell(titleRow + 1 + i, 1);
    cell.value = { richText: [
      { text: `${label}: `, font: { name: FONT, size: 10, color: { argb: MUTED } } },
      { text: String(value), font: { name: FONT, size: 10, color: { argb: INK } } },
    ] };
  });

  const edge = { style: 'thin', color: { argb: LINE } };
  // Thụt lề 1 để số căn phải không dính vào chữ căn trái ở cột kế bên
  const align = (type) => (type === 'id' || isDate(type)
    ? { vertical: 'middle', horizontal: 'center' }
    : { vertical: 'middle', horizontal: isNumber(type) || type === 'mixed' ? 'right' : 'left', indent: 1 });
  /** Số dòng chữ của ô dài nhất trong hàng (ước lượng theo độ rộng cột) → chiều cao hàng. */
  const linesIn = (row) => Math.max(1, ...columns.map((c, i) => (c.type && c.type !== 'text' ? 1 : Math.ceil(String(row[c.key] ?? '').length / (ws.getColumn(i + 1).width - 1)))));

  const head = ws.getRow(headRow);
  head.height = 30;
  columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.font = { name: FONT, size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
    cell.alignment = { ...align(c.type), wrapText: true };
  });

  rows.forEach((row, n) => {
    const line = ws.getRow(headRow + 1 + n);
    line.height = 5 + 15 * Math.min(8, linesIn(row));
    columns.forEach((c, i) => {
      const cell = line.getCell(i + 1);
      const raw = c.key === '__no' ? n + 1 : row[c.key];
      const type = c.type === 'mixed' ? row.type : c.type;
      cell.value = cellValue(raw, type);
      const tone = c.tone?.(row);
      cell.font = { name: FONT, size: 11, color: { argb: TONES[tone] ?? (c.key === '__no' ? MUTED : INK) } };
      cell.alignment = { ...align(c.type), wrapText: !isNumber(type) && !isDate(type) };
      cell.border = { bottom: edge };
      if (FORMATS[type]) cell.numFmt = FORMATS[type];
      if (n % 2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA } };
    });
  });

  const first = headRow + 1; const last = headRow + rows.length;
  if (!rows.length) {
    ws.getCell(first, 1).value = 'Không có dữ liệu phù hợp với bộ lọc.';
    ws.getCell(first, 1).font = { name: FONT, size: 11, italic: true, color: { argb: MUTED } };
    return;
  }
  if (sheet.filter !== false) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: last, column: columns.length } };

  if (sheet.columns.some((c) => c.total)) {
    const line = ws.getRow(last + 1);
    line.height = 22;
    columns.forEach((c, i) => {
      const cell = line.getCell(i + 1);
      if (c.total) {
        const at = columnLetter(i + 1);
        cell.value = { formula: `SUBTOTAL(109,${at}${first}:${at}${last})`, result: rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0) };
        cell.numFmt = FORMATS[c.type];
      } else if (i === 1) cell.value = 'Tổng cộng';
      cell.font = { name: FONT, size: 11, bold: true, color: { argb: INK } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL } };
      cell.border = { top: { style: 'thin', color: { argb: HEAD } } };
      cell.alignment = align(c.type);
    });
  }
}

async function toXlsx(report) {
  const book = new ExcelJS.Workbook();
  book.creator = BRAND;
  book.title = report.title;
  book.created = new Date();
  report.sheets.forEach((s) => addSheet(book, report, s));
  return Buffer.from(await book.xlsx.writeBuffer());
}

/**
 * Một ô CSV an toàn: bọc nháy kép, nhân đôi nháy kép bên trong, và chặn CSV/formula injection —
 * ô bắt đầu bằng = + - @ (hoặc tab / CR) bị Excel coi là công thức (tên khóa học, họ tên do người
 * dùng tự đặt) nên thêm dấu ' phía trước để hiện nguyên văn. File .xlsx không cần: ô chữ luôn là chữ.
 */
function csvCell(value) {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Excel tự "hiểu" ngày và số dài khi mở CSV: 08/12/2026 thành 12 tháng 8 trên máy kiểu Mỹ, ngày kèm giờ hiện #######,
 * mã giao dịch thành 2.6E+14. Dấu cách cứng ở cuối giữ ô ở dạng chữ, hiện y nguyên trên mọi máy và mất đi khi trim.
 */
const asText = (s) => `"${s}\u00A0"`;

function csvValue(value, type) {
  if (value == null || value === '') return '';
  if (isNumber(type)) return String(Number(value));
  if (type === 'date') return asText(vnDay(new Date(value)));
  if (type === 'time') { const d = new Date(value); return asText(`${pad(d.getHours())}:${pad(d.getMinutes())}`); }
  return /^\d{12,}$/.test(value) ? asText(value) : csvCell(value);
}

function toCsv(report) {
  const { columns: shown, rows } = report.sheets.find((s) => s.csv) ?? report.sheets[0];
  // CSV không đặt được độ rộng cột → tách ngày và giờ để cột hẹp mặc định vẫn đọc được
  const columns = shown.flatMap((c) => (c.type === 'datetime'
    ? [{ ...c, type: 'date' }, { ...c, type: 'time', header: `${c.header} (giờ)` }] : [c]));
  const lines = [columns.map((c) => csvCell(c.header)), ...rows.map((r) => columns.map((c) => csvValue(r[c.key], c.type)))];
  return `\uFEFF${lines.map((l) => l.join(',')).join('\r\n')}\r\n`; // BOM: Excel nhận đúng tiếng Việt
}

/** Trả file về trình duyệt; format = 'xlsx' | 'csv' (mặc định csv như trước). */
async function sendReport(res, report, { format, filename }) {
  const xlsx = format === 'xlsx';
  const body = xlsx ? await toXlsx(report) : toCsv(report);
  res.set({
    'Content-Type': xlsx ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${BRAND}_${filename}_${isoDay(new Date())}.${xlsx ? 'xlsx' : 'csv'}"`,
    'Cache-Control': 'no-store',
  });
  return res.send(body);
}

module.exports = { toXlsx, toCsv, sendReport, vnDateTime, isoDay };
