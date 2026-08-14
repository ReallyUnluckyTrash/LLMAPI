What this endpoint does
----------------------
This project exposes a single `POST /changelog` endpoint that accepts a conventional commit message (the `commit` field) and returns a small structured changelog entry (fields: `type`, `scope`, `changelog`). It's designed so a non-technical reviewer can paste a short commit message and get a human-friendly changelog sentence back.

Example call and exact response
-------------------------------
Copy-pasteable curl:

curl -sS -X POST http://localhost:3000/changelog -H "Content-Type: application/json" -d '{"commit":"feat(auth): add Google OAuth login"}'

Exact response returned during testing:

{"type":"feat","scope":"auth","changelog":"Added Google OAuth login."}

Job card (how it should behave)
--------------------------------
- Input: a single JSON body {"commit": "..."} using a conventional-commit-like message.
- Output: JSON matching the project's `changelog` schema (`type`, `scope`, `changelog`).
- It must never:
	- leak secrets (API keys, internal URLs, or user data) in responses or logs.
	- retry blindly on client errors (400, 401, 403) — those are non-retryable.
	- leave calls hanging for the SDK default timeout (ten minutes); the app enforces a 30s client timeout.
	- expose unvalidated model output directly — all model output is parsed and validated against the schema, and invalid responses are repaired or quarantined.

Provider, model and environment variables
---------------------------------------
- Provider / SDK: OpenAI-compatible SDK used via the `openai` npm package.
- Model: specified by the `LLM_MODEL` environment variable (set this to whichever model you want to use).
- Three env vars to swap providers/models:
	- `LLM_API_KEY` — the provider API key.
	- `LLM_BASE_URL` — base URL for the provider API (useful for self-hosted or alternative endpoints).
	- `LLM_MODEL` — model id to call (e.g. `gpt-4o-mini` or `gpt-4o` — set per-provider).

Evaluation result
-----------------
- Date: 2026-08-14
- Prompt version: `job-v1.md`
- Result: 5 out of 8 matched the `changelog` field (62.5%). See `evals/results.json` for individual case outputs.

Cost log for one call (what we record)
-------------------------------------
The server emits a structured JSON log for each LLM call with these fields: `prompt_version`, `model`, `input_tokens`, `output_tokens`, `total_tokens`, `duration_ms`, `attempt` and whether a repair was needed. Example (template):

{"event":"llm_call","prompt_version":"job-v1.md","model":"$LLM_MODEL","input_tokens":<int|null>,"output_tokens":<int|null>,"total_tokens":<int|null>,"duration_ms":<ms>,"attempt":1}

Actual recorded response body for the example call above (no token counts were returned by the SDK in this run):

{"type":"feat","scope":"auth","changelog":"Added Google OAuth login."}

Cost estimate (assumptions & one-line estimate):
- Assumption: average 100 tokens per call (prompt + completion). Example price assumption: $0.03 per 1,000 tokens.
- Cost per call ≈ (100 / 1000) * $0.03 = $0.003
- Estimate for 10,000 requests/day ≈ 10,000 * $0.003 = $30/day

Next Steps
-----------------------------
Add a persistent per-call telemetry sink (file or small DB) that records the full structured log (including token counts and model response metadata), plus an optional local replay harness so we can A/B prompt changes and objectively compare before/after scores.