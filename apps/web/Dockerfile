# Build from the repo root:  docker build -f apps/web/Dockerfile -t pathpilot-web --build-arg NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1 .
FROM node:22-slim
RUN corepack enable
WORKDIR /app
COPY . .
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY NEXT_TELEMETRY_DISABLED=1
RUN pnpm install --frozen-lockfile --filter @pathpilot/web... \
 && pnpm --filter @pathpilot/shared build \
 && pnpm --filter @pathpilot/web build
ENV NODE_ENV=production
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["pnpm", "exec", "next", "start", "-p", "3000"]
