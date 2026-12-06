# PathPilot

**Upload your CV, pick a target role, get a week-by-week plan built from free resources.**
PathPilot finds the skills you are missing, retrieves real free resources for each gap, and writes a realistic roadmap with one portfolio project per phase. You tick tasks, keep a streak, re-plan when you fall behind, and get a weekly nudge email.

## Run it

Requirements: Node 22, pnpm, Postgres 16 with the `pgvector` extension, Redis 7, and [pm2](https://pm2.keymetrics.io) (`npm i -g pm2`).

```bash
pnpm install && cp apps/api/.env.example apps/api/.env      # set DATABASE_URL, REDIS_URL, ENCRYPTION_KEY (openssl rand -hex 32)
pnpm build && pnpm db:migrate && pnpm db:seed               # compile, create tables, load roles/skills/resources
pnpm start                                                   # pm2 starts api :4000 and web :3000 (fork mode, 1 instance each)
```

Open http://localhost:3000 and sign in with any email (dev sign-in). Day to day: `pm2 status`, `pm2 logs`, `pnpm restart`, `pnpm stop`; `pm2 save && pm2 startup` to survive reboots. `NEXT_PUBLIC_*` values (`apps/web/.env.local`) are baked in at build time, so rebuild the web app after changing them. `NODE_ENV` is read from `apps/api/.env`: `production` forbids dev auth, so for a real deployment set `AUTH_MODE=clerk` (plus the Clerk keys), a real `ENCRYPTION_KEY`, and `LLM_MODE=anthropic` with `ANTHROPIC_API_KEY`.

The default config is fully offline: a deterministic **mock LLM**, local hashing embeddings and emails printed to the API log. That proves the pipeline works, but plan quality is only meaningful with a real model.

## Architecture

```mermaid
flowchart LR
  U[Browser: Next.js 15] -->|REST + Clerk JWT| API[NestJS API]
  API --> PG[(Postgres + pgvector)]
  API --> R[(Redis: cache, rate limits, job events)]
  API -->|BullMQ| W[Roadmap worker]
  W -->|tool call: parse CV| H[Claude Haiku tier]
  W -->|filtered vector search| PG
  W -->|tool call: submit_roadmap| S[Claude Sonnet tier]
  EB[EventBridge Scheduler] --> L[Lambda x2] -->|x-cron-secret| API
  EV[services/evals] -->|HTTP| API
```

Pipeline for one roadmap: **parse** the CV (cheap model, structured output, evidence quote per skill) → **gap score** in plain code → **retrieve** candidate resources with pgvector (free, link healthy, right skill and level, top 5 per gap) → **plan** (stronger model, forced tool call, may only cite candidate ids) → **validate** (schema, hours budget, no unknown resources; one repair attempt) → persist. Plans are cached in Redis by input hash.

| Path | What |
| --- | --- |
| `apps/web` | Next.js 15, React 19, Tailwind. Clerk when configured, otherwise dev sign-in |
| `apps/api` | NestJS 10, Prisma, BullMQ. Versioned prompts in `src/llm/prompts` |
| `packages/shared` | Zod schemas, gap scoring, validators, PII stripping, streak, nudge email |
| `services/evals` | Python: 30 synthetic CVs, scorers, optional LLM judge, CI gate, FastAPI wrapper |
| `infra` | AWS CDK: weekly-nudge and nightly link-check schedules (thin Lambdas calling the API) |
| `data` | 61 skills, 6 role definitions, 213 free resources |

## Security

Rate limiting (global per IP and per user, stricter on expensive routes, auth-failure lockout), spoof-proof client IPs, strict CSP and security headers on API and web, validated input and size limits, owner-checked data access, encrypted CV text, and automated dependency, CodeQL and secret scanning. Details, operating notes and accepted advisories are in [SECURITY.md](SECURITY.md).

## Design decisions

- **Code does the arithmetic, the model does the writing.** Gap scoring, hour budgets and week math are deterministic and unit-tested; the model only parses and plans.
- **The model cannot invent links.** It may only reference resource ids from the retrieved candidates; anything else fails validation and is repaired or rejected.
- **Two model tiers.** A cheap model parses, a stronger one plans. Models, prompts and prices are configurable and every call logs tokens, cost and latency (never content) to `llm_calls`; `/admin/llm` shows cost per roadmap.
- **Privacy.** Email, phone, profile links and addresses are stripped before text reaches the model or database; the remaining CV text is AES-256-GCM encrypted at rest; owner checks return 404; Settings has delete-my-data and delete-account.
- **Abuse limits.** Per-minute rate limits (IP and user) plus daily quotas: 5 roadmaps, 20 CV uploads and 10 resource suggestions per user per day; 5 MB uploads with magic-byte sniffing; a failed roadmap refunds its quota.
- **Schedulers stay dumb.** Lambdas hold no DB credentials; they call cron-secret-guarded internal endpoints (`/internal/nudges/run`, `/internal/links/check`).

## Tests

```bash
pnpm lint && pnpm typecheck && pnpm test      # unit tests: shared 20, api 58, web 10, infra 8
pnpm --filter @pathpilot/api test:e2e         # 64 API flow tests (needs Postgres + Redis, see apps/api/test/helpers.ts)
node apps/web/e2e/flow.mjs                    # browser flow + axe accessibility checks (Playwright; needs running web + api)
cd services/evals && python -m pytest         # 9 tests
```

## Evals

`python -m pathpilot_evals.cli --api http://localhost:4000/api/v1 --gate` runs 30 CVs (6 roles × fresher/mid/senior) and scores parsing recall/precision, level accuracy, gap ordering, invented links, hours budget, re-teaching, schema validity and plan quality. The gate requires overall ≥ 85%, no check dropping more than 5 points against `baseline.json`, no PII leaks, no errored cases.

Latest committed baseline, **measured with the offline mock LLM**:

| Check | Score |
| --- | --- |
| parse_recall | 100.0% |
| parse_precision | 96.4% |
| level_accuracy | 100.0% |
| gap_ordering | 100.0% |
| no_invented_links | 100.0% |
| hours_budget | 100.0% |
| no_reteaching | 100.0% |
| schema_valid | 100.0% |
| plan_quality | 100.0% (heuristic judge) |
| **overall** | **99.6%** |

These numbers validate the harness and the pipeline's guarantees (links, hours, schema). They do **not** measure Claude: the mock parser is built from the same alias list that generated the CVs. Run the evals with `LLM_MODE=anthropic` (and `ANTHROPIC_API_KEY` for the judge), then `--update-baseline`, to get real scores.

## Known limitations

- Not exercised against real services here: the Anthropic client (tested against a fake SDK), Voyage/OpenAI embeddings, Clerk, Resend, and a deployed AWS stack.
- Resource URLs are curated by hand and **not verified** from the dev sandbox (no outbound network). CI runs `scripts/check-links.mjs` and the nightly job flips dead links off.
- API tests use env-provided Postgres and Redis (CI service containers) rather than Testcontainers.
- The roadmap page polls every 1.5 s while generating; the API also exposes an SSE stream.
