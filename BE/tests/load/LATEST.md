# Kết quả kiểm thử tải — 17:16:29 17/12/2026

Công cụ: autocannon · 15 s / kịch bản · server NODE_ENV=production, 1 tiến trình Node, pool MySQL 10 kết nối · hash mật khẩu: @node-rs/bcrypt (native, thread pool) · dữ liệu: 15 khóa học (sao từ DB dev) · máy chạy: win32 x64, Node v22.16.0

| Kịch bản | Endpoint | Kết nối đồng thời | Req/s | p50 (ms) | p90 (ms) | p99 (ms) | Lỗi | Non-2xx |
|---|---|---|---|---|---|---|---|---|
| Trang chủ | `/api/home` | 50 | 897 | 49 | 77 | 111 | 0 | 0 |
| Trang chủ | `/api/home` | 200 | 894 | 199 | 318 | 410 | 0 | 0 |
| Danh sách khóa học | `/api/courses` | 50 | 1572 | 29 | 39 | 69 | 0 | 0 |
| Danh sách khóa học | `/api/courses` | 200 | 1606 | 119 | 140 | 180 | 0 | 0 |
| Chi tiết khóa học | `/api/courses/cau-truc-du-lieu-va-giai-thuat-javascript` | 50 | 850 | 51 | 80 | 168 | 0 | 0 |
| Chi tiết khóa học | `/api/courses/cau-truc-du-lieu-va-giai-thuat-javascript` | 200 | 796 | 217 | 343 | 448 | 0 | 0 |
| Vào bài học (đã mua) | `/api/lessons/:id` | 50 | 481 | 84 | 165 | 347 | 0 | 0 |
| Vào bài học (đã mua) | `/api/lessons/:id` | 200 | 601 | 323 | 335 | 441 | 0 | 0 |
| Đăng nhập (bcrypt 12) | `/api/auth/login` | 20 | 17 | 1189 | 1291 | 1322 | 0 | 0 |
| Trang chủ khi có 20 lượt đăng nhập song song | `/api/home` | 50 | 452 | 103 | 134 | 217 | 0 | 0 |

Ghi chú: đăng nhập chậm có chủ đích — bcrypt cost 12 (~250 ms CPU / lần) để chống dò mật khẩu offline; giới hạn tần suất đăng nhập được tắt riêng cho bài đo này.
