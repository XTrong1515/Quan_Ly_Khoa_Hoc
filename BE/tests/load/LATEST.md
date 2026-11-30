# Kết quả kiểm thử tải — 13:34:26 27/11/2026

Công cụ: autocannon · 15 s / kịch bản · server NODE_ENV=production, 1 tiến trình Node, pool MySQL 10 kết nối · hash mật khẩu: @node-rs/bcrypt (native, thread pool) · dữ liệu: 12 khóa học (sao từ DB dev) · máy chạy: win32 x64, Node v22.16.0

| Kịch bản | Endpoint | Kết nối đồng thời | Req/s | p50 (ms) | p90 (ms) | p99 (ms) | Lỗi | Non-2xx |
|---|---|---|---|---|---|---|---|---|
| Trang chủ | `/api/home` | 50 | 1133 | 38 | 69 | 107 | 0 | 0 |
| Trang chủ | `/api/home` | 200 | 1420 | 131 | 165 | 244 | 0 | 0 |
| Danh sách khóa học | `/api/courses` | 50 | 1433 | 31 | 45 | 91 | 0 | 0 |
| Danh sách khóa học | `/api/courses` | 200 | 1520 | 123 | 151 | 220 | 0 | 0 |
| Chi tiết khóa học | `/api/courses/javascript-nen-tang` | 50 | 1274 | 36 | 46 | 90 | 0 | 0 |
| Chi tiết khóa học | `/api/courses/javascript-nen-tang` | 200 | 1311 | 143 | 169 | 305 | 0 | 0 |
| Vào bài học (đã mua) | `/api/lessons/:id` | 50 | 750 | 62 | 74 | 145 | 0 | 0 |
| Vào bài học (đã mua) | `/api/lessons/:id` | 200 | 753 | 248 | 298 | 541 | 0 | 0 |
| Đăng nhập (bcrypt 12) | `/api/auth/login` | 20 | 15 | 1308 | 1560 | 1647 | 0 | 0 |
| Trang chủ khi có 20 lượt đăng nhập song song | `/api/home` | 50 | 542 | 82 | 117 | 261 | 0 | 0 |

Ghi chú: đăng nhập chậm có chủ đích — bcrypt cost 12 (~250 ms CPU / lần) để chống dò mật khẩu offline; giới hạn tần suất đăng nhập được tắt riêng cho bài đo này.
