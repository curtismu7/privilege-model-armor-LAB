import { Card, Chip, HOT, Json } from "../components/Bits.jsx";
import RunObservability from "../run-observability/RunObservability.jsx";
import { visible } from "../safeText";

// Observed route response, not a fake hop trace or a product log.
export default function RealInspectorResult({ result, obs }) {
  const blocked = result.inspection?.outcome === "refused";
  const allowed = result.inspection?.outcome === "allowed";
  return <div className="stack" data-testid="real-inspector-result">
    <Card tone={result.error || blocked ? "warn" : allowed ? "ok" : "neutral"} kicker="Real AI Guard provider gateway response" title="What the configured route returned" testId="real-inspector-verdict">
      <p><Chip state={result.error || blocked ? "bad" : allowed ? "ok" : "info"} testId="real-inspector-chip">{result.error ? "REQUEST FAILED" : blocked ? "BLOCK OBSERVED" : allowed ? "ALLOW OBSERVED" : "NO SUPPORTED VERDICT"}</Chip> <strong data-testid="real-inspector-status">{result.status === null ? "No HTTP response" : `HTTP ${result.status}`}</strong></p>
      <p data-testid="real-inspector-error">{result.error ? visible(result.error.message) : visible(result.inspection.statement || `The route supplied ${result.inspection.value}; this is a returned verdict, not a product log.`)}</p>
      <dl className="kv"><dt>Wire protocol</dt><dd><code>{visible(result.protocol)}</code></dd><dt>Model</dt><dd>{visible(result.model)}</dd><dt>Latency</dt><dd>{result.latencyMs} ms</dd><dt>Product log read</dt><dd>not read</dd></dl>
      <p className="muted">This lab cannot infer internal Model Armor execution from an HTTP response. Findings and verdicts below are only values this route returned.</p>
    </Card>
    <section className="card card--neutral"><p className="kicker">Relevant returned headers</p>
      {result.headers.length ? <Json value={result.headers} label="Returned relevant headers" decode={false} /> : <p>No allow-listed verdict, inspection or request-id headers were supplied.</p>}
    </section>
    <section className="card card--neutral" data-testid="real-findings"><p className="kicker">Findings supplied by the route</p>
      {result.findingsError ? <p role="alert">{visible(result.findingsError)}</p> : result.findings.length ? <ul>{result.findings.map((f, i) => <li key={i}><code>{visible(f.category)}</code>: {visible(f.message)}{f.action && <> ({visible(f.action)})</>}</li>)}</ul> : <p data-testid="real-findings-empty">{result.findingsSupplied ? "The route supplied an empty findings array. That is not by itself an allow/block decision." : "No findings were supplied. Their meaning is unknown; absence is not a pass."}</p>}
    </section>
    {result.response && <details className="card card--neutral"><summary>Bound and masked response body</summary><Json value={result.response} label="Response body" hot={HOT} /></details>}
    <RunObservability record={obs?.record ?? null} source="real" streams={obs?.streams || []} title="This Real call: responses and logging" />
  </div>;
}
