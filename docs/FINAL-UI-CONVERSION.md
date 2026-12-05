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
  - After review round 1 (2026-12-05, same setup): `npm test` server 230/230, web 633/633 (29 files), scripts 42/42; `npm run build` OK; doctor on port 7947 61 PASS, 0 FAIL (including `zero-outbound`); meta `check-ui-patterns` (origin/main) 4 clean, 3 advisory P9 (parked item 3), unchanged.
  - Browser after review round 1 (Mock copy on 7946): four of the five S1 scenarios (inspector unreachable, slow inspector, second inspector, two inspectors) and the malformed-findings ERROR scenario at 1440 light, two of them at 375 dark: the Now line, the header tag and the banner agree in each (Done/Done/ALLOWED with the earlier failure named; Stopped/Refused/REFUSED; Stopped/Ready/ERROR). No console errors, no sideways scroll.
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
2. **Shared actor text that is wrong for this lab** (review S3). `evidence/lanes.js` has no per-lab override, so the vendored kit is not edited. Two of the ids this lab uses get text written for other labs:
   - `lab`: "The lab's own server. It looks a command key up in a fixed allow-list and starts the tool with fixed arguments." (here the lab server holds the key and sends the prompt through the AI Gateway; there is no command key or tool process);
   - `privilege`: label "Privilege gateway", role "The agent gateway leg that checks the agent key and its grants." (here it is the AI Gateway with an LLM key and its inspector; this lab's starter card and step titles say "AI Gateway"; standard §9.4-2).
   - Would other actor ids avoid it? Yes, without breaking the lanes: an id that is not in `ACTORS` (as `Inspector` and `Model` already are) gets its own id as the label and the neutral text "An actor this lab does not describe.", never another lab's text. The cost: neutral lane colour instead of the lab and Privilege colours, no role or "sees" text at all, and in Flow the unknown ids come after the known ones in order of appearance (`flowSteps.js` KNOWN), which for this lab is the same order as today. Not changed here: it trades wrong text for no text, so it is the owner's call, or a per-lab actor override in the shared kit.
3. **P9 on the agent, Stories and Limits pages** (`check-ui-patterns`, not on the allowlist, so advisory today; `--strict` fails them):
   - The checker counts the app shell's two notice buttons (`workspace-forgotten-dismiss`, load-error `retry`, App.jsx) on every page.
   - It does not see the vendored composer's primary Send.
   - In the browser, each of those pages shows at most one red button (Send on the agent page, none on Stories and Limits).
   - This needs an owner decision: a checker change, an approved escape, or leaving them advisory. Inventing a red button to satisfy the checker is not an option.
4. **Tablet header**: from 600 to 899px the tabs take a second row (93px), as in the semantic-cache precedent. The standard's one-row rule is "from 900px up".
5. **Phone composer**: below 900px the evidence comes first (standard §4.5). After a run on a 375px phone, the composer is below the screen and is reached by scrolling. This is the shared phone geometry, not changed here.

## Expected notices

- `check-css.sh` exits 1 only for the italic rule in the shared `run-observability.css` (line 86), which is byte-identical to the shared file.
- `check-motion-version.mjs` (meta, `origin/main`) exits 1 with three errors. These are known defects of the meta checker with an npm-workspaces lab, not lab problems; it reports the same on the already-converted hitl-mfa-lab-LAB and coding-agents-LAB:
  - **Root `package.json` requirement**: it validates the root manifest as well as `web/package.json` and requires `dependencies.motion` there (and `packages[""].dependencies.motion` in the lockfile). The root is the workspaces manifest; it imports nothing and must not carry `motion`.
  - **Lock-root-relative path prefix**: for `web/` it computes each import's path relative to the lockfile's folder (the repo root), so the allowed file reads `web/src/diagram-kit/animation/ArrowAnimation.jsx`, which does not start with `src/diagram-kit/animation/`, and the one allowed import is reported as forbidden.
  - By hand: `web/package.json` pins `motion` at exactly `14.14.0`; the root lockfile resolves `node_modules/motion@14.14.0` (with its own `framer-motion@14.14.0`); only `web/src/diagram-kit/animation/ArrowAnimation.jsx` imports it.
- `check-ui-patterns`: inspector, gemini, vertex and diagram pass when enforced (`--strict`); gemini, inspector and vertex carry only the advisory S1/T5 rows from parked item 1. Parked item 3 covers the rest.

## Notes

- One commit (`1cb3f7c`, "the Mock reply says in plain words…") also carries the deletion of `web/src/components/ModeToggle.jsx`. That deletion belongs with the header change; it was staged earlier, and the history was not rewritten.
- No new durable lesson for the standard: the `.seg` collision and the P9 limitation are already recorded (semantic-cache and the parked list above).
- **Review round 1 (PR #15)**:
  - B1: the evidence draws the reading step (Mock rules) or the agent-model call (Real) only when it ran, with its real result. A request refused before it (busy 429, Real lane not configured 409) shows only your request and the reply. A model that answered keeps its text when a later check refuses the turn (`mode_changed`).
  - B1, Send in Real with the agent lane unavailable: the kit's chat composer has no `disabled` (only the "run" composer does), so Send stays enabled. The notice above the chat says why, and the reply to a request that ran nothing ends "Nothing ran."
  - S1: the banner, the Now line and the header tag read the run the same way: the last gateway answer decides it. An earlier refusal or failure in the same scenario (fail closed then fail open, a timeout then a longer timeout, a replaced inspector) is named in the banner and the Now line, never taken for where the run stopped. The lab passes its own `now` (same shape as the kit's `nowOf`); the kit is unchanged. Tested over all 11 scenarios.
  - S2: an inspector that did not answer is never green. Under fail open the step reads "no answer, failed open" (verdict error: the call went through uninspected); under fail closed it reads "no answer, failed closed" and says the refusal is the key's fail-closed setting, not an inspector finding.
  - S5: an ERROR run leaves the header tag at Ready; only a refusal reads Refused.

