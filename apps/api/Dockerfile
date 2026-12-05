# Build from the repo root:  docker build -f apps/api/Dockerfile -t pathpilot-api .
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter @pathpilot/api... \
 && pnpm --filter @pathpilot/shared build \
 && pnpm --filter @pathpilot/api build
ENV NODE_ENV=production DATA_DIR=/app/data
WORKDIR /app/apps/api
EXPOSE 4000
# Apply migrations, load roles/skills/resources (idempotent), then serve.
CMD ["sh", "-c", "pnpm exec prisma migrate deploy && node dist/seed/cli.js && node dist/main.js"]
