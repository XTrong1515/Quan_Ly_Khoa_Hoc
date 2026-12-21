import { parseQuizText, questionErrors } from './quiz-text.js';

/*
 * MẪU CHUẨN của một khóa học — "hợp đồng" chung giữa giảng viên, AI và hệ thống.
 *
 *   # Tên khóa học                         (Tiêu đề 1 trong Word)
 *   Mô tả ngắn: …                           Trình độ: Cơ bản | Trung cấp | Nâng cao      Giá: 0
 *   (các đoạn tiếp theo, trước chương đầu tiên = mô tả chi tiết)
 *   ## Chương 1: …                          (Tiêu đề 2, hoặc đoạn bắt đầu bằng "Chương 1:")
 *   ### Bài 1: …                            (Tiêu đề 3, hoặc đoạn bắt đầu bằng "Bài 1:")
 *   (nội dung bài, Markdown)
 *   #### Quiz                               (tùy chọn; "Điểm đạt: 70", rồi câu hỏi theo cú pháp lib/quiz-text.js)
 *
 * Giảng viên soạn đúng mẫu → readTemplate() đọc thẳng, KHÔNG gọi AI, lần nào cũng ra cùng một kết quả.
 * PDF tự do → AI chia bài (services/ai/course-planner.js), và kết quả AI được chấm bằng CÙNG bộ luật checkCourse().
 * File này thuần JS (không DOM): phần đọc Word nằm ở lib/course-template-file.js.
 */

export const LIMITS = { sections: 40, lessons: 150, title: 255, short: 500, description: 20_000 }; // khớp coursePdfController
export const SHORT_LESSON_CHARS = 300;
export const MIN_PAID_PRICE = 5000;
export const COURSE_TEMPLATES = [
  { href: '/templates/mau-khoa-hoc.docx', label: 'Mẫu Word' },
  { href: '/templates/mau-khoa-hoc.md', label: 'Mẫu Markdown' },
];

const LEVEL_WORDS = [
  ['BEGINNER', /^(cơ bản|co ban|cơ sở|mới bắt đầu|beginner|basic)$/i],
  ['INTERMEDIATE', /^(trung cấp|trung cap|trung bình|intermediate)$/i],
  ['ADVANCED', /^(nâng cao|nang cao|chuyên sâu|advanced)$/i],
];
const META = /^\s*(?:\*\*)?\s*(mô tả ngắn|mo ta ngan|tóm tắt|trình độ|trinh do|cấp độ|level|giá|gia|học phí|price)\s*(?:\*\*)?\s*[:：]\s*(?:\*\*)?\s*(.*?)\s*$/i;
const CHAPTER = /^(?:chương|chuong|phần|phan|chapter|part)\s+[\dIVXLC]+\s*[:.\-–]?\s*/i;
const LESSON = /^(?:bài|bai|lesson)\s+\d+(?:\.\d+)?\s*[:.\-–]?\s*/i;
const QUIZ = /^(?:quiz|trắc nghiệm|trac nghiem|câu hỏi ôn tập|cau hoi on tap|kiểm tra|bài kiểm tra)\b\s*[:.\-–]?\s*$/i;
const GUIDE = /^\[\s*hướng dẫn/i;
const PASS = /^\s*(?:điểm đạt|diem dat|pass(?:\s*score)?)\s*[:：]\s*(\d{1,3})\s*%?\s*$/i;

const plain = (s) => String(s).replace(/\\([\\`*_{}[\]()#+\-.!~<>|])/g, '$1').replace(/\*\*|__/g, '').trim();

export function parseLevel(raw) {
  const s = plain(raw).toLowerCase();
  return LEVEL_WORDS.find(([, re]) => re.test(s))?.[0] ?? null;
}

/** "199.000đ" / "199,000 VND" / "Miễn phí" → số; null nếu không hiểu. */
export function parsePrice(raw) {
  const s = plain(raw).toLowerCase();
  if (/miễn phí|mien phi|free/.test(s)) return 0;
  const digits = s.replace(/[.,\s]/g, '').match(/^(\d+)(?:đ|d|vnd|vnđ)?$/);
  return digits ? Number(digits[1]) : null;
}

/**
 * Dãy khối của tài liệu → bản nháp khóa học.
 * Khối: { kind: 'heading', level, text } | { kind: 'text', text, value } — `value` là phần gốc (Markdown hoặc phần tử DOM),
 * `render.content(values)` → Markdown nội dung bài, `render.quiz(values)` → văn bản quiz.
 * @returns {{ draft, problems: string[], notices: string[] }}
 */
export function segmentCourse(blocks, render) {
  const draft = { title: '', shortDescription: '', description: '', level: 'BEGINNER', price: 0, sections: [], skipped: [], source: 'template' };
  const problems = [];
  const notices = [];
  const descParts = [];
  let section = null; let lesson = null; let target = 'intro'; let seenTitle = false;

  const flushLesson = () => {
    if (!lesson) return;
    lesson.content = render.content(lesson.contentParts).trim();
    if (lesson.quizParts.length) {
      const text = render.quiz(lesson.quizParts);
      const passLine = text.split('\n').map((l) => PASS.exec(l)).find(Boolean);
      const parsed = parseQuizText(text.split('\n').filter((l) => !PASS.test(l)).join('\n'));
      if (parsed.questions.length) {
        lesson.quiz = { passScore: passLine ? Math.min(100, Math.max(1, Number(passLine[1]))) : 70, questions: parsed.questions };
      } else {
        notices.push(`Bài "${lesson.title}": phần Quiz không có câu hỏi nào đọc được nên bị bỏ qua.`);
      }
    }
    delete lesson.contentParts; delete lesson.quizParts;
    section.lessons.push(lesson);
    lesson = null;
  };
  const openSection = (title) => {
    flushLesson();
    section = { title: plain(title).replace(CHAPTER, '').trim() || plain(title), lessons: [] };
    draft.sections.push(section);
    target = 'section';
  };
  const openLesson = (title) => {
    flushLesson();
    if (!section) openSection('Nội dung khóa học');
    lesson = { title: plain(title).replace(LESSON, '').trim() || plain(title), contentParts: [], quizParts: [] };
    target = 'lesson';
  };

  for (const b of blocks) {
    const text = plain(b.text);
    if (GUIDE.test(text)) continue; // dòng hướng dẫn trong file mẫu
    if (b.kind === 'heading' && b.level === 1 && !seenTitle && !section) { draft.title = text; seenTitle = true; continue; }
    if ((b.kind === 'heading' && b.level === 2) || (b.kind !== 'heading' && CHAPTER.test(text) && text.length < 200)
      || (b.kind === 'heading' && b.level <= 3 && CHAPTER.test(text))) { openSection(b.text); continue; }
    if ((b.kind === 'heading' && b.level === 3) || (b.kind !== 'heading' && LESSON.test(text) && text.length < 200)
      || (b.kind === 'heading' && LESSON.test(text))) { openLesson(b.text); continue; }
    if (lesson && QUIZ.test(text) && (b.kind === 'heading' || text.length < 40)) { target = 'quiz'; continue; }

    if (target === 'intro') {
      const meta = META.exec(text);
      if (meta) {
        const key = meta[1].toLowerCase();
        if (/mô tả|mo ta|tóm tắt/.test(key)) draft.shortDescription = meta[2];
        else if (/giá|gia|học phí|price/.test(key)) {
          const price = parsePrice(meta[2]);
          if (price === null) problems.push(`Không hiểu giá "${meta[2]}" — ghi số tiền như 199000, hoặc "Miễn phí".`);
          else draft.price = price;
        } else {
          const level = parseLevel(meta[2]);
          if (level) draft.level = level;
          else problems.push(`Không hiểu trình độ "${meta[2]}" — ghi Cơ bản, Trung cấp hoặc Nâng cao.`);
        }
      } else if (!seenTitle && b.kind === 'heading') { draft.title = text; seenTitle = true; }
      else descParts.push(b.value);
    } else if (target === 'lesson') lesson.contentParts.push(b.value);
    else if (target === 'quiz') lesson.quizParts.push(b.value);
    else if (target === 'section' && text) notices.push(`Đoạn "${text.slice(0, 60)}" nằm giữa tên chương và bài đầu tiên nên không thuộc bài nào, đã bỏ qua.`);
  }
  flushLesson();
  draft.description = render.content(descParts).trim();
  draft.sections = draft.sections.filter((s) => s.lessons.length || s.title);
  return { draft, problems, notices };
}

/** Markdown → các khối (giữ nguyên khối code: dấu # trong code không phải tiêu đề). */
export function markdownBlocks(markdown) {
  const blocks = [];
  let fence = null;
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      blocks.push({ kind: 'text', text: '', value: line });
      continue;
    }
    if (mark) { fence = mark; blocks.push({ kind: 'text', text: '', value: line }); continue; }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) blocks.push({ kind: 'heading', level: h[1].length, text: h[2], value: line });
    else blocks.push({ kind: 'text', text: line, value: line });
  }
  return blocks;
}

export const markdownRender = {
  content: (lines) => lines.join('\n').replace(/\n{3,}/g, '\n\n'),
  quiz: (lines) => lines.join('\n'),
};

/** Đọc mẫu khóa học dạng Markdown (đã kiểm tra là đúng mẫu hay chưa). */
export function readTemplateMarkdown(markdown) {
  return finishTemplate(segmentCourse(markdownBlocks(markdown.replace(/<!--[\s\S]*?-->/g, '')), markdownRender));
}

/** File có đúng là soạn theo mẫu không: cần tên khóa và ít nhất một bài nằm trong chương. */
export function finishTemplate({ draft, problems, notices }) {
  const lessons = draft.sections.flatMap((s) => s.lessons);
  const missing = [];
  if (!draft.title) missing.push('dòng tên khóa học ở đầu file (Tiêu đề 1 hoặc "# Tên khóa")');
  if (!lessons.length) missing.push('ít nhất một bài học ("### Bài 1: …" hoặc Tiêu đề 3 trong Word)');
  return { draft, problems, notices, isTemplate: missing.length === 0, missing };
}

/* ── Luật của mẫu: chấm bản nháp (do giảng viên soạn hay do AI chia) ── */

const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

/**
 * @param course { title, shortDescription, description, level, price, sections: [{ title, lessons: [{ title, content, quiz? }] }] }
 * @returns {{ id, label, status: 'ok'|'warn'|'error', detail?: string }[]} — có 'error' thì không tạo khóa được
 */
export function checkCourse(course) {
  const out = [];
  const add = (id, label, status, detail) => out.push({ id, label, status, detail });
  const sections = course.sections ?? [];
  const lessons = sections.flatMap((s) => s.lessons);
  const names = (list, n = 3) => `${list.slice(0, n).map((l) => `"${l.title || 'chưa có tên'}"`).join(', ')}${list.length > n ? ` và ${list.length - n} bài khác` : ''}`;

  const title = (course.title ?? '').trim();
  add('title', 'Có tên khóa học', !title || title.length > LIMITS.title ? 'error' : 'ok', title.length > LIMITS.title ? `Tối đa ${LIMITS.title} ký tự` : undefined);

  const short = (course.shortDescription ?? '').trim();
  if (short.length > LIMITS.short) add('short', 'Mô tả ngắn', 'error', `Tối đa ${LIMITS.short} ký tự (đang có ${short.length})`);
  else add('short', 'Có mô tả ngắn', short.length >= 20 ? 'ok' : 'warn', short.length >= 20 ? undefined : 'Một hai câu giới thiệu hiện trên thẻ khóa học');

  const desc = (course.description ?? '').trim();
  if (desc.length > LIMITS.description) add('description', 'Mô tả chi tiết', 'error', `Tối đa ${LIMITS.description.toLocaleString('vi-VN')} ký tự`);
  else add('description', 'Có mô tả chi tiết', desc.length >= 100 ? 'ok' : 'warn', desc.length >= 100 ? undefined : 'Nên viết khóa học dành cho ai, học xong làm được gì');

  add('level', 'Trình độ hợp lệ', LEVELS.includes(course.level) ? 'ok' : 'error');
  const price = Number(course.price);
  const priceOk = Number.isFinite(price) && price >= 0 && (price === 0 || price >= MIN_PAID_PRICE);
  add('price', 'Giá hợp lệ', priceOk ? 'ok' : 'error', priceOk ? undefined : `0đ (miễn phí) hoặc từ ${MIN_PAID_PRICE.toLocaleString('vi-VN')}đ`);

  if (!lessons.length) add('lessons', 'Có ít nhất 1 bài học', 'error');
  else if (sections.length > LIMITS.sections || lessons.length > LIMITS.lessons) {
    add('lessons', 'Số chương / bài trong giới hạn', 'error', `Tối đa ${LIMITS.sections} chương, ${LIMITS.lessons} bài (đang có ${sections.length} chương, ${lessons.length} bài)`);
  } else add('lessons', `${sections.length} chương, ${lessons.length} bài học`, 'ok');

  const untitledSections = sections.filter((s) => !s.title.trim());
  if (untitledSections.length) add('sectionTitle', 'Mọi chương đều có tên', 'error', `${untitledSections.length} chương chưa có tên`);
  const emptySections = sections.filter((s) => !s.lessons.length);
  if (emptySections.length) add('emptySection', 'Chương nào cũng có bài', 'warn', `Chương trống sẽ không được tạo: ${emptySections.map((s) => `"${s.title}"`).join(', ')}`);

  const untitled = lessons.filter((l) => !l.title.trim());
  if (untitled.length) add('lessonTitle', 'Mọi bài đều có tên', 'error', `${untitled.length} bài chưa có tên`);
  const tooLong = lessons.filter((l) => l.title.length > LIMITS.title);
  if (tooLong.length) add('lessonTitleLength', 'Tên bài không quá dài', 'error', `${names(tooLong)} dài hơn ${LIMITS.title} ký tự`);
  const empty = lessons.filter((l) => !l.content.trim());
  if (empty.length) add('content', 'Mọi bài đều có nội dung', 'error', `${names(empty)} chưa có nội dung`);
  else {
    const short2 = lessons.filter((l) => l.content.trim().length < SHORT_LESSON_CHARS);
    add('content', 'Bài học đủ nội dung', short2.length ? 'warn' : 'ok', short2.length ? `${names(short2)} dưới ${SHORT_LESSON_CHARS} ký tự` : undefined);
  }
  const seen = new Map();
  for (const l of lessons) { const k = l.title.trim().toLowerCase(); if (k) seen.set(k, (seen.get(k) ?? 0) + 1); }
  const dups = [...seen].filter(([, n]) => n > 1).map(([k]) => k);
  if (dups.length) add('duplicate', 'Không trùng tên bài', 'warn', `Trùng: ${dups.slice(0, 3).map((d) => `"${d}"`).join(', ')}`);

  const quizzes = lessons.filter((l) => l.quiz);
  if (quizzes.length) {
    const broken = quizzes.flatMap((l) => l.quiz.questions.map((q, i) => ({ l, i, errors: questionErrors(q) })).filter((x) => x.errors.length));
    add('quiz', `Quiz hợp lệ (${quizzes.length} bài có quiz, ${quizzes.reduce((n, l) => n + l.quiz.questions.length, 0)} câu)`,
      broken.length ? 'error' : 'ok',
      broken.length ? broken.slice(0, 3).map((x) => `Bài "${x.l.title}", câu ${x.i + 1}: ${x.errors[0].toLowerCase()}`).join('; ') + (broken.length > 3 ? `; và ${broken.length - 3} câu khác` : '') : undefined);
    const big = quizzes.filter((l) => l.quiz.questions.length > 100);
    if (big.length) add('quizSize', 'Quiz tối đa 100 câu', 'error', names(big));
  }
  return out;
}

/** Tiêu đề trong nội dung bài hạ xuống cấp 4 để không bị đọc thành chương / bài khi nhập lại. */
function demoteHeadings(md) {
  let fence = null;
  return md.split('\n').map((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) { if (mark && mark[0] === fence[0]) fence = null; return line; }
    if (mark) { fence = mark; return line; }
    return line.replace(/^#{1,3}(?=\s)/, '####');
  }).join('\n');
}

/** Bản nháp → file Markdown đúng mẫu: giảng viên tải về, sửa bằng Word / trình soạn thảo rồi nhập lại. */
export function draftToTemplate(course) {
  const levelName = { BEGINNER: 'Cơ bản', INTERMEDIATE: 'Trung cấp', ADVANCED: 'Nâng cao' }[course.level] ?? 'Cơ bản';
  const out = [`# ${course.title}`, '', `Mô tả ngắn: ${course.shortDescription ?? ''}`, `Trình độ: ${levelName}`, `Giá: ${Number(course.price) || 0}`, ''];
  if (course.description?.trim()) out.push(course.description.trim(), '');
  let n = 0;
  course.sections.forEach((s, si) => {
    out.push(`## Chương ${si + 1}: ${s.title}`, '');
    s.lessons.forEach((l) => {
      n += 1;
      out.push(`### Bài ${n}: ${l.title}`, '', demoteHeadings(l.content.trim()), '');
      if (l.quiz?.questions.length) {
        out.push('#### Quiz', '', `Điểm đạt: ${l.quiz.passScore ?? 70}`, '');
        l.quiz.questions.forEach((q, qi) => {
          out.push(`Câu ${qi + 1}: ${q.question}${q.type === 'multiple' ? ' (chọn nhiều đáp án)' : ''}`);
          q.options.forEach((o, oi) => out.push(`${o.isCorrect ? '*' : ''}${'ABCDEFGHIJ'[oi]}. ${o.text}`));
          out.push('');
        });
      }
    });
  });
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}
