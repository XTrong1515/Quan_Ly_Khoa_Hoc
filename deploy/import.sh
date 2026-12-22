#!/usr/bin/env bash
# Nạp dữ liệu từ máy dev (BE: npm run deploy:export). Dùng: ./import.sh ~/learningjs-data.tar [--force]
set -euo pipefail
cd "$(dirname "$0")"

archive="${1:-}"
[[ -f "$archive" ]] || { echo "Dùng: ./import.sh <learningjs-data.tar> [--force]" >&2; exit 1; }
[[ -f .env ]] || { echo "Chưa có deploy/.env — chạy ./setup.sh trước" >&2; exit 1; }
domain="$(sed -n 's/^DOMAIN=//p' .env)"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
tar -xf "$archive" -C "$work"
key="$(tr -d '[:space:]' < "$work/hls-master-key.txt")"
[[ "$key" =~ ^[0-9a-f]{64}$ ]] || { echo "File dữ liệu thiếu khóa video hợp lệ" >&2; exit 1; }

docker compose up -d --wait mysql minio
sql() { docker compose exec -T mysql sh -c 'exec mysql --default-character-set=utf8mb4 -uroot -p"$MYSQL_ROOT_PASSWORD" "$@"' sh "$@" 2> >(grep -v 'Using a password' >&2); }

users="$(sql -N -e 'SELECT COUNT(*) FROM users' course_mng)"
if [[ "$users" != 0 && "${2:-}" != --force ]]; then
  echo "CSDL trên máy chủ đang có $users tài khoản. Nạp sẽ XÓA HẾT dữ liệu hiện tại." >&2
  echo "Sao lưu bằng ./backup.sh rồi chạy lại với --force nếu chắc chắn." >&2; exit 1
fi

docker compose stop api worker
echo "→ Cơ sở dữ liệu"
# Ảnh bìa / avatar lưu URL tuyệt đối của máy dev → đổi sang tên miền thật
sed "s#http://localhost:3001/uploads/#https://$domain/uploads/#g" "$work/db.sql" | sql course_mng
sql -e 'DELETE FROM refresh_tokens' course_mng

echo "→ Video, tài liệu, ảnh"
docker compose run --rm --user root -e S3_ENDPOINT=http://minio:9000 -v "$work:/import:ro" api \
  sh -c 'node scripts/deploy-data.js import /import && chown -R node:node uploads'

# Khóa video trong CSDL được bọc bằng master key của máy dev → máy chủ phải dùng đúng khóa đó
sed -i "s/^HLS_MASTER_KEY=.*/HLS_MASTER_KEY=$key/" .env
docker compose up -d
echo "Xong: https://$domain — nhớ đổi mật khẩu admin và các tài khoản demo."
