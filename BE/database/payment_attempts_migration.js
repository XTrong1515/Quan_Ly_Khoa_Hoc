/**
 * Migration — theo dõi từng lần mở cổng thanh toán và các khoản tiền cần admin xử lý
 * Run: node database/payment_attempts_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * payment_attempts: mỗi lần mở cổng / mỗi kết quả cổng trả về = 1 dòng. Server tự hỏi lại cổng các dòng OPEN
 *   → học viên trả tiền rồi đóng trình duyệt vẫn được mở khóa học, đơn đã trả không bị tự hủy sau 24h.
 * payment_issues: tiền đã về nhưng không gắn được với khóa học đang mở → admin hoàn tiền hoặc mở lại khóa.
 *   AFTER_CANCEL (trả sau khi đơn đã hủy) | DUPLICATE (trả 2 lần 1 đơn) | CANCELLED_PAID (hủy đơn đã trả)
 * orders.cancel_reason: vì sao đơn bị hủy. orders.payment_method bỏ mặc định 'VNPAY' (đơn 0đ / xác nhận tay bị ghi sai cổng).
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

const TABLES = {
  payment_attempts: `
    CREATE TABLE payment_attempts (
      id             INT AUTO_INCREMENT PRIMARY KEY,
      order_id       INT NOT NULL,
      provider       VARCHAR(20)  NOT NULL COMMENT 'ZALOPAY | VNPAY | MOCK',
      provider_ref   VARCHAR(120) NOT NULL COMMENT 'ZaloPay: app_trans_id; VNPay: mã đơn:mã giao dịch',
      amount         DECIMAL(12,2) NOT NULL,
      status         ENUM('OPEN','PAID','FAILED','EXPIRED') NOT NULL DEFAULT 'OPEN',
      transaction_id VARCHAR(100) NULL,
      checked_at     TIMESTAMP NULL COMMENT 'lần gần nhất server hỏi lại cổng',
      created_at     TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_provider_ref (provider, provider_ref),
      KEY idx_order (order_id),
      KEY idx_status_created (status, created_at),
      CONSTRAINT fk_payment_attempts_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  payment_issues: `
    CREATE TABLE payment_issues (
      id             INT AUTO_INCREMENT PRIMARY KEY,
      order_id       INT NOT NULL,
      kind           ENUM('AFTER_CANCEL','DUPLICATE','CANCELLED_PAID') NOT NULL,
      amount         DECIMAL(12,2) NOT NULL,
      provider       VARCHAR(20)  NULL,
      transaction_id VARCHAR(100) NOT NULL,
      status         ENUM('OPEN','RESOLVED') NOT NULL DEFAULT 'OPEN',
      resolution     ENUM('REFUNDED','REOPENED','NO_REFUND') NULL,
      refund_ref     VARCHAR(100) NULL COMMENT 'mã giao dịch hoàn tiền',
      note           VARCHAR(500) NULL,
      resolved_by    INT NULL,
      resolved_at    TIMESTAMP NULL,
      created_at     TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_order_kind_tx (order_id, kind, transaction_id),
      KEY idx_status (status, created_at),
      CONSTRAINT fk_payment_issues_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
};

async function run() {
  console.log(`=== Payment attempts migration (${DB}) ===\n`);
  for (const [name, ddl] of Object.entries(TABLES)) {
    const [rows] = await pool.query(
      'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [DB, name],
    );
    if (rows.length) { console.log(`  skip: ${name} already exists`); continue; }
    await pool.query(ddl);
    console.log(`  created: ${name}`);
  }

  const [col] = await pool.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'cancel_reason'", [DB],
  );
  if (col.length) console.log('  skip: orders.cancel_reason already exists');
  else {
    await pool.query("ALTER TABLE orders ADD COLUMN cancel_reason VARCHAR(255) NULL COMMENT 'vì sao đơn bị hủy' AFTER paid_at");
    console.log('  added: orders.cancel_reason');
  }

  await pool.query("ALTER TABLE orders MODIFY payment_method VARCHAR(50) NULL DEFAULT NULL COMMENT 'ZALOPAY | VNPAY | MANUAL | FREE'");
  const [free]   = await pool.query("UPDATE orders SET payment_method = 'FREE' WHERE transaction_id = 'FREE' AND COALESCE(payment_method, '') <> 'FREE'");
  const [manual] = await pool.query("UPDATE orders SET payment_method = 'MANUAL' WHERE transaction_id LIKE 'ADMIN-%' AND COALESCE(payment_method, '') <> 'MANUAL'");
  console.log(`  payment_method: ${free.affectedRows} đơn 0đ, ${manual.affectedRows} đơn admin xác nhận được ghi đúng cách thanh toán`);
  console.log('\nDone.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
