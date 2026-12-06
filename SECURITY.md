# Security

## Reporting a vulnerability
Please report privately (GitHub "Report a vulnerability" on this repository) rather than opening a public issue. Include steps to reproduce. We aim to acknowledge within 3 working days.

## What is protected, and how

| Area | Control |
| --- | --- |
| Abuse / DoS | Redis fixed-window rate limits: global per IP (120/min) and per user (90/min); stricter per-route limits (uploads and roadmap creation 10/min, suggestions 10/hour, deletes 5/hour, cron endpoints 10/min); daily quotas on roadmaps, CV uploads and suggestions. 429 responses carry `Retry-After` and `RateLimit-*` headers. The limiter fails open (and logs) if Redis is down. |
| Credential guessing | Failed sign-ins are counted per IP; after 20 in 15 minutes that IP is locked out. The cron secret is compared in constant time and the endpoints are throttled. |
| IP spoofing | `X-Forwarded-For` is ignored unless `TRUST_PROXY` says how many proxies sit in front. |
| Authentication | Clerk JWTs verified against the JWKS (issuer checked). Dev sign-in refuses to start in production. |
| Authorisation | Every row is fetched by `id AND userId`; other users' ids return 404, not 403. Admin routes are admin-only. |
| Input | Zod validation on every body and query; 200 KB JSON limit; 5 MB uploads with magic-byte sniffing (PDF/DOCX/TXT only); the uploaded file is never stored. Body-parser errors return fixed 4xx messages. |
| Data | Contact details stripped before text reaches the model or database; CV text encrypted with AES-256-GCM; delete-my-data and delete-account cascade; CV text and prompts are never logged (only token counts, cost, latency). |
| Transport / browser | API: strict CSP (`default-src 'none'`), nosniff, no-referrer, CORP, request ids, locked-down CORS (production refuses `*`). Web: CSP, frame-ancestors none, Permissions-Policy, COOP, and HSTS when `FORCE_HTTPS=true`. |
| Server | Header/request timeouts against slow-loris; pm2 restarts with exponential backoff. |
| Supply chain | `pnpm audit` in CI, Dependabot, CodeQL, `pnpm.overrides` pinning patched transitive versions. |

## Operating notes
- Set `TRUST_PROXY=1` behind one reverse proxy (nginx/ALB), otherwise leave it `0`. Terminate TLS at the proxy and set `FORCE_HTTPS=true` when building the web app.
- Production needs: `AUTH_MODE=clerk`, a random `ENCRYPTION_KEY` (`openssl rand -hex 32`), explicit `CORS_ORIGIN`, `RATE_LIMIT_ENABLED=true`, and a long random `CRON_SECRET`. The API refuses to boot otherwise.
- Keep `apps/api/.env` out of git (it is ignored) and `chmod 600` it.

## Known, accepted advisories (re-evaluate when upgrading)
Both are ignored in `package.json > pnpm.auditConfig` so CI stays meaningful for new findings.
- **zod 3.25 (GHSA-mrhx-c7xc-m3w5, high)**: memory use when validating oversized constrained collections. The fix is in zod 4 (a major migration). Mitigated by the 200 KB body limit and `max()` bounds on every array in our schemas; model output is bounded by `max_tokens`.
- **@nestjs/core 10 (GHSA-36xv-jgw5-4q75, moderate)**: output-neutralisation issue fixed only in Nest 11. Our only SSE payloads are server-built JSON (no user text), and the web app uses polling. Plan: migrate to Nest 11.
