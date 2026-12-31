# Public video Worker repair

Mobile Chrome debugging found two failures in the existing public Worker:

- Media requests failed with `corp-not-same-site`. The Worker copied Google's
  `Cross-Origin-Resource-Policy: same-site` onto its own cross-site response.
- An open-ended `Range: bytes=0-` request returned Google's virus scan warning
  page, but the Worker relabeled that HTML as `video/mp4`. A short range could
  return real MP4 bytes, so a successful short probe did not prove playback.

Use `cloudflare-drive-worker.mjs` as the replacement Worker source. It follows
the download confirmation form, including its hidden `uuid` field; restricts
confirmation URLs to Google's download endpoints and the original file ID;
sets its own CORS/CORP headers; and preserves the real media type, range status
and range headers. It returns JSON errors for HTML, quota errors and failed
confirmations instead of disguising them as video.

Deployment is separate from GitHub Pages using `wrangler.toml`:

1. Run `npx wrangler deploy` (or replace the `google-drive-file-viewer` Worker source with `cloudflare-drive-worker.mjs` in the Cloudflare Dashboard).
2. Roll back if needed via `npx wrangler rollback` (see [docs/operations-runbook.md](operations-runbook.md)).
3. Retry direct playback in Chrome on the connected phone, then test Brave.

This repair has unit coverage in `tests/public-worker.cjs`. The current revision (`WORKER_REVISION = '2026-12-31-r6'`, matched by client `EXPECTED_WORKER_REV` in `video-runners.js`) is deployed and verified on Cloudflare (`deploymentId: b004aa733e84488182ec50aaab21642b`, verified `2026-12-31` via `GET /auth/status` returning `configured: true`, `X-GDV-Worker-Rev: 2026-12-31-r6`, `X-Request-Id`, and `DELETE /auth/status` returning `405` with `Allow: GET, OPTIONS`, with all 4 `secret_text` bindings intact). The production binding `ALLOWED_ORIGINS = "https://krgame00.github.io"` is live-configured on `google-drive-file-viewer` (verified `2026-12-31`: `200` with `Vary: Origin` for `https://krgame00.github.io`, `403` for `http://localhost:8765` and `https://evil.example`), matching top-level `[vars]` in `wrangler.toml`; local `start.bat` testing against the live Worker requires temporarily adding localhost or running local Worker dev with `.dev.vars`. The deployed script includes the latest backend hardening:

- Per-instance state isolation (`confirmUrlCache`, `parallelFiles`, `parallelOk`, `parallelTotal`) and injected `now()` clock support for cache TTL and telemetry rate limits.
- Public media proxy (`/?id=...`) per-IP rate limiting (default 120 req/min with `429` and `Retry-After`) and `continuous=1` upstream fan-out capped at 8 concurrent fetches (`PIPELINE = 1` when parallel).
- 10-second `AbortController` upstream timeouts on `/auth/exchange`, `/auth/refresh`, and `/auth/revoke`, returning `504 upstreamTimeout` on timeout and `502` on upstream failure.
- RFC 7009 §2.1 `/auth/revoke` sending `token` in the POST `application/x-www-form-urlencoded` body (never in the URL query string).
- RFC 9110 §15.5.6 `Allow` headers on all `405 methodNotAllowed` responses.
- Per-request `X-Request-Id` response header (exposed via CORS) and sanitized `[GDV-REQ]` structured JSON logs for `/auth/*` and `status >= 400` responses.

Media streaming routes (`/?id=...`) never receive account credentials; separately, secret-gated (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`) OAuth endpoints (`/auth/status`, `/auth/exchange`, `/auth/refresh`, `/auth/revoke`) support persistent sessions via full-page redirect Authorization Code + PKCE (`S256`) with 90-day sliding Origin-bound (`additionalData`) AES-GCM sealed refresh tokens, body-size caps (4 KiB), exact pathname routing, and per-isolate rate limits. When the Worker reports `configured: false` at `/auth/status`, the browser falls back automatically to GIS token flow. For long-lived refresh tokens in Google Cloud Console, add the app's Authorized Redirect URIs (`https://krgame00.github.io/Google-Drive-File-Viewer-/` and local dev URLs) and set the OAuth Consent Screen publishing status to **In production** (Testing mode expires refresh tokens after 7 days).

The 2026-10-02 revision caps single open-ended media requests at 8 MiB, while preserving explicit/suffix intervals and actual Content-Range. It refuses full-file or mismatched responses to those capped requests. This addresses the observed difference between a quota-rejected `bytes=0-` and successful bounded intervals for the reference clip; it does not disable Google quotas. The same revision keeps one read-ahead chunk in flight for the next media request, so consecutive requests start without a fresh confirmation flow — a seek aborts the stale prefetch, and a failed prefetch falls back to a fresh fetch with its own 60 s guard. Once a source answers with a usable Content-Length, the following intervals are fetched as eight parallel sub-intervals and streamed in order; any parallel failure falls back to the single connection. See [the range investigation](test-report-2026-10-02-stream-ranges.md) for evidence and validation limits.

The adaptive-range revision retries only an open-ended interval rejected with a confirmed download quota response: 8 MiB, then 2 MiB, then 1 MiB, at the same byte offset. At most two size retries are allowed; explicit and suffix ranges, permission errors, and aborted requests do not enter this retry path. Persistent quota still returns an error. This revision needs a separate Cloudflare deployment.
