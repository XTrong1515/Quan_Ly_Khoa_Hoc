/**
 * Đọc file khóa học dạng văn bản (seed-data/courses/*.course) → object dùng cho seed-lib/courses.js.
 *
 *   @@course                     JSON: title, slug, short, level, category, instructor, price…, about
 *   @@section Tên phần
 *   @@lesson Tên bài | preview   "| preview" = cho xem trước
 *   @@slides                     mỗi slide: "# tiêu đề", "- ý", khối ```js, "> lời giảng"
 *   @@content                    tài liệu bài học (Markdown, hiển thị bằng LessonProse)
 *   @@quiz 70                    "? câu hỏi" (một đáp án) | "?? câu hỏi" (nhiều), "+ đúng", "- sai"
 *   @@exercise tênHàm | Tiêu đề  đề bài (Markdown), rồi @@starter, @@solution
 *   @@tests                      mỗi dòng JSON [[tham số…], kết quả]; "~" ở đầu = test ẩn
 */
const fs = require('fs');

function parseSlides(text, where) {
  const slides = [];
  let slide = null;
  let fence = null;
  for (const line of text.split('\n')) {
    if (fence) {
      if (line.startsWith('```')) { slide.code = fence.join('\n'); fence = null; } else fence.push(line);
    } else if (line.startsWith('# ')) {
      slide = { title: line.slice(2).trim(), bullets: [], code: null, lang: null, say: '' };
      slides.push(slide);
    } else if (line.startsWith('```')) { slide.lang = line.slice(3).trim(); fence = []; }
    else if (line.startsWith('- ')) slide.bullets.push(line.slice(2).trim());
    else if (line.startsWith('> ')) slide.say = `${slide.say} ${line.slice(2).trim()}`.trim();
    else if (line.trim()) throw new Error(`${where}: dòng slide không hiểu được: "${line}"`);
  }
  for (const s of slides) if (!s.say) throw new Error(`${where}: slide "${s.title}" thiếu lời giảng`);
  return slides;
}

function parseQuiz(text, passScore, where) {
  const questions = [];
  for (const line of text.split('\n').filter((l) => l.trim())) {
    const m = /^(\?\?|\?|\+|-) (.+)$/.exec(line);
    if (!m) throw new Error(`${where}: dòng quiz không hiểu được: "${line}"`);
    if (m[1].startsWith('?')) questions.push({ q: m[2].trim(), type: m[1] === '??' ? 'multiple' : 'single', options: [] });
    else questions.at(-1).options.push([m[2].trim(), m[1] === '+']);
  }
  return { passScore: Number(passScore) || 70, questions };
}

const parseTests = (text, where) => text.split('\n').filter((l) => l.trim()).map((line) => {
  const hidden = line.startsWith('~');
  try {
    const [input, expected] = JSON.parse(hidden ? line.slice(1) : line);
    return [input, expected, hidden];
  } catch (err) {
    throw new Error(`${where}: test không phải JSON hợp lệ: ${line} (${err.message})`);
  }
});

function parseCourseFile(file) {
  const source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  // "@@" ở đầu dòng mở một khối mới; phần chữ ngay sau là tham số, các dòng dưới là nội dung
  const blocks = source.split(/^@@/m).slice(1).map((raw) => {
    const end = raw.indexOf('\n');
    const [, name, arg] = /^(\w+)\s*(.*)$/.exec(raw.slice(0, end === -1 ? undefined : end));
    return { name, arg: arg.trim(), body: end === -1 ? '' : raw.slice(end + 1).replace(/\s+$/, '') };
  });

  let course = null;
  let lesson = null;
  for (const { name, arg, body } of blocks) {
    const where = `${file}${lesson ? ` / ${lesson.title}` : ''}`;
    const [first, second] = arg.split('|').map((s) => s.trim());
    if (name === 'course') course = { ...JSON.parse(body), sections: [] };
    else if (name === 'section') course.sections.push({ title: arg, lessons: [] });
    else if (name === 'lesson') {
      lesson = { title: first, preview: second === 'preview' };
      course.sections.at(-1).lessons.push(lesson);
    } else if (name === 'slides') lesson.slides = parseSlides(body, where);
    else if (name === 'content') lesson.content = body.trim();
    else if (name === 'quiz') lesson.quiz = parseQuiz(body, arg, where);
    else if (name === 'exercise') lesson.exercise = { functionName: first, title: second, descriptionMd: body.trim() };
    else if (name === 'starter' || name === 'solution') lesson.exercise[name] = `${body}\n`;
    else if (name === 'tests') lesson.exercise.tests = parseTests(body, where);
    else throw new Error(`${where}: khối @@${name} không hợp lệ`);
  }
  return course;
}

module.exports = { parseCourseFile };
