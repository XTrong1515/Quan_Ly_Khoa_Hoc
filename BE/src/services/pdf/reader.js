/**
 * Đọc PDF → các dòng chữ kèm vị trí, cỡ chữ, kiểu font (structure.js dựng lại tiêu đề / danh sách / bảng / code từ đó).
 *
 * File do người dùng tải lên nên mỗi file đọc trong một TIẾN TRÌNH con: giới hạn bộ nhớ, quá giờ thì hủy hẳn, không có
 * biến môi trường (khóa bí mật) của API. Không dùng worker thread: pdf.js chạy trong worker thỉnh thoảng làm Node
 * segfault, và worker chung tiến trình nên sập luôn cả API. Không vẽ trang, không chạy JavaScript trong PDF, không ghi ra đĩa.
 */
const { fork } = require('child_process');

const MAX_PAGES = 400;
const MAX_CHARS = 600_000; // ~ 1 MB JSON khi tạo khóa (API nhận tối đa 2 MB)
const MIN_CHARS = 200;
const TIMEOUT_MS = Number(process.env.PDF_READ_TIMEOUT_MS) || 45_000;

/** Lỗi có câu giải thích viết sẵn cho người dùng. */
class PdfError extends Error {}

/* ════════════ Phần chạy trong tiến trình con ════════════ */

const LIGATURES = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl' };
// eslint-disable-next-line no-control-regex
const clean = (s) => s.normalize('NFC').replace(/[\uFB00-\uFB04]/g, (c) => LIGATURES[c]).replace(/\u00A0/g, ' ').replace(/[\u0000-\u0008\u000B-\u001F\u00AD\u200B\uFEFF]/g, '');

/** Các mẩu chữ của một trang → dòng. Giữ thứ tự trong file (đúng thứ tự đọc cả khi trang chia 2 cột). */
function toLines(items, fontOf, page) {
  const lines = [];
  for (const item of items) {
    const [a, b, c, d, x, y] = item.transform;
    const text = clean(item.str ?? '');
    if (!text.trim() || Math.abs(b) > Math.abs(a) * 0.2) continue; // khoảng trắng; chữ xoay (hình mờ chìm)
    const size = Math.hypot(c, d);
    if (!size) continue;
    const { mono, bold } = fontOf(item.fontName);
    const end = x + item.width;
    // Cùng đường chân chữ với một dòng VỪA đọc → nối vào (ô bảng thường được ghi lần lượt từng ô)
    const line = lines.slice(-8).reverse().find((l) => Math.abs(l.y - y) < Math.max(1.5, size * 0.2) && x >= l.end - size * 0.3);
    if (!line) {
      lines.push({ page, x, y, end, size, chars: text.length, mono: mono ? text.length : 0, bold: bold ? text.length : 0, cells: [{ x, text }], raw: text });
      continue;
    }
    const gap = x - line.end;
    const last = line.cells[line.cells.length - 1];
    if (gap > size * 1.6) line.cells.push({ x, text });
    else last.text += `${gap > size * 0.12 && !/\s$/.test(last.text) && !/^\s/.test(text) ? ' ' : ''}${text}`;
    const spaces = gap > size * 0.12 ? Math.max(1, Math.round(gap / (size * (mono ? 0.6 : 0.32)))) : 0;
    line.raw += ' '.repeat(Math.min(spaces, 40)) + text;
    line.end = end;
    line.size = Math.max(line.size, size);
    line.chars += text.length;
    if (mono) line.mono += text.length;
    if (bold) line.bold += text.length;
  }
  return lines.map(({ chars, mono, bold, cells, ...l }) => ({
    ...l,
    cells: cells.map((cell) => ({ x: cell.x, text: cell.text.replace(/\s+/g, ' ').trim() })),
    mono: mono > chars * 0.7,
    bold: bold > chars * 0.9,
  }));
}

async function extract({ data, maxPages, maxChars }) {
  // pdf.js tạo sẵn một DOMMatrix khi nạp (chỉ dùng để VẼ trang). Không có @napi-rs/canvas thì Node thiếu lớp này.
  globalThis.DOMMatrix ??= class DOMMatrix {};
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(data), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, verbosity: 0,
  }).promise;
  if (doc.numPages > maxPages) return { error: 'TOO_MANY_PAGES', pages: doc.numPages };

  const fonts = new Map();
  const pages = [];
  let chars = 0;
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const names = [...new Set(content.items.map((i) => i.fontName).filter(Boolean))];
    // Tên font thật (biết đậm / monospace) chỉ có sau khi pdf.js nạp font của trang
    if (names.some((name) => !fonts.has(name))) await page.getOperatorList().catch(() => {});
    for (const name of names) {
      if (fonts.has(name)) continue;
      let real = '';
      try { const f = page.commonObjs.get(name); real = `${f?.name ?? ''}${f?.bold || f?.black ? ' bold' : ''}${f?.isMonospace ? ' mono' : ''}`; } catch { /* font không nạp được */ }
      fonts.set(name, {
        mono: /mono|courier|consol|menlo|fira ?code|cascadia|source ?code|inconsolata|jetbrains/i.test(real) || content.styles[name]?.fontFamily === 'monospace',
        bold: /bold|black|heavy|semibold|demi/i.test(real),
      });
    }
    const lines = toLines(content.items, (name) => fonts.get(name) ?? {}, n);
    chars += lines.reduce((s, l) => s + l.raw.length, 0);
    if (chars > maxChars) return { error: 'TOO_LONG' };
    const [, bottom, , top] = page.view;
    pages.push({ bottom, height: top - bottom, lines });
    page.cleanup();
  }
  const meta = await doc.getMetadata().catch(() => null);
  return { pages, chars, title: typeof meta?.info?.Title === 'string' ? clean(meta.info.Title).trim() : '' };
}

if (require.main === module && process.send) {
  process.once('message', (job) => extract(job).then(
    (result) => result,
    (err) => ({ error: err?.name === 'PasswordException' ? 'PASSWORD' : 'BROKEN', detail: String(err?.message ?? err).slice(0, 200) }),
  ).then((result) => process.send(result, () => process.disconnect())));
}

/* ════════════ Phần gọi từ API ════════════ */

const MESSAGES = {
  PASSWORD: 'File PDF có đặt mật khẩu. Hãy gỡ mật khẩu rồi thử lại.',
  BROKEN: 'Không đọc được file PDF này. File có thể bị hỏng, hãy xuất lại rồi thử.',
  TOO_LONG: 'File có quá nhiều chữ cho một khóa học. Hãy tách thành nhiều file PDF nhỏ hơn.',
  TIMEOUT: 'Đọc file PDF quá lâu. Hãy tách thành nhiều file nhỏ hơn rồi thử lại.',
  SCANNED: 'File PDF không có chữ đọc được (thường là bản scan hoặc ảnh chụp). Hãy dùng PDF xuất từ Word, PowerPoint…',
  GARBLED: 'Chữ trong file PDF dùng font không đọc được nên nội dung sẽ bị sai. Hãy xuất lại PDF từ file gốc.',
};

/** Chạy một tiến trình đọc. `crashed`: tiến trình chết trước khi trả kết quả (segfault, hết bộ nhớ). */
function runReader(buffer, signal) {
  return new Promise((resolve, reject) => {
    const child = fork(__filename, [], {
      execArgv: ['--max-old-space-size=512'], env: {}, serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
    });
    let timer;
    const abort = () => finish(reject, Object.assign(new Error('Đã hủy'), { code: 'ABORTED' }));
    function finish(fn, value) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      child.removeAllListeners();
      child.on('error', () => {}); // lỗi phát ra trong lúc tắt tiến trình con không được làm sập API
      child.kill();
      fn(value);
    }
    timer = setTimeout(() => finish(resolve, { error: 'TIMEOUT' }), TIMEOUT_MS);
    child.once('message', (m) => finish(resolve, m));
    child.once('error', (err) => finish(resolve, { error: 'BROKEN', detail: err.message }));
    child.once('exit', (code, sig) => finish(resolve, { error: 'BROKEN', detail: `tiến trình đọc dừng (${sig ?? code})`, crashed: true }));
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener('abort', abort, { once: true });
    child.send({ data: buffer, maxPages: MAX_PAGES, maxChars: MAX_CHARS }, () => {}); // gửi lỗi thì sự kiện exit báo
  });
}

/** @returns {Promise<{ pages: { bottom, height, lines }[], chars: number, title: string }>} Lỗi → PdfError. */
async function readPdf(buffer, { signal } = {}) {
  let result = await runReader(buffer, signal);
  if (result.crashed) result = await runReader(buffer, signal); // sập ngẫu nhiên, không do file → thử lại một lần
  if (result.error) {
    if (result.error === 'TOO_MANY_PAGES') throw new PdfError(`File có ${result.pages} trang, tối đa ${MAX_PAGES} trang. Hãy tách thành nhiều file.`);
    if (result.detail) console.warn('[pdf]', result.error, result.detail);
    throw new PdfError(MESSAGES[result.error] ?? MESSAGES.BROKEN);
  }
  if (result.chars < MIN_CHARS) throw new PdfError(MESSAGES.SCANNED);
  const text = result.pages.flatMap((p) => p.lines.map((l) => l.raw)).join('');
  const bad = (text.match(/[\uE000-\uF8FF\uFFFD]/g) ?? []).length; // ký tự riêng của font, không phải chữ Unicode
  if (bad > text.length * 0.1) throw new PdfError(MESSAGES.GARBLED);
  return result;
}

module.exports = { readPdf, PdfError, MAX_PAGES };
