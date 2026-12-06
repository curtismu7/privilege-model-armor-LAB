# PMA shared-proxy routing

**Tier:** 2  **Owner:** Curtis Muir  **Status:** merged and canonically deployed; scoped routing verification green. Intermittent genuine Real-agent 502 and broad gates remain open.

## Goal
PMA API calls must reach PMA even if another lab's page supplies the `Referer`, or the shared `lab` cookie is absent. Do not change the shared cookie/Referer maps or any other lab; the required PMA-only proxy prefix is a separately reviewed change.

## Acceptance
- When hosted beneath `/privilege-model-armor-lab`, every URL from `web/src/api.js` beginning `/api/` is prefixed with that PMA path; direct Docker hosting keeps its native `/api` paths. Existing queries, methods, JSON bodies and workspace headers are unchanged.
- A regression test fails against bare `/api` URLs and passes with path-qualified URLs.
- Full lab tests and web build pass.

## Unhappy paths
- Explicit API paths must not be double-prefixed; unrelated URLs remain unchanged.
- Non-JSON gateway/proxy errors remain visible through the existing error conversion. No application retry or Mock substitution.
- The fix does not claim to reproduce generically intermittent DNS/container failures or distinguish an adapter 502 from a proxy transport 502.

## Out of scope
Shared cookie/Referer precedence, other labs, tenant configuration, PMA container contents, and a claim that all historic intermittent failures were root-caused.

The pinned shared TopMenu independently requests bare `/api/shelf`; that shared-component lookup is not part of `web/src/api.js` and remains unresolved. No browser `Cookie` header workaround is permitted. The separately reviewed PMA-only explicit-prefix route has since merged and is live; the original isolated evidence below remains distinct from the canonical deployment evidence at the end.

## Evidence
- New `web/src/test/api.test.js`: red/green coverage grew to all 19 API exports, asserting method, path, body, query and workspace header. It also checks direct hosting, unrelated URLs and double-prefix avoidance.
- Isolated serial local suites: 649 web tests in 30 files, 231 server tests and 42 script tests passed; production Vite build passed.
- Direct credentials-free Mock browser: `/api/agent` and `/api/reset` stayed native. A deliberate reset HTTP 503 preserved run/evidence; Reset affected only the current workspace; 375px wrapping passed.
- Full isolated proxy with this diff and the separately reviewed PMA-only prefix route: qualified `/privilege-model-armor-lab/api/agent` and `/api/reset` paths, the same reset/workspace checks and 375px wrapping passed against a disposable Mock container using the corrected frontend. Query preservation was separately verified with `/api/story?vertical=airlines` returning `vertical: "airlines"`.
- The real existing PMA container still serves its pre-change bundle; it was not restarted or rebuilt. These disposable Mock checks make no Real-upstream or canonical-proxy claim. The canonical proxy still mounts shared `main`, so the separately reviewed route is not globally live yet.
- The pinned TopMenu `/api/shelf` limitation remains as scoped above.
- Broad AI-DEMO2 API gate is not green: the earlier serial 8 GB run had CIBA manager-approval timeout, RFC 9728 concurrent 404 and terminal LMDB closed-database error. Those two suites passed together in isolation (40/40). A separate minimal `agentRunRegistry` cleanup guard is independently reviewed with red/green coverage for the terminal LMDB exception. Its subsequent full serial run timed out after 20 minutes with no totals and four unrelated failures: `privilegeMcpClient.clientProfile`, `idJagPlaygroundPreflight`, `mcpGatewayConfig`, and `accounts.route`; isolated reruns passed 11/11, 30/30, 16/16 and 25/25 tests respectively. No LMDB closed-database error recurred before timeout. This spec does not claim an overall green gate or attribute the unrelated failures to that fix.
- Current-main release branch `fix/proxy-routing-deployment`: copied verbatim onto `43bb2d7`; source/test hashes match the earlier reviewed worktree, with no UI-standard stylesheet/TopMenu or dependency change. After reusing the existing installation from another worktree with a byte-equal package manifest and lockfile (this clean checkout initially had no installed `node_modules`; no new packages were installed), fresh whole-repo `npm test`: **231/231 server, 649/649 web in 30 files, 42/42 scripts**; production `npm run build` succeeded (563 modules). UI-standard pin check PASS. Remote retry observation/rollback was separately approved and completed earlier, not by this branch. Native container rebuild remains separate from proxy merge/reload.

## Canonical deployment evidence — 2026-12-06
- Lab PR #22 merged at `aa84bc9`. AI-DEMO-Standalone shared-proxy PR #1024 merged at `3b22a0e9`; PMA submodule pin PR #1028 merged at `dd7973d`. AI-DEMO2's minimal scheduled-LMDB-cleanup guard was independently merged as PR #3758 at `a215cbd`, not bundled into this frontend.
- The existing configured container was rebuilt locally (no Air) from exact `aa84bc9` in the detached `privilege-model-armor-LAB-wt/deploy-aa84bc9` worktree; existing `.env` remained byte-identical at mode 600 and is not printed or committed. Image `sha256:a5b7068e2eb6e7f87c9f34f3b0677c942daca67eb7db1bd19f3b1aacc9d544b6` is healthy, rollback tag `privilege-model-armor-lab-privilege-model-armor-lab:before-aa84bc9` is retained, and the source worktree remains because the running Compose project references it.
- Cookie-free and cross-lab cookie/Referer canonical health requests now return PMA's `demo-health/1` JSON 200, not Shelf HTML. Native direct Docker `/api/health` remains JSON 200. Shelf health remains 200; `reload.sh` still exits 1 because unrelated `privilege-demo` has no resolvable running container. No unrelated repair is attributed to this change.
- Canonical Chromium observed every `web/src/api.js` request beneath exactly one `/privilege-model-armor-lab/api/` prefix. Genuine Real explanatory Agent responses returned 200; a subsequent genuine Agent request returned HTTP 502 without JSON and surfaced `Nothing ran.` A subsequent genuine Real Inspector run returned 200 and no browser error. Those facts are retained together: neither Mock success nor success on another lane erases the intermittent Real failure, and no quota/root-cause attribution is supported.
- Busy accessibility passed with a temporary route delay on a genuine agent request: `aria-disabled="true"` on Send, disabled Clear chat, enabled Reset, an announced live busy status and an editable unsent draft. A separately injected reset HTTP 503 was a synthetic browser fixture, not Real upstream evidence; it preserved the unsent draft and original error text. The next reset was genuine 200; both reset request bodies were `{}`.
- Corrected final local structural checks were 6/6: synthetic failed-reset retention, genuine second reset, distinct workspaces with the second unaffected by first-workspace reset, desktop and 375px no-overflow, and native direct Docker Real API. Desktop/375px screenshots were inspected. The route interception was removed when its browser context closed.
- The pinned TopMenu's separate bare `/api/shelf` lookup remains unresolved and was observed returning 200. It is not a `web/src/api.js` request and does not reverse the prefix verification. The longer AI-DEMO2 and shared broad-suite limitations above remain unchanged; scoped deployment verification is not a whole-repository green gate.
