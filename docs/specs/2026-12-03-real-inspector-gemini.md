# Real Model Armor inspector and Gemini Live spec

**Status:** local verification 2026-12-03; live compatibility unverified  **Owner:** Curtis Muir  **Tier:** Demo (Tier 2)

## Goal
Extend this existing lab with two independently configured Real gateway lanes: an LLM key using GCP Model Armor through Privilege, and a Gemini Live WebSocket session through the gateway. Preserve every simulation and Vertex mock. Report observed wire responses only; never turn stub findings or inferred gateway internals into Real evidence.

## Wire and mode contract
- Inspector: `PMA_LLM_GATEWAY_URL`, write-only `PMA_LLM_VIRTUAL_KEY`, required `PMA_LLM_MODEL` and required absolute `PMA_LLM_INSPECTOR_PATH`. The lab documents and implements the `pma-inspector-json/1` request (`{protocol, model, prompt}`) and reads an optional `findings` array plus allow-listed inspection/verdict/id response headers. The owner must configure the gateway route that implements this contract; no private Ping path is guessed or defaulted.
- Gemini: full explicit `PMA_GEMINI_WS_URL` (including its path; no query or fragment), required `PMA_GEMINI_MODEL`, the same write-only `PMA_LLM_VIRTUAL_KEY` as a Bearer upgrade credential, and `gemini-live-json-v1`: `setup`, `clientContent` turns, `setupComplete` / `serverContent` / `turnComplete`. No private gateway path or provider credential is accepted.
- One Real setting enables only its own lane. Global Real is available when at least one lane is valid and defaults on in that case. Unconfigured lanes remain explicitly unavailable. Existing mock scenarios stay Mock even while the header is Real; their observability records remain `source: mock`.

## Acceptance criteria (each one a runnable check)
1. `/api/info` and `/api/paths` report availability and a reason independently for inspector and Gemini; selecting Real never makes an unavailable lane callable.
2. Both settings come only from this lab's `.env`; no provider credential is accepted on an LLM key, no key appears in responses, logs or snippets.
3. Inspector Real posts a bounded prompt to the configured route through the single-origin HTTPS client. It returns the actual status, relevant headers and supplied findings; absent or malformed findings and unknown verdicts are named, never synthesized.
4. Gemini Real performs an RFC 6455 WSS upgrade with the write-only Bearer key, validates the accept proof, sends bounded turns, parses fragmented/coalesced frames and shows observed events/text. Per-turn usage exists only if `usageMetadata` was received; no product audit is claimed.
5. Invalid configuration, DNS/private-address refusal, non-101 upgrade, redirect, timeout, size/event/turn cap, malformed event, closed socket and concurrency cap are structured errors and never fall back to a stub. Real remains selected after failures.
6. Gemini has Session and Snippets tabs. The snippets use the same URL, model, setup/turn/receive contract and bounded loops, read the key from the environment, and contain no secret.
7. All existing mock scenarios, authority/fail-open/closed models, no-turns and failure paths keep their current contracts and tests.
8. Real run records, including transport/HTTP/protocol failures, contain `response` and `not-logged` evidence only. A Mock run under a globally Real header is still displayed as Mock.

## Unhappy paths
Missing/invalid credentials or model; disallowed model response; refused upgrade; invalid URL; cross-origin target; private/DNS-rebound address; gateway timeout; oversized or fragmented messages; malformed JSON/event; connection drop; send after close; concurrent-session cap; logs never read.

## Out of scope
Azure/AWS real inspectors, direct vendor APIs, tenant mutation, deployment/release, claims of actual cloud execution before owner verification, inferred gateway logging or Live content inspection. Real MDM belongs to another lab. The optional Python snippet uses the user's own maintained `websockets` client; it is not a lab dependency.

## Protected / must not break
Offline Mock and zero outbound network in Mock; single origin per active Real lane; strict HTTPS/WSS except argument-only loopback protocol fakes; no redirects; write-only keys; fixed request/response/event/turn/time/concurrency caps; visible per-lane mode; existing UI and vendored-file pins.

## Verification plan
Unit and integration protocol fakes for HTTP and an actual upgraded loopback WebSocket; frame fragmentation, usage, refusal and all cap tests. Existing server/web/script suites and doctor on Air (new files staged first). Playwright desktop/mobile against local fakes if browser tooling is available. Independent diff review before any merge. Owner-only live verification remains a separately named, unperformed step.

## Verification evidence — 2026-12-03
- Local full suite: 198/198 server, 224/224 web and 37/37 repository-script tests in a complete serial rerun. An earlier parallel-with-build web run timed out in four tests; the affected files and then the complete suite passed without that concurrent build. Production build, content-pack generation/validation, staged and unstaged whitespace checks passed. `PORT=7852 npm run doctor` passed, including zero real outbound attempts. Air offload was attempted but unavailable (`air-test` exit 3; hostname resolution).
- A complete eight-flow desktop/375px browser-fake run verified an actual RFC 6455 upgrade and fragmented return event, observed text and usage, Real HTTP 200 and HTTP 502, retained HTTP 429 synthetic response/evidence replay with selected `real` evidence, snippets with no key, unavailable-lane refusal, selected-run observability, Mock-under-Real labeling and late-response mode-switch suppression. The harness's sentinel-scans passed and screenshots were inspected. These are not live service compatibility.
- `bash scripts/check-ui-standard.sh` passed against both the canonical stylesheet and its pinned hash.
- Final targeted read-only review of the retained non-2xx UI path found no remaining High or Medium issue. A genuine lane-level busy return is exercised through app recording and `runId` evidence; the browser's 429 case is explicitly a synthetic UI replay, not server evidence.
- Owner live compatibility verification remains unperformed. No real credentials were used and no live gateway/Gemini request was made. Uncommitted, unpushed, unmerged.
