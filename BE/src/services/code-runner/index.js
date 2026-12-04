/**
 * CodeRunner — chọn bộ chấm theo cấu hình:
 *   CODE_RUNNER=isolated-vm (mặc định) — sandbox V8 chạy ngay trong BE
 *   CODE_RUNNER=judge0 + JUDGE0_URL    — dịch vụ chấm từ xa
 * Cả hai cùng interface: runTests({ code, functionName, tests, timeLimitMs, language }) → { status, passed, total, timeMs, results }.
 *
 * Ngôn ngữ: javascript (chạy thẳng) | typescript (kiểm tra kiểu strict + biên dịch sang JS trước — lỗi kiểu là
 * COMPILE_ERROR kèm số dòng — rồi giao JS cho runner ở trên, nên mọi runner đều chấm được TypeScript).
 */
const { compileTypeScript, formatTsErrors } = require('./typescript');

const LANGUAGES = ['javascript', 'typescript'];

function baseRunner() {
  if (process.env.CODE_RUNNER === 'judge0' && process.env.JUDGE0_URL) return require('./judge0-runner');
  return require('./isolated-vm-runner');
}

async function runTests(job) {
  const base = baseRunner();
  if (job.language !== 'typescript') return base.runTests(job);
  const started = Date.now();
  const { js, errors } = await compileTypeScript(job.code);
  if (errors.length) {
    return {
      status: 'COMPILE_ERROR', passed: 0, total: job.tests.length, timeMs: Date.now() - started,
      error: formatTsErrors(errors), compileErrors: errors, results: [],
    };
  }
  return base.runTests({ ...job, code: js });
}

function getRunner() {
  const base = baseRunner();
  return { ...base, name: base.name, runTests };
}

module.exports = { getRunner, LANGUAGES };
