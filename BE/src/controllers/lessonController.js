const pool = require('../config/db');
const storage = require('../utils/storage');
const hls = require('../services/video/hls');
const videoAccess = require('../services/video-access');
const { summarize: summarizeWatch } = require('../services/watch-progress');
const { LESSON_ORDER, lastOpenIndex } = require('../services/lesson-access');

/**
 * Video chỉ đến từ object storage riêng tư. Link ngoài (YouTube…) không còn được phát: không kiểm soát được
 * ai xem, không có watermark, không chặn được tải về. Cột lessons.video_url được giữ trong DB nhưng bị bỏ qua.
 *
 * withMp4: có cấp link MP4 ngắn hạn hay không. Link MP4 = nguyên file, ai cầm link cũng xem / tải được tới khi
 * hết hạn, nên CHỈ cấp cho bài xem thử miễn phí và cho người soạn (giảng viên sở hữu / admin) khi HLS chưa xong.
 * Học viên trả phí chỉ xem bản HLS mã hóa; trong lúc chờ mã hóa thì thấy "video đang xử lý".
 */
async function resolveVideo(lesson, { withMp4 = true } = {}) {
  if (!lesson.video_key) return { videoUrl: null, videoSource: null, videoExpiresAt: null };
  if (!withMp4) return { videoUrl: null, videoSource: 'storage', videoExpiresAt: null };
  return {
    videoUrl: await storage.presignDownload(lesson.video_key),
    videoSource: 'storage',
    videoExpiresAt: new Date(Date.now() + storage.VIDEO_URL_TTL * 1000).toISOString(),
  };
}

/* ── GET /api/lessons/:id/preview ────────────────────────────── */
async function preview(req, res) {
  const lessonId = parseInt(req.params.id, 10);

  try {
    const [rows] = await pool.query(
      `SELECT l.id, l.title, l.duration_minutes, l.video_key, l.is_preview,
              c.title AS courseTitle, c.slug AS courseSlug
       FROM lessons l
       JOIN courses c ON c.id = l.course_id
       WHERE l.id = ? AND c.status = 'PUBLISHED' AND l.hidden_at IS NULL`,
      [lessonId],
    );

    if (!rows.length) return res.status(404).json({ message: 'Không tìm thấy bài học' });
    if (!rows[0].is_preview) return res.status(403).json({ message: 'Bài học này yêu cầu đăng ký khóa học' });

    const { video_key: _key, ...lesson } = rows[0];
    const video = await resolveVideo(rows[0]);
    return res.json({ lesson: { ...lesson, videoUrl: video.videoUrl, videoExpiresAt: video.videoExpiresAt } });
  } catch (err) {
    console.error('[lessons/preview]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/lessons/:id ─────────────────────────────────────── */
// requireEnrollment() middleware runs first (học viên đã ghi danh hoặc admin / giảng viên sở hữu):
//   sets req.enrollmentId (null for staff) and req.lessonCourseId
async function detail(req, res) {
  const lessonId     = parseInt(req.params.id, 10);
  const enrollmentId = req.enrollmentId;   // null when staff (admin / giảng viên sở hữu)
  const courseId     = req.lessonCourseId;

  try {
    const [lessonRows] = await pool.query(
      `SELECT l.id, l.title, l.video_key, l.hls_status, l.video_seconds, l.content, l.duration_minutes,
              l.attachment_url, l.attachment_key, l.attachment_name, l.is_preview,
              c.title AS courseTitle, c.slug AS courseSlug, c.status AS courseStatus, c.glyph AS courseGlyph, c.thumb AS courseThumb,
              u.id AS instructorId, u.full_name AS instructorName, u.avatar_url AS instructorAvatar, u.headline AS instructorHeadline
       FROM lessons l
       JOIN courses c ON c.id = l.course_id
       LEFT JOIN users u ON u.id = c.instructor_id AND u.status = 'ACTIVE'
       WHERE l.id = ?`,
      [lessonId],
    );
    if (!lessonRows.length) return res.status(404).json({ message: 'Không tìm thấy bài học' });
    const lesson = lessonRows[0];

    // Saved playback progress (only if enrolled)
    let progress = { lastWatchedSeconds: 0, isCompleted: false, watch: null };
    if (enrollmentId) {
      const [progRows] = await pool.query(
        `SELECT last_watched_seconds, is_completed, watched_ranges
         FROM lesson_progress
         WHERE enrollment_id = ? AND lesson_id = ?
         LIMIT 1`,
        [enrollmentId, lessonId],
      );
      if (progRows.length) {
        progress = {
          lastWatchedSeconds: progRows[0].last_watched_seconds,
          isCompleted: !!progRows[0].is_completed,
        };
      }
      // Phần video đã xem thật + mức tối thiểu để hoàn thành bài (services/watch-progress)
      progress.watch = summarizeWatch(lesson, progRows[0]?.watched_ranges);
    }

    // Curriculum: all lessons (kể cả bài chưa gán section → nhóm "Bài học khác" ở cuối) + completion flags
    const [sectionRows] = await pool.query(
      `SELECT cs.id AS sectionId, cs.title AS sectionTitle, cs.order_index AS sectionOrder,
              l.id AS lessonId, l.title AS lessonTitle, l.duration_minutes,
              l.order_index, l.is_preview, l.hidden_at,
              EXISTS(SELECT 1 FROM quizzes q JOIN quiz_questions qq ON qq.quiz_id = q.id WHERE q.lesson_id = l.id) AS hasQuiz,
              EXISTS(SELECT 1 FROM coding_exercises e WHERE e.lesson_id = l.id) AS hasExercise,
              COALESCE(lp.is_completed, 0) AS isCompleted
       FROM lessons l
       LEFT JOIN course_sections cs ON cs.id = l.section_id AND cs.course_id = l.course_id
       LEFT JOIN lesson_progress lp
         ON lp.lesson_id = l.id AND lp.enrollment_id = ?
       WHERE l.course_id = ? AND (? OR l.hidden_at IS NULL)
       ORDER BY ${LESSON_ORDER}`,
      // Bài đã ẩn: học viên không thấy; admin / giảng viên sở hữu vẫn thấy (kèm cờ hidden) để kiểm tra
      [enrollmentId ?? 0, courseId, req.staffView ? 1 : 0],
    );

    // Bài chưa tới lượt: mục lục hiện ổ khóa (requireEnrollment chặn thật)
    const lastOpen = req.staffView ? Infinity : lastOpenIndex(sectionRows.map((r) => ({ completed: !!r.isCompleted })));
    const sectionsMap = new Map(); // Map giữ thứ tự chèn (đã ORDER BY) — section null nằm cuối
    for (const [index, row] of sectionRows.entries()) {
      const key = row.sectionId ?? 'none';
      if (!sectionsMap.has(key)) {
        sectionsMap.set(key, {
          id: row.sectionId,
          title: row.sectionTitle ?? 'Bài học khác',
          order: row.sectionOrder,
          lessons: [],
        });
      }
      sectionsMap.get(key).lessons.push({
        id: row.lessonId,
        title: row.lessonTitle,
        durationMinutes: row.duration_minutes,
        orderIndex: row.order_index,
        isPreview: !!row.is_preview,
        isCompleted: !!row.isCompleted,
        hidden: !!row.hidden_at,
        locked: index > lastOpen,
        // Mục lục báo trước bài nào có phần bắt buộc (quiz chưa có câu hỏi không tính — như unmetRequirement)
        hasQuiz: !!row.hasQuiz,
        hasExercise: !!row.hasExercise,
      });
    }

    // Chưa mã hóa HLS xong: chỉ bài xem thử miễn phí và người soạn (giảng viên / admin) mới nhận link MP4
    const hlsReady = lesson.hls_status === 'READY';
    const withMp4 = !hlsReady && (!!lesson.is_preview || !!req.staffView);
    // Cấp link MP4 → ghi nhật ký xem (HLS thì ghi lúc lấy khóa giải mã)
    if (lesson.video_key && withMp4) {
      await videoAccess.logFromRequest(req, { lessonId: lesson.id, source: 'MP4' });
    }

    return res.json({
      lesson: {
        id: lesson.id,
        title: lesson.title,
        hasVideo: !!lesson.video_key,
        // HLS đã mã hóa xong → chỉ phát qua hls.js, KHÔNG kèm link MP4 (mở tab Network là tải được nguyên file).
        // Chưa xong → học viên nhận videoUrl = null + hlsStatus để FE hiện "video đang xử lý".
        ...(await resolveVideo(lesson, { withMp4 })),
        hlsUrl: hlsReady ? `/api/lessons/${lesson.id}/hls/index.m3u8` : null,
        hlsStatus: lesson.hls_status,
        content: lesson.content,
        durationMinutes: lesson.duration_minutes,
        hasAttachment: !!(lesson.attachment_key || lesson.attachment_url),
        attachmentName: lesson.attachment_name,
        courseId,
        courseTitle: lesson.courseTitle,
        courseSlug: lesson.courseSlug,
        courseStatus: lesson.courseStatus, // khác PUBLISHED → không có trang công khai để dẫn link tới
        courseGlyph: lesson.courseGlyph,
        courseThumb: lesson.courseThumb,
        instructor: lesson.instructorId ? {
          id: lesson.instructorId, name: lesson.instructorName, avatar: lesson.instructorAvatar, headline: lesson.instructorHeadline,
        } : null,
      },
      sections: [...sectionsMap.values()],
      progress,
      enrollmentId,
      staffView: !!req.staffView, // admin / giảng viên sở hữu đang xem — FE không ghi tiến độ
    });
  } catch (err) {
    console.error('[lessons/detail]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/lessons/:id/attachment ─────────────────────────── */
// requireEnrollment() middleware runs first (strict — no preview exception)
async function attachment(req, res) {
  const lessonId = parseInt(req.params.id, 10);

  try {
    const [rows] = await pool.query(
      'SELECT attachment_url, attachment_key, attachment_name FROM lessons WHERE id = ?',
      [lessonId],
    );
    if (!rows.length) return res.status(404).json({ message: 'Không tìm thấy bài học' });

    const { attachment_url, attachment_key, attachment_name } = rows[0];
    if (attachment_key) {
      const url = await storage.presignDownload(attachment_key, {
        expiresIn: storage.FILE_URL_TTL, filename: attachment_name || 'tai-lieu.pdf', inline: true,
      });
      return res.json({ url, expiresIn: storage.FILE_URL_TTL });
    }
    // Chỉ trả link http(s): dòng cũ lưu trước khi có kiểm tra (vd. `javascript:`) không được tới trình duyệt
    if (!attachment_url || !/^https?:\/\//i.test(attachment_url)) {
      return res.status(404).json({ message: 'Bài học không có tài liệu đính kèm' });
    }

    return res.json({ url: attachment_url });
  } catch (err) {
    console.error('[lessons/attachment]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/lessons/:id/hls/index.m3u8 ── (requireEnrollment) */
// Viết lại playlist mỗi lần xin: đoạn .ts → presigned URL ngắn hạn, khóa → endpoint có kiểm tra quyền
async function hlsPlaylist(req, res) {
  try {
    const [[lesson]] = await pool.query('SELECT hls_status, hls_prefix FROM lessons WHERE id = ?', [parseInt(req.params.id, 10)]);
    if (lesson?.hls_status !== 'READY') return res.status(404).json({ message: 'Video chưa sẵn sàng dạng HLS' });
    const raw = await storage.getObjectText(`${lesson.hls_prefix}index.m3u8`);
    const body = await hls.rewritePlaylist(raw, lesson.hls_prefix, (key) => storage.presignDownload(key));
    res.set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
    return res.send(body);
  } catch (err) {
    if (storage.isUnavailable(err)) {
      console.error('[lessons/hls/playlist] Không kết nối được object storage — MinIO đã chạy chưa? (npm run storage)');
      return res.status(503).json({ message: 'Kho video đang tạm ngừng, vui lòng thử lại sau ít phút' });
    }
    console.error('[lessons/hls/playlist]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* ── GET /api/lessons/:id/hls/key ── (requireEnrollment) — 16 byte khóa AES-128 */
async function hlsKey(req, res) {
  try {
    const [[lesson]] = await pool.query('SELECT hls_status, hls_key FROM lessons WHERE id = ?', [parseInt(req.params.id, 10)]);
    if (lesson?.hls_status !== 'READY' || !lesson.hls_key) return res.status(404).json({ message: 'Không có khóa' });
    const key = hls.openKey(lesson.hls_key);
    // Lấy khóa giải mã = thực sự bắt đầu phát → ghi nhật ký xem (đối chiếu watermark khi video bị lộ)
    await videoAccess.logFromRequest(req, { lessonId: parseInt(req.params.id, 10), source: 'HLS' });
    res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store, private' });
    return res.send(key);
  } catch (err) {
    console.error('[lessons/hls/key]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { preview, detail, attachment, hlsPlaylist, hlsKey };
