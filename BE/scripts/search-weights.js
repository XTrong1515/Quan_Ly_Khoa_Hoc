/**
 * Thử trọng số ngữ nghĩa w từ 0 đến 1 cho tìm kiếm kết hợp: điểm = w × cosine + (1 − w) × từ khóa.
 * Run: npm run ai:weights [-- --step 0.05] [-- --model gemini|ollama]
 *
 * - Gọi đúng searchLessons() đang chạy thật, chỉ đổi semanticWeight. Chỉ ĐỌC cơ sở dữ liệu dev.
 * - Mỗi câu hỏi chỉ embed một lần cho mỗi model (searchLessons nhớ vector câu hỏi).
 * - Tắt ngưỡng điểm và khoảng cách tương đối khi đo: hai mức đó được hiệu chỉnh cho w đang dùng, giữ lại thì các w khác
 *   bị thiệt vì thang điểm khác nhau. Nhờ vậy bảng chỉ so thứ tự xếp hạng.
 * - Cột AUC: xác suất điểm cao nhất của một câu đúng chủ đề lớn hơn điểm cao nhất của một câu lạc đề. AUC thấp thì
 *   không đặt được ngưỡng nào để chặn câu lạc đề.
 * Câu hỏi + bài kỳ vọng: tests/ai-eval/search-cases.json. Kết quả: console + tests/ai-eval/LATEST-weights.md
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const STEP = Number(arg('step') ?? 0.1);
if (!(STEP > 0 && STEP <= 0.5)) { console.error('--step phải trong khoảng (0, 0.5]'); process.exit(1); }
const ONLY_MODEL = arg('model');
if (ONLY_MODEL && !['gemini', 'ollama'].includes(ONLY_MODEL)) { console.error('--model là gemini hoặc ollama'); process.exit(1); }
// Gọi model hàng loạt: chờ lâu hơn ô tìm kiếm thật (phải đặt trước khi nạp lesson-index)
process.env.QUERY_EMBED_TIMEOUT_MS = '60000';

const pool = require('../src/config/db');
const llm = require('../src/services/llm');
const { searchLessons, SEMANTIC_WEIGHT: CURRENT } = require('../src/services/ai/lesson-index');
const { courses, cases } = require('../tests/ai-eval/search-cases.json');

const OUT = path.join(__dirname, '../tests/ai-eval/LATEST-weights.md');
const round = (x) => Math.round(x * 1000) / 1000;
const WEIGHTS = [...new Set([...Array.from({ length: Math.floor(1 / STEP + 1e-9) + 1 }, (_, i) => round(i * STEP)), CURRENT, 1])]
  .sort((a, b) => a - b);
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const pct = (x) => `${(x * 100).toFixed(1).replace('.', ',')}%`;
const dec = (x, n = 3) => x.toFixed(n).replace('.', ',');

/** "khóa/tên bài" → id; sai tên thì dừng, để bộ câu hỏi cũ không âm thầm kéo điểm xuống. */
async function resolveExpected() {
  const [rows] = await pool.query(
    `SELECT DISTINCT l.id, l.title, c.slug FROM lessons l JOIN courses c ON c.id = l.course_id
     JOIN lesson_chunks ch ON ch.lesson_id = l.id WHERE c.status = 'PUBLISHED' AND l.hidden_at IS NULL`,
  );
  const ids = new Map(rows.map((r) => [`${r.slug}/${r.title}`, r.id]));
  const missing = [];
  const resolved = cases.map((c) => ({
    ...c,
    expected: new Set(c.lessons.map((ref) => {
      const cut = ref.indexOf('/');
      const id = ids.get(`${courses[ref.slice(0, cut)]}/${ref.slice(cut + 1)}`);
      if (!id) missing.push(`${c.id}: ${ref}`);
      return id;
    })),
  }));
  if (missing.length) throw new Error(`Không tìm thấy bài đã đánh chỉ mục:\n  ${missing.join('\n  ')}`);
  return { resolved, lessonCount: rows.length };
}

async function measure(provider, resolved) {
  process.env.EMBED_PROVIDER = provider;
  const [label] = llm.embedModels();
  if (!label) throw new Error('chưa cấu hình model');
  const out = [];
  for (const w of WEIGHTS) {
    const ranks = new Map();
    const tops = new Map();
    for (const c of resolved) {
      const { mode, model, results } = await searchLessons({
        query: c.q, allAccess: true, limit: 100000, minScore: -1, relativeGap: Infinity, semanticWeight: w,
      });
      if (mode !== 'semantic' || model !== label) throw new Error(`không embed được câu ${c.id}`);
      tops.set(c.id, results[0].score);
      if (c.expected.size) ranks.set(c.id, results.findIndex((r) => c.expected.has(r.lessonId)) + 1 || Infinity);
    }
    const of = (group) => resolved.filter((c) => (group ? c.group === group : c.expected.size)).map((c) => ranks.get(c.id));
    const on = resolved.filter((c) => c.expected.size).map((c) => tops.get(c.id));
    const off = resolved.filter((c) => !c.expected.size).map((c) => tops.get(c.id));
    const auc = mean(on.flatMap((a) => off.map((b) => (a > b ? 1 : a === b ? 0.5 : 0))));
    const at = (xs, k) => mean(xs.map((r) => (r <= k ? 1 : 0)));
    const mrr = (xs) => mean(xs.map((r) => 1 / r));
    out.push({
      w, ranks, auc, r1: at(of(), 1), r3: at(of(), 3), mrr: mrr(of()), mrrNatural: mrr(of('natural')), mrrTerm: mrr(of('term')),
    });
    process.stdout.write(`\r${label}: ${out.length}/${WEIGHTS.length} mức`);
  }
  process.stdout.write('\n');
  return { label, rows: out };
}

function report({ label, rows }, resolved) {
  const current = rows.find((r) => r.w === CURRENT);
  const bestMrr = Math.max(...rows.map((r) => r.mrr));
  const best = rows.filter((r) => bestMrr - r.mrr < 1e-9);
  // So từng câu với mức đang dùng: bao nhiêu câu lên hạng / xuống hạng
  const versus = (r) => {
    let up = 0; let down = 0;
    for (const [id, rank] of r.ranks) { const now = current.ranks.get(id); if (rank < now) up += 1; else if (rank > now) down += 1; }
    return r === current ? '—' : `+${up} / −${down}`;
  };
  const lines = [
    `## ${label}`, '',
    '| w (ngữ nghĩa) | Đúng hạng 1 | Recall@3 | MRR | MRR câu diễn đạt | MRR câu thuật ngữ | AUC lạc đề | Câu lên / xuống hạng so với mức đang dùng |',
    '|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...rows.map((r) => {
      const cells = [`${dec(r.w, 2)}${r === current ? ' (đang dùng)' : ''}`, pct(r.r1), pct(r.r3), dec(r.mrr), dec(r.mrrNatural), dec(r.mrrTerm), dec(r.auc), versus(r)];
      return `| ${cells.map((x) => (best.includes(r) ? `**${x}**` : x)).join(' | ')} |`;
    }),
    '', `MRR cao nhất: w = ${best.map((r) => dec(r.w, 2)).join('; ')} (${dec(bestMrr)}); w = ${dec(CURRENT, 2)} đạt ${dec(current.mrr)}.`, '',
  ];
  const misses = resolved.filter((c) => c.expected.size && current.ranks.get(c.id) > 3);
  lines.push(misses.length ? `Câu không có bài đúng trong 3 hạng đầu ở w = ${dec(CURRENT, 2)}:` : `Ở w = ${dec(CURRENT, 2)} mọi câu đều có bài đúng trong 3 hạng đầu.`);
  lines.push(...misses.map((c) => `- ${c.id} "${c.q}": hạng ${current.ranks.get(c.id)}`), '');
  return lines.join('\n');
}

(async () => {
  const { resolved, lessonCount } = await resolveExpected();
  const count = (g) => resolved.filter((c) => c.group === g).length;
  const sections = [];
  for (const provider of ONLY_MODEL ? [ONLY_MODEL] : ['gemini', 'ollama']) {
    try { sections.push(report(await measure(provider, resolved), resolved)); } catch (err) {
      console.error(`\n[${provider}] bỏ qua: ${err.message}`);
      process.exitCode = 1;
    }
  }
  if (!sections.length) return;
  const md = [
    '# Thử trọng số tìm kiếm kết hợp', '',
    `Chạy ngày ${new Date().toLocaleDateString('vi-VN')} bằng \`npm run ai:weights\` trên ${lessonCount} bài học.`, '',
    'điểm = w × cosine + (1 − w) × từ khóa', '',
    `- ${count('natural')} câu diễn đạt bằng lời thường, ${count('term')} câu tra thuật ngữ, ${count('off_topic')} câu lạc đề (chỉ dùng cho AUC).`,
    '- Đo thứ tự xếp hạng: không áp ngưỡng điểm và khoảng cách tương đối.',
    '- Bộ câu hỏi nhỏ, soạn riêng cho phép đo này và chưa có người kiểm độc lập: chênh lệch vài câu chưa đủ để kết luận mức nào tốt hơn.', '',
    ...sections,
  ].join('\n');
  console.log(`\n${md}`);
  if (ONLY_MODEL || process.exitCode) { console.log('Chưa đo đủ hai model nên không ghi file.'); return; }
  fs.writeFileSync(OUT, md);
  console.log(`Đã ghi ${path.relative(process.cwd(), OUT)}`);
})().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => pool.end());
