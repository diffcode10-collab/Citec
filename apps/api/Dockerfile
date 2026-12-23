# syntax=docker/dockerfile:1
# Imagen de la API de CITEC (NestJS + Prisma + Playwright para los PDF).
# Se construye desde la raíz del monorepo:
#   docker build -f apps/api/Dockerfile -t citec-api:local .

ARG NODE_IMAGE=node:24-bookworm-slim

# ─────────────────────────── Compilación ───────────────────────────
FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
# openssl: Prisma lo usa para elegir el binario del motor de migraciones (openssl 3).
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable
WORKDIR /repo

# Primero los manifiestos, para aprovechar la caché de capas.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=citec-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --config.side-effects-cache=false --filter "@citec/api..."

COPY packages/shared packages/shared
COPY apps/api apps/api
# Genera el cliente Prisma (src/generated, no versionado) y compila @citec/shared (tsup) y la API.
# El generate va explícito para no depender de que el script build lo incluya.
RUN pnpm --filter @citec/api generate \
 && pnpm --filter "@citec/api..." build

# Copia autónoma solo con dependencias de producción, resueltas desde pnpm-lock.yaml
# (@citec/shared se copia dentro de node_modules). De ella solo se toman node_modules y
# package.json; el resto se arma con lo compilado.
RUN --mount=type=cache,id=citec-pnpm-store,target=/pnpm/store \
    pnpm --config.inject-workspace-packages=true --filter @citec/api deploy --prod --prefer-offline --config.side-effects-cache=false /deploy \
 && mkdir -p /out/src \
 && mv /deploy/node_modules /deploy/package.json /out/ \
 && cp -r apps/api/dist /out/dist \
 && cp -r apps/api/src/generated /out/src/generated \
 && cp -r apps/api/prisma /out/prisma \
 && cp apps/api/prisma.config.ts /out/prisma.config.ts \
 && rm -rf /deploy

# ─────────────────────────── Ejecución ───────────────────────────
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    API_PORT=3310 \
    UPLOADS_DIR=/data/uploads \
    PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
    TZ=America/Lima \
    PATH=/opt/herramientas/node_modules/.bin:$PATH
WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Herramientas que `deploy --prod` no trae (son devDependencies en el repo), en un directorio
# aparte y en capas que no cambian con el código:
# - tsx: para `prisma db seed` (ejecuta prisma/seed.ts).
# - Playwright, solo para instalar Chromium headless shell y sus librerías del sistema en
#   PLAYWRIGHT_BROWSERS_PATH (dentro de la imagen, no en una caché global).
# Mantener las versiones alineadas con pnpm-lock.yaml: si Playwright no coincide, la
# comprobación de abajo falla en el build.
ARG TSX_VERSION=4.23.15
ARG PLAYWRIGHT_VERSION=1.65.1
RUN npm install --prefix /opt/herramientas --omit=dev --no-audit --no-fund \
      tsx@${TSX_VERSION} playwright@${PLAYWRIGHT_VERSION} \
 && npm cache clean --force
RUN /opt/herramientas/node_modules/.bin/playwright install --with-deps --only-shell chromium \
 && rm -rf /var/lib/apt/lists/* /root/.cache /tmp/*

COPY --from=build /out /app

# El CLI de Prisma ya viene en las dependencias de producción (par de @prisma/client, versión
# del lockfile): se enlaza para que prisma.config.ts resuelva 'prisma/config' y quede en el PATH.
# `prisma version` comprueba que el motor de migraciones está presente para esta plataforma.
# Luego se comprueba que el Playwright de la app abre el Chromium instalado.
RUN ln -s .pnpm/node_modules/prisma /app/node_modules/prisma \
 && ln -s /app/node_modules/prisma/build/index.js /usr/local/bin/prisma \
 && prisma version \
 && node -e "require('playwright').chromium.launch().then(b => b.close()).then(() => console.log('Chromium OK'))" \
 && mkdir -p /data/uploads && chown -R node:node /data

COPY --chmod=755 infra/docker/api-entrypoint.sh /usr/local/bin/api-entrypoint.sh
# Prisma sin avisos de actualización ni telemetría.
ENV PRISMA_HIDE_UPDATE_MESSAGE=1 \
    CHECKPOINT_DISABLE=1

USER node
VOLUME ["/data/uploads"]
EXPOSE 3310

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.API_PORT || 3310) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["api-entrypoint.sh"]
CMD ["node", "dist/main.js"]
