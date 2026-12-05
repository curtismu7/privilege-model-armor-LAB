# Final UI conversion: privilege-model-armor-LAB

Date: 2026-12-05. Standard: `AI-DEMO-Standalone/docs/specs/2026-11-29-final-ui-standard.md` at `11065b83e6f88a2ffcfeec4ba404f43d7fc3b7cc`. Shared files copied from meta `origin/main` `c09918f5dbafadfdbaf1a206f7af5c0581629f49`; nothing under `shared/` that this lab copies changed up to `2090bad5`.
Classification: agent run **yes** (the Demo agent chat; Mock rules, owner-configured Real route) · business story **yes** (AirGuard Airlines) · Story **no** · take/e2e **no**.
State at the end: **NOT COMPLETE: parked items below**

- [x] **2 Palette and shared packages**: top-menu, mode-modal, floating-dialog, diagram-kit (with the new `animation/`), gateway-trace, run-observability, JsonPane and `standalone-ui.css` are copied byte for byte and re-pinned. `agent-run`, `evidence` and `error-boundary` are new, and so is `server/src/shelfLink.js` (it replaces the lab's ShelfLink component). `motion@14.14.0` is added (MIT, `npm audit --omit=dev` 0 vulnerabilities) because the shared Flow view imports it.
- [x] **3 Header**: the shared TopMenu. It holds Mode Mock | Real, Vertical, Present, Talk track, Help, View (theme and text size), the version, Reset and the Shelf link. The tabs sit in its nav slot and, below 600px, in the Menu sheet. The lab's own ModeToggle is deleted.
  - Heights: 53px at 1600, 1200 and 900 (one row), 62px at 1280 (one row, the name on two lines), 57px at 375.
  - From 600 to 1199px the brand shows as the logo. The name stays the page's h1 and its title, readable by assistive technology. The Mode chip next to the name is hidden below 1600px, because the Mode control says the same thing. Seven tabs and the tools do not fit a 900px bar any other way.
  - From 600 to 899px the tabs take a second row (93px), as in semantic-cache.
- [x] **4 Mode modal**: the shared ModeModal with the lab's lines, unchanged.
  - The Mock line was checked against the server: Mock has no non-loopback exception, and the doctor reports `zero-outbound`.
  - The Real line was read against `GET /api/info` (`realLanes`) and the README: only the inspector, Gemini and demo-agent lanes call out, each only when configured, and Real is locked while none is configured. This was not run live.
  - Real stays code and is never run live. Its tests use loopback fakes (`server/test/real*.test.js`, `web/src/test/real.test.jsx`).
- [x] **5 Agent run (criteria 5, 14, 15, 19, 21, 22)**: the Demo agent is the landing tab (CHAT-DRIVER-SWEEP). It is built on the shared `AgentRunLayout`, `AgentColumn` and `EvidenceColumn`.
  - The chat column has the greeting, six **Try one** chips and an **All prompts** list. The list holds every request the agent can act on, in groups, including all 11 scenarios by title. Chips and list both send through the one `ask(text)` handler, and so does the composer.
  - The evidence column shows Sequence by default, then Movie reel and Flow. Topology and Tokens are not offered: this lab has no sign-in delegation chain and no user or agent tokens.
  - The evidence is the server's own `demo-hop/1` steps (`server/src/agentHops.js`, returned as `hops` by `POST /api/agent`):
    - your request (masked);
    - how the agent read it ("fixed rules" in Mock, "agent model" in Real, with "no recorded request line" stated);
    - each tool, marked "no HTTP";
    - each call through the AI Gateway, with its inspections and the model call;
    - the gateway's answer, which names the call it answers;
    - the agent's reply, which answers hop 1.
  - Titles are plain English. A test enforces the criterion 22 regexes.
  - The verdict banner reads the last gateway answer's HTTP status: ALLOWED 200, REFUSED 4xx, ERROR 5xx (never a pass). A key change, a reset or an explanation claims no verdict.
  - Text the agent cannot act on (422 `ambiguous_request`) comes back as its question, with "Nothing ran" in the reply. No hops are drawn, the evidence keeps the last run, and the key and the log are unchanged (tested).
  - The Mock reply now says in plain words what the server did. Before, it read "Demo agent executed: run_scenario."
  - Under the evidence, the newest answer keeps everything #14's answer card showed: sources, a named error, observed Real HTTP evidence, every action with its run ID, and **Open run in Inspector**.
- [x] **6 Story**: N/A, no Story mode.
- [x] **6 Other tabs**: Inspector, Gemini Live, Vertex AI, Diagram, Stories and Limits now meet the look rules.
  - Each view has one red button. Apply to the key is now secondary. On Gemini Live in Real, only the Real session's button is red; the Mock-only one is off and grey.
  - The lab's button rows are `.controls`, not `.seg`, because the shared sheet styles `.seg` as the header's segmented control.
  - A selection is a neutral fill, bold text and the accent underline. Step numbers and the diagram's gateway box are no longer red.
  - No uppercase or tracked labels. Lab side stripes are 1px.
- [x] **7 Ping names**: lab-owned text says "AI Gateway". This covers the evidence titles and starter cast, the run-observability "where these logs live" row and the README.
- [x] **8 Airline default**: `airlines`. The landing page shows "AirGuard Airlines" in the intro, the agent header and the greeting, read from the page in the browser.
- [x] **9 Take and e2e**: N/A, none. The web tests moved to the new ids:
  - `composer-input` / `composer-send`, chips by name, `wtt-select`;
  - `mode-real` is `aria-disabled` when locked;
  - the harness opens the Inspector unless a test asks for the landing tab (`mount({ page: null })`).
- [x] **10 Docs**: README (pages, header, the agent chat and its `hops`), CLAUDE.md, the talk track's Demo agent section, and the content pack (rebuilt, valid).
- [x] **11 Verification** (2026-12-05, local, under the heavy-work lock; the Air was unreachable):
  - `npm test`: server 223/223, web 628/628 (29 files), scripts 42/42.
  - `npm run build`: OK.
  - Doctor on port 7947: 61 PASS, 0 FAIL, including `zero-outbound`.
  - `npm run content-pack`: valid.
  - `scripts/check-ui-standard.sh`: OK/OK.
  - Meta `check-pins.sh`: all OK. `check-shelf-link.mjs`: OK.
  - `check-css.sh` and `check-motion-version.mjs`: see Expected notices.
- [x] **Browser** (Playwright Chromium, an isolated Mock copy on 127.0.0.1:7946, `STANDALONE_ENV=/nonexistent/none`, temp HOME, `/api/info` says mock):
  - All 7 tabs at 1600, 1280, 900, 768 and 375 in light and dark: no sideways scroll, at most one red button, no console errors. The one console line is the browser's own log of the expected 422 for a question.
  - All 11 scenarios reach their verdicts from the Inspector, each matching its expectation. All 11 also run through the agent's All prompts list, each to a banner.
  - The agent flow at 1600, 1280, 900, 768 and 375 in both themes: a chip that sends, a picker pick that sends, a typed request, and a question that runs nothing.
  - After a run, `elementFromPoint` hits `composer-send` at 1440×900, 1280×800 and 1024×768.
  - Keyboard only: Enter closes the pop-up; Tab reaches a chip and Enter sends; Tab reaches the composer and Enter sends; the All prompts list sends with the arrow keys and Enter. The focus ring is visible.
- [ ] **Independent review**: not done by the builder, per the brief. The parent session reviews the diff.

## B0 feature list, ticked

- [x] Tabs: Demo agent (now first and the default), Inspector, Gemini Live, Vertex AI, Diagram, Stories and talk track, Limits (UNVERIFIED).
- [x] Inspector: 11 scenarios, the key panel (inspector, authority, fail mode, timeout, state), your own prompt with directives and samples, and the lesson pair.
- [x] Gemini: 8 path scenarios, your own session, and the Real session with snippets (Real by tests only).
- [x] Vertex: its scenarios and your own call.
- [x] Diagram: Simulate, step, speed and Reset.
- [x] Stories: show; talk-track dialog.
- [x] Shell: about dialog; presenter (button and P / Escape); Reset; the Vertical select (header and phone sheet); Mode Mock | Real with lanes; the workspace-forgotten notice.
- [x] Demo agent:
  - [x] six suggestions, now Try one chips that send;
  - [x] the composer;
  - [x] the action list;
  - [x] Open in Inspector;
  - [x] the Real-lane-unavailable notice;
  - [x] observed Real evidence;
  - [x] the busy lock: Send, chips and the list wait while a request runs (tested).

## Parked

1. **Shared CSS this lab cannot change**: `run-observability.css` has 6px side stripes, 12px text and an italic rule (S1, T5, check-css). `gateway-trace.css` fills its step-number circles red.
2. **Shared lane label**: the evidence's `privilege` lane reads "Privilege gateway" (`evidence/lanes.js`, standard §9.4-2). This lab's starter card and step titles say "AI Gateway".
3. **P9 on the agent, Stories and Limits pages** (`check-ui-patterns`, not on the allowlist, so advisory today; `--strict` fails them):
   - The checker counts the app shell's two notice buttons (`workspace-forgotten-dismiss`, load-error `retry`, App.jsx) on every page.
   - It does not see the vendored composer's primary Send.
   - In the browser, each of those pages shows at most one red button (Send on the agent page, none on Stories and Limits).
   - This needs an owner decision: a checker change, an approved escape, or leaving them advisory. Inventing a red button to satisfy the checker is not an option.
4. **Tablet header**: from 600 to 899px the tabs take a second row (93px), as in the semantic-cache precedent. The standard's one-row rule is "from 900px up".
5. **Phone composer**: below 900px the evidence comes first (standard §4.5). After a run on a 375px phone, the composer is below the screen and is reached by scrolling. This is the shared phone geometry, not changed here.

## Expected notices

- `check-css.sh` exits 1 only for the italic rule in the shared `run-observability.css` (line 86), which is byte-identical to the shared file.
- `check-motion-version.mjs` reports the root `package.json` and the `web/src/diagram-kit/animation` import. It does not read an npm-workspaces lab whose lockfile is at the root, and it reports the same three errors on the already-converted hitl-mfa-lab-LAB and coding-agents-LAB. By hand:
  - `web/package.json` pins `motion` at exactly `14.14.0`;
  - the root lockfile resolves `node_modules/motion@14.14.0` (with its own `framer-motion@14.14.0`);
  - only `web/src/diagram-kit/animation/ArrowAnimation.jsx` imports it.
- `check-ui-patterns`: inspector, gemini, vertex and diagram pass when enforced (`--strict`); gemini, inspector and vertex carry only the advisory S1/T5 rows from parked item 1. Parked item 3 covers the rest.

## Notes

- One commit (`1cb3f7c`, "the Mock reply says in plain words…") also carries the deletion of `web/src/components/ModeToggle.jsx`. That deletion belongs with the header change; it was staged earlier, and the history was not rewritten.
- No new durable lesson for the standard: the `.seg` collision and the P9 limitation are already recorded (semantic-cache and the parked list above).
