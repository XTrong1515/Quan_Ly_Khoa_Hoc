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
  const fallbacks = splitList(process.env.GEMINI_FALLBACK_MODELS ?? 'gemini-flash-lite-latest,gemini-3.5-flash');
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
const resetCooldowns = () => { cooldownUntil.clear(); thinkingRejected.clear(); };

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
  // Model bị Google ngừng / đổi tên (404 NOT_FOUND, "no longer available") → model khác trong chuỗi vẫn dùng được
  if (/\b404\b|NOT_FOUND|no longer available|is not found|not supported for/i.test(text)) {
    console.error('[llm] model unavailable:', String(err?.message ?? err).slice(0, 200));
    return new LlmError('PROVIDER', 'Dịch vụ AI gặp lỗi, vui lòng thử lại', { retryable: true });
  }
  if (/503|UNAVAILABLE|overloaded|high demand|500|INTERNAL/i.test(text)) {
    return new LlmError('OVERLOADED', 'Dịch vụ AI đang quá tải, vui lòng thử lại sau ít phút', { retryable: true });
  }
  // Key sai / hết hạn / bị chặn: model khác cùng nhà cung cấp cũng hỏng, nhưng chế độ auto vẫn chuyển được sang AI local
  if (/API_KEY_INVALID|API key not valid|API key expired|PERMISSION_DENIED|UNAUTHENTICATED|\b40[13]\b/i.test(text)) {
    console.error('[llm] auth error:', err?.status ?? '', String(err?.message ?? err).slice(0, 200));
    return new LlmError('PROVIDER', 'Dịch vụ AI gặp lỗi, vui lòng thử lại', { retryable: true });
  }
  // Luồng trả lời bị đứt giữa chừng (SDK báo "Incomplete JSON segment at the end") cũng là lỗi mạng: chưa gửi chữ nào thì đổi model
  if (/fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network|Incomplete JSON segment|Unexpected end of JSON|premature close|terminated/i.test(`${text} ${err?.cause?.code ?? ''}`)) {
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

/*
 * Model Gemini 3.x mặc định "suy nghĩ" ngầm, và token suy nghĩ tính vào maxOutputTokens → đo được: gemini-3.5-flash
 * dùng 969/1024 token để nghĩ, câu trả lời bị cắt còn ~50 token (finishReason MAX_TOKENS). Trợ lý không cần suy luận
 * dài → mặc định thinkingLevel MINIMAL (GEMINI_THINKING_LEVEL=DEFAULT để giữ mặc định của Google).
 * Model nào từ chối tham số này (400 INVALID_ARGUMENT) thì gọi lại không kèm, và nhớ để lần sau khỏi thử.
 */
const thinkingRejected = new Set();
function geminiThinking(model) {
  const level = (process.env.GEMINI_THINKING_LEVEL ?? 'MINIMAL').trim().toUpperCase();
  if (!level || level === 'DEFAULT' || thinkingRejected.has(model)) return {};
  return { thinkingConfig: { thinkingLevel: level } };
}
async function withThinking(model, request) {
  const thinking = geminiThinking(model);
  try {
    return await request(thinking);
  } catch (err) {
    if (thinking.thinkingConfig && (err?.status === 400 || /INVALID_ARGUMENT/.test(String(err?.message)))) {
      thinkingRejected.add(model);
      return request({});
    }
    throw err;
  }
}

async function geminiStream({ model }, { system, history, message, onDelta, temperature, maxOutputTokens }, signal, markProgress) {
  let text = '';
  let usage = null;
  const stream = await withThinking(model, (thinking) => getGemini().models.generateContentStream({
    model,
    contents: toContents(history, message),
    config: { systemInstruction: system, temperature, maxOutputTokens, abortSignal: signal, ...thinking },
  }));
  for await (const chunk of stream) {
    const piece = chunk.text ?? '';
    if (piece) { markProgress(); text += piece; onDelta?.(piece); }
    if (chunk.usageMetadata) usage = chunk.usageMetadata;
  }
  return { text, usage: { input: usage?.promptTokenCount ?? null, output: usage?.candidatesTokenCount ?? null } };
}

async function geminiJson({ model }, { system, prompt, schema, temperature }, signal, markProgress) {
  const res = await withThinking(model, (thinking) => getGemini().models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: system, temperature, abortSignal: signal,
      responseMimeType: 'application/json', responseSchema: schema, ...thinking,
    },
  }));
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
 * withMeta: true → trả { value, model } (model đã trả lời) thay vì chỉ value.
 */
async function generateJson({ system, prompt, schema, validate, signal, temperature = 0.3, retries = 1, withMeta = false }) {
  const args = { system, prompt, schema, temperature };
  let lastError = 'Không đọc được kết quả';
  for (let round = 0; round <= retries; round += 1) {
    const { text: raw, model } = await withFallback(
      (entry, attemptSignal, markProgress) => ADAPTERS[entry.provider].json(entry, args, attemptSignal, markProgress),
      signal,
    );
    try {
      const result = validate(JSON.parse(raw));
      if (result.ok) return withMeta ? { value: result.value, model } : result.value;
      lastError = result.error;
    } catch {
      lastError = 'AI trả về JSON không hợp lệ';
    }
  }
  throw new LlmError('BAD_OUTPUT', lastError);
}

/* ── Embedding (tìm kiếm ngữ nghĩa) ───────────────────────────── */

/*
 * Vector của các model khác nhau KHÔNG so sánh được với nhau → mỗi vector lưu kèm nhãn model
 * (vd. "gemini/gemini-embedding-001@768", "ollama/embeddinggemma"); câu truy vấn phải được embed
 * bằng đúng model đã dùng cho chỉ mục. EMBED_PROVIDER mặc định theo LLM_PROVIDER; "off" = chỉ tìm theo từ khóa.
 */
const EMBED_DIMS = () => Number(process.env.EMBED_DIMS) || 768;
const EMBED_TIMEOUT_MS = () => Number(process.env.EMBED_TIMEOUT_MS) || 20_000;
const GEMINI_EMBED_BATCH = 100;

function embedChain() {
  const raw = (process.env.EMBED_PROVIDER || providerMode()).trim().toLowerCase();
  if (raw === 'off') return [];
  const mode = ['gemini', 'ollama', 'auto'].includes(raw) ? raw : 'gemini';
  const chain = [];
  if (mode !== 'ollama' && process.env.GEMINI_API_KEY) {
    const model = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001';
    chain.push({ provider: 'gemini', model, label: `gemini/${model}@${EMBED_DIMS()}` });
  }
  if (mode === 'ollama' || mode === 'auto') {
    const model = process.env.OLLAMA_EMBED_MODEL || 'embeddinggemma';
    chain.push({ provider: 'ollama', model, label: `ollama/${model}` });
  }
  return chain;
}

/** Chuẩn hóa độ dài 1 → cosine = tích vô hướng. */
function normalizeVector(values) {
  const v = Float32Array.from(values);
  let sum = 0;
  for (let i = 0; i < v.length; i += 1) sum += v[i] * v[i];
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < v.length; i += 1) v[i] /= norm;
  return v;
}

async function geminiEmbed({ model }, texts, task, signal) {
  const out = [];
  for (let i = 0; i < texts.length; i += GEMINI_EMBED_BATCH) {
    const res = await getGemini().models.embedContent({
      model,
      contents: texts.slice(i, i + GEMINI_EMBED_BATCH),
      config: {
        taskType: task === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
        outputDimensionality: EMBED_DIMS(),
        abortSignal: signal,
      },
    });
    out.push(...res.embeddings.map((e) => e.values));
  }
  return out;
}

async function ollamaEmbed({ model }, texts, task, signal) {
  // embeddinggemma được huấn luyện với tiền tố theo nhiệm vụ (truy vấn ↔ tài liệu)
  const prefixed = /embeddinggemma/i.test(model)
    ? texts.map((t) => (task === 'query' ? `task: search result | query: ${t}` : `title: none | text: ${t}`))
    : texts;
  const res = await fetch(`${ollamaUrl()}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input: prefixed, keep_alive: process.env.OLLAMA_KEEP_ALIVE || '30m' }),
    signal,
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    if (res.status === 404) {
      console.error(`[llm] Ollama chưa có model embedding "${model}" — chạy: ollama pull ${model}`);
      throw new LlmError('PROVIDER', 'Model embedding local chưa được tải', { retryable: true });
    }
    throw Object.assign(new Error(`${res.status} ${raw.slice(0, 300)}`), { status: res.status });
  }
  const data = await res.json();
  return data.embeddings;
}

const EMBED_ADAPTERS = { gemini: geminiEmbed, ollama: ollamaEmbed };

/**
 * Embed nhiều đoạn văn. task: 'document' (đánh chỉ mục) | 'query' (câu tìm kiếm).
 * only: danh sách nhãn model được phép dùng (để truy vấn khớp model của chỉ mục); bỏ trống = theo chuỗi cấu hình.
 * Trả { label, vectors: Float32Array[] (đã chuẩn hóa) }. Không model nào dùng được → LlmError.
 */
async function embed({ texts, task = 'document', only = null, signal, timeoutMs = null } = {}) {
  const list = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t ?? '').slice(0, 8000));
  const chain = embedChain().filter((e) => !only || only.includes(e.label));
  if (!chain.length) throw new LlmError('NOT_CONFIGURED', 'Chưa cấu hình model embedding');
  if (!list.length) return { label: chain[0].label, vectors: [] };
  let lastError;
  for (const entry of chain) {
    if ((cooldownUntil.get(`embed:${entry.label}`) ?? 0) > Date.now() && chain.length > 1) continue;
    // Lỗi mạng / quá tải thoáng qua là thường gặp → thử lại 1 lần cùng model trước khi bỏ qua
    for (let attempt = 0; attempt < 2; attempt += 1) {
      // Đánh chỉ mục: chờ lâu (model local lần đầu phải nạp); câu hỏi người dùng: timeoutMs ngắn để kịp chuyển model
      const limit = timeoutMs ?? (entry.provider === 'ollama' ? Math.max(EMBED_TIMEOUT_MS(), 60_000) : EMBED_TIMEOUT_MS());
      const timeout = AbortSignal.timeout(entry.provider === 'ollama' && timeoutMs ? Math.max(timeoutMs, 30_000) : limit);
      const sig = signal ? AbortSignal.any([timeout, signal]) : timeout;
      try {
        const raw = await EMBED_ADAPTERS[entry.provider](entry, list, task, sig);
        if (!Array.isArray(raw) || raw.length !== list.length) throw new LlmError('BAD_OUTPUT', 'Embedding trả về sai số lượng');
        cooldownUntil.delete(`embed:${entry.label}`);
        return { label: entry.label, vectors: raw.map(normalizeVector) };
      } catch (err) {
        lastError = classify(err, { attemptTimedOut: timeout.aborted, totalSignal: timeout, userSignal: signal });
        if (lastError.code === 'ABORTED') throw lastError;
        if (attempt === 0 && ['NETWORK', 'OVERLOADED'].includes(lastError.code)) { await sleep(BACKOFF_MS, signal); continue; }
        cooldownUntil.set(`embed:${entry.label}`, Date.now() + COOLDOWN_MS);
        break;
      }
    }
  }
  throw lastError ?? new LlmError('PROVIDER', 'Không tạo được embedding');
}

/** Nhãn các model embedding đang cấu hình (theo thứ tự ưu tiên). */
const embedModels = () => embedChain().map((e) => e.label);

/** HTTP status tương ứng với LlmError (dùng chung cho các controller). */
const httpStatusOf = (err) => ({
  NOT_CONFIGURED: 503, OVERLOADED: 503, NETWORK: 503, TIMEOUT: 504, RATE_LIMITED: 429, BAD_OUTPUT: 502, ABORTED: 499,
}[err.code] ?? 502);

module.exports = {
  LlmError, isConfigured, streamChat, generateJson, httpStatusOf, modelChain, providerMode, ollamaUrl, ollamaModels,
  toJsonSchema, resetCooldowns, embed, embedModels, normalizeVector,
};
