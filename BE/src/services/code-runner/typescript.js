/**
 * Bài tập TypeScript: KIỂM TRA KIỂU thật (strict) rồi biên dịch sang JavaScript để chạy trong sandbox như bài JS.
 *
 * Chạy trình biên dịch trong một worker thread dùng chung (giữ cache lib.*.d.ts đã parse) → không chặn
 * event loop của API; lần đầu ~1 s để nạp lib, các lần sau ~100 ms.
 * Lỗi cú pháp / lỗi kiểu → { errors: [{ line, column, code, message }] } — runner trả COMPILE_ERROR.
 * Không có DOM / Node types: chỉ lib ES2022 (sandbox cũng không có DOM / require).
 */
const path = require('path');
const { Worker, isMainThread, parentPort } = require('worker_threads');

const COMPILE_TIMEOUT_MS = Number(process.env.TS_COMPILE_TIMEOUT_MS) || 15_000;
const MAX_ERRORS = 5;

/* ════════════ Phần chạy trong worker thread ════════════ */
function workerMain() {
  const ts = require('typescript');
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.None,
    lib: ['lib.es2022.d.ts'],
    strict: true,
    noEmitOnError: false,
    skipLibCheck: true,
    types: [],
    newLine: ts.NewLineKind.LineFeed,
    sourceMap: true, // để đổi số dòng lỗi lúc chạy (trong JS đã biên dịch) về dòng trong code TypeScript của học viên
  };
  const libDir = path.normalize(path.dirname(require.resolve('typescript/lib/lib.d.ts')));
  // TS đưa đường dẫn dạng "D:/…/lib.es5.d.ts" — chuẩn hóa rồi chỉ cho đọc file trong thư mục lib của TypeScript
  const inLib = (f) => {
    const full = path.normalize(path.isAbsolute(f) ? f : path.join(libDir, f));
    return full.startsWith(libDir + path.sep) ? full : null;
  };
  const libCache = new Map(); // file lib → SourceFile đã parse (dùng lại giữa các lần biên dịch)
  const FILE = 'solution.ts';
  // Những gì sandbox (isolated-vm-runner) cung cấp ngoài ECMAScript chuẩn: chỉ console
  const SANDBOX = 'sandbox.d.ts';
  const SANDBOX_DTS = `interface SandboxConsole { log(...data: unknown[]): void; error(...data: unknown[]): void;
    warn(...data: unknown[]): void; info(...data: unknown[]): void; debug(...data: unknown[]): void; }
  declare var console: SandboxConsole;`;
  let sandboxFile = null;

  function compile(code) {
    let js = '';
    let mappings = '';
    const host = {
      getSourceFile(fileName, languageVersion) {
        if (fileName === FILE) return ts.createSourceFile(fileName, code, languageVersion, true);
        if (fileName === SANDBOX) return (sandboxFile ??= ts.createSourceFile(SANDBOX, SANDBOX_DTS, languageVersion, true));
        const full = inLib(fileName);
        if (!full) return undefined;
        if (!libCache.has(full)) {
          if (!ts.sys.fileExists(full)) return undefined;
          libCache.set(full, ts.createSourceFile(full, ts.sys.readFile(full), languageVersion, true));
        }
        return libCache.get(full);
      },
      getDefaultLibFileName: () => path.join(libDir, 'lib.es2022.d.ts'),
      getDefaultLibLocation: () => libDir,
      writeFile: (name, text) => {
        if (name.endsWith('.js')) js = text;
        else if (name.endsWith('.js.map')) mappings = JSON.parse(text).mappings;
      },
      getCurrentDirectory: () => '/',
      getDirectories: () => [],
      fileExists: (f) => f === FILE || f === SANDBOX || Boolean(inLib(f) && ts.sys.fileExists(inLib(f))),
      readFile: (f) => (f === FILE ? code : f === SANDBOX ? SANDBOX_DTS : inLib(f) && ts.sys.readFile(inLib(f))),
      getCanonicalFileName: (f) => f,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
    };
    const program = ts.createProgram([FILE, SANDBOX], options, host);
    const file = program.getSourceFile(FILE);
    const diagnostics = [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)];
    const errors = diagnostics
      .filter((d) => d.category === ts.DiagnosticCategory.Error)
      .slice(0, MAX_ERRORS)
      .map((d) => {
        const pos = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : null;
        return {
          line: pos ? pos.line + 1 : null,
          column: pos ? pos.character + 1 : null,
          code: d.code,
          message: ts.flattenDiagnosticMessageText(d.messageText, ' ').slice(0, 300),
        };
      });
    if (!errors.length) program.emit(file);
    return { js, errors, mappings };
  }

  parentPort.on('message', ({ id, code }) => {
    try {
      parentPort.postMessage({ id, ...compile(code) });
    } catch (err) {
      parentPort.postMessage({ id, error: String(err?.message ?? err) });
    }
  });
}

if (!isMainThread && process.env.__TS_COMPILER_WORKER === '1') workerMain();

/* ════════════ Phần gọi từ API ════════════ */
let worker = null;
let seq = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(__filename, { env: { ...process.env, __TS_COMPILER_WORKER: '1' } });
  worker.on('message', ({ id, ...result }) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    clearTimeout(p.timer);
    if (result.error) p.reject(new Error(result.error));
    else p.resolve(result);
  });
  const fail = (err) => {
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(err); }
    pending.clear();
    worker = null;
  };
  worker.on('error', fail);
  worker.on('exit', (code) => { if (code !== 0) fail(new Error(`TypeScript worker thoát (${code})`)); worker = null; });
  // unref SAU khi gắn listener ('message' gắn sau sẽ ref lại port) → worker không giữ tiến trình (script / test) sống;
  // trong lúc chờ biên dịch, timer timeout của compileTypeScript vẫn giữ tiến trình
  worker.unref();
  return worker;
}

/** Kiểm tra kiểu + biên dịch. Trả { js, errors }. */
function compileTypeScript(code) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Biên dịch TypeScript quá lâu'));
    }, COMPILE_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    getWorker().postMessage({ id, code: String(code) });
  });
}

/* ── Source map: dòng JS → dòng TS ─────────────────────────── */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Giải một đoạn VLQ base64 ("AAAA") → mảng số. */
function decodeVlq(segment) {
  const out = [];
  let value = 0; let shift = 0;
  for (const ch of segment) {
    const digit = B64.indexOf(ch);
    if (digit < 0) return out;
    value += (digit & 31) << shift;
    if (digit & 32) { shift += 5; continue; }
    out.push(value & 1 ? -(value >> 1) : value >> 1);
    value = 0; shift = 0;
  }
  return out;
}

/**
 * Trường "mappings" của source map → lineMap[dòng JS (từ 1)] = dòng TS (từ 1).
 * Dòng nguồn trong mappings là số tương đối cộng dồn qua cả file; lấy đoạn đầu tiên có nguồn của mỗi dòng JS.
 */
function lineMapOf(mappings) {
  const map = [];
  let srcLine = 0;
  String(mappings ?? '').split(';').forEach((line, i) => {
    for (const seg of line.split(',')) {
      if (!seg) continue;
      const f = decodeVlq(seg);
      if (f.length < 4) continue;
      srcLine += f[2];
      if (map[i + 1] === undefined) map[i + 1] = srcLine + 1;
    }
  });
  return map;
}

/** Lỗi biên dịch → 1 dòng cho học viên: "Dòng 3: Type 'string' is not assignable… (TS2322)". */
const formatTsErrors = (errors) => errors
  .map((e) => `${e.line ? `Dòng ${e.line}: ` : ''}${e.message} (TS${e.code})`)
  .join('\n');

/** Đóng worker (test / script kết thúc). */
async function closeCompiler() {
  if (worker) { const w = worker; worker = null; await w.terminate(); }
}

module.exports = { compileTypeScript, formatTsErrors, closeCompiler, lineMapOf };
