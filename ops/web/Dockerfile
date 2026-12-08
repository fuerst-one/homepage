# syntax=docker/dockerfile:1.10
FROM node:24-alpine AS builder
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@10.13.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/sync/package.json ./apps/sync/package.json
COPY packages/content/package.json ./packages/content/package.json
COPY packages/database/package.json ./packages/database/package.json
COPY packages/knowledge/package.json ./packages/knowledge/package.json
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.base.json ./
COPY apps/web ./apps/web
COPY packages ./packages
ARG NEXT_PUBLIC_KNOWLEDGE_ASSISTANT_ENABLED
ARG NEXT_PUBLIC_SITE_URL=https://fuerst.one
ENV NEXT_TELEMETRY_DISABLED=1
# Pages are prerendered from the published content, so the build reads the database.
RUN --mount=type=secret,id=KNOWLEDGE_DATABASE_URL,env=KNOWLEDGE_DATABASE_URL \
    --mount=type=secret,id=KNOWLEDGE_DATABASE_CA_CERT,env=KNOWLEDGE_DATABASE_CA_CERT \
    pnpm --filter @homepage/web build
# The image cache directory exists node-owned so a fresh named volume mounted there inherits that owner.
RUN cp -r apps/web/public apps/web/.next/standalone/apps/web/ \
 && cp -r apps/web/.next/static apps/web/.next/standalone/apps/web/.next/ \
 && mkdir -p apps/web/.next/standalone/apps/web/.next/cache/images

FROM node:24-alpine
WORKDIR /app
COPY --from=builder --chown=node:node /workspace/apps/web/.next/standalone ./
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO /dev/null http://127.0.0.1:3000/en || exit 1
CMD ["node", "apps/web/server.js"]
