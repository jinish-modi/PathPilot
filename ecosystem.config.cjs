// pm2 process file (fork mode, one instance each).
//   pnpm install && pnpm build && pnpm db:migrate && pnpm db:seed
//   pm2 start ecosystem.config.cjs      # then: pm2 logs | pm2 status | pm2 save
// Postgres 16 + pgvector and Redis must already be running. Config comes from apps/api/.env
// (loaded by the API itself) and apps/web/.env.local (NEXT_PUBLIC_* values are baked in at build time).
const path = require('node:path');

module.exports = {
  apps: [
    {
      name: 'pathpilot-api',
      cwd: path.join(__dirname, 'apps/api'),
      script: 'dist/main.js',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '600M',
      kill_timeout: 10000,
      exp_backoff_restart_delay: 1000, // back off instead of hot-looping while Postgres/Redis are down
      env: { PORT: 4000 }, // NODE_ENV comes from apps/api/.env
    },
    {
      name: 'pathpilot-web',
      cwd: path.join(__dirname, 'apps/web'),
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '600M',
    },
  ],
};
