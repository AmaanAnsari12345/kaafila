# syntax=docker/dockerfile:1
#
# KAAFILA API image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t kaafila-api .
#
# Run database migrations from the same image before starting a new version:
#   docker run --rm -e DATABASE_URL=... kaafila-api ./node_modules/.bin/prisma migrate deploy
# (the working directory is /app/apps/api)
#
# Base image pinned by tag and digest (multi-arch index: linux/amd64 and linux/arm64).
# To update, take the new tag's index digest from Docker Hub and change both here and in apps/web/Dockerfile.
ARG NODE_IMAGE=node:22.24.0-alpine3.25@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498

# ---- build: full install, compile, then reinstall production dependencies only
FROM ${NODE_IMAGE} AS build
RUN apk add --no-cache openssl
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN npm install --global pnpm@9.15.4
WORKDIR /app

# Manifests and lockfile first so the dependency layer is cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter @kaafila/api...

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @kaafila/shared build \
 && pnpm --filter @kaafila/api db:generate \
 && pnpm --filter @kaafila/api build

# Same lockfile, production dependencies only (prisma is one, so migrations can run from
# this image); then generate the Prisma client into the fresh node_modules.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    rm -rf node_modules apps/api/node_modules packages/shared/node_modules \
 && pnpm install --frozen-lockfile --prod --prefer-offline --store-dir /pnpm/store --filter @kaafila/api... \
 && pnpm --filter @kaafila/api db:generate

# ---- runtime: no compiler, no package managers, non-root
FROM ${NODE_IMAGE} AS runner
RUN apk add --no-cache openssl \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
ENV NODE_ENV=production
ENV PORT=4000
WORKDIR /app
# Same workspace layout as the build stage, so pnpm's relative symlinks still resolve.
# Files stay owned by root, so the app user can read but not change them.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
COPY --from=build /app/apps/api/dist ./apps/api/dist
WORKDIR /app/apps/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
