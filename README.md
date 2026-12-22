# LearningJS — Website khóa học & tài liệu JavaScript trực tuyến tích hợp AI

Đồ án tốt nghiệp · Khoa CNTT, Trường ĐH Tài nguyên và Môi trường TP.HCM · GVHD: ThS. Cao Hữu Thanh Vũ · SV: Trầm Xuân Trọng (1050080081)

Nền tảng e-commerce tài sản số cho khóa học JavaScript: bán & phân quyền truy cập video / tài liệu, bài tập lập trình chấm tự động, trợ lý AI tư vấn lộ trình, khu vực giảng viên và đối soát doanh thu.

## Tính năng theo tác nhân

| Tác nhân | Chức năng chính |
|---|---|
| **Học viên** | Tìm / xem / mua khóa học (ZaloPay), học video mã hóa (watermark), tài liệu PDF, quiz, **bài tập code JavaScript / TypeScript chấm tự động**, học tuần tự (xem ≥ 80% video), hỏi đáp theo bài, thông báo khóa học, wishlist, **trợ lý AI**: tư vấn khóa học, hỏi theo bài, tìm bài theo nghĩa, nhận xét code, lộ trình học cá nhân |
| **Giảng viên** | Đăng ký làm giảng viên kèm CV (admin duyệt), tạo khóa học → gửi duyệt, soạn chương / bài (Markdown, nhập từ Word) / quiz / bài tập, tải video & PDF lên storage riêng tư, **AI soạn nội dung bài & câu hỏi quiz**, trả lời hỏi đáp và đánh giá, gửi thông báo, xem **phân tích học tập**, **doanh thu** & chi trả |
| **Quản trị viên** | Duyệt đơn giảng viên, duyệt / từ chối khóa học, quản lý người dùng, đơn hàng, **khoản tiền sự cố** (hoàn tiền / mở lại), đánh giá, danh mục, dashboard và việc cần xử lý, **đối soát & chi trả** theo từng khóa đã bán, tỷ lệ hoa hồng |

## Công nghệ

- **FE:** React 18 + Vite, TanStack Query, Zustand, Tailwind CSS, CodeMirror 6, Recharts — `FE/hoisted-react/`
- **BE:** Node.js 22 + Express, MySQL 8 (mysql2, SQL thuần với prepared statement), JWT access/refresh — `BE/`
- **Object storage:** S3-compatible — MinIO khi dev (Cloudflare R2 / AWS S3 khi deploy, chỉ đổi biến `S3_*`)
- **Chấm code:** sandbox `isolated-vm` (V8 isolate) — Judge0 là runner tùy chọn cùng interface
- **AI:** Google Gemini hoặc Ollama cục bộ qua lớp `services/llm.js` (chuỗi model dự phòng, circuit breaker); tìm kiếm theo nghĩa bằng embedding + từ khóa
- **Thanh toán:** ZaloPay (sandbox), VNPay là cổng thay thế (`PAYMENT_PROVIDER`)

## Cài đặt

Yêu cầu: Node.js 22, MySQL 8. Tùy chọn: Go ≥ 1.24 (build MinIO), khóa Gemini API.

```bash
# 1. Backend
cd BE
npm install
cp .env.example .env          # điền DB_*, JWT_*, (ZALOPAY_*, GEMINI_API_KEY, S3_*) — xem chú thích trong file

# 2. CSDL — chọn 1 trong 2:
npm run db:setup              # DB mới, trống, từ database/full_schema.sql (38 bảng)
npm run db:restore -- backups/<file>.sql   # hoặc khôi phục bản sao lưu có sẵn dữ liệu demo

# 3. (DB đang chạy bản cũ) nâng cấp cấu trúc — các script đều chạy lại an toàn
node database/instructor_migration.js
node database/media_migration.js
node database/exercise_migration.js
node database/ai_migration.js
node database/revenue_migration.js
node database/application_migration.js
node database/hls_migration.js
node database/fee_migration.js
node database/application_cv_migration.js
node database/payout_items_migration.js
node database/lesson_visibility_migration.js
node database/video_access_migration.js
node database/ai_v2_migration.js
node database/ai_vectors_migration.js
node database/video_jobs_migration.js
node database/exercise_language_migration.js
node database/watch_progress_migration.js
node database/discussion_qa_migration.js
node database/engagement_migration.js
node database/payment_attempts_migration.js
node database/lesson_shown_migration.js
node database/session_device_migration.js

# 4. Dữ liệu demo (dev)
node database/seed_instructors.js
node --no-node-snapshot database/seed_exercises.js
node --no-node-snapshot database/seed_demo.js
npm run courses:add           # (tùy chọn) thêm khóa học mẫu từ database/seed-data/courses/

# 5. Object storage (MinIO local) — terminal riêng
go install github.com/minio/minio@latest   # 1 lần
npm run storage                             # API :9000 · console :9001

# 6. Chạy
npm run dev                   # API → http://localhost:3001
cd ../FE/hoisted-react && npm install && npm run dev   # → http://localhost:5173
```

Kiểm tra kết nối dịch vụ: `npm run check:services` (storage, sandbox, Judge0, Gemini). Thử callback ZaloPay trên máy cá nhân: `npm run tunnel`.

## Tài khoản demo (sau bước 4)

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Học viên | `demo.hocvien@hoisted.dev` | `Demo@12345` |
| Giảng viên | `will.sentance@hoisted.dev` (và 7 giảng viên khác `@hoisted.dev`) | `Instructor@123` |
| Quản trị viên | tài khoản ADMIN có sẵn trong DB | — |

## Kiểm thử & số liệu

| Lệnh | Nội dung | Kết quả mới nhất |
|---|---|---|
| `npm test` | 581 test API (Jest + Supertest), 31 bộ, trên DB riêng `<DB_NAME>_test` | 581/581 đạt (17/12/2026) |
| `npm run test:report` | Sinh bảng test case → `BE/tests/report/TEST-CASES.md` | cập nhật 17/12/2026 |
| `npm run load-test` | Kiểm thử tải (autocannon) → `BE/tests/load/` | ~480–1.600 req/s, 0 lỗi, 0 non-2xx (17/12/2026); xem `SUMMARY.md` |
| `npm run ai:eval` | 73 câu / tình huống đánh giá trợ lý với model thật → `BE/tests/ai-eval/LATEST.md` | 69/73 (17/12/2026; 4 câu trượt do lỗi mạng khi gọi AI), 0 khóa bịa |
| `npm run lint` (FE) | ESLint, 0 cảnh báo | đạt |

## Bảo mật (tóm tắt)

- Mật khẩu bcrypt cost 12 (native, không chặn event loop); ≥ 8 ký tự; giới hạn đăng nhập sai 10 lần / 15 phút / (IP + email)
- JWT access 15 phút + refresh 30 ngày (secret riêng, lưu & thu hồi trong DB)
- Phân quyền ở BE: `requireRole`, `requireOwnership` (chống IDOR — trả 404), `requireEnrollment`
- Video / PDF trong bucket private, chỉ cấp presigned URL ngắn hạn cho người có quyền
- Video tự mã hóa **HLS AES-128** sau khi tải lên (ffmpeg chạy nền): mỗi video 1 khóa riêng, khóa lưu trong DB đã bọc bằng `HLS_MASTER_KEY`, chỉ cấp qua `/api/lessons/:id/hls/key` cho người có quyền và có ghi nhật ký; các đoạn `.ts` là presigned URL ngắn hạn
- Sandbox chấm code: isolate riêng, giới hạn RAM / thời gian, không có `require` / `process` / mạng
- Thanh toán: kiểm chữ ký cổng, không tin trạng thái trên URL, idempotent (1 đơn chỉ chuyển PAID 1 lần), tiền đến trễ / trả hai lần được ghi thành khoản cần xử lý
- Nội dung do giảng viên soạn hiển thị qua Markdown / DOMPurify (chống XSS lưu trữ)
- `helmet`, CORS theo origin FE, prepared statement 100%, rate limit cho chạy code & AI

## Triển khai

Thư mục `deploy/` chạy toàn bộ hệ thống trên 1 máy chủ Linux (amd64 / arm64) bằng Docker Compose: Caddy (HTTPS tự động, FE), API, worker mã hóa video, MySQL 8, MinIO. Cần tên miền và subdomain `media.` cùng trỏ về máy chủ, mở cổng 80 và 443.

```bash
cd deploy
./setup.sh <tên-miền>          # sinh .env với khóa ngẫu nhiên, rồi điền GEMINI_API_KEY, MAIL_*
docker compose up -d --build
./import.sh ~/learningjs-data.tar   # (tùy chọn) dữ liệu xuất từ máy dev bằng: cd BE && npm run deploy:export
./backup.sh                    # sao lưu CSDL
```

## Sao lưu dữ liệu

```bash
cd BE
npm run db:backup             # → BE/backups/<db>-<thời điểm>.sql (không đưa lên git)
npm run db:export-schema      # cập nhật database/full_schema.sql sau khi đổi cấu trúc
npm run db:recompute-stats    # đồng bộ đánh giá / học viên / số bài của khóa học với dữ liệu thật (thêm `-- --dedupe-sections` để dọn section rỗng bị trùng)
```

## Hạn chế & hướng phát triển

- HLS AES-128 chống tải / chia sẻ link, nhưng khóa vẫn phải giao cho trình duyệt người xem → không chống được người cố tình trích khóa hay quay màn hình (cần DRM Widevine/FairPlay — dịch vụ trả phí); watermark email giúp truy vết
- Rate limit, job định kỳ và ảnh tải lên còn gắn với một tiến trình API (mã hóa video đã tách được worker riêng) → chạy nhiều máy cần Redis và S3 cho ảnh
- Chấm code hỗ trợ JavaScript và TypeScript; mở rộng ngôn ngữ khác bằng Judge0 tự host
- Chi trả giảng viên thủ công (chuyển khoản + ghi nhận); split payment tự động cần tài khoản merchant riêng
- Gemini free tier hay quá tải — hệ thống tự chuyển model, nên dùng gói trả phí khi chạy thật
- 1 tiến trình Node đọc được khoảng 500–1.600 req/s tùy endpoint rồi bão hòa → mở rộng bằng nhiều tiến trình / cache
