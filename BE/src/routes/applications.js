const router = require('express').Router();
const multer = require('multer');
const { authMiddleware } = require('../middleware/auth');
const ctrl = require('../controllers/applicationController');

// CV giữ trong RAM để kiểm tra nội dung trước khi đưa lên bucket riêng tư (không ghi vào /uploads công khai)
const cvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: ctrl.CV_MAX_BYTES, files: 1 } });

// Đơn đăng ký làm giảng viên (người dùng đã đăng nhập). POST nhận JSON, hoặc multipart khi kèm file `cv`
router.use(authMiddleware);
router.get('/me',    ctrl.myApplication);
router.put('/me/withdraw', ctrl.withdrawApplication);
router.get('/me/cv',    ctrl.myCv);
router.put('/me/cv',    cvUpload.single('cv'), ctrl.replaceMyCv);
router.delete('/me/cv', ctrl.removeMyCv);
router.post('/', cvUpload.single('cv'), ctrl.submitApplication);

module.exports = router;
