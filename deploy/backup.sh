#!/usr/bin/env bash
# Sao lưu CSDL vào deploy/backups/, giữ 7 bản mới nhất. Cron hằng ngày: 0 3 * * * ~/DATT/deploy/backup.sh
set -euo pipefail
cd "$(dirname "$0")"
umask 077
mkdir -p backups
file="backups/course_mng-$(date +%Y%m%d-%H%M%S).sql.gz"
# Ghi ra file tạm trước: dump lỗi giữa chừng không để lại bản sao lưu hỏng
docker compose exec -T mysql sh -c \
  'exec mysqldump --single-transaction --default-character-set=utf8mb4 -uroot -p"$MYSQL_ROOT_PASSWORD" course_mng' \
  | gzip > "$file.tmp"
mv "$file.tmp" "$file"
ls -1t backups/*.sql.gz | tail -n +8 | xargs -r rm --
echo "Đã sao lưu: deploy/$file"
