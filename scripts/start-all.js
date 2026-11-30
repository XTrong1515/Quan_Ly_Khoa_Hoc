#!/usr/bin/env node
/**
 * Khởi động toàn bộ LearningJS bằng một lệnh:  npm run dev   (tại D:\DATT)
 *
 *   1. Kiểm tra MySQL đang chạy (đọc DB_HOST / DB_PORT trong BE/.env)
 *   2. Tự "npm install" nếu BE hoặc FE chưa có node_modules
 *   3. Bật lần lượt MinIO → API → web, chờ từng cái lên rồi mới bật cái sau
 *      (cái nào đã chạy sẵn thì bỏ qua, không bật trùng)
 *   4. Mở trình duyệt http://localhost:5173   (tắt bằng --no-open)
 *
 * Ctrl + C (hoặc gõ q + Enter): tắt mọi thứ do script này bật.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const BE = path.join(ROOT, 'BE');
const FE = path.join(ROOT, 'FE', 'hoisted-react');
const IS_WIN = process.platform === 'win32';
const OPEN_BROWSER = !process.argv.includes('--no-open');

const color = (code) => (s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const c = { red: color(31), green: color(32), yellow: color(33), blue: color(34), magenta: color(35), cyan: color(36), gray: color(90), bold: color(1) };

function readEnv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

const beEnv = readEnv(path.join(BE, '.env'));
const portOf = (url, fallback) => { try { return Number(new URL(url).port) || fallback; } catch { return fallback; } };

const SERVICES = [
  { name: 'STORAGE', paint: c.magenta, cwd: BE, args: ['run', 'storage'], port: portOf(beEnv.S3_ENDPOINT, 9000), url: 'http://127.0.0.1:9001', label: 'MinIO (giao diện web)', timeout: 30000 },
  { name: 'API', paint: c.cyan, cwd: BE, args: ['run', 'dev'], port: Number(beEnv.PORT) || 3001, url: `http://localhost:${Number(beEnv.PORT) || 3001}`, label: 'API backend', timeout: 45000 },
  { name: 'WEB', paint: c.yellow, cwd: FE, args: ['run', 'dev'], port: 5173, url: 'http://localhost:5173', label: 'Trang web', timeout: 45000 },
];

const log = (msg) => console.log(`${c.bold(c.blue('[learningjs]'))} ${msg}`);

function canConnect(port, host) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host });
    const done = (ok) => { sock.destroy(); resolve(ok); };
    sock.setTimeout(800, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

// Vite trên Windows có thể chỉ nghe ở ::1, MinIO/Express ở 127.0.0.1 → thử cả hai.
async function isListening(port, host) {
  if (host && !['localhost', '127.0.0.1', '::1'].includes(host)) return canConnect(port, host);
  return (await canConnect(port, '127.0.0.1')) || (await canConnect(port, '::1'));
}

async function waitForPort(port, timeoutMs, child) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (child && child.exitCode !== null) return false;
    if (await isListening(port)) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

const children = [];
let shuttingDown = false;

function pipeOutput(stream, svc) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const line of lines) {
      // bỏ dòng quảng cáo của dotenv cho đỡ rối
      if (/injected env \(\d+\) from/.test(line)) continue;
      console.log(`${svc.paint(`[${svc.name.padEnd(7)}]`)} ${line}`);
    }
  });
}

function startService(svc) {
  // Node ≥ 20 trên Windows không spawn trực tiếp npm.cmd được → dùng shell.
  const child = spawn(IS_WIN ? 'npm.cmd' : 'npm', svc.args, {
    cwd: svc.cwd,
    shell: IS_WIN,
    env: { ...process.env, FORCE_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pipeOutput(child.stdout, svc);
  pipeOutput(child.stderr, svc);
  child.on('exit', (code) => {
    if (!shuttingDown) log(c.red(`${svc.name} đã dừng (mã ${code}). Các phần còn lại vẫn chạy — Ctrl + C để tắt hết.`));
  });
  children.push({ svc, child });
  return child;
}

function killTree(child) {
  if (child.exitCode !== null) return;
  if (IS_WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGTERM');
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  log('Đang tắt...');
  for (const { child } of children.slice().reverse()) killTree(child);
  log('Đã tắt hết.');
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Gõ q + Enter cũng tắt hết (dự phòng khi Ctrl + C bị terminal nuốt mất).
process.stdin.on('error', () => {});
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
  if (/^\s*(q|quit|exit)\s*$/i.test(line)) shutdown();
});

function ensureDeps(dir, name) {
  if (fs.existsSync(path.join(dir, 'node_modules'))) return;
  log(`${name} chưa có node_modules → chạy npm install (lần đầu sẽ hơi lâu)...`);
  const r = spawnSync(IS_WIN ? 'npm.cmd' : 'npm', ['install'], { cwd: dir, stdio: 'inherit', shell: IS_WIN });
  if (r.status !== 0) { log(c.red(`npm install trong ${name} thất bại.`)); process.exit(1); }
}

function openBrowser(url) {
  const [cmd, args] = IS_WIN ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

async function main() {
  console.log(c.bold('\n  LEARNINGJS — khởi động toàn bộ (Ctrl + C để tắt)\n'));

  if (!fs.existsSync(path.join(BE, '.env'))) {
    log(c.red('Thiếu BE/.env — chép BE/.env.example thành BE/.env rồi điền thông tin.'));
    process.exit(1);
  }

  const dbHost = beEnv.DB_HOST || 'localhost';
  const dbPort = Number(beEnv.DB_PORT) || 3306;
  if (!(await isListening(dbPort, dbHost))) {
    log(c.red(`MySQL không chạy (cổng ${dbPort}). Bật MySQL trước rồi chạy lại.`));
    log(c.gray('  Windows: mở "Services" → tìm MySQL → Start, hoặc chạy (quyền Admin): net start MySQL80'));
    process.exit(1);
  }
  log(c.green(`✔ MySQL đang chạy (cổng ${dbPort})`));

  ensureDeps(BE, 'BE');
  ensureDeps(FE, 'FE');

  for (const svc of SERVICES) {
    if (await isListening(svc.port)) {
      log(c.yellow(`• ${svc.name}: cổng ${svc.port} đã có tiến trình chạy sẵn → bỏ qua (dùng cái đang chạy)`));
      continue;
    }
    log(`→ Bật ${svc.name}...`);
    const child = startService(svc);
    if (await waitForPort(svc.port, svc.timeout, child)) {
      log(c.green(`✔ ${svc.name} sẵn sàng (cổng ${svc.port})`));
    } else {
      log(c.red(`✘ ${svc.name} không lên sau ${svc.timeout / 1000} giây — xem log [${svc.name}] ở trên.`));
      if (svc.name === 'STORAGE') log(c.gray('  Không có MinIO thì video / tệp đính kèm sẽ lỗi, nhưng web vẫn chạy được. Tiếp tục...'));
    }
  }

  console.log('');
  log(c.bold('Mọi thứ đã sẵn sàng:'));
  for (const svc of SERVICES) log(`  ${svc.label.padEnd(22)} ${c.cyan(svc.url)}`);
  log(c.gray('  Tài khoản demo: xem demo.txt · Ctrl + C (hoặc gõ q + Enter) để tắt hết'));
  console.log('');

  if (OPEN_BROWSER) openBrowser(SERVICES[2].url);
  if (!children.length) { log('Mọi dịch vụ đều đã chạy sẵn từ trước — script không bật thêm gì.'); process.exit(0); }
}

main().catch((err) => { console.error(err); shutdown(); });
