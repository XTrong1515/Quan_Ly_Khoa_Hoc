import { parser } from '@lezer/javascript';

/*
 * Chạy code ví dụ của bài học NGAY TRÊN MÁY người học, không gửi lên máy chủ.
 *
 * Code do giảng viên (bên thứ ba) soạn và người học sửa được, còn token đăng nhập nằm trong localStorage
 * → không bao giờ eval trong trang. Hai lớp cách ly:
 *   1. iframe sandbox="allow-scripts" (không allow-same-origin): origin rỗng, không đọc được storage / DOM / cookie
 *      của trang; CSP `default-src 'none'` chặn mọi request mạng.
 *   2. Web Worker bên trong iframe: vòng lặp vô hạn không treo trang; quá giờ thì gỡ iframe là dừng hẳn.
 */

const TIME_LIMIT_MS = 5_000;
const MAX_OUTPUT = 200;

// Tên có sẵn trong worker mà ví dụ được phép dùng. Tên lạ (document, app, test…) → ví dụ không tự chạy được
const KNOWN_GLOBALS = new Set([
  'console', 'undefined', 'NaN', 'Infinity', 'arguments', 'globalThis', 'Object', 'Array', 'String', 'Number', 'Boolean',
  'Symbol', 'BigInt', 'Math', 'JSON', 'Date', 'RegExp', 'Map', 'Set', 'WeakMap', 'WeakSet', 'WeakRef', 'Promise', 'Proxy',
  'Reflect', 'Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'EvalError', 'URIError', 'AggregateError',
  'Function', 'Intl', 'ArrayBuffer', 'Uint8Array', 'Float64Array', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'structuredClone', 'queueMicrotask',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance',
]);
const CONSOLE_CALL = /^console\s*\.\s*(log|info|debug|warn|error)$/;
const SILENT_CALL = /^(setTimeout|setInterval|clearTimeout|clearInterval|queueMicrotask)$/;
const SILENT_EXPR = new Set(['AssignmentExpression', 'PostfixExpression', 'String']);

const FUNCTION_VALUE = new Set(['ArrowFunction', 'FunctionExpression', 'ClassExpression']);

/** Tên biến khai báo ở ngoài cùng (kể cả destructuring), bỏ biến giữ hàm / class. */
function topLevelNames(code, declaration) {
  const names = [];
  let targets = [];
  for (let child = declaration.firstChild; child; child = child.nextSibling) {
    if (child.name === 'VariableDefinition') targets = [code.slice(child.from, child.to)];
    else if (child.name === 'ObjectPattern' || child.name === 'ArrayPattern') {
      targets = [];
      const end = child.to;
      for (const c = child.cursor(); c.next() && c.from < end;) {
        if (c.name === 'VariableDefinition') targets.push(code.slice(c.from, c.to));
      }
    } else if (child.prevSibling?.name === 'Equals') {
      if (!FUNCTION_VALUE.has(child.name)) names.push(...targets);
      targets = [];
    }
  }
  return names;
}

const lineAt = (code, pos) => {
  let line = 1;
  for (let i = code.indexOf('\n'); i !== -1 && i < pos; i = code.indexOf('\n', i + 1)) line += 1;
  return line;
};

/**
 * Phân tích cú pháp rồi chèn mã theo dõi, giữ NGUYÊN số dòng:
 * - console.log(…)  → ghi lại kèm số dòng.
 * - Biểu thức đứng một mình ở ngoài cùng (`typeof 42`, `add(1)`) → cũng hiện giá trị, như gõ trong Console.
 * Trả { runnable: false } nếu code có import / JSX / cú pháp lỗi hoặc dùng tên không có trong môi trường chạy.
 */
export function prepareJs(code) {
  if (!code.trim() || code.length > 20_000) return { runnable: false };
  const declared = new Set();
  const used = [];
  const edits = [];
  const values = []; // chỉ dùng khi ví dụ không in gì: hiện giá trị các biến vừa khai báo
  let blocked = false;
  let syntaxErrorAt = null;

  parser.parse(code).iterate({
    enter(node) {
      const { name, from, to } = node;
      if (node.type.isError) { syntaxErrorAt ??= from; return; }
      if (name === 'ImportDeclaration' || name === 'ExportDeclaration' || name === 'DynamicImport') { blocked = true; return; }
      if (name === 'VariableDefinition') declared.add(code.slice(from, to));
      if (name === 'VariableName') used.push(code.slice(from, to));

      if (name === 'VariableDeclaration' && node.node.parent?.name === 'Script') {
        const names = topLevelNames(code, node.node);
        if (names.length) values.push({ from: to, to, text: names.map((n) => `;__value(${lineAt(code, from)},"${n}",${n})`).join('') });
      }
      if (name === 'CallExpression') {
        const callee = node.node.firstChild;
        const method = callee?.name === 'MemberExpression' && CONSOLE_CALL.exec(code.slice(callee.from, callee.to))?.[1];
        if (method) edits.push({ from: callee.from, to: callee.to, text: `__log(${lineAt(code, callee.from)},"${method}")` });
      }
      if (name === 'ExpressionStatement' && node.node.parent?.name === 'Script') {
        const expr = node.node.firstChild;
        if (!expr || SILENT_EXPR.has(expr.name)) return;
        if (expr.name === 'CallExpression') {
          const callee = expr.firstChild;
          const text = callee ? code.slice(callee.from, callee.to) : '';
          if (CONSOLE_CALL.test(text) || SILENT_CALL.test(text)) return;
        }
        edits.push({ from: expr.from, to: expr.from, text: `__echo(${lineAt(code, expr.from)},(` });
        edits.push({ from: expr.to, to: expr.to, text: '))' });
      }
    },
  });

  const missing = used.filter((n) => !declared.has(n) && !KNOWN_GLOBALS.has(n));
  if (syntaxErrorAt !== null) return { runnable: false, syntaxErrorLine: lineAt(code, syntaxErrorAt) };
  if (blocked || missing.length) return { runnable: false, missing: [...new Set(missing)] };
  if (!edits.length) edits.push(...values);
  if (!edits.length) return { runnable: false };

  // Từ cuối lên đầu để vị trí phía trước không bị lệch; cùng vị trí thì thay thế trước, chèn sau
  const ordered = edits.map((e, i) => ({ ...e, i })).sort((a, b) => b.from - a.from || (b.to - b.from) - (a.to - a.from) || b.i - a.i);
  let source = code;
  for (const e of ordered) source = source.slice(0, e.from) + e.text + source.slice(e.to);
  return { runnable: true, source };
}

const WORKER_SOURCE = String.raw`
const realSetTimeout = self.setTimeout.bind(self);
const realClearTimeout = self.clearTimeout.bind(self);
const realSetInterval = self.setInterval.bind(self);
const realClearInterval = self.clearInterval.bind(self);
const post = self.postMessage.bind(self);
let count = 0, main = false;
const pending = new Set();

function show(v, depth, seen) {
  if (typeof v === 'string') return depth ? "'" + v.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n') + "'" : v;
  if (typeof v === 'bigint') return v + 'n';
  if (typeof v === 'symbol') return v.toString();
  if (Object.is(v, -0)) return '-0';
  if (typeof v === 'function') return /^class\b/.test(Function.prototype.toString.call(v)) ? '[class ' + (v.name || 'ẩn danh') + ']' : '[Function: ' + (v.name || 'ẩn danh') + ']';
  if (v === null || typeof v !== 'object') return String(v);
  if (v instanceof Error) return v.name + ': ' + v.message;
  if (seen.includes(v)) return '[Circular]';
  if (v instanceof Promise) return 'Promise { … }';
  if (v instanceof Date) return isNaN(v) ? 'Invalid Date' : v.toISOString();
  if (v instanceof RegExp) return String(v);
  const next = seen.concat([v]);
  const inner = (x) => show(x, depth + 1, next);
  const cut = (list, total) => list.join(', ') + (total > 100 ? ', … thêm ' + (total - 100) : '');
  if (Array.isArray(v)) {
    if (depth > 3) return '[Array]';
    return v.length ? '[' + cut(Array.from(v.slice(0, 100), inner), v.length) + ']' : '[]';
  }
  if (v instanceof Map) return 'Map(' + v.size + ') {' + cut([...v].slice(0, 100).map(([k, x]) => inner(k) + ' => ' + inner(x)), v.size) + '}';
  if (v instanceof Set) return 'Set(' + v.size + ') {' + cut([...v].slice(0, 100).map(inner), v.size) + '}';
  const proto = Object.getPrototypeOf(v);
  const label = proto && proto.constructor && proto.constructor !== Object ? proto.constructor.name + ' ' : '';
  if (depth > 3) return label || '[Object]';
  const keys = Object.keys(v);
  if (!keys.length) return label + '{}';
  return label + '{ ' + cut(keys.slice(0, 100).map((k) => (/^[\w$]+$/.test(k) ? k : "'" + k + "'") + ': ' + inner(v[k])), keys.length) + ' }';
}
function emit(kind, line, text) {
  if (count >= ${MAX_OUTPUT}) return;
  count += 1;
  post({ t: 'out', kind, line, text: text.length > 2000 ? text.slice(0, 2000) + '…' : text, cut: count === ${MAX_OUTPUT} });
}
const safeShow = (v) => { try { return show(v, 0, []); } catch (e) { return '[không hiển thị được giá trị]'; } };
const __log = (line, method) => (...args) => emit(method, line, args.map(safeShow).join(' '));
const __echo = (line, v) => { if (v !== undefined && !(v instanceof Promise)) emit('echo', line, typeof v === 'string' ? "'" + v + "'" : safeShow(v)); return v; };
const __value = (line, name, v) => { if (typeof v !== 'function') emit('echo', line, name + ' = ' + show(v, 1, [])); };
function fail(e) {
  const at = /(?:<anonymous>|Function):(\d+):\d+/.exec((e && e.stack) || '');
  const line = at ? Number(at[1]) - 2 : null;
  emit('throw', line > 0 ? line : null, e instanceof Error ? e.name + ': ' + e.message : 'Uncaught ' + safeShow(e));
}
const settle = () => { if (main && !pending.size) realSetTimeout(() => { if (!pending.size) post({ t: 'done' }); }, 0); };
const guard = (fn, args) => { try { if (typeof fn === 'function') fn(...args); } catch (e) { fail(e); } };
self.setTimeout = (fn, ms, ...args) => { const id = realSetTimeout(() => { guard(fn, args); pending.delete(id); settle(); }, ms); pending.add(id); return id; };
self.clearTimeout = (id) => { realClearTimeout(id); pending.delete(id); settle(); };
self.setInterval = (fn, ms, ...args) => { const id = realSetInterval(() => guard(fn, args), Math.max(4, ms || 0)); pending.add(id); return id; };
self.clearInterval = (id) => { realClearInterval(id); pending.delete(id); settle(); };
self.addEventListener('unhandledrejection', (e) => { e.preventDefault(); fail(e.reason); });
self.onmessage = async (e) => {
  self.onmessage = null;
  const AsyncFunction = (async () => {}).constructor;
  const con = { table: __log(null, 'log'), dir: __log(null, 'log'), trace() {}, time() {}, timeEnd() {}, group: __log(null, 'log'), groupEnd() {}, assert() {}, count() {}, clear() {} };
  for (const m of ['log', 'info', 'debug', 'warn', 'error']) con[m] = __log(null, m);
  try { await new AsyncFunction('console', '__log', '__echo', '__value', e.data)(con, __log, __echo, __value); } catch (err) { fail(err); }
  main = true;
  settle();
};
`;

const FRAME_HTML = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"><script>
onmessage = (e) => {
  if (e.source !== parent) return;
  const w = new Worker(URL.createObjectURL(new Blob([e.data.worker], { type: 'text/javascript' })));
  w.onmessage = (m) => parent.postMessage(m.data, '*');
  w.onerror = (err) => { err.preventDefault(); parent.postMessage({ t: 'crash' }, '*'); };
  w.postMessage(e.data.source);
};
parent.postMessage({ t: 'ready' }, '*');
</script>`;

/**
 * Chạy `source` (đã qua prepareJs). onOutput({ kind, line, text, cut }) theo từng dòng in ra,
 * onEnd('done' | 'timeout' | 'crash') đúng một lần. Trả hàm hủy.
 */
export function runJs(source, { onOutput, onEnd }) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.display = 'none';
  frame.srcdoc = FRAME_HTML;
  let timer = null;

  const stop = () => {
    clearTimeout(timer);
    window.removeEventListener('message', onMessage);
    frame.remove(); // gỡ iframe → worker bên trong dừng theo, kể cả đang lặp vô hạn
  };
  const end = (reason) => { stop(); onEnd(reason); };
  function onMessage(e) {
    if (e.source !== frame.contentWindow) return;
    const data = e.data ?? {};
    if (data.t === 'ready') {
      frame.contentWindow.postMessage({ worker: WORKER_SOURCE, source }, '*');
    } else if (data.t === 'out') {
      onOutput({ kind: String(data.kind), line: Number.isInteger(data.line) ? data.line : null, text: String(data.text), cut: !!data.cut });
    } else if (data.t === 'done' || data.t === 'crash') {
      end(data.t);
    }
  }
  window.addEventListener('message', onMessage);
  timer = setTimeout(() => end('timeout'), TIME_LIMIT_MS);
  document.body.appendChild(frame);
  return stop;
}
