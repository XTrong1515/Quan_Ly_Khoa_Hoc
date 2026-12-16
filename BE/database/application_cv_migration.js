/**
 * Migration — CV (PDF) trong đơn đăng ký giảng viên
 * Run: node database/application_cv_migration.js   (chạy lại nhiều lần vẫn an toàn)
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
  console.log(`=== Application CV migration (${DB}) ===`);
  await addColumnIfMissing('instructor_applications', 'cv_key', "VARCHAR(255) NULL COMMENT 'object key trong bucket riêng tư — không trả ra API' AFTER course_idea");
  await addColumnIfMissing('instructor_applications', 'cv_name', 'VARCHAR(255) NULL AFTER cv_key');
  console.log('Done.');
}

run()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
