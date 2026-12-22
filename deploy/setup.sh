#!/usr/bin/env bash
# Tạo deploy/.env với khóa ngẫu nhiên. Dùng: ./setup.sh <tên-miền>   (vd: ./setup.sh learningjs.duckdns.org)
set -euo pipefail
cd "$(dirname "$0")"

domain="${1:-}"
if [[ ! "$domain" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]]; then
  echo "Dùng: ./setup.sh <tên-miền>   (chữ thường, không có https://)" >&2; exit 1
fi
if [[ -e .env ]]; then
  echo "deploy/.env đã có — không ghi đè (đổi khóa sẽ làm hỏng video và mật khẩu CSDL đang dùng)." >&2; exit 1
fi

hex() { openssl rand -hex "$1"; }
umask 077
cat > .env <<EOF
DOMAIN=$domain

# Sinh tự động — giữ bí mật, đừng đổi sau khi đã chạy
MYSQL_ROOT_PASSWORD=$(hex 24)
DB_PASSWORD=$(hex 24)
S3_ACCESS_KEY_ID=learningjs
S3_SECRET_ACCESS_KEY=$(hex 24)
JWT_ACCESS_SECRET=$(hex 32)
JWT_REFRESH_SECRET=$(hex 32)
HLS_MASTER_KEY=$(hex 32)

# Điền tay: trợ lý AI (https://aistudio.google.com/apikey)
LLM_PROVIDER=gemini
GEMINI_API_KEY=

# Điền tay: gửi email quên mật khẩu (Gmail App Password)
MAIL_FROM=
GMAIL_APP_PASSWORD=

# ZaloPay SANDBOX — app demo công khai của ZaloPay, không thu tiền thật
PAYMENT_PROVIDER=zalopay
ZALOPAY_APP_ID=2554
ZALOPAY_KEY1=sdngKKJmqEMzvh5QQcdD2A9XBSKUNaYn
ZALOPAY_KEY2=trMrHtvjo6myautxDUiAcYsVtaeQ8nhf
ZALOPAY_ENDPOINT=https://sb-openapi.zalopay.vn/v2
EOF
echo "Đã tạo deploy/.env. Điền GEMINI_API_KEY, MAIL_FROM, GMAIL_APP_PASSWORD rồi chạy: docker compose up -d --build"
