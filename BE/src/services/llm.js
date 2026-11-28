/**
 * Lớp trừu tượng LLM — controller chỉ gọi streamChat / generateJson, không biết nhà cung cấp.
 *
 * Nhà cung cấp (LLM_PROVIDER):
 * - gemini (mặc định): Google Gemini qua @google/genai.
 * - ollama           : chỉ dùng AI chạy local (Ollama, http://127.0.0.1:11434) — không cần Internet / API key.
 * - auto             : Gemini trước, Gemini quá tải / hết quota / mất mạng / chưa có key → tự chuyển sang AI local.
 *
 * Chịu lỗi:
 * - Chuỗi model: GEMINI_MODEL → GEMINI_FALLBACK_MODELS → (auto/ollama) OLLAMA_MODEL → OLLAMA_FALLBACK_MODELS.
 *   Model quá tải (503/429/500) / không kết nối được thì chuyển model kế tiếp — chỉ khi CHƯA gửi chữ nào cho người dùng.
 * - Giới hạn chờ chữ đầu tiên cho mỗi lần thử (LLM_FIRST_TOKEN_TIMEOUT_MS; model local được chờ lâu hơn —
 *   OLLAMA_FIRST_TOKEN_TIMEOUT_MS — vì lần đầu phải nạp model vào VRAM) + giới hạn tổng.
 * - Hủy khi client ngắt kết nối (signal). Lỗi trả về dạng LlmError có code để controller chọn HTTP status.
 */
const { GoogleGenAI } = require('@google/genai');

const TOTAL_TIMEOUT_MS       = Number(process.env.LLM_TIMEOUT_MS) || 60_000;
const FIRST_TOKEN_TIMEOUT_MS = Number(process.env.LLM_FIRST_TOKEN_TIMEOUT_MS) || 15_000;
// Model báo quá tải thì thử lại ngay hiếm khi được → mặc định chuyển luôn sang model kế tiếp
const ATTEMPTS_PER_MODEL     = Number(process.env.LLM_ATTEMPTS_PER_MODEL) || 1;
const BACKOFF_MS             = Number(process.env.LLM_BACKOFF_MS ?? 800);
// AI local chạy trên GPU/CPU của máy chủ: chậm hơn API đám mây, lần gọi đầu còn phải nạp model
const OLLAMA_TIMEOUT_MS             = Number(process.env.OLLAMA_TIMEOUT_MS) || 180_000;
const OLLAMA_FIRST_TOKEN_TIMEOUT_MS = Number(process.env.OLLAMA_FIRST_TOKEN_TIMEOUT_MS) || 90_000;

class LlmError extends Error {
  /** code: NOT_CONFIGURED | TIMEOUT | ABORTED | RATE_LIMITED | OVERLOADED | NETWORK | BAD_OUTPUT | PROVIDER */
  constructor(code, message, { retryable = false } = {}) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

/* ── Cấu hình chuỗi model (đọc env mỗi lần gọi → test / script đổi được lúc chạy) ── */

const providerMode = () => {
  const mode = (process.env.LLM_PROVIDER || 'gemini').trim().toLowerCase();
  return ['gemini', 'ollama', 'auto'].includes(mode) ? mode : 'gemini';
};
const splitList = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const ollamaUrl = () => (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');

function geminiModels() {
  const fallbacks = splitList(process.env.GEMINI_FALLBACK_MODELS ?? 'gemini-flash-lite-latest,gemini-2.5-flash');
  return [...new Set([process.env.GEMINI_MODEL || 'gemini-flash-latest', ...fallbacks])];
}
function ollamaModels() {
  return [...new Set([process.env.OLLAMA_MODEL || 'qwen3:4b-instruct', ...splitList(process.env.OLLAMA_FALLBACK_MODELS)])];
}

/** [{ provider, model, label }] theo thứ tự ưu tiên. label là tên hiển thị / khóa circuit breaker. */
function providerChain() {
  const mode = providerMode();
  const cloud = mode !== 'ollama' && process.env.GEMINI_API_KEY
    ? geminiModels().map((model) => ({ provider: 'gemini', model, label: model }))
    : [];
  const local = mode === 'ollama' || mode === 'auto'
    ? ollamaModels().map((model) => ({ provider: 'ollama', model, label: `ollama/${model}` }))
    : [];
  return [...cloud, ...local];
}

const isConfigured = () => providerChain().length > 0;
/** Danh sách model theo thứ tự ưu tiên (tên hiển thị; model local có tiền tố "ollama/"). */
const modelChain = () => providerChain().map((e) => e.label);

let client;
function getGemini() {
  if (!process.env.GEMINI_API_KEY) throw new LlmError('NOT_CONFIGURED', 'Chưa cấu hình GEMINI_API_KEY');
  if (!client) client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

/*
 * Circuit breaker: model vừa lỗi quá tải / hết quota / treo → tạm bỏ qua LLM_COOLDOWN_MS
 * để các request sau không phải chờ timeout của model đang chết.
 */
const COOLDOWN_MS = Number(process.env.LLM_COOLDOWN_MS) || 60_000;
const cooldownUntil = new Map();
function availableEntries() {
  const chain = providerChain();
  const ready = chain.filter((e) => (cooldownUntil.get(e.label) ?? 0) <= Date.now());
  return ready.length ? ready : chain; // tất cả đang nghỉ → vẫn thử cả chuỗi
}
const resetCooldowns = () => cooldownUntil.clear();

const sleep = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

/** Chuẩn hóa lỗi SDK / HTTP → LlmError (đánh dấu lỗi nào nên thử lại / đổi model). */
function classify(err, { attemptTimedOut, totalSignal, userSignal }) {
  if (err instanceof LlmError) return err;
  if (userSignal?.aborted) return new LlmError('ABORTED', 'Đã hủy');
  if (totalSignal.aborted) return new LlmError('TIMEOUT', 'AI phản hồi quá lâu, vui lòng thử lại');
  if (attemptTimedOut) return new LlmError('TIMEOUT', 'AI phản hồi quá lâu', { retryable: true });
  const text = `${err?.status ?? ''} ${err?.message ?? ''}`;
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(text)) {
    return new LlmError('RATE_LIMITED', 'Trợ lý AI đang hết lượt miễn phí, vui lòng thử lại sau ít phút', { retryable: true });
  }
  if (/503|UNAVAILABLE|overloaded|high demand|500|INTERNAL/i.test(text)) {
    return new LlmError('OVERLOADED', 'Dịch vụ AI đang quá tải, vui lòng thử lại sau ít phút', { retryable: true });
  }
  // Key sai / hết hạn / bị chặn: model khác cùng nhà cung cấp cũng hỏng, nhưng chế độ auto vẫn chuyển được sang AI local
  if (/API_KEY_INVALID|API key not valid|API key expired|PERMISSION_DENIED|UNAUTHENTICATED|\b40[13]\b/i.test(text)) {
    console.error('[llm] auth error:', err?.status ?? '', String(err?.message ?? err).slice(0, 200));
    return new LlmError('PROVIDER', 'Dịch vụ AI gặp lỗi, vui lòng thử lại', { retryable: true });
  }
  if (/fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network/i.test(`${text} ${err?.cause?.code ?? ''}`)) {
    return new LlmError('NETWORK', 'Không kết nối được dịch vụ AI', { retryable: true });
  }
  console.error('[llm] provider error:', err?.status ?? '', String(err?.message ?? err).slice(0, 300));
  return new LlmError('PROVIDER', 'Dịch vụ AI gặp lỗi, vui lòng thử lại');
}

/**
 * Chạy fn(entry, attemptSignal, markProgress) qua chuỗi model / lần thử.
 * markProgress() báo đã có dữ liệu gửi cho người dùng → từ đó lỗi không được thử lại nữa.
 */
async function withFallback(fn, userSignal) {
  const entries = availableEntries();
  if (!entries.length) throw new LlmError('NOT_CONFIGURED', 'Trợ lý AI chưa được cấu hình');
  const hasLocal = entries.some((e) => e.provider === 'ollama');
  const totalSignal = AbortSignal.timeout(hasLocal ? Math.max(TOTAL_TIMEOUT_MS, OLLAMA_TIMEOUT_MS) : TOTAL_TIMEOUT_MS);
  let lastError;
  for (const entry of entries) {
    const firstTokenMs = entry.provider === 'ollama' ? OLLAMA_FIRST_TOKEN_TIMEOUT_MS : FIRST_TOKEN_TIMEOUT_MS;
    for (let attempt = 0; attempt < ATTEMPTS_PER_MODEL; attempt += 1) {
      const attemptCtl = new AbortController();
      let attemptTimedOut = false;
      const firstTokenTimer = setTimeout(() => { attemptTimedOut = true; attemptCtl.abort(); }, firstTokenMs);
      let progressed = false;
      const markProgress = () => { if (!progressed) { progressed = true; clearTimeout(firstTokenTimer); } };
      const signal = AbortSignal.any([attemptCtl.signal, totalSignal, ...(userSignal ? [userSignal] : [])]);
      try {
        const result = await fn(entry, signal, markProgress);
        cooldownUntil.delete(entry.label);
        return { ...result, model: entry.label, provider: entry.provider };
      } catch (err) {
        lastError = classify(err, { attemptTimedOut, totalSignal, userSignal });
        if (lastError.retryable) cooldownUntil.set(entry.label, Date.now() + COOLDOWN_MS);
        if (progressed || !lastError.retryable) throw lastError;
        if (attempt < ATTEMPTS_PER_MODEL - 1) await sleep(BACKOFF_MS * (attempt + 1), userSignal);
      } finally {
        clearTimeout(firstTokenTimer);
      }
      if (userSignal?.aborted) throw new LlmError('ABORTED', 'Đã hủy');
    }
  }
  throw lastError ?? new LlmError('PROVIDER', 'Dịch vụ AI gặp lỗi');
}

/* ── Gemini ───────────────────────────────────────────────────── */

/** history: [{ role: 'user' | 'assistant', content }] → định dạng contents của Gemini */
const toContents = (history, message) => [
  ...history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
  { role: 'user', parts: [{ text: message }] },
];

async function geminiStream({ model }, { system, history, message, onDelta, temperature, maxOutputTokens }, signal, markProgress) {
  let text = '';
  let usage = null;
  const stream = await getGemini().models.generateContentStream({
    model,
    contents: toContents(history, message),
    config: { systemInstruction: system, temperature, maxOutputTokens, abortSignal: signal },
  });
  for await (const chunk of stream) {
    const piece = chunk.text ?? '';
    if (piece) { markProgress(); text += piece; onDelta?.(piece); }
    if (chunk.usageMetadata) usage = chunk.usageMetadata;
  }
  return { text, usage: { input: usage?.promptTokenCount ?? null, output: usage?.candidatesTokenCount ?? null } };
}

async function geminiJson({ model }, { system, prompt, schema, temperature }, signal, markProgress) {
  const res = await getGemini().models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: system, temperature, abortSignal: signal,
      responseMimeType: 'application/json', responseSchema: schema,
    },
  });
  markProgress();
  return { text: res.text };
}

/* ── Ollama (AI local) — REST API /api/chat, stream NDJSON ─────── */

/**
 * Schema kiểu Gemini (type: 'OBJECT' | 'STRING' …, nullable) → JSON Schema chuẩn cho `format` của Ollama
 * (structured output: Ollama ép đầu ra theo grammar sinh từ schema).
 */
function toJsonSchema(schema) {
  if (Array.isArray(schema)) return schema.map(toJsonSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'propertyOrdering' || key === 'nullable') continue;
    if (key === 'type' && typeof value === 'string') out.type = value.toLowerCase();
    else if (key === 'properties') out.properties = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJsonSchema(v)]));
    else if (key === 'items') out.items = toJsonSchema(value);
    else out[key] = value;
  }
  if (schema.nullable && typeof out.type === 'string') out.type = [out.type, 'null'];
  return out;
}

function ollamaOptions({ temperature, maxOutputTokens }) {
  const options = { temperature, num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 8192 };
  if (maxOutputTokens) options.num_predict = maxOutputTokens;
  return options;
}

/** Gọi /api/chat (stream). Trả async iterator các object NDJSON. Lỗi HTTP → Error có status (classify xử lý). */
async function* ollamaChat(model, body, signal) {
  const payload = { model, stream: true, keep_alive: process.env.OLLAMA_KEEP_ALIVE || '30m', ...body };
  // Model "thinking" (qwen3, deepseek-r1…): OLLAMA_THINK=false để tắt phần suy nghĩ — model thường không nhận cờ này
  if (process.env.OLLAMA_THINK) payload.think = process.env.OLLAMA_THINK === 'true';
  const res = await fetch(`${ollamaUrl()}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let detail = raw;
    try { detail = JSON.parse(raw).error ?? raw; } catch { /* body không phải JSON */ }
    if (res.status === 404) {
      console.error(`[llm] Ollama chưa có model "${model}" — chạy: ollama pull ${model} (hoặc npm run ai:local)`);
      throw new LlmError('PROVIDER', 'Model AI local chưa được tải', { retryable: true });
    }
    throw Object.assign(new Error(`${res.status} ${String(detail).slice(0, 300)}`), { status: res.status });
  }

  const decoder = new TextDecoder();
  let buffer = '';
  const parse = (line) => {
    const obj = JSON.parse(line);
    if (obj.error) throw Object.assign(new Error(`500 ${obj.error}`), { status: 500 });
    return obj;
  };
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield parse(line);
    }
  }
  if (buffer.trim()) yield parse(buffer.trim());
}

async function ollamaStream({ model }, { system, history, message, onDelta, temperature, maxOutputTokens }, signal, markProgress) {
  const messages = [
    ...(system ? [{ role: 'system', content: system }] : []),
    ...history.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'user', content: message },
  ];
  let text = '';
  let usage = { input: null, output: null };
  for await (const chunk of ollamaChat(model, { messages, options: ollamaOptions({ temperature, maxOutputTokens }) }, signal)) {
    const piece = chunk.message?.content ?? '';
    if (piece) { markProgress(); text += piece; onDelta?.(piece); }
    if (chunk.done) usage = { input: chunk.prompt_eval_count ?? null, output: chunk.eval_count ?? null };
  }
  return { text, usage };
}

async function ollamaJson({ model }, { system, prompt, schema, temperature }, signal, markProgress) {
  const jsonSchema = toJsonSchema(schema);
  const hasSchema = jsonSchema && Object.keys(jsonSchema).length > 0;
  // Model nhỏ bám schema tốt hơn khi thấy schema trong prompt (format vẫn ép grammar ở tầng sinh token)
  const guide = hasSchema ? `\n\nChỉ trả về một object JSON đúng schema sau, không thêm chữ nào khác:\n${JSON.stringify(jsonSchema)}` : '';
  const messages = [{ role: 'system', content: `${system ?? ''}${guide}` }, { role: 'user', content: prompt }];
  let text = '';
  // Stream để markProgress sớm: sinh JSON dài trên máy local có thể mất hàng chục giây
  for await (const chunk of ollamaChat(model, { messages, format: hasSchema ? jsonSchema : 'json', options: ollamaOptions({ temperature }) }, signal)) {
    const piece = chunk.message?.content ?? '';
    if (piece) { markProgress(); text += piece; }
  }
  return { text };
}

const ADAPTERS = {
  gemini: { stream: geminiStream, json: geminiJson },
  ollama: { stream: ollamaStream, json: ollamaJson },
};

/* ── API cho controller ───────────────────────────────────────── */

/**
 * Chat có streaming. Gọi onDelta(text) cho từng đoạn; trả { text, usage, latencyMs, model, provider }.
 */
async function streamChat({ system, history = [], message, onDelta, signal, temperature = 0.4, maxOutputTokens = 1024 }) {
  const started = Date.now();
  const args = { system, history, message, onDelta, temperature, maxOutputTokens };
  const result = await withFallback(
    (entry, attemptSignal, markProgress) => ADAPTERS[entry.provider].stream(entry, args, attemptSignal, markProgress),
    signal,
  );
  return { ...result, latencyMs: Date.now() - started };
}

/**
 * Sinh JSON theo schema (structured output) rồi kiểm tra bằng validate(data) → { ok, value, error }.
 * Sai định dạng → gọi lại tối đa `retries` lần; vẫn sai → LlmError BAD_OUTPUT.
 */
async function generateJson({ system, prompt, schema, validate, signal, temperature = 0.3, retries = 1 }) {
  const args = { system, prompt, schema, temperature };
  let lastError = 'Không đọc được kết quả';
  for (let round = 0; round <= retries; round += 1) {
    const { text: raw } = await withFallback(
      (entry, attemptSignal, markProgress) => ADAPTERS[entry.provider].json(entry, args, attemptSignal, markProgress),
      signal,
    );
    try {
      const result = validate(JSON.parse(raw));
      if (result.ok) return result.value;
      lastError = result.error;
    } catch {
      lastError = 'AI trả về JSON không hợp lệ';
    }
  }
  throw new LlmError('BAD_OUTPUT', lastError);
}

/** HTTP status tương ứng với LlmError (dùng chung cho các controller). */
const httpStatusOf = (err) => ({
  NOT_CONFIGURED: 503, OVERLOADED: 503, NETWORK: 503, TIMEOUT: 504, RATE_LIMITED: 429, BAD_OUTPUT: 502, ABORTED: 499,
}[err.code] ?? 502);

module.exports = {
  LlmError, isConfigured, streamChat, generateJson, httpStatusOf, modelChain, providerMode, ollamaUrl, ollamaModels,
  toJsonSchema, resetCooldowns,
};
