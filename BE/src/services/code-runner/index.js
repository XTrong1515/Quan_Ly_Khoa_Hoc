/**
 * CodeRunner — chọn bộ chấm theo cấu hình:
 *   CODE_RUNNER=isolated-vm (mặc định) — sandbox V8 chạy ngay trong BE
 *   CODE_RUNNER=judge0 + JUDGE0_URL    — dịch vụ chấm từ xa
 * Cả hai cùng interface: runTests({ code, functionName, tests, timeLimitMs, language }) → { status, passed, total, timeMs, results }.
 *
 * Ngôn ngữ: javascript (chạy thẳng) | typescript (kiểm tra kiểu strict + biên dịch sang JS trước — lỗi kiểu là
 * COMPILE_ERROR kèm số dòng — rồi giao JS cho runner ở trên, nên mọi runner đều chấm được TypeScript).
 */
const { compileTypeScript, formatTsErrors, lineMapOf } = require('./typescript');

const LANGUAGES = ['javascript', 'typescript'];

function baseRunner() {
  if (process.env.CODE_RUNNER === 'judge0' && process.env.JUDGE0_URL) return require('./judge0-runner');
  return require('./isolated-vm-runner');
}

/**
 * Số dòng lỗi: runner trả `line` (lỗi khi chạy) / `errorLine` (lỗi cú pháp) theo code nó chạy. TypeScript thì đổi
 * về dòng của code học viên qua source map. Thông báo lỗi có thêm "Dòng N: " như LeetCode ("Line 3: TypeError…").
 */
function withLines(run, lineMap) {
  const fix = (line) => (line && lineMap ? lineMap[line] ?? null : line ?? null);
  const label = (line, msg) => (line && msg && !/^Dòng \d+:/.test(msg) ? `Dòng ${line}: ${msg}` : msg);
  const errorLine = fix(run.errorLine);
  return {
    ...run,
    errorLine,
    error: label(errorLine, run.error),
    results: run.results.map((r) => { const line = fix(r.line); return { ...r, line, error: label(line, r.error) }; }),
  };
}

async function runTests(job) {
  const base = baseRunner();
  if (job.language !== 'typescript') return withLines(await base.runTests(job));
  const started = Date.now();
  const { js, errors, mappings } = await compileTypeScript(job.code);
  if (errors.length) {
    return {
      status: 'COMPILE_ERROR', passed: 0, total: job.tests.length, timeMs: Date.now() - started,
      error: formatTsErrors(errors), errorLine: errors[0].line ?? null, compileErrors: errors, results: [],
    };
  }
  return withLines(await base.runTests({ ...job, code: js }), lineMapOf(mappings));
}

function getRunner() {
  const base = baseRunner();
  return { ...base, name: base.name, runTests };
}

module.exports = { getRunner, LANGUAGES };
