// Plain words for the engine's codes, shown beside the code so a presenter and the table say the same thing.
export const HOP_RESULT = {
  clear: "clear: no finding",
  blocked: "blocked by the gateway",
  logged: "finding logged, call goes on",
  "failed-open": "AI Guard provider unavailable, failed open",
  error: "named error",
  skipped: "skipped: no AI Guard provider",
  ok: "answered",
};
export const hopResultText = (r) => HOP_RESULT[r] || String(r);
export const ms = (n) => `${n} ms`;
export const AUTHORITY_TEXT = { enforcing: "enforcing: a finding blocks the call", advisory: "advisory: a finding is logged and the call goes through" };
export const FAIL_TEXT = { closed: "closed: an unavailable AI Guard provider blocks the call", open: "open: an unavailable AI Guard provider lets the call through" };
export const STATE_TEXT = { healthy: "healthy", unreachable: "unreachable", slow: "slow (800 ms)", malformed: "malformed findings" };
