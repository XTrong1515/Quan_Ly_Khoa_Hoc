/**
 * Migration — gắn từng khóa đã bán với khoản chi trả của nó
 * Run: node database/payout_items_migration.js   (chạy lại nhiều lần vẫn an toàn)
 *
 * order_items.payout_id: NULL = chưa chi trả; có giá trị = nằm trong khoản chi trả đó.
 * Hủy khoản chi trả (xóa dòng) → ON DELETE SET NULL tự trả các đơn về "chưa chi trả".
 *
 * Khoản chi trả cũ chỉ ghi số tiền: gắn lại khi các đơn cũ nhất cộng lại ĐÚNG BẰNG số tiền đó.
 * Không khớp thì để nguyên — phần đã trả trước được khấu trừ vào lần chi trả sau (xem services/revenue.js).
 */
require('dotenv').config({ quiet: true });
const pool = require('../src/config/db');

const DB = process.env.DB_NAME || 'course_mng';

async function addColumn() {
  const [rows] = await pool.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'payout_id'",
    [DB],
  );
  if (rows.length) { console.log('  skip: order_items.payout_id already exists'); return; }
  await pool.query(
    `ALTER TABLE order_items
       ADD COLUMN payout_id INT NULL COMMENT 'khoản chi trả giảng viên chứa khóa này; NULL = chưa chi trả' AFTER instructor_earning,
       ADD CONSTRAINT fk_order_items_payout FOREIGN KEY (payout_id) REFERENCES instructor_payouts (id) ON DELETE SET NULL`,
  );
  console.log('  added: order_items.payout_id');
}

async function backfill() {
  const [payouts] = await pool.query(
    `SELECT p.id, p.instructor_id, p.amount, p.created_at FROM instructor_payouts p
     WHERE NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.payout_id = p.id) ORDER BY p.id`,
  );
  for (const p of payouts) {
    const [items] = await pool.query(
      `SELECT oi.id, oi.instructor_earning AS earning
       FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'PAID'
       WHERE oi.instructor_id = ? AND oi.payout_id IS NULL AND oi.instructor_earning > 0 AND o.paid_at <= ?
       ORDER BY o.paid_at, oi.id`,
      [p.instructor_id, p.created_at],
    );
    const ids = []; let sum = 0;
    for (const i of items) {
      if (sum >= Number(p.amount)) break;
      sum += Number(i.earning); ids.push(i.id);
    }
    if (ids.length && sum === Number(p.amount)) {
      await pool.query('UPDATE order_items SET payout_id = ? WHERE id IN (?)', [p.id, ids]);
      console.log(`  payout #${p.id}: gắn ${ids.length} khóa đã bán`);
    } else {
      console.log(`  payout #${p.id}: số tiền không khớp trọn đơn nào — giữ nguyên, sẽ khấu trừ vào lần chi trả sau`);
    }
  }
}

async function run() {
  console.log(`=== Payout items migration (${DB}) ===\n`);
  await addColumn();
  await backfill();
  console.log('\nDone.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
