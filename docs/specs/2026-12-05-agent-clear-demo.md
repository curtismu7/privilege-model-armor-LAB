# Agent Clear demo spec

**Status:** implemented; Mock verification and independent review passed; owner approval pending  **Owner:** Curtis Muir  **Tier:** Demo (Tier 2)

## Goal
Give a presenter a visible **Clear demo** button beside the agent prompt. One deliberate click clears the composer, transcript and agent evidence and restores only this browser workspace's key and lab state to defaults.

## Acceptance criteria (runnable checks)
1. After a successful run and with text in the composer, **Clear demo** calls the existing `POST /api/reset`, removes the prompt/transcript/agent evidence, restores the key to enforcing/fail closed, and restores the start/prompt choices.
2. No new reset engine: the button uses the same `lab.reset()` as the shell Reset. It changes no other browser workspace and produces no false forgotten-workspace notice. A small upstream `composer.actions` slot is re-vendored byte-for-byte for its placement beside Send.
3. While an agent request or reset is in flight, **Clear demo** cannot start a competing action. Send/prompt controls also wait during reset. A failed reset is named and does not claim success. The existing shell Reset remains available to interrupt work, but one shared lock sends it only once and only after the current agent action finishes, so a late action cannot undo the reset. A confirmed reset reports its result even if the subsequent story/info reload fails.
4. Desktop/mobile light/dark Chromium checks show the button beside the composer, keyboard operation, successful reset, default evidence and no overflow. Mock makes no outbound calls; Real is not called.

## Unhappy paths
- Empty/idle state: reset remains safe/idempotent at the existing endpoint.
- Busy agent: Clear waits; no overlapping action.
- Server rejection/network failure: a named alert, with evidence honesty preserved.
- Repeated click/reset: no second concurrent request and no other-workspace deletion.

## Out of scope
A second Reset implementation, a new confirmation flow, changing other workspaces, clearing unrelated pages' local state beyond the established `lab.reset()` remount, live-provider calls, changing vendored `evidence` files, or hand-editing the lab's vendored `agent-run` copy.

## Protected / must not break
The approved left-column shared agent-run layout; the five bounded agent tools; existing shell Reset and typed reset behavior; workspace isolation; Mock/Real source honesty; existing pages and all vendored bytes.

## Verification plan
Added failing-first UI regressions in `web/src/test/chatAgent.test.jsx`, including a separate-workspace key and failed-reset preservation. The complete `npm test` passed (230 server + 642 web + 42 script tests), along with `npm run build`, `PORT=17846 npm run doctor` (zero outbound attempts; default 7846 belongs to the untouched deployment) and `scripts/check-ui-standard.sh`. Playwright verified desktop/mobile light/dark, Enter and Space activation, failed-reset preservation, another workspace's key, queued Reset ordering, accessible busy controls and zero outbound browser requests. Independent review of the final changes found no code defects. Merge and redeploy only with the owner's explicit go.
