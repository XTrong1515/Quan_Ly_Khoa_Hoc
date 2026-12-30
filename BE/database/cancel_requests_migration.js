/**
 * Migration — học viên gửi yêu cầu hủy đơn, admin duyệt / từ chối
 * Run: node database/cancel_requests_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * order_cancel_requests: mỗi lần gửi = 1 dòng, một đơn chỉ có tối đa 1 dòng PENDING (khóa dòng orders khi tạo).
 *   PENDING (chờ admin) | APPROVED (đơn đã hủy) | REJECTED (giữ đơn, admin_note = lý do) | WITHDRAWN (học viên thu hồi)
 *   | CLOSED (đơn tự kết thúc trước khi admin xem: hết hạn, thanh toán thất bại)
 * order_status: trạng thái đơn LÚC GỬI — đơn chờ thanh toán có thể được trả tiền trong khi yêu cầu còn chờ.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function run() {
  console.log(`=== Cancel requests migration (${DB}) ===`);
  const [rows] = await pool.query(
    "SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'order_cancel_requests'", [DB],
  );
  if (rows.length) console.log('  skip: order_cancel_requests already exists');
  else {
    await pool.query(`
      CREATE TABLE order_cancel_requests (
        id           INT AUTO_INCREMENT PRIMARY KEY,
        order_id     INT NOT NULL,
        user_id      INT NOT NULL,
        order_status ENUM('PENDING','PAID') NOT NULL COMMENT 'trạng thái đơn lúc gửi yêu cầu',
        reason       VARCHAR(30)  NOT NULL COMMENT 'mã lý do, xem services/cancel-requests.js',
        note         VARCHAR(500) NULL COMMENT 'học viên viết thêm',
        status       ENUM('PENDING','APPROVED','REJECTED','WITHDRAWN','CLOSED') NOT NULL DEFAULT 'PENDING',
        admin_note   VARCHAR(500) NULL COMMENT 'phản hồi cho học viên',
        handled_by   INT NULL,
        handled_at   TIMESTAMP NULL,
        created_at   TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_order (order_id),
        KEY idx_status_created (status, created_at),
        CONSTRAINT fk_cancel_requests_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
        CONSTRAINT fk_cancel_requests_user  FOREIGN KEY (user_id)  REFERENCES users (id)  ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    console.log('  created: order_cancel_requests');
  }
  console.log('Done.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
