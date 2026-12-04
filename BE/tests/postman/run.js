/**
 * Chạy bộ test Postman bằng Newman (không cần mở Postman) và xuất báo cáo:
 *   tests/postman/report.html   — báo cáo HTML (bảng pass / fail, thời gian từng request) để đưa vào báo cáo
 *   tests/postman/SUMMARY.md    — tóm tắt dạng bảng
 * Run: npm run test:postman          (API phải đang chạy: npm run dev; mặc định http://localhost:3001)
 *      POSTMAN_BASE_URL=http://... npm run test:postman
 */
const path = require('path');
const fs = require('fs');
const newman = require('newman');

require('./build-collection');
const dir = __dirname;

newman.run({
  collection: require(path.join(dir, 'LearningJS.postman_collection.json')),
  environment: require(path.join(dir, 'LearningJS.postman_environment.json')),
  envVar: process.env.POSTMAN_BASE_URL ? [{ key: 'baseUrl', value: process.env.POSTMAN_BASE_URL }] : [],
  reporters: ['cli', 'htmlextra'],
  reporter: {
    htmlextra: {
      export: path.join(dir, 'report.html'),
      title: 'LearningJS — kết quả test API (Postman / Newman)',
      browserTitle: 'LearningJS API test',
      showEnvironmentData: false, // không in mật khẩu / token ra báo cáo
      skipSensitiveData: true,
    },
  },
  timeoutRequest: 120_000,
}, (err, summary) => {
  if (err) { console.error(err); process.exit(1); }
  const { stats, timings } = summary.run;
  const failures = summary.run.failures.map((f) => `- **${f.source?.name ?? '?'}** — ${f.error?.test ?? ''}: ${f.error?.message ?? ''}`);
  const byFolder = summary.collection.items.map((folder) => {
    const names = new Set(folder.items.map((i) => i.name));
    const ex = summary.run.executions.filter((e) => names.has(e.item.name));
    const assertions = ex.flatMap((e) => e.assertions ?? []);
    const failed = assertions.filter((a) => a.error).length;
    return `| ${folder.name} | ${ex.length} | ${assertions.length - failed}/${assertions.length} |`;
  });
  const md = [
    `# Kết quả test API bằng Postman / Newman — ${new Date().toLocaleString('vi-VN')}`,
    '',
    `Request: **${stats.requests.total}** (lỗi ${stats.requests.failed}) · kiểm tra (assertion): **${stats.assertions.total - stats.assertions.failed}/${stats.assertions.total} đạt**`
      + ` · thời gian phản hồi trung bình **${Math.round(timings.responseAverage)} ms**`,
    '',
    '| Nhóm | Số request | Kiểm tra đạt |',
    '|---|---|---|',
    ...byFolder,
    '',
    '## Kiểm tra không đạt',
    ...(failures.length ? failures : ['- (không có)']),
    '',
    'Chi tiết từng request: `tests/postman/report.html`.',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'SUMMARY.md'), md);
  console.log(`\n${md}`);
  process.exitCode = stats.assertions.failed ? 1 : 0;
});
