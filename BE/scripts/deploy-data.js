/**
 * Chuyển dữ liệu từ máy dev lên máy chủ (thư mục deploy/).
 *   node scripts/deploy-data.js export          máy dev: CSDL + video/tài liệu + ảnh → backups/learningjs-data.tar
 *   node scripts/deploy-data.js import <dir>    máy chủ: nạp video/tài liệu + ảnh (deploy/import.sh gọi, CSDL nạp riêng)
 *   node scripts/deploy-data.js ensure-bucket   máy chủ: tạo bucket private nếu chưa có
 *
 * Đọc / ghi qua S3 API (không chép thư mục dữ liệu MinIO) nên đích có thể là MinIO, Cloudflare R2 hay S3.
 * File .tar chứa dữ liệu người dùng và khóa video → không chia sẻ, không đưa lên git.
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { pipeline } = require('stream/promises');
const {
  S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand, HeadBucketCommand, CreateBucketCommand,
} = require('@aws-sdk/client-s3');

const ROOT = path.join(__dirname, '..');
const UPLOADS = process.env.UPLOADS_DIR || path.join(ROOT, 'uploads');
const Bucket = process.env.S3_BUCKET || 'hoisted-media';
const PARALLEL = 8;

const s3 = new S3Client({
  region: process.env.S3_REGION || 'us-east-1',
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID || '', secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '' },
});

async function forEachParallel(items, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

async function ensureBucket() {
  try {
    await s3.send(new HeadBucketCommand({ Bucket }));
  } catch (err) {
    if (err.$metadata?.httpStatusCode !== 404) throw err;
    await s3.send(new CreateBucketCommand({ Bucket }));
  }
  console.log(`✔ Bucket "${Bucket}" sẵn sàng`);
}

/** Khóa bọc khóa video đang dùng — cùng quy tắc với getMasterKey() trong services/video/hls.js. */
function currentMasterKey() {
  const hex = process.env.HLS_MASTER_KEY;
  if (/^[0-9a-f]{64}$/i.test(hex || '')) return hex.toLowerCase();
  return Buffer.from(
    crypto.hkdfSync('sha256', process.env.JWT_ACCESS_SECRET || 'hoisted-dev', 'hoisted', 'hls-master-key', 32),
  ).toString('hex');
}

async function exportMedia(dir) {
  fs.mkdirSync(path.join(dir, 'media'));
  const objects = [];
  let ContinuationToken;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket, ContinuationToken }));
    for (const o of page.Contents ?? []) objects.push({ key: o.Key, size: o.Size, file: `${objects.length}.bin` });
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (ContinuationToken);

  await forEachParallel(objects, async (o) => {
    const res = await s3.send(new GetObjectCommand({ Bucket, Key: o.key }));
    o.type = res.ContentType;
    await pipeline(res.Body, fs.createWriteStream(path.join(dir, 'media', o.file)));
  });
  fs.writeFileSync(path.join(dir, 'media.json'), JSON.stringify(objects));
  console.log(`✔ ${objects.length} file video / tài liệu`);
}

async function exportAll() {
  const backups = path.join(ROOT, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  const dir = fs.mkdtempSync(path.join(backups, 'deploy-'));
  try {
    await exportMedia(dir);

    const dump = spawnSync(process.execPath, [path.join(__dirname, 'db-tools.js'), 'backup'], { encoding: 'utf8' });
    if (dump.status !== 0) throw new Error(dump.stderr.trim() || 'Sao lưu CSDL lỗi');
    const file = dump.stdout.match(/→ (.+\.sql)/)?.[1];
    if (!file) throw new Error('Không tìm thấy file sao lưu CSDL');
    fs.renameSync(path.join(ROOT, file), path.join(dir, 'db.sql'));
    console.log('✔ Cơ sở dữ liệu');

    if (fs.existsSync(UPLOADS)) fs.cpSync(UPLOADS, path.join(dir, 'uploads'), { recursive: true });
    else fs.mkdirSync(path.join(dir, 'uploads'));
    fs.writeFileSync(path.join(dir, 'hls-master-key.txt'), currentMasterKey());

    // Đường dẫn tương đối: GNU tar trên Windows hiểu "C:" là tên máy
    const name = path.basename(dir);
    const tar = spawnSync('tar', ['-cf', 'learningjs-data.tar', '-C', name, '.'], { cwd: backups, encoding: 'utf8' });
    if (tar.status !== 0) throw new Error(`tar lỗi: ${tar.error?.message || tar.stderr}`);
    const out = path.join(backups, 'learningjs-data.tar');
    console.log(`✔ ${out} (${Math.round(fs.statSync(out).size / 1024 / 1024)} MB)`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function importAll(dir) {
  if (!dir || !fs.existsSync(path.join(dir, 'media.json'))) throw new Error('Cách dùng: import <thư mục đã giải nén>');
  await ensureBucket();
  const objects = JSON.parse(fs.readFileSync(path.join(dir, 'media.json'), 'utf8'));
  await forEachParallel(objects, async (o) => {
    const file = path.join(dir, 'media', path.basename(o.file));
    const { size } = fs.statSync(file);
    if (size !== o.size) throw new Error(`File ${o.key} bị thiếu dữ liệu (${size}/${o.size} byte)`);
    await s3.send(new PutObjectCommand({
      Bucket, Key: o.key, ContentType: o.type, ContentLength: size, Body: fs.createReadStream(file),
    }));
  });
  console.log(`✔ Đã nạp ${objects.length} file video / tài liệu`);
  fs.cpSync(path.join(dir, 'uploads'), UPLOADS, { recursive: true });
  console.log('✔ Đã nạp ảnh tải lên');
}

const commands = { export: exportAll, import: importAll, 'ensure-bucket': ensureBucket };
if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  if (!commands[cmd]) {
    console.log('Lệnh: export | import <dir> | ensure-bucket');
    process.exit(1);
  }
  commands[cmd](...args).catch((err) => { console.error('✘', err.message || err.code || err); process.exit(1); });
}

module.exports = { currentMasterKey };
