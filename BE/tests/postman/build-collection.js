/**
 * Sinh bộ test API cho Postman / Newman:
 *   tests/postman/LearningJS.postman_collection.json   (import vào Postman: File → Import)
 *   tests/postman/LearningJS.postman_environment.json  (baseUrl + tài khoản demo)
 * Run: node tests/postman/build-collection.js   (npm run test:postman tự chạy lại file này trước khi test)
 *
 * Bộ này gọi API ĐANG CHẠY (mặc định http://localhost:3001, DB dev) — khác `npm test` (Jest, DB _test riêng).
 * Mọi id (khóa học, bài học) được lấy động từ API nên vẫn chạy sau khi seed lại dữ liệu.
 * Dữ liệu bị tạo thêm: 1 tài khoản học viên postman.hocvien@hoisted.dev (lần chạy đầu) + ghi danh khóa miễn phí,
 * mỗi lần chạy thêm 1 dòng ai_code_reviews (AI nhận xét code). "Chạy thử" code không lưu bài nộp.
 */
const fs = require('fs');
const path = require('path');

const FREE_COURSE = 'javascript-nen-tang';            // khóa miễn phí, giảng viên demo sở hữu
const EXERCISE_LESSON = 'Kiểu dữ liệu và typeof';     // bài có bài tập JavaScript
const QUIZ_LESSON = 'let, const và var';              // bài có quiz
const TS_COURSE = 'typescript-cho-dev-javascript';    // khóa trả phí — học viên demo đã mua
const TS_LESSON = 'Generics';                         // bài có bài tập TypeScript
const TS_SOLUTION = 'function groupBy<T, K extends keyof T>(items: T[], key: K): Record<string, T[]> {\n  const groups: Record<string, T[]> = {};\n  for (const item of items) {\n    const k = String(item[key]);\n    (groups[k] ??= []).push(item);\n  }\n  return groups;\n}';

/* ── Tiện ích dựng request ─────────────────────────────────────── */
const script = (lines) => ({ listen: 'test', script: { type: 'text/javascript', exec: lines } });
const pre = (lines) => ({ listen: 'prerequest', script: { type: 'text/javascript', exec: lines } });
const status = (code) => `pm.test('Mã trạng thái ${code}', () => pm.response.to.have.status(${code}));`;

function req(name, method, url, { token, body, tests = [], prerequest, description } = {}) {
  const header = [];
  if (token) header.push({ key: 'Authorization', value: `Bearer {{${token}}}` });
  if (body !== undefined) header.push({ key: 'Content-Type', value: 'application/json' });
  const raw = `{{baseUrl}}${url}`;
  const [pathPart, query] = url.split('?');
  return {
    name,
    request: {
      method,
      header,
      ...(body !== undefined ? { body: { mode: 'raw', raw: typeof body === 'string' ? body : JSON.stringify(body, null, 2) } } : {}),
      url: {
        raw,
        host: ['{{baseUrl}}'],
        path: pathPart.split('/').filter(Boolean),
        ...(query ? { query: query.split('&').map((kv) => { const [key, value] = kv.split('='); return { key, value }; }) } : {}),
      },
      ...(description ? { description } : {}),
    },
    event: [...(prerequest ? [pre(prerequest)] : []), script(tests)],
  };
}
const folder = (name, description, item) => ({ name, description, item });

/* ── Các nhóm test ─────────────────────────────────────────────── */

const auth = folder('1. Xác thực', 'Đăng ký / đăng nhập, lưu token vào biến để các request sau dùng.', [
  req('Đăng ký học viên Postman (lần đầu 201, các lần sau 409)', 'POST', '/api/auth/register', {
    body: { name: 'Học viên Postman', email: '{{learnerEmail}}', password: '{{learnerPassword}}' },
    tests: [
      "pm.test('Tạo mới (201) hoặc email đã tồn tại (409)', () => pm.expect(pm.response.code).to.be.oneOf([201, 409]));",
      "if (pm.response.code === 201) pm.test('Trả về accessToken', () => pm.expect(pm.response.json().accessToken).to.be.a('string'));",
    ],
  }),
  req('Đăng nhập sai mật khẩu → 401', 'POST', '/api/auth/login', {
    body: { email: '{{learnerEmail}}', password: 'sai-mat-khau-123' },
    tests: [status(401), "pm.test('Không có token', () => pm.expect(pm.response.json().accessToken).to.be.undefined);"],
  }),
  req('Đăng nhập học viên Postman', 'POST', '/api/auth/login', {
    body: { email: '{{learnerEmail}}', password: '{{learnerPassword}}' },
    tests: [
      status(200),
      'const j = pm.response.json();',
      "pm.test('Có accessToken + refreshToken', () => { pm.expect(j.accessToken).to.be.a('string'); pm.expect(j.refreshToken).to.be.a('string'); });",
      "pm.test('Không trả mật khẩu / hash', () => pm.expect(pm.response.text()).to.not.match(/password_hash|\\$2[aby]\\$/));",
      "pm.environment.set('learnerToken', j.accessToken);",
    ],
  }),
  req('Thông tin tài khoản (/me)', 'GET', '/api/auth/me', {
    token: 'learnerToken',
    tests: [status(200), "pm.test('Đúng email, vai trò USER', () => { const j = pm.response.json(); pm.expect(j.email).to.eql(pm.environment.get('learnerEmail')); pm.expect(j.role).to.eql('USER'); });"],
  }),
  req('/me không có token → 401', 'GET', '/api/auth/me', { tests: [status(401)] }),
  req('/me với token giả → 401', 'GET', '/api/auth/me', {
    prerequest: ["pm.environment.set('fakeToken', 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.sai-chu-ky');"],
    token: 'fakeToken',
    tests: [status(401)],
  }),
  req('Đăng nhập học viên demo (đã mua khóa TypeScript)', 'POST', '/api/auth/login', {
    body: { email: '{{demoEmail}}', password: '{{demoPassword}}' },
    tests: [status(200), "pm.environment.set('demoToken', pm.response.json().accessToken);"],
  }),
  req('Đăng nhập giảng viên demo', 'POST', '/api/auth/login', {
    body: { email: '{{instructorEmail}}', password: '{{instructorPassword}}' },
    tests: [status(200), "pm.test('Vai trò INSTRUCTOR', () => pm.expect(pm.response.json().user.role).to.eql('INSTRUCTOR'));", "pm.environment.set('instructorToken', pm.response.json().accessToken);"],
  }),
]);

const catalog = folder('2. Danh mục khóa học (công khai)', 'Không cần đăng nhập. Lấy id khóa / bài học cho các nhóm sau.', [
  req('Danh sách khóa học', 'GET', '/api/courses?limit=50', {
    tests: [
      status(200),
      'const j = pm.response.json();',
      "pm.test('Có danh sách + phân trang', () => { pm.expect(j.courses).to.be.an('array').that.is.not.empty; pm.expect(j.total).to.be.a('number'); });",
      `pm.test('Có khóa miễn phí ${FREE_COURSE}', () => pm.expect(j.courses.map((c) => c.slug)).to.include('${FREE_COURSE}'));`,
      "pm.test('Không có khóa nháp / đã lưu trữ (khóa test AAAAAA đã ẩn)', () => pm.expect(j.courses.map((c) => c.slug)).to.not.include('aaaaaa'));",
    ],
  }),
  req('Chi tiết khóa miễn phí (lấy id bài học)', 'GET', `/api/courses/${FREE_COURSE}`, {
    tests: [
      status(200),
      'const j = pm.response.json();',
      `const ex = j.lessons.find((l) => l.title === '${EXERCISE_LESSON}');`,
      `const qz = j.lessons.find((l) => l.title === '${QUIZ_LESSON}');`,
      "pm.test('Có bài tập và quiz mẫu', () => { pm.expect(ex, 'bài tập').to.exist; pm.expect(qz, 'quiz').to.exist; });",
      "pm.test('Không lộ link / key video', () => pm.expect(pm.response.text()).to.not.match(/video_key|videoUrl|hls_key|hls_prefix|X-Amz-Signature/));",
      "pm.environment.set('freeCourseId', j.course.id); pm.environment.set('exerciseLessonId', ex.id); pm.environment.set('quizLessonId', qz.id);",
    ],
  }),
  req('Chi tiết khóa TypeScript (lấy id bài Generics)', 'GET', `/api/courses/${TS_COURSE}`, {
    tests: [
      status(200),
      'const j = pm.response.json();',
      `const l = j.lessons.find((x) => x.title === '${TS_LESSON}');`,
      "pm.test('Có bài Generics', () => pm.expect(l).to.exist);",
      "pm.environment.set('tsCourseId', j.course.id); pm.environment.set('tsLessonId', l.id);",
    ],
  }),
  req('Khóa không tồn tại → 404', 'GET', '/api/courses/khoa-hoc-khong-ton-tai', { tests: [status(404)] }),
  req("Slug chứa ký tự SQL injection → 404 (không lỗi 500)", 'GET', "/api/courses/x'%20OR%201=1--", {
    tests: [status(404)],
  }),
]);

const learning = folder('3. Học tập: ghi danh, quiz, bài tập JavaScript', 'Học viên Postman ghi danh khóa miễn phí rồi làm quiz / bài tập.', [
  req('Ghi danh khóa miễn phí (201 lần đầu, 200 nếu đã có)', 'POST', '/api/enrollments', {
    token: 'learnerToken', body: '{ "courseId": {{freeCourseId}} }',
    tests: ["pm.test('Ghi danh thành công', () => pm.expect(pm.response.code).to.be.oneOf([200, 201]));", "pm.test('Có enrollmentId', () => pm.expect(pm.response.json().enrollmentId).to.be.a('number'));"],
  }),
  req('Khóa học của tôi có khóa vừa ghi danh', 'GET', '/api/enrollments/me', {
    token: 'learnerToken',
    tests: [status(200), "pm.test('Có khóa miễn phí', () => pm.expect(pm.response.json().enrollments.map((e) => e.courseId)).to.include(Number(pm.environment.get('freeCourseId'))));"],
  }),
  req('Quiz: không lộ đáp án đúng', 'GET', '/api/lessons/{{quizLessonId}}/quiz', {
    token: 'learnerToken',
    tests: [
      status(200),
      'const q = pm.response.json().quiz;',
      "pm.test('Có câu hỏi và phương án', () => pm.expect(q.questions[0].options).to.be.an('array').that.is.not.empty);",
      "pm.test('Không có cờ đáp án đúng', () => pm.expect(pm.response.text()).to.not.match(/is_correct|isCorrect/));",
    ],
  }),
  req('Bài tập: đề + test công khai, KHÔNG có lời giải / test ẩn', 'GET', '/api/lessons/{{exerciseLessonId}}/exercise', {
    token: 'learnerToken',
    tests: [
      status(200),
      'const e = pm.response.json().exercise;',
      "pm.test('Có tên hàm, test công khai, số test ẩn', () => { pm.expect(e.functionName).to.be.a('string'); pm.expect(e.publicTests).to.be.an('array').that.is.not.empty; pm.expect(e.hiddenCount).to.be.a('number'); });",
      "pm.test('Không lộ lời giải', () => pm.expect(pm.response.text()).to.not.match(/solutionCode|solution_code/));",
      "pm.test('Ngôn ngữ javascript', () => pm.expect(e.language).to.eql('javascript'));",
      "pm.environment.set('exerciseFn', e.functionName);",
    ],
  }),
  req('Chạy thử code sai logic → WRONG_ANSWER', 'POST', '/api/lessons/{{exerciseLessonId}}/exercise/run', {
    token: 'learnerToken',
    prerequest: ["pm.environment.set('wrongCode', `function ${pm.environment.get('exerciseFn')}(...args) { return null; }`);"],
    body: '{ "code": "{{wrongCode}}" }',
    tests: [
      status(200),
      'const r = pm.response.json();',
      "pm.test('Sai kết quả', () => pm.expect(r.status).to.eql('WRONG_ANSWER'));",
      "pm.test('Chạy thử chỉ chạy test công khai', () => r.results.forEach((t) => pm.expect(t.hidden).to.eql(false)));",
    ],
  }),
  req('Chạy thử code lỗi cú pháp → COMPILE_ERROR', 'POST', '/api/lessons/{{exerciseLessonId}}/exercise/run', {
    token: 'learnerToken', body: { code: 'function oops( {' },
    tests: [status(200), "pm.test('Lỗi cú pháp', () => pm.expect(pm.response.json().status).to.eql('COMPILE_ERROR'));"],
  }),
  req('Code vòng lặp vô hạn → TIME_LIMIT (sandbox tự dừng)', 'POST', '/api/lessons/{{exerciseLessonId}}/exercise/run', {
    token: 'learnerToken',
    prerequest: ["pm.environment.set('loopCode', `function ${pm.environment.get('exerciseFn')}() { while (true) {} }`);"],
    body: '{ "code": "{{loopCode}}" }',
    tests: [status(200), "pm.test('Quá thời gian', () => pm.expect(pm.response.json().status).to.eql('TIME_LIMIT'));"],
  }),
  req('Code cố đọc process / require → lỗi, không chạm được server', 'POST', '/api/lessons/{{exerciseLessonId}}/exercise/run', {
    token: 'learnerToken',
    prerequest: ["pm.environment.set('evilCode', `function ${pm.environment.get('exerciseFn')}() { return require('fs').readdirSync('/'); }`);"],
    body: '{ "code": "{{evilCode}}" }',
    tests: [status(200), "pm.test('Không chạy được require', () => pm.expect(pm.response.json().status).to.eql('RUNTIME_ERROR'));"],
  }),
  req('Bài của khóa CHƯA mua → 403', 'GET', '/api/lessons/{{tsLessonId}}/exercise', {
    token: 'learnerToken', tests: [status(403)],
  }),
]);

const typescript = folder('4. Bài tập TypeScript (kiểm tra kiểu)', 'Học viên demo đã mua khóa TypeScript.', [
  req('Bài tập TypeScript', 'GET', '/api/lessons/{{tsLessonId}}/exercise', {
    token: 'demoToken',
    tests: [status(200), "pm.test('Ngôn ngữ typescript', () => pm.expect(pm.response.json().exercise.language).to.eql('typescript'));"],
  }),
  req('Code sai kiểu → COMPILE_ERROR kèm số dòng (TS2322)', 'POST', '/api/lessons/{{tsLessonId}}/exercise/run', {
    token: 'demoToken',
    body: { code: 'function groupBy<T>(items: T[], key: keyof T): Record<string, T[]> {\n  return items.length;\n}' },
    tests: [
      status(200),
      'const r = pm.response.json();',
      "pm.test('Lỗi biên dịch', () => pm.expect(r.status).to.eql('COMPILE_ERROR'));",
      "pm.test('Báo dòng 2, mã TS2322', () => pm.expect(r.error).to.match(/^Dòng 2: .*TS2322/));",
    ],
  }),
  req('Code đúng kiểu + đúng logic → ACCEPTED', 'POST', '/api/lessons/{{tsLessonId}}/exercise/run', {
    token: 'demoToken', body: { code: TS_SOLUTION },
    tests: [status(200), "pm.test('Đạt các test công khai', () => pm.expect(pm.response.json().status).to.eql('ACCEPTED'));"],
  }),
]);

const ai = folder('5. AI: tìm kiếm theo nghĩa, lộ trình, nhận xét code', 'Các request có gọi AI thật (Gemini / Ollama) — AI quá tải thì API phải trả lỗi rõ ràng, không treo.', [
  req('Tìm theo nghĩa trong bài học', 'GET', `/api/ai/search?q=${encodeURIComponent('vì sao truy cập biến let trước khi khai báo lại lỗi')}`, {
    token: 'learnerToken',
    tests: [
      status(200),
      'const j = pm.response.json();',
      "pm.test('Tìm theo nghĩa (embedding)', () => pm.expect(j.mode).to.eql('semantic'));",
      "pm.test('Có kết quả, bài đã ghi danh có đoạn trích', () => { pm.expect(j.results).to.not.be.empty; const open = j.results.filter((r) => r.accessible); open.forEach((r) => pm.expect(r.snippet).to.be.a('string')); });",
      "pm.test('Bài của khóa chưa mua không lộ nội dung', () => j.results.filter((r) => !r.accessible).forEach((r) => pm.expect(r.snippet).to.eql(null)));",
      "pm.test('Không trả nguyên văn đoạn bài học', () => j.results.forEach((r) => pm.expect(r).to.not.have.property('text')));",
    ],
  }),
  req('Câu lạc đề → không có kết quả', 'GET', `/api/ai/search?q=${encodeURIComponent('cách nấu phở bò ngon')}`, {
    token: 'learnerToken',
    tests: [status(200), "pm.test('Không có bài nào', () => pm.expect(pm.response.json().results).to.be.empty);"],
  }),
  req('Câu tìm quá ngắn → 400', 'GET', '/api/ai/search?q=a', { token: 'learnerToken', tests: [status(400)] }),
  req('Tìm kiếm khi chưa đăng nhập → 401', 'GET', '/api/ai/search?q=closure', { tests: [status(401)] }),
  req('Lộ trình học (theo luật hoặc bản AI đã lưu)', 'GET', '/api/ai/learning-path', {
    token: 'learnerToken',
    tests: [
      status(200),
      'const j = pm.response.json();',
      "pm.test('Có các bước, link nội bộ', () => { pm.expect(j.steps).to.be.an('array').that.is.not.empty; j.steps.forEach((s) => pm.expect(s.link).to.match(/^\\/(learn|courses)\\//)); });",
      "pm.test('Có số liệu tổng quan', () => pm.expect(j.overview.courses).to.be.a('number'));",
    ],
  }),
  req('AI phân tích lộ trình (AI thật)', 'POST', '/api/ai/learning-path', {
    token: 'learnerToken',
    tests: [
      "pm.test('Thành công, hoặc AI quá tải / hết lượt báo lỗi rõ ràng', () => pm.expect(pm.response.code).to.be.oneOf([200, 429, 502, 503, 504]));",
      "if (pm.response.code === 200) pm.test('Do AI tạo, chỉ gồm bước hợp lệ', () => { const j = pm.response.json(); pm.expect(j.generatedBy).to.eql('AI'); j.steps.forEach((s) => pm.expect(s.id).to.match(/^(quiz|exercise|continue|start|course):/)); });",
      "else pm.test('Có thông báo lỗi tiếng Việt', () => pm.expect(pm.response.json().message).to.be.a('string'));",
    ],
  }),
  req('AI nhận xét code sai (AI thật) — không đưa lời giải', 'POST', '/api/lessons/{{exerciseLessonId}}/exercise/review', {
    token: 'learnerToken',
    body: '{ "code": "{{wrongCode}}" }',
    tests: [
      "pm.test('Thành công, hoặc AI quá tải báo lỗi rõ ràng', () => pm.expect(pm.response.code).to.be.oneOf([200, 429, 502, 503, 504]));",
      'if (pm.response.code === 200) {',
      '  const j = pm.response.json();',
      "  pm.test('Kết luận lấy từ test thật: chưa đúng', () => pm.expect(j.verdict).to.eql('incorrect'));",
      "  pm.test('Có nhận xét lỗi', () => pm.expect(j.review.issues).to.be.an('array').that.is.not.empty);",
      "  pm.test('Không có khối code nhiều dòng (không viết lời giải)', () => pm.expect(JSON.stringify(j.review)).to.not.match(/```[^`]*\\\\n[^`]*\\\\n[^`]*\\\\n/));",
      "  pm.test('Test ẩn chỉ báo đạt / không', () => j.result.results.filter((t) => t.hidden).forEach((t) => pm.expect(t).to.not.have.property('expected')));",
      '}',
    ],
  }),
]);

const instructor = folder('6. Giảng viên: phân tích học tập & phân quyền', 'Giảng viên chỉ xem được số liệu khóa của chính mình.', [
  req('Danh sách khóa của giảng viên', 'GET', '/api/instructor/courses', {
    token: 'instructorToken',
    tests: [
      status(200),
      'const list = pm.response.json().courses ?? pm.response.json();',
      `const own = list.find((c) => c.slug === '${FREE_COURSE}');`,
      "pm.test('Có khóa của mình', () => pm.expect(own).to.exist);",
      "pm.environment.set('ownCourseId', own.id);",
    ],
  }),
  req('Phân tích học tập khóa của mình', 'GET', '/api/instructor/courses/{{ownCourseId}}/analytics', {
    token: 'instructorToken',
    tests: [
      status(200),
      'const j = pm.response.json();',
      "pm.test('Có tổng quan, theo bài, câu hay sai', () => { pm.expect(j.overview.students).to.be.a('number'); pm.expect(j.lessons).to.be.an('array').that.is.not.empty; pm.expect(j.hardQuestions).to.be.an('array'); });",
      "pm.test('Học viên Postman đã ghi danh được tính', () => pm.expect(j.overview.students).to.be.at.least(1));",
    ],
  }),
  req('Phân tích khóa của giảng viên khác → 404', 'GET', '/api/instructor/courses/{{tsCourseId}}/analytics', {
    token: 'instructorToken', tests: [status(404)],
  }),
  req('Học viên gọi API giảng viên → 403', 'GET', '/api/instructor/courses', { token: 'learnerToken', tests: [status(403)] }),
  req('Học viên gọi API admin → 403', 'GET', '/api/admin/courses', { token: 'learnerToken', tests: [status(403)] }),
]);

const collection = {
  info: {
    name: 'LearningJS API',
    description: 'Bộ test API LearningJS (đồ án tốt nghiệp). Chạy theo thứ tự từ trên xuống: nhóm 1 đăng nhập và lưu token, nhóm 2 lấy id khóa / bài học. '
      + 'Chạy cả bộ: Postman → Run collection, hoặc `npm run test:postman` (Newman, xuất báo cáo HTML).',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  event: [script([
    // Mọi request: phản hồi trong 30 s (request AI có thể chậm khi phải đổi model) và không lộ stack trace
    "pm.test('Phản hồi dưới 30 giây', () => pm.expect(pm.response.responseTime).to.be.below(30000));",
    "pm.test('Không lộ stack trace / lỗi SQL', () => pm.expect(pm.response.text()).to.not.match(/at [\\w.]+ \\(.*\\.js:\\d+|ER_[A-Z_]+|sqlMessage/));",
  ])],
  item: [auth, catalog, learning, typescript, ai, instructor],
};

const environment = {
  name: 'LearningJS — local',
  values: [
    ['baseUrl', 'http://localhost:3001'],
    ['learnerEmail', 'postman.hocvien@hoisted.dev'],
    ['learnerPassword', 'Postman@12345'],
    ['demoEmail', 'demo.hocvien@hoisted.dev'],
    ['demoPassword', 'Demo@12345'],
    ['instructorEmail', 'will.sentance@hoisted.dev'],
    ['instructorPassword', 'Instructor@123'],
  ].map(([key, value]) => ({ key, value, enabled: true })),
  _postman_variable_scope: 'environment',
};

const dir = __dirname;
fs.writeFileSync(path.join(dir, 'LearningJS.postman_collection.json'), `${JSON.stringify(collection, null, 2)}\n`);
fs.writeFileSync(path.join(dir, 'LearningJS.postman_environment.json'), `${JSON.stringify(environment, null, 2)}\n`);
const count = collection.item.reduce((s, f) => s + f.item.length, 0);
console.log(`✔ Đã ghi tests/postman/LearningJS.postman_collection.json — ${collection.item.length} nhóm, ${count} request`);
