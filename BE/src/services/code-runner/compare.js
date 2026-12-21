/**
 * So sánh kết quả chấm — dùng chung cho mọi runner.
 * Kết quả thực thi được truyền ra ngoài dưới dạng chuỗi JSON ("__undefined__" cho undefined).
 */
const UNDEFINED = '__undefined__';

const FUNCTION_NAME_RE = /^[A-Za-z_$][\w$]{0,99}$/;

function parseActual(raw) {
  if (raw === UNDEFINED || raw === undefined) return undefined;
  return JSON.parse(raw);
}

/** So sánh sâu, không phụ thuộc thứ tự key của object; mảng so theo thứ tự. */
function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  const ka = Object.keys(a); const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

/*
 * Cách so kết quả (coding_exercises.compare_mode):
 *   exact     — bằng nhau tuyệt đối (mặc định)
 *   float     — số thực được lệch tối đa FLOAT_TOLERANCE (tuyệt đối hoặc tương đối), ở mọi độ sâu: 0.1 + 0.2 vẫn là 0.3
 *   unordered — kết quả là mảng thì không cần đúng thứ tự (đề "trả về theo thứ tự bất kỳ"), phần tử vẫn so chính xác
 */
const COMPARE_MODES = ['exact', 'float', 'unordered'];
const FLOAT_TOLERANCE = 1e-6;

const close = (a, b) => typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)
  && Math.abs(a - b) <= FLOAT_TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));

function floatEqual(a, b) {
  if (Object.is(a, b) || close(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => floatEqual(v, b[i]));
  const ka = Object.keys(a); const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && floatEqual(a[k], b[k]));
}

/** Ghép cặp phần tử (đa tập): mỗi phần tử của expected khớp đúng một phần tử của actual. */
function unorderedEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return deepEqual(a, b);
  if (a.length !== b.length) return false;
  const used = new Array(a.length).fill(false);
  return b.every((want) => {
    const i = a.findIndex((got, j) => !used[j] && deepEqual(got, want));
    if (i < 0) return false;
    used[i] = true;
    return true;
  });
}

/** Kết quả học viên có khớp expected theo cách so của bài không. */
function matches(actual, expected, mode = 'exact') {
  if (mode === 'float') return floatEqual(actual, expected);
  if (mode === 'unordered') return unorderedEqual(actual, expected);
  return deepEqual(actual, expected);
}

/** Hiển thị giá trị cho người học (undefined không có trong JSON). */
const display = (v) => (v === undefined ? 'undefined' : JSON.stringify(v));

/** Tổng hợp trạng thái bài nộp từ kết quả từng test. */
function summarize(results, timeMs) {
  const passed = results.filter((r) => r.passed).length;
  const firstFail = results.find((r) => !r.passed);
  return {
    status: firstFail ? firstFail.status : 'ACCEPTED',
    passed,
    total: results.length,
    timeMs,
    results,
  };
}

module.exports = { UNDEFINED, FUNCTION_NAME_RE, COMPARE_MODES, FLOAT_TOLERANCE, parseActual, deepEqual, matches, display, summarize };
