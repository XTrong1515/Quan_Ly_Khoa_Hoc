const pool = require('../config/db');

/*
 * Phần (chương) của khóa học — dùng chung cho /api/admin và /api/instructor.
 * Mọi route đã qua requireOwnership → req.course.courseId là khóa chứa phần này.
 */

const TITLE_MAX = 255; // course_sections.title

function parseTitle(body) {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title) return { error: 'Tên phần không được để trống' };
  if (title.length > TITLE_MAX) return { error: `Tên phần tối đa ${TITLE_MAX} ký tự` };
  return { title };
}

/* POST {apiBase}/courses/:courseId/sections  { title } */
async function createSection(req, res) {
  const { title, error } = parseTitle(req.body);
  if (error) return res.status(400).json({ message: error });
  const { courseId } = req.course;
  try {
    const [result] = await pool.query(
      `INSERT INTO course_sections (course_id, title, order_index)
       SELECT ?, ?, COALESCE(MAX(order_index), 0) + 1 FROM course_sections WHERE course_id = ?`,
      [courseId, title, courseId],
    );
    return res.status(201).json({ id: result.insertId, title });
  } catch (err) {
    console.error('[sections/create]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT {apiBase}/sections/:id  { title } */
async function renameSection(req, res) {
  const { title, error } = parseTitle(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    await pool.query('UPDATE course_sections SET title = ? WHERE id = ?', [title, parseInt(req.params.id, 10)]);
    return res.json({ ok: true, title });
  } catch (err) {
    console.error('[sections/rename]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* PUT {apiBase}/courses/:courseId/sections/reorder  { ids: [đủ mọi phần của khóa, theo thứ tự mới] } */
async function reorderSections(req, res) {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
  const { courseId } = req.course;
  try {
    const [rows] = await pool.query('SELECT id FROM course_sections WHERE course_id = ?', [courseId]);
    const current = new Set(rows.map((r) => r.id));
    if (!ids.length || ids.length !== current.size || new Set(ids).size !== ids.length || ids.some((id) => !current.has(id))) {
      return res.status(400).json({ message: 'Danh sách phần không khớp với khóa học. Tải lại trang rồi thử lại.' });
    }
    // Một câu UPDATE nên không có lúc nào thứ tự mới chỉ lưu được một nửa
    await pool.query('UPDATE course_sections SET order_index = FIELD(id, ?) WHERE course_id = ?', [ids, courseId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[sections/reorder]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* DELETE {apiBase}/sections/:id — chỉ xóa phần; bài học được giữ, section_id về NULL (FK ON DELETE SET NULL) */
async function deleteSection(req, res) {
  try {
    await pool.query('DELETE FROM course_sections WHERE id = ?', [parseInt(req.params.id, 10)]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[sections/delete]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { createSection, renameSection, reorderSections, deleteSection };
