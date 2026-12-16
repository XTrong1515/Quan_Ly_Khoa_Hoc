/**
 * Dựng video bài giảng từ lesson.slides: slide HTML chụp bằng Chromium (Playwright) + giọng đọc tiếng Việt
 * Piper + phụ đề theo từng câu → MP4 1080p bằng ffmpeg. Tất cả chạy trên máy, không gửi nội dung ra ngoài.
 *
 * Cài một lần:
 *   npm i -g playwright && npx playwright install chromium
 *   python -m venv .tts/venv && .tts/venv/Scripts/python -m pip install piper-tts
 *   tải vi_VN-vais1000-medium.onnx và .onnx.json vào .tts/ từ https://huggingface.co/rhasspy/piper-voices
 *   (giọng VAIS1000, giấy phép CC BY 4.0 — phải ghi nguồn)
 * Đổi đường dẫn: PIPER_PYTHON, PIPER_VOICE, FFMPEG_PATH.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '../..');
const TTS_DIR = path.join(ROOT, '.tts');
const CACHE_DIR = path.join(TTS_DIR, 'videos');
const FONT_DIR = path.join(ROOT, '../FE/hoisted-react/public/fonts');
const PYTHON = process.env.PIPER_PYTHON
  || ['venv/Scripts/python.exe', 'venv/bin/python'].map((p) => path.join(TTS_DIR, p)).find((p) => fs.existsSync(p));
const VOICE = process.env.PIPER_VOICE || path.join(TTS_DIR, 'vi_VN-vais1000-medium.onnx');
const VERSION = 1; // tăng khi đổi cách dựng để bỏ video cũ trong cache
const SENTENCE_PAUSE = 0.35;
const SLIDE_PAUSE = 0.9;

// Màu theo ảnh bìa khóa học (FE: components/course-thumb.jsx)
const SWATCHES = {
  yellow: ['#1E1B12', '#F2D35B'], indigo: ['#131A2E', '#93B6FF'], rose: ['#231519', '#FF9AAE'],
  green: ['#11201A', '#74E0B4'], violet: ['#1B1729', '#C3B4FD'], sky: ['#10202A', '#82D4FA'],
};

/* ── Lời giảng viết theo cách ĐỌC; phụ đề hiện theo cách VIẾT ──── */
const CAPTION = [
  [/\bn log n là\b/g, 'n log n là'], [/O của n bình phương/g, 'O(n²)'], [/O của n log n/g, 'O(n log n)'],
  [/O của n/g, 'O(n)'], [/O của một/g, 'O(1)'], [/todos chấm v1/g, 'todos.v1'],
  [/document createElement/g, 'document.createElement'], [/aria (live|invalid)/g, 'aria-$1'],
  [/Object fromEntries/g, 'Object.fromEntries'], [/JSON (parse|stringify)/g, 'JSON.$1'],
  [/event target/g, 'event.target'],
];
const SPOKEN = [[/Node\.js/g, 'Node js'], [/DevTools/g, 'Dev Tools'], [/DOM/g, 'đom'], [/\bXSS\b/g, 'X S S'],
  [/\bemail\b/gi, 'i meo'], [/\bfile\b/gi, 'phai'], [/\bAPI\b/g, 'ây pi ai'], [/\bVIP\b/g, 'víp']];
const rewrite = (text, rules) => rules.reduce((t, [re, to]) => t.replace(re, to), text);
const sentencesOf = (say) => say.split(/(?<=[.?!])\s+(?=\p{Lu})/u);

/* ── Slide HTML ─────────────────────────────────────────────────── */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const KEYWORDS = 'const|let|var|function|return|if|else|for|of|in|while|new|class|get|set|async|await|import|export|from|try|catch|finally|throw|switch|case|default|typeof|static|this';
const JS_TOKENS = new RegExp([
  '(?<comment>//[^\\n]*|/\\*[\\s\\S]*?\\*/)', '(?<string>\'(?:[^\'\\\\\\n]|\\\\.)*\'|"(?:[^"\\\\\\n]|\\\\.)*"|`(?:[^`\\\\]|\\\\.)*`)',
  `(?<keyword>\\b(?:${KEYWORDS})\\b)`, '(?<number>\\b\\d[\\d_.]*\\b|\\b(?:true|false|null|undefined|Infinity)\\b)', '(?<call>[A-Za-z_$#][\\w$]*(?=\\())',
].join('|'), 'g');
const HTML_TOKENS = /(?<comment><!--[\s\S]*?-->)|(?<string>"[^"]*")|(?<keyword><\/?[a-z][\w-]*|\/?>)/g;

function highlight(code, lang) {
  let out = '';
  let at = 0;
  for (const m of code.matchAll(lang === 'html' ? HTML_TOKENS : JS_TOKENS)) {
    const kind = Object.entries(m.groups).find(([, v]) => v !== undefined)[0];
    out += `${esc(code.slice(at, m.index))}<i class="${kind}">${esc(m[0])}</i>`;
    at = m.index + m[0].length;
  }
  return out + esc(code.slice(at));
}

const fontFace = (family, file) => `@font-face{font-family:"${family}";font-weight:100 900;src:url("${pathToFileURL(path.join(FONT_DIR, file))}")}`;

function slideHtml({ course, section, no, lesson, slide, index }) {
  const [bg, ink] = SWATCHES[course.thumb] ?? SWATCHES.indigo;
  const isCover = index === 0 && !slide.code;
  const codeLines = slide.code?.split('\n') ?? [];
  // Cỡ chữ code theo bề rộng (JetBrains Mono: 1 ký tự ≈ 0,6em); fitCode() co tiếp nếu tràn chiều cao
  const codeSize = Math.min(40, Math.floor(1580 / (0.6 * Math.max(1, ...codeLines.map((l) => l.length)))));
  const steps = lesson.slides.map((_, i) => `<b class="${i <= index ? 'on' : ''}"></b>`).join('');
  return `<!doctype html><meta charset="utf-8"><style>
    ${fontFace('Inter', 'inter-latin-wght-normal.woff2')}
    ${fontFace('InterVi', 'inter-vietnamese-wght-normal.woff2')}
    ${fontFace('InterExt', 'inter-latin-ext-wght-normal.woff2')}
    ${fontFace('Mono', 'jetbrains-mono-latin-wght-normal.woff2')}
    ${fontFace('MonoVi', 'jetbrains-mono-vietnamese-wght-normal.woff2')}
    *{box-sizing:border-box;margin:0}
    body{width:1920px;height:1080px;background:${bg};color:#F4F5F9;font-family:Inter,InterVi,InterExt,"Segoe UI",sans-serif;overflow:hidden;position:relative}
    header{position:absolute;left:120px;right:120px;top:56px;display:flex;justify-content:space-between;font-size:26px;color:#A9B0C3}
    main{position:absolute;left:120px;right:120px;top:${isCover ? 210 : 150}px;bottom:240px}
    .no{font:600 30px Mono,monospace;color:${ink};margin-bottom:24px}
    h1{font-size:${isCover ? 88 : 62}px;line-height:1.15;font-weight:700;letter-spacing:-.02em;text-wrap:balance}
    ul{list-style:none;padding:0;margin-top:${isCover ? 56 : 60}px;display:grid;gap:${isCover ? 24 : 34}px}
    li{font-size:${isCover ? 38 : 44}px;line-height:1.35;padding-left:56px;position:relative;color:#DDE1EC}
    li::before{content:"";position:absolute;left:6px;top:.52em;width:18px;height:18px;border-radius:5px;background:${ink}}
    pre{margin-top:28px;padding:26px 44px;border-radius:20px;background:#0C0E13;border:1px solid #ffffff1f;font:500 ${codeSize}px/1.42 Mono,MonoVi,Consolas,monospace;font-variant-ligatures:none;color:#E6E9F2}
    i{font-style:normal}.comment{color:#8C94A8}.string{color:#A5E3A0}.keyword{color:#C3B4FD}.number{color:#FFC48A}.call{color:#93C5FF}
    #cap{position:absolute;left:120px;right:120px;bottom:74px;height:130px;display:grid;place-items:center;text-align:center;font-size:36px;line-height:1.4;color:#fff;text-wrap:balance}
    footer{position:absolute;left:120px;right:120px;bottom:36px;display:flex;gap:12px}
    footer b{flex:1;height:6px;border-radius:3px;background:#ffffff24}footer b.on{background:${ink}}
  </style>
  <header><span>${esc(course.title)}</span><span>${esc(isCover ? 'LearningJS' : `Bài ${no} · ${lesson.title}`)}</span></header>
  <main>${isCover ? `<p class="no">Bài ${no} · ${esc(section.title.replace(/^Phần \d+:\s*/, ''))}</p>` : ''}
    <h1>${esc(isCover ? lesson.title : slide.title)}</h1>
    ${slide.bullets.length ? `<ul>${slide.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
    ${slide.code ? `<pre>${highlight(slide.code, slide.lang)}</pre>` : ''}
  </main><div id="cap"></div><footer>${steps}</footer>`;
}

/** Chạy trong trang: co chữ code đến khi slide vừa khung. Trả về false nếu phải nhỏ hơn 24px (khó đọc). */
function fitCode() {
  const main = document.querySelector('main').getBoundingClientRect();
  const pre = document.querySelector('pre');
  const fits = () => [...document.querySelectorAll('main > *')]
    .every((el) => el.getBoundingClientRect().bottom <= main.bottom + 1 && el.scrollWidth <= el.clientWidth + 1);
  for (let size = pre ? parseFloat(getComputedStyle(pre).fontSize) : 0; !fits(); size -= 1) {
    if (size <= 24) return false;
    pre.style.fontSize = `${size - 1}px`;
  }
  return true;
}

/* ── Công cụ ngoài ──────────────────────────────────────────────── */
function loadPlaywright() {
  try { return require('playwright'); } catch { /* thử bản cài toàn cục */ }
  try { return require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); } catch {
    throw new Error('Thiếu Playwright: npm i -g playwright && npx playwright install chromium');
  }
}

function runProcess(bin, argv, { input, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, argv, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => { stdout += d; });
    proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve(stdout) : reject(new Error(stderr.trim().split('\n').slice(-3).join(' ')))));
    proc.stdin.on('error', () => {}); // tiến trình con thoát sớm: lỗi thật nằm ở stderr
    proc.stdin.end(input);
  });
}

async function encode(dir, frames, out) {
  // concat demuxer cần lặp lại ảnh cuối thì thời lượng của nó mới được tính
  const list = [...frames.map((f) => `file '${f.file}'\nduration ${f.seconds.toFixed(3)}`), `file '${frames.at(-1).file}'`];
  fs.writeFileSync(path.join(dir, 'frames.txt'), list.join('\n'));
  await runProcess(process.env.FFMPEG_PATH || require('ffmpeg-static'), [
    '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'frames.txt', '-i', 'voice.wav',
    '-vf', 'fps=12,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '24', '-g', '24',
    '-af', 'loudnorm=I=-18:TP=-2', '-ar', '44100', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', out,
  ], { cwd: dir });
}

/** Dựng video cho mọi bài chưa có trong cache. Trả về Map lesson → đường dẫn MP4. */
async function renderVideos(course) {
  const jobs = [];
  const files = new Map();
  let no = 0;
  for (const section of course.sections) {
    for (const lesson of section.lessons) {
      no += 1;
      const hash = crypto.createHash('sha1').update(JSON.stringify([VERSION, course.title, course.thumb, section.title, no, lesson.title, lesson.slides])).digest('hex').slice(0, 10);
      const file = path.join(CACHE_DIR, course.slug, `${String(no).padStart(2, '0')}-${hash}.mp4`);
      files.set(lesson, file);
      if (!fs.existsSync(file)) jobs.push({ course, section, lesson, no, file, dir: `${file}.tmp` });
    }
  }
  if (!jobs.length) return files;
  if (!PYTHON || !fs.existsSync(VOICE)) throw new Error('Thiếu giọng đọc Piper trong BE/.tts — xem cách cài ở đầu database/seed-lib/lesson-video.js, hoặc thêm --no-video');

  const browser = await loadPlaywright().chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await checkLayout(page, jobs); // báo hết slide tràn khung trước khi tốn thời gian dựng
    await renderJobs(page, jobs);
  } finally {
    await browser.close();
  }
  return files;
}

/** Mở slide bằng file:// để nạp được font trong FE/public. Trả về true khi nội dung vừa khung. */
async function openSlide(page, job, index) {
  const html = path.join(job.dir, 'slide.html');
  fs.writeFileSync(html, slideHtml({ ...job, slide: job.lesson.slides[index], index }));
  await page.goto(pathToFileURL(html).href);
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(fitCode);
}

async function checkLayout(page, jobs) {
  const bad = [];
  for (const job of jobs) {
    fs.rmSync(job.dir, { recursive: true, force: true });
    fs.mkdirSync(job.dir, { recursive: true });
    for (const [i, slide] of job.lesson.slides.entries()) {
      if (!(await openSlide(page, job, i))) bad.push(`${job.lesson.title} / ${slide.title}`);
    }
  }
  if (!bad.length) return;
  for (const job of jobs) fs.rmSync(job.dir, { recursive: true, force: true });
  throw new Error(`Slide tràn khung:\n  - ${bad.join('\n  - ')}`);
}

async function renderJobs(page, jobs) {
  for (const job of jobs) {
    job.lines = job.lesson.slides.flatMap((slide, index) => {
      const sentences = sentencesOf(slide.say);
      return sentences.map((text, i) => ({ index, text, pause: i === sentences.length - 1 ? SLIDE_PAUSE : SENTENCE_PAUSE }));
    });
  }
  const spoken = await runProcess(PYTHON, ['-W', 'ignore', path.join(__dirname, 'tts.py'), VOICE], {
    input: JSON.stringify(jobs.map((j) => ({ out: path.join(j.dir, 'voice.wav'), items: j.lines.map((l) => ({ text: rewrite(l.text, SPOKEN), pause: l.pause })) }))),
  });
  const durations = spoken.trim().split('\n').map((l) => JSON.parse(l));

  for (const [j, job] of jobs.entries()) {
    const frames = [];
    let current = -1;
    for (const [i, line] of job.lines.entries()) {
      if (line.index !== current) {
        current = line.index;
        await openSlide(page, job, current);
      }
      await page.evaluate((t) => { document.querySelector('#cap').textContent = t; }, rewrite(line.text, CAPTION));
      const file = `f${String(i).padStart(3, '0')}.png`;
      await page.screenshot({ path: path.join(job.dir, file) });
      frames.push({ file, seconds: durations[j][i] });
    }
    await encode(job.dir, frames, job.file);
    if (!process.env.KEEP_FRAMES) fs.rmSync(job.dir, { recursive: true, force: true });
    console.log(`  video ${j + 1}/${jobs.length} — ${job.lesson.title} (${Math.round(durations[j].reduce((a, b) => a + b, 0))} s)`);
  }
}

module.exports = { renderVideos };
