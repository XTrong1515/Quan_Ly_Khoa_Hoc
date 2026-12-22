const { numericParams } = require('../middleware/numeric-params');
const router = numericParams(require('express').Router());
const { authMiddleware }    = require('../middleware/auth');
const { requireEnrollment } = require('../middleware/enrollment');
const { preview, detail, attachment, hlsPlaylist, hlsKey } = require('../controllers/lessonController');
const { getQuizForUser }    = require('../controllers/quizController');
const { listDiscussions, createDiscussion } = require('../controllers/discussionController');
const { codeRunLimiter, aiReviewLimiter, discussionLimiter } = require('../middleware/rateLimit');

router.get('/:id/preview',      preview);
router.get('/:id/quiz',         authMiddleware, requireEnrollment(), getQuizForUser);
router.get('/:id/attachment',   authMiddleware, requireEnrollment(), attachment);
// Mọi endpoint của trình phát chỉ dành cho học viên đã ghi danh (hoặc admin / giảng viên sở hữu) — kể cả bài xem thử:
// link /learn/... gửi cho người chưa mua không mở được gì. Xem thử công khai chỉ qua GET /:id/preview (trang khóa học).
// Video HLS mã hóa: playlist (đoạn = presigned URL) + khóa giải mã — cùng quyền như xem bài học
router.get('/:id/hls/index.m3u8', authMiddleware, requireEnrollment(), hlsPlaylist);
router.get('/:id/hls/key',        authMiddleware, requireEnrollment(), hlsKey);
router.get('/:id/discussions',  authMiddleware, requireEnrollment(), listDiscussions);
router.post('/:id/discussions', authMiddleware, requireEnrollment(), discussionLimiter, createDiscussion);
// Bài tập lập trình
const exercise = require('../controllers/exerciseController');
const learner = [authMiddleware, requireEnrollment()];
router.get('/:id/exercise',              ...learner, exercise.getForLearner);
router.post('/:id/exercise/run',         ...learner, codeRunLimiter, exercise.runForLearner);
router.post('/:id/exercise/submit',      ...learner, codeRunLimiter, exercise.submitForLearner);
router.get('/:id/exercise/submissions',  ...learner, exercise.mySubmissions);
// AI nhận xét code: chạy toàn bộ test + 1 lần gọi LLM (không tính là bài nộp)
router.post('/:id/exercise/review',      ...learner, codeRunLimiter, aiReviewLimiter, exercise.reviewForLearner);
router.put('/:id/exercise/reviews/:reviewId/feedback', ...learner, exercise.reviewFeedback);

router.get('/:id',              authMiddleware, requireEnrollment(), detail);

module.exports = router;
