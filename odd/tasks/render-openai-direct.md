# Prepare for Render + direct OpenAI API

Branch: `feat/crewcome-mvp`.
Delivery: `ask-on-risk`; test runner: Vitest.

## Specs

- **S1** — "Confirm whether `@vercel/functions` (`attachDatabasePool`) is installed/used in `src/lib/mongodb.ts`; if so, replace it with standard Mongoose/MongoClient singleton pooling for long-lived Node servers."
- **S2** — "Confirm `src/agents/` can call OpenAI Responses API directly at `https://api.openai.com/v1` using `OPENAI_API_KEY` (no `vck_` Vercel AI Gateway key required). Model must come from environment variable `AI_MODEL`, not hardcoded in code."
- **S3** — "Ensure `package.json` specifies `"engines": { "node": ">=20.9.0 <23" }` (or add `.node-version` with `22`) and that `npm run build` + `npm run start` work cleanly."

## Tasks

- **T1 · S2 · inline · pending** · `src/agents/types.ts`: `ModelName` from literal `"openai/gpt-6-luna"` to `string`.
- **T2 · S2 · inline · pending** · `src/agents/client.ts`: read model from `process.env.AI_MODEL ?? "openai/gpt-6-luna"`; remove hardcoded model validation.
- **T3 · S2 · inline · pending** · `src/agents/material-quote-agent.ts`: pass model from env instead of hardcoded.
- **T4 · S2 · inline · pending** · `src/agents/attendance-auditor-agent.ts`: pass model from env instead of hardcoded.
- **T5 · S2 · inline · pending** · `src/agents/field-triage-agent.ts`: pass model from env instead of hardcoded.
- **T6 · S2 · inline · pending** · `src/agents/schemas.ts`: `AgentResult.model` from `"openai/gpt-6-luna"` to `string`.
- **T7 · S1 · inline · pending** · `src/lib/mongodb.ts`: replace `@vercel/functions` `attachDatabasePool`/`waitUntil` with standard Mongoose/MongoClient singleton pooling.
- **T8 · S3 · inline · pending** · `package.json`: add `"engines": { "node": ">=20.9.0 <23" }`.
- **T9 · S1,S2,S3 · inline · pending** · `AGENTS.md`: update Hosting and AI Gateway rows for Render + configurable model by env.
- **T10 · S1,S2,S3 · inline · pending** · Run `npm test`, `npm run build`, `npm run lint`, `npm run typecheck`; all pass.

## Log

- **L1 — Original request:** Prepare app for direct OpenAI API + standard Node.js hosting (Render). Replace `@vercel/functions` pooling, make model configurable via env var, add engines field. User explicitly said do NOT hardcode models in code; use env var `AI_MODEL`.
