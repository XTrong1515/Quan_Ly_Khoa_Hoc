import { looksLikeHtml } from '@/lib/lesson-text';

/*
 * Nhập nội dung bài học từ file .docx / .md → Markdown.
 * Chuyển đổi NGAY TRÊN TRÌNH DUYỆT: file không được gửi lên máy chủ, chỉ nội dung giảng viên bấm "Lưu" mới được gửi.
 * Kết quả luôn là Markdown và hiển thị qua LessonProse (không chạy HTML thô), nên file lạ không chèn được script.
 * Thư viện đọc Word (mammoth, turndown) chỉ tải khi người dùng chọn file .docx.
 */

const MB = 1024 * 1024;
const MAX_DOCX = 20 * MB; // file Word có thể nặng vì ảnh, ảnh sẽ bị bỏ khi nhập
const MAX_RESULT = 1 * MB; // API nhận tối đa 2 MB cho mỗi bài học

export const IMPORT_ACCEPT = '.docx,.md,.markdown';

/** Lỗi có thông báo viết sẵn cho người dùng. */
export class ImportError extends Error {}

const CODE_STYLE = /\bcode\b|preformatted|mã nguồn/i;
const MONO_FONT = /consolas|courier|mono|menlo|monaco|fira code|cascadia|source code|inconsolata/i;
const BLANK_LINE = '\uE000'; // giữ dòng trống trong khối code: mammoth bỏ đoạn rỗng

/* ── Word: nhận ra code trước khi mammoth chuyển sang HTML ─────── */
const runsOf = (node) => (node.type === 'run' ? [node] : (node.children ?? []).flatMap(runsOf));
const textOf = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(textOf).join(''));
const isMono = (run) => MONO_FONT.test(run.font ?? '') || CODE_STYLE.test(run.styleName ?? '');

function isCodeParagraph(p) {
  if (p.type !== 'paragraph' || p.numbering || /^heading|^title/i.test(p.styleName ?? '')) return false;
  const runs = runsOf(p).filter((r) => textOf(r).trim());
  return runs.length > 0 && (CODE_STYLE.test(p.styleName ?? '') || runs.every(isMono));
}

const asCode = (p, children = p.children) => ({ ...p, children, styleId: 'LessonCode', styleName: 'LessonCode' });

function markInlineCode(node) {
  if (node.type === 'run') return isMono(node) && textOf(node).trim() ? { ...node, styleId: 'LessonInlineCode', styleName: 'LessonInlineCode' } : node;
  return node.children ? { ...node, children: node.children.map(markInlineCode) } : node;
}

function markCode(node) {
  if (!node.children) return node;
  // Nhiều người đặt code trong bảng 1 ô để có khung → lấy phần bên trong ra
  const children = node.children.flatMap((child) => {
    const cells = child.type === 'table' ? child.children.flatMap((row) => row.children ?? []) : [];
    const solid = cells.length === 1 ? cells[0].children.filter((c) => textOf(c).trim()) : [];
    return solid.length && solid.every(isCodeParagraph) ? cells[0].children : [child];
  });
  const code = children.map(isCodeParagraph);
  const blank = children.map((c) => c.type === 'paragraph' && !textOf(c).trim());
  return {
    ...node,
    children: children.map((child, i) => {
      if (code[i]) return asCode(child);
      if (blank[i]) {
        let before = i; while (blank[before]) before -= 1;
        let after = i; while (blank[after]) after += 1;
        // Dòng trống nằm giữa hai dòng code thuộc về khối code
        if (code[before] && code[after]) return asCode(child, [{ type: 'run', children: [{ type: 'text', value: BLANK_LINE }] }]);
      }
      return child.type === 'paragraph' ? markInlineCode(child) : markCode(child);
    }),
  };
}

const STYLE_MAP = [
  "p[style-name='LessonCode'] => pre:separator('\n')",
  "r[style-name='LessonInlineCode'] => code",
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote > p:fresh",
];

/* ── HTML → Markdown ────────────────────────────────────────────── */
function guessLanguage(code) {
  if (/^\s*<[!a-z]/i.test(code)) return 'html';
  if (/^\s*[{[]/.test(code)) {
    try { JSON.parse(code); return 'json'; } catch { /* không phải JSON, thử tiếp */ }
  }
  if (/^\s*(npm|npx|yarn|pnpm|git|node|cd|mkdir|curl) /.test(code)) return 'bash';
  if (/\b(const|let|var|function|class|import|export|return|await)\b|=>|console\.|document\./.test(code)) return 'js';
  return '';
}

function codeOf(pre) {
  pre.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return pre.textContent
    .replaceAll(BLANK_LINE, '')
    .replace(/\u00A0/g, ' ')
    // Word tự đổi nháy thẳng thành nháy cong → code dán lại sẽ sai cú pháp
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/^\n+|\s+$/g, '');
}

export async function htmlToMarkdown(html) {
  const { default: TurndownService } = await import('turndown');
  // Tài liệu dựng bằng DOMParser không chạy script, không tải ảnh
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  body.querySelectorAll('a[href^="#"]').forEach((a) => a.replaceWith(...a.childNodes)); // mục lục, chú thích của Word

  const service = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' });
  const escape = service.escape.bind(service);
  // "<div>" viết trong câu phải là chữ, không phải thẻ HTML
  service.escape = (text) => escape(text).replace(/</g, '\\<');
  service.remove(['script', 'style']);
  service.addRule('codeBlock', {
    filter: 'pre',
    replacement: (_, node) => {
      const code = codeOf(node);
      const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
      return `\n\n${fence}${guessLanguage(code)}\n${code}\n${fence}\n\n`;
    },
  });
  service.addRule('listItem', {
    filter: 'li',
    replacement: (content, li) => {
      const list = li.parentNode;
      const mark = list.nodeName === 'OL' ? `${(Number(list.getAttribute('start')) || 1) + [...list.children].indexOf(li)}. ` : '- ';
      const text = content.trim().replace(/\n(?=[^\n])/g, `\n${' '.repeat(mark.length)}`);
      return `${mark}${text}${li.nextElementSibling ? '\n' : ''}`;
    },
  });
  service.addRule('strike', { filter: ['s', 'del'], replacement: (text) => (text.trim() ? `~~${text}~~` : text) });
  service.addRule('table', {
    filter: 'table',
    replacement: (_, table) => {
      // Ô Markdown chỉ có một dòng; ô gộp được chèn thêm ô trống để không lệch cột
      const rows = [...table.rows].map((row) => [...row.cells].flatMap((cell) => [
        [...(cell.children.length ? cell.childNodes : [cell])]
          .map((part) => service.turndown(part.nodeType === Node.TEXT_NODE ? escapeHtml(part.textContent) : part.outerHTML.replace(/^<(td|th)\b/, '<div').replace(/(td|th)>$/, 'div>')))
          .join(' ').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim(),
        ...Array(Math.max(0, cell.colSpan - 1)).fill(''),
      ])).filter((cells) => cells.length);
      if (!rows.length) return '';
      const width = Math.max(...rows.map((r) => r.length));
      const line = (cells) => `| ${[...cells, ...Array(width - cells.length).fill('')].join(' | ')} |`;
      return `\n\n${[line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n')}\n\n`;
    },
  });
  return service.turndown(body);
}

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** .docx → HTML (đã đánh dấu code, bỏ ảnh) + ghi chú. Dùng chung cho bài học và mẫu khóa học. */
export async function docxToHtml(file) {
  if (file.size > MAX_DOCX) throw new ImportError(`File Word quá lớn, tối đa ${MAX_DOCX / MB} MB. Hãy xóa bớt ảnh trong file rồi thử lại.`);
  const arrayBuffer = await file.arrayBuffer();
  const head = new Uint8Array(arrayBuffer.slice(0, 4));
  if (head[0] === 0xD0 && head[1] === 0xCF) throw new ImportError('Đây là file Word đời cũ (.doc) hoặc có đặt mật khẩu. Mở bằng Word, chọn "Lưu thành" .docx không mật khẩu rồi thử lại.');
  if (head[0] !== 0x50 || head[1] !== 0x4B) throw new ImportError('File không phải định dạng .docx.');

  const { default: mammoth } = await import('mammoth/mammoth.browser.min.js');
  let images = 0;
  let result;
  try {
    result = await mammoth.convertToHtml({ arrayBuffer }, {
      styleMap: STYLE_MAP,
      transformDocument: markCode,
      convertImage: () => { images += 1; return []; }, // ảnh nhúng sẽ thành chuỗi base64 rất dài, trang học không hiển thị
    });
  } catch (err) {
    throw new ImportError('Không đọc được file Word này. File có thể bị hỏng, hãy mở bằng Word rồi lưu lại.', { cause: err });
  }
  const notices = [];
  if (images) notices.push(`Đã bỏ ${images} ảnh: trang học chỉ hiển thị ảnh có link https. Bạn có thể đưa ảnh vào file PDF đính kèm.`);
  if (result.messages.some((m) => /oMath/i.test(m.message))) notices.push('File có công thức toán, phần đó không nhập được. Hãy gõ lại bằng chữ hoặc code.');
  return { html: result.value, notices };
}

async function readDocx(file) {
  const { html, notices } = await docxToHtml(file);
  return { markdown: await htmlToMarkdown(html), notices };
}

/* ── Markdown ───────────────────────────────────────────────────── */
async function readText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const utf16 = (bytes[0] === 0xFF && bytes[1] === 0xFE && 'utf-16le') || (bytes[0] === 0xFE && bytes[1] === 0xFF && 'utf-16be');
  try {
    return new TextDecoder(utf16 || 'utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ImportError('File không dùng bảng mã UTF-8 nên chữ tiếng Việt sẽ bị lỗi. Hãy lưu lại file dạng UTF-8 rồi thử lại.');
  }
}

/** Chạy fn cho từng dòng nằm NGOÀI khối code. */
function mapProse(md, fn) {
  let fence = null;
  return md.split('\n').map((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length).trim()) fence = null;
      return line;
    }
    if (mark) { fence = mark; return line; }
    return fn(line);
  }).join('\n');
}

async function readMarkdown(file, max = MAX_RESULT) {
  if (file.size > max) throw new ImportError(`File Markdown quá lớn, tối đa ${max / MB} MB.`);
  let markdown = (await readText(file)).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const notices = [];

  // Phần khai báo YAML ở đầu file (Obsidian, Hugo…) không phải nội dung bài
  let title = null;
  const meta = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(markdown);
  if (meta && /^[\w-]+\s*:/m.test(meta[1])) {
    title = /^title\s*:\s*(.+)$/m.exec(meta[1])?.[1].trim().replace(/^(["'])(.*)\1$/, '$2') || null;
    markdown = markdown.slice(meta[0].length);
  }

  // Mở đầu bằng thẻ HTML thì trang học sẽ coi CẢ bài là HTML → đổi riêng các khối đó sang Markdown
  let start = '';
  markdown = markdown.trimStart();
  while (looksLikeHtml(markdown)) {
    const end = markdown.search(/\n\s*\n/);
    const block = end === -1 ? markdown : markdown.slice(0, end);
    start += `${await htmlToMarkdown(block)}\n\n`;
    markdown = markdown.slice(block.length).trimStart();
  }
  markdown = start + markdown;

  let images = 0;
  markdown = mapProse(markdown, (line) => line.replace(/(`+)(?:(?!\1).)+\1|!\[[^\]]*\]\(\s*<?([^)\s>]*)[^)]*\)/g, (all, tick, src) => {
    if (tick || /^https?:\/\//i.test(src)) return all;
    images += 1;
    return '';
  }));
  if (images) notices.push(`Đã bỏ ${images} ảnh lưu trên máy: trang học chỉ hiển thị ảnh có link https.`);
  return { markdown, title, notices };
}

/* ── Dùng chung ─────────────────────────────────────────────────── */
/** Tiêu đề cấp 1 ở ngay đầu bài là tên bài học → tách riêng. */
function splitTitle(markdown) {
  const m = /^# +(.+?)(?: +#+)? *(?:\n|$)/.exec(markdown);
  if (!m) return { title: null, body: markdown };
  const title = m[1].replace(/\\([\\`*_[\]<>.#~-])/g, '$1').replace(/\*\*|`/g, '').trim();
  return { title, body: markdown.slice(m[0].length).trim() };
}

/**
 * Đọc file giảng viên chọn. Trả về { markdown, body, title, notices }:
 * markdown = toàn bộ nội dung, body = nội dung không kèm tiêu đề đầu bài (dùng khi title thành tên bài học).
 */
export async function importLessonFile(file) {
  const ext = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase();
  let result;
  if (ext === 'docx') result = await readDocx(file);
  else if (ext === 'md' || ext === 'markdown') result = await readMarkdown(file);
  else if (ext === 'doc') throw new ImportError('Chưa đọc được file .doc. Mở bằng Word, chọn "Lưu thành" .docx rồi thử lại.');
  else throw new ImportError('Chỉ nhập được file .docx hoặc .md.');

  const markdown = result.markdown.trim();
  if (!markdown) throw new ImportError('File không có nội dung chữ nào để nhập.');
  if (new Blob([markdown]).size > MAX_RESULT) throw new ImportError('Nội dung quá dài cho một bài học (tối đa 1 MB chữ). Hãy chia thành nhiều bài.');
  const { title, body } = splitTitle(markdown);
  if (!body) return { markdown, body: markdown, title: null, notices: result.notices }; // file chỉ có một dòng tiêu đề
  return { markdown, body, title: (title ?? result.title)?.slice(0, 255) || null, notices: result.notices };
}

/**
 * Cả file → Markdown, không tách tiêu đề, giới hạn lớn hơn một bài học. Dùng cho file mẫu khóa học (lib/course-template.js).
 * @returns {Promise<{ markdown: string, notices: string[] }>}
 */
export async function fileToMarkdown(file, { maxBytes = 5 * MB } = {}) {
  const ext = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase();
  let result;
  if (ext === 'docx') result = await readDocx(file);
  else if (ext === 'md' || ext === 'markdown' || ext === 'txt') result = await readMarkdown(file, maxBytes);
  else if (ext === 'doc') throw new ImportError('Chưa đọc được file .doc. Mở bằng Word, chọn "Lưu thành" .docx rồi thử lại.');
  else throw new ImportError('Chỉ đọc được file .docx, .md hoặc .txt.');
  const markdown = result.markdown.trim();
  if (!markdown) throw new ImportError('File không có nội dung chữ nào.');
  if (new Blob([markdown]).size > maxBytes) throw new ImportError(`Nội dung quá dài, tối đa ${maxBytes / MB} MB chữ.`);
  return { markdown, notices: result.notices };
}
