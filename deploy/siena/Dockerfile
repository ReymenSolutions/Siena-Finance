# Siena web (PWA) — static build served by an unprivileged nginx.
# Build context: repository root.
#   docker compose -f deploy/siena/docker-compose.yml up -d --build
#
# Base images can be swapped for a mirror if Docker Hub rate-limits, e.g.
#   --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim
ARG NODE_IMAGE=node:22-bookworm-slim
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.27-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
RUN corepack enable
# .dockerignore keeps every .env (and other secrets) out of this context.
COPY . .
RUN pnpm install --frozen-lockfile
RUN cd apps/mobile && node scripts/copy-sqljs.mjs && EXPO_OFFLINE=1 CI=1 npx expo export -p web --output-dir /out

FROM ${NGINX_IMAGE}
# Runs as the image's non-root nginx user (uid 101), listening on 8080.
COPY deploy/siena/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/siena/security-headers.conf /etc/nginx/snippets/siena-security-headers.conf
COPY deploy/siena/relay-proxy.conf /etc/nginx/snippets/siena-relay-proxy.conf
COPY deploy/siena/login /usr/share/nginx/login
COPY --from=build /out /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
