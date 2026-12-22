/**
 * npm run share — đưa LearningJS đang chạy trên máy này ra Internet qua Tailscale Funnel (HTTPS, miễn phí, tên cố định).
 *
 *  - https://<máy>.<tailnet>.ts.net       → giao diện (bản build) + API, cùng một cổng nội bộ SHARE_PORT (3100)
 *  - https://<máy>.<tailnet>.ts.net:8443  → object storage (chỉ mở được bằng presigned URL)
 *  - Dùng đúng CSDL, video và AI local của máy dev. API chạy NODE_ENV=production (tắt thanh toán giả lập, log mã OTP).
 *  - ZaloPay sandbox chỉ gọi callback qua http:// mà Funnel chỉ có https → đơn được xác nhận ở trang kết quả (API query).
 *  - Ctrl+C: đóng link công khai và dừng mọi tiến trình đã mở.
 *
 * `npm run share -- --local <tên-miền>`: chạy thử không mở ra Internet, không cần Tailscale.
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const BE = path.join(__dirname, '..');
const FE = path.join(BE, '../FE/hoisted-react');
const DIST = path.join(FE, 'dist');
const PORT = Number(process.env.SHARE_PORT) || 3100;
const LOCAL_API = `localhost:${process.env.PORT || 3001}`;
const LOCAL_S3 = process.env.S3_ENDPOINT || 'http://localhost:9000';
const localHost = process.argv[2] === '--local' ? process.argv[3] || 'demo.example' : null;

const fail = (message) => { console.error(`✘ ${message}`); process.exit(1); };

/* ── Tailscale ─────────────────────────────────────────────────── */
const TAILSCALE = process.platform === 'win32' ? 'C:\\Program Files\\Tailscale\\tailscale.exe' : 'tailscale';
const tailscale = (...args) => spawnSync(TAILSCALE, args, { encoding: 'utf8', timeout: 30_000 });

function publicHost() {
  if (localHost) return localHost;
  const res = tailscale('status', '--json');
  if (res.error?.code === 'ENOENT') fail('Chưa cài Tailscale: https://tailscale.com/download — cài và đăng nhập rồi chạy lại');
  let status;
  try { status = JSON.parse(res.stdout); } catch { fail(`Không đọc được trạng thái Tailscale: ${res.stderr || res.error?.message}`); }
  if (status.BackendState !== 'Running') fail('Tailscale chưa kết nối — mở ứng dụng Tailscale và đăng nhập');
  const name = status.Self?.DNSName?.replace(/\.$/, '');
  if (!name) fail('Chưa bật MagicDNS: https://login.tailscale.com/admin/dns');
  return name;
}

/** Lần đầu, Tailscale in link để bật Funnel cho tài khoản rồi chờ → hiện thẳng ra màn hình. */
function openFunnel(httpsPort, target) {
  const res = spawnSync(TAILSCALE, ['funnel', '--bg', `--https=${httpsPort}`, target], { stdio: 'inherit' });
  if (res.status !== 0) throw new Error(`Không mở được Funnel cổng ${httpsPort} (xem thông báo của Tailscale ở trên)`);
}

/** Nạp sẵn model AI local: lần gọi đầu mất 30–40 s, người hỏi đầu tiên khi Gemini quá tải sẽ phải chờ. */
async function warmLocalAi() {
  const { LLM_PROVIDER, OLLAMA_URL = 'http://127.0.0.1:11434', OLLAMA_MODEL, OLLAMA_NUM_CTX, OLLAMA_KEEP_ALIVE } = process.env;
  if (!OLLAMA_MODEL || !['auto', 'ollama'].includes(LLM_PROVIDER)) return;
  try {
    const res = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Cùng num_ctx với services/llm.js, khác là Ollama nạp lại model
      body: JSON.stringify({ model: OLLAMA_MODEL, messages: [], keep_alive: OLLAMA_KEEP_ALIVE, options: { num_ctx: Number(OLLAMA_NUM_CTX) || 8192 } }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await res.text();
    console.log('✔ AI trên máy đã sẵn sàng (dự phòng khi Gemini quá tải)');
  } catch (err) {
    console.warn(`! AI trên máy chưa chạy (${err.message}) — khi Gemini quá tải, trợ lý sẽ báo lỗi. Mở Ollama hoặc chạy: npm run ai:local`);
  }
}

/* ── Object storage ────────────────────────────────────────────── */
const storageUp = () => fetch(`${LOCAL_S3}/minio/health/live`).then((r) => r.ok, () => false);

async function startStorage(origin) {
  // MinIO chỉ cho phép 1 origin, đặt lúc khởi động → bản đang chạy cho localhost sẽ chặn trang công khai
  if (await storageUp()) fail('MinIO đang chạy (npm run storage) — tắt cửa sổ đó, script này tự bật lại với cấu hình đúng');
  const child = spawn(process.execPath, [path.join(__dirname, 'storage.js')], {
    cwd: BE, stdio: 'ignore', env: { ...process.env, S3_ENDPOINT: LOCAL_S3, FE_ORIGIN: origin },
  });
  for (let i = 0; i < 40; i += 1) {
    if (await storageUp()) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  return fail('MinIO không khởi động được — chạy npm run storage để xem lỗi');
}

/** Windows không chuyển tín hiệu cho tiến trình cháu (storage.js → minio) → dừng cả cây. */
function stopTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
  else child.kill('SIGTERM');
}

/* ── Web + API ─────────────────────────────────────────────────── */
function buildFrontend(origin) {
  console.log('→ Build giao diện…');
  const res = spawnSync(process.execPath, [path.join(FE, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: FE, encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production', VITE_API_URL: origin, VITE_SITE_URL: origin },
  });
  if (res.status !== 0) fail(`Build giao diện lỗi:\n${res.stderr || res.stdout}`);
}

function createServer(origin) {
  const express = require('express');
  const api = require('../src/app');

  // Ảnh trong CSDL lưu URL tuyệt đối của máy dev → đổi sang địa chỉ công khai khi trả về, không sửa CSDL
  api.response.json = function json(body) {
    const text = JSON.stringify(body)?.replaceAll(`http://${LOCAL_API}/uploads/`, `${origin}/uploads/`);
    return this.type('json').send(text);
  };

  const web = express();
  web.disable('x-powered-by');
  web.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN' });
    next();
  });
  web.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y' }),
    (_req, res) => res.sendStatus(404)); // thiếu file: không trả index.html
  web.use(express.static(DIST));
  web.get('*', (_req, res) => res.sendFile(path.join(DIST, 'index.html')));

  return http.createServer((req, res) => {
    if (!/^\/(api\/|uploads\/|sitemap\.xml|health)/.test(req.url)) return web(req, res);
    // Avatar mới cũng lưu theo địa chỉ máy dev như dữ liệu sẵn có → vẫn hiện khi không mở link công khai
    req.headers.host = LOCAL_API;
    req.headers['x-forwarded-proto'] = 'http';
    return api(req, res);
  });
}

async function main() {
  const host = publicHost();
  const origin = `https://${host}`;
  buildFrontend(origin);
  const storage = await startStorage(origin);

  // Phải đặt trước khi nạp src/app (dotenv không ghi đè biến đã có)
  Object.assign(process.env, {
    HLS_MASTER_KEY: require('./deploy-data').currentMasterKey(),
    NODE_ENV: 'production',
    TRUST_PROXY: '1',
    HLS_WORKER: 'inline',
    OLLAMA_KEEP_ALIVE: '24h', // giữ model trong bộ nhớ suốt buổi demo
    FE_ORIGIN: origin,
    S3_PUBLIC_ENDPOINT: `${origin}:8443`,
    ZALOPAY_REDIRECT_URL: `${origin}/payment/result`,
    ZALOPAY_CALLBACK_URL: '',
    VNPAY_RETURN_URL: `${origin}/payment/result`,
  });

  let closing = false;
  const close = (code = 0) => {
    if (closing) return;
    closing = true;
    if (!localHost) for (const port of [443, 8443]) tailscale('funnel', `--https=${port}`, 'off');
    stopTree(storage);
    console.log('\nĐã đóng link công khai.');
    process.exit(code);
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => close());

  try {
    const server = createServer(origin);
    await new Promise((resolve, reject) => server.once('error', reject).listen(PORT, '127.0.0.1', resolve));
    // Mở Funnel trước các job nền: lệnh này chặn tiến trình (lần đầu còn chờ người dùng đồng ý) → kết nối MySQL đang mở bị quá giờ
    if (!localHost) {
      tailscale('funnel', 'reset'); // bỏ cấu hình của tên máy cũ (nếu vừa đổi tên)
      openFunnel(443, `http://127.0.0.1:${PORT}`);
      openFunnel(8443, LOCAL_S3.replace('localhost', '127.0.0.1'));
    }
    require('../src/jobs/expireOrders').startExpireOrdersJob();
    require('../src/jobs/announceLessons').startAnnounceLessonsJob();
    require('../src/services/ai/lesson-index').startIndexer();
    require('../src/services/video/hls').resumePending().catch((err) => console.error('[hls] resume', err.message));

    console.log(`\n✔ ${localHost ? `Chạy thử: http://127.0.0.1:${PORT}` : `Link công khai: ${origin}`}`);
    console.log('  Giữ cửa sổ này mở và đừng để máy ngủ. Ctrl+C để đóng link.\n');
    warmLocalAi();
  } catch (err) {
    console.error('✘', err.message);
    close(1);
  }
}

if (fs.existsSync(path.join(FE, 'node_modules'))) main().catch((err) => fail(err.message));
else fail('Chưa cài thư viện giao diện: cd FE/hoisted-react && npm install');
