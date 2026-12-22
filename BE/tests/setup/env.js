/**
 * Jest setupFiles — chạy trước mỗi file test, trước khi require app.
 * Trỏ DB_NAME sang DB test; dotenv trong src/config/db.js không ghi đè biến đã có.
 */
process.env.DOTENV_CONFIG_QUIET = 'true';
const { TEST_DB } = require('./test-db');

process.env.NODE_ENV = 'test';
process.env.DB_NAME  = TEST_DB;
process.env.CODE_RUN_RATE_LIMIT = '1000'; // test giới hạn tần suất riêng trong exercise.test.js
process.env.CODE_RUNNER = 'isolated-vm';
process.env.QUIZ_RETRY_SECONDS = '0'; // test giãn cách làm lại quiz bật riêng trong business-flows.test.js
process.env.SEQUENTIAL_LESSONS = 'false'; // học lần lượt: test khác mở thẳng bài bất kỳ; lesson-access.test.js tự bật
process.env.HLS_AUTO = 'false'; // không chạy ffmpeg nền trong test (hls.test.js gọi processLesson trực tiếp)
process.env.LLM_PROVIDER = 'gemini'; // .env dev có thể bật AI local (auto/ollama); ai.test.js tự bật với fetch giả
process.env.AI_CHAT_RATE_LIMIT = '1000';
process.env.AI_GENERATE_RATE_LIMIT = '1000';
process.env.AI_GUEST_RATE_LIMIT = '4'; // ai.test.js kiểm tra lượt thứ 5 bị chặn
process.env.AUTH_LOGIN_RATE_LIMIT = '1000';
process.env.AUTH_REGISTER_RATE_LIMIT = '1000';
process.env.AUTH_RESET_RATE_LIMIT = '1000';
process.env.AUTH_OTP_RATE_LIMIT = '1000';
process.env.AUTH_REFRESH_RATE_LIMIT = '1000';
// Mặc định test chạy như khi CHƯA cấu hình VNPay (dotenv không ghi đè biến đã tồn tại);
// test riêng tự bật VNPay để kiểm tra chữ ký
process.env.VNPAY_TMN_CODE = '';
process.env.VNPAY_HASH_SECRET = '';
process.env.ZALOPAY_APP_ID = ''; // zalopay.test.js tự bật với khóa giả + mock fetch
process.env.ZALOPAY_KEY1 = '';
process.env.ZALOPAY_KEY2 = '';
process.env.PAYMENT_FEE_PERCENT = '0'; // .env dev có thể đặt phí demo; test phí cổng tự đặt trong revenue.test.js
process.env.AI_INDEX_AUTO = 'false'; // không gọi embedding nền trong test (ai-search.test.js gọi indexLesson trực tiếp)
process.env.AI_SEARCH_RATE_LIMIT = '1000';
process.env.AI_REVIEW_RATE_LIMIT = '1000';
process.env.DISCUSSION_RATE_LIMIT = '1000'; // discussion.test.js tự hạ để kiểm tra chặn spam
for (const name of ['SEARCH_MIN_SCORE', 'RAG_MIN_SCORE', 'OLLAMA_SEARCH_MIN_SCORE', 'OLLAMA_RAG_MIN_SCORE']) {
  process.env[name] = ''; // .env dev có thể chỉnh ngưỡng; test kiểm tra giá trị mặc định trong code
}
