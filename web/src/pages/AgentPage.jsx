import { useEffect, useRef, useState } from "react";
import { postAgent } from "../api";
import { visible } from "../safeText";
import ModelArmorExplainer from "../components/ModelArmorExplainer.jsx";
import { markWorkspaceUnused } from "../workspace";
import { Chip } from "../components/Bits.jsx";

const ADVISORY = "Make Model Armor advisory, run the advisory pair, then explain how Model Armor findings differ from key policy";
const SUGGESTIONS = [
  { id: "explain", label: "What does Model Armor do?", prompt: "What does Model Armor do?" },
  { id: "advisory", label: "Show advisory versus enforcing", prompt: ADVISORY },
  { id: "injection", label: "Block an injection", prompt: "Run the injection scenario" },
  { id: "fail-open", label: "Compare fail closed and fail open", prompt: "Run the fail-open scenario" },
  { id: "prompt", label: "Inspect my own prompt", prompt: "Run this prompt: Summarise our refund policy in two sentences." },
  { id: "reset", label: "Reset this workspace", prompt: "Reset this demo" },
];

function Action({ action }) {
  const detail = action.tool === "configure_key" ? `${action.key?.inspector} · ${action.key?.authority} · fail ${action.key?.failMode} · timeout ${action.key?.timeoutMs} ms`
    : action.tool === "run_scenario" ? `${action.scenarioId} · ${action.outcome} · ${action.runId}`
      : action.tool === "run_prompt" ? `${action.outcome} · ${action.runId}`
        : action.tool === "reset_demo" ? `${action.cleared} prior run/log entr${action.cleared === 1 ? "y" : "ies"} cleared in this workspace only`
          : "Read-only explanation; no lab state changed";
  return <li className="agent-action" data-testid="agent-action"><code>{visible(action.tool)}</code><span>{visible(detail)}</span><Chip state={action.ok ? (action.source === "real" ? "info" : "ok") : "bad"}>{action.source ? `${action.source.toUpperCase()} evidence` : "read only"}</Chip></li>;
}

export default function AgentPage({ lab }) {
  const [message, setMessage] = useState("");
  const [turns, setTurns] = useState([]);
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  const real = lab.source === "real";
  const lane = lab.info.realLanes?.agent;
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "nearest" }); }, [turns.length, busy]);

  const send = async (event, submitted = message) => {
    event?.preventDefault();
    const text = submitted.trim();
    if (!text || busy || lab.busy) return;
    const ticket = lab.beginAgent(); // an old, slower agent response cannot replace a later direct Inspector run
    setMessage(""); setBusy(true);
    try {
      const r = await postAgent(text);
      const answer = r.body?.actions ? r.body : { error: r.body?.error || "agent_unavailable", message: r.body?.message || `The agent did not answer (HTTP ${r.status}).` };
      setTurns((old) => [...old, { message: text, answer, ok: r.ok }]);
      // The same store and evidence components as an Inspector run. No duplicate or chat-only evidence.
      if (r.body?.runId) await lab.adoptAgentResult(r.body, ticket);
      // Only an action the server performed makes the next workspace deliberately fresh. This preserves the reset report
      // for typed and provider-proposed (including compound) resets without excusing a fresh answer on a failed request.
      if (r.body?.actions?.some((a) => a.tool === "reset_demo" && a.ok)) { markWorkspaceUnused(); await lab.reload(); }
    } finally { lab.abandonAgent(ticket); setBusy(false); }
  };

  const openResult = () => {
    const destination = turns.at(-1)?.answer?.destination || "#inspector";
    // A deliberate navigation runs a hash scenario only if its evidence was not adopted (for example, a mode change made it stale).
    if (lab.last?.runId !== turns.at(-1)?.answer?.runId) window.history.replaceState(null, "", destination);
    else window.history.replaceState(null, "", "#inspector");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };

  return (
    <div className="stack agent-page">
      <ModelArmorExplainer compact />
      <section className="card agent-console">
        <div className="agent-console__head">
          <div><p className="kicker">A bounded demo driver, not an autonomous agent</p><h2 className="card__title">Ask, then inspect exactly what happened</h2></div>
          <Chip state={real ? (lane?.available ? "info" : "warn") : "ok"} testId="agent-lane">{real ? `Real language · ${lane?.available ? "configured" : "unavailable"}` : "Mock language · offline rules"}</Chip>
        </div>
        <p>{real ? "The configured Real route proposes tool calls. This server validates them; Mock scenarios and teaching-key controls remain explicitly simulated. A failed Real route never falls back to Mock." : "Mock uses a small deterministic command parser, not an LLM and not free-form natural-language understanding. Pick a suggestion or use one of its documented request forms."}</p>
        {real && !lane?.available && <p className="field-error" role="alert" data-testid="agent-unavailable">{visible(lane?.reason || "Demo agent Real is not configured.")} No Mock answer will be substituted.</p>}
        <div className="agent-suggestions" aria-label="Suggested requests">
          {SUGGESTIONS.map((s) => <button key={s.id} type="button" data-testid={`agent-suggestion-${s.id}`} disabled={busy || lab.busy} onClick={() => setMessage(s.prompt)}>{s.label}</button>)}
        </div>
        <form className="agent-composer" onSubmit={send}>
          <label htmlFor="agent-request">Your request</label>
          <div className="agent-composer__row">
            <textarea id="agent-request" rows={3} value={message} disabled={busy || lab.busy} maxLength={2000} onChange={(e) => setMessage(e.target.value)} data-testid="agent-input" placeholder="Run the clean scenario, or ask what Model Armor does…" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(undefined, e.currentTarget.value); } }} />
            <button type="submit" className="primary" disabled={busy || lab.busy || !message.trim()} data-testid="agent-send">{busy ? "Working…" : "Send request"}</button>
          </div>
          <p className="muted">Enter sends; Shift+Enter adds a line. At most 2,000 characters and four bounded actions per request. Reset affects only this browser tab’s workspace.</p>
        </form>
      </section>

      <section className="agent-transcript" aria-label="Agent transcript" aria-live="polite" data-testid="agent-transcript">
        {turns.length === 0 ? <div className="card agent-empty"><p className="kicker">No request yet</p><h2 className="card__title">Start with the distinction, then see it in a run</h2><p>Each answer identifies the language source, lists every performed tool action with its recorded run ID, and links to the normal Inspector evidence. An empty, ambiguous or unavailable request produces an explicit refusal—not invented evidence.</p></div>
          : turns.map((turn, i) => <article className="agent-turn" key={`${i}-${turn.answer?.runId || "refusal"}`}>
            <div className="agent-request"><span className="kicker">You asked</span><p>{visible(turn.message)}</p></div>
            <div className={`card agent-answer${turn.ok ? "" : " agent-answer--error"}`}>
              <div className="agent-answer__meta"><Chip state={turn.ok ? "ok" : "bad"}>{turn.ok ? "Actions recorded" : "Named refusal / error"}</Chip>{turn.answer.languageSource && <span className="muted">Language: {visible(turn.answer.languageSource)}</span>}{turn.answer.evidenceSource && <span className="muted">Run evidence: {visible(turn.answer.evidenceSource)}</span>}</div>
              <p data-testid={i === turns.length - 1 ? `agent-answer-${i}` : undefined}>{visible(turn.answer.assistantText || turn.answer.message || "The agent returned no explanation.")}</p>
              {!turn.ok && <p className="field-error" role="alert" data-testid="agent-error"><code>{visible(turn.answer.error)}</code> {visible(turn.answer.message)}</p>}
              {turn.answer.observed && <details className="agent-observed"><summary>Observed Real HTTP evidence (bounded and masked)</summary><p>HTTP status: {visible(turn.answer.observed.status)} · received body bytes: {visible(turn.answer.observed.bytes)}</p><pre>{visible(turn.answer.observed.text)}</pre></details>}
              {turn.answer.actions?.length > 0 && <div className="agent-evidence"><h3>What the demo actually did</h3><ol>{turn.answer.actions.map((a, n) => <Action action={a} key={`${n}-${a.tool}`} />)}</ol></div>}
              {i === turns.length - 1 && turn.answer.runId && <button type="button" className="primary" onClick={openResult} data-testid="agent-open-result">Open run {visible(turn.answer.runId)} in Inspector</button>}
            </div>
          </article>)}
        {busy && <p className="muted" role="status" data-testid="agent-busy">Preparing the response and applying validated actions… The composer is disabled while this request runs.</p>}
        <div ref={endRef} />
      </section>
    </div>
  );
}
