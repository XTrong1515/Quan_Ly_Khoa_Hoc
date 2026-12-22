const { numericParams } = require('../middleware/numeric-params');
const router = numericParams(require('express').Router());
const { authMiddleware } = require('../middleware/auth');
const { aiChatLimiter, aiGuestLimiter, aiSearchLimiter, aiGenerateLimiter } = require('../middleware/rateLimit');
const ai = require('../controllers/aiController');

// Khách hỏi thử: không cần đăng nhập, không lưu DB, giới hạn theo IP (đặt trước authMiddleware)
router.post('/guest/chat', aiGuestLimiter, ai.guestChat);

// Trợ lý học viên — cần đăng nhập (lưu lịch sử, cá nhân hóa theo khóa đã mua)
router.use(authMiddleware);

router.post('/chat',                aiChatLimiter, ai.chat);
router.get('/conversations',        ai.listConversations);
router.get('/conversations/:id',    ai.getConversation);
router.delete('/conversations/:id', ai.deleteConversation);
router.patch('/conversations/:id',  ai.renameConversation);
router.put('/messages/:id/feedback', ai.messageFeedback);
router.get('/search',               aiSearchLimiter, ai.searchLessons);
router.get('/learning-path',        ai.getLearningPath);
router.post('/learning-path',       aiGenerateLimiter, ai.generateLearningPath);

module.exports = router;
