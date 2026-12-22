# API + worker mã hóa video (cùng image, khác lệnh chạy). Chạy được trên amd64 và arm64.
FROM node:22-bookworm-slim AS deps
# Trình biên dịch chỉ dùng khi isolated-vm không có bản dựng sẵn cho kiến trúc máy
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libatomic1 \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Kiểm tra ngay lúc build: module native và ffmpeg có chạy được trên kiến trúc này không
RUN node --no-node-snapshot -e "\
const ivm = require('isolated-vm');\
const iso = new ivm.Isolate({ memoryLimit: 32 });\
if (iso.createContextSync().evalSync('1 + 1') !== 2) throw new Error('isolated-vm');\
require('@node-rs/bcrypt');\
require('child_process').execFileSync(require('ffmpeg-static'), ['-version']);\
console.log('native OK', process.arch)"
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 3001
CMD ["node", "--no-node-snapshot", "index.js"]
