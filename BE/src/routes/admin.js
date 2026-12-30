const { numericParams } = require('../middleware/numeric-params');
const router = numericParams(require('express').Router());
const { authMiddleware, requireAdmin } = require('../middleware/auth');
const ctrl = require('../controllers/adminController');
const exporter = require('../controllers/exportController');

// All admin routes require authentication + admin role
router.use(authMiddleware, requireAdmin);

// UC20 — Dashboard
router.get('/dashboard', ctrl.dashboard);
router.get('/dashboard/export', exporter.exportRevenue);

// UC21 — Course CRUD
router.get('/courses',          ctrl.adminListCourses);
router.get('/courses/export',   exporter.exportCourses);
router.get('/courses/:id',      ctrl.adminGetCourse);
router.get('/courses/:id/analytics', require('../controllers/analyticsController').courseAnalytics);
router.post('/courses',     ctrl.adminCreateCourse);
// Course reorder (must be before /:id to avoid param conflict)
router.put('/courses/reorder',  ctrl.adminReorderCourses);
router.put('/courses/:id',  ctrl.adminUpdateCourse);
router.delete('/courses/:id', ctrl.adminDeleteCourse);

// Duyệt khóa học do giảng viên gửi
router.put('/courses/:id/approve', ctrl.adminApproveCourse);
router.put('/courses/:id/reject',  ctrl.adminRejectCourse);

// UC22 — Lesson CRUD (reorder before /:id to avoid param conflict)
// requireOwnership: admin được bỏ qua kiểm tra chủ, chỉ để lấy req.course (phần học phải thuộc đúng khóa)
const { requireOwnership } = require('../middleware/ownership');
const { requireOwnSection } = require('../controllers/instructorController');
router.get('/courses/:courseId/lessons',  ctrl.adminListLessons);
router.post('/courses/:courseId/lessons', requireOwnership('course', 'courseId'), requireOwnSection, ctrl.adminCreateLesson);
router.put('/lessons/reorder',            ctrl.adminReorderLessons);
router.put('/lessons/:id',                requireOwnership('lesson'), requireOwnSection, ctrl.adminUpdateLesson);
router.delete('/lessons/:id',             ctrl.adminDeleteLesson);
router.put('/lessons/:id/visibility',     ctrl.adminSetLessonVisibility);

// Phần (chương) của khóa học
const section = require('../controllers/sectionController');
router.post('/courses/:courseId/sections',        requireOwnership('course', 'courseId'), section.createSection);
router.put('/courses/:courseId/sections/reorder', requireOwnership('course', 'courseId'), section.reorderSections);
router.put('/sections/:id',                       requireOwnership('section'), section.renameSection);
router.delete('/sections/:id',                    requireOwnership('section'), section.deleteSection);

// Video / tài liệu trên object storage
const media = require('../controllers/mediaController');
router.post('/lessons/:id/uploads',        requireOwnership('lesson'), media.createUpload);
router.put('/lessons/:id/media',           requireOwnership('lesson'), media.attachMedia);
router.delete('/lessons/:id/media/:kind',  requireOwnership('lesson'), media.removeMedia);
router.post('/lessons/:id/hls',            requireOwnership('lesson'), media.reencodeHls);

// AI sinh bản nháp câu hỏi quiz
const ai = require('../controllers/aiController');
const { codeRunLimiter, aiGenerateLimiter } = require('../middleware/rateLimit');
router.post('/lessons/:id/ai/quiz', requireOwnership('lesson'), aiGenerateLimiter, ai.generateQuizDraft);
router.post('/lessons/:id/ai/content', requireOwnership('lesson'), aiGenerateLimiter, ai.generateLessonContent);
router.get('/ai-stats', ai.adminAiStats); // thống kê trợ lý AI (30 ngày) cho dashboard

// Đơn đăng ký làm giảng viên
const applications = require('../controllers/applicationController');
router.get('/instructor-applications',             applications.listApplications);
router.get('/instructor-applications/:id/cv',      applications.adminCv);
router.put('/instructor-applications/:id/approve', applications.approveApplication);
router.put('/instructor-applications/:id/reject',  applications.rejectApplication);

// Bài tập lập trình
const exercise = require('../controllers/exerciseController');
router.get('/lessons/:id/exercise',           requireOwnership('lesson'), exercise.getForAuthor);
router.put('/lessons/:id/exercise',           requireOwnership('lesson'), codeRunLimiter, exercise.saveForAuthor); // lưu = chạy lời giải mẫu
router.delete('/lessons/:id/exercise',        requireOwnership('lesson'), exercise.deleteForAuthor);
router.post('/lessons/:id/exercise/validate', requireOwnership('lesson'), codeRunLimiter, exercise.validateForAuthor);

// UC23 — Category CRUD
router.get('/categories',       ctrl.adminListCategories);
router.post('/categories',      ctrl.adminCreateCategory);
router.put('/categories/:id',   ctrl.adminUpdateCategory);
router.delete('/categories/:id', ctrl.adminDeleteCategory);

// UC24 — User management
router.get('/users',                  ctrl.adminListUsers);
router.post('/users',                 ctrl.adminCreateUser);
router.get('/users/export',           exporter.exportUsers);
router.get('/users/impact',           ctrl.adminUsersImpact);   // hệ quả khi khóa / đổi quyền
router.get('/instructors',            ctrl.adminListInstructors);
router.post('/users/bulk',            ctrl.adminBulkUsers);
router.put('/users/:id/status',       ctrl.adminUpdateUserStatus);
router.put('/users/:id/role',         ctrl.adminUpdateUserRole);
router.get('/users/:id/enrollments',  ctrl.adminGetUserEnrollments);
router.get('/users/:id/sessions',     ctrl.adminGetUserSessions);      // thiết bị đăng nhập
router.get('/video-access',            ctrl.adminListVideoAccess);   // nhật ký xem video (truy vết watermark)

// Đối soát & chi trả doanh thu giảng viên
const payout = require('../controllers/payoutController');
router.get('/payouts/summary',    payout.payoutSummary);
router.get('/payouts',            payout.listPayouts);
router.get('/payouts/sales',      payout.listSales);
router.post('/payouts',           payout.createPayout);
router.post('/payouts/remind-bank', payout.remindBank);
router.post('/payouts/recover',   payout.recoverDebt);
router.put('/payouts/:id/paid',   payout.markPayoutPaid);
router.delete('/payouts/:id',     payout.cancelPayout);
router.put('/users/:id/commission', payout.setCommission);

// Việc đang chờ admin + khoản tiền cần hoàn / mở lại khóa học
const paymentIssue = require('../controllers/paymentIssueController');
router.get('/work-queue',                  paymentIssue.workQueue);
router.get('/payment-issues',              paymentIssue.listIssues);
router.put('/payment-issues/:id/resolve',  paymentIssue.resolveIssue);

// Yêu cầu hủy đơn của học viên
const cancelRequest = require('../controllers/cancelRequestController');
router.get('/cancel-requests',             cancelRequest.listRequests);
router.put('/cancel-requests/:id/approve', cancelRequest.approveRequest);
router.put('/cancel-requests/:id/reject',  cancelRequest.rejectRequest);

// UC25 — Order management
router.get('/orders',            ctrl.adminListOrders);
router.get('/orders/export',     exporter.exportOrders);
router.get('/orders/:id',        ctrl.adminGetOrder);
router.put('/orders/:id/cancel', ctrl.adminCancelOrder);
router.put('/orders/:id/confirm', ctrl.adminConfirmOrder);

// UC26 — Review moderation
router.get('/reviews',           ctrl.adminListReviews);
router.put('/reviews/:id/status', ctrl.adminUpdateReviewStatus);

// UC27 — Quiz management
const quiz = require('../controllers/quizController');
router.get('/lessons/:lessonId/quiz',     quiz.getQuizAdmin);
router.post('/lessons/:lessonId/quiz',    quiz.createQuiz);
router.post('/lessons/:lessonId/quiz/import', quiz.importQuestions);
router.put('/quizzes/:id',               quiz.updateQuiz);
router.delete('/quizzes/:id',            quiz.deleteQuiz);
router.post('/quizzes/:id/questions',    quiz.addQuestion);
router.put('/quiz-questions/:id',        quiz.updateQuestion);
router.delete('/quiz-questions/:id',     quiz.deleteQuestion);

module.exports = router;
