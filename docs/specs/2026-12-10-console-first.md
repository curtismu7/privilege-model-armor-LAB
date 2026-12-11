# Console-first and standards refresh

**Status:** agreed   **Owner:** Curtis Muir

## Goal

Make Model Armor open on the published Console: request-flow diagram, prompt presets, Chat, Agent activity and Active tokens. **Show details** opens the same agent and run in Agent + Evidence. Keep the existing validated actions, explicit Mock/Real sources and real errors.

## Acceptance criteria (each one a runnable check)

1. The awaiting-info app landing opens the shared Console, not only Agent + Evidence. Console renders the lab's neutral pre-run topology; no blank primary diagram.
2. Demo-agent presets use visible fill-before-submit semantics via the shared kit and typed Send; no second composer, no free-form prompt loss.
3. One mounted agent survives Console ↔ Details: retained conversation, draft, hops, selected run and the three applicable evidence views with Decision; no second chat/evidence implementation.
4. Other navigation destinations (Inspector, Gemini, Vertex, Diagram, Stories, Limits), lab shell controls, presenter/phone navigation and Subject explanations retain existing behavior.
5. Top Menu Reset starts Start over and cancels pending generation/action work. No failed Real call substitutes Mock evidence.
6. The vendored agent-run/evidence/json/top-menu dependencies render from a coherent current canonical `main` with matching pins. Header reset is bridged from desktop and phone sheet.
7. Current desktop/phone and light/dark screenshots show the standard first viewport (title, four explanations, collapsed API guide, prompts/Send); run/refusal/Reset are browser-tested.
   The page is titled Agent control · Google Model Armor integration; the diagram actor is Ping Air Agent. Privilege is named as the control point and Model Armor as an optional inspector. A booking result shows its actual returned sample rows above the existing trace. Token chain explicitly explains the absence of OAuth/OBO exchange on this direct path, never manufactures tokens.
8. Static checks and tests prove the old one-column landing no longer controls the app.

## Unhappy paths (each needs a check too)

- Initial `/api/info` failure keeps the retry path and no ungrounded Real claim.
- Real unavailable stays a refusal, with no invented result or fake tokens.
- Verdict ERROR and gap/timeout are not recolored as permit/success.
- Typed and preset requests: editing a pending preset cancels its Send; reselecting a prompt preserves the exact request. A Reset wins over old responses.
- Console clears/cancels drafts correctly on Details switch; Reset invalidates pending action work.
- Extra workflow pages leave agent state untouched and show no second stale running chat.

## Out of scope

`guard:evaluate` tenant configuration and subject federation, real live inspection calls/guarantees, new inspector detection logic, releasing identity/travel lane wiring, renaming objects, a consumer site or externally hosted deployment.

## Protected / must not break

Default PingAir airline cast and the four existing vertical casts; bookings in Mock and Real; inspector/scenario tools; mock fixed-clock rules; per-workspace state; actual source/token claims; warning/error banners; old saved `.env` values. The stage checks use the Real configured shell settings copied read-only into the isolated candidate, but make no live request.

## Verification plan

Write red/green regressions for Console-first and the same-run data path. Vendor a current merged canonical subset, not a lab fork. Run full `npm test`, build, doctor, targeted agent-lab checks and standards/conformance, with the Air first and an explicit local fallback if unreachable. Inspect Chromium at 1600×1000 and 375×812 light/dark including initial, empty, run, refused, Details, Reset and phone navigation. Obtain exact-diff independent review. Preserve running Real service until that passes, then request or action authorized PR/merge/deploy.
