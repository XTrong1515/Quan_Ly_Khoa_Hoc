const { myCertificates, verifyCertificate } = require('../services/certificates');

/* GET /api/certificates/me */
async function listMine(req, res) {
  try {
    return res.json({ certificates: await myCertificates(req.user.id) });
  } catch (err) {
    console.error('[certificates/me]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

/* GET /api/certificates/:code — công khai, để nhà tuyển dụng / người khác kiểm tra */
async function verify(req, res) {
  try {
    const cert = await verifyCertificate(req.params.code);
    if (!cert) return res.status(404).json({ message: 'Không tìm thấy chứng nhận với mã này' });
    return res.json({ certificate: cert });
  } catch (err) {
    console.error('[certificates/verify]', err);
    return res.status(500).json({ message: 'Lỗi máy chủ' });
  }
}

module.exports = { listMine, verify };
