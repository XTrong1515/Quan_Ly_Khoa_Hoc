/**
 * Chuẩn bị AI local (Ollama) cho trợ lý AI: bật server nếu chưa chạy, tải model còn thiếu, nạp thử + đo tốc độ.
 * Run: npm run ai:local
 *
 * - Cài Ollama: https://ollama.com/download (Windows: OllamaSetup.exe — tự chạy nền khi đăng nhập).
 * - Model: OLLAMA_MODEL (+ OLLAMA_FALLBACK_MODELS) trong .env, mặc định qwen3:4b-instruct (~2.5 GB; GPU 4 GB chạy ~20 token/s).
 * - Bật cho BE: LLM_PROVIDER=auto (Gemini → local khi Gemini lỗi) hoặc LLM_PROVIDER=ollama (chỉ local).
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const llm = require('../src/services/llm');

const base = llm.ollamaUrl();
const models = llm.ollamaModels();

const api = async (p, init) => {
  const res = await fetch(`${base}${p}`, { ...init, headers: { 'Content-Type': 'application/json' } });
  if (!res.ok) throw new Error(`${p} → HTTP ${res.status} ${await res.text().catch(() => '')}`);
  return res;
};
const reachable = () => api('/api/version').then((r) => r.json()).catch(() => null);

function findBinary() {
  if (process.env.OLLAMA_BIN) return process.env.OLLAMA_BIN;
  const candidates = process.platform === 'win32'
    ? [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'Ollama', 'ollama.exe')]
    : ['/usr/local/bin/ollama', '/usr/bin/ollama', '/opt/homebrew/bin/ollama'];
  return candidates.find((p) => fs.existsSync(p)) ?? 'ollama'; // cuối cùng thử theo PATH
}

async function ensureServer() {
  let version = await reachable();
  if (version) return version;
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)) {
    throw new Error(`Không kết nối được Ollama tại ${base} (máy khác — hãy bật server ở máy đó)`);
  }
  const bin = findBinary();
  console.log(`Ollama chưa chạy → khởi động: ${bin} serve`);
  const child = spawn(bin, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
  for (let i = 0; i < 30 && !version; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    version = await reachable();
  }
  if (!version) throw new Error('Không khởi động được Ollama — cài tại https://ollama.com/download hoặc đặt OLLAMA_BIN');
  return version;
}

async function pull(model) {
  console.log(`Tải model ${model}…`);
  const res = await api('/api/pull', { method: 'POST', body: JSON.stringify({ model, stream: true }) });
  const decoder = new TextDecoder();
  let buffer = '';
  let last = '';
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const ev = JSON.parse(line);
      if (ev.error) throw new Error(ev.error);
      const pct = ev.total ? ` ${Math.floor((ev.completed ?? 0) / ev.total * 100)}%` : '';
      const msg = `  ${ev.status}${pct}`;
      if (msg !== last) { process.stdout.write(`\r${msg.padEnd(60)}`); last = msg; }
    }
  }
  process.stdout.write('\n');
}

async function warmUp(model) {
  const t0 = Date.now();
  const res = await api('/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      model, stream: false, keep_alive: process.env.OLLAMA_KEEP_ALIVE || '30m',
      messages: [{ role: 'user', content: 'Giải thích ngắn gọn (2 câu) closure trong JavaScript.' }],
      options: { num_predict: 160, num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 8192 },
    }),
  });
  const r = await res.json();
  const tps = r.eval_duration ? (r.eval_count / (r.eval_duration / 1e9)).toFixed(1) : '?';
  const { models: loaded = [] } = await api('/api/ps').then((x) => x.json()).catch(() => ({}));
  const info = loaded.find((m) => m.name === model || m.model === model);
  const gpu = info?.size ? `${Math.round((info.size_vram / info.size) * 100)}% trên GPU, ${(info.size / 1e9).toFixed(1)} GB` : '?';
  console.log(`✔ ${model}: ${Date.now() - t0} ms (gồm nạp model) · ${tps} token/s · ${gpu}`);
  console.log(`  → ${r.message?.content?.trim().replace(/\s+/g, ' ').slice(0, 220)}`);
}

(async () => {
  const version = await ensureServer();
  console.log(`Ollama ${version.version} tại ${base}`);
  const { models: have = [] } = await api('/api/tags').then((r) => r.json());
  const names = new Set(have.flatMap((m) => [m.name, m.model]));
  for (const m of models) {
    if (names.has(m) || names.has(`${m}:latest`)) console.log(`✔ đã có ${m}`);
    else await pull(m);
  }
  // Model embedding local (tìm kiếm ngữ nghĩa / RAG khi Gemini không dùng được)
  const embedModel = process.env.OLLAMA_EMBED_MODEL || 'embeddinggemma';
  if (names.has(embedModel) || names.has(`${embedModel}:latest`)) console.log(`✔ đã có ${embedModel} (embedding)`);
  else await pull(embedModel);
  for (const m of models) await warmUp(m);
  console.log(`\nChuỗi model hiện tại (LLM_PROVIDER=${llm.providerMode()}): ${llm.modelChain().join(' → ') || '(trống)'}`);
  if (llm.providerMode() === 'gemini') console.log('Đặt LLM_PROVIDER=auto hoặc ollama trong BE/.env để BE dùng AI local.');
})().catch((err) => { console.error(`✘ ${err.message}`); process.exit(1); });
