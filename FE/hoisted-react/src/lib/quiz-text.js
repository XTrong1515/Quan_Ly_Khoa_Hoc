/*
 * Đọc bộ câu hỏi trắc nghiệm giảng viên soạn sẵn → [{ question, type, options: [{ text, isCorrect }], errors: [] }].
 * Thuần JS (không DOM) để dùng chung cho nhập quiz và đọc mẫu khóa học (lib/course-template.js).
 *
 * Văn bản (Word / .txt / .md), các kiểu giáo viên hay soạn:
 *   Câu 1: Nội dung câu hỏi           (hoặc "1. …", "Question 1: …", "? …" / "?? …" = nhiều đáp án)
 *   A. Đáp án                          (A) / a. / A: …;  "*B." hoặc "B. … *" hoặc chữ in đậm = đáp án đúng)
 *   + Đáp án đúng / - Đáp án sai       (cú pháp file .course)
 *   Đáp án: B                          (hoặc "Đáp án: A, C" → câu nhiều đáp án)
 *   ĐÁP ÁN  1.B  2.C  3.A, D           (bảng đáp án cuối file, theo số câu)
 * Bảng (Excel / CSV): hàng tiêu đề có "Câu hỏi", các cột A, B, C… (hoặc "Đáp án A", "Phương án 1"),
 *   "Đáp án đúng" (chữ cái, số thứ tự hoặc nguyên văn đáp án), "Loại" (tùy chọn).
 */

export const MAX_OPTIONS = 10;
const LETTERS = 'ABCDEFGHIJ';

const QUESTION = /^\s*(?:(?:câu(?:\s+hỏi)?|cau(?:\s+hoi)?|question|q)\s*(\d+)\s*[:.)\-–]?\s*|(\d+)\s*[.)]\s+|(\?\??)\s+)(.+)$/i;
const QUESTION_BARE = /^\s*(?:câu|cau|question)\s*(\d+)\s*[:.)\-–]?\s*$/i; // "Câu 1:" một mình, nội dung ở dòng sau
const OPTION = /^\s*(\*)?\s*\(?([A-Ja-j])\s*[.):]\s*(.*?)\s*(\*)?\s*$/;
const SIGN_OPTION = /^\s*([+-])\s+(.+)$/;
const ANSWER = /^\s*(?:đáp\s*án(?:\s*đúng)?|dap\s*an(?:\s*dung)?|answer|key|đa)\s*[:：=]\s*(.+)$/i;
const KEY_HEADER = /^\s*(?:bảng\s+)?(?:đáp\s*án|dap\s*an|answer\s*key|answers)\s*[:：]?\s*$/i;
const KEY_PAIR = /(\d+)\s*[.\-:)–]?\s*([A-J](?:\s*[,&+]\s*[A-J])*)(?![A-Za-zÀ-ỹ])/g;
const MULTI_HINT = /\((?:chọn\s+)?(?:nhiều|các)\s+đáp\s+án(?:\s+đúng)?\)|\(chọn\s+\d+\s+đáp\s+án\)/i;

/** "A, C" / "A và C" / "AC" → [0, 2]; null nếu không phải danh sách chữ cái. */
export function lettersToIndexes(raw) {
  const s = String(raw).trim().toUpperCase().replace(/\s*(?:VÀ|AND|&|\+|;|\/)\s*/g, ',');
  if (!/^[A-J](?:\s*,?\s*[A-J])*\.?$/.test(s)) return null;
  return [...new Set(s.replace(/[^A-J]/g, '').split('').map((c) => LETTERS.indexOf(c)))];
}

function newQuestion(text, { number = null, multiple = false, line } = {}) {
  return { number, text: text.trim(), multiple, options: [], answer: null, line, fence: false };
}

/** Kiểm tra một câu đã dựng xong → { question, type, options, errors }. */
function finish(raw) {
  const errors = [];
  let options = raw.options.map((o) => ({ text: o.text.trim(), isCorrect: o.correct }));
  if (raw.answer) {
    const bad = raw.answer.filter((i) => i >= options.length);
    if (bad.length) errors.push(`Đáp án đúng ghi "${bad.map((i) => LETTERS[i]).join(', ')}" nhưng câu chỉ có ${options.length} đáp án`);
    options = options.map((o, i) => ({ ...o, isCorrect: raw.answer.includes(i) }));
  }
  const question = raw.text.replace(MULTI_HINT, '').trim();
  const correct = options.filter((o) => o.isCorrect).length;
  const type = raw.multiple || correct > 1 ? 'multiple' : 'single';
  errors.push(...questionErrors({ question, type, options }));
  return { question, type, options, errors, line: raw.line };
}

/** Lỗi của một câu (cùng luật với máy chủ: quizController.importError). */
export function questionErrors({ question, type, options }) {
  const errors = [];
  const correct = options.filter((o) => o.isCorrect).length;
  if (!question.trim()) errors.push('Chưa có nội dung câu hỏi');
  if (options.length < 2) errors.push(options.length ? 'Chỉ có 1 đáp án, cần ít nhất 2' : 'Chưa có đáp án nào');
  if (options.length > MAX_OPTIONS) errors.push(`Có ${options.length} đáp án, tối đa ${MAX_OPTIONS}`);
  if (options.some((o) => !o.text.trim())) errors.push('Có đáp án để trống');
  if (options.length >= 2 && !correct && !errors.length) errors.push('Chưa đánh dấu đáp án đúng');
  if (type === 'single' && correct > 1) errors.push('Câu một đáp án nhưng có nhiều đáp án đúng');
  const texts = options.map((o) => o.text.trim().toLowerCase()).filter(Boolean);
  if (new Set(texts).size < texts.length) errors.push('Có hai đáp án giống nhau');
  return errors;
}

/** Văn bản → danh sách câu hỏi (đã kiểm tra) + ghi chú. */
export function parseQuizText(input) {
  const lines = String(input).replace(/\r\n?/g, '\n').replace(/\u00A0/g, ' ').split('\n');
  const raws = [];
  const notices = [];
  const key = new Map();
  let cur = null;
  let inKey = false;
  let fence = null;
  let ignored = 0;

  const appendText = (text) => {
    if (!cur) { if (text.trim()) ignored += 1; return; }
    const last = cur.options.at(-1);
    if (last && !fence) last.text = `${last.text} ${text.trim()}`.trim();
    else cur.text = cur.text ? `${cur.text}\n${text}` : text;
  };

  lines.forEach((line, i) => {
    const lineNo = i + 1;
    // Khối code nằm trong nội dung câu hỏi (câu hỏi hiển thị bằng Markdown)
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence || mark) {
      if (cur && !cur.options.length) cur.text = cur.text ? `${cur.text}\n${line}` : line;
      else if (line.trim()) ignored += 1;
      if (fence && mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      else if (!fence && mark) fence = mark;
      return;
    }
    if (!line.trim()) return;

    if (KEY_HEADER.test(line)) { inKey = true; return; }
    const pairs = [...line.matchAll(KEY_PAIR)];
    const pairText = pairs.map((m) => m[0]).join('');
    // Dòng chỉ gồm các cặp "số-chữ" (≥ 2 cặp, hoặc đang ở phần bảng đáp án) → bảng đáp án
    if (pairs.length && (inKey || pairs.length >= 2) && line.replace(/[\s|,;]/g, '').length <= pairText.replace(/[\s|,;]/g, '').length + 2) {
      for (const m of pairs) key.set(Number(m[1]), lettersToIndexes(m[2]));
      return;
    }
    const answerLine = ANSWER.exec(line);
    if (answerLine) {
      const idx = lettersToIndexes(answerLine[1].replace(/[.\s]+$/, ''));
      if (cur && idx) { cur.answer = idx; return; }
      if (cur && cur.options.length) {
        // "Đáp án: <nguyên văn đáp án>"
        const at = cur.options.findIndex((o) => o.text.toLowerCase() === answerLine[1].trim().toLowerCase());
        if (at >= 0) { cur.answer = [at]; return; }
      }
      if (inKey) return;
    }
    inKey = false;

    const bare = QUESTION_BARE.exec(line);
    if (bare) { cur = newQuestion('', { number: Number(bare[1]), line: lineNo }); raws.push(cur); return; }

    const opt = OPTION.exec(line);
    const optionIndex = opt ? LETTERS.indexOf(opt[2].toUpperCase()) : -1;
    // "A. …" chỉ là đáp án khi đúng thứ tự (A rồi B…), tránh nhầm câu bắt đầu bằng "A. Lincoln"
    if (cur && opt && optionIndex === cur.options.length && opt[3]) {
      cur.options.push({ text: opt[3], correct: Boolean(opt[1] || opt[4]) });
      return;
    }
    const sign = SIGN_OPTION.exec(line);
    if (cur && sign && (cur.options.length || cur.text)) {
      cur.options.push({ text: sign[2], correct: sign[1] === '+' });
      return;
    }

    const q = QUESTION.exec(line);
    if (q && (q[1] || q[3] || !cur || cur.options.length)) {
      cur = newQuestion(q[4], { number: Number(q[1] || q[2]) || null, multiple: q[3] === '??' || MULTI_HINT.test(q[4]), line: lineNo });
      raws.push(cur);
      return;
    }
    appendText(line);
    if (cur && MULTI_HINT.test(line)) cur.multiple = true;
  });

  if (key.size) {
    let used = 0;
    raws.forEach((r, i) => {
      const idx = key.get(r.number ?? i + 1);
      if (idx) { r.answer = idx; used += 1; }
    });
    notices.push(`Đã lấy đáp án đúng cho ${used} câu từ bảng đáp án.`);
  }
  if (ignored) notices.push(`Bỏ qua ${ignored} dòng không thuộc câu hỏi nào (thường là tiêu đề, hướng dẫn ở đầu file).`);
  return { questions: raws.map(finish), notices };
}

/* ── Bảng (Excel / CSV) ─────────────────────────────────────────── */

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();

function headerRole(cell) {
  const h = fold(cell);
  if (!h) return null;
  if (/^(cau hoi|noi dung( cau hoi)?|question)$/.test(h)) return { role: 'question' };
  if (/^(loai|kieu|type)( cau)?$/.test(h)) return { role: 'type' };
  if (/^(dap an dung|dap an|answer|correct|key|da)$/.test(h)) return { role: 'answer' };
  const opt = /^(?:(?:dap an|phuong an|lua chon|option|choice)\s*)?([a-j]|\d{1,2})$/.exec(h);
  if (opt) {
    const n = /\d/.test(opt[1]) ? Number(opt[1]) - 1 : LETTERS.indexOf(opt[1].toUpperCase());
    if (n >= 0 && n < MAX_OPTIONS) return { role: 'option', index: n };
  }
  if (/^(stt|so thu tu|#|no)$/.test(h)) return { role: 'skip' };
  return null;
}

/** Hàng bảng (mảng mảng ô) → danh sách câu hỏi. */
export function parseQuizRows(rows) {
  const cells = rows.map((r) => (r ?? []).map((c) => (c == null ? '' : String(c).trim())));
  const headerAt = cells.findIndex((r) => r.some((c) => headerRole(c)?.role === 'question'));
  if (headerAt < 0) {
    return {
      questions: [],
      notices: [],
      error: 'Không thấy hàng tiêu đề có cột "Câu hỏi". Hãy dùng file mẫu: Câu hỏi | Loại | A | B | C | D | Đáp án đúng.',
    };
  }
  const roles = cells[headerAt].map(headerRole);
  const col = (role) => roles.findIndex((r) => r?.role === role);
  const optionCols = roles.map((r, i) => (r?.role === 'option' ? [r.index, i] : null)).filter(Boolean).sort((a, b) => a[0] - b[0]);
  if (optionCols.length < 2) return { questions: [], notices: [], error: 'Bảng cần ít nhất 2 cột đáp án (A, B…).' };
  const qCol = col('question'); const aCol = col('answer'); const tCol = col('type');

  const questions = [];
  cells.slice(headerAt + 1).forEach((row, i) => {
    if (!row.some(Boolean)) return;
    const options = optionCols.map(([, c]) => row[c] ?? '');
    while (options.length && !options.at(-1)) options.pop(); // cột E, F để trống
    const raw = newQuestion(row[qCol] ?? '', { line: headerAt + i + 2 });
    raw.options = options.map((text) => ({ text, correct: false }));
    const type = fold(row[tCol]);
    raw.multiple = /nhieu|multi|^n$|^2$/.test(type);
    const ans = row[aCol] ?? '';
    let idx = lettersToIndexes(ans);
    if (!idx && /^\d+(\s*[,;]\s*\d+)*$/.test(ans)) idx = ans.split(/[,;]/).map((n) => Number(n) - 1);
    if (!idx && ans) {
      const at = options.findIndex((o) => fold(o) === fold(ans));
      if (at >= 0) idx = [at];
    }
    raw.answer = idx;
    const q = finish(raw);
    if (ans && !idx) q.errors.push(`Không hiểu ô đáp án đúng "${ans}" (ghi chữ cái như B hoặc A, C)`);
    else if (!ans) q.errors = q.errors.filter((e) => e !== 'Chưa đánh dấu đáp án đúng').concat('Ô "Đáp án đúng" đang trống');
    questions.push(q);
  });
  return { questions, notices: [] };
}

/** CSV (tự nhận dấu phân cách , ; hoặc tab — Excel tiếng Việt lưu bằng dấu ;). */
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  const firstLine = src.slice(0, src.indexOf('\n') >>> 0);
  const delim = ['\t', ';', ','].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [[]];
  let field = ''; let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i += 1; } else if (ch === '"') quoted = false; else field += ch;
    } else if (ch === '"' && !field) quoted = true;
    else if (ch === delim) { rows.at(-1).push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      rows.at(-1).push(field); field = ''; rows.push([]);
    } else field += ch;
  }
  rows.at(-1).push(field);
  return rows;
}
