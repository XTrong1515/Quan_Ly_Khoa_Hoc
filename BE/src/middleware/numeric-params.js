/**
 * Id trên đường dẫn phải là số nguyên dương. Không chặn thì parseInt('abc') = NaN đi thẳng vào câu SQL
 * và MySQL báo lỗi → 500; đường dẫn gõ sai phải là 404 như mọi id không tồn tại.
 * Chỉ gắn cho tham số tên id / …Id — :slug và :code là chuỗi nên không bị ảnh hưởng.
 */
const ID_PARAMS = ['id', 'courseId', 'lessonId', 'reviewId', 'announcementId'];
const ID_RE = /^\d{1,10}$/;

function numericParams(router) {
  for (const name of ID_PARAMS) {
    router.param(name, (_req, res, next, value) => (
      ID_RE.test(value) ? next() : res.status(404).json({ message: 'Không tìm thấy' })
    ));
  }
  return router;
}

module.exports = { numericParams };
