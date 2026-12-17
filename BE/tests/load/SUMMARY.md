# Kiểm thử tải — tóm tắt cho báo cáo (cập nhật 17/12/2026)

Chạy: `cd BE && npm run load-test` · autocannon, 15 s / kịch bản · server 1 tiến trình Node (NODE_ENV=production), pool MySQL 10 kết nối · Windows 11 x64, Node 22 · dữ liệu sao từ DB dev.
Chi tiết từng lần chạy: `BEFORE-bcryptjs.md`, `AFTER-native-bcrypt.md`, `results/*.json`. Số liệu dao động ~±25% giữa các lần chạy trên máy cá nhân → nên lấy nhiều lần.

## 1. Năng lực các endpoint đọc (đo 17/12/2026, dữ liệu 15 khóa)

| Endpoint | 50 kết nối | 200 kết nối | Lỗi / non-2xx |
|---|---|---|---|
| `GET /api/courses` (danh sách) | ~1.570 req/s · p99 69 ms | ~1.600 req/s · p99 180 ms | 0 |
| `GET /api/courses/:slug` (chi tiết) | ~850 req/s · p99 168 ms | ~800 req/s · p99 448 ms | 0 |
| `GET /api/home` | ~900 req/s · p99 111 ms | ~890 req/s · p99 410 ms | 0 |
| `GET /api/lessons/:id` (đã mua, có kiểm tra quyền) | ~480 req/s · p99 347 ms | ~600 req/s · p99 441 ms | 0 |

Nhận xét: từ 50 → 200 kết nối throughput không tăng đáng kể, độ trễ tăng theo → 1 tiến trình Node đã bão hòa (request xếp hàng), không phát sinh lỗi. Vào bài học chậm nhất vì mỗi request kiểm ghi danh, khóa học tuần tự và yêu cầu hoàn thành. Hướng mở rộng: chạy nhiều tiến trình (PM2 cluster / nhiều container sau load balancer), cache trang chủ / danh mục.

Số `GET /api/lessons/:id` đo ngày 26/10 (~760–800 req/s) là trước khi có học tuần tự và thời lượng xem tối thiểu, nên không so trực tiếp được.

## 2. Điểm nghẽn tìm được & tối ưu: hash mật khẩu (so sánh đo ngày 26/10/2026)

bcryptjs (JavaScript thuần) tính bcrypt cost 12 **trên luồng chính** của Node → khi nhiều người đăng nhập, toàn bộ server bị chặn.
Đổi sang `@node-rs/bcrypt` (native, chạy trên thread pool libuv) — cùng định dạng hash `$2a$/$2b$`, không phải đổi dữ liệu (`src/utils/hash.js`).

| Chỉ số | bcryptjs (trước) | @node-rs/bcrypt (sau) | Thay đổi |
|---|---|---|---|
| Đăng nhập, 20 kết nối — throughput | 3 req/s | 15 req/s | ×5 |
| Đăng nhập — p50 | 4.939 ms | 1.252–1.338 ms | −73% |
| Trang chủ khi có 20 lượt đăng nhập song song — throughput | 18 req/s | 271–470 req/s | ×15–26 |
| Trang chủ khi có 20 lượt đăng nhập song song — p99 | 6.124 ms | 193–528 ms | −91–97% |

Ghi chú: đăng nhập vẫn "chậm" (~1,3 s khi 20 người cùng lúc) là có chủ đích — bcrypt cost 12 để chống dò mật khẩu offline; ngoài ra có giới hạn 10 lần sai / 15 phút / (IP + email). Giới hạn tần suất được tắt riêng khi đo.
