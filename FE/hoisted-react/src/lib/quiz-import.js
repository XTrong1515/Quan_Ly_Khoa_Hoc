import { parseQuizText, parseQuizRows, parseCsv } from '@/lib/quiz-text';

/*
 * Nhập bộ câu hỏi quiz từ file giảng viên đã có sẵn (Word, Excel, CSV, văn bản).
 * File được đọc NGAY TRÊN TRÌNH DUYỆT, không gửi lên máy chủ: giảng viên xem trước, sửa, rồi mới lưu cả bộ
 * qua POST {apiBase}/lessons/:id/quiz/import (máy chủ kiểm tra lại từng câu).
 * Thư viện đọc Word / Excel chỉ tải khi người dùng chọn đúng loại file đó.
 */

const MB = 1024 * 1024;
export const QUIZ_IMPORT_ACCEPT = '.docx,.xlsx,.csv,.txt,.md';
export const QUIZ_TEMPLATES = [
  { href: '/templates/mau-quiz.xlsx', label: 'Mẫu Excel' },
  { href: '/templates/mau-quiz.docx', label: 'Mẫu Word' },
];

export class QuizImportError extends Error {}

/** UTF-8 trước; CSV do Excel tiếng Việt lưu thường là bảng mã Windows-1258. */
export async function readTextFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const utf16 = (bytes[0] === 0xFF && bytes[1] === 0xFE && 'utf-16le') || (bytes[0] === 0xFE && bytes[1] === 0xFF && 'utf-16be');
  try {
    return new TextDecoder(utf16 || 'utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1258').decode(bytes);
  }
}

/* ── Word ───────────────────────────────────────────────────────── */
const OPTION_HEAD = /^\s*\*?\s*\(?([A-Ja-j])\s*[.):]\s*/;
const LETTERS = 'ABCDEFGHIJ';
const squash = (s) => s.replace(/\s+/g, '');
const looksLikeQuestion = (t) => /[?:]\s*$/.test(t) || /^\s*(câu|question)\s*\d+/i.test(t);

/** Chữ được in đậm / gạch chân phủ hết phần nội dung đáp án → giáo viên đánh dấu đáp án đúng bằng định dạng. */
function emphasised(el, text) {
  const body = squash(text.replace(OPTION_HEAD, ''));
  const marked = squash([...el.querySelectorAll('strong, b, u')].map((n) => n.textContent).join(''));
  return Boolean(body) && marked.includes(body);
}

const ownText = (li) => [...li.childNodes].filter((n) => !/^(OL|UL)$/.test(n.nodeName)).map((n) => n.textContent).join('').trim();

/** Bảng đáp án nằm ngang: một hàng là số câu, hàng dưới là chữ cái. */
function tableKey(rows) {
  const pairs = [];
  for (let r = 0; r + 1 < rows.length; r += 1) {
    rows[r].forEach((cell, c) => {
      const n = /^\d+$/.test(cell) ? cell : null;
      const a = rows[r + 1][c];
      if (n && /^[A-J](\s*,\s*[A-J])*$/i.test(a ?? '')) pairs.push(`${n}.${a.toUpperCase()}`);
    });
  }
  return pairs;
}

/** HTML từ mammoth → các dòng văn bản theo cú pháp của parseQuizText. */
export function docxLines(body) {
  const out = []; // { text, option?: true, marked?: boolean }
  const tables = [];
  let questionNo = 0;
  const pushQuestion = (text) => { questionNo += 1; out.push({ text: /^\s*(câu|question)\s*\d+/i.test(text) ? text : `Câu ${questionNo}: ${text}` }); };
  const pushOption = (text, i, marked) => {
    const m = OPTION_HEAD.exec(text);
    out.push({ text: m ? text : `${LETTERS[i] ?? 'J'}. ${text}`, option: true, marked });
  };

  const walkList = (list, depth, afterQuestion) => {
    [...list.children].filter((li) => li.nodeName === 'LI').forEach((li, i) => {
      const text = ownText(li);
      const nested = li.querySelector(':scope > ol, :scope > ul');
      if (depth > 0 || (afterQuestion && !nested)) pushOption(text, i, emphasised(li, text));
      else pushQuestion(text);
      if (nested) walkList(nested, depth + 1, true);
    });
  };

  for (const el of body.children) {
    if (el.nodeName === 'OL' || el.nodeName === 'UL') {
      const prev = out.at(-1);
      walkList(el, 0, Boolean(prev && !prev.option && looksLikeQuestion(prev.text)));
    } else if (el.nodeName === 'TABLE') {
      const rows = [...el.rows].map((row) => [...row.cells].map((c) => c.textContent.trim()));
      const key = tableKey(rows);
      if (key.length) out.push({ text: 'ĐÁP ÁN' }, { text: key.join(' ') });
      else tables.push(rows);
    } else {
      const text = el.textContent.trim();
      if (!text) continue;
      if (OPTION_HEAD.test(text)) out.push({ text, option: true, marked: emphasised(el, text) });
      else out.push({ text });
    }
  }

  // Cả nhóm đáp án đều đậm = định dạng chung của đề, không phải đánh dấu đáp án đúng
  for (let i = 0; i < out.length;) {
    let j = i;
    while (j < out.length && out[j].option) j += 1;
    const group = out.slice(i, j);
    if (group.length && group.every((o) => o.marked)) group.forEach((o) => { o.marked = false; });
    i = j > i ? j : i + 1;
  }
  return {
    text: out.map((o) => (o.marked && !/^\s*\*/.test(o.text) ? `*${o.text}` : o.text)).join('\n'),
    tables,
  };
}

async function readDocx(file) {
  if (file.size > 20 * MB) throw new QuizImportError('File Word quá lớn, tối đa 20 MB.');
  const arrayBuffer = await file.arrayBuffer();
  const head = new Uint8Array(arrayBuffer.slice(0, 2));
  if (head[0] === 0xD0 && head[1] === 0xCF) throw new QuizImportError('Đây là file Word đời cũ (.doc). Mở bằng Word, chọn "Lưu thành" .docx rồi thử lại.');
  if (head[0] !== 0x50 || head[1] !== 0x4B) throw new QuizImportError('File không phải định dạng .docx.');
  const { default: mammoth } = await import('mammoth/mammoth.browser.min.js');
  let html;
  try {
    ({ value: html } = await mammoth.convertToHtml({ arrayBuffer }, { styleMap: ['u => u'], convertImage: () => [] }));
  } catch (err) {
    throw new QuizImportError('Không đọc được file Word này. File có thể bị hỏng, hãy mở bằng Word rồi lưu lại.', { cause: err });
  }
  // DOMParser không chạy script, không tải ảnh
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const { text, tables } = docxLines(body);
  // Câu hỏi soạn thành bảng trong Word (giống file Excel mẫu)
  const table = tables.find((rows) => !parseQuizRows(rows).error);
  const fromText = parseQuizText(text);
  if (table && fromText.questions.length === 0) return parseQuizRows(table);
  return fromText;
}

/* ── Excel ──────────────────────────────────────────────────────── */
async function readXlsx(file) {
  if (file.size > 10 * MB) throw new QuizImportError('File Excel quá lớn, tối đa 10 MB.');
  const { readSheet } = await import('read-excel-file/browser');
  let rows;
  try {
    rows = await readSheet(file);
  } catch (err) {
    throw new QuizImportError('Không đọc được file Excel này. Hãy lưu lại dạng .xlsx (Excel Workbook) rồi thử lại.', { cause: err });
  }
  return parseQuizRows(rows);
}

/**
 * @returns {Promise<{ questions: { question, type, options, errors: string[], line }[], notices: string[] }>}
 * @throws {QuizImportError} thông báo viết sẵn cho người dùng
 */
export async function importQuizFile(file) {
  const ext = file.name.toLowerCase().split('.').pop();
  let result;
  if (ext === 'docx') result = await readDocx(file);
  else if (ext === 'xlsx') result = await readXlsx(file);
  else if (ext === 'xls') throw new QuizImportError('File Excel đời cũ (.xls). Mở bằng Excel, chọn "Lưu thành" .xlsx rồi thử lại.');
  else if (['csv', 'txt', 'md'].includes(ext)) {
    if (file.size > 2 * MB) throw new QuizImportError('File quá lớn, tối đa 2 MB.');
    const text = await readTextFile(file);
    result = ext === 'csv' ? parseQuizRows(parseCsv(text)) : parseQuizText(text);
  } else {
    throw new QuizImportError('Chỉ nhận file Word (.docx), Excel (.xlsx), CSV hoặc văn bản (.txt, .md).');
  }
  if (result.error) throw new QuizImportError(result.error);
  if (!result.questions.length) {
    throw new QuizImportError('Không tìm thấy câu hỏi nào. Mỗi câu bắt đầu bằng "Câu 1:", đáp án bắt đầu bằng "A.", "B."… — xem file mẫu.');
  }
  return result;
}
