import { useState } from "react";
import { getGeminiSnippets } from "../api";
import { Card, Chip, HOT, Json } from "../components/Bits.jsx";
import RunObservability from "../run-observability/RunObservability.jsx";
import { visible } from "../safeText";

const SAMPLE = "Summarise our refund policy in two sentences.";
export default function RealGeminiSession({ lab, config }) {
  const [tab, setTab] = useState("session"); const [text, setText] = useState(SAMPLE);
  const [error, setError] = useState(null);
  const [snippets, setSnippets] = useState(null);
  const turns = text.split("\n").map((t) => t.trim()).filter(Boolean);
  const last = lab.last?.kind === "real-gemini" ? lab.last : null;
  const result = last?.result ?? null;
  const obs = last ? lab.obs : null;
  const busy = lab.busy;
  const run = async () => {
    setError(null);
    const r = await lab.runRealGemini(turns);
    if (!r.ok && !r.stale) setError(r.message);
  };
  const showSnippets = async () => { setTab("snippets"); if (!snippets) { const r = await getGeminiSnippets(); setSnippets(r.ok ? r.body : { error: r.body?.message }); } };
  return <div className="stack" data-testid="real-gemini">
    <Card tone={config.available ? "lesson" : "warn"} kicker="Gemini Real lane" title={config.available ? "A genuine WebSocket to the configured gateway" : "Gemini Real is unavailable"} testId="real-gemini-lane">
      <p data-testid="real-gemini-reason">{visible(config.reason || `${config.protocol} to ${config.via}`)}</p>
      <p className="muted">Mock scenarios and the mock key-state controls below are unchanged. This lane accepts turns only and never substitutes a mock session. Inspector configuration does not imply Live content inspection.</p>
    </Card>
    <div className="controls" role="tablist" aria-label="Real Gemini views">
      <button type="button" role="tab" aria-selected={tab === "session"} onClick={() => setTab("session")} data-testid="real-session-tab">Session</button>
      <button type="button" role="tab" aria-selected={tab === "snippets"} onClick={showSnippets} data-testid="real-snippets-tab">Snippets</button>
    </div>
    {tab === "snippets" ? <section className="card" data-testid="snippets"><p className="kicker">Connect, send and receive, with no secret</p>
      {!snippets ? <p>Loading snippets...</p> : snippets.error ? <p role="alert">{visible(snippets.error)}</p> : <><p>{visible(snippets.noSecrets)}</p><p className="muted">{visible(snippets.pitfall)}</p><h3>Node 26</h3><Json value={{ source: snippets.node }} label="Node WebSocket snippet" decode={false} /><h3>Python</h3><Json value={{ source: snippets.python }} label="Python WebSocket snippet" decode={false} /></>}
    </section> : <div className="cols cols--result">
      <section className="card"><p className="kicker">Real turns</p><h2 className="card__title">Open, send bounded turns, receive events</h2>
        <label>Turns (one per line)<textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={(config.limits?.maxTurnChars || 2000) * (config.limits?.maxTurns || 10) + 20} data-testid="real-live-turns" /></label>
        <p className="muted">{turns.length} turns; model is configured on the server. Up to {config.limits?.maxTurnChars || 2000} characters each and {config.limits?.timeoutMs || 20000} ms total.</p>
        <div className="controls"><button type="button" onClick={() => setText(SAMPLE)}>Sample</button><button type="button" onClick={() => setText("")} data-testid="real-live-none">No turns</button><button type="button" className="primary" disabled={busy || !config.available || turns.length > (config.limits?.maxTurns || 10) || turns.some((t) => t.length > (config.limits?.maxTurnChars || 2000))} onClick={run} data-testid="real-live-run">Open Real session</button></div>
        {error && <p className="field-error" role="alert" data-testid="real-live-error">{visible(error)}</p>}
      </section>
      <div className="stack">{!result ? <Card tone="neutral" title="No Real session yet" testId="real-live-empty"><p>The actual upgrade failure or opened session appears here. Only returned text, events and usage are shown.</p></Card> : <>
        <Card tone={result.error ? "warn" : "ok"} kicker="Real WebSocket response" title={result.upgraded ? "Upgraded WebSocket" : "No licensed session replaced the failure"} testId="real-live-result">
          <p><Chip state={result.error ? "bad" : "ok"}>{result.error ? "SESSION ERROR" : "SESSION COMPLETED"}</Chip> {result.error && <code>{visible(result.error.code)}</code>}</p><p data-testid="real-live-message">{result.error ? visible(result.error.message) : `${result.completedTurns} turns completed; ${result.events.length} events observed.`}</p>
          <p><Chip state="warn">no Live content inspection inferred</Chip></p><p>{visible(result.responseText || "No model response text observed.")}</p>
          <dl className="kv"><dt>Protocol</dt><dd>{visible(result.protocol)}</dd><dt>Elapsed</dt><dd>{result.elapsedMs} ms</dd><dt>Audit log</dt><dd>not read</dd></dl>
        </Card>
        <section className="card" data-testid="real-observed-events"><p className="kicker">Observed events and per-turn usage</p><Json value={{ events: result.events, turns: result.turns }} label="Observed events and turns" hot={HOT} decode={false} />
          <p className="muted">{result.turns.some((t) => t.usageObserved) ? "usageMetadata was observed on the wire." : "No usageMetadata observed: no token usage is claimed."} No per-turn audit is claimed.</p>
        </section><RunObservability record={obs?.record ?? null} source="real" streams={obs?.streams || []} />
      </>}</div>
    </div>}
  </div>;
}
