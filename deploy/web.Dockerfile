# Build FE rồi phục vụ bằng Caddy (HTTPS tự động). Đổi tên miền → build lại vì URL API nằm trong bundle.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY FE/hoisted-react/package.json FE/hoisted-react/package-lock.json ./
RUN npm ci
COPY FE/hoisted-react/ ./
ARG DOMAIN
ENV VITE_API_URL=https://$DOMAIN VITE_SITE_URL=https://$DOMAIN
RUN test -n "$DOMAIN" && npm run build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
