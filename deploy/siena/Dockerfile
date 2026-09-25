# Siena web (PWA) — static build served by nginx with Basic Auth.
# Build context: repository root.
#   docker compose -f deploy/siena/docker-compose.yml up -d --build

# Base images can be swapped for a mirror if Docker Hub rate-limits, e.g.
#   --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim
ARG NODE_IMAGE=node:22-bookworm-slim
ARG NGINX_IMAGE=nginx:1.27-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN cd apps/mobile && EXPO_OFFLINE=1 CI=1 npx expo export -p web --output-dir /out

FROM ${NGINX_IMAGE}
COPY deploy/siena/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/siena/security-headers.conf /etc/nginx/snippets/siena-security-headers.conf
COPY deploy/siena/10-siena-auth.sh /docker-entrypoint.d/10-siena-auth.sh
RUN chmod +x /docker-entrypoint.d/10-siena-auth.sh
COPY --from=build /out /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
