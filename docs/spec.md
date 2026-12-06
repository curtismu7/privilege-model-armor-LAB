# privilege-model-armor-LAB spec (one page)

**Status:** step 2 (the engine and API of step 1, plus the web UI, presenter mode, talk track, content pack and Docker)   **Owner:** Curtis Muir (decides)   **Tier:** Demo   **Source:** the 2026-11-21 vendor release notes, the only source so far. Everything they do not say is **UNVERIFIED (lab model)** and the lab says so. Derived from "Lab 3" of `AI-DEMO-Standalone/docs/specs/2026-11-24-model-gateway-labs.md`. Fork of ai-guard-sidecar-LAB (see README).

## Goal
Show one AI Guard provider per LLM key (Model Armor, with Azure AI Content Safety and Bedrock Guardrails as stub alternatives), the **authority cap** that holds it advisory, and what the key does when the provider is unreachable or slow. All stubs: no vendor is called and no claim is made about any vendor's detection quality.

## What the release notes say (the only verified part)
A key can use an AI Guard provider (Model Armor, in AI Guard); an authority setting caps whether its findings enforce or only advise. Nothing more is taken as fact.

## Acceptance criteria (each is a test and a `npm run doctor` check, all on the lab clock)
1. **clean-prompt-passes**: no finding, the model answers; the trace shows inspect-prompt, model, inspect-response (80 + 400 + 80 ms).
2. **injection-blocked-when-enforcing**: finding `prompt_injection_jailbreak`; the gateway's OWN refusal `blocked_by_inspector` (403, origin gateway); the model is not called, no tokens spent.
3. **sensitive-data-in-prompt**: finding `sensitive_data`, blocked, the number masked everywhere it is shown.
4. **sensitive-data-in-response**: the prompt is clean, the model stub (told by a lab directive) answers with a card number; the response is withheld and the tokens are already spent.
5. **malicious-url-blocked**: a link to a stub-list host (`.invalid`) gives `malicious_url`, blocked.
6. **advisory-logs-then-enforcing-blocks**: authority `advisory`: the same finding is LOGGED and the call goes through; back to `enforcing`: blocked again.
7. **inspector-unreachable-closed-vs-open**: failMode `closed` blocks even a clean prompt (`inspector_unavailable` 503); `open` lets it through and the gateway log says `failed_open`.
8. **slow-inspector-times-out**: the stub answers in 800 ms, the key waits 500 ms (lab clock): `inspector_timeout` (504) when closed, `failed_open` when open, whatever the prompt holds.
9. **malformed-findings-named-error**: unreadable findings give the named error `inspector_malformed_findings` (502), the model is not called, and neither failMode `open` nor authority `advisory` turns it into a pass.
10. **second-inspector-replaces-first**: selecting another AI Guard provider replaces the first (`replaced: model-armor`); the same prompt now returns the second stub's own category.
11. **two-inspectors-refused**: `inspectors: [a, b]` is refused with `two_inspectors` and the key is unchanged.

## Unhappy paths (each has a test)
- Oversized prompt (over 20000 characters, the kit provider's limit): `prompt_too_large` 413 before any inspection; non-string, empty or extra-field run bodies: `invalid_request`.
- Key config: unknown fields (including `__proto__`, `constructor` and any credential-like field), bad authority, failMode, timeout (50 to 10000 ms, whole numbers) or AI Guard provider id, a state with no AI Guard provider: `invalid_key_config`; a refused request changes nothing.
- AI Guard provider findings are validated (object, list of at most 50, known category, severity low/medium/high, short message list): anything else is the named malformed error.
- API: bad Host 421, cross-origin write 403, non-JSON write 415, body over 128 KB 413 (a prompt of 20000 control characters is about 120 KB once JSON-escaped, so it is judged as a prompt, not refused as a body), `POST /api/mode` to real or live refused with a plain message. Texts shown are masked and inert; no credential field exists on the key or in any response.

## UNVERIFIED (lab model)
Model Armor's category names follow Google's public overview read 2026-11-24 (prompt injection and jailbreak, sensitive data, harmful content, malicious URL; the overview lists more, not modelled) and are to be re-checked. Azure and Bedrock category names are lab labels. Whether the product offers fail-open or fail-closed (the overview says nothing), the timeout and whether it is settable, the status codes and bodies a client receives, whether a response is inspected as well as a prompt, and the finding shape (as the source lab describes its `/inspect`).

## Out of scope
Calling Model Armor, Azure or Bedrock; Real mode (owner-run, needs a tenant on the 2026-11-21 release and a Google Cloud project; the toggle stays disabled with that reason); any outbound call. Later step (3, owner-gated): the shelf registry entry, lab-proxy route, submodule pin, release and the port claim (7846 is provisional; `docs/shelf-entry.json` carries a placeholder catalog id).

## Protected / must not break
Loopback-only bind, Host check, same-origin writes, netguard (zero outbound), the vendored kit byte-for-byte (pin test), the MOCK modal.

## Verification plan
`air-test . -- npm test` (Node 26); one test per scenario; mutation check of each core rule; `npm run doctor`; pin test; history scan 0 and gitleaks clean. No deploy or publish in this step.

## Step 2 acceptance (web)
Four pages (AI Guard, Diagram, Stories and talk track, Limits), each opening with the MOCK modal first and the Mock/Real toggle in the header (Real disabled with the plain `realReason`; the header shows the mode). The AI Guard page shows the verdict first (blocked with the gateway's own named refusal, passed, logged-but-passed in advisory, or a named error), the findings with their categories (Model Armor's labelled UNVERIFIED), the call path through GatewayTrace over `run.hops`, what the run left behind (from `leftBehind` and the run-observability panel) and the enforcing-versus-advisory pair as the page's main lesson. The diagram `model-armor-inspector` is loaded by name from diagram-studio data (movable boxes, Simulate, speed, Reset restores positions). Stories are data with `{{cast}}` tokens in four vertical packs (airlines by default) (a test fails on an undefined token), the talk track is `docs/talk-track.md`, and `customer.config.json` (rule 12) and a workspace id (rule 13) apply. Usable at 375 px in dark and light. Docker publishes `127.0.0.1:7846` only, non-root, read-only, with a healthcheck. Unhappy paths in the page: an empty or over-limit prompt, a key patch the server refuses (its message is shown), a server that is down (named, with a retry), a diagram the server cannot give.

## Step 2b acceptance: Gemini Live and Vertex AI (2026-11-30, mock only; WP3a of docs/specs/2026-11-30-deck-gap-closure.md in AI-DEMO-Standalone)
Source: Ping's 2026-11-23 deck (claims UNVERIFIED on our tenant, written in the lab's words). Everything else is the lab's own model.
1. **Gemini Live page**: a WebSocket session through the gateway shows virtual-key authentication (valid, missing 401 `virtual_key_missing`, revoked 401 `virtual_key_revoked`, both at the upgrade, no session), model control (a model off the key's list: 403 `model_not_allowed` at the upgrade), per-turn metering (words in, 60 out, spent from the key's ledger, 150 ms a turn on the lab clock) and an audit row per event (sizes and counts, never text), and states in text "no content inspection on this path": `inspections` is 0, `contentInspected` false on every turn, and the same injection that the HTTP path blocks (`blocked_by_inspector`) is served in a Live turn, with the HTTP comparison shown per turn.
2. **Vertex AI page**: the key shape has no credential field (beside a stored-key shape with a fixed mask, contrast only); the gateway's attached service account (placeholder `.example` name) reaches Vertex when its role grants `aiplatform.endpoints.predict`; with no role or `roles/viewer` Vertex refuses the service account (403 `vertex_role_missing` / `vertex_role_insufficient`, origin provider, nothing counted, plain message that the key is not at fault); the key's AI Guard provider still runs first (an enforcing finding stops the call before the service account is used) and a served call moves usage and ledger.
3. Eight scenarios as data with hand-written expectations, each a test, a doctor check and an HTTP doctor check; talk-track sections, README, content pack (eight try-it cards, two glossary terms) updated; existing tests still pass.
Unhappy paths (each a test): empty session (no turns); a missing or revoked key; a model off the list; an odd, HTML-looking or over-long model name; more than 10 turns, a turn over 2000 characters, an empty turn; a credential-like field in either body (refused, its value never echoed, its name shown inert and bounded); an empty or over-long Vertex prompt; the same call twice gives the same result and Reset twice is harmless; a refused request creates no workspace; a late answer after Reset or a mode switch is dropped by the page; zero outbound calls (netguard).
Out of scope: Real mode, audio or video tokens, any inspection on the Live path, a stored-key path, the AWS side (privilege-bedrock-assume-role-LAB).

