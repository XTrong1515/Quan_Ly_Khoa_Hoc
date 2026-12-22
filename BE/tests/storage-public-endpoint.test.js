/* Presigned URL ký theo địa chỉ trình duyệt dùng (S3_PUBLIC_ENDPOINT); không đặt thì giữ S3_ENDPOINT. */
const ENV = {
  S3_ENDPOINT: 'http://minio:9000', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 'secret123', S3_FORCE_PATH_STYLE: 'true',
};
const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; });

async function hosts(publicEndpoint) {
  process.env = { ...saved, ...ENV, S3_PUBLIC_ENDPOINT: publicEndpoint };
  let storage;
  jest.isolateModules(() => { storage = require('../src/utils/storage'); });
  const urls = await Promise.all([
    storage.presignDownload('a/b.mp4'), storage.presignUpload('a/b.mp4', 'video/mp4'),
  ]);
  return urls.map((u) => new URL(u).origin);
}

it('ký bằng địa chỉ công khai khi có S3_PUBLIC_ENDPOINT', async () => {
  expect(await hosts('https://media.demo.example')).toEqual(['https://media.demo.example', 'https://media.demo.example']);
});

it('bỏ trống thì dùng S3_ENDPOINT', async () => {
  expect(await hosts('')).toEqual(['http://minio:9000', 'http://minio:9000']);
});
