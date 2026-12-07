# Agent lifecycle follow-up spec

**Status:** implemented **Owner:** curtismu7

## Goal

Keep the shared kit re-copy at `7c3d096` and add only lab-owned `onStartOver` handling, with floating/pop-out placement preserved across Clear demo and header Reset. Remove the unrequested story kit, ConsumerViews, chat-restoration and header changes from the follow-up.

## Acceptance criteria (each one a runnable check)

1. The production diff beyond `7c3d096` touches only `web/src/App.jsx`, `web/src/hooks/useLab.js` and `web/src/pages/AgentPage.jsx`; the spec and focused `chatAgent` regressions are the only additional tracked changes.
2. Start over during an agent response clears the transcript immediately, without header Reset. An already-adopted result whose observability is still pending cannot restore either its chat turn or AI Guard evidence. The focused regression fails when `current = () => true`.
3. Clear chat is UI-only. It does not call `abandonAgent`; navigating to AI Guard afterwards still shows the last run.
4. Clear demo and a confirmed header Reset clear the conversation without remounting `AgentRunLayout`, preserving the floating panel or open pop-out.
5. The #1128 UI-pattern checker reports `ENFORCED PASS` for `agent`, `diagram`, `stories` and `limits`.
6. The focused and full lab tests, production build and doctor pass on this reduced tree.

## Unhappy paths

- Clear chat does not invalidate a shared run or erase its evidence.
- A discarded agent operation finishes through the existing queue but cannot adopt stale evidence.
- Existing Clear demo refusal and request-order tests remain unchanged and pass.
- A failed Reset retains the existing conversation and named failure; only a confirmed Reset advances the conversation.

## Out of scope

Shared-kit edits, Story, ConsumerViews, chat restoration after reload, ShellBar/header replacement, mode/vertical persistence, PR #1128, deployment, Real execution, tenant/gateway calls, credentials and merge.

## Verification plan

Run focused lifecycle regressions including a neutralized-generation mutation, the full local test gate and build when the Air is unavailable, an isolated Mock browser check of the lifecycle and placement flows, and the #1128 checker with a correctly named temporary root containing only this lab. The PR will be updated normally and will not be merged or awaited for further review.
