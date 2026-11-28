# syntax=docker/dockerfile:1
# Imagen de la web de CITEC: compila el estático con Vite y lo sirve con Caddy (puerto 8080,
# sin TLS). El Caddy de borde (infra/Caddyfile) pone HTTPS, cabeceras y compresión.
# La misma imagen sirve para pruebas y producción: la web llama a /api en su mismo dominio.
# Se construye desde la raíz del monorepo:
#   docker build -f apps/web/Dockerfile -t citec-web:local .

ARG NODE_IMAGE=node:24-bookworm-slim
ARG CADDY_IMAGE=caddy:2-alpine

# ─────────────────────────── Compilación ───────────────────────────
FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
RUN corepack enable
WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=citec-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@citec/web..."

COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter "@citec/web..." build

# ─────────────────────────── Servidor estático ───────────────────────────
FROM ${CADDY_IMAGE} AS runtime
COPY infra/docker/web.Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
# Caddy sin privilegios: puerto alto, sin API de administración ni certificados.
ENV XDG_DATA_HOME=/tmp/caddy-data XDG_CONFIG_HOME=/tmp/caddy-config
USER 65534:65534
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
