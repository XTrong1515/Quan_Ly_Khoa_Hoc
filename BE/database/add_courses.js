/**
 * Thêm các khóa học trong seed-data/courses/*.course vào DB — KHÔNG đụng tới dữ liệu đang có.
 *
 *   node --no-node-snapshot database/add_courses.js               # kiểm tra nội dung, chấm thử bài tập; không ghi gì
 *   node --no-node-snapshot database/add_courses.js --add         # dựng video rồi thêm khóa chưa có (theo slug)
 *   ... --add --no-video          # thêm nhanh, không có video
 *   ... --videos-only             # chỉ dựng video vào .tts/videos để xem trước
 *   ... --add --replace <slug>    # tạo lại khóa đã thêm — chỉ khi chưa có ai đăng ký, mua hay đánh giá
 *
 * Khóa được tạo ở trạng thái DRAFT và chỉ chuyển sang PUBLISHED khi mọi video đã mã hóa HLS xong.
 * `npm run seed:catalog -- --reset` xóa cả các khóa này; chạy lại script để thêm vào.
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');
const storage = require('../src/utils/storage');
const { parseCourseFile } = require('./seed-lib/course-file');
const { lessonsOf, validateCourses, insertCourse, updateTotals, attachVideo } = require('./seed-lib/courses');
const { renderVideos } = require('./seed-lib/lesson-video');

const argv = process.argv.slice(2);
const ADD = argv.includes('--add');
const VIDEOS_ONLY = argv.includes('--videos-only');
const WITH_VIDEO = !argv.includes('--no-video');
const REPLACE = argv.includes('--replace') ? argv[argv.indexOf('--replace') + 1] : null;
const DIR = path.join(__dirname, 'seed-data/courses');

const describe = (course) => [
  course.short, '', course.about,
  ...(WITH_VIDEO ? ['', '_Video bài giảng dạng slide có phụ đề, dùng giọng đọc tổng hợp (Piper, dữ liệu giọng VAIS1000, CC BY 4.0)._'] : []),
].join('\n');

/** Xóa khóa cũ cùng slug, chỉ khi không có dữ liệu của học viên. */
async function removeUnused(slug) {
  const [[course]] = await pool.query('SELECT id FROM courses WHERE slug = ?', [slug]);
  if (!course) return;
  for (const table of ['enrollments', 'order_items', 'reviews']) {
    const [[{ n }]] = await pool.query(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE course_id = ?`, [course.id]);
    if (n) throw new Error(`Không thay được ${slug}: đã có ${n} dòng trong ${table}`);
  }
  const [lessons] = await pool.query('SELECT id FROM lessons WHERE course_id = ?', [course.id]);
  await pool.query('DELETE FROM courses WHERE id = ?', [course.id]);
  if (storage.isConfigured()) {
    for (const { id } of lessons) {
      for (const kind of ['video', 'hls']) await storage.deletePrefix(storage.lessonPrefix(course.id, id, kind));
    }
  }
  console.log(`✔ Đã xóa bản cũ của ${slug}`);
}

async function addCourse(course, refs, videos) {
  const [[{ next }]] = await pool.query('SELECT COALESCE(MAX(display_order), 0) + 1 AS next FROM courses');
  const conn = await pool.getConnection();
  let entry;
  try {
    await conn.beginTransaction();
    entry = await insertCourse(conn, course, refs, { displayOrder: next, description: describe(course), status: videos ? 'DRAFT' : 'PUBLISHED' });
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  if (!videos) return entry;

  const failed = [];
  for (const { id, no, lesson } of entry.lessons) {
    if (!(await attachVideo(entry.courseId, id, videos.get(lesson)))) failed.push(lesson.title);
    process.stdout.write(`\r  mã hóa HLS ${no}/${entry.lessons.length}   `);
  }
  process.stdout.write('\n');
  await pool.query('UPDATE lessons SET duration_minutes = GREATEST(1, ROUND(video_seconds / 60)) WHERE course_id = ? AND video_seconds IS NOT NULL', [entry.courseId]);
  await updateTotals(pool, entry.courseId);
  if (failed.length) throw new Error(`Khóa #${entry.courseId} giữ ở DRAFT vì video lỗi: ${failed.join(', ')}`);
  await pool.query("UPDATE courses SET status = 'PUBLISHED' WHERE id = ?", [entry.courseId]);
  return entry;
}

async function run() {
  if (process.env.NODE_ENV === 'production') throw new Error('Không chạy add_courses trên production');
  if (ADD && WITH_VIDEO && !storage.isConfigured()) throw new Error('Chưa cấu hình object storage (S3_*) — chạy `npm run storage` hoặc thêm --no-video');

  const courses = fs.readdirSync(DIR).filter((f) => f.endsWith('.course')).map((f) => parseCourseFile(path.join(DIR, f)));
  if (REPLACE && !courses.some((c) => c.slug === REPLACE)) throw new Error(`--replace: không có file khóa học nào có slug "${REPLACE}"`);
  const refs = await validateCourses(courses);
  for (const c of courses) console.log(`  ${c.slug}: ${c.sections.length} phần, ${lessonsOf(c).length} bài`);
  if (!ADD && !VIDEOS_ONLY) { console.log('\nChưa ghi gì. Chạy lại với --add để thêm vào DB.'); return; }

  for (const course of courses) {
    const [[exists]] = await pool.query('SELECT id FROM courses WHERE slug = ?', [course.slug]);
    if (exists && course.slug !== REPLACE && !VIDEOS_ONLY) { console.log(`• ${course.slug}: đã có, bỏ qua`); continue; }
    console.log(`… ${course.title}`);
    const videos = WITH_VIDEO ? await renderVideos(course) : null;
    if (VIDEOS_ONLY) continue;
    if (course.slug === REPLACE) await removeUnused(course.slug);
    const entry = await addCourse(course, refs, videos);
    console.log(`✔ Đã đăng khóa #${entry.courseId}: ${entry.lessons.length} bài`);
  }
}

run()
  .catch((err) => { console.error(`\nThêm khóa học lỗi: ${err.message}`); process.exitCode = 1; })
  .finally(() => pool.end());
