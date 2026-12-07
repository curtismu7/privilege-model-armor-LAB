# Shared agent-column re-vendor spec

**Status:** draft **Owner:** curtismu7

## Goal

Replace the lab-edited `agent-run` copy with the shared kit at AI-DEMO-Standalone `4aed2c33ffa0fdf41743b2473aee5d42ebb67788`, while retaining workspace-only Clear demo and serialized agent operations. This removes the enforced-page UI-pattern failure without changing shared code or meta PR #1128.

## Acceptance criteria (each one a runnable check)

1. Compare `web/src/agent-run/` and its imported shared kits byte for byte with AI-DEMO-Standalone `origin/main` at the recorded source commit; the vendored pins pass.
2. The focused agent test starts three agent actions without awaiting them, then requests Reset: all actions finish in request order before one Reset runs, and the test fails if `useLab` does not queue them.
3. The existing Clear demo test passes: draft, transcript and evidence clear, this workspace's key resets, another workspace stays unchanged. Its composer action and queue-gating tests fail if the lab-owned wiring is removed.
4. `npm test`, `npm run build`, and `node scripts/check-ui-patterns.mjs` against the resulting lab copy complete with their actual results recorded.
5. An isolated Mock browser run exercises Clear, ordered operations/refusal, desktop/mobile and light/dark views; the page reports `source: mock` and no Real or tenant call is made.
6. An independent reviewer receives the exact final diff. A draft PR contains a Self-check section and remains unmerged.

## Unhappy paths (each needs a check too)

- Reset is refused: report the named failure and keep the draft, transcript and evidence.
- Repeated Clear or shell Reset activation shares the pending reset rather than issuing duplicate requests.
- An older answer cannot overtake a queued Reset; a Reset requested during an agent action waits for its evidence.
- Empty input, repeated prompt selection and incomplete observability do not create overlapping actions.
- Start over during a run clears immediately and suppresses that generation's late answer and evidence; Reset remains serialized behind it.
- Confirmed Reset preserves agent floating/pop-out placement and clears saved chat whether the agent is mounted or not.
- Forgotten-workspace invalidation clears the conversation through the original remount cleanup. Successful mode and vertical changes retain remount semantics and clear persisted chat; a refused mode change keeps it.
- Start over after agent adoption but before observability also clears shared AI Guard evidence. A shared failed reset keeps its original failure reason when the other entry point joins it.

## Out of scope

Canonical shared-kit edits, PR #1128, other lab pages, deployment, container changes, Real execution, tenant/gateway calls, credential changes and merging.

## Protected / must not break

Workspace isolation, both Clear chat and Clear demo semantics, named Reset failures, default Mock behavior, the existing Real code path (static tests only under the handoff's Mock-only instruction), and every vendored byte.

## Verification plan

Use the focused existing/failing-first tests, full lab tests/build on the Air where available (otherwise one disclosed local command at a time), an isolated local Mock server plus browser, and the meta UI-pattern check from the current main checkout. No go-ahead for deployment or merge is granted.

## Handoff conflict recorded

The handoff explicitly says "Mock only: never run Real or call a tenant" and requests a draft PR. Those instructions override the handoff template's general Real/stub and ready-PR instructions: no Real run is performed and the PR remains a draft.
