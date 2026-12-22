const crypto = require('crypto');
const pool = require('../config/db');
const storage = require('../utils/storage');
const { createNotification } = require('./notificationController');
const { parseProfile, publicPart } = require('../services/instructor-profile');

/*
 * Đơn đăng ký làm giảng viên: USER nộp đơn → admin duyệt (role → INSTRUCTOR) hoặc từ chối kèm lý do.
 * Mỗi người chỉ có tối đa 1 đơn đang chờ. CV (PDF, không bắt buộc) nằm trong bucket riêng tư,
 * chỉ người nộp và admin mở được qua link ngắn hạn; API không bao giờ trả object key.
 * Khi đơn còn chờ, người nộp đổi được file CV và thu hồi được đơn. Đơn đã thu hồi: admin không xem được nữa (có SĐT, CV),
 * người nộp vẫn giữ nội dung để sửa rồi gửi lại.
 */

const CV_MAX_BYTES = 5 * 1024 * 1024;
// Thu hồi rồi gửi lại không cần admin → chặn việc gửi đi gửi lại liên tục (mỗi lần báo cho admin và có thể kèm 5 MB)
const MAX_PER_DAY = 5;

/** multer đọc tên file theo latin1 → tên tiếng Việt bị vỡ dấu. Bỏ đường dẫn và ký tự điều khiển. */
function cleanFileName(raw) {
  const name = Buffer.from(String(raw ?? ''), 'latin1').toString('utf8').normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '').split(/[\\/]/).pop().trim();
  const base = name.replace(/\.pdf$/i, '').slice(0, 150) || 'CV';
  return `${base}.pdf`;
}

/** Nhận diện PDF bằng nội dung, không tin đuôi file / Content-Type trình duyệt gửi. */
const isPdf = (buffer) => buffer.subarray(0, 1024).includes('%PDF-');

const FIELDS = {
  headline:  { min: 10, max: 255,  label: 'Chức danh / giới thiệu ngắn' },
  expertise: { min: 3,  max: 255,  label: 'Chuyên môn' },
  bio:       { min: 50, max: 3000, label: 'Giới thiệu bản thân' },
};

function parseApplication(body = {}) {
  const data = {};
  for (const [key, rule] of Object.entries(FIELDS)) {
    const value = typeof body[key] === 'string' ? body[key].trim() : '';
    if (value.length < rule.min || value.length > rule.max) {
      return { error: `${rule.label}: ${rule.min}–${rule.max} ký tự` };
    }
    data[key] = value;
  }
  const url = typeof body.portfolioUrl === 'string' ? body.portfolioUrl.trim() : '';
  if (url) {
    let parsed;
    try { parsed = new URL(url); } catch { return { error: 'Link portfolio không hợp lệ' }; }
    if (!['http:', 'https:'].includes(parsed.protocol) || url.length > 500) return { error: 'Link portfolio phải là http(s), tối đa 500 ký tự' };
  }
  data.portfolioUrl = url || null;
  const idea = typeof body.courseIdea === 'string' ? body.courseIdea.trim() : '';
  if (idea.length > 2000) return { error: 'Ý tưởng khóa học tối đa 2000 ký tự' };
  data.courseIdea = idea || null;
  const { profile, error } = parseProfile(body.profile);
  if (error) return { error };
  data.profile = profile;
  return { data };
}

/** Nội dung thông báo gửi admin — thu hồi đơn dựa vào đây để gỡ đúng thông báo chưa đọc. */
const adminNoticeBody = ({ profile, expertise }) => `${profile?.fullName} — ${expertise}`;

const COLUMNS = `a.id, a.headline, a.expertise, a.bio, a.portfolio_url AS portfolioUrl, a.course_idea AS courseIdea, a.profile, a.cv_name AS cvName,
  a.status, a.admin_note AS adminNote, a.reviewed_at AS reviewedAt, a.withdrawn_at AS withdrawnAt, a.created_at AS createdAt`;

/** Đưa CV lên bucket riêng tư → { cv_key, cv_name }. */
async function storeCv(userId, file) {
  const key = `applications/${userId}/${crypto.randomUUID()}.pdf`;
  await storage.putObject(key, file.buffer, 'application/pdf');
  return { cv_key: key, cv_name: cleanFileName(file.originalname) };
}

/** Xóa file CV không còn đơn nào dùng (đơn gửi lại có thể dùng chung file với đơn trước). */
async function dropUnusedCv(key) {
  if (!key) return;
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM instructor_applications WHERE cv_key = ?', [key]);
  if (!n) await storage.deleteObject(key);
}

/* ══════════════════════ Người dùng ══════════════════════ */

/* GET /api/instructor-applications/me */
async function myApplication(req, res) {
  try {
    const [[latest]] = await pool.query(
      `SELECT ${COLUMNS} FROM instructor_applications a WHERE a.user_id = ? ORDER BY a.id DESC LIMIT 1`,
      [req.user.id],
    );
    const [[user]] = await pool.query('SELECT role FROM users WHERE id = ?', [req.user.id]);
    return res.json({
      application: latest ?? null,
      role: user.role,
      canApply: user.role === 'USER' && latest?.status !== 'PENDING',
    });
  } catch (err) {
    console.error('[applications/me]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* POST /api/instructor-applications */
async function submitApplication(req, res) {
  const { data, error } = parseApplication(req.body);
  if (error) return res.status(400).json({ message: error });
  if (req.file && !isPdf(req.file.buffer)) return res.status(400).json({ message: 'CV phải là file PDF' });

  let uploadedKey = null;

  try {
    const [[user]] = await pool.query('SELECT role, full_name FROM users WHERE id = ?', [req.user.id]);
    if (user.role !== 'USER') return res.status(409).json({ message: 'Tài khoản của bạn đã là giảng viên / quản trị viên' });
    const [[pending]] = await pool.query(
      "SELECT id FROM instructor_applications WHERE user_id = ? AND status = 'PENDING' LIMIT 1", [req.user.id],
    );
    if (pending) return res.status(409).json({ message: 'Bạn đã có đơn đang chờ duyệt' });
    const [[{ sent }]] = await pool.query(
      'SELECT COUNT(*) AS sent FROM instructor_applications WHERE user_id = ? AND created_at > NOW() - INTERVAL 1 DAY', [req.user.id],
    );
    if (sent >= MAX_PER_DAY) return res.status(429).json({ message: `Bạn đã gửi ${MAX_PER_DAY} đơn trong 24 giờ qua. Vui lòng thử lại vào ngày mai.` });

    let cv = { cv_key: null, cv_name: null };
    if (req.file) {
      try {
        cv = await storeCv(req.user.id, req.file);
      } catch (err) {
        console.error('[applications/cv]', err.message);
        return res.status(503).json({ message: 'Chưa tải được CV lên. Thử lại sau giây lát, hoặc gửi đơn không kèm CV.' });
      }
      uploadedKey = cv.cv_key;
    } else if (String(req.body?.keepCv) === 'true') {
      // Nộp lại sau khi bị từ chối / thu hồi: dùng CV của đơn trước
      const [[prev]] = await pool.query(
        'SELECT cv_key, cv_name FROM instructor_applications WHERE user_id = ? AND cv_key IS NOT NULL ORDER BY id DESC LIMIT 1', [req.user.id],
      );
      if (prev) cv = prev;
    }

    const [r] = await pool.query(
      `INSERT INTO instructor_applications (user_id, headline, expertise, bio, portfolio_url, course_idea, profile, cv_key, cv_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, data.headline, data.expertise, data.bio, data.portfolioUrl, data.courseIdea, JSON.stringify(data.profile), cv.cv_key, cv.cv_name],
    );
    uploadedKey = null;
    const [admins] = await pool.query("SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'");
    await Promise.all(admins.map(({ id }) => createNotification(id, {
      type: 'instructor_application',
      title: 'Đơn đăng ký giảng viên mới',
      body: adminNoticeBody(data),
      link: '/admin/instructor-applications',
    })));
    return res.status(201).json({ id: r.insertId });
  } catch (err) {
    if (uploadedKey) await storage.deleteObject(uploadedKey);
    console.error('[applications/submit]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT /api/instructor-applications/me/withdraw — chỉ khi đơn còn chờ duyệt */
async function withdrawApplication(req, res) {
  try {
    const [[app]] = await pool.query(
      "SELECT id, expertise, profile FROM instructor_applications WHERE user_id = ? AND status = 'PENDING' ORDER BY id DESC LIMIT 1", [req.user.id],
    );
    // Điều kiện trạng thái nằm trong UPDATE: admin có thể duyệt đúng lúc này
    const [upd] = app ? await pool.query(
      "UPDATE instructor_applications SET status = 'WITHDRAWN', withdrawn_at = NOW() WHERE id = ? AND status = 'PENDING'", [app.id],
    ) : [{ affectedRows: 0 }];
    if (!upd.affectedRows) return res.status(409).json({ message: 'Đơn đã được xử lý hoặc đã thu hồi, không thu hồi được nữa' });
    // Admin chưa đọc thì gỡ thông báo: bấm vào cũng không còn đơn để xem
    await pool.query(
      "DELETE FROM notifications WHERE type = 'instructor_application' AND is_read = 0 AND body = ?", [adminNoticeBody(app)],
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error('[applications/withdraw]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/** Đổi (file) hoặc gỡ (null) CV của đơn đang chờ. */
async function changeCv(req, res, file) {
  let uploadedKey = null;
  try {
    const [[app]] = await pool.query(
      "SELECT id, cv_key FROM instructor_applications WHERE user_id = ? AND status = 'PENDING' ORDER BY id DESC LIMIT 1", [req.user.id],
    );
    if (!app) return res.status(409).json({ message: CV_LOCKED });
    let cv = { cv_key: null, cv_name: null };
    if (file) {
      try {
        cv = await storeCv(req.user.id, file);
      } catch (err) {
        console.error('[applications/cv]', err.message);
        return res.status(503).json({ message: 'Chưa tải được CV lên. Thử lại sau giây lát.' });
      }
      uploadedKey = cv.cv_key;
    }
    const [upd] = await pool.query(
      "UPDATE instructor_applications SET cv_key = ?, cv_name = ? WHERE id = ? AND status = 'PENDING'", [cv.cv_key, cv.cv_name, app.id],
    );
    if (!upd.affectedRows) {
      await storage.deleteObject(uploadedKey);
      return res.status(409).json({ message: CV_LOCKED });
    }
    uploadedKey = null;
    await dropUnusedCv(app.cv_key);
    return res.json({ cvName: cv.cv_name });
  } catch (err) {
    if (uploadedKey) await storage.deleteObject(uploadedKey);
    console.error('[applications/cv]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}
const CV_LOCKED = 'Chỉ đổi được CV khi đơn đang chờ duyệt';

/* PUT /api/instructor-applications/me/cv  (multipart `cv`) */
async function replaceMyCv(req, res) {
  if (!req.file) return res.status(400).json({ message: 'Chưa chọn file CV' });
  if (!isPdf(req.file.buffer)) return res.status(400).json({ message: 'CV phải là file PDF' });
  return changeCv(req, res, req.file);
}

/* DELETE /api/instructor-applications/me/cv */
const removeMyCv = (req, res) => changeCv(req, res, null);

/** Link CV ngắn hạn cho một đơn (404 khi đơn không có CV). Mặc định để tải xuống; ?view=1 để hiện trong trang. */
async function sendCvLink(req, res, where, params) {
  try {
    const [[app]] = await pool.query(
      `SELECT cv_key, cv_name FROM instructor_applications WHERE cv_key IS NOT NULL AND ${where} ORDER BY id DESC LIMIT 1`, params,
    );
    if (!app) return res.status(404).json({ message: 'Đơn này không kèm CV' });
    const url = await storage.presignDownload(app.cv_key, {
      expiresIn: storage.FILE_URL_TTL, filename: app.cv_name, inline: req.query.view === '1',
    });
    return res.set('Cache-Control', 'no-store').json({ url, name: app.cv_name });
  } catch (err) {
    console.error('[applications/cv]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* GET /api/instructor-applications/me/cv — CV của đúng đơn gần nhất, không lấy nhầm CV của đơn cũ hơn */
const myCv = (req, res) => sendCvLink(req, res, 'id = (SELECT MAX(id) FROM instructor_applications WHERE user_id = ?)', [req.user.id]);

/* ══════════════════════ Admin ══════════════════════ */

/* GET /api/admin/instructor-applications/:id/cv */
const adminCv = (req, res) => sendCvLink(req, res, "id = ? AND status <> 'WITHDRAWN'", [parseInt(req.params.id, 10) || 0]);

/* GET /api/admin/instructor-applications?status=PENDING|APPROVED|REJECTED */
async function listApplications(req, res) {
  const status = ['PENDING', 'APPROVED', 'REJECTED'].includes(req.query.status) ? req.query.status : null;
  try {
    const [rows] = await pool.query(
      `SELECT ${COLUMNS}, u.id AS userId, u.full_name AS name, u.email, u.avatar_url AS avatar, u.role
       FROM instructor_applications a JOIN users u ON u.id = a.user_id
       WHERE a.status <> 'WITHDRAWN' ${status ? 'AND a.status = ?' : ''}
       ORDER BY a.status = 'PENDING' DESC, a.id DESC LIMIT 200`,
      status ? [status] : [],
    );
    const [[{ pending }]] = await pool.query("SELECT COUNT(*) AS pending FROM instructor_applications WHERE status = 'PENDING'");
    return res.json({ applications: rows, pending });
  } catch (err) {
    console.error('[admin/applications/list]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT /api/admin/instructor-applications/:id/approve */
async function approveApplication(req, res) {
  const id = parseInt(req.params.id, 10);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [upd] = await conn.query(
      "UPDATE instructor_applications SET status = 'APPROVED', reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND status = 'PENDING'",
      [req.user.id, id],
    );
    if (!upd.affectedRows) { await conn.rollback(); return res.status(409).json({ message: 'Đơn không còn chờ duyệt: đã được xử lý hoặc người nộp vừa thu hồi' }); }

    const [[app]] = await conn.query('SELECT user_id, headline, bio, profile FROM instructor_applications WHERE id = ?', [id]);
    // Chỉ nâng USER → INSTRUCTOR (không hạ quyền ADMIN); giữ headline / bio / SĐT đã có nếu người dùng tự điền trước.
    // Phần CV công khai (không SĐT, năm sinh, nơi ở) lấy theo đơn vừa duyệt; đơn cũ không có CV có cấu trúc thì giữ nguyên.
    const pub = publicPart(app.profile);
    await conn.query(
      `UPDATE users SET role = IF(role = 'USER', 'INSTRUCTOR', role),
              headline = COALESCE(headline, ?), bio = COALESCE(NULLIF(bio, ''), ?),
              phone = COALESCE(NULLIF(phone, ''), ?), public_profile = COALESCE(?, public_profile)
       WHERE id = ?`,
      [app.headline, app.bio, app.profile?.phone ?? null, pub ? JSON.stringify(pub) : null, app.user_id],
    );
    await conn.commit();

    await createNotification(app.user_id, {
      type: 'application_approved',
      title: 'Bạn đã trở thành giảng viên 🎉',
      body: 'Đơn đăng ký được duyệt. Vào khu vực giảng viên, khai báo tài khoản nhận tiền và tạo khóa học đầu tiên.',
      link: '/become-instructor',
    });
    return res.json({ ok: true });
  } catch (err) {
    await conn.rollback();
    console.error('[admin/applications/approve]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  } finally {
    conn.release();
  }
}

/* PUT /api/admin/instructor-applications/:id/reject  { note } */
async function rejectApplication(req, res) {
  const id = parseInt(req.params.id, 10);
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
  if (!note) return res.status(400).json({ message: 'Vui lòng nhập lý do từ chối' });
  try {
    const [upd] = await pool.query(
      "UPDATE instructor_applications SET status = 'REJECTED', admin_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND status = 'PENDING'",
      [note, req.user.id, id],
    );
    if (!upd.affectedRows) return res.status(409).json({ message: 'Đơn không còn chờ duyệt: đã được xử lý hoặc người nộp vừa thu hồi' });
    const [[app]] = await pool.query('SELECT user_id FROM instructor_applications WHERE id = ?', [id]);
    await createNotification(app.user_id, {
      type: 'application_rejected',
      title: 'Đơn đăng ký giảng viên chưa được duyệt',
      body: note,
      link: '/become-instructor',
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin/applications/reject]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = {
  CV_MAX_BYTES, isPdf, cleanFileName,
  myApplication, submitApplication, withdrawApplication, myCv, replaceMyCv, removeMyCv,
  adminCv, listApplications, approveApplication, rejectApplication,
};
