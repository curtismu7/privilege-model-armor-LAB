import { useCallback, useEffect, useRef, useState } from "react";
import { getPaths } from "../api";
import { Card, Chip, Loading } from "../components/Bits.jsx";
import { visible } from "../safeText";

// The data both path pages draw (GET /api/paths): the deck claims, the lab's model, the scenarios and the shapes. Loaded once per page.
export function usePaths() {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    let live = true;
    getPaths().then((r) => { if (live) setState(r.ok ? { data: r.body, error: null } : { data: null, error: r.body?.message || `HTTP ${r.status}` }); });
    return () => { live = false; };
  }, []);
  return state;
}

// Runs one call at a time and drops an answer that arrives late: after the page was left or reset (a mode switch, a Reset and a vertical change remount the page) or after a newer
// call started. `guarded(fn)` resolves to the answer, or to null when it is no longer wanted.
export function useGuardedCall() {
  const alive = useRef(true);
  const seq = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return useCallback(async (fn) => { const mine = ++seq.current; const r = await fn(); return alive.current && mine === seq.current ? r : null; }, []);
}

export const scenarioFromHash = (page) => { const parts = window.location.hash.replace("#", "").split("/"); return parts[0] === page && parts[1] ? parts[1] : null; };

export function Gate({ paths, children, testId }) {
  if (paths.error) return <Card tone="warn" title="This page could not be loaded" testId={testId}><p role="alert">{visible(paths.error)}</p></Card>;
  if (!paths.data) return <Loading />;
  return children(paths.data);
}

// The scenarios of one path as buttons, with the story of the one in view.
export function ScenarioBar({ scenarios, active, busy, onRun, kicker, title }) {
  const current = scenarios.find((s) => s.id === active);
  return (
    <section className="card" data-testid="scenarios" aria-label="Scenarios">
      <p className="kicker">{kicker}</p>
      <h2 className="card__title">{title}</h2>
      <div className="controls" role="group" aria-label="Scenarios">
        {scenarios.map((s) => <button key={s.id} type="button" aria-pressed={active === s.id} disabled={busy} onClick={() => onRun(s.id)} data-testid={`scenario-${s.id}`}>{s.title}</button>)}
      </div>
      {current ? <p data-testid="scenario-summary">{visible(current.story)}</p> : <p className="muted">A scenario runs on a fresh key and a fresh clock and never touches the key on the Inspector page.</p>}
    </section>
  );
}

// What a scenario said about itself, with each step's result drawn by `renderStep`.
export function ScenarioResult({ sc, renderStep }) {
  const failed = sc.checks.filter((c) => !c.pass);
  return (
    <div className="stack" data-testid="scenario-result">
      <Card tone={sc.ok ? "ok" : "warn"} kicker="Scenario" title={sc.title} testId="scenario-card">
        <p data-testid="expectation" className={sc.ok ? undefined : "field-error"} role={sc.ok ? undefined : "alert"}>
          <Chip state={sc.ok ? "ok" : "bad"}>{sc.ok ? "matches the expectation" : "differs from the expectation"}</Chip>{" "}
          {sc.ok ? `All ${sc.checks.length} expected results hold.` : visible(failed.map((c) => `${c.path}: wanted ${JSON.stringify(c.wanted)}, got ${JSON.stringify(c.actual)}`).join("; "))}
        </p>
      </Card>
      {sc.steps.map((s, i) => (
        <section key={i} className="stack" data-testid={`step-${i}`} aria-label={`Step ${i + 1}`}>
          <p className="kicker"><span className="step-num">{i + 1}</span> {visible(s.label)}</p>
          {renderStep(s, i)}
        </section>
      ))}
    </div>
  );
}

// The sourcing of a page, drawn from the server's lists (nothing is written twice): the deck's claims, the lab's own model, what is not known, what is not claimed.
export function SourcingCards({ data, only }) {
  const List = ({ items, testId }) => <ul className="plain" data-testid={testId}>{items.map((t) => <li key={t}>{visible(t)}</li>)}</ul>;
  const claims = only ? data.deckClaims.filter((c) => only.test(c)) : data.deckClaims;
  return (
    <div className="stack" data-testid="sourcing">
      <div className="cols">
        <Card tone="warn" kicker="UNVERIFIED" title="What Ping's deck says (not checked on our tenant)" testId="deck-claims"><List items={claims} testId="deck-claims-list" /></Card>
        <Card tone="warn" kicker="UNVERIFIED" title="This lab's own model" testId="paths-model"><List items={data.labModel} testId="paths-model-list" /></Card>
      </div>
      <Card tone="warn" kicker="UNVERIFIED" title="What the lab does not know" testId="paths-unverified"><List items={data.unverified} testId="paths-unverified-list" /></Card>
      <Card tone="neutral" kicker="No claim" title="What the lab does not claim" testId="paths-notclaimed"><List items={data.notClaimed} testId="paths-notclaimed-list" /></Card>
    </div>
  );
}
