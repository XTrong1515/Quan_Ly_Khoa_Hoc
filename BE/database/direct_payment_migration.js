/**
 * Migration — chuyển khoản thẳng cho giảng viên + CV trong đơn đăng ký giảng viên
 * Run: node database/direct_payment_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * orders.payee_* = người nhận tiền, CHỤP LẠI lúc đặt đơn (giảng viên đổi tài khoản sau đó không ảnh hưởng đơn đang chờ).
 * payee_id NULL = đơn thu qua nền tảng (ZaloPay / VNPay) như trước.
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function addColumnIfMissing(table, column, definition) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB, table, column],
  );
  if (rows.length) { console.log(`  skip: ${table}.${column} already exists`); return; }
  await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  console.log(`  added: ${table}.${column}`);
}

async function run() {
  console.log(`=== Direct payment migration (${DB}) ===\n\n[orders]`);
  await addColumnIfMissing('orders', 'payee_id', "INT NULL COMMENT 'giảng viên nhận tiền trực tiếp; NULL = thu qua nền tảng'");
  await addColumnIfMissing('orders', 'payee_bank_name', 'VARCHAR(100) NULL');
  await addColumnIfMissing('orders', 'payee_account_number', 'VARCHAR(30) NULL');
  await addColumnIfMissing('orders', 'payee_account_name', 'VARCHAR(100) NULL');
  await addColumnIfMissing('orders', 'transfer_reported_at', "DATETIME NULL COMMENT 'học viên báo đã chuyển khoản'");
  await addColumnIfMissing('orders', 'transfer_escalated_at', "DATETIME NULL COMMENT 'đã báo admin vì giảng viên chưa xác nhận'");
  await addColumnIfMissing('orders', 'cancelled_by', "ENUM('EXPIRED','USER','ADMIN') NULL");
  const [idx] = await pool.query(
    "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'orders' AND INDEX_NAME = 'idx_payee_status'",
    [DB],
  );
  if (!idx.length) {
    await pool.query('ALTER TABLE orders ADD INDEX idx_payee_status (payee_id, status), ADD CONSTRAINT fk_orders_payee FOREIGN KEY (payee_id) REFERENCES users(id)');
    console.log('  added: idx_payee_status, fk_orders_payee');
  }

  console.log('\n[instructor_applications]');
  await addColumnIfMissing('instructor_applications', 'cv_key', "VARCHAR(255) NULL COMMENT 'object key trong bucket riêng tư — không trả ra API' AFTER course_idea");
  await addColumnIfMissing('instructor_applications', 'cv_name', 'VARCHAR(255) NULL AFTER cv_key');
  console.log('\nDone.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
