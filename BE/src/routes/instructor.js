const { numericParams } = require('../middleware/numeric-params');
const router = numericParams(require('express').Router());
const multer = require('multer');
const { authMiddleware, requireRole } = require('../middleware/auth');
const { requireOwnership, requireLessonsOwnership, requireEditableContent: editable } = require('../middleware/ownership');
const { notifyPublishedChange: changed } = require('../middleware/published-change');
const ctrl  = require('../controllers/instructorController');
const admin = require('../controllers/adminController');
const section = require('../controllers/sectionController');
const quiz  = require('../controllers/quizController');
const media = require('../controllers/mediaController');
const payout = require('../controllers/payoutController');
const exercise = require('../controllers/exerciseController');
const discussion = require('../controllers/discussionController');
const review = require('../controllers/reviewController');
const announcement = require('../controllers/announcementController');
const { codeRunLimiter, aiGenerateLimiter, aiChatLimiter } = require('../middleware/rateLimit');
const ai = require('../controllers/aiController');
const coursePdf = require('../controllers/coursePdfController');

// PDF giữ trong RAM để đọc chữ rồi bỏ, không lưu lại
const pdfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: coursePdf.PDF_MAX_BYTES, files: 1 } });

// Khu vực giảng viên — đường dẫn giống /api/admin để FE dùng chung component (apiBase)
router.use(authMiddleware, requireRole('INSTRUCTOR'));

const ownCourse   = requireOwnership('course');
const ownLesson   = requireOwnership('lesson');
const ownSection  = requireOwnership('section');
const ownQuiz     = requireOwnership('quiz');
const ownQuestion = requireOwnership('question');

router.get('/dashboard',  ctrl.dashboard);
router.get('/categories', admin.adminListCategories);

// Doanh thu & hồ sơ nhận tiền
router.get('/revenue', payout.myRevenue);
router.get('/profile', payout.getProfile);
router.put('/profile', payout.updateProfile);

// Hộp thư câu hỏi của học viên (trả lời qua POST /api/lessons/:id/discussions như mọi người)
router.get('/questions',         discussion.instructorQuestions);
router.get('/questions/summary', discussion.instructorQuestionSummary);

// Đánh giá của học viên + trả lời công khai
router.get('/reviews',              review.instructorReviews);
router.put('/reviews/:id/reply',    review.replyReview);
router.delete('/reviews/:id/reply', review.deleteReply);

// Khóa học
router.get('/courses',             ctrl.listMyCourses);
router.post('/courses',            ctrl.createMyCourse);
router.post('/courses/import',     coursePdf.importCourse); // khóa Nháp từ bản nháp PDF đã duyệt
router.get('/courses/:id',         ownCourse, admin.adminGetCourse);
router.put('/courses/:id',         ownCourse, ctrl.updateMyCourse);
router.delete('/courses/:id',      ownCourse, ctrl.deleteMyCourse);
router.post('/courses/:id/submit', ownCourse, ctrl.submitMyCourse);
router.post('/courses/:id/withdraw', ownCourse, ctrl.withdrawMyCourse);
router.post('/courses/:id/archive',  ownCourse, ctrl.archiveMyCourse);   // ngừng bán (người đã mua vẫn học)
router.post('/courses/:id/restore',  ownCourse, ctrl.restoreMyCourse);   // lưu trữ → nháp
// Phân tích học tập: tỷ lệ hoàn thành, bài bị bỏ dở, câu quiz hay sai
router.get('/courses/:id/analytics', ownCourse, require('../controllers/analyticsController').courseAnalytics);

// Thông báo gửi học viên của khóa (giới hạn số tin / ngày trong controller)
router.get('/courses/:id/announcements',  ownCourse, announcement.listCourseAnnouncements);
router.post('/courses/:id/announcements', ownCourse, announcement.createAnnouncement);
router.delete('/courses/:id/announcements/:announcementId', ownCourse, announcement.deleteAnnouncement);

// Phần (chương) của khóa học
router.post('/courses/:courseId/sections',        requireOwnership('course', 'courseId'), editable, section.createSection);
router.put('/courses/:courseId/sections/reorder', requireOwnership('course', 'courseId'), editable, section.reorderSections);
router.put('/sections/:id',                       ownSection, editable, section.renameSection);
router.delete('/sections/:id',                    ownSection, editable, section.deleteSection);

// Bài học (reorder trước /:id). `editable`: khóa khi đang chờ duyệt / đã lưu trữ.
// `changed`: khóa đang bán thì báo admin để hậu kiểm (bài mới tạo đang ẩn nên chưa báo, lúc hiện mới báo)
router.get('/courses/:courseId/lessons',  requireOwnership('course', 'courseId'), admin.adminListLessons);
router.post('/courses/:courseId/lessons', requireOwnership('course', 'courseId'), editable, ctrl.requireOwnSection, admin.adminCreateLesson);
router.put('/lessons/reorder',            requireLessonsOwnership, admin.adminReorderLessons);
router.put('/lessons/:id',                ownLesson, editable, ctrl.requireOwnSection, changed('sửa'), admin.adminUpdateLesson);
// Xóa thật chỉ khi bài chưa có dữ liệu học viên (adminDeleteLesson kiểm tra) — có rồi thì ẩn bài
router.delete('/lessons/:id',             ownLesson, editable, changed('xóa'), admin.adminDeleteLesson);
router.put('/lessons/:id/visibility',     ownLesson, editable, changed('ẩn / hiện', { always: true }), admin.adminSetLessonVisibility);

// Bài tập lập trình
router.get('/lessons/:id/exercise',           ownLesson, exercise.getForAuthor);
router.put('/lessons/:id/exercise',           ownLesson, editable, codeRunLimiter, changed('sửa bài tập của'), exercise.saveForAuthor); // lưu = chạy lời giải mẫu
router.delete('/lessons/:id/exercise',        ownLesson, editable, changed('xóa bài tập của'), exercise.deleteForAuthor);
router.post('/lessons/:id/exercise/validate', ownLesson, codeRunLimiter, exercise.validateForAuthor);

// Trợ lý AI cho giảng viên (chat stream SSE, lịch sử riêng với trợ lý học viên)
router.post('/ai/chat',                aiChatLimiter, ai.studioChat);
router.get('/ai/conversations',        ai.studioListConversations);
router.get('/ai/conversations/:id',    ai.studioGetConversation);
router.delete('/ai/conversations/:id', ai.studioDeleteConversation);
router.patch('/ai/conversations/:id',  ai.studioRenameConversation);
router.put('/ai/messages/:id/feedback', ai.studioMessageFeedback);

// Đọc PDF, AI chia chương / bài → bản nháp khóa học (không lưu; giảng viên duyệt rồi gọi /courses/import)
router.post('/ai/course-draft', aiGenerateLimiter, pdfUpload.single('pdf'), coursePdf.draftFromPdf);

// AI sinh bản nháp câu hỏi quiz (giảng viên duyệt trước khi lưu)
router.post('/lessons/:id/ai/quiz', ownLesson, aiGenerateLimiter, ai.generateQuizDraft);
router.post('/lessons/:id/ai/content', ownLesson, aiGenerateLimiter, ai.generateLessonContent);

// Video / tài liệu trên object storage
router.post('/lessons/:id/uploads',       ownLesson, editable, media.createUpload);
router.put('/lessons/:id/media',          ownLesson, editable, changed('đổi video / tài liệu của'), media.attachMedia);
router.delete('/lessons/:id/media/:kind', ownLesson, editable, changed('gỡ video / tài liệu của'), media.removeMedia);
router.post('/lessons/:id/hls',           ownLesson, editable, media.reencodeHls);

// Quiz
router.get('/lessons/:lessonId/quiz',  requireOwnership('lesson', 'lessonId'), quiz.getQuizAdmin);
router.post('/lessons/:lessonId/quiz', requireOwnership('lesson', 'lessonId'), editable, changed('thêm quiz vào'), quiz.createQuiz);
router.post('/lessons/:lessonId/quiz/import', requireOwnership('lesson', 'lessonId'), editable, changed('nhập câu hỏi quiz vào'), quiz.importQuestions);
router.put('/quizzes/:id',             ownQuiz, editable, changed('sửa quiz của'), quiz.updateQuiz);
router.delete('/quizzes/:id',          ownQuiz, editable, changed('xóa quiz của'), quiz.deleteQuiz);
router.post('/quizzes/:id/questions',  ownQuiz, editable, changed('sửa quiz của'), quiz.addQuestion);
router.put('/quiz-questions/:id',      ownQuestion, editable, changed('sửa quiz của'), quiz.updateQuestion);
router.delete('/quiz-questions/:id',   ownQuestion, editable, changed('sửa quiz của'), quiz.deleteQuestion);

module.exports = router;
