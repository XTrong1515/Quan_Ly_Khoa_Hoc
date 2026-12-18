/**
 * Dựng lại cấu trúc tài liệu từ các dòng chữ của PDF: khối (tiêu đề, đoạn, danh sách, bảng, code) → mục (unit) → Markdown.
 * Chỉ sắp xếp và trình bày lại, không thêm bớt kiến thức: chữ trong bài học là chữ của giảng viên.
 */

const VIET = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
const BULLET = /^([•◦▪●○■□‣⁃·*–—-])\s+(?=\S)/;
const NUMBERED = /^(\d{1,2})[.)]\s+(?=\S)/;
const half = (n) => Math.round(n * 2) / 2;
const textOf = (line) => line.cells.map((c) => c.text).join(' ');

/** Khóa có tổng trọng số lớn nhất. */
function heaviest(pairs) {
  const sum = new Map();
  for (const [key, weight] of pairs) sum.set(key, (sum.get(key) ?? 0) + weight);
  return [...sum].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Một dòng trông như code. Có chữ tiếng Việt nằm ngoài chuỗi / chú thích thì là câu văn ("return như ví dụ…"). */
function looksLikeCode(raw) {
  const s = raw.trim();
  if (/^(\/\/|\/\*|\*\/|<!--)/.test(s)) return true;
  if (/^<\/?[a-z!][^>]*>/i.test(s)) return true;
  const bare = s.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '').trim();
  if (VIET.test(bare)) return false;
  return /^(const|let|var)\s+[\w${[]/.test(bare)
    || /^(import|export)\s.*(from|["'{*]|default|const|function|class)/.test(bare)
    || /^(async\s+)?function\b.*\(/.test(bare) || /^class\s+\w+.*\{$/.test(bare)
    || /^(if|for|while|switch|catch)\s*\(/.test(bare) || /^\}?\s*(else|try|finally|do)\b.*\{$/.test(bare)
    || /^(return|throw|await|break|continue|case|default)\b.*[;:]$/.test(bare)
    || /^[}\])]+[;,)]*$/.test(bare) || /[=(){}[\]].*;$/.test(bare) || /=>/.test(bare)
    || /^[\w$]+(\.[\w$]+)+\(.*\)?$/.test(bare) || /[({[]$/.test(bare)
    || /^(npm|npx|git|node|cd|mkdir) [\w./-]/.test(bare);
}

/** Bỏ đầu trang / chân trang lặp lại và số trang. */
function dropRunningText(pages) {
  const edge = (p, l) => l.y < p.bottom + p.height * 0.1 || l.y > p.bottom + p.height * 0.9;
  const key = (l) => `${textOf(l).replace(/\d+/g, '#')}@${Math.round(l.y / 4)}`;
  const seen = new Map();
  for (const p of pages) for (const k of new Set(p.lines.filter((l) => edge(p, l)).map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
  const limit = Math.max(3, pages.length * 0.25);
  return pages.flatMap((p) => p.lines.filter((l) => !edge(p, l)
    || !(seen.get(key(l)) >= limit || /^(trang\s*|page\s*)?[-–—\s]*\d{1,4}(\s*[/|]\s*\d{1,4})?[-–—\s]*$/i.test(textOf(l)))));
}

const headingRepeat = (prev, line) => prev?.type === 'heading' && prev.page === line.page && prev.size === half(line.size)
  && prev.y - line.y > 0 && prev.y - line.y < line.size * 1.7;

/* ── Bảng ─────────────────────────────────────────────── */
const near = (a, b) => Math.abs(a - b) < 4;
const matches = (line, cols) => line.cells.filter((c) => cols.some((x) => near(c.x, x))).length;

/** Bảng bắt đầu ở dòng i: dòng có ≥ 2 ô và một trong các dòng kế cũng có ô thẳng cột. Trả { rows, next } hoặc null. */
function readTable(lines, i) {
  const first = lines[i];
  if (first.mono || first.cells.length < 2) return null;
  const isRow = (l) => l && l.page === first.page && !l.mono && l.cells.length >= 2
    && (l.cells.length === first.cells.length || matches(l, first.cells.map((c) => c.x)) >= 2);
  if (![1, 2, 3, 4].some((k) => isRow(lines[i + k]))) return null;

  const found = [first];
  let cols = first.cells.map((c) => c.x);
  let j = i + 1;
  for (; j < lines.length; j += 1) {
    const l = lines[j];
    const gap = lines[j - 1].y - l.y;
    if (l.page !== first.page || l.mono || gap < -l.size * 4 || gap > l.size * 5 || BULLET.test(textOf(l))) break;
    const wraps = l.cells.length === 1 && cols.slice(1).some((x) => near(x, l.cells[0].x));
    const wrapsFirst = l.cells.length === 1 && near(cols[0], l.x) && half(l.size) === half(lines[j - 1].size) && isRow(lines[j + 1]);
    if (!isRow(l) && !wraps && !wrapsFirst) break;
    if (l.cells.length > cols.length) cols = l.cells.map((c) => c.x);
    found.push(l);
  }
  found.sort((a, b) => b.y - a.y);

  const rows = [];
  let lastY = Infinity;
  for (const l of found) {
    const startsRow = l.cells.length >= 2 ? near(l.x, cols[0]) || l.cells.length === cols.length : near(l.x, cols[0]) && lastY - l.y > l.size * 1.9;
    if (startsRow || !rows.length) rows.push(Array(cols.length).fill(''));
    const row = rows[rows.length - 1];
    l.cells.forEach((cell, idx) => {
      const col = l.cells.length === cols.length ? idx
        : cols.reduce((best, x, k) => (Math.abs(x - cell.x) < Math.abs(cols[best] - cell.x) ? k : best), 0);
      row[col] = `${row[col]} ${cell.text}`.trim();
    });
    lastY = l.y;
  }
  return { block: { type: 'table', page: first.page, cols, rows }, next: j };
}

/* ── Code ─────────────────────────────────────────────── */
const languageOf = (code) => {
  if (/^\s*<[!a-z]/i.test(code)) return 'html';
  if (/^\s*(npm|npx|git|node|cd|mkdir) /.test(code)) return 'bash';
  if (/\b(const|let|var|function|class|import|export|return|await|switch|while|try)\b|=>|console\.|document\.|\w\(.*\);/.test(code)) return 'js';
  if (/^\s*[\w-]+\s*:\s*[^;{]+;/m.test(code) && /\{/.test(code)) return 'css';
  return '';
};

/** Dòng code → khối: thụt lề theo vị trí ngang, dòng trống theo khoảng cách; HTML và JS đặt sát nhau thì tách khối. */
function codeBlocks(lines) {
  const minX = Math.min(...lines.map((l) => l.x));
  const offsets = lines.map((l) => l.x - minX).filter((d) => d > l0(lines) * 0.25);
  const unit = offsets.length ? Math.min(...offsets) : 1;
  const gaps = lines.slice(1).map((l, i) => (l.page === lines[i].page ? lines[i].y - l.y : NaN)).filter((g) => g > 0).sort((a, b) => a - b);
  const leading = gaps[Math.floor(gaps.length * 0.3)] ?? Infinity;
  const parts = [[]];
  lines.forEach((l, i) => {
    if (i && l.page === lines[i - 1].page && lines[i - 1].y - l.y > leading * 1.6) parts.push([]);
    const spaces = l.mono ? Math.round((l.x - minX) / (l.size * 0.6)) : Math.round((l.x - minX) / unit) * 2;
    parts[parts.length - 1].push(' '.repeat(Math.min(Math.max(spaces, 0), 40)) + l.raw.trimEnd()
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')); // nháy cong làm code sai cú pháp
  });
  const blocks = [];
  for (const part of parts.map((p) => p.join('\n'))) {
    const prev = blocks[blocks.length - 1];
    const lang = languageOf(part);
    if (prev && !(lang && prev.lang && lang !== prev.lang && (lang === 'html' || prev.lang === 'html'))) {
      prev.code += `\n\n${part}`;
      prev.lang ||= lang;
    } else blocks.push({ type: 'code', page: lines[0].page, lang, code: part });
  }
  return blocks;
}
const l0 = (lines) => lines[0].size;

/* ── Dòng → khối ───────────────────────────────────────── */
function toBlocks(pages) {
  const lines = dropRunningText(pages);
  if (!lines.length) return [];
  const body = heaviest(lines.filter((l) => !l.mono && !looksLikeCode(l.raw)).map((l) => [half(l.size), l.raw.length])) ?? half(lines[0].size);
  // Cỡ chữ mà đa số dòng là code (nhiều tài liệu in code cỡ nhỏ, không dùng font monospace)
  const bySize = new Map();
  for (const l of lines) {
    const s = bySize.get(half(l.size)) ?? { all: 0, code: 0 };
    s.all += 1; if (l.mono || looksLikeCode(l.raw)) s.code += 1;
    bySize.set(half(l.size), s);
  }
  const codeSize = (l) => { const s = bySize.get(half(l.size)); return half(l.size) !== body && s.all >= 3 && s.code >= s.all * 0.6; };
  const isCode = (l) => l.mono || codeSize(l) || looksLikeCode(l.raw);
  // Khoảng cách dòng thường gặp trong một đoạn văn (theo cỡ chữ) → xa hơn là sang đoạn mới
  const leading = heaviest(lines.slice(1).flatMap((l, i) => {
    const before = lines[i];
    const inText = l.page === before.page && before.y > l.y && half(l.size) === body && half(before.size) === body;
    return inText && !BULLET.test(textOf(l)) && !isCode(l) ? [[Math.round(((before.y - l.y) / l.size) * 10) / 10, 1]] : [];
  })) ?? 1.4;
  const tight = (a, b) => a.page === b.page && a.y - b.y > 0 && a.y - b.y <= b.size * Math.min(Math.max(leading, 1.1), 2) * 1.2;
  const isHeading = (l) => {
    const t = textOf(l);
    if (l.mono || l.cells.length > 1 || t.length > 160 || !/\p{L}/u.test(t) || BULLET.test(t) || (looksLikeCode(l.raw) && !l.bold)) return false;
    if (l.size >= body * 1.15) return true;
    return l.bold && l.size >= body * 0.97 && t.length <= 90 && !/[.,;:]$/.test(t);
  };

  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    const prev = blocks[blocks.length - 1];
    const text = textOf(l);

    if (isHeading(l)) {
      if (headingRepeat(prev, l)) { prev.text += ` ${text}`; prev.y = l.y; } // tiêu đề dài xuống dòng
      else blocks.push({ type: 'heading', page: l.page, y: l.y, size: half(l.size), text });
      i += 1; continue;
    }
    const table = isCode(l) && codeSize(l) ? null : readTable(lines, i);
    if (table) {
      const t = table.block;
      // Bảng kéo sang trang sau: nối tiếp, bỏ dòng tiêu đề lặp lại
      if (prev?.type === 'table' && prev.page < t.page && prev.cols.length === t.cols.length && prev.cols.every((x, k) => near(x, t.cols[k]))) {
        prev.rows.push(...(t.rows[0].join('|') === prev.rows[0].join('|') ? t.rows.slice(1) : t.rows));
        prev.page = t.page;
      } else blocks.push(t);
      i = table.next; continue;
    }
    if (isCode(l)) {
      const run = [l];
      for (i += 1; i < lines.length; i += 1) {
        const n = lines[i];
        const samePage = n.page === run[run.length - 1].page;
        if (!isCode(n) || isHeading(n) || half(n.size) !== half(l.size) || n.mono !== l.mono) break;
        if (samePage && (run[run.length - 1].y - n.y > n.size * 4 || run[run.length - 1].y - n.y < 0)) break;
        run.push(n);
      }
      blocks.push(...codeBlocks(run));
      continue;
    }
    const mark = BULLET.exec(text) ?? NUMBERED.exec(text);
    if (mark) {
      const ordered = NUMBERED.test(text);
      const item = { x: l.x, text: text.slice(mark[0].length) };
      let last = l;
      for (i += 1; i < lines.length; i += 1) { // dòng xuống hàng của cùng một ý
        const n = lines[i]; const t = textOf(n);
        if (!tight(last, n) || n.x < l.x - 2 || BULLET.test(t) || NUMBERED.test(t) || isHeading(n) || half(n.size) !== half(l.size)) break;
        item.text += ` ${t}`; last = n;
      }
      if (prev?.type === 'list' && prev.ordered === ordered) prev.items.push(item);
      else blocks.push({ type: 'list', page: l.page, ordered, start: ordered ? Number(mark[1]) : 1, items: [item] });
      continue;
    }
    // Đoạn văn. Câu bị ngắt giữa chừng ở cuối trang thì nối với phần đầu trang sau
    const para = { type: 'p', page: l.page, text };
    let last = l;
    for (i += 1; i < lines.length; i += 1) {
      const n = lines[i]; const t = textOf(n);
      const joined = n.page === last.page ? tight(last, n) : !/[.!?:;…]$/.test(para.text) && /^\p{Ll}/u.test(t);
      if (!joined || Math.abs(n.size - l.size) > 0.6 || isHeading(n) || BULLET.test(t) || NUMBERED.test(t) || n.mono
        || (isCode(n) && n.x !== last.x) || (looksLikeCode(n.raw) && !/\p{Ll}$/u.test(para.text)) || n.cells.length > 1) break;
      para.text += ` ${t}`; last = n;
    }
    blocks.push(para);
  }

  // Cỡ chữ tiêu đề → cấp 1, 2, 3… (cỡ lớn nhất là cấp 1)
  const sizes = [...new Set(blocks.filter((b) => b.type === 'heading').map((b) => b.size))].sort((a, b) => b - a);
  return blocks.map((b) => (b.type === 'heading' ? { type: 'heading', page: b.page, text: b.text, level: Math.min(sizes.indexOf(b.size) + 1, 5) } : b));
}

/* ── Khối → Markdown ───────────────────────────────────── */
// Tên hàm / thẻ HTML giữa câu → `code`; phần còn lại thoát ký tự Markdown để hiện đúng chữ trong file
const INLINE_CODE = /<\/?[a-z][^<>\n]{0,60}>|\/\*.*?\*\/|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\((?:[\w$.'\"-]+(?:, ?[\w$.'\"-]+){0,4})?\)/gi;
const escapeText = (s) => s.replace(/([\\`*<[])/g, '\\$1').replace(/(^|\s)_|_(?=\s|$)/g, (m) => m.replace('_', '\\_')).replace(/~~/g, '\\~~');
function inline(text) {
  let out = ''; let at = 0;
  for (const m of text.matchAll(INLINE_CODE)) {
    if (m[0].includes('`')) continue;
    out += `${escapeText(text.slice(at, m.index))}\`${m[0]}\``;
    at = m.index + m[0].length;
  }
  return out + escapeText(text.slice(at));
}
const startSafe = (s) => s.replace(/^(#{1,6}\s|>|[+-]\s)/, '\\$1').replace(/^(\d+)([.)]\s)/, '$1\\$2');

function blockToMarkdown(b, headingLevel) {
  if (b.type === 'heading') return `${'#'.repeat(headingLevel(b.level))} ${inline(b.text)}`;
  if (b.type === 'code') {
    const fence = '`'.repeat(Math.max(3, ...[...b.code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    return `${fence}${b.lang}\n${b.code}\n${fence}`;
  }
  if (b.type === 'table') {
    const row = (cells) => `| ${cells.map((c) => inline(c).replace(/\|/g, '\\|')).join(' | ')} |`;
    return [row(b.rows[0]), row(b.rows[0].map(() => '---')), ...b.rows.slice(1).map(row)].join('\n');
  }
  if (b.type === 'list') {
    const base = Math.min(...b.items.map((it) => it.x));
    return b.items.map((it, i) => `${it.x - base > 8 ? '   ' : ''}${b.ordered ? `${b.start + i}.` : '-'} ${startSafe(inline(it.text))}`).join('\n');
  }
  const callout = /^(lưu ý|ghi chú|mẹo|gợi ý|cảnh báo|chú ý|dễ sai|lỗi thường gặp)\s*:/i.test(b.text); // trang học hiện thành khung ghi chú
  return `${callout ? '> ' : ''}${startSafe(inline(b.text))}`;
}

const isEmpty = (unit) => !unit.blocks.length;

/** "1.2 Vòng lặp", "Chương 3: Hàm" → bỏ số thứ tự. */
const tidyTitle = (title) => title.replace(/^((chương|phần|bài|chapter|part)\s+)?(\d+([.\d]*)|[IVX]+(?=[\s.:)–-]))\s*[.:)–-]?\s+/i, '').trim() || title;
const sameTitle = (a, b) => tidyTitle(a).toLowerCase() === tidyTitle(b).toLowerCase();

/**
 * Các mục liền nhau → nội dung Markdown của một bài học.
 * Tiêu đề mở đầu bị bỏ khi đã hiện ở tên bài / tên chương (`shown`): mục chỉ có tiêu đề, bài chỉ gồm một mục, hoặc trùng tên.
 */
function unitsToMarkdown(units, shown = []) {
  const filled = units.filter((u) => !isEmpty(u));
  const titled = (u, i) => u.title && u.level && filled.length > 1 && !(i === 0 && shown.some((t) => sameTitle(t, u.title)));
  const blocks = filled.flatMap((u, i) => [...(titled(u, i) ? [{ type: 'heading', level: u.level, text: u.title }] : []), ...u.blocks]);
  const top = Math.min(...blocks.filter((b) => b.type === 'heading').map((b) => b.level));
  return blocks.map((b) => blockToMarkdown(b, (level) => Math.min(6, 2 + level - top))).join('\n\n').trim();
}

/* ── Khối → mục ────────────────────────────────────────── */
const MAX_UNITS = 160;      // quá nhiều tiêu đề: gộp dần cấp nhỏ nhất để dàn ý gửi AI không quá dài
const UNIT_MAX_CHARS = 9000; // mục dài không có tiêu đề con → cắt theo đoạn để chia được thành nhiều bài
const sizeOf = (b) => (b.code ?? b.text ?? b.rows?.flat().join(' ') ?? b.items?.map((it) => it.text).join(' ') ?? '').length;

/** @returns {{ id, title, level, page, chars, snippet, blocks }[]} id đánh số từ 1 theo thứ tự trong file */
function toUnits(blocks) {
  let deepest = Math.max(0, ...blocks.filter((b) => b.type === 'heading').map((b) => b.level));
  while (deepest > 1 && blocks.filter((b) => b.type === 'heading' && b.level <= deepest).length > MAX_UNITS) deepest -= 1;
  const units = [];
  const open = (title, level, page) => { units.push({ title, level, page, blocks: [], chars: 0 }); return units[units.length - 1]; };
  let cur = null;
  for (const b of blocks) {
    if (b.type === 'heading' && b.level <= deepest) { cur = open(b.text, b.level, b.page); continue; }
    if (!cur || (cur.chars + sizeOf(b) > UNIT_MAX_CHARS && cur.chars > UNIT_MAX_CHARS / 3)) {
      // Phần tiếp theo của mục dài, hoặc tài liệu không có tiêu đề
      cur = open(null, cur?.level ?? null, b.page);
    }
    cur.blocks.push(b);
    cur.chars += sizeOf(b);
  }
  return units.map((u, i) => {
    const firstText = u.blocks.find((b) => b.type === 'p' || b.type === 'list') ?? u.blocks[0];
    const snippet = (firstText?.text ?? firstText?.items?.map((it) => it.text).join('; ') ?? firstText?.code ?? '').replace(/\s+/g, ' ').slice(0, 160);
    return { id: i + 1, ...u, snippet };
  });
}

module.exports = { toBlocks, toUnits, unitsToMarkdown, tidyTitle, looksLikeCode, isEmpty };
