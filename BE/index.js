const app = require('./src/app');
const { startExpireOrdersJob } = require('./src/jobs/expireOrders');
const { startAnnounceLessonsJob } = require('./src/jobs/announceLessons');
const hls = require('./src/services/video/hls');
const lessonIndex = require('./src/services/ai/lesson-index');

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`[learningjs-api] http://localhost:${PORT}`);
  startExpireOrdersJob();
  startAnnounceLessonsJob(); // báo học viên khi khóa có bài mới
  lessonIndex.startIndexer(); // đánh chỉ mục bù nội dung bài học cho tìm kiếm ngữ nghĩa (chạy nền)
  hls.resumePending().catch((err) => console.error('[hls] resume', err.message));
});
